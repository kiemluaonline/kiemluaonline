// Regression test: deleting one provider must never delete the other four legacy sources,
// break a provider sharing its credential, or alter member financial/history records.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
sqlite.exec(readFileSync(new URL('../migrations/0006_payout_accounts.sql',import.meta.url),'utf8'));
class Statement{
 constructor(q){this.q=q;this.values=[];}
 bind(...args){this.values=args;return this;}
 async first(){return sqlite.prepare(this.q).get(...this.values)||null;}
 async all(){return {results:sqlite.prepare(this.q).all(...this.values)};}
 async run(){const r=sqlite.prepare(this.q).run(...this.values);return {meta:{changes:r.changes}};}
}
const env={
 SETUP_KEY:'source_delete_setup_key_123456789',
 DEVICE_SALT:'source_delete_device_salt_1234567890',
 DB:{prepare:q=>new Statement(q),async batch(statements){
  sqlite.exec('BEGIN');try{const rows=[];for(const s of statements)rows.push(await s.run());sqlite.exec('COMMIT');return rows;}
  catch(e){sqlite.exec('ROLLBACK');throw e;}
 }}
};
const origin='http://localhost:8787';
async function call(path,method='GET',body,cookie='',ip='192.0.2.35',device='11111111-2222-4333-8444-555555555555'){
 const headers={'CF-Connecting-IP':ip,'User-Agent':'SourceDeleteTest/1.0','X-TL-Device':device};
 if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin;headers['X-Tram-Lua']='1';}
 if(cookie)headers.Cookie=cookie;
 const res=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 let data={};try{data=await res.json();}catch{}
 return {status:res.status,data,cookie:res.headers.get('Set-Cookie')?.split(';')[0]||''};
}
const setup=await call('/api/setup','POST',{setup_key:env.SETUP_KEY,email:'source-delete-admin@example.com',name:'Admin test',password:'A-secure-password-2026'});
assert.equal(setup.status,201,JSON.stringify(setup));
const admin=setup.cookie;
const makeSource=(id,shared='')=>({
 id,name:id.toUpperCase(),host:'example.com',short_host:'example.com',
 create_url:'https://example.com/create?token={token}&url={destination}',
 short_path:'shortenedUrl',view_url:'https://example.com/view/{alias}',view_path:'views',
 ...(shared?{shared_secret_id:shared}:{})
});
for(const id of ['2ktraffic','lentop','link4m','link999','traffictop']){
 env['LINK_PROVIDER_TOKEN_'+id.toUpperCase()]='test-secret-'+id;
 const saved=await call('/api/admin/link-sources','POST',makeSource(id),admin);
 assert.equal(saved.status,200,JSON.stringify(saved));
}
const dependent=await call('/api/admin/link-sources','POST',makeSource('dependent_source','2ktraffic'),admin);
assert.equal(dependent.status,200,JSON.stringify(dependent));
env.LINK_PROVIDER_TOKEN_2KTRAFFIC_DEVELOPER='test-secret-2ktraffic-developer';
const profile=await call('/api/admin/link-sources','POST',{...makeSource('2ktraffic'),profile_method:'developer'},admin);
assert.equal(profile.status,200,JSON.stringify(profile));

// Create a task for the selected source and another source that must remain untouched.
const targetTask=await call('/api/admin/tasks','POST',{
 title:'Task tied to 2ktraffic',category:'link',url:'',reward:11,review_mode:'manual',
 repeat_policy:'daily',is_active:true,link_source_id:'2ktraffic',
 link_source_creation:'api',link_source_verification:'manual'
},admin);
assert.equal(targetTask.status,201,JSON.stringify(targetTask));
const keepTask=await call('/api/admin/tasks','POST',{
 title:'Task tied to Lentop',category:'link',url:'',reward:13,review_mode:'manual',
 repeat_policy:'daily',is_active:true,link_source_id:'lentop',
 link_source_creation:'api',link_source_verification:'manual'
},admin);
assert.equal(keepTask.status,201,JSON.stringify(keepTask));

const member=await call('/api/auth/register','POST',{
 name:'Member test',email:'source-delete-member@example.com',
 password:'test-password-2026',accept_terms:'yes'
},'', '203.0.113.81','a1234567-1234-4123-8123-123456789abc');
assert.equal(member.status,201,JSON.stringify(member));
const userId=sqlite.prepare("SELECT id FROM users WHERE email='source-delete-member@example.com'").get().id;
const targetAttempt='source-delete-attempt',keepAttempt='source-keep-attempt';
sqlite.prepare(`INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,consumed_by,ip,device_code)
 VALUES(?,?,?,?,?,?,?,?,?,?)`).run(targetAttempt,userId,targetTask.data.id,1,1,0,1,'source-delete-completion','203.0.113.81','A123456712341234');
sqlite.prepare(`INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,consumed_by,ip,device_code)
 VALUES(?,?,?,?,?,?,?,?,?,?)`).run(keepAttempt,userId,keepTask.data.id,1,1,0,1,'source-keep-completion','203.0.113.81','A123456712341234');
sqlite.prepare(`INSERT INTO task_completions(id,user_id,task_id,period_key,status,reward,evidence,ip,device_code)
 VALUES(?,?,?,?,?,?,?,?,?)`).run('source-delete-completion',userId,targetTask.data.id,'2026-12-17','approved',11,'fixture','203.0.113.81','A123456712341234');
sqlite.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
 VALUES(?,?,?,?,?,?)`).run('source-delete-wallet-entry',userId,111,'Member balance fixture','test_fixture','source-delete-wallet-entry');

const setting=sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)');
setting.run('link_source_attempt:'+targetAttempt,JSON.stringify({id:'2ktraffic',alias:'alias_delete'}));
setting.run('link_source_attempt:'+keepAttempt,JSON.stringify({id:'lentop',alias:'alias_keep'}));
setting.run('link_source_alias:2ktraffic:alias_delete',targetAttempt);
setting.run('link_source_alias:lentop:alias_keep',keepAttempt);
setting.run('link_return_recovery:'+targetAttempt,'1');
setting.run('link_return_recovery:'+keepAttempt,'1');
setting.run('link_view_retry:source-delete-completion','1');
setting.run('link_view_retry:source-keep-completion','1');
setting.run('link_source_identity:2ktraffic',JSON.stringify({code:'legacy_2k',name:'Legacy 2K'}));

const walletBefore=sqlite.prepare('SELECT COUNT(*) n,SUM(amount) amount FROM wallet_entries WHERE user_id=?').get(userId);
const completionBefore=sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE user_id=?').get(userId).n;
const deleted=await call('/api/admin/link-sources/remove','POST',{id:'2ktraffic'},admin);
assert.equal(deleted.status,200,JSON.stringify(deleted));
assert.deepEqual(deleted.data.removed,['2ktraffic']);
assert.equal(deleted.data.preserved_shared_secret,true);

const remaining=await call('/api/admin/link-sources','GET',undefined,admin);
assert.equal(remaining.status,200);
const ids=remaining.data.sources.map(s=>s.id);
assert.ok(!ids.includes('2ktraffic'));
for(const id of ['lentop','link4m','link999','traffictop','dependent_source'])assert.ok(ids.includes(id),'Missing unaffected source: '+id);
const dependentAfter=remaining.data.sources.find(s=>s.id==='dependent_source');
assert.equal(dependentAfter.token_configured,true,'A source sharing the deleted provider credential must remain configured.');
assert.equal(dependentAfter.create_ready,true,'A source sharing the deleted provider credential must remain usable.');

assert.equal(sqlite.prepare('SELECT is_active FROM tasks WHERE id=?').get(targetTask.data.id).is_active,0);
assert.equal(sqlite.prepare('SELECT is_active FROM tasks WHERE id=?').get(keepTask.data.id).is_active,1);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM settings WHERE key=?').get('link_source_task:'+targetTask.data.id).n,0);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM settings WHERE key=?').get('link_source_task:'+keepTask.data.id).n,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'link_source_profile:2ktraffic:%'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_source_identity:2ktraffic'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_source_attempt:"+targetAttempt+"'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_source_attempt:"+keepAttempt+"'").get().n,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'link_source_alias:2ktraffic:%'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_source_alias:lentop:alias_keep'").get().n,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_return_recovery:"+targetAttempt+"'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_return_recovery:"+keepAttempt+"'").get().n,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_view_retry:source-delete-completion'").get().n,0);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM settings WHERE key='link_view_retry:source-keep-completion'").get().n,1);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_attempts WHERE id IN (?,?)').get(targetAttempt,keepAttempt).n,2);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE user_id=?').get(userId).n,completionBefore);
const walletAfter=sqlite.prepare('SELECT COUNT(*) n,SUM(amount) amount FROM wallet_entries WHERE user_id=?').get(userId);
assert.deepEqual(walletAfter,walletBefore);
assert.ok(sqlite.prepare("SELECT key FROM settings WHERE key='link_secret_owner:2ktraffic'").get(),'Secret owner anchor should remain while a dependent provider still uses it.');
console.log('PASS: deleting 2ktraffic removes only its own config/session markers, leaves the other four sources and shared-Secret dependent usable, disables only its task, and preserves attempts, completions, and wallet entries.');
