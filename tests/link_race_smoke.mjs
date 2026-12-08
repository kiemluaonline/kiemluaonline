import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { linkRaceAPI } from '../src/link-race.js';
import { adminToggle,memberRaceCard,memberRaceNav,adminRaceCard,adminRaceCatalog } from '../public/link-race-ui.js';

const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
class Stmt{
 constructor(q){this.q=q;this.args=[];}
 bind(...args){this.args=args;return this;}
 async first(){return db.prepare(this.q).get(...this.args)||null;}
 async all(){return {results:db.prepare(this.q).all(...this.args)};}
 async run(){return {meta:{changes:db.prepare(this.q).run(...this.args).changes}};}
}
const env={DB:{prepare:q=>new Stmt(q),async batch(stmts){
 db.exec('BEGIN');try{const result=stmts.map(s=>({meta:{changes:db.prepare(s.q).run(...s.args).changes}}));db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
}}};
let at=Date.parse('2026-01-01T00:00:00+07:00'),serial=0;
function fail(status,message){throw Object.assign(new Error(message),{status});}
const ctx={
 auth:async(req,env,role)=>{const user=db.prepare('SELECT * FROM users WHERE id=?').get(req.headers.get('x-user')||'');if(!user)fail(401,'auth');if(role&&user.role!==role)fail(403,'role');return user;},
 readBody:req=>req.json(),fail,json:data=>({status:200,data}),id:()=>String(++serial),now:()=>at
};
async function call(path,method='GET',body,user='admin'){
 try{return await linkRaceAPI(new Request('https://example.test'+path,{method,headers:{'x-user':user},...(body?{body:JSON.stringify(body)}:{})}),env,ctx);}
 catch(e){if(e.status)return {status:e.status,data:{error:e.message}};throw e;}
}
const user=db.prepare("INSERT INTO users(id,email,name,password_hash,password_salt,role,status,referral_code) VALUES(?,?,?,?,?,?,?,?)");
for(const [id,role,status] of [['admin','admin','active'],['a','member','active'],['b','member','active'],['c','member','active'],['test','member','active'],['blocked','member','suspended']])user.run(id,id+'@example.test','Name '+id,'x','x',role,status,id);
db.prepare("INSERT INTO settings(key,value) VALUES('lua_per_vnd','10') ON CONFLICT(key) DO UPDATE SET value='10'").run();
db.exec("INSERT INTO tasks(id,title,category,reward) VALUES('link','Link','link',100),('other','Other','other',900)");
const admin='/api/admin/link-race',member='/api/link-race';
assert.deepEqual((await call(member,'GET',undefined,'a')).data,{enabled:false});
assert.equal((await call(admin,'GET',undefined,'a')).status,403);
assert.equal((await call(member,'GET',undefined,'unknown')).status,401);
const listPath=member+'?catalog=1',catalogAdmin=admin+'?catalog=1';
assert.deepEqual((await call(listPath,'GET',undefined,'a')).data,{app:true,shopping:true,link:{enabled:false,phase:'off'}});
assert.equal((await call(catalogAdmin,'PUT',{app:'0',shopping:'0'},'a')).status,403);
assert.equal((await call(catalogAdmin,'PUT',{app:'0',shopping:'invalid'})).status,400);
assert.equal((await call(catalogAdmin,'PUT',{app:'0',shopping:'1'})).status,200);
assert.deepEqual((await call(listPath,'GET',undefined,'a')).data,{app:false,shopping:true,link:{enabled:false,phase:'off'}});
const cfg={version:'',enabled:'1',start:'2026-01-02T00:00',end:'2026-01-09T00:00',prizes:'1500,1000,500',excluded:'test@example.test'};
assert.equal((await call(admin,'PUT',{...cfg,end:'2026-01-01T00:00'})).status,400);
assert.equal((await call(admin,'PUT',{...cfg,prizes:'1000,2000'})).status,400);
assert.equal((await call(admin,'PUT',cfg,'a')).status,403);
assert.equal((await call(admin,'PUT',cfg)).status,200);
let view=(await call(admin)).data;
assert.equal(view.phase,'scheduled');assert.equal(view.config.rate,10);
assert.equal((await call(admin,'PUT',{...cfg,version:''})).status,409);
const originalEvent=view.config.id;
assert.equal((await call(admin,'PUT',{...cfg,version:view.version,prizes:'9999,9999'})).status,200);
view=(await call(admin)).data;assert.deepEqual(view.config.prizes,[9999,9999]);assert.equal(view.config.id,originalEvent);
assert.equal((await call(admin,'PUT',{...cfg,version:view.version,enabled:'0'})).status,200);
view=(await call(admin)).data;assert.equal(view.config.published,true);assert.equal(view.config.enabled,false);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1'})).status,200);
view=(await call(admin)).data;assert.deepEqual(view.config.prizes,[1500,1000,500]);
assert.equal((await call(admin+'/settle','POST',{version:view.version,preview:view.preview})).status,409);
const insert=db.prepare('INSERT INTO task_completions(id,user_id,task_id,period_key,status,reward,created_at) VALUES(?,?,?,?,?,?,?)');
const credit=db.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id,created_at) VALUES(?,?,?,?,?,?,?)");
let n=0;
function completion(uid,stamp,{status='approved',task='link',paid=true,approval=stamp}={}){
 const k='c'+(++n);insert.run(k,uid,task,k,status,100,stamp);
 if(paid)credit.run('w'+k,uid,100,'task','task',k,approval);
}
completion('a','2026-01-02 00:00:00');
completion('a','2026-01-03 00:00:00');
completion('b','2026-01-02 00:00:00');
completion('b','2026-01-04 00:00:00');
completion('c','2026-01-05 00:00:00');
for(const uid of ['test','blocked','admin'])for(let i=0;i<5;i++)completion(uid,'2026-01-03 00:00:00');
completion('b','2026-01-02 00:00:00',{status:'pending'});
completion('b','2026-01-02 00:00:00',{status:'rejected'});
completion('b','2026-01-02 00:00:00',{paid:false});
completion('b','2026-01-02 00:00:00',{task:'other'});
completion('b','2026-01-01 16:59:59');
completion('b','2026-01-08 17:00:00');
credit.run('refund','b',100000,'refund','withdraw_refund','refund','2026-01-03 00:00:00');
at=Date.parse('2026-01-06T00:00:00+07:00');
view=(await call(admin)).data;
assert.equal(view.phase,'running');
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'0',start:'2026-01-03T00:00'})).status,409);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1',prizes:'1000,500'})).status,409);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1',end:'2026-01-08T00:00'})).status,409);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1',excluded:'a@example.test'})).status,409);
assert.deepEqual(view.rows.map(r=>[r.user_id,r.n,r.prize,r.prize_lua]),[['a',2,1500,15000],['b',2,1000,10000],['c',1,500,5000]]);
const publicView=(await call(member,'GET',undefined,'b')).data;
assert.equal(publicView.mine,2);assert.equal(publicView.rows[1].self,true);
assert.equal(publicView.rows[0].name,'Name a');assert.equal(publicView.rows[1].name,'Name b');
assert.ok(!JSON.stringify(publicView).includes('@example.test'));
assert.ok(!JSON.stringify(publicView).includes('user_id'));
const esc=v=>String(v??'').replace(/[&<>"']/g,'_'),fmt=v=>String(v);
const html=memberRaceCard(publicView,{esc,fmt});
assert.equal((html.match(/class="tl-race-row /g)||[]).length,10);
assert.equal((html.match(/Chưa có thành viên/g)||[]).length,7);
assert.equal((html.match(/class="tl-race-prize"/g)||[]).length,3);
assert.deepEqual(publicView.history,[]);
assert.match(html,/Chưa có lịch sử trao thưởng/);
assert.doesNotMatch(html,/data-go="race-link"|Cập nhật bảng xếp hạng|data-go="tasks"/);
const catalog=(await call(listPath,'GET',undefined,'b')).data;
const list=memberRaceNav(catalog,{esc,view:'race-link'});
assert.match(list,/data-go="race-link" class="active" aria-current="page"/);assert.match(list,/data-go="race-shopping"/);assert.match(list,/Đua Top Mua Sắm/);assert.doesNotMatch(list,/Đua Top App|1500|1000|500|data-race-target/);
assert.match(memberRaceNav({app:true,shopping:false,link:{enabled:false}},{esc,view:'race-app'}),/data-go="race-app" class="active"/);
assert.doesNotMatch(memberRaceNav({app:false,shopping:false,link:{enabled:false}},{esc}),/data-go=/);
assert.match(adminRaceCatalog(view.catalog,{esc}),/data-form="race-catalog-save"/);
const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const tasksCode=client.slice(client.indexOf('async function tasks(){'),client.indexOf('async function racePage(){'));
assert.doesNotMatch(tasksCode,/link-race|memberRaceCard|Đua Top/);
assert.match(client,/case 'race':return racePage\(\)/);assert.match(client,/case 'race-link':return raceLinkPage\(\)/);
const sidebar=client.slice(client.indexOf('function renderSidebarNav('),client.indexOf('function setTaskNavOpen('));
const render=new Function('state','esc',sidebar+'\nreturn renderSidebarNav;')({view:'race-link'},esc);
const navHtml=render([['race','🏆','Đua Top']],{role:'member'});
assert.match(navHtml,/data-action="toggle-race-nav" aria-expanded="true" aria-controls="race-nav-children"/);
assert.doesNotMatch(navHtml,/data-go="race"/);
const racePageCode=client.slice(client.indexOf('async function racePage(){'),client.indexOf('async function referrals(){'));
assert.doesNotMatch(racePageCode,/memberRaceNav|data-go="race"/);
assert.match(racePageCode,/return race\.enabled\?memberRaceCard/);
assert.match(client,/if\(view==='race-link'\)\{startRaceClock\(root\);startRaceAutoRefresh\(root,html,current\);\}/);
// Test the real polling helper without network, clock or browser dependencies.
{
 const code=client.slice(client.indexOf('let raceAutoRefreshStop='),client.indexOf('let navigationSequence='));
 const handlers=new Map(),timers=new Map(),calls=[];
 let id=0,connected=true,writes=0,clocks=0,authNavigation=0,fetches=0;
 const doc={hidden:false,addEventListener:(n,f)=>handlers.set(n,f),removeEventListener:(n,f)=>{if(handlers.get(n)===f)handlers.delete(n);}};
 let historyDetails=[{dataset:{raceHistory:'old'},open:true},{dataset:{raceHistory:'closed'},open:false}];
 const root={isConnected:true,querySelectorAll(sel){return historyDetails.filter(el=>!sel.endsWith('[open]')||el.open);},set innerHTML(v){writes++;calls.push(v);historyDetails=historyDetails.map(el=>({...el,open:false}));}};
 let request=null;
 const load=()=>{fetches++;return new Promise((resolve,reject)=>{request={resolve,reject};});};
 const helpers=new Function('document','setInterval','clearInterval','raceLinkPage','startRaceClock','navigate',code+'\nreturn {startRaceAutoRefresh,stopRaceAutoRefresh};')(
  doc,(fn,ms)=>{assert.equal(ms,60000);timers.set(++id,fn);return id;},key=>timers.delete(key),load,()=>clocks++,async()=>{authNavigation++;});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 helpers.startRaceAutoRefresh(root,'initial',()=>connected);
 const tick=()=>[...timers.values()][0]();
 tick();tick();assert.equal(fetches,1);request.resolve('initial');await flush();assert.equal(writes,0);
 tick();request.resolve('changed');await flush();assert.equal(writes,1);assert.equal(clocks,1);assert.deepEqual(calls,['changed']);assert.equal(historyDetails[0].open,true);assert.equal(historyDetails[1].open,false);
 doc.hidden=true;tick();assert.equal(fetches,2);
 doc.hidden=false;handlers.get('visibilitychange')();assert.equal(fetches,3);request.reject(new Error('offline'));await flush();assert.equal(writes,1);
 tick();connected=false;request.resolve('stale');await flush();assert.equal(writes,1);
 tick();assert.equal(timers.size,0);assert.equal(handlers.size,0);
 connected=true;helpers.startRaceAutoRefresh(root,'changed',()=>connected);
 tick();helpers.stopRaceAutoRefresh();request.resolve('old account');await flush();assert.equal(writes,1);assert.equal(timers.size,0);
 helpers.startRaceAutoRefresh(root,'changed',()=>connected);tick();request.reject(Object.assign(new Error('auth'),{status:401}));await flush();assert.equal(authNavigation,1);assert.equal(timers.size,0);
}
assert.match(html,/1500đ/);assert.match(html,/2 nhiệm vụ/);assert.match(html,/Name b/);assert.doesNotMatch(html,/3000đ|Tổng giải thưởng|@example.test/);
assert.doesNotMatch(adminRaceCard(view,{esc,fmt}),/3000đ|Ngân sách tối đa/);
const toggle=adminToggle('x','Label','1',esc);
assert.match(toggle,/type="hidden" name="x" value="0"/);assert.match(toggle,/role="switch" name="x" value="1" checked/);
assert.match(adminToggle('x','Label','0',esc,'Bật','Tắt',false),/disabled/);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'0'})).status,200);
assert.deepEqual((await call(member,'GET',undefined,'a')).data,{enabled:false});
view=(await call(admin)).data;
assert.equal(view.rows.length,3);
assert.equal((await call(listPath,'GET',undefined,'a')).data.link.enabled,false);assert.doesNotMatch(memberRaceNav((await call(listPath,'GET',undefined,'a')).data,{esc}),/Đua Top Link/);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1'})).status,200);
view=(await call(admin)).data;
const pauseBalance=db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n;
assert.match(adminRaceCard(view,{esc,fmt}),/Tạm dừng Đua Top/);
assert.equal((await call(admin,'PUT',{version:view.version,pause_action:'pause'},'a')).status,403);
assert.equal((await call(admin,'PUT',{version:view.version,pause_action:'pause'})).status,200);
view=(await call(admin)).data;assert.equal(view.phase,'paused');assert.equal(view.config.id,originalEvent);
assert.equal(db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n,pauseBalance);
assert.match(adminRaceCard(view,{esc,fmt}),/Tiếp tục Đua Top/);
assert.equal((await call(listPath,'GET',undefined,'a')).data.link.phase,'paused');
assert.doesNotMatch(memberRaceCard((await call(member,'GET',undefined,'a')).data,{esc,fmt}),/data-race-target/);
assert.equal((await call(admin,'PUT',{version:view.version,pause_action:'pause'})).status,409);
completion('b','2026-01-05 17:00:00');
completion('b','2026-01-06 10:00:00',{status:'pending',paid:false});
view=(await call(admin)).data;assert.equal(view.rows.find(r=>r.user_id==='b').n,2);assert.equal(view.pending,1);
at=Date.parse('2026-01-07T00:00:00+07:00');
assert.equal((await call(admin,'PUT',{version:view.version,pause_action:'resume'})).status,200);
view=(await call(admin)).data;assert.equal(view.phase,'running');assert.equal(view.rows.find(r=>r.user_id==='b').n,2);
assert.equal(view.pending,1);
db.prepare("UPDATE settings SET value='20' WHERE key='lua_per_vnd'").run();
at=Date.parse('2026-01-09T00:00:00+07:00');
view=(await call(admin)).data;
assert.equal(view.phase,'ended');assert.equal(view.config.rate,10);assert.equal(view.pending,1);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'1',end:'2026-01-10T00:00'})).status,409);
assert.equal((await call(admin+'/settle','POST',{version:view.version,preview:view.preview})).status,409);
db.prepare("UPDATE task_completions SET status='rejected' WHERE status='pending'").run();
completion('b','2026-01-08 16:59:59',{approval:'2026-01-08 17:00:00'});
view=(await call(admin)).data;
assert.equal(view.pending,0);assert.equal(view.rows[0].user_id,'b');assert.equal(view.rows[0].n,3);
assert.equal((await call(admin+'/settle','POST',{version:view.version,preview:'[]'})).status,409);
assert.equal((await call(admin+'/settle','POST',{version:view.version,preview:view.preview},'a')).status,403);
const before=db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n;
const result=await call(admin+'/settle','POST',{version:view.version,preview:view.preview});
assert.deepEqual(result.data,{ok:true,awarded:3,total:30000,total_vnd:3000});
assert.equal(db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n,before+30000);
assert.equal(db.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='link_race'").get().n,3);
assert.equal(db.prepare("SELECT amount FROM wallet_entries WHERE reference_type='link_race' AND user_id='b'").get().amount,15000);
assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'link_race_paid:%'").get().n,1);
assert.equal((await call(admin+'/settle','POST',{version:view.version,preview:view.preview})).status,409);
assert.equal(db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n,before+30000);
view=(await call(admin)).data;
assert.equal(view.phase,'settled');
const paid=(await call(member,'GET',undefined,'b')).data;
assert.equal(paid.history.length,1);assert.equal(paid.history[0].rows[0].name,'N*** b***');
assert.equal(paid.rows[0].name,'N*** b***');
assert.equal(paid.history[0].settled_at,view.config.settled_at);
assert.equal(view.history[0].rows[0].name,'Name b');
assert.doesNotMatch(JSON.stringify(paid),/Name b/);
assert.match(memberRaceCard(paid,{esc,fmt}),/data-race-history="[^"]+" open/);
assert.match(memberRaceCard(paid,{esc,fmt}),/Trao thưởng:/);
assert.match(adminRaceCard(view,{esc,fmt}),/Name b/);
assert.equal(paid.history[0].rows[0].prize,1500);
assert.equal(paid.history[0].rows[0].self,true);
assert.ok(!JSON.stringify(paid.history).includes('@example.test'));
assert.ok(!JSON.stringify(paid.history).includes('user_id'));
assert.ok(!JSON.stringify(paid.history).includes('excluded'));
assert.match(memberRaceCard(paid,{esc,fmt}),/data-race-history=/);
assert.match(memberRaceCard(paid,{esc,fmt}),/Đã trao thưởng/);
assert.equal((await call(admin,'PUT',{version:view.version,cancel_event:'1',confirm_cancel:'1'})).status,409);
assert.equal((await call(admin,'PUT',{version:view.version,enabled:'0'})).status,200);
view=(await call(admin)).data;
assert.equal((await call(admin,'PUT',{...cfg,version:view.version,new_event:'1',start:'2026-01-10T00:00',end:'2026-01-17T00:00'})).status,200);
let next=(await call(admin)).data;assert.equal(next.config.rate,20);
assert.deepEqual((await call(member,'GET',undefined,'b')).data.history,paid.history);
at=Date.parse('2026-01-11T00:00:00+07:00');
assert.equal((await call(admin,'PUT',{version:next.version,enabled:'0',end:'2026-01-18T00:00',prizes:'2000,1500,500,100'})).status,200);
next=(await call(admin)).data;assert.equal(next.config.id!==originalEvent,true);assert.equal(next.config.enabled,false);assert.deepEqual(next.config.prizes,[2000,1500,500,100]);
assert.equal(next.config.end,Date.parse('2026-01-18T00:00+07:00'));assert.equal(next.config.rate,20);
assert.match(adminRaceCard(next,{esc,fmt}),/Xóa kỳ Đua Top/);
const balanceBeforeCancel=db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n;
const tasksBeforeCancel=db.prepare("SELECT COUNT(*) n FROM task_completions").get().n;
const cancel={version:next.version,cancel_event:'1',confirm_cancel:'1'};
assert.equal((await call(admin,'PUT',cancel,'a')).status,403);
assert.equal((await call(admin,'PUT',{...cancel,confirm_cancel:'0'})).status,409);
assert.equal((await call(admin,'PUT',{...cancel,version:'stale'})).status,409);
assert.equal((await call(admin,'PUT',cancel)).status,200);
assert.equal((await call(admin)).data.config,null);
assert.equal((await call(member,'GET',undefined,'a')).data.enabled,false);
assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'link_race_cancelled:%'").get().n,1);
assert.equal(db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n,balanceBeforeCancel);
assert.equal(db.prepare("SELECT COUNT(*) n FROM task_completions").get().n,tasksBeforeCancel);
assert.equal((await call(admin,'PUT',cancel)).status,409);
assert.equal((await call(admin,'PUT',{...cfg,version:'',enabled:'0',start:'2026-01-12T00:00',end:'2026-01-19T00:00',prizes:'500,300,200'})).status,200);
assert.deepEqual((await call(admin)).data.config.prizes,[500,300,200]);
assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'link_race_paid:%'").get().n,1);
console.log('PASS: Link-only approved counts, boundaries, test exclusions, public display names, protected running prizes, Admin gates, atomic one-time settlement and archive.');

// A fresh event counts actual credited OFFERWALL and direct Link together.
// Existing paid snapshots must not be recomputed.
{
 const draft=(await call(admin)).data;
 assert.equal((await call(admin,'PUT',{version:draft.version,enabled:'1'})).status,200);
 at=Date.parse('2026-01-13T00:00:00+07:00');
 const stamp='2026-01-12 00:00:00';
 const save=db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
 function partner(k,uid,time=stamp,{status=1,test=0,paid=true,amount=350,creditAmount=amount,reversed=false}={}){
  save.run('pubcrypto_tx:'+k,JSON.stringify({user:uid,test,status,amount,at:Date.parse(time.replace(' ','T')+'Z'),name:'Offerwall test fixture'}));
  if(paid&&creditAmount!==0)credit.run('pcw-'+k,uid,creditAmount,'partner','pubcrypto_task',k,time);
  if(reversed)credit.run('pcr-'+k,uid,-creditAmount,'reversal','pubcrypto_chargeback',k,time);
 }
 completion('a',stamp);
 // A native ID and a provider ID can be equal without collapsing two real tasks.
 partner('c'+n,'a');
 partner('ok-b','b');
 partner('second-b','b');
 partner('third-b','b');
 partner('pending-b','b',stamp,{status:0,paid:false});
 partner('rejected-b','b',stamp,{status:2,reversed:true});
 partner('unpaid-b','b',stamp,{paid:false});
 partner('wrong-credit-b','b',stamp,{creditAmount:100});
 partner('reversed-b','b',stamp,{reversed:true});
 partner('zero-b','b',stamp,{amount:0});
 partner('test-b','b',stamp,{test:1});
 partner('excluded','test');
 partner('blocked','blocked');
 partner('admin','admin');
 partner('before','b','2026-01-11 16:59:59');
 partner('start','c','2026-01-11 17:00:00');
 partner('after','b','2026-01-18 17:00:00');
 let combined=(await call(admin)).data;
 assert.deepEqual(combined.rows.map(r=>[r.user_id,r.n]),[['b',3],['a',2],['c',1]]);
 assert.equal(combined.pending,1);
 assert.deepEqual((await call(member,'GET',undefined,'b')).data.history,paid.history);
 const beforeRaceRead=db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n;
 await call(member,'GET',undefined,'a');await call(admin);
 assert.equal(db.prepare("SELECT SUM(amount) n FROM wallet_entries").get().n,beforeRaceRead);
 assert.equal((await call(admin,'PUT',{version:combined.version,pause_action:'pause'})).status,200);
 partner('paused-b','b','2026-01-12 17:00:00');
 partner('paused-pending','b','2026-01-12 17:00:01',{status:0,paid:false});
 at=Date.parse('2026-01-14T00:00:00+07:00');
 combined=(await call(admin)).data;
 assert.equal(combined.rows[0].n,3);assert.equal(combined.pending,1);
 assert.equal((await call(admin,'PUT',{version:combined.version,pause_action:'resume'})).status,200);
 partner('resumed-b','b','2026-01-13 17:00:00');
 at=Date.parse('2026-01-19T00:00:00+07:00');
 combined=(await call(admin)).data;
 assert.equal(combined.rows[0].n,4);assert.equal(combined.pending,1);
 assert.equal((await call(admin+'/settle','POST',{version:combined.version,preview:combined.preview})).status,409);
 // A delayed approval uses the original submission timestamp, not approval time.
 const entry=JSON.parse(db.prepare("SELECT value FROM settings WHERE key='pubcrypto_tx:pending-b'").get().value);
 save.run('pubcrypto_tx:pending-b',JSON.stringify({...entry,status:1,reconciled_at:at}));
 credit.run('pcw-pending-b','b',350,'partner','pubcrypto_task','pending-b','2026-01-19 00:00:00');
 const stale=combined;
 combined=(await call(admin)).data;
 assert.equal(combined.pending,0);assert.equal(combined.rows[0].n,5);
 assert.equal((await call(admin+'/settle','POST',{version:stale.version,preview:stale.preview})).status,409);
 assert.equal((await call(admin+'/settle','POST',{version:combined.version,preview:combined.preview})).status,200);
 const settled=(await call(admin)).data;
 assert.equal(settled.rows[0].n,5);
 assert.deepEqual((await call(member,'GET',undefined,'b')).data.history[1],paid.history[0]);
}
console.log('PASS: combined direct and OFFERWALL race, no duplicates, pending and reversal checks, boundaries, pause and late settlement.');
