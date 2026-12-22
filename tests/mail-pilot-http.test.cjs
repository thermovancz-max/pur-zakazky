const {test}=require('node:test');const assert=require('node:assert/strict');const {request}=require('node:http');const {once}=require('node:events');
test('pilot HTTP routes require office session and same-origin mutations',async t=>{
 const {preview}=await import('../server.mjs'),origin='https://pilot.example',password='test-password-32-characters-long';let calls=0;
 const archive={workspace:async()=>({items:[{key:'quote:quote-1',value:{id:'quote-1',pdf:{id:'pdf-1'},state:{job:{number:'N-1',customerEmail:'client@example.com'},rates:{supplier:'PUR Thermovan'}}}}]}),mailGet:async()=>({revision:0,value:null})};
 const server=preview({fetch:async()=>new Response('<html lang="cs"><!-- office-logout --></html>')},{password,origin,gmailOAuth:{cacheIdentity:async()=>''},archive,inbox:{list:async()=>({items:[]}),sync:async()=>{calls++;return {added:1}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 function call(path,{method='GET',cookie,body,from=origin,type='application/json'}={}){return new Promise((resolve,reject)=>{const q=request({host:'127.0.0.1',port:server.address().port,path,method,headers:{Host:'pilot.example',Origin:from,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':type,'Content-Length':Buffer.byteLength(body)}:{})}},r=>{let response='';r.on('data',chunk=>response+=chunk);r.on('end',()=>resolve({statusCode:r.statusCode,headers:r.headers,body:response}));});q.on('error',reject);q.end(body);});}
 assert.equal((await call('/mail-inbox')).statusCode,403);
 const login=await call('/login',{method:'POST',body:new URLSearchParams({password}).toString(),type:'application/x-www-form-urlencoded'});assert.equal(login.statusCode,303);
 const cookie=login.headers['set-cookie'][0].split(';')[0];
 assert.equal((await call('/mail-inbox',{cookie})).statusCode,200);
 const legacy=await call('/mail-offers?quoteId=quote-1',{cookie});assert.equal(legacy.statusCode,303);assert.equal(legacy.headers.location,'/mail-client?offerId=quote-1');
 assert.equal((await call('/mail-client?offerId=quote-1',{cookie})).statusCode,200);
 assert.equal((await call('/mail-offers.js',{cookie})).statusCode,404);
 const prepared=await call('/api/mail/compose/offer',{cookie,method:'POST',body:JSON.stringify({offerId:'quote-1'})});assert.equal(prepared.statusCode,200);assert.equal(JSON.parse(prepared.body).subject,'Cenová nabídka č. N-1');
 const status=await call('/api/mail/compose/offer-status',{cookie,method:'POST',body:JSON.stringify({offerId:'quote-1'})});assert.equal(status.statusCode,200);assert.equal(JSON.parse(status.body).status,'draft');
 assert.equal((await call('/api/mail/compose/offer-status',{cookie,method:'POST',body:JSON.stringify({offerId:'quote-1'}),from:'https://other.example'})).statusCode,403);
 assert.equal((await call('/api/mail/inbox/sync',{cookie,method:'POST',body:'{}',from:'https://other.example'})).statusCode,403);assert.equal(calls,0);
 assert.equal((await call('/api/mail/inbox/sync',{cookie,method:'POST',body:'{}'})).statusCode,200);assert.equal(calls,1);
});
