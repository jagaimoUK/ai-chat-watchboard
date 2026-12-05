'use strict';
const CACHE='ai-watchboard-shell-v5';
const SHELL=['/','/styles.css','/app.mjs','/shared.mjs','/client-sync.mjs','/platform.mjs','/cloud-config-util.mjs','/app.webmanifest','/icon-180.png','/icon-192.png','/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll(SHELL.map(path=>new Request(path,{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of await caches.keys()){
  if(k.startsWith('ai-watchboard-shell-')&&k!==CACHE)await caches.delete(k);
 }
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 // The API, user data, and off-site URLs never enter the offline cache.
 if(event.request.method!=='GET'||u.origin!==self.location.origin||!SHELL.includes(u.pathname))return;
 event.respondWith((async()=>{
  try{return await fetch(event.request);}
  catch {return (await caches.match(u.pathname))||Response.error();}
 })());
});
