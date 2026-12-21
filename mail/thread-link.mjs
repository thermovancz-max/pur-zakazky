import {createHash} from 'node:crypto';
export const threadKey=(account,thread)=>'sync:thread-'+createHash('sha256').update(account+'\0'+thread).digest('hex');
export async function rememberThread(archive,account,thread,quoteId){
 if(!thread||typeof thread!=='string'||!quoteId)return;
 const key=threadKey(account,thread);
 for(let i=0;i<3;i++){const old=await archive.mailGet(key);if(old.value?.ambiguous||old.value?.quoteId===quoteId)return;
 try{await archive.mailSave(key,old.revision,old.revision?{ambiguous:true}:{quoteId});return;}catch(e){if(e.code!=='CONFLICT')throw e;}}
 throw Error('Thread link conflict');
}
export async function findThread(archive,account,thread){if(!thread)return null;const r=await archive.mailGet(threadKey(account,thread));return r.value?.ambiguous?null:r.value?.quoteId||null;}
