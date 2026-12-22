const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/orders.js','utf8');
const lifecycle=vm.runInNewContext('('+source.slice(source.indexOf('function purLifecycle('),source.indexOf('  function workflowNav(')).trim()+')');
const names=['Poptávka','Nabídka','Smlouva','Záloha','Příprava','Realizace','Předání','Vyúčtování'];
test('osm jedinečných etap',()=>{const a=lifecycle({phase:1},{advance:100,advanceDue:100},{ready:false},{accepted:true});assert.equal(JSON.stringify(a.map(x=>x.tab)),JSON.stringify(names));assert.equal(a[1].status,'done');assert.equal(a[2].status,'active');});
test('stav zálohy a předání',()=>{const a=lifecycle({phase:4},{advance:100,advanceDue:0,balance:0},{ready:true},{scheduled:true,handed:true});assert.equal(a[3].status,'done');assert.equal(a[7].status,'done');});
test('samostatné panely a jediná evidence plateb',()=>{for(const name of names)assert.ok(source.includes("tabPanel('"+name+"',"));assert.ok(source.includes('slot.append(ledger)'));assert.ok(source.includes('contractTemplatePending())return warn'));assert.ok(source.includes('workflowNav()'));});
