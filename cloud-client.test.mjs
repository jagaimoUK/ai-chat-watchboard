import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudConfig} from './web/cloud-config-util.mjs';
import {createCloudSession,CloudHttpError} from './web/cloud-session.mjs';
const config={origin:'https://watchboard-example.run.app',apiKey:'fake-public-key-for-tests-only'};
test('explicit configured origin only',()=>{
 for(const origin of ['http://watchboard.run.app','https://watchboard.run.app.evil.example','https://watchboard.run.app/path','https://watchboard.run.app:443','https://user@watchboard.run.app'])assert.equal(cloudConfig({...config,origin}),null);
 assert.deepEqual(cloudConfig(config),config);
});
test('password only to Firebase, token only to pinned server, logout blocks access',async()=>{
 const calls=[],s=createCloudSession(config,async(url,req)=>{calls.push({url,req});return calls.length===1?{idToken:'token',refreshToken:'refresh-only',localId:'user',expiresIn:'3600'}:{entries:[],revision:0};});
 assert.equal(await s.login('email@example.invalid','test password'),'user');await s.request('/api/sync');
 assert.ok(calls[0].url.startsWith('https://identitytoolkit.googleapis.com/'));assert.equal(calls[0].req.body.password,'test password');
 assert.equal(calls[1].url,config.origin+'/api/sync');assert.equal(calls[1].req.headers.Authorization,'Bearer token');
 await assert.rejects(s.request('/elsewhere'));s.logout();assert.equal(s.uid(),null);await assert.rejects(s.request('/api/sync'),e=>e.status===401);assert.equal(calls.length,2);
});
test('revocation clears session; late login cannot reopen logged out session',async()=>{
 let resolve;const s=createCloudSession(config,()=>new Promise(r=>{resolve=r;}));
 const pending=s.login('a','b');s.logout();resolve({idToken:'token',refreshToken:'refresh-only',localId:'u',expiresIn:'3600'});await assert.rejects(pending);assert.equal(s.uid(),null);
 const t=createCloudSession(config,async(url)=>{if(url.includes('identitytoolkit'))return {idToken:'token',refreshToken:'refresh-only',localId:'u',expiresIn:'3600'};throw new CloudHttpError(403);});
 await t.login('a','b');await assert.rejects(t.request('/api/sync'));assert.equal(t.uid(),null);
});
test('refresh is single-flight; credentials stay on their respective origins',async()=>{
 let now=0;const calls=[];
 const s=createCloudSession(config,async(url,req)=>{
  calls.push({url,req});
  if(url.startsWith('https://identitytoolkit.'))return {idToken:'before',refreshToken:'a +/&',localId:'u',expiresIn:3600};
  if(url.startsWith('https://securetoken.'))return {id_token:'after',refresh_token:'rotated',user_id:'u',expires_in:'3600'};
  assert.equal(req.headers.Authorization,'Bearer after');assert.equal(url,config.origin+'/api/sync');
  return {revision:0,entries:[]};
 },()=>now);
 await s.login('user','pw');now=3_555_000;
 await Promise.all([s.request('/api/sync'),s.request('/api/sync',{ops:[]})]);
 const refreshCalls=calls.filter(c=>c.url.startsWith('https://securetoken.googleapis.com/'));
 assert.equal(refreshCalls.length,1);assert.equal(new URLSearchParams(refreshCalls[0].req.body).get('refresh_token'),'a +/&');
 assert.equal(refreshCalls[0].req.headers['Content-Type'],'application/x-www-form-urlencoded');
 assert.equal(calls.length,4);
});
test('late refresh never changes a new session',async()=>{
 let now=0,resolve;
 const s=createCloudSession(config,async(url,req)=>{
  if(url.startsWith('https://identitytoolkit.'))return {idToken:req.body.email,refreshToken:'secret',localId:req.body.email,expiresIn:3600};
  if(url.startsWith('https://securetoken.'))return new Promise(r=>{resolve=r;});
  return req.headers.Authorization;
 },()=>now);
 await s.login('old','pw');now=3_555_000;const pending=s.request('/api/sync');
 await s.login('new','pw');resolve({id_token:'old-after',refresh_token:'r',user_id:'old',expires_in:3600});
 await assert.rejects(pending,/Session changed/);assert.equal(await s.request('/api/sync'),'Bearer new');
});
test('network failure retains the account; refresh returning a different UID clears it',async()=>{
 let now=0,fail=true;
 const s=createCloudSession(config,async(url)=>{
  if(url.startsWith('https://identitytoolkit.'))return {idToken:'before',refreshToken:'r',localId:'u',expiresIn:3600};
  if(fail)throw new TypeError('offline');
  return {id_token:'new',refresh_token:'r2',user_id:'other',expires_in:3600};
 },()=>now);
 await s.login('old','pw');now=3_555_000;
 await assert.rejects(s.request('/api/sync'),/offline/);assert.equal(s.uid(),'u');
 fail=false;await assert.rejects(s.request('/api/sync'),e=>e.status===401);assert.equal(s.uid(),null);
});
