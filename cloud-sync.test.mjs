import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createCloudApi,createCloudStore,cloudDocumentKey} from './cloud/api.mjs';
import {webCard} from './web/shared.mjs';
const makeDb=()=>{
 const docs=new Map();let tail=Promise.resolve();
 const snap=key=>({exists:docs.has(key),data:()=>structuredClone(docs.get(key))});
 return {
  collection:name=>({doc:id=>({key:name+'/'+id,get:async()=>snap(name+'/'+id)})}),
  runTransaction:fn=>{
   const run=tail.then(async()=>{
    const writes=new Map();
    const result=await fn({get:async r=>snap(r.key),set:(r,v)=>writes.set(r.key,structuredClone(v))});
    for(const [k,v] of writes)docs.set(k,v);
    return result;
   });
   tail=run.catch(()=>{});return run;
  }
 };
};
const card=title=>webCard({title,url:'https://chatgpt.com/c/cloud-test',status:'running'},1);
const op=(kind,c,baseVersion=0)=>({opId:randomUUID(),kind,id:c.id,baseVersion,card:kind==='delete'?null:c});
test('cloud transaction preserves existing rows, tombstones, retry receipts and account isolation',async()=>{
 const db=makeDb(),a=createCloudStore(db,'alice'),b=createCloudStore(db,'bob'),c=card('A');
 assert.deepEqual(await a.read(),{entries:[],revision:0});
 const first=op('upsert',c);
 const result=await a.apply({ops:[first]});
 assert.equal(result.revision,1);
 assert.deepEqual(await a.apply({ops:[first]}),result);
 assert.deepEqual(await b.read(),{entries:[],revision:0});
 const [one,two]=await Promise.all([a.apply({ops:[op('upsert',card('B'),1)]}),a.apply({ops:[op('upsert',card('C'),1)]})]);
 assert.deepEqual([one.results[0].status,two.results[0].status].sort(),['applied','conflict']);
 await a.apply({ops:[op('delete',c,2)]});
 const migration=await a.apply({ops:[op('migrate',c)]});
 assert.equal(migration.entries[0].card,null);
 assert.equal(migration.results[0].status,'unchanged');
 assert.notEqual(cloudDocumentKey('alice'),cloudDocumentKey('bob'));
});
test('cloud HTTP checks bearer auth and UID before storage, blocks cross origin, rejects bad payload',async t=>{
 const db=makeDb();let calls=0;
 const server=createCloudApi({allowedUids:['alice','bob'],verifyToken:async token=>{
  if(token==='bad.x.y')throw Object.assign(Error(),{code:'auth/id-token-revoked'});
  if(token==='down.x.y')throw Error('network');
  return {uid:token.split('.')[0]};
 },storeFor:uid=>{calls++;return createCloudStore(db,uid);}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port+'/api/sync';
 const get=(token,headers={})=>fetch(url,{headers:{...(token?{Authorization:'Bearer '+token}:{}),...headers}});
 assert.equal((await get()).status,401);
 assert.equal((await get('bad.x.y')).status,401);
 assert.equal((await get('down.x.y')).status,503);
 assert.equal((await get('mallory.x.y')).status,403);
 assert.equal((await get('alice.x.y',{Origin:'https://outside.example'})).status,403);
 assert.equal(calls,0);
 const c=card('private');
 const post=(body,marker='1')=>fetch(url,{method:'POST',headers:{Authorization:'Bearer alice.x.y','Content-Type':'application/json','X-Watchboard-Sync':marker},body:JSON.stringify(body)});
 assert.equal((await post({ops:[op('upsert',c)]},'0')).status,403);
 assert.equal((await post({ops:[]})).status,400);
 assert.equal((await post({ops:[op('upsert',c)]})).status,200);
 const own=await get('alice.x.y');assert.equal(own.headers.get('cache-control'),'no-store');assert.equal((await own.json()).entries[0].card.title,'private');
 assert.deepEqual(await (await get('bob.x.y')).json(),{entries:[],revision:0});
});
test('configuration fails closed if no owner allowlist',()=>{
 assert.throws(()=>createCloudApi({allowedUids:[]}),/UID/);
});
