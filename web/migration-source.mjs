import {webCard} from './shared.mjs';
import {legacyCards,nativeOrigin,nativeOriginKey,watchStore,standaloneStore} from './client-sync.mjs';
import {localMigrationOrigin} from './cloud-config-util.mjs';
export function migrationOperations(cards){
 if(!Array.isArray(cards)||cards.length>1000)throw Error('Migration size limit');
 const result=[],seen=new Set();
 for(const raw of cards){
  const card=webCard(raw,Number.isSafeInteger(raw?.updatedAt)&&raw.updatedAt>=0?raw.updatedAt:null);
  if(!card||seen.has(card.id))throw Error('Invalid or duplicate migration card');
  seen.add(card.id);result.push({kind:'migrate',card});
 }
 return result;
}
export async function migrationSource({storage,native,origin,request,lock}){
 if(native){
  const mode=JSON.parse(storage.getItem('watchboard-native-mode-v1')||'null');
  const host=nativeOrigin(JSON.parse(storage.getItem(nativeOriginKey)||'null'));
  if(mode==='standalone'||!host)return standaloneStore({storage,lock}).cards();
  origin=host;
 }else if(!localMigrationOrigin(origin))throw Error('Invalid source origin');
 const store=watchStore({storage,origin,legacy:native?[]:legacyCards(storage),lock});
 await store.reconcile((path,body)=>request(origin,path,body));
 if(store.pending()||store.conflicts().length)throw Error('Resolve source conflicts and pending operations first');
 return store.cards();
}
export function accountRequest(target,current,session){
 return async(path,body)=>{
  if(current()!==target||session.uid()!==target.uid)throw Error('Account changed');
  const result=await session.request(path,body);
  if(current()!==target||session.uid()!==target.uid)throw Error('Account changed');
  return result;
 };
}
