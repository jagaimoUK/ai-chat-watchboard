const label='[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
export function cloudConfig(raw){
 if(!raw||typeof raw.origin!=='string'||typeof raw.apiKey!=='string')return null;
 if(!new RegExp('^https://'+label+'(?:\\.'+label+')?\\.run\\.app$').test(raw.origin))return null;
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(raw.apiKey))return null;
 return {origin:raw.origin,apiKey:raw.apiKey};
}
export function localMigrationOrigin(raw){
 if(typeof raw!=='string'||!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(raw))return null;
 try{const u=new URL(raw);return u.origin===raw&&Number(u.port)>=1024&&Number(u.port)<=65535?raw:null;}catch{return null;}
}
