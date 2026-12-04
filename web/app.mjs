import {labels,states,webCard,chatLink} from './shared.mjs';
const $=id=>document.getElementById(id);
const make=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
const key='watchboard-pins-v1';
let pins=[], selected='', editing=null, snapshot=null, failed=false, pending=false;
try{const raw=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(raw))pins=raw.slice(0,300).map(r=>r&&webCard(r,r.updatedAt)).filter(Boolean);}catch{}
const scope={local:'ローカル',cloud:'クラウド',web:'Web・手動登録'};
const sourceNames={codex:'Codex', 'claude-code':'Claude Code','gemini-cli':'Gemini CLI','antigravity-cli':'Antigravity CLI','antigravity-app':'Antigravity アプリ'};
const order=Object.fromEntries(['waiting','running','queued','failed','idle','unavailable','unknown','done'].map((x,i)=>[x,i]));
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
 const a=make('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function action(name,fn){const b=make('button',name);b.type='button';b.onclick=fn;return b;}
function allRows(){
 const sources=[snapshot?.local,snapshot?.cloud].flatMap(s=>s?.rows||[]);
 const auto=sources.map(r=>failed?{...r,status:'unavailable'}:r);
 const urlKey=raw=>{const x=chatLink(raw);if(!x)return '';const u=new URL(x.url);if(x.provider==='chatgpt')u.search='';return u.href;};
 const urls=new Set(auto.map(r=>urlKey(r.url)).filter(Boolean));
 return [...auto,...pins.filter(p=>!urls.has(urlKey(p.url)))];
}
function render(){
 $('offline').hidden=!failed;
 const rows=allRows(), q=$('query').value.trim().toLocaleLowerCase();
 const matched=rows.filter(r=>(!selected||selected===r.provider)&&(!q||[r.title,r.project,r.branch,r.machine,labels[r.provider],r.sessionId].filter(Boolean).join(' ').toLocaleLowerCase().includes(q)));
 matched.sort((a,b)=>order[a.status]-order[b.status]||(b.updatedAt||0)-(a.updatedAt||0)||a.title.localeCompare(b.title,'ja'));
 $('counts').replaceChildren(...['waiting','running','done','unavailable'].map(s=>{const box=make('div',undefined,'tile');box.append(make('b',String(matched.filter(r=>r.status===s).length)),make('span',states[s]));return box;}));
 const l=snapshot?.local,c=snapshot?.cloud;
 $('local').textContent=failed?'監視盤との接続が切れています':l?.state==='ok'?'接続済み · '+fmt(l.seenAt):l?'取得不能：Agent Lookoutを起動':'確認中';
 $('cloud').textContent=failed?'取得不能':c?.state==='off'?'未接続（任意）':c?.state==='ok'?'接続済み · '+fmt(c.seenAt):c?'取得不能：Codex CLI・ログインを確認':'確認中';
 $('details').textContent=l?.state==='ok'?Object.entries(l.sources).map(([k,v])=>k+' '+v).join(' ／ '):'';
 $('cards').replaceChildren();
 if(!matched.length)$('cards').append(make('p',selected||q?'該当するチャットはありません。':'まだチャットがありません。Agent Lookoutを起動するか、下からWebチャットを登録してください。','empty'));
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
 editing=row?.id||null;$('title').value=row?.title||'';$('url').value=row?.url||'';options.value=row?.status||'unknown';
 $('cancel').hidden=!editing;$('remove').hidden=!editing;$('add').open=true;$('title').focus();
}
function save(next){try{localStorage.setItem(key,JSON.stringify(next));pins=next;return true;}catch{msg('ブラウザーに保存できませんでした。');return false;}}
$('query').addEventListener('input',render);
$('pin').addEventListener('submit',e=>{
 e.preventDefault();const card=webCard({title:$('title').value,url:$('url').value,status:options.value});
 if(!card){msg('対応サービスの個別チャットURLを入力してください。サービスのトップページは登録できません。');return;}
 const next=[card,...pins.filter(p=>p.id!==card.id&&p.id!==editing)].slice(0,300);
 if(!save(next))return;fill(null);$('add').open=false;msg('チャットを登録しました。');render();
});
const remove=action('登録を削除',()=>{if(editing&&save(pins.filter(p=>p.id!==editing))){fill(null);$('add').open=false;msg('登録を削除しました。');render();}});remove.id='remove';remove.hidden=true;$('cancel').after(remove);
$('cancel').onclick=()=>{fill(null);$('add').open=false;};
async function refresh(){
 if(pending)return;pending=true;$('refresh').disabled=true;
 try{const r=await fetch('/api/overview',{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();snapshot=await r.json();failed=false;}catch{failed=true;}
 finally{pending=false;$('refresh').disabled=false;render();}
}
$('refresh').onclick=refresh;document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
setInterval(()=>{if(!document.hidden)refresh();},15000);
providerButtons();render();refresh();
// Optional extension supplies only the clicked tab's title and URL via fragment.
if(location.hash.startsWith('#add=')){
 let form=null;try{const h=location.hash.slice(5);if(h.length<6000)form=webCard(JSON.parse(decodeURIComponent(h)));}catch{}
 history.replaceState(null,'',location.pathname);
 if(form){fill(form);editing=null;$('cancel').hidden=true;$('remove').hidden=true;msg('取り込むチャットを確認して保存してください。');}
}


const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let installPrompt=null;
if(!installed()){
 $('install').hidden=false;
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
 $('install').onclick=async()=>{
  if(!installPrompt){$('installHelp').hidden=!$('installHelp').hidden;return;}
  const action=installPrompt;installPrompt=null;
  try {await action.prompt();} catch {$('installHelp').hidden=false;}
 };
 window.addEventListener('appinstalled',()=>{$('install').hidden=true;$('installHelp').hidden=true;});
}
if(window.isSecureContext&&'serviceWorker' in navigator){
 navigator.serviceWorker.register('/sw.js').catch(()=>{}); // Online use still works.
}
const fileInput=$('linkFile');
$('importLinks').onclick=()=>fileInput.click();
$('exportLinks').onclick=()=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,links:pins},null,2)],{type:'application/json'}));
 const a=make('a');a.href=url;a.download='ai-watchboard-links.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10_000);
 $('transferStatus').textContent=pins.length+'件を書き出しました。';
};
fileInput.onchange=async()=>{
 const f=fileInput.files?.[0];fileInput.value='';
 if(!f)return;
 try{
  if(f.size>2*1024*1024)throw Error();
  const data=JSON.parse(await f.text());
  if(data.version!==1||!Array.isArray(data.links)||data.links.length>300)throw Error();
  const merged=new Map(pins.map(r=>[r.id,r]));let count=0;
  for(const item of data.links){
   if(!item||typeof item!=='object')continue;
   const stamp=Number.isFinite(item.updatedAt)?item.updatedAt:null;
   const row=webCard(item,stamp);if(!row||merged.has(row.id)||merged.size>=300)continue;
   merged.set(row.id,row);count++;
  }
  if(save([...merged.values()])){$('transferStatus').textContent=count+'件を追加しました。既存の登録は上書きしていません。';render();}
 }catch{$('transferStatus').textContent='監視盤から書き出したJSONを選んでください。';}
};
