import assert from 'node:assert/strict';
import {once} from 'node:events';
import {launchBrowser} from './browser-launch.mjs';
import {createCloudApi} from './cloud/api.mjs';
import {emptySyncState,syncSnapshot,applySyncOperations} from './sync-store.mjs';
const origin='https://watchboard-test.run.app',config={origin,apiKey:'synthetic-public-browser-config'};
const states=new Map();
const api=createCloudApi({
 publicConfig:config,allowedUids:['a','b'],verifyToken:async t=>({uid:t.split('.')[1]}),
 storeFor(uid){return {
  read:async()=>syncSnapshot(states.get(uid)??emptySyncState()),
  apply:async input=>{
   const {next,response}=applySyncOperations(states.get(uid)??emptySyncState(),input);
   states.set(uid,next);return response;
  }
 };}
});
api.listen(0,'127.0.0.1');await once(api,'listening');
let browser;
try{
 browser=await launchBrowser();
 async function open(){
  const context=await browser.newContext({viewport:{width:390,height:840}});
  let offline=false;
  await context.route(origin+'/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(offline&&path==='/api/sync')return route.abort('internetdisconnected');
   const headers=await req.allHeaders();delete headers.host;delete headers['content-length'];
   const r=await fetch('http://127.0.0.1:'+api.address().port+path,{method:req.method(),headers,body:req.postDataBuffer()??undefined});
   await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
  });
  await context.route('https://identitytoolkit.googleapis.com/**',async route=>{
   const uid=route.request().postDataJSON().email.startsWith('a@')?'a':'b';
   await route.fulfill({json:{localId:uid,idToken:'test.'+uid+'.token',refreshToken:'synthetic',expiresIn:'3600'}});
  });
  const p=await context.newPage();await p.goto(origin);
  return {p,offline:value=>{offline=value;}};
 }
 async function login(p,name){
  await p.locator('#email').fill(name+'@example.invalid');
  await p.locator('#password').fill('synthetic-password');
  await p.locator('#signIn').click();
  await p.getByText('同期済み',{exact:true}).waitFor();
 }
 const first=await open(),second=await open();
 await login(first.p,'a');await login(second.p,'a');
 first.offline(true);
 await first.p.locator('#title').fill('オフライン下書き');
 await first.p.locator('#url').fill('https://chatgpt.com/c/12345678-1234-4123-8123-123456789012');
 await first.p.getByRole('button',{name:'保存',exact:true}).click();
 await first.p.getByText('同期できません。端末の保存済みデータを表示しています。').waitFor();
 await first.p.getByRole('heading',{name:'オフライン下書き'}).waitFor();
 await second.p.locator('#refresh').click();await second.p.locator('#refresh:enabled').waitFor();
 assert.equal(await second.p.getByRole('heading',{name:'オフライン下書き'}).count(),0);
 first.offline(false);await first.p.evaluate(()=>window.dispatchEvent(new Event('online')));
 await first.p.getByText('同期済み',{exact:true}).waitFor();
 await second.p.locator('#refresh').click();await second.p.getByRole('heading',{name:'オフライン下書き'}).waitFor();
 await second.p.locator('#providerFilter').selectOption('gemini');
 await second.p.getByText('条件に一致する登録はありません。').waitFor();
 await second.p.locator('#providerFilter').selectOption('chatgpt');
 await second.p.locator('#stateFilter').selectOption('unknown');
 await second.p.locator('#search').fill('下書き');
 await second.p.getByRole('heading',{name:'オフライン下書き'}).waitFor();
 assert.match(await second.p.locator('time').innerText(),/最終更新/);
 await second.p.locator('#logout').click();
 assert.equal(await second.p.getByRole('heading',{name:'オフライン下書き'}).count(),0);
 await login(second.p,'b');
 assert.equal(await second.p.getByRole('heading',{name:'オフライン下書き'}).count(),0);
 await second.p.locator('#logout').click();await login(second.p,'a');
 await second.p.getByRole('heading',{name:'オフライン下書き'}).waitFor();
 console.log('PASS real Chromium / mocked Firebase + storage: offline edit, reconnect, cross-device sync and account switch');
}finally{await browser?.close();await new Promise(resolve=>api.close(resolve));}
