import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSyncStore} from './sync-store.mjs';
import {webCard} from './web/shared.mjs';
import {authDenied,legacyCards,legacyKey,nativeOrigin,statusEvents,watchStore,standaloneStore} from './web/client-sync.mjs';

const origin='https://pc.user-network.ts.net';
const card=(title='α',id='chat-1',status='running')=>webCard({title,url:'https://chatgpt.com/c/'+id,status},1);
class Storage extends Map{getItem(k){return this.get(k)??null;}setItem(k,v){this.set(k,v);}}
const testing=async t=>{
 const dir=await mkdtemp(join(tmpdir(),'watchboard-client-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const server=createSyncStore(dir);
 return {server,request:(path,body)=>{assert.equal(path,'/api/sync');return body?server.apply(body):server.read();}};
};
test('only Tailscale Serve origins, no normalized credentials, paths or default port',()=>{
 for(const x of [origin,origin+'/',origin.toUpperCase()])assert.equal(nativeOrigin(x),origin);
 for(const x of ['https://foo.ts.net','http://pc.user-network.ts.net','https://pc.user-network.ts.net:443','https://pc.user-network.ts.net/?','https://pc.user-network.ts.net/#','https://pc.user-network.ts.net/sync','https://user@pc.user-network.ts.net','https://pc.user-network.ts.net.evil.com','https://pc.user-network.ts.net../','https://-pc.user.ts.net','https://pc.user.ts.net\\@example.org'])assert.equal(nativeOrigin(x),null,x);
 assert.ok(authDenied({status:403}));assert.ok(!authDenied({status:404}));
});
test('offline reload, automatic old local migration, desktop/new-phone edit and delete',async t=>{
 const {request}=await testing(t);
 const pcStorage=new Storage(), phoneStorage=new Storage();
 const old=JSON.stringify([card()]);pcStorage.setItem(legacyKey,old);
 const createPC=()=>watchStore({storage:pcStorage,origin:'http://127.0.0.1:4788',legacy:legacyCards(pcStorage)});
 const createPhone=()=>watchStore({storage:phoneStorage,origin});
 let pc=createPC(),phone=createPhone();
 assert.deepEqual(pc.cards(),[card()]);assert.deepEqual(phone.cards(),[]);
 await assert.rejects(pc.reconcile(async()=>{throw Error('offline');}));
 pc=createPC();assert.equal(pc.pending(),1);assert.equal(pcStorage.getItem(legacyKey),old);
 await pc.reconcile(request);assert.equal(pc.pending(),0);
 await phone.reconcile(request);assert.equal(phone.cards()[0].title,'α');
 await phone.enqueue([{kind:'upsert',card:card('編集','chat-1','done')}]);
 phone=createPhone();assert.equal(phone.cards()[0].title,'編集');
 await phone.reconcile(request);await pc.reconcile(request);
 assert.equal(pc.cards()[0].status,'done');
 await pc.enqueue([{kind:'delete',id:card().id}]);await pc.reconcile(request);await phone.reconcile(request);
 assert.deepEqual(phone.cards(),[]);
 assert.deepEqual(createPC().cards(),[]);
 assert.equal(pcStorage.getItem(legacyKey),old);
});
test('same storage keeps second server private, stale legacy cannot resurrect deletions',async t=>{
 const {request}=await testing(t);
 const s=new Storage();
 const one=watchStore({storage:s,origin});
 await one.enqueue([{kind:'upsert',card:card()}]);await one.reconcile(request);
 await one.enqueue([{kind:'delete',id:card().id}]);await one.reconcile(request);
 const two=watchStore({storage:s,origin:'https://other.user-network.ts.net'});
 assert.deepEqual(two.cards(),[]);assert.equal(two.pending(),0);
 const old=watchStore({storage:new Storage(),origin,legacy:[card()]});
 await old.reconcile(request);
 assert.deepEqual(old.cards(),[]);assert.equal(old.conflicts().length,1);
});
test('lost response retries do not clobber another device; own chained offline edits are retained',async t=>{
 const {request}=await testing(t);
 const s=new Storage(),a=watchStore({storage:s,origin}),b=watchStore({storage:new Storage(),origin});
 await a.enqueue([{kind:'upsert',card:card('A1')},{kind:'upsert',card:card('A2')}]);
 let lost=false;
 await assert.rejects(a.reconcile(async (path,body)=>{const result=await request(path,body);if(body&&!lost){lost=true;throw Error('lost response');}return result;}));
 assert.equal(a.pending(),2);
 await b.reconcile(request);assert.equal(b.cards()[0].title,'A1');
 await b.enqueue([{kind:'upsert',card:card('B3')}]);await b.reconcile(request);
 await a.reconcile(request);assert.equal(a.pending(),0);assert.equal(a.cards()[0].title,'B3');
 assert.equal(a.conflicts()[0].card.title,'A2');
 await a.enqueue([{kind:'upsert',card:card('A4')},{kind:'upsert',card:card('A5')}]);await a.reconcile(request);
 await b.reconcile(request);assert.equal(b.cards()[0].title,'A5');
});
test('an edit open before newer remote data conflicts rather than overriding it',async t=>{
 const {request}=await testing(t);
 const a=watchStore({storage:new Storage(),origin}),b=watchStore({storage:new Storage(),origin});
 await a.enqueue([{kind:'upsert',card:card('A')}]);await a.reconcile(request);
 const version=a.versionFor(card().id);
 await b.reconcile(request);await b.enqueue([{kind:'upsert',card:card('B')}]);await b.reconcile(request);
 await a.reconcile(request);assert.ok(a.versionFor(card().id)>version);
 await a.enqueue([{kind:'upsert',card:card('stale'),baseVersion:version}]);await a.reconcile(request);
 assert.equal(a.cards()[0].title,'B');assert.equal(a.conflicts()[0].card.title,'stale');
});
test('refused persistence leaves local state unchanged and old-server 404 preserves queue',async()=>{
 const s=new Storage(),a=watchStore({storage:s,origin});const store=s.setItem;
 s.setItem=()=>{throw Error('quota');};
 await assert.rejects(a.enqueue([{kind:'upsert',card:card()}]));assert.equal(a.pending(),0);assert.deepEqual(a.cards(),[]);
 s.setItem=store;
 await a.enqueue([{kind:'upsert',card:card()}]);
 await assert.rejects(a.reconcile(async()=>{throw Object.assign(Error(),{status:404});}));
 assert.equal(a.pending(),1);assert.deepEqual(a.cards(),[card()]);
});
function view(t,state='ok',...statuses){return {local:{seenAt:t,state,rows:statuses.map(([id,status])=>({id,status}))}};}
test('only fresh observed active-to-terminal transitions trigger title-free notifications',()=>{
 const a=view(1,'ok',['one','running'],['two','queued'],['three','running'],['disappeared','running'],['idle','idle']);
 const b=view(2,'ok',['one','done'],['two','stopped'],['three','failed'],['new','done'],['idle','idle']);
 assert.deepEqual(statusEvents(a,b),['done','stopped','failed']);
 assert.deepEqual(statusEvents(null,b),[]);
 assert.deepEqual(statusEvents(a,view(2,'unavailable',['one','done'])),[]);
 assert.deepEqual(statusEvents(a,view(1,'ok',['one','done'])),[]);
 assert.deepEqual(statusEvents(b,b),[]);
});
test('replaced or rolled-back PC store never erases a newer local state or sends its outbox',async t=>{
 const {request}=await testing(t);
 const a=watchStore({storage:new Storage(),origin});
 await a.enqueue([{kind:'upsert',card:card('Already saved') }]);await a.reconcile(request);
 const newer=card('Unsynced update');
 await a.enqueue([{kind:'upsert',card:newer}]);
 let requests=0;
 await assert.rejects(a.reconcile(async (_,body)=>{
  assert.equal(body,undefined);requests++;
  return {entries:[],revision:0};
 }),e=>e.code==='SERVER_ROLLBACK');
 assert.equal(requests,1);assert.equal(a.pending(),1);
 assert.deepEqual(a.cards(),[newer]);
});

test('standalone bookmarks persist without remote requests; connected data stays separate',async()=>{
 const s=new Storage(),a=standaloneStore({storage:s});
 await a.enqueue([{kind:'upsert',card:card()}]);
 assert.deepEqual(standaloneStore({storage:s}).cards(),[card()]);
 const b=watchStore({storage:s,origin});
 assert.deepEqual(b.cards(),[]);
 const v=a.versionFor(card().id);
 await a.enqueue([{kind:'upsert',card:card('Edited'),baseVersion:v}]);
 await assert.rejects(a.enqueue([{kind:'delete',id:card().id,baseVersion:v}]));
 const reopened=standaloneStore({storage:s});
 assert.equal(reopened.cards()[0].title,'Edited');
 const write=s.setItem;s.setItem=()=>{throw Error('quota');};
 await assert.rejects(reopened.enqueue([{kind:'delete',id:card().id}]));
 assert.equal(reopened.cards().length,1);
 s.setItem=write;
 await reopened.enqueue([{kind:'delete',id:card().id}]);
 assert.deepEqual(standaloneStore({storage:s}).cards(),[]);
 assert.equal(reopened.pending(),0);
});
