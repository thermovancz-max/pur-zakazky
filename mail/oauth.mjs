// Server-only Google OAuth. No tokens are exposed to browsers or written to logs.
import { randomBytes, createHash, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const PROFILE = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const TTL = 10 * 60 * 1000;
const b64 = b => b.toString('base64url');
const sha = s => b64(createHash('sha256').update(s).digest());

export function encryptedTokenVault({ file, key }) {
  if (!file || !/^[a-f\d]{64}$/i.test(key || '')) throw Error('Vault path and 32-byte hex encryption key required');
  const secret = Buffer.from(key, 'hex');
  return {
    async save(data) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', secret, nonce);
      const payload = Buffer.from(JSON.stringify(data));
      const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
      const contents = JSON.stringify({ version: 1, nonce: b64(nonce), ciphertext: b64(encrypted), tag: b64(cipher.getAuthTag()) });
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${b64(randomBytes(12))}.tmp`;
      await writeFile(tmp, contents, { flag: 'wx', mode: 0o600 });
      await rename(tmp, file);
    },
    async load() {
      let stored;
      try { stored = JSON.parse(await readFile(file, 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      if (stored.version !== 1) throw Error('Unknown vault format');
      const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(stored.nonce, 'base64url'));
      decipher.setAuthTag(Buffer.from(stored.tag, 'base64url'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, 'base64url')), decipher.final()]).toString('utf8'));
    },
    async clear() { try { await unlink(file); } catch (e) { if (e.code !== 'ENOENT') throw e; } },
  };
}

export function createGmailOAuth({ clientId, clientSecret, redirectUri, vault, fetchImpl = globalThis.fetch, clock = Date.now, expectedEmail, isSessionActive = () => true, enableSend = false, enableModify = false }) {
  if (!clientId || !clientSecret || !redirectUri || !vault) throw Error('Incomplete Google OAuth configuration');
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && ['localhost','127.0.0.1'].includes(redirect.hostname))) throw Error('HTTPS callback required');
  const pending = new Map();
  function start(sessionId) {
    if (!sessionId) throw Error('Office session required');
    for (const [state, p] of pending) if (clock() > p.until) pending.delete(state);
    if (pending.size >= 128) throw Error('Too many pending requests');
    const state = b64(randomBytes(32));
    const verifier = b64(randomBytes(32));
    pending.set(state, { sessionId, verifier, until: clock() + TTL });
    const url = new URL(AUTH);
    for (const [key, value] of Object.entries({ client_id: clientId, redirect_uri: redirectUri,
      response_type: 'code', scope: (enableModify ? 'https://www.googleapis.com/auth/gmail.modify' : SCOPE) + (enableSend ? ' https://www.googleapis.com/auth/gmail.send' : ''), access_type: 'offline', prompt: 'consent',
      state, code_challenge: sha(verifier), code_challenge_method: 'S256' })) url.searchParams.set(key, value);
    return url.toString();
  }
  async function finish({ state, code, sessionId }) {
    const item = pending.get(state);
    if (!item || (sessionId && item.sessionId !== sessionId) || item.until < clock() || !isSessionActive(item.sessionId) || !code) throw Error('OAuth state expired or invalid');
    pending.delete(state); // one-use even if exchange fails
    const response = await fetchImpl(TOKEN, { method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded'},
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret,
        code, code_verifier: item.verifier, redirect_uri: redirectUri, grant_type:'authorization_code' }) });
    if (!response.ok) throw Error('Google token exchange failed');
    const tokens = await response.json();
    if (!tokens.access_token || !tokens.refresh_token || !tokens.scope?.split(' ').some(s=>s===SCOPE||s==='https://www.googleapis.com/auth/gmail.modify')) throw Error('Google did not grant required access');
    if (enableModify && !tokens.scope.split(' ').includes('https://www.googleapis.com/auth/gmail.modify')) throw Error('Modify permission missing');
    if (enableSend && !tokens.scope.split(' ').includes('https://www.googleapis.com/auth/gmail.send')) throw Error('Send permission missing');
    const profileResponse = await fetchImpl(PROFILE, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    if (!profileResponse.ok) throw Error('Gmail account verification failed');
    const profile = await profileResponse.json();
    if (!profile.emailAddress || !profile.emailAddress.includes('@')) throw Error('Gmail identity missing');
    if (expectedEmail && profile.emailAddress.toLowerCase() !== expectedEmail.toLowerCase()) throw Error('Unexpected Gmail account');
    await vault.save({ provider:'gmail', email:profile.emailAddress, refreshToken:tokens.refresh_token, scope: tokens.scope, connectedAt: new Date(clock()).toISOString() });
    return { connected: true, email: profile.emailAddress };
  }
  return { start, finish,
    async accessToken(permission) {
      const record=await vault.load(); if(!record) throw Error('Gmail not connected');
      if(permission==='modify'&&(!enableModify||!record.scope?.split(' ').includes('https://www.googleapis.com/auth/gmail.modify')))throw Error('Modify permission missing');
      if(expectedEmail && record.email?.toLowerCase()!==expectedEmail.toLowerCase())throw Error('Configured Gmail account changed');
      if(enableSend && !record.scope?.split(' ').includes('https://www.googleapis.com/auth/gmail.send'))throw Error('Reconnect Gmail with send permission');
      const r=await fetchImpl(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:record.refreshToken,grant_type:'refresh_token'})});
      if(!r.ok) throw Error('Gmail authorization unavailable'); const t=await r.json(); if(!t.access_token)throw Error('Missing access token'); return t.access_token;
    },
    async disconnect() { const record=await vault.load(); if(!record)return; const r=await fetchImpl('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:record.refreshToken})}); if(!r.ok)throw Error('Google revocation failed'); await vault.clear(); pending.clear(); },
    async cacheIdentity() {const r=await vault.load();return r?String(r.email)+":"+String(r.connectedAt):null;},
    async status({includeModify=false}={}) { const record = await vault.load(); const result={connected:!!record}; if(includeModify){result.modifyEnabled=enableModify;result.modifyGranted=!!record?.scope?.split(' ').includes('https://www.googleapis.com/auth/gmail.modify');}return result; } };
}

export function secretMatches(a,b) {
  if (!a || !b) return false;
  const left = createHash('sha256').update(String(a)).digest();
  const right = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(left,right);
}
