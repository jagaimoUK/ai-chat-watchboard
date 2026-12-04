export const labels = Object.freeze({ chatgpt:'ChatGPT', codex:'Codex', antigravity:'Antigravity', gemini:'Gemini', claude:'Claude', 'claude-code':'Claude Code' });
export const states = Object.freeze({ waiting:'確認待ち', running:'実行中', queued:'順番待ち', idle:'待機中', done:'完了', failed:'失敗', stopped:'停止', unknown:'状態不明', unavailable:'取得不能' });
export function chatLink(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let u; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const p=u.pathname;
  let provider=null;
  if (['chatgpt.com','chat.openai.com'].includes(u.hostname)) {
    if (/^\/codex\/tasks\/[a-z0-9_-]+\/?$/i.test(p)) provider='codex';
    else if (/^\/(?:g\/[a-z0-9_-]+\/)?c\/[a-z0-9_-]+\/?$/i.test(p)) provider='chatgpt';
  } else if (u.hostname==='gemini.google.com' && /^\/(?:u\/\d+\/)?app\/[a-z0-9_-]+\/?$/i.test(p)) provider='gemini';
  else if (u.hostname==='claude.ai' && /^\/chat\/[a-z0-9_-]+\/?$/i.test(p)) provider='claude';
  else if (u.hostname==='claude.ai' && /^\/code\/session_[a-z0-9_-]+\/?$/i.test(p)) provider='claude-code';
  else if (u.hostname==='antigravity.google.com' && /^\/remote(?:\/[a-z0-9_-]+)?\/?$/i.test(p)) provider='antigravity';
  if (!provider) return null;
  // Do not retain tracking data or transfer arbitrary query/fragment values.
  const keep = provider==='chatgpt' ? ['messageId'] : provider==='antigravity' ? ['conversationId','sessionId'] : [];
  const params=new URLSearchParams();
  for(const k of keep){const v=u.searchParams.get(k);if(v && /^[a-z0-9_-]{1,180}$/i.test(v))params.set(k,v);}
  u.search=params.toString();u.hash='';
  if(provider==='antigravity' && /^\/remote\/?$/.test(p) && !u.search) return null;
  return { provider, url:u.href };
}
export function webCard(raw, previousTime=null) {
  if (!raw || typeof raw!=='object') return null;
  const link=chatLink(raw.url);
  const title=typeof raw.title==='string'?raw.title.trim().slice(0,160):'';
  if (!link || !title) return null;
  const path=link.provider==='chatgpt'?new URL(link.url).pathname:link.url;
  const id='web:'+link.provider+':'+path;
  const status=Object.hasOwn(states,raw.status)&&raw.status!=='unavailable'?raw.status:'unknown';
  return {...link,id,title,status,scope:'web',updatedAt:previousTime??Date.now()};
}
