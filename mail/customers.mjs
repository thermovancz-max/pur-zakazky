const text=v=>String(v??'').trim().slice(0,300);
const norm=v=>text(v).toLowerCase();
export async function customers(archive){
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
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'cs'));
}
