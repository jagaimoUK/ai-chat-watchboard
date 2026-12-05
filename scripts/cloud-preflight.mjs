// Read-only inventory for the Watchboard project. No API, IAM, or billing changes.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';

const project='ai-chat-watchboard', region='asia-northeast1';
const requiredApis=['run.googleapis.com','artifactregistry.googleapis.com','cloudbuild.googleapis.com',
 'firestore.googleapis.com','firebaserules.googleapis.com','firebase.googleapis.com',
 'identitytoolkit.googleapis.com','securetoken.googleapis.com','apikeys.googleapis.com'];
const canRead=x=>x.status===200;
const status=x=>canRead(x)?'ok':x.status===null?'unreachable':'HTTP '+x.status;

export async function inspectCloud({accessToken,email='',requestedApp='',http=fetch}){
 if(typeof accessToken!=='string'||!accessToken||/\s/.test(accessToken))throw Error('A gcloud user access token is required');
 if(email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))throw Error('Invalid test account email');
 const hosts=new Set(['firebase','cloudbilling','identitytoolkit','firestore','serviceusage','firebaserules','run','apikeys']);
 async function read(service,path,lookup){
  if(!hosts.has(service)||!path.startsWith('/'))throw Error('Unexpected Google API');
  try{
   const res=await http('https://'+service+'.googleapis.com'+path,{
    method:lookup?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+accessToken,'X-Goog-User-Project':project,...(lookup?{'Content-Type':'application/json'}:{})},
    ...(lookup?{body:JSON.stringify(lookup)}:{})
   });
   return {status:res.status,data:res.ok?await res.json():{}};
  }catch{return {status:null,data:{}};}
 }
 const fb=await read('firebase','/v1beta1/projects/'+project);
 if(!canRead(fb)||fb.data.projectId!==project||!/^\d+$/.test(fb.data.projectNumber??'')){
  return {project,region,firebase:{status:status(fb),verified:false}};
 }
 const id=fb.data.projectNumber;
 const [billing,auth,db,apis,rules,services,apps]=await Promise.all([
  read('cloudbilling','/v1/projects/'+project+'/billingInfo'),
  read('identitytoolkit','/admin/v2/projects/'+project+'/config'),
  read('firestore','/v1/projects/'+project+'/databases/(default)'),
  read('serviceusage','/v1/projects/'+id+'/services?filter=state%3AENABLED&pageSize=200'),
  read('firebaserules','/v1/projects/'+project+'/releases/cloud.firestore'),
  read('run','/v2/projects/'+project+'/locations/'+region+'/services?pageSize=20'),
  read('firebase','/v1beta1/projects/'+project+'/webApps?pageSize=100')
 ]);
 let apiItems=apis.data.services??[];
 for(let next=apis.data.nextPageToken, n=0;next&&n<5;n++){
  const result=await read('serviceusage','/v1/projects/'+id+'/services?filter=state%3AENABLED&pageSize=200&pageToken='+encodeURIComponent(next));
  if(!canRead(result))break;
  apiItems=apiItems.concat(result.data.services??[]);
  next=result.data.nextPageToken;
  if(!next){apis.data.nextPageToken=null;break;}
 }
 const enabled=new Set(apiItems.map(s=>s.config?.name));
 const candidates=(apps.data.apps??[]).filter(x=>x.state!=='DELETED'&&/^\d+:[0-9]+:web:[a-z\d]+$/i.test(x.appId??''));
 const chosen=(requestedApp?candidates.find(x=>x.appId===requestedApp):candidates.length===1&&!apps.data.nextPageToken?candidates[0]:null);
 let keyReport={status:'not selected'};
 if(chosen){
  const config=await read('firebase','/v1beta1/projects/'+project+'/webApps/'+encodeURIComponent(chosen.appId)+'/config');
  keyReport={status:status(config),webKeyPresent:typeof config.data.apiKey==='string'&&config.data.apiKey.length>0};
  if(canRead(config)&&config.data.projectId===project&&keyReport.webKeyPresent&&/^[a-z\d-]{10,128}$/i.test(chosen.apiKeyId??'')){
   const meta=await read('apikeys','/v2/projects/'+id+'/locations/global/keys/'+chosen.apiKeyId);
   const x=meta.data.restrictions??{};
   keyReport={...keyReport,restrictionsStatus:status(meta),apiTargets:(x.apiTargets??[]).map(v=>v.service),
    applicationRestriction:['browserKeyRestrictions','serverKeyRestrictions','androidKeyRestrictions','iosKeyRestrictions'].find(k=>Object.hasOwn(x,k))??null};
  }
 }
 const lookup=email?await read('identitytoolkit','/v1/projects/'+project+'/accounts:lookup',{email:[email]}):null;
 const account=lookup?.data.users?.length===1?lookup.data.users[0]:null;
 const serviceRows=(services.data.services??[]).filter(s=>s.name?.split('/').at(-1)==='ai-chat-watchboard');
 return {
  project,region,firebase:{status:'ok',verified:true},
  billing:{status:status(billing),enabled:billing.data.billingEnabled??null,blazeConsoleVerificationNeeded:true},
  authentication:{status:status(auth),emailPassword:auth.data.signIn?.email?.enabled??null,
   passwordRequired:auth.data.signIn?.email?.passwordRequired??null,accountLookup:lookup?status(lookup):'not requested',
   uidVerified:typeof account?.localId==='string'&&!!account.localId,accountDisabled:account?.disabled??null},
  firestore:{status:status(db),location:db.data.locationId??null,type:db.data.type??null,activeRulesStatus:status(rules)},
  services:{status:status(apis),listComplete:canRead(apis)&&!apis.data.nextPageToken,
   requiredNotObserved:requiredApis.filter(x=>!enabled.has(x))},
  run:{status:status(services),matchingServices:serviceRows.length,paginated:!!services.data.nextPageToken},
  webApps:{status:status(apps),activeCandidates:candidates.length,paginated:!!apps.data.nextPageToken,apiKey:keyReport}
 };
}

async function cli(){
 const get=promisify(execFile);
 let accessToken;
 try{
  // Full output is captured in memory, not forwarded to logs, stdout or another process.
  const runtime=process.platform==='win32'?'cmd.exe':'gcloud';
  const args=process.platform==='win32'?['/d','/c','gcloud','auth','print-access-token','--quiet']:['auth','print-access-token','--quiet'];
  const r=await get(runtime,args,{timeout:20000,maxBuffer:65536});
  accessToken=r.stdout.trim();
 }catch{
  console.error('Cloud CLI sign-in is unavailable. Use an already authenticated gcloud session for the intended Google account.');
  process.exitCode=2;return;
 }
 const report=await inspectCloud({accessToken,email:process.env.WATCHBOARD_PREFLIGHT_EMAIL,requestedApp:process.env.WATCHBOARD_PREFLIGHT_APP_ID});
 console.log(JSON.stringify(report,null,2));
 if(!report.firebase.verified)process.exitCode=3;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 cli().catch(()=>{console.error('Preflight stopped; no settings were changed.');process.exitCode=1;});
}
