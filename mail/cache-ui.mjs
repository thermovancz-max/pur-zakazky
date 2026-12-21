// Persistent encrypted cache, bound to the authenticated server session and Gmail connection.
export function installMailCache(){
 const meta=document.querySelector('meta[name="pur-mail-cache"]');const hex=meta?.content||'';meta?.remove();
 if(!/^[a-f0-9]{64}$/.test(hex)||!globalThis.indexedDB||!globalThis.crypto?.subtle)return;
 const keyBytes=Uint8Array.from(hex.match(/../g),x=>parseInt(x,16));
 const keyPromise=crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt','decrypt']);keyBytes.fill(0);
 const scopePromise=crypto.subtle.digest('SHA-256',Uint8Array.from(hex.match(/../g),x=>parseInt(x,16))).then(b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join(''));
 const dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open('pur-mail-cache-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('entries',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const MAX=500*1024*1024,AGE=90*86400000;
 async function tx(mode,fn){const db=await dbPromise;return new Promise((resolve,reject)=>{const t=db.transaction('entries',mode),s=t.objectStore('entries');let result;try{fn(s,v=>result=v);}catch(e){reject(e);return;}t.oncomplete=()=>resolve(result);t.onerror=t.onabort=()=>reject(t.error);});}
 async function idFor(name){const scope=await scopePromise;const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(name));return scope+':'+Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('');}
 async function get(name){try{const id=await idFor(name),row=await tx('readonly',(s,set)=>{const r=s.get(id);r.onsuccess=()=>set(r.result);});if(!row||Date.now()-row.time>AGE)return null;const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(id)},await keyPromise,row.data);return {time:row.time,data:row.blob?new Blob([bytes],{type:row.type}):JSON.parse(new TextDecoder().decode(bytes))};}catch{return null;}}
 async function put(name,value,time=Date.now()){try{const id=await idFor(name),blob=value instanceof Blob,bytes=blob?await value.arrayBuffer():new TextEncoder().encode(JSON.stringify(value));if(bytes.byteLength>50*1024*1024)return;const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(id)},await keyPromise,bytes);await tx('readwrite',s=>{s.put({id,time,iv,data,blob,type:blob?value.type:'',size:data.byteLength});const r=s.getAll();r.onsuccess=()=>{let total=0;for(const row of r.result.sort((a,b)=>b.time-a.time)){total+=row.size;if(Date.now()-row.time>AGE||total>MAX)s.delete(row.id);}};});}catch{}}
 async function clear(){try{await tx('readwrite',s=>s.clear());}catch{}}
 window.purMailCache={get,put,clear};
 document.addEventListener('submit',e=>{if(e.target.getAttribute('action')==='/logout'){e.preventDefault();clear().finally(()=>HTMLFormElement.prototype.submit.call(e.target));}},true);
}
export const cacheScript='('+installMailCache.toString()+')();';
