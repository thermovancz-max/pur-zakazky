const text=v=>String(v??'').trim().slice(0,300);
const norm=v=>text(v).toLowerCase();
const snapshots=new WeakMap();
const directoryKey='sync:customer-directory-v1';
function remember(archive,saved){snapshots.set(archive,{saved:structuredClone(saved),at:Date.now()});return saved;}
async function snapshot(archive){return remember(archive,await archive.mailGet(directoryKey));}
function conflict(){return Object.assign(Error('Conflict'),{code:'CONFLICT'});}

export async function customers(archive, preloaded){
  const [{items},jobs]=await Promise.all([archive.workspace(),archive.list()]);
  const groups=new Map(),byQuote=new Map();
  for(const {key,value:v} of items){
    if(!v||!(/^(quote:|draft:)/.test(key)))continue;
    const j=v.state?.job||v.job||{};
    const name=text(j.customer),email=text(j.customerEmail),phone=text(j.customerPhone),place=text(j.address);
    if(!name&&!email&&!phone)continue;
    const id=email?'email:'+norm(email):phone?'phone:'+phone.replace(/\D/g,'')+':'+norm(name):'record:'+key;
    let c=groups.get(id);if(!c){c={name,email,phone,place,offers:[],jobs:[]};groups.set(id,c);}
    for(const [k,val] of Object.entries({name,email,phone,place}))if(!c[k])c[k]=val;
    if(key.startsWith('quote:')){c.offers.push({id:v.id,number:text(j.number)||v.id});byQuote.set(v.id,c);}
  }
  for(const j of jobs){let c=byQuote.get(j.archiveId);if(!c){c={name:text(j.customer),email:'',phone:'',place:text(j.place),offers:[],jobs:[]};groups.set('job:'+j.id,c);}c.jobs.push({id:j.id,number:text(j.reference)||text(j.offer),place:text(j.place)});}
  if(archive.mailGet){const saved=preloaded??await archive.mailGet("sync:customer-directory-v1");for(const c of saved.value?.contacts||[]){const id="email:"+norm(c.email);groups.set(id,{offers:[],jobs:[],...groups.get(id),...c});}}
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'cs'));
}

export async function saveCustomer(archive,input){
 const email=norm(input.email);if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw Error('Invalid email');
 const started=Date.now();const cached=snapshots.get(archive);const hit=!!cached&&Date.now()-cached.at<60000&&cached.saved.revision===input.revision;const old=hit?cached.saved:await snapshot(archive);
 if(input.revision!==old.revision)throw conflict();
 const contacts=[...(old.value?.contacts||[])];const i=contacts.findIndex(c=>norm(c.email)===email);
 if(input.createOnly===true&&i>=0)throw conflict();
 const c={email};for(const k of ['name','phone','place','ico','dic','note'])c[k]=text(input[k]);
 if(i<0)contacts.push(c);else contacts[i]=c;
 if(JSON.stringify({contacts}).length>39000)throw Error('Directory capacity exceeded');
 try{await archive.mailSave(directoryKey,old.revision,{contacts});}finally{snapshots.delete(archive);console.info('[customer-save] ms='+ (Date.now()-started)+' snapshot='+ (hit?'hit':'miss'));}return c;
}
export async function customerDetail(archive,email){
 const saved=await snapshot(archive);const contact=(saved.value?.contacts||[]).find(c=>norm(c.email)===norm(email));if(contact)return {revision:saved.revision,contact};
 // Only offers/drafts supply email addresses; job list is not needed for detail lookup.
 const {items}=await archive.workspace();let derived=null;
 for(const {key,value:v} of items){if(!v||!(/^(quote:|draft:)/.test(key)))continue;const j=v.state?.job||v.job||{};if(!norm(j.customerEmail)||norm(j.customerEmail)!==norm(email))continue;
 const fields={name:text(j.customer),email:text(j.customerEmail),phone:text(j.customerPhone),place:text(j.address)};if(!derived)derived={...fields};else for(const k of Object.keys(fields))if(!derived[k])derived[k]=fields[k];}
 return {revision:saved.revision,contact:derived};
}

export async function savedCustomers(archive){const saved=await snapshot(archive);return (saved.value?.contacts||[]).map(c=>({...c,offers:[],jobs:[]})).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'cs'));}
