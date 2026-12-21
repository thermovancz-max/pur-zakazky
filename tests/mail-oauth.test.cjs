const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp,readFile,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {randomBytes} = require('node:crypto');
const load = () => import('../mail/oauth.mjs');
const SCOPE='https://www.googleapis.com/auth/gmail.readonly';
test('OAuth uses one-time state, PKCE, and encrypted refresh token vault',async()=>{
 const {createGmailOAuth,encryptedTokenVault}=await load();
 const dir=await mkdtemp(join(tmpdir(),'pur-mail-test-'));
 try {
  const file=join(dir,'tokens.json'); const key=randomBytes(32).toString('hex');
  const vault=encryptedTokenVault({file,key});
  const calls=[];
  const oauth=createGmailOAuth({clientId:'client',clientSecret:'secret',redirectUri:'https://example.com/api/mail/google/callback',vault,
   fetchImpl:async(url,opts)=>{calls.push({url,opts}); if(url.includes('/token'))return {ok:true,json:async()=>({access_token:'access',refresh_token:'refresh-secret',scope:SCOPE})}; return {ok:true,json:async()=>({emailAddress:'test@gmail.com'})}; }});
  const u=new URL(oauth.start('office-session'));
  assert.equal(u.searchParams.get('code_challenge_method'),'S256');
  assert.equal(u.searchParams.get('scope'),SCOPE);
  assert.equal(u.searchParams.get('access_type'),'offline');
  const state=u.searchParams.get('state');
  await assert.rejects(()=>oauth.finish({state,code:'code',sessionId:'other-session'}),/state/);
  assert.equal((await oauth.finish({state,code:'code'})).email,'test@gmail.com'); // cross-site redirect has no SameSite=Strict session cookie
  assert.equal(calls.length,2);
  assert.ok(calls[0].opts.body.get('code_verifier'));
  assert.equal((await oauth.status()).connected,true);
  assert.equal((await vault.load()).refreshToken,'refresh-secret');
  assert.doesNotMatch(await readFile(file,'utf8'),/refresh-secret/);
  await assert.rejects(()=>oauth.finish({state,code:'code'}),/state/);
  assert.equal((await encryptedTokenVault({file,key}).load()).email,'test@gmail.com');
  await assert.rejects(()=>encryptedTokenVault({file,key:randomBytes(32).toString('hex')}).load());
 } finally {await rm(dir,{recursive:true,force:true});}
});
test('OAuth refuses missing refresh token and expired state',async()=>{
 const {createGmailOAuth}=await load();
 let now=1000; let saved=false;
 const oauth=createGmailOAuth({clientId:'a',clientSecret:'b',redirectUri:'https://example.com/callback',clock:()=>now,
  vault:{save:async()=>{saved=true;},load:async()=>null},fetchImpl:async()=>({ok:true,json:async()=>({access_token:'x',scope:SCOPE})})});
 let state=new URL(oauth.start('s')).searchParams.get('state');
 now+=601000;
 await assert.rejects(()=>oauth.finish({state,code:'c'}),/state/);
 state=new URL(oauth.start('s')).searchParams.get('state');
 await assert.rejects(()=>oauth.finish({state,code:'c'}),/required access/);
 assert.equal(saved,false);
});
