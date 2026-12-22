import {renderRich} from './rich-text.mjs';
import {createHash,randomUUID} from 'node:crypto';
const API='https://gmail.googleapis.com/gmail/v1/users/me';
const idOK=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(s);
const email=/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const addresses=s=>{if(typeof s!=='string'||s.length>4000||/[\r\n]/.test(s))throw Error('Invalid recipients');const a=s.split(/[,;]/).map(x=>x.trim()).filter(Boolean);if(a.length>50||a.some(x=>!email.test(x)||x.length>254))throw Error('Invalid recipients');return [...new Set(a)];};
const encode=s=>'=?UTF-8?B?'+Buffer.from(s).toString('base64')+'?=';
const wrap=b=>Buffer.from(b).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
const esc=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const header=(m,n)=>String(m.payload?.headers?.find(h=>h.name.toLowerCase()===n.toLowerCase())?.value||'');
const extract=s=>[...new Set((s.match(/[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)||[]).filter(x=>email.test(x)))];
export function makeMessage(d,from,{send=false,reply}={}){
 const to=addresses(d.to||''),cc=addresses(d.cc||''),bcc=addresses(d.bcc||'');if(send&&!to.length&&!cc.length&&!bcc.length)throw Error('Recipient required');if(!email.test(from)||typeof d.subject!=='string'||d.subject.length>250||/[\r\n]/.test(d.subject)||typeof d.text!=='string'||d.text.length>200000)throw Error('Invalid message');
 const files=d.files||[];if(!Array.isArray(files)||files.length>20)throw Error('Invalid attachments');let size=0;const mixed='pur_'+randomUUID(),alt='pur_'+randomUUID();const lines=['From: '+from,...(to.length?['To: '+to.join(', ')]:[]),...(cc.length?['Cc: '+cc.join(', ')]:[]),...(bcc.length?['Bcc: '+bcc.join(', ')]:[]),'Subject: '+encode(d.subject),'MIME-Version: 1.0'];
 if(reply){const mid=header(reply,'Message-ID');if(/^<[^<>\s]+>$/.test(mid)){lines.push('In-Reply-To: '+mid,'References: '+mid);}}
 lines.push('Content-Type: multipart/mixed; boundary="'+mixed+'"','','--'+mixed,'Content-Type: multipart/alternative; boundary="'+alt+'"','','--'+alt,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(d.text));
 const inline=files.filter(f=>f.inline===true);const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif'};for(const f of inline){const ext=String(f.name).split('.').pop().toLowerCase(),b=Buffer.from(String(f.data),'base64');if(!imageTypes[ext]||!(ext==='png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='gif'?['GIF87a','GIF89a'].includes(b.subarray(0,6).toString()):b[0]===255&&b[1]===216&&b[2]===255))throw Error('Neplatný obrázek');}let html=esc(d.text);if(d.format===true)html=html.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/_([^_\n]+)_/g,'<em>$1</em>');html=html.replace(/\n/g,'<br>');if(d.rich!==undefined&&d.format===true)html=renderRich(d.rich);const related='pur_'+randomUUID();if(inline.length){html+=inline.map((f,i)=>'<div><img src="cid:pur-image-'+i+'@thermovan" alt="'+esc(f.name)+'"></div>').join('');lines.push('--'+alt,'Content-Type: multipart/related; boundary="'+related+'"','','--'+related);}else lines.push('--'+alt);lines.push('Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap('<div>'+html+'</div>'));if(inline.length){for(const [i,f] of inline.entries())lines.push('--'+related,'Content-Type: '+imageTypes[f.name.split('.').pop().toLowerCase()],'Content-ID: <pur-image-'+i+'@thermovan>','Content-Disposition: inline','Content-Transfer-Encoding: base64','',wrap(Buffer.from(f.data,'base64')));lines.push('--'+related+'--');}lines.push('--'+alt+'--');
 for(const f of files){if(typeof f.name!=='string'||!f.name||f.name.length>180||/[\r\n\x00]/.test(f.name)||typeof f.data!=='string'||! /^[A-Za-z0-9+/]*={0,2}$/.test(f.data))throw Error('Invalid attachment');const bytes=Buffer.from(f.data,'base64');size+=bytes.length;if(size>8*1024*1024)throw Error('Attachments too large');if(f.inline===true)continue;const name=encodeURIComponent(f.name).replace(/'/g,'%27').replace(/\*/g,'%2A');lines.push('--'+mixed,'Content-Type: application/octet-stream','Content-Disposition: attachment; filename*=UTF-8\'\''+name,'Content-Transfer-Encoding: base64','',wrap(bytes));}lines.push('--'+mixed+'--','');return {raw:Buffer.from(lines.join('\r\n')).toString('base64url'),...(reply&&idOK(reply.threadId)?{threadId:reply.threadId}:{})};
}
async function gateway(oauth,fetchImpl){const token=await oauth.accessToken('modify');return async(path,method='GET',body)=>{const r=await fetchImpl(API+path,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('Gmail HTTP '+r.status);return r.json();};}
const pendingDrafts=new Map();
const offerIdOK=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
function offerSendKey(id){return 'attempt:offer-'+id+'-1';}
async function offerSendStatus(archive,id){
 if(!offerIdOK(id)||!archive?.mailGet)throw Error('Invalid offer');
 const attempt=await archive.mailGet(offerSendKey(id));
 return {status:attempt.value?.status||'draft',providerId:attempt.value?.providerId||null};
}
async function claimOfferSend(archive,id,data){
 if(!offerIdOK(id)||!archive?.mailGet||!archive?.mailSave||!archive?.mailPrepare||!archive?.mailClaim||!archive?.mailResolve)
  throw Error('Offer sending unavailable');
 if(!data.to)throw Error('Recipient required');
 const prepared=await prepareOffer(archive,id),original=await archive.quotePdf(id),bytes=Buffer.from(await original.arrayBuffer());
 if(!bytes.length||bytes.length>8*1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Original PDF unavailable or too large');
 const matching=(Array.isArray(data.files)?data.files:[]).filter(file=>{
  if(file?.name!==prepared.fileName||typeof file.data!=='string'||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data))return false;
  const attached=Buffer.from(file.data,'base64');
  return attached.toString('base64')===file.data&&attached.equals(bytes);
 });
 if(matching.length!==1)throw Error('Original archived PDF must be attached unchanged');
 const attachmentHashes=(data.files||[]).map(file=>[file.name,createHash('sha256').update(Buffer.from(file.data,'base64')).digest('hex'),file.inline===true]);
 const fingerprint=createHash('sha256').update(JSON.stringify([
  id,data.to,data.cc||'',data.bcc||'',data.subject,data.text,data.rich||null,data.format===true,attachmentHashes,
 ])).digest('hex');
 const draftKey='draft:offer-'+id,value={quoteId:id,to:data.to,subject:data.subject,text:data.text,fingerprint};
 let draft=await archive.mailGet(draftKey);
 if(!draft.revision){
  try{draft=await archive.mailSave(draftKey,0,value);}
  catch(error){if(error.code!=='CONFLICT')throw error;draft=await archive.mailGet(draftKey);}
 }
 if(draft.value?.fingerprint!==fingerprint)throw Error('Offer already has a different or completed send attempt');
 await archive.mailPrepare(draftKey,draft.revision);
 const claim=await archive.mailClaim(offerSendKey(id));
 return claim.claimed?{key:offerSendKey(id)}:{status:claim.value?.status||'uncertain',providerId:claim.value?.providerId||null};
}
async function prepareOffer(archive,quoteId){
 if(typeof quoteId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(quoteId)||!archive?.workspace)throw Error('Invalid offer');
 const {items}=await archive.workspace(),item=items.find(row=>row.key==='quote:'+quoteId&&row.value?.id===quoteId&&row.value?.pdf);
 const job=item?.value?.state?.job,rates=item?.value?.state?.rates;
 if(!job||!rates)throw Error('Archived offer unavailable');
 const clean=(value,max=200)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
 const number=clean(job.number,120)||quoteId,to=clean(job.customerEmail,254);
 const signature=[rates.supplier,rates.supplierAddress,rates.phone,rates.email].map(value=>clean(value)).filter(Boolean);
 const text='Dobrý den,\n\nv příloze Vám zasíláme cenovou nabídku č. '+number+'.\n\nV případě dotazů nás neváhejte kontaktovat.\n\nS pozdravem,\n'+(signature.length?signature.join('\n'):'PUR Thermovan');
 const fileNumber=number.replace(/[\\/:*?"<>|]/g,'-');
 return {quoteId,number,to:email.test(to)?to:'',subject:'Cenová nabídka č. '+number,text,fileName:'Nabídka '+fileNumber+'.pdf'};
}
async function composeActionInternal({oauth,archive,action,data={},fetchImpl=globalThis.fetch,allowSend=false}){
 if(!['offer','prepare','save','send','open'].includes(action))throw Error('Invalid action');if(action==='send'&&!allowSend)throw Error('General sending disabled');if(data.draftId&&!idOK(data.draftId)||data.source&&!idOK(data.source))throw Error('Invalid ID');if(action==='offer')return prepareOffer(archive,data.offerId);const call=await gateway(oauth,fetchImpl),profile=await call('/profile');const from=profile.emailAddress;let original;if(data.source)original=await call('/messages/'+data.source+'?format=full');
 if(action==='open'){
 if(!idOK(data.source))throw Error('Neplatný koncept');let token='',found;for(let i=0;i<100;i++){const page=await call('/drafts?'+new URLSearchParams({maxResults:'100',...(token?{pageToken:token}:{})}));found=(page.drafts||[]).find(d=>d.message?.id===data.source);if(found||!page.nextPageToken)break;token=page.nextPageToken;}if(!found||!idOK(found.id))throw Error('Koncept nenalezen');const draft=await call('/drafts/'+found.id+'?format=full'),m=draft.message;let text='',html='',size=0;const files=[];async function walk(part){if(!part)return;const type=String(part.mimeType||'').toLowerCase();if(part.parts?.length){for(const child of part.parts)await walk(child);return;}const name=String(part.filename||'');const cid=String(part.headers?.find(h=>h.name.toLowerCase()==='content-id')?.value||'');const inline=/^<pur-image-\d+@thermovan>$/.test(cid);if(!name&&!inline&&!['text/plain','text/html'].includes(type))return;const body=part.body||{};if(body.size>8*1024*1024)throw Error('Příloha je příliš velká');const raw=body.attachmentId?(await call('/messages/'+m.id+'/attachments/'+encodeURIComponent(body.attachmentId))).data:body.data||'';if(typeof raw!=='string'||raw.length>12000000||!/^[A-Za-z0-9_-]*={0,2}$/.test(raw))throw Error('Neplatná příloha');const bytes=Buffer.from(raw,'base64url');if(name||inline){size+=bytes.length;if(size>8*1024*1024||files.length>=20)throw Error('Přílohy překračují limit');files.push({name:name||('obrazek.'+({'image/png':'png','image/jpeg':'jpg','image/gif':'gif'}[type]||'bin')),data:bytes.toString('base64'),size:bytes.length,inline});}else if(type==='text/plain')text=bytes.toString('utf8');else html=bytes.toString('utf8');}await walk(m.payload);if(text.length>200000||html.length>500000)throw Error('Koncept je příliš dlouhý');return {draftId:found.id,to:extract(header(m,'To')).join(', '),cc:extract(header(m,'Cc')).join(', '),bcc:extract(header(m,'Bcc')).join(', '),subject:header(m,'Subject').slice(0,250),text,html,files};
 }
 if(action==='prepare'){if(!original||!['reply','all','forward'].includes(data.mode))throw Error('Invalid source');const sender=extract(header(original,'Reply-To')||header(original,'From'));const others=extract(header(original,'To')+','+header(original,'Cc')).filter(x=>x.toLowerCase()!==from.toLowerCase()&&!sender.some(y=>y.toLowerCase()===x.toLowerCase()));const forward=data.mode==='forward';return {to:forward?'':sender.filter(x=>x.toLowerCase()!==from.toLowerCase()).join(', '),cc:data.mode==='all'?others.join(', '):'',subject:(forward?'Fwd: ':'Re: ')+header(original,'Subject').replace(/^(Re: |Fwd: )/i,''),text:'\n\n--- Původní zpráva ---\n'+header(original,'From')+'\n'+header(original,'Subject')+'\n'+String(original.snippet||'')};}
 const message=makeMessage(data,from,{send:action==='send',reply:data.mode==='reply'||data.mode==='all'?original:undefined});let draft;const op=typeof data.operationId==='string'&&/^[A-Za-z0-9-]{1,100}$/.test(data.operationId)?from.toLowerCase()+':'+data.operationId:null;for(const [k,v] of pendingDrafts)if(Date.now()-v.time>3600000)pendingDrafts.delete(k);if(!data.draftId&&op){const prior=pendingDrafts.get(op);if(prior?.id){draft=await call('/drafts/'+prior.id,'PUT',{message});}else if(prior){throw Error('Nejistý výsledek uložení. Zkontrolujte koncepty v Gmailu.');}else{if(pendingDrafts.size>=2000)throw Error('Příliš mnoho operací.');const rec={time:Date.now()};pendingDrafts.set(op,rec);draft=await call('/drafts','POST',{message});if(idOK(draft.id))rec.id=draft.id;}}else draft=await call('/drafts'+(data.draftId?'/'+data.draftId:''),data.draftId?'PUT':'POST',{message});if(!idOK(draft.id))throw Error('Invalid Gmail draft');if(action==='save')return {draftId:draft.id};const sent=await call('/drafts/send','POST',{id:draft.id});if(!idOK(sent.id))throw Error('Missing send acknowledgement');return {sentId:sent.id};
}
export async function composeAction(options){
 const {action,data={},archive,allowSend=false}=options;
 if(action==='offer-status')return offerSendStatus(archive,data.offerId);
 const offerMode=/^offer:([A-Za-z0-9_-]{1,100})$/.exec(data.mode||''),offerId=data.offerId||offerMode?.[1]||'';
 if(action!=='send'||!offerId)return composeActionInternal(options);
 if(!allowSend)return composeActionInternal(options);
 makeMessage(data,'sender@example.com',{send:true});
 const claim=await claimOfferSend(archive,offerId,data);
 if(claim.status){
  if(claim.status==='sent')return {sentId:claim.providerId,alreadySent:true};
  throw Error('Odeslání již probíhá nebo jeho výsledek není jistý. Zkontrolujte Odeslanou poštu; nabídku znovu odeslat nelze.');
 }
 try{
  const result=await composeActionInternal(options);
  await archive.mailResolve(claim.key,'sent',result.sentId);
  return {...result,status:'sent'};
 }catch(error){
  try{await archive.mailResolve(claim.key,'uncertain');}
  catch{console.warn('[offer-send] status remains transmitting');}
  throw Error('Výsledek odeslání není jistý. Zkontrolujte Odeslanou poštu; nabídku znovu odeslat nelze.');
 }
}
