// Run alongside browser-smoke.mjs with playwright-core and Chromium installed.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {launchBrowser} from './browser-launch.mjs';
import {createWatchboard} from './server.mjs';

const server=createWatchboard();
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser;
try{
 browser=await launchBrowser();
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.addInitScript(()=>{
  const allowed='https://pc.fixture.ts.net';
  const phoneBookmark={id:'web:chatgpt:/c/fixture',version:1,card:{url:'https://chatgpt.com/c/fixture',title:'Private bookmark fixture',status:'running',updatedAt:1}};
  window.lastCalls=[];
  window.mock={status:'running',seenAt:1};
  const sessions=(status,seenAt)=>({mode:'mobile',local:{state:'ok',seenAt,sources:{},rows:[
   {id:'cloud-fixture',source:'codex',provider:'codex',scope:'cloud',title:'Private session fixture',status,url:'https://chatgpt.com/c/native'}]},
   cloud:{state:'off',rows:[]}});
  window.Capacitor={isNativePlatform:()=>true,Plugins:{
   CapacitorHttp:{request:async request=>{
    window.lastCalls.push(['http',request]);
    if(window.mock.denied)return {status:403};
    if(window.mock.offline)throw Error('offline');
    if(request.url.endsWith('/api/sync')){
     const entries=request.url.startsWith(allowed+'/')?[phoneBookmark]:[];
     return {status:200,data:{entries,revision:entries.length}};
    }
    if(!request.url.startsWith(allowed+'/'))throw Error('Unreachable host');
    return {status:200,data:sessions(window.mock.status,window.mock.seenAt)};
   }},
   Browser:{open:async o=>{window.lastCalls.push(['browser',o]);}},
   LocalNotifications:{checkPermissions:async()=>({display:'granted'}),schedule:async o=>{window.lastCalls.push(['notification',o]);}},
  }};
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 const enterHost=async host=>{
  await page.locator('#serverUrl').fill(host);
  await page.getByRole('button',{name:'接続先を保存'}).click();
 };
 await page.locator('#add summary').click();
 await page.locator('#title').fill('Standalone fixture');
 await page.locator('#url').fill('https://chatgpt.com/c/standalone');
 await page.locator('#pin button[type=submit]').click();
 await page.getByRole('heading',{name:'Standalone fixture'}).waitFor();
 await page.reload();
 await page.getByRole('heading',{name:'Standalone fixture'}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.lastCalls),[]);
 await enterHost('https://outside.example/');
 await page.getByText('Tailscale Serveの',{exact:false}).first().waitFor();
 assert.deepEqual(await page.evaluate(()=>window.lastCalls),[]);
 await enterHost('https://pc.fixture.ts.net');
 await page.getByRole('heading',{name:'Private session fixture'}).waitFor();
 await page.getByRole('heading',{name:'Private bookmark fixture'}).waitFor();
 assert.ok(await page.evaluate(()=>window.lastCalls.every(([kind,v])=>kind==='http'&&v.disableRedirects&&v.url.startsWith('https://pc.fixture.ts.net/'))));
 assert.equal(await page.locator('#install').isHidden(),true);
 assert.equal(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())),false);
 await page.getByRole('article').filter({hasText:'Private session fixture'}).getByRole('link').click();
 assert.ok(await page.evaluate(()=>window.lastCalls.some(([kind,v])=>kind==='browser'&&v.url==='https://chatgpt.com/c/native')));
 await page.locator('#notify').click();
 await page.getByRole('button',{name:'完了・停止通知：オン'}).waitFor();
 await page.locator('#refresh').click();
 await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
 await page.evaluate(()=>{window.mock.status='done';window.mock.seenAt++;});
 await page.locator('#refresh').click();
 await page.waitForFunction(()=>window.lastCalls.some(([kind,v])=>kind==='notification'&&v.notifications[0].body==='1件が完了'&&!JSON.stringify(v).includes('Private')));
 await enterHost('https://second.fixture.ts.net');
 await page.locator('#offline').waitFor();
 assert.equal(await page.getByRole('heading',{name:/Private (session|bookmark) fixture/}).count(),0);
 await enterHost('https://pc.fixture.ts.net');
 await page.getByRole('heading',{name:'Private bookmark fixture'}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
 await page.evaluate(()=>{window.mock.denied=true;});
 await page.locator('#refresh').click();
 await page.getByText('この接続は許可されていません。',{exact:false}).waitFor();
 assert.equal(await page.getByRole('heading',{name:/Private (session|bookmark) fixture/}).count(),0);
 await page.locator('#standaloneMode').click();
 await page.getByRole('heading',{name:'Standalone fixture'}).waitFor();
 assert.equal(await page.getByRole('heading',{name:/Private (session|bookmark) fixture/}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('Native bridge mock smoke passed: origin gate, explicit native HTTP without redirects, browser link handoff, generic notification, cross-origin isolation and auth denial.');
}finally{
 await browser?.close();
 await new Promise(r=>server.close(r));
}
