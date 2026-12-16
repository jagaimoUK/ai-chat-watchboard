import http from 'node:http';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cloudConfig,localMigrationOrigin} from '../web/cloud-config-util.mjs';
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
const assets=new Map([['/','cloud.html'],['/cloud.html','cloud.html'],...['cloud-client.mjs','cloud-session.mjs','cloud-config-util.mjs','migration-source.mjs','platform.mjs','client-sync.mjs','shared.mjs','styles.css'].map(x=>['/'+x,x])]);
const pageHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"};
export function createCloudApi({verifyToken,allowedUids,storeFor,publicConfig=null,migrationOrigin=null,ci=null}){
 const config=publicConfig?cloudConfig(publicConfig):null;
 if(publicConfig&&!config)throw Error('Invalid cloud public configuration');
 if(migrationOrigin&&(!config||!localMigrationOrigin(migrationOrigin)))throw Error('Invalid migration origin');
 const allowed=new Set(allowedUids??[]);
 if(!allowed.size||[...allowed].some(uid=>typeof uid!=='string'||!uid||uid.length>128))throw Error('Explicit allowed Firebase UIDs required');
 return http.createServer(async(req,res)=>{
  if(req.url==='/api/github/workflow-run'){
   if(!ci){send(res,404,{error:'Not found'});return;}
   const status=await ci.webhook(req);
   if(status===204){res.writeHead(204,{'Cache-Control':'no-store'});res.end();}
   else send(res,status,{error:'Webhook unavailable or rejected'});
   return;
  }
  const origin=req.headers.origin, migration=!!migrationOrigin&&origin===migrationOrigin&&req.url==='/api/sync';
  if(origin&&origin!==config?.origin&&!migration){send(res,403,{error:'Unsupported request origin'});return;}
  if(migration){
   res.setHeader('Access-Control-Allow-Origin',migrationOrigin);res.setHeader('Vary','Origin');
   if(req.method==='OPTIONS'){
    const requested=(req.headers['access-control-request-headers']??'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
    if(!['GET','POST'].includes(req.headers['access-control-request-method'])||requested.some(h=>!['authorization','content-type','x-watchboard-sync'].includes(h))){send(res,403,{error:'Unsupported preflight'});return;}
    res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Watchboard-Sync','Cache-Control':'no-store'});res.end();return;
   }
  }
  if(config&&req.method==='GET'){
   if(req.url==='/cloud-config.mjs'){
    res.writeHead(200,{...pageHeaders,'Content-Type':'text/javascript; charset=utf-8'});res.end('export default '+JSON.stringify(config)+';');return;
   }
   const asset=assets.get(req.url);
   if(asset){
    try{const bytes=await readFile(new URL('../web/'+asset,import.meta.url));
     const type=asset.endsWith('.html')?'text/html':asset.endsWith('.css')?'text/css':'text/javascript';
     res.writeHead(200,{...pageHeaders,'Content-Type':type+'; charset=utf-8'});res.end(bytes);}
    catch{send(res,500,{error:'Page unavailable'});}return;
   }
  }
  if(req.headers.cookie){send(res,403,{error:'Unsupported authentication'});return;}
  if(req.url==='/api/health'&&req.method==='GET'){send(res,200,{ok:true});return;}
  const ciRead=req.url==='/api/ci';
  if(req.url!=='/api/sync'&&!ciRead){send(res,404,{error:'Not found'});return;}
  if(ciRead?req.method!=='GET':!['GET','POST'].includes(req.method)){send(res,405,{error:'Method not allowed'});return;}
  const auth=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.authorization??'');
  if(!auth||auth[1].length>8192){send(res,401,{error:'Authentication required'});return;}
  let identity;
  try{identity=await verifyToken(auth[1]);}catch(e){
   const invalid=['auth/argument-error','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found'].includes(e?.code);
   send(res,invalid?401:503,{error:invalid?'Authentication required':'Authentication temporarily unavailable'});return;
  }
  if(!identity||!allowed.has(identity.uid)){send(res,403,{error:'Account not allowed'});return;}
  if(ciRead){
   try{send(res,200,ci?await ci.read():{enabled:false});}
   catch{send(res,503,{error:'CI observations unavailable'});}
   return;
  }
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
