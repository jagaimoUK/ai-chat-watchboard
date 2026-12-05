import {cloudConfig} from './cloud-config-util.mjs';
export class CloudHttpError extends Error{
 constructor(status){super('HTTP '+status);this.status=status;}
}
export function createCloudSession(raw,transport){
 const config=cloudConfig(raw);if(!config)throw Error('Cloud not configured');
 let token=null,uid=null,expires=0,generation=0;
 function logout(){generation++;token=null;uid=null;expires=0;}
 async function login(email,password){
  logout();const attempt=generation;
  const reply=await transport('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(config.apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:{email,password,returnSecureToken:true}});
  if(attempt!==generation)throw Error('Login cancelled');
  if(typeof reply.idToken!=='string'||reply.idToken.length>8192||typeof reply.localId!=='string'||!reply.localId||reply.localId.length>128||!Number.isFinite(Number(reply.expiresIn))||Number(reply.expiresIn)<=0)throw Error('Invalid auth response');
  token=reply.idToken;uid=reply.localId;expires=Date.now()+Number(reply.expiresIn)*1000;return uid;
 }
 async function request(path,body){
  if(path!=='/api/sync')throw Error('Unknown cloud API');
  if(!token||Date.now()>=expires){logout();throw new CloudHttpError(401);}
  const attempt=generation,headers={Accept:'application/json',Authorization:'Bearer '+token};
  if(body!==undefined)Object.assign(headers,{'Content-Type':'application/json','X-Watchboard-Sync':'1'});
  try{const reply=await transport(config.origin+path,{method:body===undefined?'GET':'POST',headers,body});
   if(generation!==attempt)throw Error('Session changed');return reply;
  }catch(e){if(generation===attempt&&[401,403].includes(e.status))logout();throw e;}
 }
 return {login,logout,request,uid:()=>uid,origin:config.origin};
}
