import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIncomingShare,startAndroidShare} from './web/android-share.mjs';

test('Android share extracts a single supported chat and removes tracking and fragment',()=>{
 assert.deepEqual(parseIncomingShare({
  text:'ここで確認してください。\n<https://chatgpt.com/c/fixture?token=remove&messageId=keep#drop>\n末尾',
  subject:' 日本語の\nチャット名 '
 }),{kind:'valid',row:{url:'https://chatgpt.com/c/fixture?messageId=keep',title:'日本語の チャット名',status:'unknown'}});
 assert.deepEqual(parseIncomingShare({text:'「https://gemini.google.com/app/fixture」。',subject:'https://tracking.example/?token=secret'}),
  {kind:'valid',row:{url:'https://gemini.google.com/app/fixture',title:'Geminiのチャット',status:'unknown'}});
});

test('Android share rejects unsupported, deceptive, nested, malformed and oversized links',()=>{
 for(const text of [
  'http://chatgpt.com/c/redacted','https://chatgpt.com/', 'https://example.com/chatgpt.com',
  'https://chatgpt.com.example.com/c/fixture','https://chatgpt.com@evil.test/c/fixture',
  'https://user:pass@chatgpt.com/c/fixture','https://evil.test/?q=https://chatgpt.com/c/fixture',
  'nothttps://chatgpt.com/c/fixture','https://chatgpt.com\\c\\fixture','https://chatgpt.com/c/fi\u200bxture',
  'x'.repeat(8192)+' https://chatgpt.com/c/fixture',
 ]) assert.deepEqual(parseIncomingShare({text}),{kind:'unsupported'},text.slice(0,160));
});

test('Android share requires one unambiguous allowlisted URL',()=>{
 const first='https://chatgpt.com/c/fixture';
 assert.equal(parseIncomingShare({text:first+'\n'+first+'?utm_campaign=drop'}).kind,'valid');
 assert.deepEqual(parseIncomingShare({text:first+'\nhttps://claude.ai/chat/other'}),{kind:'multiple'});
 assert.deepEqual(parseIncomingShare({text:'https://claude.ai/chat/other\nregular text',subject:'\u202e\n'}).row,
  {title:'Claudeのチャット',status:'unknown',url:'https://claude.ai/chat/other'});
});

test('Android bridge drains cold and warm shares once, without any persistence',async()=>{
 let cb=null;
 let pending={available:true,text:'https://claude.ai/chat/cold'};
 const polls=[];
 const plugin={
  async addListener(name,listener){assert.equal(name,'shareReceived');cb=listener;return {remove(){cb=null;}};},
  async takePendingShare(){polls.push(pending?.text);const current=pending;pending=null;return current||{available:false};},
 };
 const received=[];
 const listener=await startAndroidShare(plugin,entry=>received.push(entry));
 pending={available:true,text:'https://chatgpt.com/c/warm'};
 await Promise.all([cb(),cb()]);
 assert.deepEqual(received.map(x=>x.row.url),['https://claude.ai/chat/cold','https://chatgpt.com/c/warm']);
 assert.deepEqual(polls.filter(Boolean),received.map(x=>x.row.url));
 listener.remove();
 assert.equal(cb,null);
});
