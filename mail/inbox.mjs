import { createHash } from 'node:crypto';
import { createGmailReader } from './gmail.mjs';
import {findThread} from './thread-link.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
export function parseGmail(message,label,account){
 if(!message.labelIds?.includes(label)||!message.id) return null;
 const headers=message.payload?.headers||[];
 const header=n=>String(headers.find(h=>h.name.toLowerCase()===n)?.value||'').slice(0,1000);
 const attachments=[],texts=[];
 function walk(p){if(!p)return;if(p.filename)attachments.push({name:String(p.filename).slice(0,240),size:p.body?.size||0});else if(p.mimeType==='text/plain'&&p.body?.data)texts.push(Buffer.from(p.body.data,'base64url').toString('utf8').slice(0,10000)); for(const child of p.parts||[])walk(child);}
 walk(message.payload);
 return {key:'message:'+hash(account+'\0'+message.id),providerId:message.id,threadId:message.threadId||message.id,from:header('from'),subject:header('subject'),date:header('date'),text:texts.join('\n').slice(0,16000)||String(message.snippet||'').slice(0,1000),attachments:attachments.slice(0,30)};
}
export function createInbox({archive,oauth,labelId,account,fetchImpl=globalThis.fetch}){
 if(!archive||!oauth||!/^Label_[A-Za-z0-9_-]+$/.test(labelId||'')||!account)throw Error('Explicit custom label and account required');
 const prefix=hash(account+'\0'+labelId),cursor='sync:inbox-'+prefix;
 return {
 async sync(){const token=await oauth.accessToken(),reader=createGmailReader({token,labelId,fetchImpl});const old=await archive.mailGet(cursor);const page=await reader.listPage(old.value?.next||undefined);let added=0;for(const id of page.ids){const row=parseGmail(await reader.getMessage(id),labelId,account);if(!row)continue;const prior=await archive.mailGet(row.key);if(prior.revision)continue;try{await archive.mailSave(row.key,0,{...row,scope:prefix});added++;}catch(e){if(e.code!=='CONFLICT')throw e;}}await archive.mailSave(cursor,old.revision,{next:page.nextPageToken||null});return {added,more:!!page.nextPageToken};},
 async list(offset=0){const r=await archive.mailList(prefix,offset);const cache=new Map();for(const m of r.items){if(!m.link){if(!cache.has(m.threadId))cache.set(m.threadId,findThread(archive,account,m.threadId));const quoteId=await cache.get(m.threadId);if(quoteId)m.suggestedQuoteId=quoteId;}}return r;},
 async link(key,revision,caseId){if(!/^message:[a-f0-9]{64}$/.test(key)||!String(caseId).trim()||String(caseId).length>120)throw Error('Invalid link');const m=await archive.mailGet(key);if(m.value?.scope!==prefix)throw Error('Unknown message');return archive.mailSave('link:'+key.slice(8),revision,{caseId:String(caseId).trim(),scope:prefix});}
 };
}
