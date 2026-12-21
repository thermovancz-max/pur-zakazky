import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
// Ciphertext only is stored in the private Google sheet; key stays on the Node server.
export function cloudVault({archive,key,provider='gmail'}) {
 if (!archive?.mailGet || !archive?.mailSave || !/^[0-9a-f]{64}$/i.test(key||'')) throw Error('Invalid vault configuration');
 const secret=Buffer.from(key,'hex'), id='sync:'+provider+'-vault-v1';
 async function set(value) { const old=await archive.mailGet(id); await archive.mailSave(id,old.revision,value); }
 return {
  async save(data) { const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',secret,iv); c.setAAD(Buffer.from(id)); const bytes=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]); await set({v:1,iv:iv.toString('base64url'),tag:c.getAuthTag().toString('base64url'),ciphertext:bytes.toString('base64url')}); },
  async load() {const {value}=await archive.mailGet(id); if(!value||value.deleted)return null; if(value.v!==1)throw Error('Invalid vault version'); const d=createDecipheriv('aes-256-gcm',secret,Buffer.from(value.iv,'base64url')); d.setAAD(Buffer.from(id));d.setAuthTag(Buffer.from(value.tag,'base64url'));return JSON.parse(Buffer.concat([d.update(Buffer.from(value.ciphertext,'base64url')),d.final()]).toString());},
  async clear(){await set({deleted:true});}
 };
}
