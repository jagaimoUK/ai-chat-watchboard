import http from 'node:http';
import {createHash} from 'node:crypto';
import {readSyncBody,emptySyncState,validateSyncState,syncSnapshot,applySyncOperations} from '../sync-store.mjs';
const maxStateBytes=800*1024;
const tooLarge=()=>Object.assign(Error('Cloud bookmark storage limit reached'),{syncStatus:409});
export function cloudDocumentKey(uid){
 if(typeof uid!=='string'||!uid||uid.length>128)throw Error('Invalid UID');
 return createHash('sha256').update(uid).digest('hex');
}
function decode(raw){
 if(raw===null)return emptySyncState();
 if(typeof raw!=='string'||Buffer.byteLength(raw)>maxStateBytes)throw Error('Invalid cloud state');
 return validateSyncState(JSON.parse(raw));
}
export function createCloudStore(db,uid){
 const ref=db.collection('watchboardSyncV1').doc(cloudDocumentKey(uid));
 function stateOf(doc){return decode(doc.exists?doc.data().stateJson:null);}
 return {
  read:async()=>syncSnapshot(stateOf(await ref.get())),
  apply:input=>db.runTransaction(async tx=>{
   const state=stateOf(await tx.get(ref));
   const {next,response}=applySyncOperations(state,input);
   if(next!==state){
    const stateJson=JSON.stringify(next);
    if(Buffer.byteLength(stateJson)>maxStateBytes)throw tooLarge();
    tx.set(ref,{stateJson});
   }
   return response;
  })
 };
}
function send(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 res.end(JSON.stringify(data));
}
export function createCloudApi({verifyToken,allowedUids,storeFor}){
 const allowed=new Set(allowedUids??[]);
 if(!allowed.size||[...allowed].some(uid=>typeof uid!=='string'||!uid||uid.length>128))throw Error('Explicit allowed Firebase UIDs required');
 return http.createServer(async(req,res)=>{
  // No cross-origin browser API and no cookie authentication. Native HTTPS uses bearer tokens.
  if(req.headers.origin||req.headers.cookie){send(res,403,{error:'Unsupported request origin'});return;}
  if(req.url==='/api/health'&&req.method==='GET'){send(res,200,{ok:true});return;}
  if(req.url!=='/api/sync'){send(res,404,{error:'Not found'});return;}
  if(!['GET','POST'].includes(req.method)){send(res,405,{error:'Method not allowed'});return;}
  const auth=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.authorization??'');
  if(!auth||auth[1].length>8192){send(res,401,{error:'Authentication required'});return;}
  let identity;
  try{identity=await verifyToken(auth[1]);}catch(e){
   const invalid=['auth/argument-error','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found'].includes(e?.code);
   send(res,invalid?401:503,{error:invalid?'Authentication required':'Authentication temporarily unavailable'});return;
  }
  if(!identity||!allowed.has(identity.uid)){send(res,403,{error:'Account not allowed'});return;}
  if(req.method==='POST'&&req.headers['x-watchboard-sync']!=='1'){send(res,403,{error:'Sync request rejected'});return;}
  try{
   const store=storeFor(identity.uid);
   const result=req.method==='GET'?await store.read():await store.apply(await readSyncBody(req));
   send(res,200,result);
  }catch(e){
   const status=[400,409,413,415].includes(e?.syncStatus)?e.syncStatus:500;
   send(res,status,{error:status===500?'Sync unavailable':e.message});
  }
 });
}
