import {createHash,randomUUID} from 'node:crypto';
import {rememberThread} from './thread-link.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const email=s=>typeof s==='string'&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s)&&s.length<255;
const encode=s=>'=?UTF-8?B?'+Buffer.from(s).toString('base64')+'?=';
const wrap=b=>Buffer.from(b).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
export function makeMime(d,pdf,from){if(!email(from)||!email(d.to)||/[\r\n]/.test(d.subject))throw Error('Invalid headers');const boundary='pur_'+randomUUID();return Buffer.from([`From: ${from}`,`To: ${d.to}`,`Subject: ${encode(d.subject)}`,'MIME-Version: 1.0',`Content-Type: multipart/mixed; boundary="${boundary}"`,'',`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(d.text),`--${boundary}`,'Content-Type: application/pdf; name="nabidka.pdf"','Content-Disposition: attachment; filename="nabidka.pdf"','Content-Transfer-Encoding: base64','',wrap(pdf),`--${boundary}--`,''].join('\r\n')).toString('base64url');}
export function offerMail({archive,oauth,account,allowedRecipient,fetchImpl=globalThis.fetch}){
 if(!email(account)||!email(allowedRecipient))throw Error('Pilot recipient required');
 const scope=sha(account),draftKey=id=>'draft:'+id;
 const valid=id=>{if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid draft');return draftKey(id);};
 async function pdf(id){const blob=await archive.quotePdf(id);const bytes=Buffer.from(await blob.arrayBuffer());if(bytes.length>8*1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Original PDF unavailable or too large');return bytes;}
 async function get(id){const d=await archive.mailGet(valid(id));if(d.value?.scope!==scope)throw Error('Unknown draft');return d;}
 return {
 async offers(){const {items}=await archive.workspace();return items.filter(x=>x.key.startsWith('quote:')&&x.value?.pdf).map(x=>({id:x.value.id,number:x.value.state?.job?.number||x.value.id,customer:x.value.state?.job?.customer||'',savedAt:x.value.savedAt||''}));},
 async create(quoteId){const bytes=await pdf(quoteId);const id=randomUUID();const value={scope,quoteId,pdfHash:sha(bytes),to:allowedRecipient,subject:'Cenová nabídka',text:'Dobrý den,\n\nv příloze zasílám cenovou nabídku.\n\nS pozdravem'};const r=await archive.mailSave(draftKey(id),0,value);return {id,...r};},
 get,
 async save(id,revision,input){const old=await get(id);if(input.to!==allowedRecipient||!email(input.to)||typeof input.subject!=='string'||!input.subject.trim()||input.subject.length>120||/[\r\n]/.test(input.subject)||typeof input.text!=='string'||!input.text.trim()||input.text.length>10000)throw Error('Invalid pilot draft');return archive.mailSave(valid(id),revision,{...old.value,to:input.to,subject:input.subject,text:input.text});},
 async send(id,revision){const old=await get(id);if(old.revision!==revision)throw Error('Draft changed');const d=old.value;if(d.to!==allowedRecipient)throw Error('Recipient not allowed');const bytes=await pdf(d.quoteId);if(sha(bytes)!==d.pdfHash)throw Error('Original PDF changed');const token=await oauth.accessToken();const raw=makeMime(d,bytes,account);const key='attempt:'+id+'-'+revision;await archive.mailPrepare(valid(id),revision);const claim=await archive.mailClaim(key);if(!claim.claimed)return {status:claim.value.status};try{const r=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({raw}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Provider rejected or uncertain');const result=await r.json();if(!result.id)throw Error('No provider ID');await archive.mailResolve(key,'sent',result.id);let linked=true;try{await rememberThread(archive,account,result.threadId,d.quoteId);}catch{linked=false;}return {status:'sent',providerId:result.id,linked};}catch{try{await archive.mailResolve(key,'uncertain');}catch{}return {status:'uncertain'};}},
 async status(id,revision){await get(id);const r=await archive.mailGet('attempt:'+id+'-'+revision);return {status:r.value?.status||'draft',providerId:r.value?.providerId||null};}
 };
}
