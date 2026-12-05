import raw from './cloud-config.mjs';
import {cloudConfig} from './cloud-config-util.mjs';
import {createCloudSession,CloudHttpError} from './cloud-session.mjs';
import {watchStore} from './client-sync.mjs';
import {webCard,states,chatLink} from './shared.mjs';
const $=id=>document.getElementById(id),native=globalThis.Capacitor?.isNativePlatform?.()===true,config=cloudConfig(raw);
let session=null,context=null,edit=null,epoch=0,busy=false;
const note=s=>{$('notice').textContent=s;};
const element=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const button=(text,fn)=>{const e=element('button',text);e.type='button';e.onclick=fn;return e;};
async function transport(url,{method,headers,body}){
 if(native){
  const r=await globalThis.Capacitor.Plugins.CapacitorHttp.request({url,method,headers,data:body,disableRedirects:true,connectTimeout:5000,readTimeout:15000,responseType:'json'});
  if(r.status!==200)throw new CloudHttpError(r.status);return typeof r.data==='string'?JSON.parse(r.data):r.data;
 }
 const r=await fetch(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new CloudHttpError(r.status);return r.json();
}
function resetForm(){edit=null;$('cardForm').reset();$('status').value='unknown';}
function clear(message){
 epoch++;session?.logout();context=null;busy=false;resetForm();$('cards').replaceChildren();$('conflicts').replaceChildren();
 $('workspace').hidden=true;$('loginSection').hidden=!session;$('email').value='';$('password').value='';$('signIn').disabled=false;note(message);
}
function render(){
 if(!context)return;
 $('cards').replaceChildren();
 for(const row of context.store.cards()){
  const article=element('article'),info=element('div'),actions=element('div');actions.className='actions';
  info.append(element('h2',row.title),element('p',states[row.status]||states.unknown));
  const link=element('a','チャットを開く');link.href=chatLink(row.url).url;link.target='_blank';link.rel='noopener noreferrer';
  if(native)link.onclick=e=>{e.preventDefault();globalThis.Capacitor.Plugins.Browser.open({url:link.href}).catch(()=>note('リンクを開けませんでした。'));};
  actions.append(link,button('編集',()=>{edit={id:row.id,version:context.store.versionFor(row.id)};$('title').value=row.title;$('url').value=row.url;$('status').value=row.status;}),button('削除',()=>{if(confirm('この登録を削除しますか？'))change([{kind:'delete',id:row.id,baseVersion:context.store.versionFor(row.id)}]);}));
  article.append(info,actions);$('cards').append(article);
 }
 if(!context.store.cards().length)$('cards').append(element('p','登録はまだありません。'));
 $('conflicts').replaceChildren();
 for(const op of context.store.conflicts()){
  const c=op.card||op.previous;const p=element('p','競合：'+(c?.title||'削除操作')+'（サーバーの記録を維持）');
  if(c)p.append(button('変更内容をフォームに表示',()=>{resetForm();$('title').value=c.title;$('url').value=c.url;$('status').value=c.status;if(context.store.cards().some(r=>r.id===c.id))edit={id:c.id,version:context.store.versionFor(c.id)};}));
  $('conflicts').append(p);
 }
 $('refresh').disabled=busy;
}
async function sync(){
 const target=context;if(!target||busy)return;busy=true;render();
 try{await target.store.reconcile(session.request);if(context===target)note(target.store.pending()?'同期保留中':'同期済み');}
 catch(e){if(context!==target)return;if([401,403].includes(e.status)){clear('認証が無効です。再ログインしてください。');return;}
 note(e.code==='SERVER_ROLLBACK'?'クラウドの履歴が古いため同期を停止しました。':'同期できません。端末の保存済みデータを表示しています。');}
 finally{if(context===target){busy=false;render();}}
}
async function change(ops){
 const target=context;if(!target)return;
 try{await target.store.enqueue(ops);if(context!==target)return;resetForm();render();note('端末に保存しました。');await sync();}
 catch{if(context===target)note('端末に保存できませんでした。変更は確定していません。');}
}
for(const [k,label] of Object.entries(states)){if(k==='unavailable')continue;const o=element('option',label);o.value=k;$('status').append(o);}
$('status').value='unknown';$('back').hidden=!native;
if(config&&(native||location.origin===config.origin)){session=createCloudSession(config,transport);clear('専用アカウントでログインしてください。');}
else note('クラウド接続先が未設定です。配備済みの正式なアプリを利用してください。');
$('login').onsubmit=async e=>{
 e.preventDefault();if(!session||$('signIn').disabled)return;
 const attempt=++epoch;$('signIn').disabled=true;const email=$('email').value,password=$('password').value;$('password').value='';note('認証中');
 try{
  const uid=await session.login(email,password);
  await session.request('/api/sync'); // Check server allowlist before loading any cache.
  if(epoch!==attempt)return;
  const store=watchStore({storage:localStorage,origin:'cloud:'+config.origin+':'+encodeURIComponent(uid),lock:(key,fn)=>navigator.locks?.request?navigator.locks.request(key,fn):fn()});
  context={store};$('loginSection').hidden=true;$('workspace').hidden=false;$('email').value='';render();await sync();
 }catch{if(epoch===attempt)clear('ログインできません。設定・アカウント・通信を確認してください。');}
 finally{if(epoch===attempt)$('signIn').disabled=false;}
};
$('logout').onclick=()=>clear('ログアウトしました。未同期の変更は同じアカウントの次回ログイン時に再送します。');
$('refresh').onclick=sync;$('cancel').onclick=resetForm;
$('cardForm').onsubmit=e=>{
 e.preventDefault();if(!context)return;
 const card=webCard({title:$('title').value,url:$('url').value,status:$('status').value});
 if(!card){note('対応する個別チャットURLを入力してください。');return;}
 if(edit?.id!==card.id&&context.store.cards().some(c=>c.id===card.id)){note('既存の登録は編集ボタンから変更してください。');return;}
 change([{kind:'upsert',card,baseVersion:edit?.id===card.id?edit.version:0}]);
};
window.addEventListener('online',sync);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
window.addEventListener('storage',e=>{if(context?.store.key===e.key){context.store.reload();render();}});
setInterval(()=>{if(!document.hidden)sync();},60000);
window.addEventListener('pagehide',()=>{if(session)clear('再ログインしてください。');});
