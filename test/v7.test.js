const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'spp-v7-'));
process.env.SPP_DB=path.join(tmp,'v7.sqlite');
const {preview,db}=require('../preview');
const server=http.createServer(preview);
let base;
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port});
test.after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(tmp,{recursive:true,force:true})});
test('V7-01 release marker, disclaimer and complete pages',async()=>{
  for(const p of ['/','/catalog','/match','/compare','/cases','/public','/gov','/challenges','/care','/news','/rules','/listing','/reward','/reward/calc','/listing/apply','/reward/apply','/listing/deal','/listing/change','/product/PL116-0001','/org/1']){
    const r=await fetch(base+p);assert.equal(r.status,200,p);assert.equal(r.headers.get('x-spp-release'),'v7-city-magazine');
    const html=await r.text();assert.match(html,/data-release="v7-city-magazine"/);assert.match(html,/不受理送件/);
    assert.doesNotMatch(html,/<h1>系統錯誤/);
  }
});
test('V7-02 every referenced local image, CSS and JS exists',async()=>{
 const refs=new Set();
 for(const p of ['/','/catalog','/reward','/cases','/public','/gov','/care','/news','/product/PL116-0001']){
  const html=await(await fetch(base+p)).text();
  for(const m of html.matchAll(/(?:src|href)="(\/static\/[^"#]+)"/g))refs.add(m[1]);
 }
 assert.ok(refs.size>20);
 for(const p of refs){const r=await fetch(base+p);assert.equal(r.status,200,p);assert.ok((await r.arrayBuffer()).byteLength>0,p)}
});
test('V7-03 mutation methods denied and GET form structure preserved',async()=>{
 for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await fetch(base+'/listing/apply',{method,body:'x=y'})).status,403);
 const html=await(await fetch(base+'/catalog')).text();assert.equal((html.match(/<form\b/g)||[]).length,(html.match(/<\/form>/g)||[]).length);
 assert.equal((html.match(/<fieldset\b/g)||[]).length,(html.match(/<\/fieldset>/g)||[]).length);
});
