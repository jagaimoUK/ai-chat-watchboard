import test from 'node:test';
import assert from 'node:assert/strict';
import {migrationOperations,migrationSource,accountRequest} from './web/migration-source.mjs';
import {standaloneStore,watchStore} from './web/client-sync.mjs';
import {webCard} from './web/shared.mjs';
import {applySyncOperations,emptySyncState} from './sync-store.mjs';
import {cloudConfig} from './web/cloud-config-util.mjs';
class Storage extends Map{getItem(k){return this.get(k)??null;}setItem(k,v){this.set(k,v);}}
const card=(title,id='a')=>webCard({title,url:'https://chatgpt.com/c/'+id,status:'running'},1);
test('standalone migration keeps source, excludes deleted cards and preserves remote duplicate/tombstone',async()=>{
 const storage=new Storage(),src=standaloneStore({storage});
 await src.enqueue([{kind:'upsert',card:card('source A')},{kind:'upsert',card:card('source B','b')},{kind:'upsert',card:card('source C','c')},{kind:'delete',id:card('source C','c').id},{kind:'upsert',card:card('source D','d')}]);
 const rows=await migrationSource({storage,native:true,request:()=>{throw Error('Unexpected network');}});
 const ops=migrationOperations(rows);assert.equal(ops.length,3);
 let state=emptySyncState();
 const request=async(path,body)=>{if(!body)return {entries:state.entries,revision:state.revision};const x=applySyncOperations(state,body);state=x.next;return x.response;};
 const dst=watchStore({storage,origin:'cloud:fixture:alice'});
 await dst.enqueue([{kind:'upsert',card:card('remote A')},{kind:'upsert',card:card('remote B','b')}]);await dst.reconcile(request);
 await dst.enqueue([{kind:'delete',id:card('remote B','b').id}]);await dst.reconcile(request);
 await dst.enqueue(ops);await dst.reconcile(request);
 assert.deepEqual(dst.cards().map(c=>c.title).sort(),['remote A','source D']);assert.equal(src.cards().length,3);
});
test('PC migration fails closed when source authentication fails',async()=>{
 const storage=new Storage();
 await assert.rejects(migrationSource({storage,native:false,origin:'http://127.0.0.1:4788',request:async()=>{throw Object.assign(Error(),{status:403});}}));
 await assert.rejects(migrationSource({storage,native:false,origin:'https://outside.example',request:async()=>{throw Error('Unexpected request');}}),/Invalid source/);
});
test('old account sync cannot send requests with a newly logged-in account',async()=>{
 let current={uid:'alice'},uid='alice',calls=0;
 const session={uid:()=>uid,request:async()=>{calls++;return {entries:[],revision:0};}};
 const request=accountRequest(current,()=>current,session);await request('/api/sync');
 current={uid:'bob'};uid='bob';await assert.rejects(request('/api/sync',{ops:[]}),/Account changed/);assert.equal(calls,1);
});
test('regional Cloud Run origin accepted',()=>{
 assert.ok(cloudConfig({origin:'https://watchboard-123456789.asia-northeast1.run.app',apiKey:'fake-public-key-for-tests-only'}));
});
