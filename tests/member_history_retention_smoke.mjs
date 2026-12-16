import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.js';

const sqlite=new DatabaseSync(':memory:');
for(const migration of [
 '0001_init.sql','0002_shop.sql','0003_shop_orders.sql','0004_shop_estimated_lua.sql',
 '0005_cards.sql','0006_payout_accounts.sql','0007_bbmkts_attempt_links.sql',
 '0008_card_catalog.sql','0009_telegram_cards.sql','0010_d1_read_indexes.sql',
]){
 sqlite.exec(readFileSync(new URL('../migrations/'+migration,import.meta.url),'utf8'));
}
class Statement{
 constructor(sql){this.sql=sql;this.args=[];}
 bind(...args){this.args=args;return this;}
 async first(){return sqlite.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}
 async run(){const r=sqlite.prepare(this.sql).run(...this.args);return {meta:{changes:r.changes}};}
}
const env={DB:{
 prepare:q=>new Statement(q),
 async batch(statements){
  sqlite.exec('BEGIN');
  try{const out=[];for(const statement of statements)out.push(await statement.run());sqlite.exec('COMMIT');return out;}
  catch(error){sqlite.exec('ROLLBACK');throw error;}
 }
}};
for(const [id,email,name,role,ref] of [
 ['member1','member@test.invalid','Thành viên thử nghiệm','member','REF-MEMBER'],
 ['admin1','admin@test.invalid','Admin thử nghiệm','admin','REF-ADMIN']
]){
 sqlite.prepare(`INSERT INTO users(id,email,name,password_hash,password_salt,role,referral_code)
   VALUES(?,?,?,'test-hash','test-salt',?,?)`).run(id,email,name,role,ref);
}
const memberToken='1'.repeat(64),adminToken='2'.repeat(64);
const expiry=Date.now()+86400000;
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
for(const [token,user] of [[memberToken,'member1'],[adminToken,'admin1']]){
 sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),user,expiry);
}
const memberCookie='__Host-kl_session='+memberToken;
const adminCookie='__Host-kl_session='+adminToken;

sqlite.prepare(`INSERT INTO tasks(id,title,description,category,url,reward,min_seconds,review_mode,repeat_policy,is_active)
 VALUES('task-link','Link đối tác cũ','','link','https://example.invalid',500,5,'manual','daily',1)`).run();
sqlite.prepare(`INSERT INTO tasks(id,title,description,category,url,reward,min_seconds,review_mode,repeat_policy,is_active)
 VALUES('task-other','Nhiệm vụ thường','','other','',100,5,'manual','once',1)`).run();

sqlite.prepare(`INSERT INTO task_completions
 (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code,created_at,reviewed_at)
 VALUES('completion-old','member1','task-link','old-period','approved',500,'old-large-proof','203.0.113.10','device-old',datetime('now','-8 days'),datetime('now','-8 days'))`).run();
sqlite.prepare(`INSERT INTO task_completions
 (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code,created_at,reviewed_at)
 VALUES('completion-recent','member1','task-link','recent-period','approved',500,'recent-proof','203.0.113.11','device-recent',datetime('now','-2 days'),datetime('now','-2 days'))`).run();
sqlite.prepare(`INSERT INTO task_completions
 (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code,created_at)
 VALUES('completion-pending-old','member1','task-other','pending-old','pending',100,'pending-proof','203.0.113.12','device-pending',datetime('now','-10 days'))`).run();
sqlite.prepare(`INSERT INTO task_completions
 (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code,created_at,reviewed_at)
 VALUES('completion-late-review','member1','task-other','late-review','approved',100,'late-review-proof','203.0.113.13','device-late',datetime('now','-10 days'),datetime('now','-2 days'))`).run();

sqlite.prepare(`INSERT INTO task_attempts
 (id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,consumed_by,ip,device_code,created_at)
 VALUES('attempt-old','member1','task-link',8,9,1,2,'completion-old','203.0.113.10','device-old',datetime('now','-8 days'))`).run();
sqlite.prepare("INSERT INTO settings(key,value) VALUES('link_source_attempt:attempt-old',?)")
 .run(JSON.stringify({id:'source-old',alias:'alias-old',shortUrl:'https://partner.invalid/old',config:'{}'}));
sqlite.prepare("INSERT INTO settings(key,value) VALUES('link_source_task:task-link',?)")
 .run(JSON.stringify({id:'source-changed'}));
sqlite.prepare("INSERT INTO settings(key,value) VALUES('link_source_identity:source-old',?)")
 .run(JSON.stringify({name:'Đối tác cũ'}));
sqlite.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id,created_at) VALUES('wallet-old','member1',500,'Task reward','task','completion-old',datetime('now','-8 days'))").run();
sqlite.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id,created_at) VALUES('wallet-recent','member1',500,'Task reward','task','completion-recent',datetime('now','-2 days'))").run();
sqlite.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id,created_at) VALUES('wallet-late-review','member1',100,'Task reward','task','completion-late-review',datetime('now','-2 days'))").run();
sqlite.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id,created_at) VALUES('race-prize','member1',1000,'Top prize','link_race','race-2026',datetime('now','-30 days'))").run();
sqlite.prepare("INSERT INTO settings(key,value) VALUES('link_race_paid:race-2026',?)")
 .run(JSON.stringify({settled:1,start:Date.now()-40*86400000,end:Date.now()-30*86400000,rows:[{user_id:'member1',prize:100,prize_lua:1000}]}));

sqlite.prepare(`INSERT INTO withdrawals(id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status,created_at,reviewed_at)
 VALUES('withdraw-old-paid','member1',1000,1000,1,'Test Bank','123456','Member','paid',datetime('now','-10 days'),datetime('now','-2 days'))`).run();
sqlite.prepare(`INSERT INTO withdrawals(id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status,created_at)
 VALUES('withdraw-old-pending','member1',1000,1000,1,'Test Bank','123456','Member','pending',datetime('now','-10 days'))`).run();

sqlite.prepare("INSERT INTO shop_products(id,title,description,link,category,is_active) VALUES('product1','Sản phẩm thử','','https://tiktok.com/view','other',1)").run();
sqlite.prepare(`INSERT INTO shop_orders(id,user_id,product_id,order_reference,status,created_at,updated_at,resolved_at)
 VALUES('shop-old-done','member1','product1','ORDEROLD123','resolved',datetime('now','-10 days'),datetime('now','-9 days'),datetime('now','-9 days'))`).run();
sqlite.prepare(`INSERT INTO shop_orders(id,user_id,product_id,order_reference,status,created_at,updated_at)
 VALUES('shop-old-open','member1','product1','ORDERPEND123','pending',datetime('now','-10 days'),datetime('now','-10 days'))`).run();
sqlite.prepare(`INSERT INTO shop_order_events(id,order_id,actor_id,status,detail,created_at)
 VALUES('event-old-done','shop-old-done','admin1','resolved','old done event',datetime('now','-9 days'))`).run();
sqlite.prepare(`INSERT INTO shop_order_events(id,order_id,actor_id,status,detail,created_at)
 VALUES('event-old-open','shop-old-open','admin1','pending','open event',datetime('now','-9 days'))`).run();

sqlite.prepare(`INSERT INTO card_redemptions
 (id,user_id,carrier,denomination_vnd,amount_lua,rate_snapshot,status,card_payload_encrypted,created_at,delivered_at,updated_at)
 VALUES('card-old-done','member1','Viettel',10000,10000,1,'delivered','encrypted-card-payload',datetime('now','-9 days'),datetime('now','-8 days'),datetime('now','-8 days'))`).run();
sqlite.prepare(`INSERT INTO card_redemptions
 (id,user_id,carrier,denomination_vnd,amount_lua,rate_snapshot,status,created_at,updated_at)
 VALUES('card-old-open','member1','Viettel',10000,10000,1,'pending',datetime('now','-10 days'),datetime('now','-10 days'))`).run();

sqlite.prepare("INSERT INTO shop_requests(id,code,user_id,channel,note,status,created_at,updated_at) VALUES('request-old-done','REQ-OLD','member1','zalo','','ready',datetime('now','-10 days'),datetime('now','-9 days'))").run();
sqlite.prepare("INSERT INTO settings(key,value) VALUES('shop_request_reply:request-old-done','https://tiktok.com/old')").run();
sqlite.prepare("INSERT INTO shop_requests(id,code,user_id,channel,note,status,created_at,updated_at) VALUES('request-old-open','REQ-OPEN','member1','zalo','','pending',datetime('now','-10 days'),datetime('now','-10 days'))").run();
sqlite.prepare("INSERT INTO settings(key,value) VALUES('shop_request_direct:request-old-open','https://tiktok.com/pending')").run();

const request=async(path,cookie=memberCookie)=>worker.fetch(new Request('https://nhiemvu.click'+path,{headers:{Cookie:cookie}}),env);
const historyResponse=await request('/api/history');
assert.equal(historyResponse.status,200);
const history=await historyResponse.json();
assert.deepEqual(history.completions.map(x=>x.id).sort(),['completion-late-review','completion-pending-old','completion-recent']);
assert.deepEqual(history.wallet_entries.map(x=>x.id).sort(),['wallet-late-review','wallet-recent']);
assert.deepEqual(history.withdrawals.map(x=>x.id).sort(),['withdraw-old-paid','withdraw-old-pending']);
const memberOverview=await (await request('/api/member-overview')).json();
assert.equal(memberOverview.total,4,'Lifetime task total remains unchanged after delayed review');
assert.equal(memberOverview.approved,3,'Lifetime approved total remains unchanged after delayed review');

await worker.scheduled({cron:'0 2 * * *'},env);

const compacted=sqlite.prepare("SELECT id,status,reward,evidence,ip,device_code FROM task_completions WHERE id='completion-old'").get();
assert.equal(compacted.status,'approved');
assert.equal(compacted.reward,500);
assert.equal(compacted.evidence,'EVIDENCE_REMOVED_V1');
assert.equal(compacted.ip,'203.0.113.10','Historical IP remains available to Admin');
assert.equal(compacted.device_code,'device-old','Historical device remains available to Admin');
assert.ok(compacted.evidence,'The existing evidence marker records that detail cleanup ran.');
const pending=sqlite.prepare("SELECT evidence FROM task_completions WHERE id='completion-pending-old'").get();
assert.equal(pending.evidence,'pending-proof','Unresolved task evidence is not cleaned');
const attempt=sqlite.prepare("SELECT captcha_a,captcha_b,available_at,expires_at,ip,device_code,consumed_by FROM task_attempts WHERE id='attempt-old'").get();
assert.equal(attempt.captcha_a,8,'Original Link attempt data is retained for Admin');
assert.equal(attempt.captcha_b,9);
assert.equal(attempt.available_at,1);
assert.equal(attempt.expires_at,2);
assert.equal(attempt.ip,'203.0.113.10');
assert.equal(attempt.device_code,'device-old');
assert.equal(attempt.consumed_by,'completion-old');
assert.ok(sqlite.prepare("SELECT key FROM settings WHERE key='link_source_attempt:attempt-old'").get(),'Provider attempt snapshot remains available to Admin');
assert.ok(sqlite.prepare("SELECT id FROM wallet_entries WHERE id='wallet-old'").get(),'Financial ledger is never deleted');
assert.ok(sqlite.prepare("SELECT id FROM withdrawals WHERE id='withdraw-old-paid'").get(),'Admin withdrawal audit row is retained');
assert.ok(sqlite.prepare("SELECT key FROM settings WHERE key='link_race_paid:race-2026'").get(),'Member prize history is retained permanently');
assert.ok(sqlite.prepare("SELECT id FROM wallet_entries WHERE id='race-prize'").get(),'Link race prize ledger is retained permanently');
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM shop_order_events WHERE order_id='shop-old-done'").get().n,1,
 'Admin shop event audit remains permanently available');
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM shop_order_events WHERE order_id='shop-old-open'").get().n,1,
 'Open shop order events remain until the order is resolved');
assert.equal(sqlite.prepare("SELECT card_payload_encrypted FROM card_redemptions WHERE id='card-old-done'").get().card_payload_encrypted,'',
 'Delivered encrypted card details are actually deleted after seven days');
assert.ok(sqlite.prepare("SELECT id FROM shop_orders WHERE id='shop-old-done'").get(),
 'Admin shop order record remains available');
assert.ok(sqlite.prepare("SELECT id FROM shop_requests WHERE id='request-old-done'").get(),
 'Admin shop request record remains available');
assert.ok(sqlite.prepare("SELECT key FROM settings WHERE key='shop_request_reply:request-old-done'").get(),
 'Admin product request reply remains available after member history expires');
assert.ok(sqlite.prepare("SELECT key FROM settings WHERE key='shop_request_direct:request-old-open'").get(),
 'Open product request detail remains available');

const afterCleanupHistory=await (await request('/api/history')).json();
assert.deepEqual(afterCleanupHistory.completions.map(x=>x.id).sort(),['completion-late-review','completion-pending-old','completion-recent']);
const shopOrders=await (await request('/api/shop/orders')).json();
assert.deepEqual(shopOrders.orders.map(x=>x.id),['shop-old-open'],
 'Members keep open orders but no longer see closed order details after seven days');
const cardHistory=await (await request('/api/card-redemptions')).json();
assert.deepEqual(cardHistory.redemptions.map(x=>x.id),['card-old-open'],
 'Members keep pending card requests but old delivered details expire');
const shopHistory=await (await request('/api/shop')).json();
assert.deepEqual(shopHistory.requests.map(x=>x.id),['request-old-open'],
 'Members keep pending product requests but old completed request details expire');

const auditResponse=await request('/api/admin/reward-audit',adminCookie);
assert.equal(auditResponse.status,200);
const audit=await auditResponse.json();
assert.equal(audit.totals.records,3,'Admin audit retains old, recent and recently reviewed approved task credits');
const oldAuditRecord=audit.records.find(x=>x.record_id==='completion-old');
assert.ok(oldAuditRecord,'Admin reward audit still finds the old approved task');
assert.equal(oldAuditRecord.source_id,'source-old',
 'Admin reward audit uses the source snapshot from the original attempt, not a later task setting');
const adminWithdrawals=await (await request('/api/admin/withdrawals',adminCookie)).json();
assert.ok(adminWithdrawals.withdrawals.some(x=>x.id==='withdraw-old-paid'),
 'Admin can still query old paid withdrawal evidence');

const finalOverview=await (await request('/api/member-overview')).json();
assert.equal(finalOverview.total,4,'Lifetime total remains unchanged after cleanup');
assert.equal(finalOverview.approved,3,'Lifetime approved total remains unchanged after cleanup');
console.log('PASS: 7-day member detail cleanup, lifetime totals, Admin partner audit, financial ledger and Link Race prize history.');
