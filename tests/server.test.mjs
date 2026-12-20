import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker,{validateData,imageType,mediaType} from '../server/worker.mjs';
import seed from '../server/seed.json' with {type:'json'};
function setup(){const sql=new DatabaseSync(':memory:');for(const f of fs.readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));const DB={prepare(query){return {bind(...values){return {async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}}}}}}};const files=new Map();const env={DB,ADMIN_OWNER_EMAIL:'owner@example.test',BUCKET:{async put(id,bytes,opt){files.set(id,{body:bytes,httpMetadata:opt.httpMetadata})},async get(id){return files.get(id)},async delete(id){files.delete(id)}},ASSETS:{fetch:()=>new Response('asset')}};return {env,sql,files};}
function request(path,method='GET',data=null,role='owner',extra={}){return new Request('https://shop.test'+path,{method,headers:{Origin:'https://shop.test',...(role?{'oai-authenticated-user-id':role+'-id','oai-authenticated-user-email':role+'@example.test'}:{}),...(data?{'Content-Type':'application/json'}:{}),...extra},...(data?{body:JSON.stringify(data)}:{})})}
async function call(env,...args){const r=await worker.fetch(request(...args),env);return {status:r.status,body:await r.json()}}
const booking={name:'عميلة اختبار',phone:'0501234567',date:'2027-01-02',wedding:'2027-02-01',time:'10:00',service:'تجربة فستان',dress:'lian',notes:''};
test('anonymous, unknown and cross-origin callers cannot administer',async()=>{const {env}=setup();assert.equal((await call(env,'/api/admin/content','GET',null,null)).status,401);assert.equal((await call(env,'/api/admin/content','GET',null,'stranger')).status,403);assert.equal((await call(env,'/api/admin/content','PUT',{data:seed,revision:0},'owner',{Origin:'https://evil.test'})).status,403);assert.equal((await call(env,'/api/admin/content')).status,200)});
test('content persists, stale edits rejected, unpublished designs excluded',async()=>{const {env}=setup(),d=structuredClone(seed);d.dresses[0].published=false;let r=await call(env,'/api/admin/content','PUT',{data:d,revision:0});assert.equal(r.status,200);assert.equal(r.body.revision,1);assert.equal((await call(env,'/api/admin/content','PUT',{data:seed,revision:0})).status,409);const pub=await call(env,'/api/catalog','GET',null,null);assert.equal(pub.body.data.dresses.length,7);assert.equal((await call(env,'/api/admin/content')).body.data.dresses.length,8)});
test('data validation rejects unsafe files, bad angles, missing relationships',()=>{for(const mutate of [d=>d.settings.logo='javascript:alert(1)',d=>d.dresses[0].frames[1].angle=0,d=>d.dresses[0].gallery=['javascript:alert(1)'],d=>d.dresses[0].gallery=['/images/dress-reem.jpg','/images/dress-reem.jpg'],d=>d.dresses[0].gallery=null,d=>d.dresses[0].group='unknown',d=>d.settings.openTime=24,d=>d.settings.instagram='javascript:alert(1)']){const d=structuredClone(seed);mutate(d);assert.throws(()=>validateData(d))}assert.equal(validateData(structuredClone(seed)).dresses.length,8)});
test('site identity settings enforce Arabic, English, email and WhatsApp formats',()=>{for(const mutate of [d=>d.settings.name='Golden Lines',d=>d.settings.englishName='الخطوط',d=>d.settings.email='not-an-email',d=>d.settings.phone='96651234567',d=>d.settings.phone='0512345678']){const d=structuredClone(seed);mutate(d);assert.throws(()=>validateData(d),e=>e.status===400)}const valid=structuredClone(seed);valid.settings.phone='966512345678';valid.settings.email='info@example.com';assert.equal(validateData(valid).settings.phone,'966512345678');valid.settings.phone='9665123456789';assert.equal(validateData(valid).settings.phone,'9665123456789')});
test('booking requests persist idempotently and capacity is enforced atomically',async()=>{const {env}=setup();const key=crypto.randomUUID();const send=()=>call(env,'/api/bookings','POST',booking,null,{'Idempotency-Key':key});const first=await send();assert.equal(first.status,201);assert.equal((await send()).body.id,first.body.id);const second=await call(env,'/api/bookings','POST',{...booking,name:'عميلة ثانية'},null,{'Idempotency-Key':crypto.randomUUID()});assert.equal(second.status,201);assert.equal((await call(env,'/api/admin/requests/'+first.body.id,'PATCH',{status:'confirmed',version:1,notes:'تم التنسيق'})).status,200);assert.equal((await call(env,'/api/admin/requests/'+second.body.id,'PATCH',{status:'confirmed',version:1,notes:''})).status,409);assert.equal((await call(env,'/api/admin/requests/'+first.body.id,'PATCH',{status:'completed',version:1,notes:''})).status,409);assert.equal((await call(env,'/api/admin/requests')).body.items.length,2)});
test('closure, invalid inputs, messages, newsletter and rate limits',async()=>{const {env}=setup();assert.equal((await call(env,'/api/bookings','POST',{...booking,date:'2027-01-01'},null,{'Idempotency-Key':crypto.randomUUID()})).status,400);assert.equal((await call(env,'/api/messages','POST',{name:'اختبار',email:'bad',subject:'سؤال',message:'مرحبًا'},null,{'Idempotency-Key':crypto.randomUUID()})).status,400);assert.equal((await call(env,'/api/messages','POST',{name:'اختبار',email:'test@example.test',subject:'سؤال',message:'مرحبًا'},null,{'Idempotency-Key':crypto.randomUUID()})).status,201);assert.equal((await call(env,'/api/subscribers','POST',{email:'test@example.test'},null,{'Idempotency-Key':crypto.randomUUID()})).status,201);let r;for(let i=0;i<20;i++)r=await call(env,'/api/subscribers','POST',{email:'test@example.test'},null,{'Idempotency-Key':crypto.randomUUID()});assert.equal(r.status,429)});
test('public forms enforce Arabic names and restricted Arabic content',async()=>{const {env}=setup(),key=()=>({'Idempotency-Key':crypto.randomUUID()});assert.equal((await call(env,'/api/bookings','POST',{...booking,name:'Test'},null,key())).status,400);assert.equal((await call(env,'/api/bookings','POST',{...booking,phone:'051234567'},null,key())).status,400);assert.equal((await call(env,'/api/bookings','POST',{...booking,notes:'تفصيل خاص!'},null,key())).status,400);const message={name:'عميلة اختبار',email:'client@example.com',subject:'استفسار ١',message:'أرغب بمعرفة السعر 2'};assert.equal((await call(env,'/api/messages','POST',message,null,key())).status,201);assert.equal((await call(env,'/api/messages','POST',{...message,name:'Client'},null,key())).status,400);assert.equal((await call(env,'/api/messages','POST',{...message,subject:'Dress'},null,key())).status,400);assert.equal((await call(env,'/api/messages','POST',{...message,message:'Hello مرحبا'},null,key())).status,400)});
test('team roles separated; owner cannot be removed; revoked member blocked',async()=>{const {env}=setup();assert.equal((await call(env,'/api/admin/members','POST',{name:'محرر',email:'editor@example.test',role:'editor'})).status,200);assert.equal((await call(env,'/api/admin/content','GET',null,'editor')).status,200);assert.equal((await call(env,'/api/admin/requests','GET',null,'editor')).status,403);assert.equal((await call(env,'/api/admin/members','GET',null,'editor')).status,403);assert.equal((await call(env,'/api/admin/members/owner%40example.test','DELETE')).status,400);await call(env,'/api/admin/members/editor%40example.test','DELETE');assert.equal((await call(env,'/api/admin/content','GET',null,'editor')).status,403)});
test('media upload validates signature, stores bytes, protects referenced images',async()=>{const {env}=setup();await call(env,'/api/admin/me');const upload=async(file)=>{const f=new FormData();f.append('file',file);return worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers:{Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'},body:f}),env)};assert.equal((await upload(new File(['<svg/>'],'evil.jpg',{type:'image/jpeg'}))).status,400);const r=await upload(new File([fs.readFileSync('public/images/dress-lian.jpg')],'test.jpg',{type:'image/jpeg'}));assert.equal(r.status,201);const item=await r.json();const d=structuredClone(seed);d.dresses[0].image=item.url;await call(env,'/api/admin/content','PUT',{data:d,revision:0});assert.equal((await call(env,'/api/admin/media/'+item.id,'DELETE')).status,409);await call(env,'/api/admin/content','PUT',{data:seed,revision:1});assert.equal((await call(env,'/api/admin/media/'+item.id,'DELETE')).status,200)});
test('MOV signatures are accepted only with a QuickTime media type',()=>{const bytes=Uint8Array.from([0,0,0,20,102,116,121,112,113,116,32,32]);assert.equal(mediaType(bytes,'video/quicktime'),'video/quicktime');assert.equal(mediaType(bytes,'image/jpeg'),null)});

test('malformed JSON values are client errors, never server failures',async()=>{
 const {env}=setup();
 for(const path of ['/api/bookings','/api/messages','/api/subscribers','/api/admin/members','/api/admin/content'])for(const value of ['null','[]','42','"text"','{']){
  const r=await worker.fetch(new Request('https://shop.test'+path,{method:path.endsWith('content')?'PUT':'POST',headers:{Origin:'https://shop.test','Content-Type':'application/json','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'},body:value}),env);
  assert.equal(r.status,400,path+' '+value);
 }
});
test('invalid content types and calendar dates are rejected cleanly',()=>{
 for(const mutate of [d=>d.settings.phone=123456789,d=>d.settings.instagram={},d=>d.settings.blockedDates=['2027-02-30'],d=>d.dresses[0].id=123,d=>d.dresses[0].frames=[null],d=>d.dresses[0].frames=['bad'],d=>d.settings.email=false]){
  const d=structuredClone(seed);mutate(d);assert.throws(()=>validateData(d),e=>e.status===400);
 }
});
test('existing confirmed bookings allow notes after their date or closure',async()=>{
 const {env,sql}=setup();const key=crypto.randomUUID();
 sql.prepare('INSERT INTO requests (id,kind,data,status,notes,created,updated,version,dedupe) VALUES (?,?,?,?,?,?,?,?,?)').run(key,'bookings',JSON.stringify({...booking,date:'2020-01-02',wedding:'2020-02-01'}),'confirmed','','2020-01-01','2020-01-01',1,crypto.randomUUID());
 assert.equal((await call(env,'/api/admin/requests/'+key,'PATCH',{status:'confirmed',notes:'تم التواصل',version:1})).status,200);
 assert.equal((await call(env,'/api/admin/requests/'+key,'PATCH',{status:'confirmed',notes:'',version:2,appointment:{date:'2020-01-03',time:'10:00'}})).status,400);
 assert.equal((await call(env,'/api/admin/requests/'+key,'PATCH',{status:'completed',notes:'',version:2})).status,200);
});
test('request pagination returns every row exactly once for matching timestamps',async()=>{
 const {env,sql}=setup(),ids=[];const insert=sql.prepare('INSERT INTO requests (id,kind,data,status,notes,created,updated,version,dedupe) VALUES (?,?,?,?,?,?,?,?,?)');
 for(let n=0;n<5101;n++){const key=crypto.randomUUID();ids.push(key);insert.run(key,'messages',JSON.stringify({name:'اختبار '+n,email:'test@example.test',subject:'فحص',message:'رسالة'}),'new','','2026-09-27T00:00:00Z','2026-09-27T00:00:00Z',1,crypto.randomUUID())}
 let cursor='',seen=[];do{const r=await call(env,'/api/admin/requests?limit=500'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(r.status,200);assert.ok(r.body.items.length<=500);seen.push(...r.body.items.map(x=>x.id));cursor=r.body.nextCursor}while(cursor);
 assert.deepEqual(seen.sort(),ids.sort());assert.equal((await call(env,'/api/admin/requests?cursor=invalid')).status,400);
});
test('media rejects truncated images and malformed multipart requests',async()=>{
 const {env}=setup(),headers={Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'};
 for(const bytes of [[255,216,255,224,0,0,0,0],[137,80,78,71],Array.from(new TextEncoder().encode('RIFF0000WEBP'))]){
  const f=new FormData();f.append('file',new File([new Uint8Array(bytes)],'broken.jpg'));
  assert.equal((await worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers,body:f}),env)).status,400);
 }
 assert.equal((await worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers:{...headers,'Content-Type':'multipart/form-data; boundary=missing'},body:'bad'}),env)).status,400);
});

test('all shipped photographs and catalog references are present and valid',()=>{
 const images=fs.readdirSync('public/images').filter(n=>fs.statSync('public/images/'+n).isFile());for(const name of images){assert.ok(imageType(fs.readFileSync('public/images/'+name)),name);const t='public/images/thumbs/'+name.replace(/\.\w+$/,'.jpg');assert.ok(fs.existsSync(t)&&imageType(fs.readFileSync(t))==='image/jpeg','thumbnail for '+name)}
 const walk=v=>{if(typeof v==='string'&&v.startsWith('/images/'))assert.ok(fs.existsSync('public'+v),v);else if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')Object.values(v).forEach(walk)};walk(seed);
});
test('reception can process requests but cannot change content, media or access',async()=>{
 const {env}=setup();await call(env,'/api/admin/members','POST',{name:'استقبال',email:'reception@example.test',role:'reception'});
 for(const [path,method,data] of [['content','GET',null],['content','PUT',{data:seed,revision:0}],['media','GET',null],['media/unknown','DELETE',null],['members','GET',null],['members','POST',{email:'new@example.test',role:'editor'}],['audit','GET',null]])assert.equal((await call(env,'/api/admin/'+path,method,data,'reception')).status,403,path);
 assert.equal((await call(env,'/api/admin/requests','GET',null,'reception')).status,200);
 const r=await call(env,'/api/bookings','POST',booking,null,{'Idempotency-Key':crypto.randomUUID()});
 assert.equal((await call(env,'/api/admin/requests/'+r.body.id,'PATCH',{status:'confirmed',version:1,notes:''},'reception')).status,200);
 assert.equal((await call(env,'/api/admin/requests/'+r.body.id,'DELETE',null,'reception')).status,403);
});
test('bound identities cannot be impersonated with a different user id',async()=>{
 const {env}=setup();await call(env,'/api/admin/me');
 assert.equal((await call(env,'/api/admin/me','GET',null,'owner',{'oai-authenticated-user-id':'another-account'})).status,403);
 assert.equal((await call(env,'/api/admin/me','GET',null,null,{'oai-authenticated-user-email':'owner@example.test'})).status,401);
});
test('CSRF protections reject missing origin and cross-site mutations',async()=>{
 const {env}=setup();for(const headers of [{Origin:''},{Origin:'https://evil.test'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await call(env,'/api/bookings','POST',booking,null,headers)).status,403);
});
test('rescheduling respects capacity and cancellation releases the original slot',async()=>{
 const {env}=setup();const send=async data=>(await call(env,'/api/bookings','POST',data,null,{'Idempotency-Key':crypto.randomUUID()})).body.id;
 const a=await send(booking),b=await send({...booking,time:'11:00'});
 for(const id of [a,b])assert.equal((await call(env,'/api/admin/requests/'+id,'PATCH',{status:'confirmed',notes:'',version:1})).status,200);
 assert.equal((await call(env,'/api/admin/requests/'+b,'PATCH',{status:'confirmed',notes:'',version:2,appointment:{date:booking.date,time:'10:00'}})).status,409);
 assert.equal((await call(env,'/api/admin/requests/'+a,'PATCH',{status:'cancelled',notes:'',version:2})).status,200);
 assert.equal((await call(env,'/api/admin/requests/'+b,'PATCH',{status:'confirmed',notes:'',version:2,appointment:{date:booking.date,time:'10:00'}})).status,200);
});
test('disabled bookings, blocked dates, unavailable designs and wrong statuses',async()=>{
 const {env}=setup(),data=structuredClone(seed);data.settings.bookingEnabled=false;
 await call(env,'/api/admin/content','PUT',{data,revision:0});
 assert.equal((await call(env,'/api/bookings','POST',booking,null,{'Idempotency-Key':crypto.randomUUID()})).status,409);
 data.settings.bookingEnabled=true;data.settings.blockedDates=[booking.date];await call(env,'/api/admin/content','PUT',{data,revision:1});
 assert.equal((await call(env,'/api/bookings','POST',booking,null,{'Idempotency-Key':crypto.randomUUID()})).status,400);
 data.settings.blockedDates=[];data.dresses[0].published=false;await call(env,'/api/admin/content','PUT',{data,revision:2});
 assert.equal((await call(env,'/api/bookings','POST',booking,null,{'Idempotency-Key':crypto.randomUUID()})).status,400);
 const r=await call(env,'/api/messages','POST',{name:'اختبار',email:'test@example.test',subject:'فحص',message:'نص'},null,{'Idempotency-Key':crypto.randomUUID()});
 assert.equal((await call(env,'/api/admin/requests/'+r.body.id,'PATCH',{status:'confirmed',notes:'',version:1})).status,400);
 assert.equal((await call(env,'/api/admin/requests/'+r.body.id,'PATCH',{status:'read',notes:'',version:1})).status,200);
});
test('oversized JSON and media are rejected before persistence',async()=>{
 const {env,sql}=setup();const headers={Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'};
 for(const [path,size] of [['/api/messages',13000],['/api/admin/content',1800001],['/api/admin/media',13000000]]){
  const r=await worker.fetch(new Request('https://shop.test'+path,{method:path.endsWith('content')?'PUT':'POST',headers:{...headers,'Content-Length':String(size)},body:'{}'}),env);assert.equal(r.status,413,path);
 }
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM requests').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM media').get().n,0);
});
test('empty catalog and prototype-like content references are handled safely',async()=>{
 const {env}=setup(),data=structuredClone(seed);data.dresses=[];data.collections=[];data.designers=[];assert.equal((await call(env,'/api/admin/content','PUT',{data,revision:0})).status,200);assert.deepEqual((await call(env,'/api/catalog','GET',null,null)).body.data.dresses,[]);
 data.pages.home=JSON.parse('{"__proto__":"bad"}');assert.throws(()=>validateData(data),e=>e.status===400);
});
test('successful writes leave audit records and private responses are not cached',async()=>{
 const {env}=setup();await call(env,'/api/admin/content','PUT',{data:seed,revision:0});
 const r=await worker.fetch(request('/api/admin/audit'),env);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');const rows=await r.json();assert.equal(rows[0].action,'content.save');
});
test('content saves reject missing images without changing the saved revision',async()=>{
 const {env}=setup();for(const url of ['/images/does-not-exist.jpg','/media/'+crypto.randomUUID()]){const data=structuredClone(seed);data.dresses[0].image=url;assert.equal((await call(env,'/api/admin/content','PUT',{data,revision:0})).status,400);assert.equal((await call(env,'/api/admin/content')).body.revision,0)}
});

test('raw image upload validates full bytes instead of a truncated client signature',async()=>{
 const {env,files}=setup();await call(env,'/api/admin/me');
 const bytes=fs.readFileSync('public/images/showroom.jpg');
 const upload=(body)=>worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers:{Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test','Content-Type':'image/jpeg','X-Media-Upload':'raw','X-File-Name':'showroom.jpg','X-File-Size':String(body.length),'X-File-Signature':bytes.subarray(0,64).toString('hex')},body}),env);
 assert.equal((await upload(bytes.subarray(0,64))).status,400);
 const response=await upload(bytes);assert.equal(response.status,201);const item=await response.json();assert.deepEqual(Buffer.from(files.get(item.id).body),bytes);
});
test('dress video links accept only Instagram/TikTok HTTPS and are optional',()=>{for(const mutate of [d=>d.dresses[0].instagramVideo='https://evil.com/reel/1',d=>d.dresses[0].tiktokVideo='https://www.instagram.com/reel/1',d=>d.dresses[0].instagramVideo='http://www.instagram.com/reel/1',d=>d.dresses[0].tiktokVideo='javascript:alert(1)']){const d=structuredClone(seed);mutate(d);assert.throws(()=>validateData(d),e=>e.status===400)}const d=structuredClone(seed);d.dresses[0].instagramVideo='https://www.instagram.com/reel/abc/"x';d.dresses[0].tiktokVideo='https://vm.tiktok.com/ZS123/';d.dresses[1].instagramVideo='';const out=validateData(d);assert.ok(!out.dresses[0].instagramVideo.includes('"'));assert.equal(out.dresses[0].tiktokVideo,'https://vm.tiktok.com/ZS123/');assert.equal('instagramVideo' in out.dresses[1],false)});
test('dress sizes accept US/UK sizes (10-26) and EU sizes, reject invalid',()=>{const ok=structuredClone(seed);ok.dresses[0].sizes=[10,12,14,16,18,20,22,24,26];assert.deepEqual(validateData(ok).dresses[0].sizes,[10,12,14,16,18,20,22,24,26]);for(const sizes of [[1],[81],[10,10],[12.5],[]]){const d=structuredClone(seed);d.dresses[0].sizes=sizes;assert.throws(()=>validateData(d),e=>e.status===400)}});
test('media thumbnails: stored per image, served with ?thumb, fall back to original, removed with the image',async()=>{const {env,files}=setup();await call(env,'/api/admin/me');const H={Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'};const f=new FormData();f.append('file',new File([fs.readFileSync('public/images/dress-lian.jpg')],'a.jpg',{type:'image/jpeg'}));const item=await (await worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers:H,body:f}),env)).json();
 const get=async q=>new Uint8Array(await (await worker.fetch(new Request('https://shop.test'+item.url+q),env)).arrayBuffer());
 assert.equal((await get('?thumb')).length,(await get('')).length,'falls back to original before a thumbnail exists');assert.equal((await worker.fetch(new Request('https://shop.test'+item.url+'?thumb=strict'),env)).status,404,'strict mode never sends the original');
 const thumbBytes=fs.readFileSync('public/images/designer-1.jpg');const post=b=>worker.fetch(new Request('https://shop.test/api/admin/media/'+item.id+'/thumb',{method:'POST',headers:{...H,'Content-Type':'image/jpeg'},body:b}),env);
 assert.equal((await post(new TextEncoder().encode('<svg/>'))).status,400);assert.equal((await post(thumbBytes)).status,200);
 assert.equal((await get('?thumb')).length,thumbBytes.length);assert.equal((await get('?thumb=strict')).length,thumbBytes.length);assert.notEqual((await get('')).length,thumbBytes.length);
 assert.equal((await worker.fetch(new Request('https://shop.test/api/admin/media/00000000-0000-4000-8000-000000000000/thumb',{method:'POST',headers:H,body:thumbBytes}),env)).status,404);
 assert.equal((await worker.fetch(new Request('https://shop.test/api/admin/media/'+item.id,{method:'DELETE',headers:H}),env)).status,200);assert.equal(files.has('thumb-'+item.id),false)});
test('media replace swaps bytes in place, keeps the URL, updates size, rejects non-images',async()=>{const {env,files,sql}=setup();await call(env,'/api/admin/me');const H={Origin:'https://shop.test','oai-authenticated-user-id':'owner-id','oai-authenticated-user-email':'owner@example.test'};const f=new FormData();f.append('file',new File([fs.readFileSync('public/images/dress-lian.jpg')],'a.jpg',{type:'image/jpeg'}));const item=await (await worker.fetch(new Request('https://shop.test/api/admin/media',{method:'POST',headers:H,body:f}),env)).json();
 const small=fs.readFileSync('public/images/thumbs/dress-lian.jpg');const rep=b=>worker.fetch(new Request('https://shop.test/api/admin/media/'+item.id+'/replace',{method:'POST',headers:{...H,'Content-Type':'image/jpeg'},body:b}),env);
 assert.equal((await rep(new TextEncoder().encode('<svg/>'))).status,400);const r=await rep(small);assert.equal(r.status,200);assert.equal((await r.json()).size,small.length);
 assert.equal(sql.prepare('SELECT size FROM media WHERE id = ?').get(item.id).size,small.length);assert.equal(files.get(item.id).body.length,small.length);
 assert.equal((await worker.fetch(new Request('https://shop.test/api/admin/media/00000000-0000-4000-8000-000000000000/replace',{method:'POST',headers:H,body:small}),env)).status,404)});

test('dress services accept sale, rent and custom combinations, legacy offer, and reject bad values',()=>{
  const ok=structuredClone(seed);ok.dresses[0].services=['sale','rent','custom'];ok.dresses[0].price=12000;ok.dresses[0].rentPrice=3500;ok.dresses[0].customPrice=null;ok.dresses[1].services=[];ok.dresses[2].offer='both';delete ok.dresses[2].services;
  assert.equal(validateData(ok).dresses.length,8);
  for(const mutate of [d=>d.dresses[0].services=['gift'],d=>d.dresses[0].services=['sale','sale'],d=>d.dresses[0].services='sale',d=>d.dresses[0].offer='lease',d=>d.dresses[0].price=0,d=>d.dresses[0].rentPrice=12.5,d=>d.dresses[0].customPrice='5000']){const d=structuredClone(seed);mutate(d);assert.throws(()=>validateData(d),e=>e.status===400)}
});

test('public catalogue always carries the showroom WhatsApp number so contact buttons render',async()=>{const {env}=setup();const pub=await call(env,'/api/catalog','GET',null,null);assert.match(pub.body.data.settings.phone,/^9665[0-9]{8,9}$/)});

test('a copy without its own media bucket can borrow photos from MEDIA_ORIGIN; with a bucket it never redirects',async()=>{const id='5d5d9373-1032-4a5f-a7c4-92956c19fc98';const r=await worker.fetch(new Request(`https://test.workers.dev/media/${id}?thumb`),{MEDIA_ORIGIN:'https://goldenlines.store'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),`https://goldenlines.store/media/${id}?thumb`);const none=await worker.fetch(new Request(`https://test.workers.dev/media/${id}`),{MEDIA_ORIGIN:'javascript:alert(1)'});assert.notEqual(none.status,302)});

test('photos and fonts are cached by browsers for a week; pages are always revalidated',async()=>{const assets={fetch:async req=>new Response('x',{status:200,headers:{'Content-Type':new URL(req.url).pathname.endsWith('.html')?'text/html':'image/jpeg'}})};const env={ASSETS:assets};const img=await worker.fetch(new Request('https://shop.test/images/hero-bride.jpg'),env);assert.match(img.headers.get('cache-control'),/max-age=604800/);const css=await worker.fetch(new Request('https://shop.test/style.css'),env);assert.ok(!/max-age=604800/.test(css.headers.get('cache-control')||''))});

test('branches in settings are validated',()=>{const ok=structuredClone(seed);ok.settings.branches=[{name:'فرع السلام مول',address:'السلام مول، جدة',phone:'966512345678',hours:'',map:'https://maps.google.com/x'}];assert.equal(validateData(ok).settings.branches.length,1);for(const mutate of [s=>s.branches='x',s=>s.branches=Array(11).fill({name:'أ',address:'ب'}),s=>s.branches=[{name:'',address:'ب'}],s=>s.branches=[{name:'أ',address:'ب',phone:'0512'}],s=>s.branches=[{name:'أ',address:'ب',map:'javascript:alert(1)'}],s=>s.branches=[{name:'أ',address:'ب',map:'http://x.com'}]]){const d=structuredClone(seed);mutate(d.settings);assert.throws(()=>validateData(d),e=>e.status===400)}});

test('each branch has its own hours, and bookings follow the chosen branch', async () => {
  const {env} = setup(), data = structuredClone(seed);
  data.settings.branches = [
    {name: 'فرع السلام', address: 'السلام مول، جدة', phone: '966582620880', hours: 'يوميًا من 3 م حتى 11 م', opens: '15:00', closes: '23:00', map: ''},
    {name: 'فرع الحمراء', address: 'حي الحمراء، جدة', phone: '966582620880', hours: 'يوميًا من 4:30 م حتى 12:30 ص', opens: '16:30', closes: '00:30', map: ''}
  ];
  assert.equal((await call(env, '/api/admin/content', 'PUT', {data, revision: 0})).status, 200);
  const send = async (branch, time) => (await call(env, '/api/bookings', 'POST', {...booking, branch, time}, null, {'Idempotency-Key': crypto.randomUUID()})).status;
  assert.equal(await send('فرع الحمراء', '16:00'), 400, 'before Hamra opens');
  assert.equal(await send('فرع الحمراء', '17:00'), 201);
  assert.equal(await send('فرع الحمراء', '23:00'), 201, 'Hamra closes after midnight');
  assert.equal(await send('فرع الحمراء', '00:00'), 400, 'would end after 00:30');
  assert.equal(await send('فرع السلام', '22:00'), 201);
  assert.equal(await send('فرع السلام', '23:00'), 400, 'Salam closes at 23:00');
  assert.equal(await send('فرع غير موجود', '18:00'), 400);
  for (const mutate of [d => d.settings.branches[0].opens = '25:00', d => d.settings.branches[0].closes = '']) {
    const d = structuredClone(data); mutate(d); assert.throws(() => validateData(d), e => e.status === 400);
  }
});
