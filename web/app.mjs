import {cloudConfig,localMigrationOrigin} from './cloud-config-util.mjs';
import {labels,states,webCard,chatLink} from './shared.mjs';
import {authDenied,legacyCards,nativeOrigin,nativeOriginKey,statusEvents,watchStore,standaloneStore} from './client-sync.mjs';
import {native,notifyStatuses,notificationPermission,openExternal,requestApi,storageLock} from './platform.mjs';
const $=id=>document.getElementById(id);
const make=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
const storage=window.localStorage;
const nativeModeKey='watchboard-native-mode-v1';
let selected='', editing=null, editVersion=undefined, snapshot=null, previous=null, failed=false, context=null;
let syncText='最初の同期を確認中', denied=false, updatedAt=null;
const load=(key,fallback=null)=>{try{return JSON.parse(storage.getItem(key)||'null')??fallback;}catch{return fallback;}};
const write=(key,value)=>{try{storage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
let notifications=load('watchboard-notify-v1',false)===true;
function setup(origin){
 context=origin?{
  origin, overviewKey:'watchboard-overview-v1:'+origin, deniedKey:'watchboard-denied-v1:'+origin,
  store:watchStore({storage,origin,legacy:native?[]:legacyCards(storage),lock:storageLock}),refreshing:false,
 }:{standalone:true,origin:null,store:standaloneStore({storage,lock:storageLock}),refreshing:false};
 denied=!context.standalone&&load(context.deniedKey,false)===true;
 const saved=!context.standalone&&!denied?load(context.overviewKey):null;
 snapshot=saved?.snapshot??null;updatedAt=saved?.at??null;
 previous=null;failed=!!saved;
 syncText=origin?'同期を確認中':'端末内に保存（PC未連携・自動取得なし）';
}
setup(native?(load(nativeModeKey)==='standalone'?null:nativeOrigin(load(nativeOriginKey))):location.origin);
const pins=()=>context&&!denied?context.store.cards():[];
const scope={local:'ローカル',cloud:'クラウド',web:'Web・手動登録'};
const sourceNames={codex:'Codex', 'claude-code':'Claude Code','gemini-cli':'Gemini CLI','antigravity-cli':'Antigravity CLI','antigravity-app':'Antigravity アプリ'};
const order=Object.fromEntries(['waiting','running','queued','failed','stopped','idle','unavailable','unknown','done'].map((x,i)=>[x,i]));
const fmt=t=>t&&Number.isFinite(t)?new Date(t).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'時刻未取得';
const options=$('status');
for(const [k,v] of Object.entries(states)){if(k==='unavailable')continue;const o=make('option',v);o.value=k;options.append(o);}
options.value='unknown';
function providerButtons(){
 const all=[['','すべて'],...Object.entries(labels)];
 const buttons=$('providers').querySelectorAll('button');
 if(buttons.length){for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.provider===selected));return;}
 for(const [id,label] of all){const b=make('button',label);b.type='button';b.dataset.provider=id;b.setAttribute('aria-pressed',String(id===selected));b.onclick=()=>{selected=id;providerButtons();render();};$('providers').append(b);}
}
function anchor(label,url){
 const a=make('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';
 if(native)a.onclick=e=>{e.preventDefault();if(chatLink(url))openExternal(url).catch(()=>msg('チャットを開けませんでした。'));};
 return a;
}
function action(name,fn){const b=make('button',name);b.type='button';b.onclick=fn;return b;}
function allRows(){
 const sources=[snapshot?.local,snapshot?.cloud].flatMap(s=>s?.rows||[]);
 const auto=sources;
 const urlKey=raw=>{const x=chatLink(raw);if(!x)return '';const u=new URL(x.url);if(x.provider==='chatgpt')u.search='';return u.href;};
 const urls=new Set(auto.map(r=>urlKey(r.url)).filter(Boolean));
 return [...auto,...pins().filter(p=>!urls.has(urlKey(p.url)))];
}
function render(){
 $('offline').hidden=!failed||denied;
 $('offline').textContent=updatedAt?'オフライン：最終取得 '+fmt(updatedAt)+' の表示です。現在の進行状況は未確認です。':'PCに接続できません。TailscaleとPCの起動を確認してください。';
 $('syncStatus').textContent=(denied?'この接続は許可されていません。Tailscaleの利用アカウントを確認してください。':syncText)+(context&&!denied&&context.store.pending()?' · 同期待ち '+context.store.pending()+'件':'');
 const conflicts=context&&!denied?context.store.conflicts().length:0;
 $('recover').hidden=!conflicts;$('recover').textContent='競合した変更 '+conflicts+'件を確認';
 $('pinFields').disabled=!context||denied;
 $('importLinks').disabled=!context||denied;
 $('exportLinks').disabled=!context||denied;
 $('refresh').disabled=!context||context.standalone||!!context?.refreshing;
 if(native)$('standaloneMode').disabled=!!context?.standalone;
 const rows=allRows(), q=$('query').value.trim().toLocaleLowerCase();
 const matched=rows.filter(r=>(!selected||selected===r.provider)&&(!q||[r.title,r.project,r.branch,r.machine,labels[r.provider],r.sessionId].filter(Boolean).join(' ').toLocaleLowerCase().includes(q)));
 matched.sort((a,b)=>order[a.status]-order[b.status]||(b.updatedAt||0)-(a.updatedAt||0)||a.title.localeCompare(b.title,'ja'));
 $('counts').replaceChildren(...['waiting','running','done','unavailable'].map(s=>{const box=make('div',undefined,'tile');box.append(make('b',String(matched.filter(r=>r.status===s).length)),make('span',states[s]));return box;}));
 const l=snapshot?.local,c=snapshot?.cloud;
 $('local').textContent=context?.standalone?'未連携':failed?'監視盤との接続が切れています':l?.state==='ok'?'接続済み · '+fmt(l.seenAt):l?'取得不能：Agent Lookoutを起動':'確認中';
 $('cloud').textContent=context?.standalone?'未連携':failed?'取得不能':c?.state==='off'?'未接続（任意）':c?.state==='ok'?'接続済み · '+fmt(c.seenAt):c?'取得不能：Codex CLI・ログインを確認':'確認中';
 $('details').textContent=l?.state==='ok'?Object.entries(l.sources).map(([k,v])=>k+' '+v).join(' ／ '):'';
 $('cards').replaceChildren();
 if(!matched.length)$('cards').append(make('p',selected||q?'該当するチャットはありません。':context?.standalone?'まだチャットがありません。下からWebチャットを登録してください。':'まだチャットがありません。Agent Lookoutを起動するか、下からWebチャットを登録してください。','empty'));
 for(const r of matched){
  const card=make('article'), info=make('div'), bar=make('div',undefined,'actions');
  info.append(make('span',states[r.status]||states.unknown,'badge '+r.status),make('span',(Object.hasOwn(sourceNames,r.source)?sourceNames[r.source]:labels[r.provider])+' · '+scope[r.scope],'badge'),make('h2',r.title));
  info.append(make('p',[r.project,r.branch,r.machine,fmt(r.updatedAt)].filter(Boolean).join(' · ')));
  const link=chatLink(r.url);
  if(link)bar.append(anchor('チャットを開く ↗',link.url));
  if(r.scope==='local'){
   if(snapshot?.mode==='mobile')bar.append(make('small','PCのLookoutで探す'));
   if(snapshot?.lookoutUrl&&/^http:\/\/127\.0\.0\.1:\d{4,5}\/$/.test(snapshot.lookoutUrl))bar.append(anchor('Lookoutで探す ↗',snapshot.lookoutUrl));
   bar.append(action('IDコピー',async()=>{try{await navigator.clipboard.writeText(r.sessionId);msg('セッションIDをコピーしました。');}catch{msg(r.sessionId);}}));
  }
  if(r.scope==='web')bar.append(action('編集',()=>fill(r)));
  card.append(info,bar);$('cards').append(card);
 }
}
function msg(s){$('feedback').textContent=s;}
function fill(row){
 editing=row?.id||null;editVersion=editing?context?.store.versionFor(editing):undefined;$('title').value=row?.title||'';$('url').value=row?.url||'';options.value=row?.status||'unknown';
 $('cancel').hidden=!editing;$('remove').hidden=!editing;$('add').open=true;$('title').focus();
}
async function save(changes){
 const target=context;
 if(!target||denied)return false;
 try{
  await target.store.enqueue(changes);
  if(target!==context)return false;
  render();
  return true;
 }catch{if(target===context)msg('端末に保存できませんでした。ストレージの空き容量を確認してください。');return false;}
}
$('query').addEventListener('input',render);
$('pin').addEventListener('submit',async e=>{
 e.preventDefault();const card=webCard({title:$('title').value,url:$('url').value,status:options.value});
 if(!card){msg('対応サービスの個別チャットURLを入力してください。サービスのトップページは登録できません。');return;}
 const newLink=editing&&editing!==card.id;
 if(!await save([{kind:'upsert',card,baseVersion:editing===card.id?editVersion:undefined}]))return;
 fill(null);$('add').open=false;
 msg(newLink?'別のチャットとして端末に保存しました。元の登録も残しています。':context?.standalone?'端末内に保存しました。':'端末に保存しました。接続時にPCと同期します。');
 render();refresh();
});
const remove=action('登録を削除',async()=>{if(editing&&await save([{kind:'delete',id:editing,baseVersion:editVersion}])){fill(null);$('add').open=false;msg(context?.standalone?'端末内の登録を削除しました。':'登録を削除しました。接続時にPCと同期します。');render();refresh();}});remove.id='remove';remove.hidden=true;$('cancel').after(remove);
$('cancel').onclick=()=>{fill(null);$('add').open=false;};
async function refresh(){
 const target=context;
 if(!target||target.standalone||target.refreshing)return;
 target.refreshing=true;$('refresh').disabled=true;
 const request=(path,body)=>requestApi(target.origin,path,body);
 try{
  const [overview,sync]=await Promise.allSettled([request('/api/overview'),target.store.reconcile(request)]);
  const unauthorized=[overview,sync].some(x=>x.status==='rejected'&&authDenied(x.reason));
  const wasDenied=load(target.deniedKey,false)===true;
  if(unauthorized)write(target.deniedKey,true);
  else if(overview.status==='fulfilled')write(target.deniedKey,false);
  if(context!==target)return;
  if(unauthorized||(wasDenied&&overview.status!=='fulfilled')){
   denied=true;snapshot=null;updatedAt=null;previous=null;failed=false;
   $('recoveryText').hidden=true;$('recoveryText').value='';
   fill(null);$('add').open=false;document.activeElement?.blur();
   return;
  }
  denied=false;
  let cacheError=false;
  if(overview.status==='fulfilled'){
   const fresh=overview.value;
   if(!fresh||!['desktop','mobile'].includes(fresh.mode)||!Array.isArray(fresh.local?.rows)||!Array.isArray(fresh.cloud?.rows))throw Error('Invalid overview');
   snapshot=fresh;failed=false;updatedAt=Date.now();
   const cached=write(target.overviewKey,{at:updatedAt,snapshot});
   const before=previous;previous=fresh;
   if(notifications)notifyStatuses(statusEvents(before,fresh)).catch(()=>{});
   if(!cached)cacheError=true;
  }else{failed=true;previous=null;}
  if(sync.status==='fulfilled')syncText='手動登録：自動同期済み';
  else if(sync.reason?.code==='SERVER_ROLLBACK')syncText='PC側の同期履歴が端末より古いため、同期を保留しました。登録は端末に保持されています。';
  else if(sync.reason?.status===404)syncText='PCの監視盤を最新版に更新すると自動同期できます。登録はこの端末に残ります。';
  else syncText='手動登録：同期できません。保存した変更は再接続時に送信します。';
  if(cacheError)syncText+=' · チャット一覧を端末に保存できませんでした。';
 }catch{failed=true;previous=null;}
 finally{target.refreshing=false;if(context===target)render();}
}
$('refresh').onclick=refresh;document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('online',refresh);
window.addEventListener('storage',e=>{if(e.key===context?.store.key){context.store.reload();render();}});
setInterval(()=>{if(!document.hidden)refresh();},15000);
$('nativeSetup').hidden=!native;
if(native||localMigrationOrigin(location.origin))import('./cloud-config.mjs').then(m=>{$('cloudEntry').hidden=!cloudConfig(m.default);}).catch(()=>{});
if(native){
 $('serverUrl').value=nativeOrigin(load(nativeOriginKey))??'';
 $('standaloneMode').onclick=()=>{
  if(!write(nativeModeKey,'standalone')){msg('利用モードを保存できませんでした。');return;}
  $('recoveryText').hidden=true;$('recoveryText').value='';
  setup(null);fill(null);$('add').open=false;
  msg('端末単独モードに切り替えました。PC側の登録は変更しません。');render();
 };
 $('serverForm').onsubmit=e=>{
  e.preventDefault();
  const next=nativeOrigin($('serverUrl').value);
  if(!next){msg('Tailscale Serveの https://PC名.ネットワーク名.ts.net を入力してください。');return;}
  if(!write(nativeOriginKey,next)||!write(nativeModeKey,'connected')){msg('接続先を端末に保存できませんでした。');return;}
  if(context?.standalone||next!==context?.origin){
   $('recoveryText').hidden=true;$('recoveryText').value='';
   setup(next);fill(null);$('add').open=false;
  }
  $('serverUrl').value=next;
  msg('接続先を保存しました。');render();refresh();
 };
}
const notificationButton=$('notify');
notificationButton.hidden=!native&&!('Notification' in globalThis);
notificationButton.setAttribute('aria-pressed',String(notifications));
notificationButton.textContent=notifications?'完了・停止通知：オン':'完了・停止通知：オフ';
notificationButton.onclick=async()=>{
 try{
  const next=(!notifications&&await notificationPermission(true));
  if(next===notifications&&!next){msg('通知を許可できませんでした。端末・ブラウザーの通知設定を確認してください。');return;}
  if(!write('watchboard-notify-v1',next)){msg('通知設定を保存できませんでした。');return;}
  notifications=next;previous=null;
  notificationButton.setAttribute('aria-pressed',String(next));
  notificationButton.textContent=next?'完了・停止通知：オン':'完了・停止通知：オフ';
  msg(next?'画面を開いて確認できた完了・停止を通知します。':'通知をオフにしました。');
 }catch{msg('通知を有効にできませんでした。');}
};
providerButtons();render();refresh();
// Optional extension supplies only the clicked tab's title and URL via fragment.
if(location.hash.startsWith('#add=')){
 let form=null;try{const h=location.hash.slice(5);if(h.length<6000)form=webCard(JSON.parse(decodeURIComponent(h)));}catch{}
 history.replaceState(null,'',location.pathname);
 if(form){fill(form);editing=null;$('cancel').hidden=true;$('remove').hidden=true;msg('取り込むチャットを確認して保存してください。');}
}

// Do not load the Android bridge in PWA or in a future iOS wrapper.
if(native&&globalThis.Capacitor?.getPlatform?.()==='android'&&
 globalThis.Capacitor?.isPluginAvailable?.('AndroidIncomingShare')){
 import('./android-share.mjs').then(({startAndroidShare})=>startAndroidShare(
  globalThis.Capacitor.Plugins.AndroidIncomingShare,
  share=>{
   if(share.kind==='multiple'){msg('複数のチャットリンクがあります。1件ずつ共有してください。');return;}
   if(share.kind!=='valid'){msg('対応サービスの個別チャットのリンクを含むテキストを共有してください。');return;}
   if(!context||denied){msg('接続を確認するか、端末単独モードに切り替えてから共有してください。');return;}
   const row=webCard(share.row);
   if(!row)return;
   if($('add').open&&($('title').value||$('url').value)&&
      !window.confirm('未保存の入力を、共有されたチャットのリンクに置き換えますか？')){
    msg('共有リンクを取り込まず、入力中の内容を残しました。');return;
   }
   const existing=pins().find(card=>card.id===row.id);
   // Keep the previous title/status of a duplicate; never save on receipt.
   fill(existing||{...row,id:null});
   msg(existing?'このチャットは登録済みです。変更する場合は確認して保存してください。':'共有されたチャットを確認し、必要なら名前を直して保存してください。');
  },
  ()=>msg('共有リンクを読み取れませんでした。もう一度共有してください。')
 )).catch(()=>msg('共有リンクを読み取れませんでした。もう一度共有してください。'));
}

const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let installPrompt=null;
if(!native&&!installed()){
 $('install').hidden=false;
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
 $('install').onclick=async()=>{
  if(!installPrompt){$('installHelp').hidden=!$('installHelp').hidden;return;}
  const action=installPrompt;installPrompt=null;
  try {await action.prompt();} catch {$('installHelp').hidden=false;}
 };
 window.addEventListener('appinstalled',()=>{$('install').hidden=true;$('installHelp').hidden=true;});
}
if(!native&&window.isSecureContext&&'serviceWorker' in navigator){
 navigator.serviceWorker.register('/sw.js').catch(()=>{}); // Online use still works.
}
const fileInput=$('linkFile');
$('importLinks').onclick=()=>fileInput.click();
function recover(text){
 $('recoveryText').value=text;$('recoveryText').hidden=false;$('recoveryText').focus();$('recoveryText').select();
}
function exportData(name,data){
 const text=JSON.stringify(data,null,2);
 if(native){recover(text);return;}
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
 const a=make('a');a.href=url;a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10_000);
}
$('recover').onclick=()=>{
 const conflicts=context?.store.conflicts()??[];
 if(denied||!conflicts.length)return;
 $('transfer').open=true;
 const links=[...new Map(conflicts.map(o=>o.card||o.previous).filter(Boolean).map(c=>[c.id,c])).values()];
 exportData('ai-watchboard-conflicts.json',{version:1,links,changes:conflicts});
 $('transferStatus').textContent='競合した変更のバックアップです。同期済みの登録は書き換えていません。';
};
$('exportLinks').onclick=()=>{
 if(denied)return;
 const links=pins();exportData('ai-watchboard-links.json',{version:1,links});
 $('transferStatus').textContent=links.length+(native?'件を表示しました。必要なときだけJSONをコピーしてください。':'件を書き出しました。');
};
fileInput.onchange=async()=>{
 const f=fileInput.files?.[0];fileInput.value='';
 if(!f)return;
 try{
  if(f.size>8*1024*1024)throw Error();
  const data=JSON.parse(await f.text());
  if(data.version!==1||!Array.isArray(data.links)||data.links.length>1000)throw Error();
  const merged=new Map(pins().map(r=>[r.id,r]));const changes=[];
  for(const item of data.links){
   if(!item||typeof item!=='object')continue;
   const stamp=Number.isFinite(item.updatedAt)?item.updatedAt:null;
   const row=webCard(item,stamp);if(!row||merged.has(row.id)||merged.size>=1000)continue;
   merged.set(row.id,row);changes.push({kind:'migrate',card:row});
  }
  if(await save(changes)){$('transferStatus').textContent=changes.length+'件を取り込み対象にしました。既存の登録は上書きしません。';render();refresh();}
 }catch{$('transferStatus').textContent='監視盤から書き出したJSONを選んでください。';}
};
