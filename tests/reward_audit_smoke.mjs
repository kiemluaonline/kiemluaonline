import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {rewardAuditAPI} from '../src/reward-audit.js';

const sql=new DatabaseSync(':memory:');
sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT);"+
 "CREATE TABLE tasks(id TEXT PRIMARY KEY,title TEXT,category TEXT);"+
 "CREATE TABLE task_completions(id TEXT PRIMARY KEY,user_id TEXT,task_id TEXT,status TEXT,reward INTEGER,created_at TEXT,reviewed_at TEXT);"+
 "CREATE TABLE wallet_entries(id TEXT PRIMARY KEY,user_id TEXT,amount INTEGER,reason TEXT,reference_type TEXT,reference_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(user_id,reference_type,reference_id));"+
 "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);"+
 "CREATE TABLE risk_events(id TEXT PRIMARY KEY,user_id TEXT,event_type TEXT,detail TEXT,ip TEXT,device_code TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);");
const db={
 prepare(query){return {bind(...args){
  return {
   first:async()=>sql.prepare(query).get(...args),
   all:async()=>({results:sql.prepare(query).all(...args)}),
   run:async()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}}),
   sync:()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})
  };
 }}},
 async batch(statements){
  sql.exec('BEGIN');
  try{const results=statements.map(x=>x.sync());sql.exec('COMMIT');return results;}
  catch(error){sql.exec('ROLLBACK');throw error;}
 }
};
sql.prepare("INSERT INTO users(id,name,email,role,status) VALUES(?,?,?,?,?)").run('member-1','Thành viên Một','one@example.com','member','active');
sql.prepare("INSERT INTO users(id,name,email,role,status) VALUES(?,?,?,?,?)").run('member-2','Thành viên Hai','two@example.com','member','active');
sql.prepare("INSERT INTO users(id,name,email,role,status) VALUES(?,?,?,?,?)").run('admin-1','Admin','admin@example.com','admin','active');
sql.prepare("INSERT INTO tasks(id,title,category) VALUES(?,?,?)").run('task-traffictop','TrafficTop','link');
sql.prepare("INSERT INTO tasks(id,title,category) VALUES(?,?,?)").run('task-bbmkts','BBMKTS','link');
sql.prepare("INSERT INTO task_completions(id,user_id,task_id,status,reward,created_at,reviewed_at) VALUES(?,?,?,?,?,?,?)").run('completion-top-1','member-1','task-traffictop','approved',150,'2026-12-15 05:00:00','2026-12-15 05:02:00');
sql.prepare("INSERT INTO task_completions(id,user_id,task_id,status,reward,created_at,reviewed_at) VALUES(?,?,?,?,?,?,?)").run('completion-bb-1','member-1','task-bbmkts','approved',40,'2026-12-15 05:01:00','2026-12-15 05:03:00');
sql.prepare("INSERT INTO task_completions(id,user_id,task_id,status,reward,created_at,reviewed_at) VALUES(?,?,?,?,?,?,?)").run('completion-pending','member-1','task-bbmkts','pending',25,'2026-12-15 05:04:00',null);
sql.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run('link_source_task:task-traffictop','{"id":"traffictop"}');
sql.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run('link_source_config:traffictop','{"name":"TrafficTop"}');
sql.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES(?,?,?,?,?,?)").run('credit-top','member-1',150,'Nhiệm vụ TrafficTop','task','completion-top-1');
sql.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES(?,?,?,?,?,?)").run('credit-bb','member-1',40,'Nhiệm vụ BBMKTS','task','completion-bb-1');
sql.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run('pubcrypto_tx:TX-001',JSON.stringify({user:'member-2',name:'Offer PubCrypto',amount:80,test:0,status:1,at:Date.parse('2026-12-15T05:00:00Z')}));
sql.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES(?,?,?,?,?,?)").run('credit-pc','member-2',80,'PubCrypto','pubcrypto_task','TX-001');

const env={DB:db};
let sequence=0,role='admin';
const deps={
 auth:async(_req,_env,wanted)=>{if(role!=='admin'||wanted!=='admin')throw Object.assign(Error('forbidden'),{status:403});return {id:'admin-1'};},
 readBody:async req=>req.json(),
 fail:(status,message)=>{throw Object.assign(Error(message),{status});},
 json:value=>value,
 id:()=>'recovery-'+(++sequence)
};
const call=(method,path,body)=>rewardAuditAPI(new Request('https://nhiemvu.click'+path,{
 method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
}),env,deps);

const report=await call('GET','/api/admin/reward-audit');
assert.equal(report.totals.records,3);
assert.equal(report.totals.members,2);
assert.equal(report.totals.credited_lua,270);
assert.equal(report.totals.recovered_lua,0);
assert.equal(report.totals.unadjusted_lua,270);
assert.ok(report.sources.some(x=>x.source_id==='traffictop'&&x.source_name==='TrafficTop'));
assert.ok(report.sources.some(x=>x.source_id==='pubcrypto'&&x.source_name==='PubCrypto'));
const top=report.records.find(x=>x.record_id==='completion-top-1');
assert.equal(top.credited_lua,150);
assert.equal(top.wallet_balance,190);
assert.equal(top.max_adjustable_now,150);
const filtered=await call('GET','/api/admin/reward-audit?source_id=traffictop');
assert.equal(filtered.total,1);
assert.equal(filtered.records[0].email,'one@example.com');

await assert.rejects(call('POST','/api/admin/reward-audit/recover',{
 kind:'task',id:'completion-top-1',amount:150,reason:'Đối soát đối tác không thanh toán đúng cam kết.'
}),e=>e.status===409);
await assert.rejects(call('POST','/api/admin/reward-audit/recover',{
 kind:'task',id:'completion-top-1',amount:151,reason:'Đối soát đối tác không thanh toán đúng cam kết.',member_confirmed:true
}),e=>e.status===409);

await call('POST','/api/admin/reward-audit/recover',{
 kind:'task',id:'completion-top-1',amount:50,reason:'Thành viên đã được thông báo và đồng ý điều chỉnh.',member_confirmed:true
});
await call('POST','/api/admin/reward-audit/recover',{
 kind:'task',id:'completion-top-1',amount:100,reason:'Thành viên đã được thông báo và đồng ý điều chỉnh.',member_confirmed:true
});
assert.equal(sql.prepare("SELECT SUM(amount) n FROM wallet_entries WHERE user_id='member-1'").get().n,40);
assert.equal(sql.prepare("SELECT amount FROM wallet_entries WHERE id='credit-bb'").get().amount,40);
assert.equal(sql.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='partner_reward_recovery' AND reference_id LIKE 'task/completion-top-1/%'").get().n,2);
await assert.rejects(call('POST','/api/admin/reward-audit/recover',{
 kind:'task',id:'completion-top-1',amount:1,reason:'Thành viên đã được thông báo và đồng ý điều chỉnh.',member_confirmed:true
}),e=>e.status===409);

await call('POST','/api/admin/reward-audit/recover',{
 kind:'pubcrypto',id:'TX-001',amount:80,reason:'Thành viên đã được thông báo và đồng ý điều chỉnh.',member_confirmed:true
});
assert.equal(sql.prepare("SELECT SUM(amount) n FROM wallet_entries WHERE user_id='member-2'").get().n,0);
const after=await call('GET','/api/admin/reward-audit');
assert.equal(after.totals.credited_lua,270);
assert.equal(after.totals.recovered_lua,230);
assert.equal(after.totals.unadjusted_lua,40);
assert.equal(sql.prepare("SELECT COUNT(*) n FROM risk_events WHERE event_type='admin_reward_recovery'").get().n,3);

role='member';
await assert.rejects(call('GET','/api/admin/reward-audit'),e=>e.status===403);
console.log('reward audit smoke tests passed');
