// Android bridge only. The parser uses the same service URL rules as manual entry.
import {chatLink,labels} from './shared.mjs';

export function parseIncomingShare({text,subject}={}){
 if(typeof text!=='string'||!text.length||text.length>8192)return {kind:'unsupported'};
 const byUrl=new Map();
 // Consume complete tokens, so an HTTPS URL nested in another URL is never extracted.
 const candidates=text.matchAll(/(?:^|[\s(<\[{「『])(?:<)?(https:\/\/[^\s<>"'`)\]}>」』]+)/giu);
 for(const [,candidate] of candidates){
  const raw=candidate.replace(/[.,;!?…。、，；！？]+$/u,'');
  if(/[\\\p{Cc}\p{Cf}]/u.test(raw))continue;
  const link=chatLink(raw);
  if(link)byUrl.set(link.url,link);
 }
 if(byUrl.size!==1)return {kind:byUrl.size?'multiple':'unsupported'};
 const link=byUrl.values().next().value;
 // Use an explicit share title, never the message body. Do not turn a URL or
 // token-bearing subject into a bookmark title.
 const title=typeof subject==='string'&&subject.length<=240&&!/[\/\\]/.test(subject)
   ?subject.replace(/[\p{Cc}\p{Cf}]+/gu,' ').trim().slice(0,160):'';
 return {kind:'valid',row:{url:link.url,title:title||labels[link.provider]+'のチャット',status:'unknown'}};
}

export async function startAndroidShare(plugin,onShare,onError=()=>{}){
 let running=null, again=false;
 function drain(){
  if(running){again=true;return running;}
  running=(async()=>{
   do{
    again=false;
    try{
     const raw=await plugin.takePendingShare();
     if(raw?.available===true)await onShare(parseIncomingShare(raw));
    }catch{onError();}
   }while(again);
  })().finally(()=>{
   running=null;
   if(again)return drain();
  });
  return running;
 }
 // The activity can cold-launch before JS is loaded. Subscribe for future
 // deliveries, then drain the current value without saving it anywhere.
 const listener=await plugin.addListener('shareReceived',drain);
 await drain();
 return listener;
}
