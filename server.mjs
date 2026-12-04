import http from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { cloudSnapshot, localSnapshot, reader } from './sources.mjs';
const exec=promisify(execFile);
const web=new URL('./web/',import.meta.url);
const files=new Map([
 ['/', ['index.html','text/html']], ['/styles.css',['styles.css','text/css']],
 ['/app.mjs',['app.mjs','text/javascript']], ['/shared.mjs',['shared.mjs','text/javascript']],
 ['/app.webmanifest',['app.webmanifest','application/manifest+json']], ['/sw.js',['sw.js','text/javascript']],
 ...[180,192,512].map(n=>['/icon-'+n+'.png',['icon-'+n+'.png','image/png']]),
]);
const csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const headers={'Content-Security-Policy':csp,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'};
function respond(res,code,type,body){
 res.writeHead(code,{...headers,'Content-Type':type+(type.startsWith('image/')?'':'; charset=utf-8')});res.end(body);
}
export async function readLookout(port, request=fetch) {
 const res=await request('http://127.0.0.1:'+port+'/api/sessions',{redirect:'error',signal:AbortSignal.timeout(1800),headers:{Accept:'application/json'}});
 if(!res.ok||!res.body)throw Error('Lookout unavailable');
 let total=0;const chunks=[];
 for await(const chunk of res.body){total+=chunk.byteLength;if(total>8*1024*1024)throw Error('Lookout response too large');chunks.push(chunk);}
 return localSnapshot(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
export async function readCloud(command=exec){
 // Fixed arguments. Do not call exec/resume, and do not read or store credentials.
 const args=['cloud','list','--json','--limit','20'];
 const windows=process.platform==='win32';
 const {stdout}=await command(windows?'cmd.exe':'codex',windows?['/d','/c','codex',...args]:args,{shell:false,timeout:12000,maxBuffer:2*1024*1024,windowsHide:true});
 return cloudSnapshot(JSON.parse(stdout));
}
export function createCollectors({lookoutPort=4777,cloudEnabled=false,localLoad=()=>readLookout(lookoutPort),cloudLoad=readCloud,localTTL=12000,cloudTTL=60000}={}){
 const local=reader(localLoad,localTTL),cloud=reader(cloudLoad,cloudTTL);
 return ()=>Promise.all([local(),cloudEnabled?cloud():{rows:[],sources:{},state:'off',seenAt:null}]);
}
function validMobileHost(host){
 return typeof host==='string'&&host.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ts\.net$/.test(host);
}
function validMobileUser(user){return typeof user==='string'&&user.length<=200&&/^[^\s@,]+@[^\s@,]+$/.test(user);}
export function createWatchboard(options={}){
 const {port=4788,lookoutPort=4777,collect=createCollectors(options),mobile=null}=options;
 if(mobile&&(!validMobileHost(mobile.host)||!validMobileUser(mobile.user)))throw Error('Invalid mobile configuration');
 return http.createServer(async(req,res)=>{
  const host='127.0.0.1:'+(res.socket?.localPort||port);
  const privateRequest=req.url?.startsWith('/api/');
  const origin=mobile?'https://'+mobile.host:'http://'+host;
  // Mobile is a separate loopback listener. Serve strips client-supplied
  // identity headers and provides the signed-in tailnet identity.
  const allowed=mobile
    ?(req.headers.host===mobile.host||req.headers.host===host)&&
     typeof req.headers['tailscale-user-login']==='string'&&
     req.headers['tailscale-user-login'].toLowerCase()===mobile.user.toLowerCase()&&
     ['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    :req.headers.host===host;
  if(!allowed||(privateRequest&&((req.headers.origin&&req.headers.origin!==origin)||!['same-origin','none',undefined].includes(req.headers['sec-fetch-site'])))){
   respond(res,403,'text/plain',mobile?'許可したTailscaleアカウントで接続してください。':'Local access only');return;
  }
  if(req.method!=='GET'){respond(res,405,'text/plain','Read-only');return;}
  try{
   if(req.url==='/api/overview'){
    const [l,c]=await collect();
    respond(res,200,'application/json',JSON.stringify({local:l,cloud:c,mode:mobile?'mobile':'desktop',lookoutUrl:mobile?null:'http://127.0.0.1:'+lookoutPort+'/'}));return;
   }
   if(req.url==='/api/health'){respond(res,200,'application/json','{"ok":true}');return;}
   const f=files.get(req.url);
   if(!f){respond(res,404,'text/plain','Not found');return;}
   respond(res,200,f[1],await readFile(new URL(f[0],web)));
  }catch{respond(res,500,'text/plain','ページを読み込めませんでした');}
 });
}
export function getOptions(args) {
 let port=4788,lookoutPort=4777,mobilePort=4789,cloudEnabled=false,mobileHost='',mobileUser='';
 for(const arg of args){
  if(arg==='--codex-cloud'){cloudEnabled=true;continue;}
  if(arg.startsWith('--mobile-host=')){mobileHost=arg.slice(14).toLowerCase();if(!validMobileHost(mobileHost))throw Error('モバイルURLのホスト名には .ts.net の名前を指定してください。');continue;}
  if(arg.startsWith('--mobile-user=')){mobileUser=arg.slice(14);if(!validMobileUser(mobileUser))throw Error('Tailscaleのログイン名を指定してください。');continue;}
  const m=/^--(port|lookout-port|mobile-port)=(\d{1,5})$/.exec(arg);
  if(!m||Number(m[2])<1024||Number(m[2])>65535)throw Error('Usage: node server.mjs [--port=4788] [--lookout-port=4777] [--codex-cloud] [--mobile-host=PC.tailnet.ts.net --mobile-user=you@example.com --mobile-port=4789]');
  if(m[1]==='port')port=Number(m[2]);else if(m[1]==='lookout-port')lookoutPort=Number(m[2]);else mobilePort=Number(m[2]);
 }
 if(Boolean(mobileHost)!==Boolean(mobileUser))throw Error('モバイルには --mobile-host と --mobile-user の両方が必要です。');
 if(port===lookoutPort||(mobileHost&&[port,lookoutPort].includes(mobilePort)))throw Error('Watchboard and Agent Lookout require different ports');
 return {port,lookoutPort,cloudEnabled,mobilePort,mobile:mobileHost?{host:mobileHost,user:mobileUser}:null};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const servers=[];
 function launch(options,port,label){
  const server=createWatchboard(options);servers.push(server);
  server.once('error',error=>{
   console.error(error.code==='EADDRINUSE'?'ポート '+port+' が使用中です。ポートの指定を確認してください。':'起動できませんでした。');
   for(const s of servers)s.close();process.exitCode=1;
  });
  server.listen(port,'127.0.0.1',()=>console.log(label));
 }
 try{
  const o=getOptions(process.argv.slice(2)),collect=createCollectors(o);
  launch({...o,collect,mobile:null},o.port,'AIチャット監視盤: http://127.0.0.1:'+o.port+'/');
  if(o.mobile)launch({...o,collect},o.mobilePort,'スマホ用（Tailscale Serve経由）: https://'+o.mobile.host+'/');
 }catch(e){console.error(e.message);process.exitCode=1;}
}
