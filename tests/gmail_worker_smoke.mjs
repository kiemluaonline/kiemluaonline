// Integration through the actual Worker auth/CSRF/error path. No external Google calls.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import worker from '../src/worker.js';
const db=new DatabaseSync(':memory:');
for(const name of ['0001_init.sql','0006_payout_accounts.sql','0010_gmail_submissions.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
class Statement{
 constructor(sql){this.sql=sql;this.args=[];}
 bind(...args){this.args=args;return this;}
 async first(){return db.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:db.prepare(this.sql).all(...this.args)};}
 async run(){const r=db.prepare(this.sql).run(...this.args);return {meta:{changes:r.changes}};}
}
const env={GMAIL_CREDENTIAL_KEY:Buffer.alloc(32,11).toString('base64'),GMAIL_EMAIL_KEY:Buffer.alloc(32,22).toString('base64'),DB:{prepare:sql=>new Statement(sql),async batch(stmts){db.exec('BEGIN');try{const r=[];for(const stmt of stmts)r.push(await stmt.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}}};
const ids={},tokens={};
for(const [i,role,status] of [['one','member','active'],['two','member','active'],['admin','admin','active'],['locked','member','suspended']]){
 const uid=randomUUID(),token=createHash('sha256').update('gmail-test-only-'+i).digest('hex');ids[i]=uid;tokens[i]=token;
 db.prepare('INSERT INTO users(id,email,name,password_hash,password_salt,role,status,referral_code) VALUES(?,?,?,?,?,?,?,?)').run(uid,i+'@example.test',i,'unusable-test-hash','test-salt',role,status,'test-'+i);
 db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),uid,Date.now()+3600000);
}
const origin='https://tram.example';
async function call(path,method='GET',body,who='one',extra={}){
 const headers={...(who?{Cookie:'__Host-kl_session='+tokens[who]}:{}),...(body!==undefined?{'Content-Type':'application/json',Origin:origin,'X-Tram-Lua':'1'}:{}),...extra};
 for(const k of Object.keys(headers))if(headers[k]===null)delete headers[k];
 const response=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 return {status:response.status,data:await response.json(),headers:response.headers};
}
const p='/api/gmail-submissions',admin='/api/admin/gmail-submissions';
assert.equal((await call(p,'GET',undefined,null)).status,401);
assert.equal((await call(p,'GET',undefined,'locked')).status,403);
assert.equal((await call(admin)).status,403);
assert.equal((await call(p,'POST',{},'admin')).status,403);
assert.equal((await call(p,'POST',{},'one',{Origin:'https://foreign.example'})).status,403);
assert.equal((await call(p,'POST',{},'one',{'X-Tram-Lua':null})).status,403);
assert.equal((await call(p,'POST',{},'one',{'Content-Type':'text/plain'})).status,415);
const email='tlgmailfixture'+randomUUID().replaceAll('-','').slice(0,12)+'@gmail.com';
const temporaryPassword=' test-only <secret>& 1234 ';
const sent=await call(p,'POST',{email,temporary_password:temporaryPassword,consent:true});
assert.equal(sent.status,201,JSON.stringify(sent.data));
const sid=sent.data.id;assert.ok(sid);
assert.ok(!JSON.stringify(sent.data).includes(temporaryPassword));
const own=await call(p);assert.equal(own.status,200);assert.equal(own.data.submissions.length,1);assert.equal(own.data.submissions[0].status,'pending');
assert.equal(own.headers.get('Cache-Control'),'no-store');
assert.ok(!JSON.stringify(own.data).includes(temporaryPassword));
assert.ok(!JSON.stringify(own.data).includes(email),'History only contains masked address');
assert.equal((await call(p,'GET',undefined,'two')).data.submissions.length,0);
assert.equal((await call(p+'/'+sid+'/credentials','DELETE',{confirm:true},'two')).status,404);
assert.equal((await call(admin+'/'+sid+'/reveal','POST',{confirm:true})).status,403);
assert.equal((await call(admin+'/'+sid+'/reveal','POST',{confirm:true},'locked')).status,403);
assert.equal((await call(admin+'/'+sid+'/reveal','POST',{confirm:true},'admin',{Origin:'https://foreign.example'})).status,403);
const queue=await call(admin,'GET',undefined,'admin');assert.equal(queue.status,200);assert.equal(queue.data.submissions.length,1);assert.ok(!JSON.stringify(queue.data).includes(temporaryPassword));
const reveal=await call(admin+'/'+sid+'/reveal','POST',{confirm:true},'admin');assert.equal(reveal.status,200,JSON.stringify(reveal.data));
assert.equal(reveal.data.email,email);assert.equal(reveal.data.temporary_password,temporaryPassword);assert.equal(reveal.headers.get('Cache-Control'),'no-store');
assert.equal((await call(p)).data.submissions[0].status,'received');
assert.equal(db.prepare('SELECT COUNT(*) n FROM wallet_entries').get().n,0,'Intake must not credit/debit any wallet');
assert.equal((await call(p+'/'+sid+'/credentials','DELETE',{confirm:true})).status,200);
const unavailable=await call(admin+'/'+sid+'/reveal','POST',{confirm:true},'admin');assert.ok([404,409,410].includes(unavailable.status));
assert.ok(!JSON.stringify(unavailable.data).includes(temporaryPassword));
// Integration must fail closed when deployment lacks a key, with no insertion.
const saved=env.GMAIL_CREDENTIAL_KEY;delete env.GMAIL_CREDENTIAL_KEY;
const before=db.prepare('SELECT COUNT(*) n FROM gmail_submissions').get().n;
const closed=await call(p,'POST',{email:'tlgmailunconfigured@gmail.com',temporary_password:'test-only-123',consent:true});assert.equal(closed.status,503);
assert.equal(db.prepare('SELECT COUNT(*) n FROM gmail_submissions').get().n,before);env.GMAIL_CREDENTIAL_KEY=saved;
assert.equal((await call('/api/admin/gmail-submissions-no-such-endpoint','GET',undefined,'one')).status,403);
console.log('PASS: Gmail actual Worker authentication, role/owner isolation, suspended users, CSRF/JSON, private responses, explicit Admin reception, erase, no wallet change, and unconfigured fail-closed.');
