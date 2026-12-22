const {test}=require('node:test');const assert=require('node:assert/strict');
const data={to:'a@example.com',cc:'b@example.com',bcc:'c@example.com',subject:'Poptávka',text:'**test** <script>',format:true,files:[{name:'foto.jpg',data:'YWJj'}]};
test('MIME addresses, Unicode, attachment, formatting and injection',async()=>{const {makeMessage}=await import('../mail/compose.mjs');const {composeScript}=await import('../mail/compose-ui.mjs');new Function(composeScript);const raw=Buffer.from(makeMessage(data,'office@example.com',{send:true}).raw,'base64url').toString();assert.match(raw,/Bcc: c@example.com/);assert.match(raw,/filename\*=UTF-8''foto.jpg/);assert.ok(raw.includes(Buffer.from('<div><strong>test</strong> &lt;script&gt;</div>').toString('base64')));assert.throws(()=>makeMessage({...data,subject:'x\r\nBcc: bad'},'office@example.com'));assert.throws(()=>makeMessage({...data,to:'',cc:'',bcc:''},'office@example.com',{send:true}));});
test('draft create, update, send and permission gate',async()=>{const {composeAction}=await import('../mail/compose.mjs');const calls=[];const oauth={accessToken:async p=>{assert.equal(p,'modify');return 'mock';}};const fetchImpl=async(url,o)=>{calls.push([url,o.method,o.body]);return {ok:true,json:async()=>url.endsWith('/profile')?{emailAddress:'office@example.com'}:{id:'draft1'}};};const opts={oauth,fetchImpl,data};assert.deepEqual(await composeAction({...opts,action:'save'}),{draftId:'draft1'});await composeAction({...opts,action:'save',data:{...data,draftId:'draft1'}});assert.ok(calls.some(c=>c[0].endsWith('/drafts/draft1')&&c[1]==='PUT'));await assert.rejects(()=>composeAction({...opts,action:'send'}));await composeAction({...opts,action:'send',allowSend:true});assert.equal(calls.at(-1)[0].split('/').at(-1),'send');});
test('reply all excludes own address and supports threading',async()=>{const {composeAction,makeMessage}=await import('../mail/compose.mjs');const original={threadId:'thread1',snippet:'hello',payload:{headers:[{name:'From',value:'a@example.com'},{name:'To',value:'office@example.com, b@example.com'},{name:'Message-ID',value:'<a@example.com>'},{name:'Subject',value:'Hello'}]}};const d=await composeAction({oauth:{accessToken:async()=> 'mock'},action:'prepare',data:{source:'abc',mode:'all'},fetchImpl:async url=>({ok:true,json:async()=>url.endsWith('/profile')?{emailAddress:'office@example.com'}:original})});assert.equal(d.to,'a@example.com');assert.equal(d.cc,'b@example.com');assert.equal(makeMessage({...data,...d},'office@example.com',{reply:original}).threadId,'thread1');});
test('offer composer uses the archived recipient, number, company signature and original PDF identity',async()=>{const {composeAction}=await import('../mail/compose.mjs');const archive={workspace:async()=>({items:[{key:'quote:offer-1',value:{id:'offer-1',pdf:{id:'pdf-1'},state:{job:{number:'N-2026-17',customerEmail:'client@example.com'},rates:{supplier:'PUR Thermovan',supplierAddress:'Jeseník',phone:'+420 700 000 000',email:'office@example.com'}}}}]})};const d=await composeAction({archive,action:'offer',data:{offerId:'offer-1'}});assert.deepEqual(d,{quoteId:'offer-1',number:'N-2026-17',to:'client@example.com',subject:'Cenová nabídka č. N-2026-17',text:'Dobrý den,\n\nv příloze Vám zasíláme cenovou nabídku č. N-2026-17.\n\nV případě dotazů nás neváhejte kontaktovat.\n\nS pozdravem,\nPUR Thermovan\nJeseník\n+420 700 000 000\noffice@example.com',fileName:'Nabídka N-2026-17.pdf'});await assert.rejects(()=>composeAction({archive,action:'offer',data:{offerId:'../offer-1'}}));});
test('offer composer markup and boot script expose archived PDF preview inside mail client',async()=>{const [{composeMarkup,composeScript},{offerComposeBootScript}]=await Promise.all([import('../mail/compose-ui.mjs'),import('../mail/offer-compose-boot.mjs')]);new Function(composeScript);new Function(offerComposeBootScript);assert.match(composeMarkup,/id="offer-preview"/);assert.match(composeScript,/api\/mail\/compose\/offer/);assert.match(composeScript,/api\/workspace\/quotes\//);assert.match(offerComposeBootScript,/offerId/);});
function offerArchive(bytes){
 const ledger=new Map();
 return {
  workspace:async()=>({items:[{key:'quote:offer-1',value:{id:'offer-1',pdf:{id:'pdf-1'},state:{job:{number:'N-1'},rates:{supplier:'PUR Thermovan'}}}}]}),
  quotePdf:async()=>new Blob([bytes],{type:'application/pdf'}),
  async mailGet(key){const item=ledger.get(key);return {revision:item?.revision||0,value:item?.value||null};},
  async mailSave(key,expectedVersion,value){const old=ledger.get(key);if((old?.revision||0)!==expectedVersion)throw Object.assign(Error('conflict'),{code:'CONFLICT'});const item={revision:expectedVersion+1,value};ledger.set(key,item);return item;},
  async mailPrepare(draftKey,revision){const key='attempt:'+draftKey.slice(6)+'-'+revision;if(!ledger.has(key)){const draft=ledger.get(draftKey);ledger.set(key,{revision:1,value:{status:'prepared',snapshot:draft.value}});}return ledger.get(key);},
  async mailClaim(key){const item=ledger.get(key);if(item.value.status!=='prepared')return {claimed:false,value:item.value};item.revision++;item.value={...item.value,status:'transmitting'};return {claimed:true,value:item.value};},
  async mailResolve(key,status,providerId){const item=ledger.get(key);if(!['transmitting','uncertain'].includes(item.value.status))throw Error('invalid status');item.revision++;item.value={...item.value,status,providerId:status==='sent'?providerId:null};return item;},
 };
}
test('offer send is durably claimed once and status prevents a repeated send',async()=>{
 const {composeAction}=await import('../mail/compose.mjs'),bytes=Buffer.from('%PDF-offer-original'),archive=offerArchive(bytes);let sent=0;
 const data={mode:'offer:offer-1',to:'client@example.com',subject:'Cenová nabídka č. N-1',text:'Nabídka N-1',format:false,files:[{name:'Nabídka N-1.pdf',data:bytes.toString('base64')}]};
 const options={oauth:{accessToken:async()=> 'mock'},archive,action:'send',data,allowSend:true,fetchImpl:async url=>({ok:true,json:async()=>{if(url.endsWith('/profile'))return {emailAddress:'office@example.com'};if(url.endsWith('/drafts/send')){sent++;return {id:'gmail-sent-1'};}return {id:'gmail-draft-1'};}})};
 const results=await Promise.allSettled([composeAction(options),composeAction(options)]);
 assert.equal(sent,1);
 assert.ok(results.some(result=>result.status==='fulfilled'&&result.value.sentId==='gmail-sent-1'));
 assert.equal((await composeAction({archive,action:'offer-status',data:{offerId:'offer-1'}})).status,'sent');
 const again=await composeAction(options);
 assert.equal(again.alreadySent,true);
 assert.equal(sent,1);
 await assert.rejects(()=>composeAction({...options,data:{...data,subject:'Jiný předmět'}}),/different or completed/);
});
test('uncertain offer send stays blocked and rejects a substituted PDF',async()=>{
 const {composeAction}=await import('../mail/compose.mjs'),bytes=Buffer.from('%PDF-offer-original'),archive=offerArchive(bytes);let sent=0;
 const data={mode:'offer:offer-1',to:'client@example.com',subject:'Nabídka',text:'Nabídka',format:false,files:[{name:'Nabídka N-1.pdf',data:bytes.toString('base64')}]};
 const base={oauth:{accessToken:async()=> 'mock'},archive,action:'send',data,allowSend:true};
 await assert.rejects(()=>composeAction({...base,data:{...data,files:[{name:'Nabídka N-1.pdf',data:Buffer.from('%PDF-forged').toString('base64')}]}}),/Original archived PDF/);
 const fetchImpl=async url=>({ok:true,json:async()=>{
  if(url.endsWith('/profile'))return {emailAddress:'office@example.com'};
  if(url.endsWith('/drafts/send')){sent++;throw Error('network timeout');}
  return {id:'gmail-draft-1'};
 }});
 await assert.rejects(()=>composeAction({...base,fetchImpl}),/Výsledek odeslání není jistý/);
 assert.equal((await composeAction({archive,action:'offer-status',data:{offerId:'offer-1'}})).status,'uncertain');
 await assert.rejects(()=>composeAction({...base,fetchImpl:async()=>{sent++;throw Error('should not resend');}}),/znovu odeslat nelze/);
 assert.equal(sent,1);
});
