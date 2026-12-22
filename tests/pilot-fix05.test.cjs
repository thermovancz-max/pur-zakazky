const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname,'../js/navigation.js'),'utf8');
for (const [search, expected] of [[undefined,0],['',0],['?settings',1],['?x=settings',0],['?settings=1',1],['?other=1&settings',1]]) {
 test('navigation settings: '+String(search),()=>{
  let clicks=0; const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,{addEventListener(){}, querySelector(){return null},click(){clicks++}});return elements.get(id)};
  const context={ $,location:{search},document:{addEventListener(){}},setTimeout:fn=>fn() };
  if(search)context.URLSearchParams=URLSearchParams;
  vm.runInNewContext(source,context); assert.equal(clicks,expected);
 });
}
