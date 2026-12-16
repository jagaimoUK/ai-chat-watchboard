import {cloudConfig} from './cloud-config-util.mjs';
export class CloudHttpError extends Error{
 constructor(status){super('HTTP '+status);this.status=status;}
}
export function createCloudSession(raw,transport,now=Date.now){
 const config=cloudConfig(raw);if(!config)throw Error('Cloud not configured');
 let token=null,refreshToken=null,uid=null,expires=0,generation=0,refreshing=null;
 function logout(){generation++;token=null;refreshToken=null;uid=null;expires=0;refreshing=null;}
 function readCredentials(id,refresh,user,seconds){
  const life=Number(seconds);
  if(typeof id!=='string'||!id||id.length>8192||typeof refresh!=='string'||!refresh||refresh.length>8192||
     typeof user!=='string'||!user||user.length>128||!Number.isFinite(life)||life<=0||life>86400)throw Error('Invalid auth response');
  return {id,refresh,user,expires:now()+life*1000};
 }
 function save(c){token=c.id;refreshToken=c.refresh;uid=c.user;expires=c.expires;}
 async function login(email,password){
  logout();const attempt=generation;
  const reply=await transport('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(config.apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:{email,password,returnSecureToken:true}});
  if(attempt!==generation)throw Error('Login cancelled');
  save(readCredentials(reply.idToken,reply.refreshToken,reply.localId,reply.expiresIn));return uid;
 }
 function renew(attempt){
  if(refreshing)return refreshing;
  const expectedUid=uid, body=new URLSearchParams({grant_type:'refresh_token',refresh_token:refreshToken}).toString();
  const flight=(async()=>{
   try{
    const reply=await transport('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(config.apiKey),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});
    if(attempt!==generation)throw Error('Session changed');
    const c=readCredentials(reply.id_token,reply.refresh_token,reply.user_id,reply.expires_in);
    if(c.user!==expectedUid)throw new CloudHttpError(401);
    save(c);
   }catch(e){
    if(attempt===generation&&[400,401,403].includes(e?.status)){logout();throw new CloudHttpError(401);}
    throw e;
   }
  })();
  refreshing=flight;
  const finish=()=>{if(refreshing===flight)refreshing=null;};
  void flight.then(finish,finish);
  return flight;
 }
 async function request(path,body){
  if(path!=='/api/sync'&&!(path==='/api/ci'&&body===undefined))throw Error('Unknown cloud API');
  if(!token)throw new CloudHttpError(401);
  const attempt=generation;
  if(expires-now()<=60_000)await renew(attempt);
  if(generation!==attempt)throw Error('Session changed');
  const headers={Accept:'application/json',Authorization:'Bearer '+token};
  if(body!==undefined)Object.assign(headers,{'Content-Type':'application/json','X-Watchboard-Sync':'1'});
  try{const reply=await transport(config.origin+path,{method:body===undefined?'GET':'POST',headers,body});
   if(generation!==attempt)throw Error('Session changed');return reply;
  }catch(e){if(generation===attempt&&[401,403].includes(e.status))logout();throw e;}
 }
 return {login,logout,request,uid:()=>uid,origin:config.origin};
}
