import raw from './cloud-config.mjs';
import {cloudConfig,localMigrationOrigin} from './cloud-config-util.mjs';
import {createCloudSession,CloudHttpError} from './cloud-session.mjs';
import {watchStore} from './client-sync.mjs';
import {migrationOperations,migrationSource,accountRequest} from './migration-source.mjs';
import {requestApi,storageLock} from './platform.mjs';
import {webCard,states,chatLink,labels} from './shared.mjs';
const $=id=>document.getElementById(id),native=globalThis.Capacitor?.isNativePlatform?.()===true,config=cloudConfig(raw);
const localPage=!!localMigrationOrigin(location.origin),canMigrate=native||localPage;
let session=null,context=null,edit=null,epoch=0,busy=false,migrating=false;
const canObserveCi=!!config&&(native||location.origin===config.origin);
const ciLabels=Object.freeze({success:'成功',failure:'失敗',cancelled:'キャンセル',skipped:'対象外',neutral:'中立',
 timed_out:'時間切れ',action_required:'要対応',stale:'古い結果',startup_failure:'起動失敗',
 queued:'待機中',in_progress:'実行中',requested:'実行要求',waiting:'待機中',pending:'待機中',unknown:'状態不明'});
const note=s=>{$('notice').textContent=s;};
const element=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const button=(text,fn)=>{const e=element('button',text);e.type='button';e.onclick=fn;return e;};
async function transport(url,{method,headers,body}){
 if(native){
  const r=await globalThis.Capacitor.Plugins.CapacitorHttp.request({url,method,headers,data:body,disableRedirects:true,connectTimeout:5000,readTimeout:15000,responseType:'json'});
  if(r.status!==200)throw new CloudHttpError(r.status);return typeof r.data==='string'?JSON.parse(r.data):r.data;
 }
 const r=await fetch(url,{method,headers,body:typeof body==='string'?body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new CloudHttpError(r.status);return r.json();
}
function resetForm(){edit=null;$('cardForm').reset();$('status').value='unknown';}
function clear(message){
 epoch++;session?.logout();context=null;busy=false;migrating=false;resetForm();$('cards').replaceChildren();$('conflicts').replaceChildren();
 $('providerFilter').value='';$('stateFilter').value='';$('search').value='';
 $('ciPanel').hidden=true;$('ciRows').replaceChildren();
 $('workspace').hidden=true;$('loginSection').hidden=!session;$('email').value='';$('password').value='';$('signIn').disabled=false;note(message);
}
function render(){
 if(!context)return;
 $('cards').replaceChildren();
 const all=context.store.cards(), provider=$('providerFilter').value, state=$('stateFilter').value, query=$('search').value.trim().toLowerCase();
 const visible=all.filter(row=>(!provider||row.provider===provider)&&(!state||row.status===state)&&(!query||row.title.toLowerCase().includes(query)));
 for(const row of visible){
  const article=element('article'),info=element('div'),actions=element('div');actions.className='actions';
  info.append(element('h2',row.title),element('p',[labels[row.provider],states[row.status]||states.unknown,'手動登録'].join('・')));
  const at=new Date(row.updatedAt);if(Number.isFinite(at.valueOf())){
   const time=element('time','最終更新 '+at.toLocaleString('ja-JP'));time.dateTime=at.toISOString();time.className='small';info.append(time);
  }
  const link=element('a','チャットを開く');link.href=chatLink(row.url).url;link.target='_blank';link.rel='noopener noreferrer';
  if(native)link.onclick=e=>{e.preventDefault();globalThis.Capacitor.Plugins.Browser.open({url:link.href}).catch(()=>note('リンクを開けませんでした。'));};
  actions.append(link,button('編集',()=>{edit={id:row.id,version:context.store.versionFor(row.id)};$('title').value=row.title;$('url').value=row.url;$('status').value=row.status;}),button('削除',()=>{if(confirm('この登録を削除しますか？'))change([{kind:'delete',id:row.id,baseVersion:context.store.versionFor(row.id)}]);}));
  article.append(info,actions);$('cards').append(article);
 }
 if(!visible.length)$('cards').append(element('p',all.length?'条件に一致する登録はありません。':'登録はまだありません。'));
 $('conflicts').replaceChildren();
 for(const op of context.store.conflicts()){
  const c=op.card||op.previous;const p=element('p','競合：'+(c?.title||'削除操作')+'（サーバーの記録を維持）');
  if(c)p.append(button('変更内容をフォームに表示',()=>{resetForm();$('title').value=c.title;$('url').value=c.url;$('status').value=c.status;if(context.store.cards().some(r=>r.id===c.id))edit={id:c.id,version:context.store.versionFor(c.id)};}));
  $('conflicts').append(p);
 }
 $('refresh').disabled=busy;
 $('migrate').hidden=!canMigrate;$('migrate').disabled=busy||migrating;
}
async function sync(){
 const target=context;if(!target||busy)return;busy=true;render();
 try{await target.store.reconcile(accountRequest(target,()=>context,session));if(context===target)note(target.store.pending()?'同期保留中':'同期済み');}
 catch(e){if(context!==target)return;if([401,403].includes(e.status)){clear('認証が無効です。再ログインしてください。');return;}
 note(e.code==='SERVER_ROLLBACK'?'クラウドの履歴が古いため同期を停止しました。':'同期できません。端末の保存済みデータを表示しています。');}
 finally{if(context===target){busy=false;render();}}
}
async function syncCi(){
 const target=context;
 if(!canObserveCi||!target||target.ciBusy||target.ciDisabled)return;
 target.ciBusy=true;
 const panel=$('ciPanel'), rows=$('ciRows');
 try{
  const value=await session.request('/api/ci');
  if(context!==target)return;
  if(!value.enabled){target.ciDisabled=true;panel.hidden=true;return;}
  if(!Array.isArray(value.targets)||value.targets.length>2)throw Error('Invalid CI observation');
  panel.hidden=false;rows.replaceChildren();
  for(const item of value.targets){
   if(typeof item.repo!=='string'||!(/^[a-z0-9-]+\/[a-z0-9_.-]+$/).test(item.repo))throw Error('Invalid CI repository');
   const card=element('article'),info=element('div');
   info.append(element('h3',item.repo+' '+(item.kind==='pr'?'PR #':'')+item.ref));
   card.append(info);rows.append(card);
   if(item.state!=='observed'){info.append(element('p','取得不能・CI状態は未確認'));continue;}
   if(typeof item.sha!=='string'||!(/^[a-f0-9]{40}$/).test(item.sha)||!Array.isArray(item.checks)||item.checks.length>30)
    throw Error('Invalid CI checks');
   const seen=new Date(item.checkedAt);
   info.append(element('p','コミット '+item.sha.slice(0,12)+'・取得 '+seen.toLocaleTimeString('ja-JP')+
     (item.incomplete?'・一部取得のみ':'')));
   if(!item.checks.length)info.append(element('p','対象ワークフローを未確認'));
   const list=element('ul');
   for(const run of item.checks){
    if(!Number.isSafeInteger(run.id)||run.id<=0||typeof run.status!=='string')throw Error('Invalid run');
    const li=element('li'),link=element('a',(Object.hasOwn(ciLabels,run.status)?ciLabels[run.status]:'状態不明')+' · run '+run.id);
    link.href='https://github.com/'+item.repo+'/actions/runs/'+run.id;link.target='_blank';link.rel='noopener noreferrer';
    if(native)link.onclick=e=>{e.preventDefault();globalThis.Capacitor.Plugins.Browser.open({url:link.href}).catch(()=>note('リンクを開けませんでした。'));};
    li.append(link);list.append(li);
   }
   if(list.childElementCount)info.append(list);
  }
 }catch(e){
  if(context!==target)return;
  if(e?.status===404){target.ciDisabled=true;panel.hidden=true;return;}
  if([401,403].includes(e?.status)){clear('認証が無効です。再ログインしてください。');return;}
  if(!panel.hidden)rows.replaceChildren(element('p','取得不能・CI状態は未確認'));
 }finally{target.ciBusy=false;}
}
function refreshAll(){void sync();void syncCi();}
async function change(ops){
 const target=context;if(!target)return;
 try{await target.store.enqueue(ops);if(context!==target)return;resetForm();render();note('端末に保存しました。');await sync();}
 catch{if(context===target)note('端末に保存できませんでした。変更は確定していません。');}
}
for(const [k,label] of Object.entries(states)){
 if(k==='unavailable')continue;const o=element('option',label);o.value=k;$('status').append(o);$('stateFilter').append(o.cloneNode(true));
}
for(const [k,label] of Object.entries(labels)){const o=element('option',label);o.value=k;$('providerFilter').append(o);}
$('providerFilter').onchange=render;$('stateFilter').onchange=render;$('search').oninput=render;
$('status').value='unknown';$('back').hidden=!canMigrate;$('back').href=native?'/index.html':'/';
if(config&&(canMigrate||location.origin===config.origin)){session=createCloudSession(config,transport);clear('専用アカウントでログインしてください。');}
else note('クラウド接続先が未設定です。配備済みの正式なアプリを利用してください。');
$('login').onsubmit=async e=>{
 e.preventDefault();if(!session||$('signIn').disabled)return;
 const attempt=++epoch;$('signIn').disabled=true;const email=$('email').value,password=$('password').value;$('password').value='';note('認証中');
 try{
  const uid=await session.login(email,password);
  if(epoch!==attempt)return;
  await session.request('/api/sync'); // Check server allowlist before loading any cache.
  if(epoch!==attempt)return;
  const store=watchStore({storage:localStorage,origin:'cloud:'+config.origin+':'+encodeURIComponent(uid),lock:(key,fn)=>navigator.locks?.request?navigator.locks.request(key,fn):fn()});
  context={store,uid,email};$('loginSection').hidden=true;$('workspace').hidden=false;$('email').value='';render();refreshAll();
 }catch{if(epoch===attempt)clear('ログインできません。設定・アカウント・通信を確認してください。');}
 finally{if(epoch===attempt)$('signIn').disabled=false;}
};
$('logout').onclick=()=>clear('ログアウトしました。未同期の変更は同じアカウントの次回ログイン時に再送します。');
$('refresh').onclick=refreshAll;$('cancel').onclick=resetForm;
$('migrate').onclick=async()=>{
 const target=context;if(!canMigrate||!target||busy||migrating)return;
 migrating=true;render();
 try{
  const cards=await migrationSource({storage:localStorage,native,origin:location.origin,request:requestApi,lock:storageLock});
  if(context!==target||session.uid()!==target.uid)return;
  const ops=migrationOperations(cards);
  if(!ops.length){note('移行対象の登録はありません。');return;}
  if(!confirm(target.email+' のクラウドアカウントへ '+ops.length+' 件を追加します。既存のクラウド登録・削除履歴は優先し、移行元は削除しません。続けますか？'))return;
  if(context!==target||session.uid()!==target.uid)return;
  await target.store.enqueue(ops);
  if(context!==target)return;
  note('移行対象を端末に保存しました。既存・削除済みのクラウド登録は上書きしません。');
  await sync();
 }catch{if(context===target)note('移行できません。接続元の同期・競合・保存容量を確認してください。元の登録は保持されています。');}
 finally{if(context===target){migrating=false;render();}}
};
$('cardForm').onsubmit=e=>{
 e.preventDefault();if(!context)return;
 const card=webCard({title:$('title').value,url:$('url').value,status:$('status').value});
 if(!card){note('対応する個別チャットURLを入力してください。');return;}
 if(edit?.id!==card.id&&context.store.cards().some(c=>c.id===card.id)){note('既存の登録は編集ボタンから変更してください。');return;}
 change([{kind:'upsert',card,baseVersion:edit?.id===card.id?edit.version:0}]);
};
window.addEventListener('online',refreshAll);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshAll();});
window.addEventListener('storage',e=>{if(context?.store.key===e.key){context.store.reload();render();}});
setInterval(()=>{if(!document.hidden)refreshAll();},60000);
window.addEventListener('pagehide',()=>{if(session)clear('再ログインしてください。');});
