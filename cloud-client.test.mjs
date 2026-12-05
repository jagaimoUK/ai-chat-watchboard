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
 const calls=[],s=createCloudSession(config,async(url,req)=>{calls.push({url,req});return calls.length===1?{idToken:'token',localId:'user',expiresIn:'3600'}:{entries:[],revision:0};});
 assert.equal(await s.login('email@example.invalid','test password'),'user');await s.request('/api/sync');
 assert.ok(calls[0].url.startsWith('https://identitytoolkit.googleapis.com/'));assert.equal(calls[0].req.body.password,'test password');
 assert.equal(calls[1].url,config.origin+'/api/sync');assert.equal(calls[1].req.headers.Authorization,'Bearer token');
 await assert.rejects(s.request('/elsewhere'));s.logout();assert.equal(s.uid(),null);await assert.rejects(s.request('/api/sync'),e=>e.status===401);assert.equal(calls.length,2);
});
test('revocation clears session; late login cannot reopen logged out session',async()=>{
 let resolve;const s=createCloudSession(config,()=>new Promise(r=>{resolve=r;}));
 const pending=s.login('a','b');s.logout();resolve({idToken:'token',localId:'u',expiresIn:'3600'});await assert.rejects(pending);assert.equal(s.uid(),null);
 const t=createCloudSession(config,async(url)=>{if(url.includes('identitytoolkit'))return {idToken:'token',localId:'u',expiresIn:'3600'};throw new CloudHttpError(403);});
 await t.login('a','b');await assert.rejects(t.request('/api/sync'));assert.equal(t.uid(),null);
});
