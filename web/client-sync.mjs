import {webCard} from './shared.mjs';
export const legacyKey='watchboard-pins-v1';
export const nativeOriginKey='watchboard-server-v1';
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const clone=x=>JSON.parse(JSON.stringify(x));
function blank(){return {entries:[],revision:0,queue:[],conflicts:[],migrated:false};}
export function nativeOrigin(raw){
 const text=typeof raw==='string'?raw.trim():'';
 // Check the raw authority before URL canonicalizes credentials, ports, or paths.
 if(!/^https:\/\/([a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.){2,}ts\.net\/?$/i.test(text)||text.length>262)return null;
 try{return new URL(text).origin;}catch{return null;}
}
export function legacyCards(storage){
 try{const v=JSON.parse(storage.getItem(legacyKey)||'[]');if(Array.isArray(v))return v.slice(0,300).map(c=>webCard(c,Number.isFinite(c?.updatedAt)?c.updatedAt:null)).filter(Boolean);}catch{}
 return [];
}
function scanEntries(input){
 if(!input||!Array.isArray(input.entries)||input.entries.length>11000||!integer(input.revision))throw Error('Invalid sync data');
 const map=new Map();
 for(const entry of input.entries){
  if(!entry||typeof entry.id!=='string'||!integer(entry.version)||entry.version===0||map.has(entry.id))throw Error('Invalid sync entry');
  const card=entry.card===null?null:integer(entry.card?.updatedAt)?webCard(entry.card,entry.card.updatedAt):null;
  if(entry.card!==null&&(!card||card.id!==entry.id))throw Error('Invalid bookmark');
  map.set(entry.id,{id:entry.id,version:entry.version,card});
 }
 return [...map.values()];
}
export function authDenied(error){return error?.status===401||error?.status===403;}
const backup=({opId,kind,id,baseVersion,card,previous})=>({opId,kind,id,baseVersion,card,previous});
function sameCard(a,b){return !!a&&!!b&&['id','title','url','status'].every(k=>a[k]===b[k]);}
export function watchStore({storage, origin, legacy=[], id=()=>crypto.randomUUID(), lock=(_,fn)=>fn()}){
 const key='watchboard-sync-v1:'+origin;
 let state=blank(), refreshActive=false;
 function read(){
  try{const val=JSON.parse(storage.getItem(key)||'null');if(val&&Array.isArray(val.queue)&&Array.isArray(val.conflicts)){scanEntries(val);return val;}}
  catch{}
  return null;
 }
 state=read()||state;
 function update(fn){
  return lock(key,()=>{
   const draft=clone(read()||state);
   fn(draft);
   // Only mutate in-memory state after the durable outbox is successfully written.
   storage.setItem(key,JSON.stringify(draft));state=draft;
  });
 }
 function reload(){state=read()||state;}
 function versioned(d,kind,card,cardId,originalVersion){
  const older=d.queue.findLast(o=>o.id===cardId);
  const current=d.entries.find(e=>e.id===cardId);
  const previous=older?older.card:current?.card??null;
  if(kind==='migrate'&&(older||current))return;
  d.queue.push({opId:id(),kind,id:cardId,baseVersion:originalVersion??current?.version??0,card,after:older?.opId??null,previous});
 }
 function cards(){
  const m=new Map(state.entries.filter(e=>e.card).map(e=>[e.id,e.card]));
  if(!state.migrated)for(const c of legacy)if(!m.has(c.id)&&!state.entries.some(e=>e.id===c.id))m.set(c.id,c);
  for(const o of state.queue){
   if(o.kind==='migrate'&&(m.has(o.id)||state.entries.some(e=>e.id===o.id)))continue;
   if(o.card)m.set(o.id,o.card);else m.delete(o.id);
  }
  return [...m.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
 }
 async function reconcile(request){
  if(refreshActive)return;
  refreshActive=true;
  try{
   // Prepare and commit migration before reading remotely, so an edit staged during
   // network I/O is explicitly chained to migration rather than guessed at v0.
   await update(d=>{
    if(!d.migrated)for(const c of legacy)versioned(d,'migrate',c,c.id);
    if(!d.queue.some(o=>o.kind==='migrate'))d.migrated=true;
   });
   const lastKnownRevision=state.revision;
   const reply=await request('/api/sync');
   const entries=scanEntries(reply);
   if(reply.revision<lastKnownRevision)throw Object.assign(Error('Server bookmark history is older than this device'),{code:'SERVER_ROLLBACK'});
   await update(d=>{if(reply.revision>=d.revision){d.entries=entries;d.revision=reply.revision;}});
   for(let batch=0;batch<16;batch++){
    reload();
    const ready=state.queue.filter(o=>!o.after).slice(0,24);
    if(!ready.length)break;
    const send=ready.map(({opId,kind,id,baseVersion,card})=>({opId,kind,id,baseVersion,card}));
    const revisionBeforeSend=state.revision;
    const response=await request('/api/sync',{ops:send});
    const received=scanEntries(response);
    if(response.revision<revisionBeforeSend)throw Object.assign(Error('Server bookmark history is older than this device'),{code:'SERVER_ROLLBACK'});
    if(!Array.isArray(response.results)||response.results.length!==ready.length)throw Error('Missing sync receipts');
    const byId=new Map();
    for(const receipt of response.results){
     if(!receipt||!ready.some(o=>o.opId===receipt.opId)||byId.has(receipt.opId)||!['applied','unchanged','conflict'].includes(receipt.status)||!integer(receipt.version))throw Error('Invalid sync receipt');
     byId.set(receipt.opId,receipt);
    }
    await update(d=>{
     const pending=[];
     const outcomes=new Map();
     for(const o of d.queue){
      const receipt=byId.get(o.opId);
      if(receipt){
       const existing=received.find(e=>e.id===o.id);
       const rejected=receipt.status==='conflict'||(o.kind==='migrate'&&receipt.status==='unchanged'&&!sameCard(o.card,existing?.card));
       // Keep the untouched legacy data and also expose a JSON recovery copy when
       // two previously local versions disagree. A tombstone is not resurrected.
       if(rejected)d.conflicts.push(backup(o));
       outcomes.set(o.opId,{rejected,version:receipt.version});
      }else if(o.after&&outcomes.has(o.after)){
       const prior=outcomes.get(o.after);
       if(prior.rejected){d.conflicts.push(backup(o));outcomes.set(o.opId,prior);}
       else pending.push({...o,after:null,baseVersion:prior.version});
      }else pending.push(o);
     }
     d.queue=pending;
     if(response.revision>=d.revision){d.entries=received;d.revision=response.revision;}
     if(!pending.some(o=>o.kind==='migrate'))d.migrated=true;
    });
   }
  }finally{refreshActive=false;}
 }
 async function migrateThenEnqueue(changes){
  await update(d=>{
   if(!d.migrated)for(const c of legacy)versioned(d,'migrate',c,c.id);
   for(const {kind,card,id:cardId,baseVersion} of changes)versioned(d,kind,card??null,card?.id??cardId,baseVersion);
  });
 }
 return {key,cards,reconcile,reload,enqueue:migrateThenEnqueue, versionFor:id=>state.entries.find(e=>e.id===id)?.version??0, pending:()=>state.queue.length, conflicts:()=>clone(state.conflicts), clearConflicts:()=>update(d=>{d.conflicts=[];})};
}
export function statusEvents(before, after){
 const terminal=new Set(['done','failed','stopped']);
 const active=new Set(['running','queued','waiting','idle']);
 const output=[];
 for(const source of ['local','cloud']){
  const a=before?.[source],b=after?.[source];
  if(a?.state!=='ok'||b?.state!=='ok'||!(b.seenAt>a.seenAt))continue;
  const states=new Map((a.rows||[]).map(row=>[row.id,row.status]));
  for(const row of b.rows||[])if(active.has(states.get(row.id))&&terminal.has(row.status))output.push(row.status);
 }
 return output;
}

/** Device-only bookmarks; never shares a namespace with a remote account. */
export function standaloneStore({storage,lock=(_,fn)=>fn()}){
 const key='watchboard-standalone-v1';
 function read(){
  const raw=storage.getItem(key);
  if(raw===null)return {revision:0,entries:[]};
  const value=JSON.parse(raw);
  return {revision:value.revision,entries:scanEntries(value)};
 }
 let state=read();
 async function enqueue(changes){
  await lock(key,()=>{
   const draft=read();
   for(const {kind,card,id,baseVersion} of changes){
    const cardId=card?.id??id;
    const index=draft.entries.findIndex(e=>e.id===cardId);
    const old=draft.entries[index];
    if(kind==='migrate'&&old)continue;
    if(!['upsert','migrate','delete'].includes(kind)||!cardId||
      (kind!=='delete'&&(!card||webCard(card,card.updatedAt)?.id!==cardId)))throw Error('Invalid local change');
    if(baseVersion!==undefined&&baseVersion!==(old?.version??0))throw Error('Local edit is stale');
    const entry={id:cardId,version:++draft.revision,card:kind==='delete'?null:card};
    if(index<0)draft.entries.push(entry);else draft.entries[index]=entry;
   }
   scanEntries(draft);
   storage.setItem(key,JSON.stringify(draft));
   state=draft;
  });
 }
 return {key,enqueue,reload:()=>{state=read();},cards:()=>state.entries.filter(e=>e.card).map(e=>e.card).sort((a,b)=>b.updatedAt-a.updatedAt),
  versionFor:id=>state.entries.find(e=>e.id===id)?.version??0,pending:()=>0,conflicts:()=>[]};
}
