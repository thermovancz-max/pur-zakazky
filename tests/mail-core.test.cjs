const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../mail/core.mjs');
test('imports are idempotent and mailbox-specific', async () => {
  const { normalizeMessage, createMailWorkspace } = await load();
  const w = createMailWorkspace();
  const a = normalizeMessage('gmail', 'a@gmail.com', {id:'123',subject:'Poptavka'});
  const b = normalizeMessage('gmail', 'b@gmail.com', {id:'123'});
  assert.deepEqual(w.importMessages([a,a]), {added:1,total:1});
  assert.deepEqual(w.importMessages([a,b]), {added:1,total:2});
});
test('draft revision conflict, exact PDF binding, duplicate send intent', async () => {
  const { createMailWorkspace } = await load();
  const w = createMailWorkspace();
  const d = w.saveDraft({ provider:'gmail', mailbox:'test', to:'test@example.com', subject:'N0001 V01', text:'Nabidka', offerVersionId:'v01', pdfId:'pdf-v01' });
  const a = w.prepareSend(d.id, 1);
  assert.equal(w.prepareSend(d.id, 1).id, a.id);
  assert.equal(a.snapshot.pdfId, 'pdf-v01');
  assert.throws(() => w.saveDraft({...d,text:'old'},0), {code:'CONFLICT'});
  const next = w.saveDraft({...d,text:'updated',pdfId:'pdf-v02'},1);
  assert.equal(a.snapshot.pdfId, 'pdf-v01');
  assert.notEqual(w.prepareSend(next.id, 2).id, a.id);
});
test('Gmail reader enforces label and OAuth state', async () => {
  const {createGmailReader,gmailAuthorizationUrl} = await import('../mail/gmail.mjs');
  assert.throws(() => createGmailReader({token:'x'}));
  const calls=[];
  const reader=createGmailReader({token:'secret',labelId:'Label_123',fetchImpl:async (url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({messages:[{id:'abc'}]})};}});
  assert.deepEqual((await reader.listPage()).ids,['abc']);
  assert.match(calls[0].url,/labelIds=Label_123/);
  assert.equal(calls[0].opts.headers.Authorization,'Bearer secret');
  assert.throws(()=>gmailAuthorizationUrl({clientId:'id',redirectUri:'http://localhost',state:'short'}));
});
