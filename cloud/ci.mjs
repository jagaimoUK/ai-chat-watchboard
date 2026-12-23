import {createHmac,timingSafeEqual} from 'node:crypto';

const bucket='watchboardCiSignalsV1', ttl=600000, replayWindow=3600000, limit=40;
const maxBytes=512*1024, gitRoot='https://api.github.com/repos/';
const validSha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const repoRe=/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
const branchRe=/^[A-Za-z0-9_-]+(?:[./][A-Za-z0-9_-]+)*$/;
const deliveryRe=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const number=n=>Number.isSafeInteger(n)&&n>0;
const date=x=>typeof x==='string'?Date.parse(x):NaN;
const allowedConclusion=new Set(['success','failure','cancelled','skipped','neutral','timed_out','action_required','stale','startup_failure']);
const validBranch=x=>typeof x==='string'&&x.length<=128&&branchRe.test(x);

export function parseCiConfig(env){
 const secret=env.WATCHBOARD_GITHUB_WEBHOOK_SECRET, raw=env.WATCHBOARD_GITHUB_CI_TARGETS;
 if(!secret||!raw)return null;
 if(typeof secret!=='string'||Buffer.byteLength(secret)<32||Buffer.byteLength(secret)>512)
  throw Error('Invalid Watchboard webhook configuration');
 const values=raw.trim().split(',');
 if(values.length>2)throw Error('Watchboard CI supports at most two targets');
 const targets=values.map(item=>{
  const [repo,id,kind,ref,...extra]=item.trim().split(':');
  if(extra.length||!repoRe.test(repo)||repo.endsWith('/.')||repo.endsWith('/..')||!number(Number(id))||
     !/^[1-9][0-9]*$/.test(id)||!(kind==='pr'&&/^[1-9][0-9]*$/.test(ref)&&number(Number(ref))||kind==='branch'&&validBranch(ref)))
   throw Error('Invalid Watchboard CI target');
  return {repo:repo.toLowerCase(),repoId:Number(id),kind,ref};
 });
 if(new Set(targets.map(t=>t.repo+':'+t.kind+':'+t.ref)).size!==targets.length||
    targets.some(t=>targets.some(other=>(t.repo===other.repo)!==(t.repoId===other.repoId))))
  throw Error('Conflicting Watchboard CI targets');
 return {secret,targets};
}

async function rawBody(req){
 const length=req.headers['content-length'];
 if(length&&(!/^[0-9]+$/.test(length)||Number(length)>maxBytes))return null;
 try{
  const chunks=[];let total=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
   total+=chunk.length;if(total>maxBytes)return null;
   chunks.push(chunk);
  }
  return Buffer.concat(chunks,total);
 }catch{return null;}
}
const single=(req,name)=>req.headersDistinct?.[name]?.length===1?req.headersDistinct[name][0]:null;
export function createCiSignalStore(db){
 const ref=id=>db.collection(bucket).doc(String(id));
 return {
  async read(id){const snap=await ref(id).get();const n=snap.exists?snap.data().version:0;
   if(!Number.isSafeInteger(n)||n<0)throw Error('Unverified CI signal store');return n;},
  accept:(id,event,now)=>db.runTransaction(async tx=>{
   const row=ref(id),snap=await tx.get(row),state=snap.exists?snap.data():{version:0,events:[]};
   if(!Number.isSafeInteger(state.version)||state.version<0||!Array.isArray(state.events)||state.events.length>limit)
    throw Error('Unverified CI signal store');
   // The high-water mark persists even if the bounded delivery ring evicts
   // a run. Older out-of-order deliveries are only stale refresh hints.
   const last=state.highWater;
   if(last&&(event.updated<last.updated||event.updated===last.updated&&
       (event.run<last.run||event.run===last.run&&event.attempt<=last.attempt)))return false;
   const events=state.events.filter(e=>number(e.run)&&number(e.attempt)&&number(e.updated)&&e.updated>=now-replayWindow);
   if(events.some(e=>e.delivery===event.delivery||e.run===event.run&&
       (e.attempt>=event.attempt||e.updated>event.updated)))return false;
   if(!Number.isSafeInteger(state.version+1))throw Error('CI signal version exhausted');
   tx.set(row,{version:state.version+1,highWater:{updated:event.updated,run:event.run,attempt:event.attempt},events:[event,...events.filter(e=>e.run!==event.run)].slice(0,limit)});
   return true;
  })
 };
}

export function createCi({secret,targets,store,request=fetch,now=Date.now}){
 const cache=new Map(), requests=[], decoder=new TextDecoder('utf-8',{fatal:true});
 function tracked(run,target){
  return (target.kind==='branch'&&run.event==='push'&&run.head_branch===target.ref)||
    (target.kind==='pr'&&run.event==='pull_request'&&Array.isArray(run.pull_requests)&&
      run.pull_requests.slice(0,100).some(pr=>pr?.number===Number(target.ref)&&pr.base?.repo?.id===target.repoId));
 }
 async function webhook(req){
  if(req.method!=='POST')return 405;
  if(req.headers.origin||req.headers.cookie||req.headers.authorization)return 403;
  const sig=single(req,'x-hub-signature-256'),delivery=single(req,'x-github-delivery');
  const kind=single(req,'x-github-event')??'';
  if(!sig||!/^sha256=[a-f0-9]{64}$/.test(sig)||!deliveryRe.test(delivery??''))return 401;
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(single(req,'content-type')??'')||
     req.headers['content-encoding'])return 415;
  const body=await rawBody(req);if(!body)return 413;
  const expected=createHmac('sha256',secret).update(body).digest();
  if(!timingSafeEqual(expected,Buffer.from(sig.slice(7),'hex')))return 401;
  if(kind!=='workflow_run')return 204; // GitHub ping and other events are not state.
  let p;
  try{p=JSON.parse(decoder.decode(body));}catch{return 400;}
  const repo=p?.repository, run=p?.workflow_run;
  if(p?.action!=='completed')return 204;
  const matching=targets.filter(t=>repo?.id===t.repoId&&typeof repo.full_name==='string'&&repo.full_name.toLowerCase()===t.repo);
  const updated=date(run?.updated_at), at=now();
  if(!matching.length||repo?.private!==false||run?.repository?.id!==repo.id||run?.head_repository?.id!==repo.id||
     !number(run.id)||!number(run.run_attempt)||run.status!=='completed'||!validSha(run.head_sha)||
     !(updated>=at-replayWindow&&updated<=at+60000)||!matching.some(t=>tracked(run,t)))return 204;
  try{await store.accept(repo.id,{delivery:delivery.toLowerCase(),run:run.id,attempt:run.run_attempt,updated},at);return 204;}
  catch{return 503;} // Polling on readers' next reconciliation still works.
 }
 async function get(url){
  const at=now();
  while(requests.length&&requests[0]<=at-3600000)requests.shift();
  if(requests.length>=48)throw Error('GitHub CI observation budget reached');
  requests.push(at);
  const res=await request(url,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
                            redirect:'error',signal:AbortSignal.timeout(4000),cache:'no-store'});
  if(!res.ok)throw Error('GitHub CI data unavailable');
  return res.json();
 }
 async function head(t,base){
  const doc=await get(base+(t.kind==='pr'?'/pulls/':'/branches/')+encodeURIComponent(t.ref));
  if(t.kind==='pr'){
   if(doc?.number!==Number(t.ref)||doc.state!=='open'||doc.head?.repo?.id!==t.repoId||doc.base?.repo?.id!==t.repoId||
      !validSha(doc.head.sha)||!validBranch(doc.head.ref))throw Error('Unverified PR head');
   return {sha:doc.head.sha,branch:doc.head.ref};
  }
  if(doc?.name!==t.ref||!validSha(doc.commit?.sha))throw Error('Unverified branch head');
  return {sha:doc.commit.sha,branch:t.ref};
 }
 async function reconcile(t){
  const base=gitRoot+t.repo, [repo,h]=await Promise.all([get(base),head(t,base)]);
  if(repo?.private!==false||repo.id!==t.repoId||typeof repo.full_name!=='string'||repo.full_name.toLowerCase()!==t.repo)
   throw Error('Unverified public repository');
  const event=t.kind==='pr'?'pull_request':'push';
  const data=await get(base+'/actions/runs?'+new URLSearchParams({head_sha:h.sha,event,per_page:'30'}));
  const confirmed=await head(t,base);
  if(h.sha!==confirmed.sha||h.branch!==confirmed.branch)throw Error('Changed commit during reconciliation');
  const runs=data?.workflow_runs,total=data?.total_count;
  if(!Array.isArray(runs)||!Number.isSafeInteger(total)||total<0||runs.length>30||runs.length>total)throw Error('Unverified CI response');
  const latest=new Map(), conflicts=new Set();
  let incomplete=total!==runs.length;
  for(const run of runs){
   if(run?.head_sha!==h.sha||run.head_branch!==h.branch||!tracked(run,t)||
      run.repository?.id!==t.repoId||run.head_repository?.id!==t.repoId||
      !number(run.id)||!number(run.workflow_id)||!number(run.run_number)||!number(run.run_attempt)){
    incomplete=true;continue;
   }
   const old=latest.get(run.workflow_id);
   if(!old||run.run_number>old.run_number||run.run_number===old.run_number&&run.run_attempt>old.run_attempt)
    {latest.set(run.workflow_id,run);conflicts.delete(run.workflow_id);}
   else if(run.run_number===old.run_number&&run.run_attempt===old.run_attempt&&
      (run.id!==old.id||run.status!==old.status||run.conclusion!==old.conclusion)){
     // Only conflicts in the latest rank affect this workflow. Keep the reference deterministic.
     conflicts.add(run.workflow_id);
     if(run.id<old.id)latest.set(run.workflow_id,run);
    }
  }
  const checks=[...latest.values()].sort((a,b)=>a.workflow_id-b.workflow_id).map(run=>{
   const status=conflicts.has(run.workflow_id)?'unknown':run.status==='completed'?(allowedConclusion.has(run.conclusion)?run.conclusion:'unknown'):
      ['queued','in_progress','requested','waiting','pending'].includes(run.status)?run.status:'unknown';
   if(status==='unknown')incomplete=true;
   return {id:run.id,status};
  });
  return {sha:h.sha,checks,incomplete,checkedAt:now()};
 }
 function readTarget(target,version,at){
  const k=target.repo+' '+target.kind+' '+target.ref, prev=cache.get(k);
  if(prev?.pending)return prev.pending;
  if(prev&&at<prev.next&&((version??prev.version)===prev.version||at<prev.started+60000))
   return Promise.resolve(prev.value);
  const entry={version,next:at+ttl,started:at};
  entry.pending=(async()=>{
   try{entry.value={repo:target.repo,kind:target.kind,ref:target.ref,state:'observed',...await reconcile(target)};}
   catch{entry.value={repo:target.repo,kind:target.kind,ref:target.ref,state:'unavailable'};}
   return entry.value;
  })().finally(()=>{delete entry.pending;});
  cache.set(k,entry);return entry.pending;
 }
 async function read(){
  const at=now(), versions=new Map();
  for(const t of targets){
   if(!versions.has(t.repoId)){
    try{versions.set(t.repoId,await store.read(t.repoId));}
    catch{versions.set(t.repoId,null);}
   }
  }
  return {enabled:true,targets:await Promise.all(targets.map(t=>readTarget(t,versions.get(t.repoId),at)))};
 }
 return {webhook,read};
}
