import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import http from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createSyncStore} from './sync-store.mjs';
import {createWatchboard,getOptions} from './server.mjs';
import {localSnapshot,cloudSnapshot} from './sources.mjs';
import {webCard} from './web/shared.mjs';

const host='desk.example.ts.net', user='tester@example.invalid';
const card=webCard({title:'テスト用',url:'https://chatgpt.com/c/synthetic-chat?tracking=ignore#ignore',status:'running'},1000);
const op=(kind,baseVersion=0,c=card)=>({kind,baseVersion,card:c,id:c.id,opId:randomUUID()});
async function dirFor(t){
 const path=await mkdtemp(join(tmpdir(),'watchboard-test-'));
 t.after(()=>rm(path,{recursive:true,force:true}));
 return path;
}
async function listen(t,options){
 const server=createWatchboard(options);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(r=>server.close(r)));
 return server.address().port;
}
function request(port,{method='GET',path='/api/sync',headers={},body}={}){
 return new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port,method,path,headers},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8');
    resolve({status:res.statusCode,headers:res.headers,body:res.headers['content-type']?.startsWith('application/json')?JSON.parse(text):text});
   });
  });
  req.on('error',reject);req.end(body&&typeof body!=='string'?JSON.stringify(body):body);
 });
}
const json={'content-type':'application/json','x-watchboard-sync':'1'};
const mobile={'host':host,'tailscale-user-login':user};
const update=(port,headers,ops)=>request(port,{method:'POST',headers:{...json,...headers},body:{ops}});

test('desktop, PWA and native listeners share server-authoritative bookmarks across restart',async t=>{
 const dir=await dirFor(t),sync=createSyncStore(dir);
 const pc=await listen(t,{sync}),android=await listen(t,{sync,mobile:{host,user}});
 const migrated=op('migrate');
 const write=await update(pc,{origin:'http://127.0.0.1:'+pc},[migrated]);
 assert.equal(write.status,200);assert.equal(write.headers['cache-control'],'no-store');
 assert.equal(write.body.results[0].status,'applied');
 const forPhone=await request(android,{headers:mobile});
 const forPwa=await request(android,{headers:{...mobile,origin:'https://'+host,'sec-fetch-site':'same-origin'}});
 assert.deepEqual(forPhone.body,forPwa.body);
 assert.equal(forPhone.body.entries[0].card.url,'https://chatgpt.com/c/synthetic-chat');
 assert.equal(forPhone.body.entries[0].card.updatedAt,1000);
 const done={...card,title:'Androidで変更',status:'done'};
 const fromPhone=await update(android,mobile,[op('upsert',1,done)]);
 assert.equal(fromPhone.body.revision,2);
 assert.equal((await request(pc)).body.entries[0].card.title,'Androidで変更');
 assert.equal((await createSyncStore(dir).read()).entries[0].card.status,'done');
 if(process.platform!=='win32')assert.equal((await stat(join(dir,'bookmarks-v1.json'))).mode&0o777,0o600);
});

test('conflicts, retry IDs, malformed batches and deleted legacy bookmarks are loss-safe',async t=>{
 const dir=await dirFor(t),store=createSyncStore(dir);
 const migrate=op('migrate');
 const first=await store.apply({ops:[migrate]});
 const edit=op('upsert',1,{...card,title:'より新しい編集'});
 const concurrent=await Promise.all([store.apply({ops:[edit]}),store.apply({ops:[op('delete',1)]})]);
 assert.equal(concurrent[0].results[0].status,'applied');
 assert.equal(concurrent[1].results[0].status,'conflict');
 const replay=await createSyncStore(dir).apply({ops:[migrate]});
 assert.deepEqual(replay.results,first.results);assert.equal(replay.revision,2);
 assert.equal(replay.entries[0].card.title,'より新しい編集');
 const invalid={...op('upsert',2),card:{...card,url:'https://chatgpt.com.attacker.invalid/c/id'}};
 await assert.rejects(store.apply({ops:[op('delete',2),invalid]}),/Invalid bookmark/);
 assert.equal((await store.read()).entries[0].card.title,'より新しい編集');
 assert.equal((await store.apply({ops:[op('delete',2)]})).entries[0].card,null);
 const again=await store.apply({ops:[op('migrate')]});
 assert.equal(again.results[0].status,'unchanged');assert.equal(again.entries[0].card,null);
});

test('writes require same browser origin or authorized native Serve identity; no CORS fallback',async t=>{
 const sync=createSyncStore(await dirFor(t));
 const pc=await listen(t,{sync}),phone=await listen(t,{sync,mobile:{host,user}});
 const base='http://127.0.0.1:'+pc;
 assert.equal((await update(pc,{},[op('migrate')])).status,403);
 assert.equal((await update(pc,{origin:'https://untrusted.example'},[op('migrate')])).status,403);
 assert.equal((await request(pc,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:{ops:[op('migrate')]}})).status,403);
 assert.equal((await request(phone,{headers:{host}})).status,403);
 assert.equal((await update(phone,{host,'tailscale-user-login':'other@example.invalid'},[op('migrate')])).status,403);
 assert.equal((await update(phone,{...mobile,host:'other.example.ts.net'},[op('migrate')])).status,403);
 assert.equal((await update(phone,{...mobile,origin:'https://untrusted.example'},[op('migrate')])).status,403);
 assert.equal((await update(phone,{...mobile,'sec-fetch-site':'same-origin'},[op('migrate')])).status,403);
 const preflight=await request(phone,{method:'OPTIONS',headers:{...mobile,origin:'https://untrusted.example'}});
 assert.equal(preflight.status,403);assert.equal(preflight.headers['access-control-allow-origin'],undefined);
 assert.equal((await request(phone,{method:'POST',headers:{...mobile,...json,'content-type':'text/plain'},body:'{}'})).status,415);
 assert.equal((await request(phone,{method:'POST',headers:{...mobile,...json},body:'{'})).status,400);
 assert.equal((await request(phone,{method:'POST',headers:{...mobile,...json},body:'x'.repeat(161*1024)})).status,413);
 assert.equal((await sync.read()).revision,0);
});

test('corrupt PC storage is never silently replaced; explicit stops stay separate from idle',async t=>{
 const dir=await dirFor(t),file=join(dir,'bookmarks-v1.json');
 await writeFile(file,'damaged');
 const store=createSyncStore(dir);
 await assert.rejects(store.apply({ops:[op('migrate')]}));
 assert.equal(await readFile(file,'utf8'),'damaged');
 assert.equal(localSnapshot({sessions:[{source:'codex',id:'t',status:'idle'}],sources:[]}).rows[0].status,'idle');
 assert.equal(cloudSnapshot({tasks:[{id:'t',status:'cancelled'}]}).rows[0].status,'stopped');
 assert.ok(getOptions(['--data-dir=custom']).dataDir.endsWith('custom'));
});
