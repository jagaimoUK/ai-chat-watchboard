// Token destination is pinned by deployment/build configuration.
export function cloudConfig(raw){
 if(!raw||typeof raw.origin!=='string'||typeof raw.apiKey!=='string')return null;
 if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.run\.app$/.test(raw.origin))return null;
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(raw.apiKey))return null;
 return {origin:raw.origin,apiKey:raw.apiKey};
}
