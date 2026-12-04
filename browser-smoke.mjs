import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright-core';
import {createWatchboard} from './server.mjs';
import {createSyncStore} from './sync-store.mjs';

const dir=await mkdtemp(join(tmpdir(),'watchboard-browser-'));
const shellCmd=process.platform==='win32'?'where':'which';
const executablePath=process.env.WATCHBOARD_CHROME||(!process.env.PLAYWRIGHT_BROWSERS_PATH&&
 ['google-chrome','google-chrome-stable','chromium','chromium-browser'].map(name=>spawnSync(shellCmd,[name],{encoding:'utf8'}))
 .find(p=>p.status===0)?.stdout.trim().split(/\r?\n/)[0]);
const session={provider:'codex',scope:'local',id:'local:generated-test',source:'codex',
 title:'合成タスク',status:'running',sessionId:'generated-test',url:null,updatedAt:Date.now()};
const collect=async()=>[{state:'ok',rows:[session],sources:{},seenAt:Date.now()},{state:'off',rows:[],sources:{}}];
const server=createWatchboard({sync:createSyncStore(dir),collect});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/';
let browser;
try {
 browser=await chromium.launch({...(executablePath?{executablePath}:{})});
 const context1=await browser.newContext({viewport:{width:390,height:844}});
 const context2=await browser.newContext({viewport:{width:390,height:844}});
 await context1.addInitScript(()=>{
  if(!localStorage.getItem('watchboard-pins-v1'))localStorage.setItem('watchboard-pins-v1',JSON.stringify([
   {title:'既存のテスト登録',url:'https://chatgpt.com/c/synthetic-old',status:'waiting',updatedAt:1234}
  ]));
 });
 const pc=await context1.newPage(),phoneView=await context2.newPage();
 const errors=[];
 for(const page of [pc,phoneView])page.on('pageerror',e=>errors.push(e.message));
 const visible=(p,name)=>p.getByRole('heading',{name,exact:true}).waitFor({state:'visible',timeout:16000});
 await pc.goto(url);
 await visible(pc,'既存のテスト登録');
 await visible(pc,'合成タスク');
 await pc.waitForFunction(async()=>{
  const data=await (await fetch('/api/sync')).json();
  return data.entries.some(e=>e.card?.title==='既存のテスト登録');
 },{},{timeout:16000});
 await phoneView.goto(url);
 await visible(phoneView,'既存のテスト登録');
 await visible(phoneView,'合成タスク');
 await phoneView.locator('#add summary').click();
 await phoneView.locator('#title').fill('端末2から新規追加');
 await phoneView.locator('#url').fill('https://chatgpt.com/c/synthetic-new');
 await phoneView.locator('#status').selectOption('running');
 await phoneView.locator('#pin button[type=submit]').click();
 await visible(phoneView,'端末2から新規追加');
 await pc.locator('#refresh').click();
 await visible(pc,'端末2から新規追加');
 assert.ok(await pc.evaluate(()=>localStorage.getItem('watchboard-pins-v1')));
 await phoneView.evaluate(()=>navigator.serviceWorker.ready);
 await phoneView.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),{},{timeout:16000});
 await context2.setOffline(true);
 await phoneView.reload();
 await visible(phoneView,'端末2から新規追加');
 await visible(phoneView,'合成タスク');
 await phoneView.locator('#offline').waitFor({state:'visible',timeout:16000});
 await context2.setOffline(false);
 await phoneView.locator('#refresh').click();
 await phoneView.locator('#offline').waitFor({state:'hidden',timeout:16000});
 const valid=await pc.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
 assert.ok(valid,'mobile viewport has no horizontal overflow');
 assert.deepEqual(errors,[]);
 console.log('Browser smoke passed: migration, two clients, sync, offline reload and reconnect.');
} finally {
 await browser?.close();
 await new Promise(r=>server.close(r));
 await rm(dir,{recursive:true,force:true});
}
