const text=v=>String(v??'').trim().slice(0,300);
const norm=v=>text(v).toLowerCase();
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
 const old=await archive.mailGet('sync:customer-directory-v1');
 if(input.revision!==old.revision)throw Object.assign(Error('Conflict'),{code:'CONFLICT'});
 const contacts=[...(old.value?.contacts||[])];const i=contacts.findIndex(c=>norm(c.email)===email);
 const c={email};for(const k of ['name','phone','place','ico','dic','note'])c[k]=text(input[k]);
 if(i<0)contacts.push(c);else contacts[i]=c;
 if(JSON.stringify({contacts}).length>39000)throw Error('Directory capacity exceeded');
 await archive.mailSave('sync:customer-directory-v1',old.revision,{contacts});return c;
}
export async function customerDetail(archive,email){const saved=await archive.mailGet('sync:customer-directory-v1');const contact=(saved.value?.contacts||[]).find(c=>norm(c.email)===norm(email));if(contact)return {revision:saved.revision,contact};const rows=await customers(archive,saved);return {revision:saved.revision,contact:rows.find(c=>norm(c.email)===norm(email))||null};}
