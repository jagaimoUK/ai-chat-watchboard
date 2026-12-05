import {open, readFile, rename, mkdir, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {webCard} from './web/shared.mjs';

const MAX_BODY = 160 * 1024;
const MAX_ACTIVE = 1000;
const MAX_ENTRIES = 10000;
const MAX_RECEIPTS = 2000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const newState = () => ({format:1, revision:0, entries:[], receipts:[]});
const snapshot = ({entries,revision}) => ({entries,revision});
const publicError = (status,message) => Object.assign(new Error(message),{syncStatus:status});
const versionOk = n => Number.isSafeInteger(n) && n >= 0;
function validId(id) {
 if(typeof id!=='string' || id.length>2100 || !id.startsWith('web:')) return false;
 const cut=id.indexOf(':',4);
 if(cut<0)return false;
 const kind=id.slice(4,cut), part=id.slice(cut+1);
 try {
  const url=kind==='chatgpt'?new URL(part,'https://chatgpt.com').href:part;
  return webCard({url,title:'validation'},0)?.id===id;
 } catch{return false;}
}
function checkOps(input) {
 if(!Array.isArray(input?.ops)||input.ops.length<1||input.ops.length>50)throw publicError(400,'Invalid sync operations');
 const seen=new Set();
 return input.ops.map(op=>{
  if(!op || !uuid.test(typeof op.opId==='string'?op.opId:'') || seen.has(op.opId) ||
     !['migrate','upsert','delete'].includes(op.kind)||!validId(op.id)||
     (op.kind!=='migrate'&&!versionOk(op.baseVersion)))throw publicError(400,'Invalid sync operation');
  seen.add(op.opId);
  const stamp=op.kind==='migrate'&&versionOk(op.card?.updatedAt)?Math.min(Date.now(),op.card.updatedAt):Date.now();
  const card=op.kind==='delete'?null:webCard(op.card,stamp);
  if(op.kind!=='delete'&&card?.id!==op.id)throw publicError(400,'Invalid bookmark');
  return {opId:op.opId,kind:op.kind,id:op.id,baseVersion:op.baseVersion,card};
 });
}
export async function readSyncBody(req) {
 if(req.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json')
  throw publicError(415,'Use application/json');
 if(Number(req.headers['content-length'])>MAX_BODY) {
  req.resume();throw publicError(413,'Sync request too large');
 }
 const chunks=[];let bytes=0;
 // Defer parsing until the bounded bytes have arrived. Keep the socket usable
 // long enough to return 413 even when callers omit Content-Length.
 const raw=await new Promise((resolve,reject)=>{
  req.on('data',chunk=>{
   bytes+=chunk.length;
   if(bytes>MAX_BODY){chunks.length=0;reject(publicError(413,'Sync request too large'));return;}
   chunks.push(chunk);
  });
  req.once('end',()=>resolve(Buffer.concat(chunks)));
  req.once('error',reject);
  req.once('aborted',()=>reject(publicError(400,'Sync request interrupted')));
 });
 try{return JSON.parse(raw.toString('utf8'));}catch{throw publicError(400,'Invalid sync JSON');}
}
function validatePersisted(x){
 if(x?.format!==1||!versionOk(x.revision)||!Array.isArray(x.entries)||!Array.isArray(x.receipts)||
    x.entries.length>MAX_ENTRIES||x.receipts.length>MAX_RECEIPTS)throw Error('Invalid watchboard data');
 const ids=new Set();
 for(const e of x.entries){
  if(!e||!validId(e.id)||ids.has(e.id)||!versionOk(e.version)||!e.version||e.version>x.revision||
     (e.card!==null&&(!versionOk(e.card?.updatedAt)||webCard(e.card,e.card.updatedAt)?.id!==e.id)))throw Error('Invalid watchboard entry');
  ids.add(e.id);
  if(e.card!==null)e.card=webCard(e.card,e.card.updatedAt);
 }
 for(const r of x.receipts)if(!uuid.test(typeof r?.opId==='string'?r.opId:'')||
    !['applied','unchanged','conflict'].includes(r?.status)||!versionOk(r?.version))throw Error('Invalid watchboard receipt');
 return x;
}
export const emptySyncState=newState;
export const validateSyncState=validatePersisted;
export const syncSnapshot=snapshot;
// Pure transition shared by disk and transactional cloud adapters.
export function applySyncOperations(state,input){
 const ops=checkOps(input);
 const entries=new Map(state.entries.map(e=>[e.id,e]));
 const receipts=new Map(state.receipts.map(r=>[r.opId,r]));
 let revision=state.revision, changed=false;
 let active=state.entries.filter(e=>e.card!==null).length;
 const results=[];
 for(const op of ops){
  if(receipts.has(op.opId)){results.push(receipts.get(op.opId));continue;}
  const old=entries.get(op.id);
  let status='unchanged', version=old?.version??0;
  if(op.kind==='migrate'&&old) {
   // Preserve the server's existing record (including a tombstone).
  } else if(op.kind!=='migrate'&&version!==op.baseVersion) {
   status='conflict';
  } else if(op.kind==='delete'&&!old?.card) {
   // Deleting an absent or already deleted row is a no-op.
  } else {
   if((!old&&entries.size>=MAX_ENTRIES)||(!old?.card&&op.card&&active>=MAX_ACTIVE))
    throw publicError(409,'Bookmark storage limit reached');
   active+=Number(op.card!==null)-Number(Boolean(old?.card));
   version=++revision;status='applied';
   entries.set(op.id,{id:op.id,version,card:op.card});
  }
  const result={opId:op.opId,status,version};
  receipts.set(op.opId,result);results.push(result);changed=true;
 }

 const next=changed?{format:1,revision,entries:[...entries.values()],receipts:[...receipts.values()].slice(-MAX_RECEIPTS)}:state;
 return {next,response:{...snapshot(next),results}};
}
export function createSyncStore(dir) {
 const file=join(dir,'bookmarks-v1.json');
 let current,tail=Promise.resolve();
 const serialized=fn=>{
  const run=tail.then(fn);
  tail=run.catch(()=>{});
  return run;
 };
 async function load(){
  if(current)return current;
  try{current=validatePersisted(JSON.parse(await readFile(file,'utf8')));}
  catch(e){if(e.code!=='ENOENT')throw e;current=newState();}
  return current;
 }
 async function persist(next){
  await mkdir(dir,{recursive:true,mode:0o700});
  const tmp=join(dir,'.sync-'+randomUUID()+'.tmp');
  try{
   const f=await open(tmp,'wx',0o600);
   try{await f.writeFile(JSON.stringify(next));await f.sync();}
   finally{await f.close();}
   await rename(tmp,file);
   // Persist the rename where the OS supports directory fsync.
   try{const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}}catch{}
  }finally{await unlink(tmp).catch(()=>{});}
 }
 return {
  read:()=>serialized(async()=>snapshot(await load())),
  apply:input=>serialized(async()=>{
   const state=await load();
   const {next,response}=applySyncOperations(state,input);
   if(next!==state){await persist(next);current=next;}
   return response;
  })
 };
}
