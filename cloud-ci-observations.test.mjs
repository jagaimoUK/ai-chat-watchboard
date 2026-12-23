import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHmac,randomUUID} from 'node:crypto';
import {createCi,createCiSignalStore,parseCiConfig} from './cloud/ci.mjs';
import {createCloudApi} from './cloud/api.mjs';

const repo={id:423,full_name:'owner/repo',private:false},secret='synthetic-fixture-secret--123456789012';
const headA='a'.repeat(40),headB='b'.repeat(40);
const target={repo:'owner/repo',repoId:repo.id,kind:'pr',ref:'313'};
const OPTIONS={allowedUids:['owner'],verifyToken:async token=>({uid:token.split('.')[0]}),
 storeFor:()=>({read:async()=>({entries:[],revision:0})})};
const auth={Authorization:'Bearer owner.test.fixture'};
function fakeDb(){
 const docs=new Map(); let tail=Promise.resolve();
 const snapshot=key=>({exists:docs.has(key),data:()=>structuredClone(docs.get(key))});
 return {docs,collection:c=>({doc:id=>({key:c+'/'+id,get:async()=>snapshot(c+'/'+id)})}),
  runTransaction(fn){const flight=tail.then(async()=>{
   const writes=new Map();
   const result=await fn({get:async r=>snapshot(r.key),set:(r,v)=>writes.set(r.key,structuredClone(v))});
   for(const [k,v] of writes)docs.set(k,v);
   return result;
  });tail=flight.catch(()=>{});return flight;}
 };
}
async function server(t,ci){
 const s=createCloudApi({...OPTIONS,ci});s.listen(0,'127.0.0.1');await once(s,'listening');
 t.after(()=>new Promise(r=>s.close(r)));
 return 'http://127.0.0.1:'+s.address().port;
}
function item(sha=headA,extra={}){
 return {id:101,workflow_id:11,run_number:22,run_attempt:1,head_sha:sha,head_branch:'release/ci',
  event:'pull_request',repository:repo,head_repository:repo,pull_requests:[{number:313,base:{repo}}],
  status:'completed',conclusion:'success',...extra};
}
function payload(at,run={},more={}){
 return {action:'completed',repository:repo,workflow_run:item(headA,{...run,updated_at:new Date(at).toISOString(),
  pull_requests:[{number:313,base:{repo}}]}),...more};
}
function sender(root){
 return (value,{uuid=randomUUID(),kind='workflow_run',headers={},body=JSON.stringify(value),key=secret}={})=>{
  const sig='sha256='+createHmac('sha256',key).update(body).digest('hex');
  return fetch(root+'/api/github/workflow-run',{method:'POST',body,headers:{'content-type':'application/json',
   'x-hub-signature-256':sig,'x-github-delivery':uuid,'x-github-event':kind,...headers}});
 };
}
function fixture({clock={now:Date.parse('2026-12-16T04:47:00Z')},dynamic={head:headA,runs:[item()]},db=fakeDb()}={}){
 const requestLog=[];
 const store=createCiSignalStore(db);
 const ci=createCi({secret,targets:[target],store,now:()=>clock.now,request:async(url,{redirect,headers})=>{
  assert.equal(redirect,'error');
  assert(!headers.Authorization && !headers.Cookie);
  const parsed=new URL(url);requestLog.push(parsed);
  assert.equal(parsed.origin,'https://api.github.com');
  if(dynamic.fail)return new Response('{}',{status:503});
  if(parsed.pathname==='/repos/owner/repo')return Response.json(repo);
  if(parsed.pathname.endsWith('/pulls/313')){
   const sha=dynamic.heads?.shift()??dynamic.head;
   return Response.json({number:313,state:'open',head:{sha,ref:'release/ci',repo},base:{repo}});
  }
  assert.match(parsed.pathname,/\/actions\/runs$/);
  assert.equal(parsed.searchParams.get('head_sha'),dynamic.head);
  assert.equal(parsed.searchParams.get('event'),'pull_request');
  return Response.json({total_count:dynamic.total??dynamic.runs.length,workflow_runs:dynamic.runs});
 }});
 return {ci,clock,dynamic,store,db,requestLog};
}

test('requires explicit secret and valid bounded targets; default endpoint is off and display still requires auth',async t=>{
 assert.equal(parseCiConfig({}),null);
 assert.equal(parseCiConfig({WATCHBOARD_GITHUB_CI_TARGETS:'owner/repo:423:branch:main'}),null);
 const env={WATCHBOARD_GITHUB_WEBHOOK_SECRET:secret};
 assert.throws(()=>parseCiConfig({...env,WATCHBOARD_GITHUB_CI_TARGETS:'https://evil:423:branch:main'}));
 assert.throws(()=>parseCiConfig({...env,WATCHBOARD_GITHUB_CI_TARGETS:'owner/repo:423:branch:../secret'}));
 assert.deepEqual(parseCiConfig({...env,WATCHBOARD_GITHUB_CI_TARGETS:'Owner/Repo:423:pr:313'}).targets,[target]);
 const off=await server(t,null),post=sender(off);
 assert.equal((await post({})).status,404);
 assert.equal((await fetch(off+'/api/ci')).status,401);
 assert.deepEqual(await (await fetch(off+'/api/ci',{headers:auth})).json(),{enabled:false});
 assert.equal((await fetch(off+'/api/ci',{method:'POST',headers:auth})).status,405);
});

test('HMAC authenticates exact bytes, allows only the intended completed run subset, stores no payload data',async t=>{
 const f=fixture(),root=await server(t,f.ci),post=sender(root),now=f.clock.now;
 const valid=payload(now);
 assert.equal((await post(valid,{key:'wrong'})).status,401);
 const sig='sha256='+createHmac('sha256',secret).update(JSON.stringify(valid)).digest('hex');
 assert.equal((await post(valid,{body:JSON.stringify(valid)+' ',headers:{'x-hub-signature-256':sig}})).status,401);
 assert.equal((await post(valid,{headers:{Origin:'https://untrusted.example'}})).status,403);
 assert.equal((await post(valid,{body:'x'.repeat(513*1024)})).status,413);
 assert.equal((await post(valid,{body:'{'})).status,400);
 assert.equal((await post(valid,{kind:'ping'})).status,204);
 assert.equal((await post(payload(now,{status:'queued'}))).status,204);
 assert.equal((await post(payload(now,{}, {repository:{...repo,id:424}}))).status,204);
 assert.equal((await post(payload(now,{head_repository:{...repo,id:424}}))).status,204);
 assert.equal((await post(payload(now-3600001))).status,204);
 assert.equal(await f.store.read(repo.id),0);
 const uuid=randomUUID();
 const receipts=await Promise.all([post(valid,{uuid}),post(valid,{uuid}),post(valid)]);
 assert(receipts.every(r=>r.status===204));
 assert.equal(await f.store.read(repo.id),1);
 assert.equal(f.requestLog.length,0,'Webhook does not call GitHub or deploy');
 const stored=[...f.db.docs.values()][0].events;
 assert.deepEqual(Object.keys(stored[0]).sort(),['attempt','delivery','run','updated']);
 assert.equal((await post(payload(now,{run_attempt:2}))).status,204);
 assert.equal((await post(payload(now+10,{run_attempt:1}))).status,204);
 assert.equal(await f.store.read(repo.id),2);
 // Old deliveries cannot invalidate even after the bounded ring evicts them.
 for(let i=0;i<42;i++)assert.equal((await post(payload(now+1+i,{id:200+i}))).status,204);
 assert.equal(await f.store.read(repo.id),44);
 assert.equal((await post(valid)).status,204);
 assert.equal(await f.store.read(repo.id),44);
 assert.equal([...f.db.docs.values()][0].events.length,40);

});

test('reads all observed current-head runs, retains rerun failure/pending, and never treats an old success as current',async t=>{
 const f=fixture(),root=await server(t,f.ci),post=sender(root);
 const get=async()=>await (await fetch(root+'/api/ci',{headers:auth})).json();
 const old=await get();
 assert.deepEqual(old.targets[0].checks,[{id:101,status:'success'}]);
 assert.equal(f.requestLog.length,4);
 assert.equal((await fetch(root+'/api/ci')).status,401);
 assert.equal((await fetch(root+'/api/ci',{headers:{Authorization:'Bearer outsider.test.fixture'}})).status,403);
 assert.equal((await fetch(root+'/api/ci',{headers:{...auth,Origin:'https://else.example'}})).status,403);
 assert.equal(f.requestLog.length,4);
 f.clock.now+=65000;
 f.dynamic.head=headB;
 f.dynamic.runs=[item(headB,{id:202}),item(headB,{id:202,run_attempt:2,conclusion:'failure'}),
  item(headB,{id:203,workflow_id:12,status:'in_progress',conclusion:null}),item(headA,{id:102,workflow_id:13}),
  item(headB,{id:204,workflow_id:14,pull_requests:[{number:314,base:{repo}}]})];
 f.dynamic.total=36;
 // A late notification of the OLD head is just a reconciliation hint.
 assert.equal((await post(payload(f.clock.now,{run_attempt:2}))).status,204);
 const latest=(await get()).targets[0];
 assert.equal(latest.sha,headB);
 assert.equal(latest.incomplete,true);
 assert.deepEqual(latest.checks,[{id:202,status:'failure'},{id:203,status:'in_progress'}]);
 assert.equal(Object.hasOwn(latest,'mergeReady'),false);
 assert.equal(f.requestLog.length,8);
});

test('missed notification fallback and HEAD movement do not turn unavailable or stale into success',async()=>{
 const f=fixture();
 assert.equal((await f.ci.read()).targets[0].state,'observed');
 f.clock.now+=600001;
 f.dynamic.heads=[headA,headB];
 const moving=(await f.ci.read()).targets[0];
 assert.equal(moving.state,'unavailable');
 assert.equal(Object.hasOwn(moving,'checks'),false);
 f.clock.now+=600001;
 f.dynamic.head=headB;f.dynamic.runs=[];
 const empty=(await f.ci.read()).targets[0];
 assert.equal(empty.sha,headB);
 assert.deepEqual(empty.checks,[]);
 f.clock.now+=600001;
 f.dynamic.fail=true;
 assert.deepEqual((await f.ci.read()).targets[0],{repo:target.repo,kind:target.kind,ref:target.ref,state:'unavailable'});
});

test('repeated events do not remove the shared per-process budget for public REST',async()=>{
 const f=fixture();
 for(let i=0;i<13;i++){
  f.clock.now+=65000;
  await f.store.accept(repo.id,{delivery:randomUUID(),run:300+i,attempt:1,updated:f.clock.now},f.clock.now);
  const result=(await f.ci.read()).targets[0];
  assert.equal(result.state,i<12?'observed':'unavailable');
 }
 assert.equal(f.requestLog.length,48);
});

test('conflicting copies of the latest workflow run never claim a definite result',async()=>{
 const cases=[
  [[item(),item(headA,{status:'in_progress'})],'unknown',true],
  [[item(headA,{status:'in_progress'}),item()],'unknown',true],
  [[item(),item(headA,{conclusion:'failure'})],'unknown',true],
  [[item(),item()],'success',false],
  [[item(),item(headA,{status:'in_progress'}),item(headA,{run_attempt:2,conclusion:'failure'})],'failure',false],
  [[item(headA,{run_attempt:2}),item(headA,{status:'in_progress'}),item()],'success',false],
  [[item(headA,{status:'queued',conclusion:'success'})],'queued',false],
 ];
 for(const [runs,status,incomplete] of cases){
  const f=fixture({dynamic:{head:headA,runs}});
  const observation=(await f.ci.read()).targets[0];
  assert.deepEqual(observation.checks,[{id:101,status}]);
  assert.equal(observation.incomplete,incomplete);
  assert.equal(Object.hasOwn(observation,'mergeReady'),false);
 }
});

test('latest CI observation is independent of response order and preserves actual missing rows',async()=>{
 const old=item(),conflict=item(headA,{status:'in_progress'}),newer=item(headA,{id:102,run_attempt:2,conclusion:'failure'});
 const permutations=[[old,conflict,newer],[old,newer,conflict],[conflict,old,newer],
  [conflict,newer,old],[newer,old,conflict],[newer,conflict,old]];
 for(const runs of permutations){
  const complete=(await fixture({dynamic:{head:headA,runs}}).ci.read()).targets[0];
  assert.deepEqual(complete.checks,[{id:102,status:'failure'}]);
  assert.equal(complete.incomplete,false);
  const partial=(await fixture({dynamic:{head:headA,runs,total:4}}).ci.read()).targets[0];
  assert.deepEqual(partial.checks,complete.checks);
  assert.equal(partial.incomplete,true);
 }
 const a=item(headA,{id:104}),b=item(headA,{id:103}),c=item(headA,{id:105,conclusion:'failure'});
 for(const runs of [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]]){
  const observation=(await fixture({dynamic:{head:headA,runs}}).ci.read()).targets[0];
  assert.deepEqual(observation.checks,[{id:103,status:'unknown'}]);
  assert.equal(observation.incomplete,true);
 }
});
