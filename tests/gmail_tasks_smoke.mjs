// Normal-task integration with fake data only. No Google/network requests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import worker from '../src/worker.js';
import {prepareGmailProof,openGmailProof,GMAIL_PROOF_PREFIX} from '../src/gmail-tasks.js';
const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
class Statement{constructor(sql){this.sql=sql;this.args=[];}bind(...args){this.args=args;return this;}async first(){return db.prepare(this.sql).get(...this.args)||null;}async all(){return {results:db.prepare(this.sql).all(...this.args)};}async run(){return {meta:{changes:db.prepare(this.sql).run(...this.args).changes}};}}
let queue=Promise.resolve();
const env={DEVICE_SALT:'gmail-test-only-existing-device-salt-1234567890',DB:{prepare:sql=>new Statement(sql),batch(stmts){const run=queue.then(async()=>{db.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}});queue=run.catch(()=>{});return run;}}};
const ids={},tokens={},devices={};
for(const [name,role,status] of [['admin','admin','active'],['one','member','active'],['two','member','active'],['locked','member','suspended']]){const uid=randomUUID(),token=createHash('sha256').update('gmail-normal-test-'+name).digest('hex');ids[name]=uid;tokens[name]=token;devices[name]=randomUUID();db.prepare('INSERT INTO users(id,email,name,password_hash,password_salt,role,status,referral_code) VALUES(?,?,?,?,?,?,?,?)').run(uid,name+'@example.test',name,'test-unusable-hash','test-salt',role,status,'ref-'+name);db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),uid,Date.now()+3600000);}
const origin='https://tram.example';
async function call(path,method='GET',body,who='one',extra={}){const headers={...(who?{Cookie:'__Host-kl_session='+tokens[who],'X-TL-Device':devices[who]}:{}),'CF-Connecting-IP':who==='one'?'192.0.2.21':'192.0.2.22',...(body===undefined?{}:{Origin:origin,'X-Tram-Lua':'1','Content-Type':'application/json'}),...extra};const r=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);return {status:r.status,data:await r.json(),headers:r.headers};}
async function create(reward=731,repeat='once',dailyLimit){const r=await call('/api/admin/tasks','POST',{title:'Gmail thử '+reward,category:'gmail',description:'Nội dung thử do Admin nhập.',reward,review_mode:'manual',repeat_policy:repeat,min_seconds:5,is_active:true,...(dailyLimit===undefined?{}:{gmail_daily_limit:dailyLimit})},'admin');assert.equal(r.status,201,JSON.stringify(r.data));return r.data.id;}
async function start(task,who='one'){const r=await call('/api/tasks/'+task+'/start','POST',{},who);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.category,'gmail');return r.data;}
const password=' TEST-ONLY Gmail password <>& 123 ';
const proof=email=>({gmail_email:email,gmail_password:password,gmail_consent:true});
const submit=(task,a,email,who='one',extra={})=>call('/api/tasks/'+task+'/submit','POST',{attempt_id:a.attempt_id,...proof(email),...extra},who);
const task=await create();assert.ok((await call('/api/tasks')).data.tasks.some(t=>t.id===task&&t.category==='gmail'&&t.reward===731));
assert.equal((await call('/api/admin/reviews?category=gmail&status=pending')).status,403);
assert.equal((await call('/api/tasks/'+task+'/start','POST',{},'locked')).status,403);
assert.equal((await call('/api/tasks/'+task+'/start','POST',{},null)).status,401);
const a=await start(task);
assert.equal((await submit(task,a,'fixture.first@gmail.com','one',{gmail_consent:false})).status,400);
assert.equal((await submit(task,a,'fixture.first@gmail.com','one',{gmail_password:5})).status,400);
const sent=await submit(task,a,'Fixture.First@gmail.com');assert.equal(sent.status,200,JSON.stringify(sent.data));assert.equal(sent.data.status,'pending');
assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
const record=db.prepare('SELECT * FROM task_completions WHERE task_id=?').get(task);assert.equal(record.reward,731);assert.ok(record.evidence.startsWith(GMAIL_PROOF_PREFIX));assert.ok(!record.evidence.includes(password));
const history=await call('/api/history');assert.ok(!JSON.stringify(history.data).includes(password));assert.ok(!JSON.stringify(history.data).includes(GMAIL_PROOF_PREFIX));assert.equal((await call('/api/history','GET',undefined,'two')).data.completions.length,0);
const reviews=await call('/api/admin/reviews?category=gmail&status=pending','GET',undefined,'admin');assert.equal(reviews.status,200,JSON.stringify(reviews.data));const row=reviews.data.reviews.find(r=>r.id===record.id);assert.ok(row);assert.equal(row.gmail_credentials.email,'fixture.first@gmail.com');assert.equal(row.gmail_credentials.temporary_password,password);assert.equal(reviews.headers.get('Cache-Control'),'no-store');
assert.equal((await call('/api/admin/reviews/'+record.id,'POST',{status:'approved',reward:9999999},'admin')).status,200);assert.equal(db.prepare('SELECT SUM(amount) n FROM wallet_entries WHERE user_id=?').get(ids.one).n,731);
assert.equal((await call('/api/admin/reviews/'+record.id,'POST',{status:'approved'},'admin')).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=?').get(record.id).n,1);
assert.ok([409,410].includes((await submit(task,a,'fixture.first@gmail.com')).status));
// Aged proofs remain available. Ordinary cleanup does not delete Gmail submissions.
db.prepare('UPDATE task_completions SET created_at=? WHERE id=?').run('2000-01-01 00:00:00',record.id);await worker.scheduled({},env);
const old=await call('/api/admin/reviews?category=gmail&status=approved','GET',undefined,'admin');assert.equal(old.data.reviews.find(r=>r.id===record.id).gmail_credentials.temporary_password,password);
const t2=await create(911),a2=await start(t2);assert.equal((await submit(t2,a2,'fixture.second@gmail.com')).data.status,'pending');const r2=db.prepare('SELECT * FROM task_completions WHERE task_id=?').get(t2);
assert.equal((await call('/api/admin/reviews/'+r2.id,'POST',{status:'rejected'},'admin')).status,200);assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=?').get(r2.id).n,0);
const t3=await create(123),a3=await start(t3,'two');assert.equal((await submit(t3,a3,'f.i.x.t.u.r.e.first@gmail.com','two')).status,409);
assert.equal((await call('/api/admin/tasks','POST',{title:'Gmail auto denied',category:'gmail',reward:10,review_mode:'auto',repeat_policy:'once',is_active:true},'admin')).status,400);
const daily=await create(654,'daily'),ad=await start(daily,'two');const concurrent=await Promise.all([submit(daily,ad,'fixture.parallel@gmail.com','two'),submit(daily,ad,'fixture.parallel@gmail.com','two')]);assert.equal(concurrent.filter(r=>r.status===200&&r.data.status==='pending').length,1);
const rc=db.prepare('SELECT * FROM task_completions WHERE task_id=?').get(daily);const decisions=await Promise.all([call('/api/admin/reviews/'+rc.id,'POST',{status:'approved'},'admin'),call('/api/admin/reviews/'+rc.id,'POST',{status:'approved'},'admin')]);assert.equal(decisions.filter(r=>r.status===200).length,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=?').get(rc.id).n,1);assert.equal(db.prepare('SELECT SUM(amount) n FROM wallet_entries WHERE reference_id=?').get(rc.id).n,654);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};const ctx={id:randomUUID(),user_id:ids.one,task_id:task};const sealed=await prepareGmailProof(env,proof('fixture.crypto@gmail.com'),ctx,fail);assert.deepEqual(await openGmailProof(env,sealed.evidence,ctx),{email:'fixture.crypto@gmail.com',temporary_password:password});assert.equal(await openGmailProof(env,sealed.evidence,{...ctx,user_id:ids.two}),null);assert.equal(await openGmailProof({...env,DEVICE_SALT:'different-existing-test-device-salt-123456'},sealed.evidence,ctx),null);
// The same account submitted to different tasks by different members races once globally.
const tx=await create(321),ty=await create(322),ax=await start(tx),ay=await start(ty,'two');
const cross=await Promise.all([submit(tx,ax,'fixture.raceglobal@gmail.com'),submit(ty,ay,'f.i.x.t.u.r.e.raceglobal@gmail.com','two')]);
assert.equal(cross.filter(r=>r.status===200).length,1);assert.equal(cross.filter(r=>r.status===409).length,1);
// Manual cleanup uses the same historic Gmail category as the review list, even after edits.
db.prepare("UPDATE tasks SET category='link',url='https://example.test/task' WHERE id=?").run(t2);
db.prepare('DELETE FROM settings WHERE key=?').run('gmail_task:'+t2);
const historic=await call('/api/admin/reviews?category=gmail&status=rejected','GET',undefined,'admin');assert.ok(historic.data.reviews.some(r=>r.id===r2.id));
const erased=await call('/api/admin/reviews/erase-scoped','POST',{confirm:'DELETE_REVIEWED_EVIDENCE',status:'rejected',category:'gmail',id:r2.id,expected_count:1},'admin');assert.equal(erased.status,200,JSON.stringify(erased.data));assert.equal(erased.data.deleted,1);
assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=?').get(r2.id).n,0);
// Inline Gmail submissions need no start/attempt, period, IP or browser reservation.
const direct=(task,email,pass=password,who='one',headers={})=>call('/api/tasks/'+task+'/submit','POST',{gmail_email:email,gmail_password:pass,gmail_consent:true},who,headers);
const openTask=await create(87,'once');
const firstOpen=await direct(openTask,'fixture.open@gmail.com');assert.equal(firstOpen.status,200,JSON.stringify(firstOpen.data));
assert.equal((await direct(openTask,'fixture.open@gmail.com')).status,409);
const changedPassword=await direct(openTask,'fixture.open@gmail.com','DIFFERENT-password-123');assert.equal(changedPassword.status,200,JSON.stringify(changedPassword.data));
assert.notEqual(firstOpen.data.id,changedPassword.data.id);assert.equal(db.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(openTask).n,2);
assert.equal((await direct(openTask,'f.i.x.t.u.r.e.open@gmail.com','DIFFERENT-password-123','two')).status,409);
// Legacy email-only records block the same password, but allow a genuinely different password.
const oldPair=await prepareGmailProof(env,proof('fixture.first@gmail.com'),record,fail);
db.prepare("DELETE FROM settings WHERE value=? AND key LIKE 'gmail_pair_claim:%'").run(record.id);
db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run(oldPair.legacyClaimKey,record.id);
db.prepare("UPDATE task_completions SET period_key='*' WHERE id=?").run(record.id);
assert.equal((await direct(openTask,'fixture.first@gmail.com')).status,409);
assert.equal((await direct(openTask,'fixture.first@gmail.com','UPDATED-password-456')).status,200);
// Fill shared-IP/browser quotas with another account, then submit more than the old 30-start budget.
for(const key of ['quota_ip_accounts_daily','quota_device_accounts_daily'])db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,'1');
const device=(await call('/api/me')).data.device_code;
db.prepare("INSERT INTO task_completions(id,user_id,task_id,period_key,status,reward,evidence,ip,device_code) VALUES(?,?,?,?,'pending',1,'LEGACY_APP_TEST','192.0.2.21',?)").run(randomUUID(),ids.two,task,'shared-quota-test',device);
const attemptsBefore=db.prepare('SELECT COUNT(*) n FROM task_attempts').get().n;
for(let i=0;i<35;i++){
 const sent=await direct(openTask,'fixture.unlimited'+i+'@gmail.com',password,'one',{'CF-Connecting-IP':i%2?'192.0.2.21':'198.51.100.19','X-TL-Device':i%3===0?'':i%3===1?devices.two:devices.one});
 assert.equal(sent.status,200,JSON.stringify(sent.data));assert.equal(sent.data.status,'pending');
}
assert.equal(db.prepare('SELECT COUNT(*) n FROM task_attempts').get().n,attemptsBefore);
const h1=await call('/api/tasks/gmail/history?page=1'),h2=await call('/api/tasks/gmail/history?page=2');
assert.equal(h1.status,200);assert.equal(h1.data.submissions.length,20);assert.equal(h1.data.has_more,true);assert.ok(h2.data.submissions.length>0);
assert.ok(h1.data.submissions.every(c=>c.task_id&&typeof c.gmail_email==='string'));assert.ok(!JSON.stringify(h1.data).includes(password));assert.ok(!JSON.stringify(h1.data).includes('temporary_password'));assert.ok(!JSON.stringify(h1.data).includes('GMAIL_PROOF'));
assert.equal((await call('/api/tasks/gmail/history?page=0')).status,400);
assert.equal((await call('/api/tasks/gmail/history','GET',undefined,null)).status,401);
const otherHistory=await call('/api/tasks/gmail/history','GET',undefined,'two');assert.ok(!otherHistory.data.submissions.some(c=>c.id===firstOpen.data.id));
// Explicit Admin evidence cleanup preserves the historic Gmail row and its reward reference.
const ownHistory=await call('/api/tasks/gmail/history?page=3');assert.ok([...h1.data.submissions,...h2.data.submissions,...ownHistory.data.submissions].some(c=>c.id===r2.id));
const approvedDirect=await call('/api/admin/reviews/'+firstOpen.data.id,'POST',{status:'approved'},'admin');assert.equal(approvedDirect.status,200);
assert.equal((await call('/api/admin/reviews/'+changedPassword.data.id,'POST',{status:'approved'},'admin')).status,200);
assert.equal(db.prepare('SELECT SUM(amount) n FROM wallet_entries WHERE reference_id IN (?,?)').get(firstOpen.data.id,changedPassword.data.id).n,174);
assert.equal((await call('/api/admin/reviews/'+firstOpen.data.id,'POST',{status:'approved'},'admin')).status,409);
// Retain exact-pair fingerprints before Admin removes readable legacy proof content.
assert.equal((await call('/api/admin/reviews/'+record.id+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},'admin')).status,200);
assert.equal((await direct(openTask,'fixture.first@gmail.com')).status,409);
assert.equal((await direct(openTask,'fixture.first@gmail.com','THIRD-password-789')).status,200);
assert.equal((await direct(openTask,'fixture.admin@gmail.com',password,'admin')).status,403);
assert.equal((await direct(openTask,'fixture.locked@gmail.com',password,'locked')).status,403);
// Admin-configured Gmail cap is per member/task/day and counts every saved status.
const capped=await create(97,'once',1);
const editGmail=(task,changes={})=>call('/api/admin/tasks/'+task,'PATCH',{title:'Gmail daily edit',category:'gmail',description:'TEST daily limit',reward:97,review_mode:'manual',repeat_policy:'once',min_seconds:5,is_active:true,...changes},'admin');
assert.equal((await call('/api/admin/tasks','GET',undefined,'admin')).data.tasks.find(t=>t.id===capped).gmail_daily_limit,1);
assert.equal((await direct(capped,'fixture.limitinvalid@gmail.com','short')).status,400);
const capFirst=await direct(capped,'fixture.limitfirst@gmail.com');assert.equal(capFirst.status,200);assert.equal(capFirst.data.gmail_daily_remaining,0);
assert.equal((await direct(capped,'fixture.limitfirst@gmail.com')).status,409);
let quotaDenied=await direct(capped,'fixture.limitsecond@gmail.com');assert.equal(quotaDenied.status,429);assert.match(quotaDenied.data.error,/00:00/);
assert.equal(db.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=? AND user_id=?').get(capped,ids.one).n,1);
assert.equal((await call('/api/admin/reviews/'+capFirst.data.id,'POST',{status:'rejected'},'admin')).status,200);
assert.equal((await direct(capped,'fixture.limitsecond@gmail.com')).status,429);
assert.equal((await call('/api/admin/reviews/'+capFirst.data.id+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},'admin')).status,200);
assert.equal((await direct(capped,'fixture.limitsecond@gmail.com')).status,429);
const memberList=(await call('/api/tasks')).data.tasks.find(t=>t.id===capped);assert.equal(memberList.gmail_daily_used,1);assert.equal(memberList.gmail_daily_remaining,0);
assert.equal((await editGmail(capped)).status,200);assert.equal(db.prepare('SELECT value FROM settings WHERE key=?').get('gmail_daily_limit:'+capped).value,'1');
assert.equal((await direct(capped,'fixture.limitmembertwo@gmail.com',password,'two',{'CF-Connecting-IP':'192.0.2.21','X-TL-Device':devices.one})).status,200);
assert.equal((await editGmail(capped,{gmail_daily_limit:1000})).status,200);assert.equal((await direct(capped,'fixture.limitsecond@gmail.com')).status,200);
assert.equal((await editGmail(capped,{gmail_daily_limit:1})).status,200);assert.equal((await direct(capped,'fixture.limitthird@gmail.com')).status,429);
assert.equal((await editGmail(capped,{gmail_daily_limit:0})).status,200);assert.equal((await direct(capped,'fixture.limitthird@gmail.com')).status,200);
for(const value of [-1,1.5,null,true,'', '1e3',9007199254740992])assert.equal((await editGmail(capped,{gmail_daily_limit:value})).status,400,JSON.stringify(value));
assert.equal((await editGmail(capped,{gmail_daily_limit:'1000'})).status,200);
// Exactly one concurrent different-pair request wins the final daily slot.
const racing=await create(41,'once',1);
const candidates=['fixture.dailyracea@gmail.com','fixture.dailyraceb@gmail.com'];
const raced=await Promise.all(candidates.map(email=>direct(racing,email)));
assert.equal(raced.filter(r=>r.status===200).length,1);assert.equal(raced.filter(r=>r.status===429).length,1);
const winner=raced.find(r=>r.status===200),loserEmail=candidates[raced.findIndex(r=>r.status===429)];
const failedProof=await prepareGmailProof(env,proof(loserEmail),{id:randomUUID(),user_id:ids.one,task_id:racing},fail);
assert.equal(db.prepare('SELECT key FROM settings WHERE key=?').get(failedProof.claimKey),undefined);
// Before midnight Vietnam doesn't count; exactly midnight does. No clock override or sleeping.
db.prepare("UPDATE task_completions SET created_at=datetime(date('now','+7 hours'),'-7 hours','-1 second') WHERE id=?").run(winner.data.id);
const reset=await direct(racing,loserEmail);assert.equal(reset.status,200);assert.equal(reset.data.gmail_daily_used,1);
db.prepare("UPDATE task_completions SET created_at=datetime(date('now','+7 hours'),'-7 hours') WHERE id=?").run(reset.data.id);
assert.equal((await direct(racing,'fixture.dailyboundary@gmail.com')).status,429);
// Another task has its own daily allowance, and approved receipts still occupy their saved slot.
const independent=await create(31,'daily',1),ind=await direct(independent,'fixture.dailyindependent@gmail.com');assert.equal(ind.status,200);
assert.equal((await call('/api/admin/reviews/'+ind.data.id,'POST',{status:'approved'},'admin')).status,200);assert.equal((await direct(independent,'fixture.dailyapproved@gmail.com')).status,429);
const unused=await create(5,'once',1000);assert.equal((await call('/api/admin/tasks/'+unused,'DELETE',{},'admin')).status,200);assert.equal(db.prepare('SELECT key FROM settings WHERE key=?').get('gmail_daily_limit:'+unused),undefined);
assert.equal((await call('/api/gmail-submissions')).status,404);
console.log('PASS: Gmail default-unlimited plus Admin daily caps, concurrency, Vietnam midnight reset, rejected/erased counts, pair dedupe, no IP/browser caps, private history and exact-once rewards.');
