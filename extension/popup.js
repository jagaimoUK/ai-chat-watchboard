document.querySelector('#open').onclick=async()=>{
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 if(!tab?.url||!tab?.title||!/^https:\/\/(chatgpt\.com|chat\.openai\.com|gemini\.google\.com|claude\.ai|antigravity\.google\.com)\//i.test(tab.url)){
  document.querySelector('#note').textContent='対応するAIの個別チャットを開いてください。';return;
 }
 const payload=encodeURIComponent(JSON.stringify({url:tab.url.slice(0,2048),title:tab.title.slice(0,160)}));
 await chrome.tabs.create({url:'http://127.0.0.1:4788/#add='+payload});
 window.close();
};
