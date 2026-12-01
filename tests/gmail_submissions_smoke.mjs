import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {gmailSubmissionsAPI,cleanupGmailSubmissions} from '../src/gmail-submissions.js';
const db=new DatabaseSync(':memory:');
for(const file of ['0001_init.sql','0010_gmail_submissions.sql'])db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
for(const [uid,role,status] of [['member1','member','active'],['member2','member','active'],['admin1','admin','active'],['locked','member','suspended']])
 db.prepare('INSERT INTO users(id,email,name,password_hash,password_salt,role,status,referral_code) VALUES(?,?,?,?,?,?,?,?)')
 .run(uid,uid+'@example.test',uid,'fake','fake',role,status,uid);
let beforeBatch=null,batchQueue=Promise.resolve();
class Statement{
 constructor(query){this.query=query;this.params=[];}
 bind(...values){this.params=values;return this;}
 async first(){return db.prepare(this.query).get(...this.params)||null;}
 async all(){return {results:db.prepare(this.query).all(...this.params)};}
 async run(){return {meta:{changes:db.prepare(this.query).run(...this.params).changes}};}
}
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const env={GMAIL_CREDENTIAL_KEY:Buffer.alloc(32,71).toString('base64'),GMAIL_EMAIL_KEY:Buffer.alloc(32,29).toString('base64'),DB:{prepare:q=>new Statement(q),batch(statements){
 const work=batchQueue.then(async()=>{
  if(beforeBatch)beforeBatch(statements);
  db.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());db.exec('COMMIT');return out;}
  catch(e){db.exec('ROLLBACK');throw e;}
 });batchQueue=work.catch(()=>{});return work;
}}};
const H={fail,id:randomUUID,auth:async(req,e,role)=>{
 const uid=req.headers.get('X-Test-User'),user=db.prepare('SELECT id,role,status FROM users WHERE id=?').get(uid||'');
 if(!user)fail(401,'Đăng nhập.');if(user.status!=='active'||role&&user.role!==role)fail(403,'Không được phép.');return user;
},readBody:async(req,limit)=>{const raw=await req.text();if(raw.length>limit)fail(413,'Quá lớn.');try{return JSON.parse(raw);}catch{fail(400,'JSON sai.');}},
 json:(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}})};
async function call(path,method='GET',body,who='member1',useEnv=env){
 const req=new Request('https://example.test'+path,{method,headers:{'X-Test-User':who||'','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 try{const response=await gmailSubmissionsAPI(req,useEnv,H);assert.ok(response);return {status:response.status,data:await response.json(),headers:response.headers};}
 catch(error){if(error.status)return {status:error.status,data:{error:error.message}};throw error;}
}
const base='/api/gmail-submissions',admin='/api/admin/gmail-submissions';
const password='  Temporary-test-Password!  ';
const body=email=>({email,temporary_password:password,consent:true});
assert.equal((await call(base,'GET',undefined,null)).status,401);
assert.equal((await call(base,'GET',undefined,'locked')).status,403);
assert.equal((await call(admin,'GET')).status,403);
assert.equal((await call(base,'GET',undefined,'admin1')).status,403);
for(const invalid of [null,[],{},body('abc+alias@gmail.com'),body('abc@example.com'),body('..abc@gmail.com'),{...body('sampletest1@gmail.com'),consent:'true'},{...body('sampletest1@gmail.com'),temporary_password:12345678},{...body('sampletest1@gmail.com'),temporary_password:'x'.repeat(129)},{...body('sampletest1@gmail.com'),temporary_password:'abcdefgh\n'}])
 assert.equal((await call(base,'POST',invalid)).status,400);
assert.equal((await call(base+'?page=-1')).status,400);
const submitted=await call(base,'POST',body('  Sample.Test001@gmail.com  '));
assert.equal(submitted.status,201);const record=submitted.data.id;
assert.deepEqual(Object.keys(submitted.data).sort(),['id','message','status']);
const duplicate=await call(base,'POST',body('sampletest001@gmail.com'));
assert.equal(duplicate.status,200);assert.equal(duplicate.data.id,record);
assert.equal((await call(base,'POST',body('sampletest001@gmail.com'),'member2')).status,409);
const parallel=await Promise.all([call(base,'POST',body('sampletest002@gmail.com')),call(base,'POST',body('sample.test002@gmail.com'))]);
assert.deepEqual(parallel.map(x=>x.status).sort(),[200,201]);assert.equal(parallel[0].data.id,parallel[1].data.id);
const stored=db.prepare('SELECT * FROM gmail_submissions WHERE id=?').get(record);
assert.equal(stored.credential_key_version,'v1');assert.equal(Buffer.from(stored.credential_iv,'base64').length,12);
assert.equal(Date.parse(stored.credentials_expires_at)-Date.parse(stored.created_at),7*86400000);
assert.ok(stored.consent_accepted_at);assert.ok(!JSON.stringify(stored).includes(password));assert.ok(!JSON.stringify(stored).includes('sample.test001@gmail.com'));
const otherStored=db.prepare('SELECT * FROM gmail_submissions WHERE id<>?').get(record);
assert.notEqual(stored.credential_iv,otherStored.credential_iv);
const own=await call(base),other=await call(base,'GET',undefined,'member2'),listAdmin=await call(admin,'GET',undefined,'admin1');
assert.equal(own.data.submissions.length,2);assert.equal(other.data.submissions.length,0);
assert.equal(listAdmin.data.submissions[0].submitter_username,'member1');
for(const response of [own,listAdmin]){const text=JSON.stringify(response.data);assert.ok(!text.includes(password));assert.ok(!text.includes('sample.test001@gmail.com'));assert.ok(!text.includes('credential_ciphertext'));assert.equal(response.headers.get('Cache-Control'),'no-store');}
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true})).status,403);
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:false},'admin1')).status,400);
const revealed=await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1');
assert.equal(revealed.status,200);assert.deepEqual(revealed.data,{email:'sample.test001@gmail.com',temporary_password:password,status:'received'});
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmail_submission_events WHERE submission_id=? AND action='revealed'").get(record).n,1);
assert.equal((await call(base)).data.submissions.find(x=>x.id===record).status,'received');
assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
assert.equal(db.prepare('SELECT COUNT(*) n FROM task_completions').get().n,0);
const originalKey=env.GMAIL_CREDENTIAL_KEY;
for(const bad of [undefined,'plain-text-secret',Buffer.alloc(31).toString('base64'),originalKey+'\n',env.GMAIL_EMAIL_KEY]){
 const e={...env,GMAIL_CREDENTIAL_KEY:bad};
 assert.equal((await call(base,'GET',undefined,'member1',e)).data.configured,false);
 assert.equal((await call(base,'POST',body('unconfigured001@gmail.com'),'member1',e)).status,503);
 assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1',e)).status,503);
}
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1',{...env,GMAIL_CREDENTIAL_KEY:Buffer.alloc(32,2).toString('base64')})).status,500);
const originalCipher=stored.credential_ciphertext;
db.prepare('UPDATE gmail_submissions SET credential_ciphertext=? WHERE id=?').run(Buffer.alloc(40,2).toString('base64'),record);
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1')).status,500);
db.prepare('UPDATE gmail_submissions SET credential_ciphertext=?,user_id=? WHERE id=?').run(originalCipher,'member2',record);
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1')).status,500,'AAD binds owner');
db.prepare('UPDATE gmail_submissions SET user_id=? WHERE id=?').run('member1',record);
const auditError='DB failure with '+password;
beforeBatch=statements=>{if(statements.some(s=>s.query.includes("SET status='received'")))throw Error(auditError);};
const auditFailed=await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1');
assert.equal(auditFailed.status,500);assert.ok(!JSON.stringify(auditFailed.data).includes(password));beforeBatch=null;
assert.equal((await call(base+'/'+record+'/credentials','DELETE',{confirm:true},'member2')).status,404);
assert.equal((await call(base+'/'+record+'/credentials','DELETE',{confirm:false})).status,400);
const removed=await call(base+'/'+record+'/credentials','DELETE',{confirm:true});assert.equal(removed.status,200);
assert.equal((await call(base+'/'+record+'/credentials','DELETE',{confirm:true})).status,200);
assert.equal((await call(admin+'/'+record+'/reveal','POST',{confirm:true},'admin1')).status,410);
assert.equal(db.prepare('SELECT credential_ciphertext FROM gmail_submissions WHERE id=?').get(record).credential_ciphertext,null);
assert.equal((await call(base,'POST',body('sampletest001@gmail.com'))).data.id,record,'Deleted secrets never silently replaced on retry');
const expiring=(await call(base,'POST',body('expirytest001@gmail.com'))).data.id;
db.prepare('UPDATE gmail_submissions SET credentials_expires_at=? WHERE id=?').run('2000-01-01T00:00:00.000Z',expiring);
assert.equal((await call(admin+'/'+expiring+'/reveal','POST',{confirm:true},'admin1')).status,410);
assert.equal((await call(base)).data.submissions.find(x=>x.id===expiring).credentials_available,false);
assert.deepEqual(await cleanupGmailSubmissions(env),{deleted:1});assert.deepEqual(await cleanupGmailSubmissions(env),{deleted:0});
assert.ok(db.prepare('SELECT credentials_deleted_at FROM gmail_submissions WHERE id=?').get(expiring).credentials_deleted_at);
const racing=(await call(base,'POST',body('racingtest001@gmail.com'))).data.id;
beforeBatch=statements=>{if(statements.some(s=>s.query.includes("SET status='received'"))){beforeBatch=null;db.prepare('UPDATE gmail_submissions SET credential_ciphertext=NULL,credential_iv=NULL,credentials_deleted_at=? WHERE id=?').run(new Date().toISOString(),racing);}};
assert.equal((await call(admin+'/'+racing+'/reveal','POST',{confirm:true},'admin1')).status,410,'Concurrent erasure prevents plaintext release');
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmail_submission_events WHERE submission_id=? AND action='revealed'").get(racing).n,0);
const logs=[],originalError=console.error;console.error=(...args)=>logs.push(args.join(' '));
try{
 const failing={...env,DB:{...env.DB,prepare:()=>{throw Error(password);}}};
 const response=await call(base,'GET',undefined,'member1',failing);assert.equal(response.status,500);assert.ok(!JSON.stringify(response.data).includes(password));
}finally{console.error=originalError;}
assert.equal(logs.length,0);
for(const status of [400,503]){const failing={...env,DB:{...env.DB,prepare:()=>{throw Object.assign(Error(password),{status});}}};const r=await call(base,'GET',undefined,'member1',failing);assert.equal(r.status,500);assert.ok(!JSON.stringify(r.data).includes(password));}
const active=db.prepare("SELECT COUNT(*) n FROM gmail_submissions WHERE user_id='member1' AND credential_ciphertext IS NOT NULL").get().n;
for(let n=active;n<20;n++)assert.equal((await call(base,'POST',body('capacitytest'+String(n).padStart(3,'0')+'@gmail.com'))).status,201);
assert.equal((await call(base,'POST',body('capacityoverflow@gmail.com'))).status,429);
const history=await call(base);assert.equal(history.data.submissions.length,20);assert.equal(history.data.has_more,true);assert.equal(history.data.active_submissions,20);
assert.ok((await call(base+'?page=2')).data.submissions.length>0);
assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0);
assert.equal(db.prepare('SELECT COUNT(*) n FROM task_attempts').get().n,0);
console.log('PASS: Gmail intake encryption, role isolation, duplicate races, guarded reveal, expiry, deletion and unchanged wallet.');
