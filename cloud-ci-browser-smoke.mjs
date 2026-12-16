import assert from 'node:assert/strict';
import {once} from 'node:events';
import {launchBrowser} from './browser-launch.mjs';
import {createCloudApi} from './cloud/api.mjs';

const origin='https://watchboard-test.run.app';
const config={origin,apiKey:'synthetic-public-browser-config'};
const result={repo:'owner/public',kind:'pr',ref:'313',state:'observed',sha:'a'.repeat(40),checkedAt:1000,
 incomplete:true,checks:[{id:101,status:'failure'},{id:102,status:'in_progress'}]};
let state=result;
const ci={read:async()=>({enabled:true,targets:[state]})};
const s=createCloudApi({ci,publicConfig:config,allowedUids:['owner'],verifyToken:async()=>({uid:'owner'}),
 storeFor:()=>({read:async()=>({entries:[],revision:0})})});
s.listen(0,'127.0.0.1');await once(s,'listening');
try{
 const b=await launchBrowser();
 try{
  const context=await b.newContext({viewport:{width:390,height:840}});
  await context.route(origin+'/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname,headers=await req.allHeaders();
   delete headers.host;delete headers['content-length'];
   const r=await fetch('http://127.0.0.1:'+s.address().port+path,{method:req.method(),headers,body:req.postDataBuffer()??undefined});
   await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
  });
  await context.route('https://identitytoolkit.googleapis.com/**',async route=>route.fulfill({json:{
   localId:'owner',idToken:'test.owner.token',refreshToken:'synthetic',expiresIn:'3600'
  }}));
  const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin);
  assert(!await p.locator('#ciPanel').isVisible());
  await p.locator('#email').fill('owner@example.invalid');
  await p.locator('#password').fill('synthetic');
  await p.locator('#signIn').click();
  await p.getByRole('heading',{name:'GitHub CIの観測状況'}).waitFor();
  await p.getByText('owner/public PR #313',{exact:true}).waitFor();
  assert.equal(await p.getByRole('link',{name:'失敗 · run 101'}).getAttribute('href'),
               'https://github.com/owner/public/actions/runs/101');
  assert.equal(await p.getByRole('link',{name:'実行中 · run 102'}).count(),1);
  assert.match(await p.locator('#ciRows').innerText(),/一部取得のみ/);
  state={repo:result.repo,kind:result.kind,ref:result.ref,state:'unavailable'};
  await p.locator('#refresh').click();
  await p.getByText('取得不能・CI状態は未確認',{exact:true}).waitFor();
  assert.equal(await p.locator('#ciRows a').count(),0);
  await p.locator('#logout').click();
  assert(!await p.locator('#ciPanel').isVisible());
  assert.equal(await p.locator('#ciRows').innerText(),'');
  assert.deepEqual(errors,[]);
  console.log('PASS real Chromium with synthetic Firebase: authenticated exact-HEAD CI panel, unavailable, logout');
 }finally{await b.close();}
}finally{await new Promise(resolve=>s.close(resolve));}
