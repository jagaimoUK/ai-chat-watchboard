import { chatLink } from './web/shared.mjs';
const clean=(x,max=160)=>typeof x==='string'?x.trim().slice(0,max):'';
const time=(x)=>typeof x==='number'&&Number.isFinite(x)&&x>0?x:typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const localState=Object.freeze({'needs-you':'waiting',working:'running',idle:'idle',finished:'done',failed:'failed',stopped:'stopped',cancelled:'stopped',canceled:'stopped',unknown:'unknown'});
const cloudState=Object.freeze({waiting:'waiting',needs_attention:'waiting',requires_action:'waiting',pending:'queued',queued:'queued',running:'running',in_progress:'running',processing:'running',completed:'done',succeeded:'done',done:'done',failed:'failed',error:'failed',cancelled:'stopped',canceled:'stopped',stopped:'stopped'});
const localProviders=Object.freeze({codex:'codex','claude-code':'claude-code','gemini-cli':'gemini','antigravity-cli':'antigravity','antigravity-app':'antigravity'});
const own=(map,key)=>Object.hasOwn(map,key)?map[key]:undefined;
export function localSnapshot(body) {
 if (!Array.isArray(body?.sessions)||!Array.isArray(body?.sources)) throw Error('Invalid Agent Lookout response');
 const supported=Object.keys(localProviders);
 const sources=Object.fromEntries(supported.map(k=>[k,'未検出']));
 for(const item of body.sources) if(item&&supported.includes(item.id)) {
  sources[item.id]=({ok:'接続済み',error:'取得不能',searching:'検索中',missing:'未検出',unavailable:'取得不能'})[item.state]||'状態不明';
 }
 const rows=[];
 for(const s of body.sessions.slice(0,2000)){
  if(!s || typeof s.id!=='string') continue;
  const local=s.source?.startsWith?.('remote:')?s.id.split(':')[2]:s.source;
  const provider=own(localProviders,local);
  if(!provider) continue;
  const health=body.sources.find(x=>x?.id===s.source)?.state;
  rows.push({id:'local:'+s.id.slice(0,300), provider, scope:'local', title:clean(s.name)||'名称未取得',
   status:s.stale||health==='error'||health==='unavailable'?'unavailable':own(localState,s.status)||'unknown',
   updatedAt:time(s.latestActivityAt??s.lastActivityAt??s.updatedAt??s.statusSince), source:local,
   machine:clean(s.machine,40), project:clean(s.project,80), branch:clean(s.git?.branch,80),
   sessionId:s.id.slice(0,300), url:null});
 }
 return {rows,sources};
}
export function cloudSnapshot(body) {
 if(!Array.isArray(body?.tasks)) throw Error('Invalid Codex Cloud response');
 const rows=[];
 for(const t of body.tasks.slice(0,100)){
  if(!t||typeof t.id!=='string') continue;
  const link=chatLink(t.url);
  rows.push({id:'cloud:'+t.id.slice(0,180),provider:'codex',scope:'cloud',title:clean(t.title)||'名称未取得',
   status:own(cloudState,clean(t.status).toLowerCase().replace(/[ -]/g,'_'))||'unknown',
   updatedAt:time(t.updated_at),project:clean(t.environment_label,80),url:link?.provider==='codex'?link.url:null});
 }
 return {rows,sources:{cloud:'接続済み'}};
}
export function reader(load, ttl) {
 let cached={rows:[],sources:{}}, state='unavailable', time=0, next=0, pending;
 return async function get() {
  if(pending)return pending;
  if(Date.now()<next)return build();
  pending=(async()=>{
   try {cached=await load();state='ok';time=Date.now();}
   catch {state='unavailable';}
   next=Date.now()+ttl;return build();
  })();
  try{return await pending;}finally{pending=null;}
 };
 function build(){return {...cached,rows:state==='ok'?cached.rows:cached.rows.map(row=>({...row,status:'unavailable'})),state,seenAt:time||null};}
}
