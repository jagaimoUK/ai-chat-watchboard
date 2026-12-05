import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCloud} from './scripts/cloud-preflight.mjs';

test('reads only the designated Google project, omits identifiers and raw secrets',async()=>{
 const emails='operator@example.invalid',uid='fake-private-user-id',bearer='synthetic-bearer',key='synthetic-web-key';
 const json=(data)=>Response.json(data);
 const calls=[];
 const report=await inspectCloud({accessToken:bearer,email:emails,http:async(raw,options)=>{
  const u=new URL(raw),p=u.pathname;
  calls.push({u,options});assert.equal(u.protocol,'https:');
  assert.ok(u.hostname.endsWith('.googleapis.com'));assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer '+bearer);
  if(p==='/v1beta1/projects/ai-chat-watchboard')return json({projectId:'ai-chat-watchboard',projectNumber:'12345678901'});
  if(p.endsWith('/billingInfo'))return json({billingEnabled:true,billingAccountName:'private-billing-account'});
  if(p.endsWith('projects/ai-chat-watchboard/config'))return json({signIn:{email:{enabled:true,passwordRequired:true}}});
  if(p.endsWith('/(default)'))return json({locationId:'asia-northeast1',type:'FIRESTORE_NATIVE'});
  if(p.endsWith('/cloud.firestore'))return json({rulesetName:'private-ruleset'});
  if(p.endsWith('/services')&&u.hostname.startsWith('serviceusage'))return json(u.searchParams.has('pageToken')?
   {services:[{config:{name:'securetoken.googleapis.com'}}]}:{services:[{config:{name:'run.googleapis.com'}}],nextPageToken:'second'});
  if(p.endsWith('/services'))return json({services:[{name:'projects/ai-chat-watchboard/locations/asia-northeast1/services/ai-chat-watchboard'}]});
  if(p.endsWith('/webApps'))return json({apps:[{appId:'1:12345678901:web:0123456789abcdef',apiKeyId:'testkey-ref-0000'}]});
  if(p.includes('/webApps/')&&p.endsWith('/config'))return json({projectId:'ai-chat-watchboard',apiKey:key});
  if(p.includes('/keys/'))return json({restrictions:{apiTargets:[{service:'identitytoolkit.googleapis.com'}],browserKeyRestrictions:{allowedReferrers:['private-domain']}}});
  if(p.endsWith('/accounts:lookup')){assert.deepEqual(JSON.parse(options.body),{email:[emails]});return json({users:[{localId:uid,disabled:false}]});}
  assert.fail('Unexpected API: '+p);
 }});
 assert.equal(report.firebase.verified,true);
 assert.equal(report.billing.enabled,true);
 assert.equal(report.authentication.uidVerified,true);
 assert.equal(report.webApps.apiKey.applicationRestriction,'browserKeyRestrictions');
 assert.deepEqual(report.webApps.apiKey.apiTargets,['identitytoolkit.googleapis.com']);
 assert.equal(report.run.matchingServices,1);
 assert.equal(report.services.listComplete,true);
 assert.ok(!report.services.requiredNotObserved.includes('securetoken.googleapis.com'));
 assert.equal(calls.filter(c=>c.options.method==='POST').length,1);
 for(const secret of [emails,uid,bearer,key,'private-billing-account','private-ruleset','private-domain','testkey-ref-0000'])assert.ok(!JSON.stringify(report).includes(secret));
});

test('stops after missing authorization; does not inspect a mismatched project',async()=>{
 for(const response of [new Response(null,{status:403}),Response.json({projectId:'different-project',projectNumber:'123'})]){
  let count=0;
  const report=await inspectCloud({accessToken:'fixture',http:async()=>{count++;return response;}});
  assert.equal(report.firebase.verified,false);assert.equal(count,1);
 }
});
