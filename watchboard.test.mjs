import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import http from 'node:http';
import {chatLink,webCard,labels} from './web/shared.mjs';
import {localSnapshot,cloudSnapshot,reader} from './sources.mjs';
import {createWatchboard,getOptions,readCloud,readLookout} from './server.mjs';
const fixture={sessions:[
 {source:'codex',id:'codex:01',name:'バックグラウンド計算',status:'working',project:'pokemoniv',statusSince:1920000000000,git:{branch:'work'},cwd:'/private/should-not-pass',lastMessage:'should-not-pass'},
 {source:'claude-code',id:'claude-code:02',name:'修正をレビュー',status:'needs-you',waitingDetail:'private'},
 {source:'antigravity-app',id:'antigravity-app:03',name:'実装',status:'finished',stale:true},
 {source:'gemini-cli',id:'gemini-cli:04',name:'比較',status:'finished'},
 {source:'remote:windows',id:'remote:windows:antigravity-cli:05',name:'別マシン',status:'idle',machine:'windows'},
],sources:[{id:'codex',state:'ok'},{id:'claude-code',state:'ok'},{id:'antigravity-app',state:'error'},{id:'gemini-cli',state:'ok'}]};
test('six providers and exact HTTPS links; reject homepages, redirect lookalikes and custom URLs',()=>{
 assert.equal(Object.keys(labels).length,6);
 for(const [url,p] of [
 ['https://chatgpt.com/c/abc?messageId=def&src=x','chatgpt'],
 ['https://chatgpt.com/codex/tasks/task_012','codex'],
 ['https://gemini.google.com/u/0/app/abc','gemini'],
 ['https://claude.ai/chat/abc','claude'],
 ['https://claude.ai/code/session_123','claude-code'],
 ['https://antigravity.google.com/remote?conversationId=abc','antigravity'],
 ]) assert.equal(chatLink(url)?.provider,p);
 assert.equal(chatLink('https://chatgpt.com/c/abc?messageId=def&src=x#hi').url,'https://chatgpt.com/c/abc?messageId=def');
 for(const url of ['javascript:alert(1)','http://chatgpt.com/c/a','https://chatgpt.com.bad/c/a','https://chatgpt.com@evil.example/c/a','https://chatgpt.com:445/c/a','https://claude.ai/','https://antigravity.google.com/remote','https://gemini.google.com/app'])assert.equal(chatLink(url),null);
 assert.equal(webCard({title:'Task',url:'https://chatgpt.com/c/a'}).status,'unknown');
 assert.equal(webCard({title:'Task',url:'https://chatgpt.com/c/a?messageId=2'}).id,webCard({title:'Task',url:'https://chatgpt.com/c/a'}).id);
});
test('Lookout translates live, waiting, remote, stale and done without transcript/cwd',()=>{
 const o=localSnapshot(fixture);
 assert.deepEqual(o.rows.map(x=>x.status),['running','waiting','unavailable','done','idle']);
 assert.deepEqual(o.rows.map(x=>x.provider),['codex','claude-code','antigravity','gemini','antigravity']);
 assert(!JSON.stringify(o).includes('should-not-pass'));
 assert.equal(o.rows.at(-1).machine,'windows');
});
test('Cloud contract only uses bounded read-only CLI listing, linked task and status',async()=>{
 const confirmed=await readCloud(async (bin,args,opts)=>{
  assert.equal(bin,'codex');assert.deepEqual(args,['cloud','list','--json','--limit','20']);assert.equal(opts.shell,false);
  return {stdout:JSON.stringify({tasks:[{id:'task_1',title:'テスト',status:'in_progress',url:'https://chatgpt.com/codex/tasks/task_1',environment_label:'Web',updated_at:'2026-12-03T00:00:00Z',summary:'not serialized'}]})};
 });
 assert.equal(confirmed.rows[0].status,'running');assert.equal(confirmed.rows[0].scope,'cloud');assert.match(confirmed.rows[0].url,/task_1$/);assert.equal(confirmed.rows[0].summary,undefined);
 assert.equal(cloudSnapshot({tasks:[{id:'x',status:'new-state',url:'https://evil.example'}]}).rows[0].status,'unknown');
});
test('Lookout reads verified route and refuses redirects',async()=>{
 const r=await readLookout(4777,async (url,opt)=>{assert.equal(url,'http://127.0.0.1:4777/api/sessions');assert.equal(opt.redirect,'error');return new Response(JSON.stringify(fixture));});
 assert.equal(r.rows.length,5);
});
test('collector failure marks cached running rows unavailable, does not mark finished',async()=>{
 let n=0;const get=reader(async()=>{if(n++)throw Error('fail');return localSnapshot(fixture);},0);
 assert.equal((await get()).rows[0].status,'running');assert.equal((await get()).rows[0].status,'unavailable');
});
test('HTTP page, mirrored source, paused cloud, untrusted host/origin and no mutations',async t=>{
 const s=createWatchboard({localLoad:async()=>localSnapshot(fixture),cloudLoad:()=>{throw Error('not opted in');}});
 s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(resolve=>s.close(resolve)));
 const port=s.address().port,root='http://127.0.0.1:'+port;
 const page=await fetch(root);assert.equal(page.status,200);assert.match(await page.text(),/AIチャット監視盤/);
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const data=await (await fetch(root+'/api/overview')).json();assert.equal(data.local.rows.length,5);assert.equal(data.cloud.state,'off');
 assert.equal((await fetch(root+'/api/overview',{headers:{Origin:'https://evil.example'}})).status,403);
 assert.equal((await fetch(root+'/api/overview',{method:'POST'})).status,405);
 const code=await new Promise((ok,bad)=>http.get(root+'/api/overview',{headers:{Host:'evil.example'}},res=>{res.resume();ok(res.statusCode);}).on('error',bad));
 assert.equal(code,403);
 assert.throws(()=>getOptions(['--port=4777']));assert.throws(()=>getOptions(['--host=0.0.0.0']));
});

test('PWA serves install metadata, app icons and a shell-only worker',async t=>{
 const s=createWatchboard({localLoad:async()=>localSnapshot(fixture)});
 s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(resolve=>s.close(resolve)));
 const base='http://127.0.0.1:'+s.address().port;
 const page=await fetch(base);const markup=await page.text();
 assert.match(markup,/rel="manifest" href="\/app\.webmanifest"/);
 assert.match(markup,/rel="apple-touch-icon" href="\/icon-180\.png"/);
 assert.match(page.headers.get('content-security-policy'),/worker-src 'self'/);
 const manifest=(await (await fetch(base+'/app.webmanifest')).json());
 assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');
 for(const n of [180,192,512]){
  const img=await fetch(base+'/icon-'+n+'.png');
  assert.equal(img.headers.get('content-type'),'image/png');
  const b=Buffer.from(await img.arrayBuffer());assert.equal(b.readUInt32BE(16),n);assert.equal(b.readUInt32BE(20),n);
 }
 const sw=await (await fetch(base+'/sw.js')).text();
 assert.match(sw,/SHELL\.includes\(u\.pathname\)/);assert(!sw.includes('/api/'));
});
test('mobile listener denies unsigned, other accounts, forged origin, public-like Host and writes',async t=>{
 const host='pc.example-tail.ts.net',user='owner@example.com',o=getOptions(['--mobile-host='+host,'--mobile-user='+user]);
 assert.equal(o.mobilePort,4789);
 assert.throws(()=>getOptions(['--mobile-host='+host]));
 assert.throws(()=>getOptions(['--mobile-host=example.org','--mobile-user='+user]));
 assert.throws(()=>getOptions(['--mobile-port=4788','--mobile-host='+host,'--mobile-user='+user]));
 const s=createWatchboard({...o,localLoad:async()=>localSnapshot(fixture)});
 s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(resolve=>s.close(resolve)));
 const p=s.address().port;
 const at=(headers={},method='GET',path='/api/overview')=>new Promise((ok,bad)=>{
  const r=http.request({host:'127.0.0.1',port:p,path,method,headers},res=>{
   let b='';res.setEncoding('utf8');res.on('data',v=>b+=v);res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body:b}));
  });r.on('error',bad);r.end();
 });
 assert.equal((await at({Host:host})).status,403);
 assert.equal((await at({Host:'127.0.0.1:'+p})).status,403);
 assert.equal((await at({Host:host,'Tailscale-User-Login':'someone@example.com'})).status,403);
 assert.equal((await at({Host:'evil.example','Tailscale-User-Login':user})).status,403);
 assert.equal((await at({Host:host,Origin:'https://evil.example','Tailscale-User-Login':user})).status,403);
 assert.equal((await at({Host:host,'Sec-Fetch-Site':'cross-site','Tailscale-User-Login':user})).status,403);
 assert.equal((await at({Host:host,'Tailscale-User-Login':user},'POST')).status,405);
 assert.equal((await at({Host:host},'GET','/app.webmanifest')).status,403);
 const ok=await at({Host:host,Origin:'https://'+host,'Sec-Fetch-Site':'same-origin','Tailscale-User-Login':user});
 assert.equal(ok.status,200);assert.equal(ok.headers['cache-control'],'no-store');
 assert.equal(JSON.parse(ok.body).mode,'mobile');assert.equal(JSON.parse(ok.body).lookoutUrl,null);
 assert.equal((await at({'Tailscale-User-Login':user})).status,200); // Backend Host rewritten to loopback by proxy.
});
test('desktop and phone may share one collector without doubling CLI invocations',async()=>{
 const {createCollectors}=await import('./server.mjs');let calls=0;
 const collect=createCollectors({cloudEnabled:true,localLoad:async()=>localSnapshot(fixture),cloudLoad:async()=>{calls++;return cloudSnapshot({tasks:[]});}});
 await Promise.all([collect(),collect(),collect()]);
 assert.equal(calls,1);
});

test('offline service worker intercepts shell only and does not serve cached shell after access denial',async()=>{
 const {runInNewContext}=await import('node:vm');
 const {readFile}=await import('node:fs/promises');
 const routes=new Map();
 const shell=await readFile(new URL('./web/sw.js',import.meta.url),'utf8');
 let online=false, forbidden=false, cacheReads=0;
 const origin='https://pc.example-tail.ts.net';
 runInNewContext(shell,{
  self:{location:{origin},addEventListener:(key,fn)=>routes.set(key,fn)},
  URL,Response,
  fetch:async()=>{if(forbidden)return new Response('Forbidden',{status:403});if(!online)throw Error('offline');return new Response('live');},
  caches:{match:async()=>{cacheReads++;return new Response('offline shell');}},
 });
 const get=(path,method='GET')=>{
  let result;routes.get('fetch')({request:{method,url:new URL(path,origin).href},respondWith:x=>{result=x;}});
  return result;
 };
 assert.equal(get('/api/overview'),undefined);assert.equal(get('/unlisted'),undefined);
 assert.equal(get('https://example.org/'),undefined);assert.equal(get('/','POST'),undefined);
 assert.equal(await (await get('/')).text(),'offline shell');assert.equal(cacheReads,1);
 forbidden=true;assert.equal((await get('/')).status,403);assert.equal(cacheReads,1);
 forbidden=false;online=true;assert.equal(await (await get('/')).text(),'live');assert.equal(cacheReads,1);
});

test('PC migration screen permits both official Firebase auth endpoints without broadening origin access',async t=>{
 const cloudPublicConfig={origin:'https://watchboard-test.run.app',apiKey:'synthetic-public-test-config'};
 const server=createWatchboard({cloudPublicConfig});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/cloud.html';
 const page=await fetch(url);
 assert.equal(page.status,200);
 const connect=page.headers.get('content-security-policy').split(';').find(part=>part.trim().startsWith('connect-src')).trim().split(/\s+/);
 assert.deepEqual(connect,['connect-src',"'self'",'https://identitytoolkit.googleapis.com','https://securetoken.googleapis.com',cloudPublicConfig.origin]);
 await page.text();
});
