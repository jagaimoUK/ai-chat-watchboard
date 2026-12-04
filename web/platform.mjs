import {nativeOrigin} from './client-sync.mjs';
const cp=globalThis.Capacitor;
const native=cp?.isNativePlatform?.()===true;
const plugins=cp?.Plugins;
const paths=new Set(['/api/sync','/api/overview']);
class HttpError extends Error{
 constructor(status){super('HTTP '+status);this.status=status;}
}
export {native};
export async function requestApi(origin,path,body){
 if(!paths.has(path))throw Error('Unknown endpoint');
 const headers={Accept:'application/json'};
 const isPost=body!==undefined;
 if(isPost)Object.assign(headers,{'Content-Type':'application/json','X-Watchboard-Sync':'1'});
 const method=isPost?'POST':'GET';
 if(native){
  if(!origin||nativeOrigin(origin)!==origin)throw Error('Invalid sync server');
  const response=await plugins.CapacitorHttp.request({
   url:origin+path,method,headers,data:body,disableRedirects:true,connectTimeout:5000,readTimeout:15000,responseType:'json',
  });
  if(response.status!==200)throw new HttpError(response.status);
  return typeof response.data==='string'?JSON.parse(response.data):response.data;
 }
 const response=await fetch(path,{method,headers,body:isPost?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'});
 if(!response.ok)throw new HttpError(response.status);
 return response.json();
}
export async function openExternal(url){
 if(native)await plugins.Browser.open({url});
 else globalThis.open(url,'_blank','noopener,noreferrer');
}
export async function notificationPermission(ask=false){
 if(native){
  const p=plugins.LocalNotifications;
  if(!p)return false;
  let permission=await p.checkPermissions();
  if(ask&&permission.display!=='granted')permission=await p.requestPermissions();
  return permission.display==='granted';
 }
 if(!('Notification' in globalThis))return false;
 return (ask&&Notification.permission==='default'?await Notification.requestPermission():Notification.permission)==='granted';
}
export async function notifyStatuses(statuses){
 if(!statuses.length||!await notificationPermission())return;
 const done=statuses.filter(s=>s==='done').length;
 const stopped=statuses.length-done;
 const title='AIチャット監視盤';
 const body=[done?done+'件が完了':null,stopped?stopped+'件が停止・失敗':null].filter(Boolean).join('、');
 if(native){
  const values=new Uint32Array(1);
  globalThis.crypto.getRandomValues(values);
  await plugins.LocalNotifications.schedule({notifications:[{id:(values[0] % 2147483646)+1,title,body}]});
 }else{
  // Some mobile browsers only allow a service worker to display a notification.
  const registration=await navigator.serviceWorker?.getRegistration?.();
  if(registration?.showNotification)await registration.showNotification(title,{body,tag:'ai-watchboard-status'});
  else new Notification(title,{body,tag:'ai-watchboard-status'});
 }
}
export function storageLock(key,fn){return navigator.locks?.request?navigator.locks.request(key,fn):fn();}
