// Test không dùng internet: mô phỏng D1 bằng SQLite gốc của Node 22.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0006_payout_accounts.sql', import.meta.url),'utf8'));
class Statement {
  constructor(q){ this.q=q;this.values=[]; }
  bind(...args){ this.values=args;return this; }
  async first(){ return sqlite.prepare(this.q).get(...this.values) || null; }
  async all(){ return {results:sqlite.prepare(this.q).all(...this.values)}; }
  async run(){ const result=sqlite.prepare(this.q).run(...this.values);return {meta:{changes:result.changes}}; }
}
const env={
  SETUP_KEY:'test_setup_key_123456789123456789', DEVICE_SALT:'test_salt_12345678912345678901234',
  DB:{ prepare:q=>new Statement(q), async batch(statements){
    sqlite.exec('BEGIN');
    try {const result=[]; for(const s of statements)result.push(await s.run());sqlite.exec('COMMIT');return result;}
    catch(e){sqlite.exec('ROLLBACK');throw e;}
  }}
};
const origin='http://localhost:8787';
let payoutFixtureSerial=0;
function adjustPayoutTestWallet(userId,delta){
 if(!Number.isSafeInteger(delta)||delta===0)throw new Error('Invalid test credit/debit');
 const key='tiered-payout-fixture-'+(++payoutFixtureSerial);
 sqlite.prepare('INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES(?,?,?,?,?,?)')
   .run(key,userId,delta,'Test-only payout funding','test_fixture',key);
}
async function call(path,method='GET',body, cookie='',ip='192.0.2.15',device='11111111-2222-4333-8444-555555555555',signals=''){
 const headers={'CF-Connecting-IP':ip,'User-Agent':'Test-Browser/1.0','X-TL-Device':device};
 if(signals)headers['X-TL-Link-Signals']=signals;
 if(body!==undefined){headers['Content-Type']='application/json';headers['Origin']=origin;headers['X-Tram-Lua']='1';}
 if(cookie)headers['Cookie']=cookie;
 const r=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 let data;try{data=await r.json();}catch{data={};}
 return {status:r.status, data, cookie:r.headers.get('Set-Cookie')?.split(';')[0]||''};
}

const adm=await call('/api/setup','POST',{setup_key:env.SETUP_KEY,email:'admin@example.com',name:'Chủ trang',password:'A-secure-password-2026'});
assert.equal(adm.status,201,JSON.stringify(adm));
const source={id:'mock_source',name:'Nguồn mô phỏng',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?token={token}&url={destination}',short_path:'shortenedUrl',view_url:'https://example.com/view/{alias}',view_path:'views'};
env.LINK_PROVIDER_TOKEN_MOCK_SOURCE='mock-only-secret';
assert.equal((await call('/api/admin/link-sources','POST',source,adm.cookie)).status,200);
sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('link_source_quota:mock_source',JSON.stringify({account:1,ip:1,browser:1}));
const task=await call('/api/admin/tasks','POST',{title:'Link riêng thử nghiệm',category:'link',url:'',reward:11,review_mode:'manual',repeat_policy:'daily',link_24h_limit:1,is_active:true,link_source_id:'mock_source',link_source_creation:'api',link_source_verification:'api_view'},adm.cookie);
assert.equal(task.status,201,JSON.stringify(task));
const taskId=task.data.id,ip='203.0.113.211',device='c1234567-1234-4123-8123-123456789abc';
const member=await call('/api/auth/register','POST',{name:'Thành viên thử nghiệm',email:'link-restart@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);
assert.equal(member.status,201,JSON.stringify(member));
const startPath='/api/tasks/'+taskId+'/start',returnPath='/api/tasks/'+taskId+'/return';
const post=(path,body)=>call(path,'POST',body,member.cookie,ip,device);
const listing=async()=>(await call('/api/tasks','GET',undefined,member.cookie,ip,device)).data.tasks.find(t=>t.id===taskId);
let calls=0;const savedFetch=globalThis.fetch;
try{
 globalThis.fetch=async()=>{calls++;throw Error('mock timeout');};
 assert.equal((await post(startPath,{restart_unreturned:true})).status,502);
 assert.equal((await listing()).link_24h_count,0);
 assert.equal(calls,1);
 globalThis.fetch=async(raw)=>{const u=new URL(raw);assert.equal(u.hostname,'example.com');if(u.pathname.startsWith('/view/'))return new Response(JSON.stringify({views:1}),{headers:{'Content-Type':'application/json'}});calls++;return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/alias'+calls}),{headers:{'Content-Type':'application/json'}});};
 const first=await post(startPath,{restart_unreturned:true});assert.equal(first.status,200,JSON.stringify(first));
 const next=await post(startPath,{restart_unreturned:true});assert.equal(next.status,200,JSON.stringify(next));
 assert.notEqual(next.data.attempt_id,first.data.attempt_id);assert.notEqual(next.data.task_url,first.data.task_url);
 assert.equal(calls,3);assert.equal((await listing()).link_24h_count,0);
 const wrongBrowser=await call(returnPath,'POST',{link_session:first.data.attempt_id},member.cookie,ip,'b1234567-1234-4123-8123-123456789abc');
 assert.equal(wrongBrowser.status,409);assert.equal(wrongBrowser.data.link_session_retired,undefined);
 const staleAnswer=await post(returnPath,{link_session:first.data.attempt_id,answer:5});
 assert.equal(staleAnswer.status,409);
 assert.equal((await listing()).link_24h_count,0);
 // The member actually finishes the original issued link, after starting another.
 const landed=await post(returnPath,{link_session:first.data.attempt_id});
 assert.equal(landed.status,200,JSON.stringify(landed));
 assert.equal(landed.data.attempt_id,first.data.attempt_id);
 assert.equal(landed.data.session_verified,true);assert.equal(landed.data.observed_ip_masked,'203.0.113.•••');
 assert.doesNotMatch(JSON.stringify(landed.data),/203\\.0\\.113\\.211/);
 assert.equal((await listing()).link_24h_count,1);
 assert.equal((await post(returnPath,{link_session:first.data.attempt_id})).status,200);
 assert.equal((await listing()).link_24h_count,1);
 assert.equal((await post(returnPath,{link_session:next.data.attempt_id})).status,429);
 const resume=await post(startPath,{restart_unreturned:true});assert.equal(resume.status,200);assert.equal(resume.data.resume_confirmation,true);assert.equal(resume.data.attempt_id,first.data.attempt_id);assert.equal(calls,3);
 const claim=await post(returnPath,{link_session:first.data.attempt_id,answer:landed.data.a+landed.data.b});assert.equal(claim.status,200,JSON.stringify(claim));assert.equal(claim.data.status,'pending');
 const completed=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(taskId);
 assert.match(completed.evidence,/LINK_RETURN_RECOVERED_V1/);
 assert.match(completed.evidence,/Alias: alias2;/);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM task_completions WHERE task_id=?').get(taskId).n,1);
 assert.equal((await post(returnPath,{link_session:first.data.attempt_id,answer:landed.data.a+landed.data.b})).data.status,'pending');
 assert.equal((await listing()).link_24h_count,1);
 assert.equal((await post(startPath,{restart_unreturned:true})).status,409);
 assert.equal(calls,3);
 console.log('PASS: fresh restart, exact old alias recovery, correct original evidence, manual pending and no duplicate reward.');
}finally{globalThis.fetch=savedFetch;}

 // Azlink without a View API: unique link, CAPTCHA, pending manual review, no auto reward.
 {
 env.LINK_PROVIDER_TOKEN_AZLINK='fixture-azlink-secret';
 const cfg={title:'Azlink manual fixture',category:'link',url:'',reward:250,review_mode:'manual',repeat_policy:'daily',link_24h_limit:2,is_active:true,link_source_id:'azlink',link_source_creation:'api',link_source_verification:'manual'};
 for(const verification of ['api_view','api_auto']){
  assert.equal((await call('/api/admin/tasks','POST',{...cfg,link_source_verification:verification},adm.cookie)).status,400);
  const draft=await call('/api/admin/tasks','POST',{...cfg,link_source_verification:verification,is_active:false},adm.cookie);
  assert.equal(draft.status,201,JSON.stringify(draft));
  const item=(await call('/api/admin/tasks','GET',undefined,adm.cookie)).data.tasks.find(x=>x.id===draft.data.id);
  assert.equal(item.link_source_verification,verification);assert.equal(Number(item.is_active),0);
  assert.equal((await call('/api/admin/tasks/'+draft.data.id,'PATCH',{...cfg,link_source_verification:verification},adm.cookie)).status,400);
  assert.equal((await call('/api/admin/tasks/'+draft.data.id,'DELETE',{},adm.cookie)).status,200);
 }
 console.log('PASS: all future verification modes may be saved as draft; missing View API blocks only unsafe activation.');
 const made=await call('/api/admin/tasks','POST',cfg,adm.cookie);assert.equal(made.status,201,JSON.stringify(made));
 const ip2='203.0.113.218',device2='aabb4567-1234-4123-8123-123456789abc';
 const m=await call('/api/auth/register','POST',{name:'Azlink fixture',email:'azlink-fixture@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip2,device2);
 assert.equal(m.status,201,JSON.stringify(m));
 const b0=(await call('/api/me','GET',undefined,m.cookie,ip2,device2)).data.balance;
 let creates=0;
 try{
  globalThis.fetch=async raw=>{const u=new URL(raw);assert.equal(u.hostname,'azlink.io');assert.equal(u.pathname,'/st');creates++;return new Response('https://azlink.io/fixture'+creates,{headers:{'Content-Type':'text/plain'}});};
  const path='/api/tasks/'+made.data.id;
  const start=await call(path+'/start','POST',{restart_unreturned:true},m.cookie,ip2,device2);
  assert.equal(start.status,200,JSON.stringify(start));assert.equal(start.data.task_url,'https://azlink.io/fixture1');
  const gate=await call(path+'/return','POST',{link_session:start.data.attempt_id},m.cookie,ip2,device2);assert.equal(gate.status,200,JSON.stringify(gate));
  const submitted=await call(path+'/return','POST',{link_session:start.data.attempt_id,answer:gate.data.a+gate.data.b},m.cookie,ip2,device2);
  assert.equal(submitted.status,200,JSON.stringify(submitted));assert.equal(submitted.data.status,'pending');
  assert.equal(creates,1,'No view API fetch in manual mode');
  assert.equal((await call('/api/me','GET',undefined,m.cookie,ip2,device2)).data.balance,b0);
  console.log('PASS: Azlink creation-only source publishes, issues unique link, submits pending manual reconciliation, never auto-credits.');
 }finally{globalThis.fetch=savedFetch;delete env.LINK_PROVIDER_TOKEN_AZLINK;}
 }

 // Both methods belong to one provider; independent endpoints and secrets, old task untouched.
 {
 const cfg={title:'Dual method fixture',category:'link',url:'',reward:12,review_mode:'manual',repeat_policy:'daily',link_24h_limit:1,is_active:true,link_source_id:'mock_source',link_source_creation:'api',link_source_verification:'manual'};
 const baseBefore=sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_config:mock_source').value;
 assert.equal((await call('/api/admin/tasks','POST',{...cfg,link_source_method:'developer'},adm.cookie)).status,400);
 assert.equal((await call('/api/admin/tasks','POST',{...cfg,link_source_method:'developer',is_active:false},adm.cookie)).status,201);
 const p={...source,create_url:'https://example.com/dev?key={token}&url={destination}',view_url:'',view_path:'',profile_method:'developer'};
 const q={...p,create_url:'https://example.com/quick?key={token}&url={destination}',create_format:'text',short_path:'',profile_method:'quick'};
 env.LINK_PROVIDER_TOKEN_MOCK_SOURCE_DEVELOPER='dev-fixture-secret';
 env.LINK_PROVIDER_TOKEN_MOCK_SOURCE_QUICK='quick-fixture-secret';
 for(const x of [p,q])assert.equal((await call('/api/admin/link-sources','POST',x,adm.cookie)).status,200);
 assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_config:mock_source').value,baseBefore);
 const listed=(await call('/api/admin/link-sources','GET',undefined,adm.cookie)).data.sources.find(x=>x.id==='mock_source');
 assert.equal(listed.profiles.developer.create_ready,true);assert.equal(listed.profiles.quick.create_ready,true);
 assert.ok(!JSON.stringify(listed).includes('fixture-secret'));
 const dev=await call('/api/admin/tasks','POST',{...cfg,link_source_method:'developer'},adm.cookie);
 const quick=await call('/api/admin/tasks','POST',{...cfg,link_source_method:'quick'},adm.cookie);
 assert.equal(dev.status,201,JSON.stringify(dev));assert.equal(quick.status,201,JSON.stringify(quick));
 const all=(await call('/api/admin/tasks','GET',undefined,adm.cookie)).data.tasks;
 assert.equal(all.find(x=>x.id===dev.data.id).link_source_method,'developer');
 assert.equal(all.find(x=>x.id===quick.data.id).link_source_method,'quick');
 const ip3='203.0.113.220',device3='dcba4567-1234-4123-8123-123456789abc';
 const m=await call('/api/auth/register','POST',{name:'Dual fixture',email:'dual-fixture@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip3,device3);
 assert.equal(m.status,201,JSON.stringify(m));
 const b0=(await call('/api/me','GET',undefined,m.cookie,ip3,device3)).data.balance;
 let calls=0;
 try{
  globalThis.fetch=async raw=>{const u=new URL(raw);calls++;if(u.pathname==='/dev'){assert.equal(u.searchParams.get('key'),'dev-fixture-secret');return new Response(JSON.stringify({shortenedUrl:'https://example.com/dev-alias'}),{headers:{'Content-Type':'application/json'}});}assert.equal(u.pathname,'/quick');assert.equal(u.searchParams.get('key'),'quick-fixture-secret');return new Response('https://example.com/quick-alias',{headers:{'Content-Type':'text/plain'}});};
  for(const [task,method] of [[dev,'developer'],[quick,'quick']]){
   const path='/api/tasks/'+task.data.id;
   const start=await call(path+'/start','POST',{restart_unreturned:true},m.cookie,ip3,device3);
   const issued=start; // Legacy source quota does not block another eligible task.
   assert.equal(issued.status,200,JSON.stringify(issued));
   const snapshot=JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_attempt:'+issued.data.attempt_id).value);
   assert.equal(snapshot.profile,method);assert.equal(snapshot.id,'mock_source');
   const gate=await call(path+'/return','POST',{link_session:issued.data.attempt_id},m.cookie,ip3,device3);assert.equal(gate.status,200,JSON.stringify(gate));
   const result=await call(path+'/return','POST',{link_session:issued.data.attempt_id,answer:gate.data.a+gate.data.b},m.cookie,ip3,device3);
   assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.status,'pending');
  }
  assert.equal(calls,2);assert.equal((await call('/api/me','GET',undefined,m.cookie,ip3,device3)).data.balance,b0);
  console.log('PASS: same provider supports both configured methods, correct keys, legacy source quota ignored and manual reconciliation.');
 }finally{globalThis.fetch=savedFetch;}
 }

 // Shared network: first arrival wins, not first start. Abandoned arrival retains ownership.
 {
 const cfg={title:'Shared network arrival fixture',category:'link',url:'',reward:12,review_mode:'manual',repeat_policy:'daily',link_24h_limit:3,is_active:true,link_source_id:'azlink',link_source_creation:'api',link_source_verification:'manual'};
 env.LINK_PROVIDER_TOKEN_AZLINK='fixture-only';
 sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('link_source_quota:azlink',JSON.stringify({account:1,ip:1,browser:1}));
 const made=await call('/api/admin/tasks','POST',cfg,adm.cookie);assert.equal(made.status,201);
 const ip='203.0.113.232',a='abcd4567-1234-4123-8123-123456789abc',b='bcde4567-1234-4123-8123-123456789abc';
 const reg=(email,device)=>call('/api/auth/register','POST',{name:'Shared fixture',email,password:'test-password-2026',accept_terms:'yes'},'',ip,device);
 const A=await reg('race-a@example.com',a),B=await reg('race-b@example.com',b);assert.equal(A.status,201);assert.equal(B.status,201);
 let calls=0;const path='/api/tasks/'+made.data.id;
 const post=(m,d,route,body)=>call(path+route,'POST',body,m.cookie,ip,d);
 try{
 globalThis.fetch=async()=>new Response('https://azlink.io/race'+(++calls),{headers:{'Content-Type':'text/plain'}});
 const first=await post(A,a,'/start',{restart_unreturned:true});assert.equal(first.status,200,JSON.stringify(first));
 const second=await post(B,b,'/start',{restart_unreturned:true});assert.equal(second.status,200,JSON.stringify(second));
 const arrived=await post(B,b,'/return',{link_session:second.data.attempt_id});assert.equal(arrived.status,200,JSON.stringify(arrived));
 assert.equal((await post(A,a,'/return',{link_session:first.data.attempt_id})).status,429);
 assert.equal((await post(B,b,'/return',{link_session:second.data.attempt_id})).status,200);
 const getTask=async(m,d)=>(await call('/api/tasks','GET',undefined,m.cookie,ip,d)).data.tasks.find(x=>x.id===made.data.id);
 assert.equal((await getTask(A,a)).link_blocked,'link_owner');assert.equal((await getTask(A,a)).link_24h_count,0);assert.equal((await getTask(B,b)).link_24h_count,1);
 assert.equal((await post(B,b,'/return',{link_session:second.data.attempt_id,abandon:true})).status,200);
 assert.equal((await post(A,a,'/start',{restart_unreturned:true})).status,429);
 assert.equal((await getTask(A,a)).link_blocked,'link_owner');
 const next=await post(B,b,'/start',{restart_unreturned:true});assert.equal(next.status,200,JSON.stringify(next));assert.equal((await getTask(B,b)).link_24h_count,1);
 const other=await call('/api/admin/tasks','POST',{...cfg,title:'Independent task fixture'},adm.cookie);assert.equal(other.status,201);
 assert.equal((await call('/api/tasks/'+other.data.id+'/start','POST',{restart_unreturned:true},A.cookie,ip,a)).status,200);
 console.log('PASS: shared IP both can start despite legacy source quota; later starter wins first return; abandoned ownership persists; winner keeps remaining slots; another task independent.');
 }finally{globalThis.fetch=savedFetch;delete env.LINK_PROVIDER_TOKEN_AZLINK;}
 }

 // Canonical IPv6 /64: historical compressed and padded addresses remain equivalent.
 {
 const cfg={title:'IPv6 normalization fixture',category:'link',url:'https://example.com/fixture',reward:12,review_mode:'manual',repeat_policy:'daily',link_24h_limit:3,is_active:true,link_source_creation:'manual'};
 const made=await call('/api/admin/tasks','POST',cfg,adm.cookie);assert.equal(made.status,201,JSON.stringify(made));
 const ipA='2001:db8::1',ipB='2001:0DB8:0000:0:1234:0000:0:2',ipC='2001:db8:0:1::3';
 const devA='affe4567-1234-4123-8123-123456789abc',devB='beef4567-1234-4123-8123-123456789abc',devC='cafe4567-1234-4123-8123-123456789abc';
 const reg=(email,ip,device)=>call('/api/auth/register','POST',{name:'IPv6 fixture',email,password:'test-password-2026',accept_terms:'yes'},'',ip,device);
 const A=await reg('ipv6-a@example.com',ipA,devA),B=await reg('ipv6-b@example.com',ipB,devB),C=await reg('ipv6-c@example.com',ipC,devC);
 for(const r of [A,B,C])assert.equal(r.status,201,JSON.stringify(r));
 const path='/api/tasks/'+made.data.id,post=(m,ip,dev,route,body)=>call(path+route,'POST',body,m.cookie,ip,dev);
 const first=await post(A,ipA,devA,'/start',{}),second=await post(B,ipB,devB,'/start',{});
 assert.equal(first.status,200,JSON.stringify(first));assert.equal(second.status,200,JSON.stringify(second));
 const landed=await post(A,ipA,devA,'/return',{attempt_id:first.data.attempt_id});assert.equal(landed.status,200,JSON.stringify(landed));
 assert.equal((await post(B,ipB,devB,'/return',{attempt_id:second.data.attempt_id})).status,429);
 const list=(await call('/api/tasks','GET',undefined,B.cookie,ipB,devB)).data.tasks.find(x=>x.id===made.data.id);
 assert.equal(list.link_blocked,'link_owner');
 assert.equal((await post(A,ipA,devA,'/return',{attempt_id:first.data.attempt_id,abandon:true})).status,200);
 assert.equal((await post(B,ipB,devB,'/start',{})).status,429);
 assert.equal((await post(C,ipC,devC,'/start',{})).status,200);
 assert.equal(sqlite.prepare('SELECT ip FROM task_attempts WHERE id=?').get(first.data.attempt_id).ip,ipA);
 console.log('PASS: canonical IPv6 /64 matches compressed, padded and uppercase addresses; separate network remains available; raw audit preserved.');
 }

 // Request throttling keeps the existing return session and never credits a failed answer.
 {
 const made=await call('/api/admin/tasks','POST',{title:'AF4 rate limit fixture',category:'link',url:'https://example.com/fixture',reward:10,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_creation:'manual'},adm.cookie);assert.equal(made.status,201);
 const ip='203.0.113.245',device='dead4567-1234-4123-8123-123456789abc';
 const m=await call('/api/auth/register','POST',{name:'AF4 fixture',email:'af4-rate@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(m.status,201);
 const p='/api/tasks/'+made.data.id;
 const start=await call(p+'/start','POST',{},m.cookie,ip,device);assert.equal(start.status,200);
 const gate=await call(p+'/return','POST',{attempt_id:start.data.attempt_id},m.cookie,ip,device);assert.equal(gate.status,200);
 for(let i=0;i<20;i++)assert.equal((await call(p+'/return','POST',{attempt_id:start.data.attempt_id,answer:0},m.cookie,ip,device)).status,422);
 assert.equal((await call(p+'/return','POST',{attempt_id:start.data.attempt_id,answer:0},m.cookie,ip,device)).status,429);
 const same=await call(p+'/return','POST',{attempt_id:start.data.attempt_id},m.cookie,ip,device);assert.equal(same.status,200);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(made.data.id).n,0);
 sqlite.prepare("UPDATE settings SET value=json_set(value,'$.until',0) WHERE key LIKE 'af4_budget:answer:%'").run();
 const submitted=await call(p+'/return','POST',{attempt_id:start.data.attempt_id,answer:same.data.a+same.data.b},m.cookie,ip,device);assert.equal(submitted.status,200,JSON.stringify(submitted));assert.equal(submitted.data.status,'pending');
 console.log('PASS: AF4 account request throttle blocks answer spam, preserves pending session and allows recovery.');
 }

 // Optional Turnstile must verify server-side context and never issue a Link before success.
 {
 const cfg={title:'AF4 challenge fixture',category:'link',url:'',reward:10,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:'mock_source',link_source_creation:'api',link_source_verification:'manual'};
 const made=await call('/api/admin/tasks','POST',cfg,adm.cookie);assert.equal(made.status,201,JSON.stringify(made));
 const ip='203.0.113.246',device='face4567-1234-4123-8123-123456789abc';
 const m=await call('/api/auth/register','POST',{name:'Challenge fixture',email:'af4-challenge@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(m.status,201);
 const uid=sqlite.prepare("SELECT id FROM users WHERE email='af4-challenge@example.com'").get().id;
 const insert=sqlite.prepare('INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,ip,device_code) VALUES(?,?,?,?,?,?,?,?,?)');
 for(let n=0;n<3;n++)insert.run('af4-challenge-attempt-'+n,uid,made.data.id,1,1,0,0,ip,'AABBCCDD0000000'+n);
 for(let n=0;n<5;n++)sqlite.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) VALUES(?,?,'captcha_wrong','fixture',?,?)").run('af4-challenge-event-'+n,uid,ip,'AABBCCDD00000000');
 const p='/api/tasks/'+made.data.id+'/start';
 env.AF4_TURNSTILE_ENABLED='1';env.AF4_TURNSTILE_SITE_KEY='fixture-public-key';env.AF4_TURNSTILE_SECRET_KEY='fixture-private-key';
 let creates=0,validates=0,ctx='',verdict='bad';
 try{
  globalThis.fetch=async(raw,opts)=>{const url=new URL(raw);if(url.hostname==='challenges.cloudflare.com'){validates++;const body=JSON.parse(opts.body);assert.equal(body.secret,'fixture-private-key');return new Response(JSON.stringify({success:true,hostname:'localhost',action:'link_start',cdata:verdict==='bad'?'wrong':ctx}));}creates++;return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/challengeFixture'}),{headers:{'Content-Type':'application/json'}});};
  const first=await call(p,'POST',{},m.cookie,ip,device);assert.equal(first.status,403,JSON.stringify(first));assert.equal(first.data.challenge_required,true);assert.equal(first.data.challenge_site_key,'fixture-public-key');assert.doesNotMatch(JSON.stringify(first.data),/fixture-private-key/);ctx=first.data.challenge_context;
  assert.equal(creates,0);assert.equal(validates,0);
  assert.equal((await call(p,'POST',{turnstile_token:'bad-token'},m.cookie,ip,device)).status,403);assert.equal(creates,0);
  verdict='good';const ok=await call(p,'POST',{turnstile_token:'valid-token'},m.cookie,ip,device);assert.equal(ok.status,200,JSON.stringify(ok));assert.equal(creates,1);assert.equal(validates,2);
  const replay=await call(p,'POST',{restart_unreturned:true,turnstile_token:'valid-token'},m.cookie,ip,device);assert.equal(replay.status,403);assert.equal(creates,1);assert.equal(validates,2);
 }finally{globalThis.fetch=savedFetch;delete env.AF4_TURNSTILE_ENABLED;delete env.AF4_TURNSTILE_SITE_KEY;delete env.AF4_TURNSTILE_SECRET_KEY;}
 console.log('PASS: optional AF4 Turnstile checks context server-side, prevents token replay and never calls provider before verification.');
 }

 // A long-running session retains its start signal without treating that signal alone as proof.
 {
 const made=await call('/api/admin/tasks','POST',{title:'AF4 long session fixture',category:'link',url:'https://example.com/fixture',reward:10,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_creation:'manual'},adm.cookie);assert.equal(made.status,201);
 const ip='203.0.113.247',device='fedc4567-1234-4123-8123-123456789abc';
 const m=await call('/api/auth/register','POST',{name:'Session fixture',email:'af4-long@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(m.status,201);
 const p='/api/tasks/'+made.data.id;
 const started=await call(p+'/start','POST',{},m.cookie,ip,device,'100');assert.equal(started.status,200,JSON.stringify(started));
 const uid=sqlite.prepare('SELECT user_id FROM task_attempts WHERE id=?').get(started.data.attempt_id).user_id;
 assert.ok(sqlite.prepare("SELECT id FROM risk_events WHERE user_id=? AND event_type='af4_attempt_observation' AND detail=?").get(uid,'attempt:'+started.data.attempt_id));
 assert.ok(sqlite.prepare("SELECT id FROM risk_events WHERE user_id=? AND event_type='device_seen' AND detail='browser_id'").get(uid));
 sqlite.prepare("UPDATE risk_events SET created_at=datetime('now','-1 hour') WHERE user_id=?").run(uid);
 sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 hour') WHERE id=?").run(started.data.attempt_id);
 const gate=await call(p+'/return','POST',{attempt_id:started.data.attempt_id},m.cookie,ip,device);assert.equal(gate.status,200);
 for(let n=0;n<5;n++)sqlite.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) VALUES(?,?,'captcha_wrong','fixture',?,?)").run('af4-long-event-'+n,uid,ip,'AABBCCDD00000000');
 const submitted=await call(p+'/return','POST',{attempt_id:started.data.attempt_id,answer:gate.data.a+gate.data.b},m.cookie,ip,device);assert.equal(submitted.status,200,JSON.stringify(submitted));
 const held=sqlite.prepare('SELECT evidence FROM task_completions WHERE task_id=?').get(made.data.id);assert.match(held.evidence,/LINK_RISK_HOLD_V1/);
 console.log('PASS: long-running Link preserves advisory start signal and combines it with later independent behavior.');
 }
