import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pubcryptoLive,pubcryptoPostback,pubcryptoEnabled,pubcryptoMemberHistory,mergeMemberTaskHistory,PUBCRYPTO_REVIEW_SQL} from '../src/pubcrypto-live.js';
const sql=new DatabaseSync(':memory:');
sql.exec("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE wallet_entries(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount!=0),reason TEXT,reference_type TEXT,reference_id TEXT,UNIQUE(user_id,reference_type,reference_id));");
const db={prepare(q){return {bind(...a){return {first:async()=>sql.prepare(q).get(...a),all:async()=>({results:sql.prepare(q).all(...a)}),run:async()=>({meta:{changes:Number(sql.prepare(q).run(...a).changes)}}),sync:()=>sql.prepare(q).run(...a)}}}},async batch(xs){sql.exec('BEGIN');try{const r=xs.map(x=>x.sync());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const env={DB:db,PUBCRYPTO_API_KEY:'pub_fixture_very_secret',PUBCRYPTO_SITE_KEY:'site_fixture',PUBCRYPTO_FORWARD_SECRET:'fixture_forward'};
sql.prepare('INSERT INTO settings VALUES(?,?)').run('pubcrypto_draft_selection','["12"]');
let role='admin',subject='',amount='200',available=true,remaining=1,cooldown=0,clock=1000;
const req=(p,m='GET')=>new Request('https://nhiemvu.click'+p,{method:m});
const deps={auth:async(r,e,want)=>{assert.equal(want,role);return {id:role==='admin'?'admin1':'member1'}},fail:(status,message)=>{throw Object.assign(Error(message),{status})},json:x=>x,now:()=>clock,readBody:async()=>({}),fetcher:async(raw,opt)=>{const u=new URL(raw);assert.equal(opt.headers.Authorization,'Bearer '+env.PUBCRYPTO_API_KEY);subject=u.searchParams.get('sub_id');return Response.json({site:{site_key:env.PUBCRYPTO_SITE_KEY},currency_name:'Lúa',tasks:[{id:11,task_name:'Test',member_reward:'0',available:true,remaining_in_cycle:1,link_dotask:'https://pub.cryptolinkforearn.com/link-task/direct/#token=owd_testfixture'},{id:12,task_name:'Link example',member_reward:amount,available,remaining_in_cycle:remaining,cooldown_remaining:cooldown,total_max:2,used_in_cycle:remaining===0?2:1,link_dotask:'https://pub.cryptolinkforearn.com/link-task/direct/#token=owd_livefixture'}]});}};
const md5=async s=>createHash('md5').update(s).digest('hex');
const config='/api/admin/pubcrypto/config',start='/api/pubcrypto/start';
const cfg=await pubcryptoLive(req(config),env,deps);assert.equal(cfg.enabled,false);assert.match(cfg.postback_url,/\/[a-f0-9]{64}$/);assert.match(cfg.auto_postback_url,/\/v2\/[a-f0-9]{64}$/);assert.notEqual(cfg.auto_postback_url.split('/').at(-1),cfg.postback_url.split('/').at(-1));assert.equal(cfg.auto_connected,false);
assert.equal(await pubcryptoEnabled(env),false);
await assert.rejects(pubcryptoLive(req(config,'POST'),env,{...deps,readBody:async()=>({enabled:'1',confirm:'OPEN_VERIFIED'})}),/xác nhận/);
await pubcryptoLive(req(config,'POST'),env,{...deps,readBody:async()=>({enabled:'1',confirm:'OPEN_PILOT'})});assert.equal(await pubcryptoEnabled(env),true);
assert.equal((await pubcryptoLive(req(config),env,deps)).verified,false);
const t=await pubcryptoLive(req('/api/admin/pubcrypto/test','POST'),env,deps);assert.equal(t.reward,0);
const testSubject=subject;
async function cb(sub,trans,reward,status,url=cfg.postback_url,signature=null){
 const form=new URLSearchParams({subId:sub,transId:trans,reward_pb:reward,reward_name:'Lúa',status:String(status),signature:signature??await md5(sub+trans+reward+env.PUBCRYPTO_FORWARD_SECRET),offer_name:'Fixture'});
 return pubcryptoPostback(new Request(url,{method:'POST',body:form}),env,{...deps,md5});
}
const balance=()=>sql.prepare('SELECT COALESCE(SUM(amount),0) n FROM wallet_entries').get().n;
// PubCrypto dashboard's signed connectivity probe is acknowledged without
// creating a user transaction, settlement record, or wallet entry.
assert.equal(await (await cb('test_member_1','TEST-fcd24ee6ba5b7d02','2000.00',1,cfg.auto_postback_url)).text(),'ok');
assert.equal(balance(),0);
assert.equal((await pubcryptoLive(req(config),env,deps)).auto_connected,false);
await assert.rejects(cb('test_member_1','TEST-fcd24ee6ba5b7d02','2000.00',1,cfg.auto_postback_url,'0'.repeat(32)),/Invalid signature/);
await assert.rejects(cb('test_member_1','BAD','2000.00',1,cfg.auto_postback_url),/Invalid fields/);
await assert.rejects(cb(testSubject,'T','0',1,'https://nhiemvu.click/api/postback/pubcrypto'),/Invalid callback/);
await assert.rejects(cb(testSubject,'T','0',1,cfg.postback_url,'0'.repeat(32)),/Invalid signature/);
await assert.rejects(cb(testSubject,'T','200',1),/Unknown subject/);
assert.equal(await (await cb(testSubject,'T','0',0)).text(),'ok');assert.equal((await pubcryptoLive(req(config),env,deps)).verified,false);
assert.equal(await (await cb(testSubject,'T','0.00',1)).text(),'ok');assert.equal((await pubcryptoLive(req(config),env,deps)).verified,true);assert.equal(balance(),0);
assert.equal(await pubcryptoEnabled(env),true);
role='member';
const l=await pubcryptoLive(req('/api/pubcrypto/list'),env,deps);assert.deepEqual(l.tasks.map(t=>t.id),['12']);assert.doesNotMatch(JSON.stringify(l),/owd_|pub_fixture|site_fixture/);
const liveSubject=subject;assert.notEqual(liveSubject,testSubject);
remaining=0;await assert.rejects(pubcryptoLive(req(start,'POST'),env,{...deps,readBody:async()=>({id:'12'})}),/Đã hết lượt/);
remaining=1;cooldown=20;await assert.rejects(pubcryptoLive(req(start,'POST'),env,{...deps,readBody:async()=>({id:'12'})}),/đợi 20 giây/);cooldown=0;
remaining=null;assert.equal((await pubcryptoLive(req('/api/pubcrypto/list'),env,deps)).tasks[0].remaining,null);remaining=1;
await assert.rejects(cb(liveSubject,'UNISSUED','200',1),/Unknown subject/);
await assert.rejects(pubcryptoLive(req(start,'POST'),env,{...deps,readBody:async()=>({id:'11'})}),/không còn lượt/);
await assert.rejects(pubcryptoLive(req(start,'POST'),env,{...deps,readBody:async()=>({id:'12',expected_reward:199})}),/Mức thưởng đã thay đổi/);
const issued=await pubcryptoLive(req(start,'POST'),env,{...deps,readBody:async()=>({id:'12',expected_reward:200})});assert.match(issued.url,/owd_livefixture/);
await assert.rejects(cb(liveSubject,'WRONG','201',1),/Reward not issued/);
await cb(liveSubject,'A','200',0);assert.equal(balance(),0);
await cb(liveSubject,'A','200.00',1);await cb(liveSubject,'A','200',1);await cb(liveSubject,'A','200',0);assert.equal(balance(),0);
const reconcile=(id,status,confirm='PROVIDER_DASHBOARD_VERIFIED')=>pubcryptoLive(req('/api/admin/pubcrypto/reconcile','POST'),env,{...deps,readBody:async()=>({id,status,confirm})});
await assert.rejects(reconcile('A',1),/Expected values/);
role='admin';
const list=await pubcryptoLive(req('/api/admin/pubcrypto/transactions'),env,deps);
assert.equal(list.transactions.find(x=>x.id==='A').reported_status,1);
assert.equal(list.transactions.find(x=>x.id==='A').status,0);
assert.ok(!list.transactions.some(x=>x.id==='T'));
await assert.rejects(reconcile('A',1,'wrong'),/Cần xác nhận/);
const pendingHistory=await pubcryptoMemberHistory(env,'member1');assert.equal(pendingHistory.length,1);assert.equal(pendingHistory[0].status,'pending');assert.equal(balance(),0);
assert.deepEqual(await pubcryptoMemberHistory(env,'admin1'),[]);assert.deepEqual(await pubcryptoMemberHistory(env,'other'),[]);
await reconcile('A',1);await reconcile('A',1);assert.equal(balance(),200);
assert.equal((await pubcryptoMemberHistory(env,'member1'))[0].status,'approved');
await assert.rejects(cb(testSubject,'A','0',1),/Conflicting transaction/);
await cb(liveSubject,'A','200',2);await cb(liveSubject,'A','200',2);await cb(liveSubject,'A','200',1);assert.equal(balance(),200);
await reconcile('A',2);await reconcile('A',2);assert.equal(balance(),0);
await cb(liveSubject,'B','200',2);await cb(liveSubject,'B','200',1);assert.equal(balance(),0);
await assert.rejects(reconcile('B',1),/Trạng thái/);
await reconcile('B',2);assert.equal(balance(),0);
await pubcryptoLive(req(config,'POST'),env,{...deps,readBody:async()=>({enabled:'0'})});
role='member';assert.equal((await pubcryptoLive(req('/api/pubcrypto/list'),env,deps)).enabled,false);
await cb(liveSubject,'C','200',1);assert.equal(balance(),0);
role='admin';await reconcile('C',1);assert.equal(balance(),200);
assert.equal(await pubcryptoEnabled({...env,PUBCRYPTO_API_KEY:'pub_changed'}),false);
const before=balance(),history=await pubcryptoMemberHistory({DB:db},'member1');
assert.equal(history.length,3);assert.equal(history.find(x=>x.id==='pubcrypto:A').status,'rejected');assert.equal(history.find(x=>x.id==='pubcrypto:C').status,'approved');
const merged=mergeMemberTaskHistory([{id:'native',created_at:'2026-12-07 12:00:00'}],history);
assert.equal(merged[0].id,'native');assert.equal(new Set(merged.map(x=>x.id)).size,4);
assert.equal(balance(),before);
const projected=sql.prepare(`SELECT * FROM (${PUBCRYPTO_REVIEW_SQL}) WHERE user_id=?`).all('member1');assert.equal(projected.length,3);assert.equal(projected.find(x=>x.trans_id==='C').status,'approved');assert.equal(projected.find(x=>x.trans_id==='C').id,'pubcrypto:C');assert.equal(projected.find(x=>x.trans_id==='A').status,'rejected');
// Automatic callbacks use the new independent private URL. Old reports are never backfilled.
const auto=(id,status,reward='200',sub=liveSubject)=>cb(sub,id,reward,status,cfg.auto_postback_url);
await assert.rejects(cb(liveSubject,'X','200',1,cfg.auto_postback_url,'0'.repeat(32)),/Invalid signature/);
await assert.rejects(cb(liveSubject,'X','200',1,cfg.auto_postback_url.replace(/[^/]+$/,cfg.postback_url.split('/').at(-1))),/Invalid callback/);
await assert.rejects(auto('X',1,'201'),/Reward not issued/);
await cb(liveSubject,'LEGACY','200',1);assert.equal(balance(),before);
await auto('AUTO',0);assert.equal(balance(),before);assert.equal((await pubcryptoMemberHistory(env,'member1')).find(x=>x.id==='pubcrypto:AUTO').status,'pending');
await Promise.all([auto('AUTO',1),auto('AUTO',1)]);assert.equal(balance(),before+200);
assert.equal((await pubcryptoMemberHistory(env,'member1')).find(x=>x.id==='pubcrypto:AUTO').status,'approved');
assert.equal(sql.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_id='AUTO'").get().n,1);
await cb(liveSubject,'AUTO','200',2);assert.equal(balance(),before+200);
assert.equal(JSON.parse(sql.prepare("SELECT value FROM settings WHERE key='pubcrypto_tx:AUTO'").get().value).reported_status,1);
await auto('AUTO',0);assert.equal(balance(),before+200);
await Promise.all([auto('AUTO',2),auto('AUTO',2)]);assert.equal(balance(),before);await auto('AUTO',1);assert.equal(balance(),before);
assert.equal((await pubcryptoMemberHistory(env,'member1')).find(x=>x.id==='pubcrypto:AUTO').status,'rejected');
await auto('REJECT',2);await auto('REJECT',1);assert.equal(balance(),before);
assert.equal(sql.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_id='REJECT'").get().n,0);
await auto('DIRECT',1);assert.equal(balance(),before+200);await reconcile('DIRECT',1);assert.equal(balance(),before+200);
await auto('LEGACY',1);assert.equal(balance(),before+400);await auto('LEGACY',2);assert.equal(balance(),before+200);
await auto('TESTNEW',1,'0',testSubject);assert.equal(balance(),before+200);
assert.equal((await pubcryptoLive(req(config),env,deps)).auto_connected,true);
assert.equal((await pubcryptoMemberHistory(env,'member1')).some(x=>x.id==='pubcrypto:TESTNEW'),false);
// Manual pending review reuses existing atomic ledger and final-rejection rules.
const manualPending=(id,status)=>pubcryptoLive(req('/api/admin/pubcrypto/reconcile','POST'),env,{...deps,readBody:async()=>({id,status,confirm:'PROVIDER_DASHBOARD_VERIFIED',manual_pending:true})});
const manualBase=balance();
await auto('MANUAL_PENDING_APPROVE',0);
await assert.rejects(reconcile('MANUAL_PENDING_APPROVE',1),/Trạng thái/);
role='member';await assert.rejects(manualPending('MANUAL_PENDING_APPROVE',1),/Expected values/);role='admin';
await Promise.all([manualPending('MANUAL_PENDING_APPROVE',1),manualPending('MANUAL_PENDING_APPROVE',1)]);
assert.equal(balance(),manualBase+200);
let manualRow=(await pubcryptoMemberHistory(env,'member1')).find(x=>x.id==='pubcrypto:MANUAL_PENDING_APPROVE');
assert.equal(manualRow.status,'approved');
assert.equal(JSON.parse(sql.prepare("SELECT value FROM settings WHERE key='pubcrypto_tx:MANUAL_PENDING_APPROVE'").get().value).reported_status,0);
await auto('MANUAL_PENDING_APPROVE',1);assert.equal(balance(),manualBase+200);
await auto('MANUAL_PENDING_APPROVE',2);assert.equal(balance(),manualBase);
await auto('MANUAL_PENDING_REJECT',0);await manualPending('MANUAL_PENDING_REJECT',2);await manualPending('MANUAL_PENDING_REJECT',2);
assert.equal(balance(),manualBase);
await auto('MANUAL_PENDING_REJECT',1);assert.equal(balance(),manualBase);
assert.equal((await pubcryptoMemberHistory(env,'member1')).find(x=>x.id==='pubcrypto:MANUAL_PENDING_REJECT').status,'rejected');
await auto('MANUAL_PENDING_RACE',0);await auto('MANUAL_PENDING_RACE',1);
await assert.rejects(manualPending('MANUAL_PENDING_RACE',2),/Trạng thái/);
await auto('MANUAL_PENDING_RACE',2);assert.equal(balance(),manualBase);
const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
assert.match(client,/data-manual-pending="1">Duyệt thủ công/);
assert.match(client,/data-manual-pending="1">Từ chối/);

const cardCode=client.slice(client.indexOf('function renderMemberTaskCard('),client.indexOf('async function tasks(){'));
const ui=new Function('esc','fmt','chip',cardCode+'\nreturn {renderMemberTaskCard,partnerLinkCard,compareMemberTasks,availableLinkTaskLabel};')(String,String,String);
assert.equal(l.tasks[0].total,2);assert.equal(l.tasks[0].used,1);
const card=ui.renderMemberTaskCard(ui.partnerLinkCard(l.tasks[0]));
assert.match(card,/task-card-link-premium/);assert.match(card,/Còn 1\/2 lượt/);assert.match(card,/data-action="start-task" data-id="pubcrypto:12"/);assert.match(card,/width:50%/);
assert.match(card,/task-card-offerwall-label">OFFERWALL</);
assert.doesNotMatch(card,/task-card-modern-description|Làm theo hướng dẫn\. Lúa chờ xác minh/);
const direct={id:'native',category:'link',title:'Direct',reward:100,description:'90s',link_24h_limit:2,link_24h_count:0};
assert.doesNotMatch(ui.renderMemberTaskCard(direct),/OFFERWALL/);
assert.deepEqual([ui.partnerLinkCard({...l.tasks[0],id:'p-high',reward:2400}),direct,{...direct,id:'native-high',reward:600},ui.partnerLinkCard({...l.tasks[0],id:'p-low',reward:200})].sort(ui.compareMemberTasks).map(x=>x.id),['native-high','native','pubcrypto:p-high','pubcrypto:p-low']);
assert.match(client,/\.sort\(compareMemberTasks\)/);
const unknown=ui.renderMemberTaskCard(ui.partnerLinkCard({...l.tasks[0],total:null,used:null}));
assert.match(unknown,/Còn 1 lượt/);assert.doesNotMatch(unknown,/role="progressbar"/);
const locked=ui.renderMemberTaskCard(ui.partnerLinkCard({...l.tasks[0],available:false,cooldown:20}));
assert.match(locked,/đợi 20 giây/);assert.doesNotMatch(locked,/data-action="start-task"/);assert.doesNotMatch(locked,/track is-unavailable/);
const exhausted=ui.renderMemberTaskCard(ui.partnerLinkCard({...l.tasks[0],remaining:0,used:2,available:false}));
assert.match(exhausted,/Đã sử dụng 2\/2 lượt/);assert.match(exhausted,/Đã hết lượt\./);assert.match(exhausted,/task-card-modern-track is-unavailable/);assert.match(exhausted,/width:100%/);assert.match(exhausted,/disabled.*Không khả dụng/);assert.doesNotMatch(exhausted,/data-action="start-task"|00:00|đối tác/);
const nativeExhausted=ui.renderMemberTaskCard({...direct,link_24h_count:2,link_blocked:'link_task_limit'});
const bottom=html=>html.slice(html.indexOf('<div class="task-card-modern-bottom">'));
assert.equal(bottom(exhausted),bottom(nativeExhausted),'Both sources share identical exhausted-state markup');
const missing=ui.renderMemberTaskCard(ui.partnerLinkCard({...l.tasks[0],remaining:null,used:2,total:2,available:false}));assert.doesNotMatch(missing,/Đã hết lượt|progressbar|data-action="start-task"/);
assert.doesNotMatch(client,/\['pubcrypto','🌾 PubCrypto'\]/);
assert.match(client,/partner\.tasks\.map\(partnerLinkCard\)/);assert.match(client,/state\.memberTasks=\[\.\.\.data\.tasks,\.\.\.partnerTasks\]/);assert.match(client,/expected_reward:partner.reward/);
assert.doesNotMatch(client,/function partnerLinkHistory|Lịch sử Link qua đối tác/);
console.log('PASS: explicit pilot activation without Test, old callbacks manual-only, new private callbacks automatic, duplicate and reversal handling, history retained.');

// Historical pending/approved rows must never replay a blocking popup on page load.
{
 const code=client.slice(client.indexOf("const TASK_APPROVAL_SEEN_PREFIX="),client.indexOf("let adminBellSequence="));
 const storage=new Map(),shown=[],state={me:{user:{id:'member1',role:'member'}}};
 let entries=[],cover=false,busy=false,reads=0,refreshes=0;
 const document={visibilityState:'visible',getElementById:()=>({children:busy||cover?[{}]:[],querySelector:()=>cover?{}:null})};
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
 const check=new Function('state','document','localStorage','location','sharedNoticeRead','noticeDate','renderTaskResultModal','refreshMe',code+'\nreturn checkApprovedTaskPopups;')(state,document,localStorage,{search:''},async path=>{assert.equal(path,'/api/history');reads++;return {completions:entries}},Date.parse,(r,o)=>{shown.push({r,o});cover=true},async()=>{refreshes++});
 const fixture={id:'pubcrypto:pending1',status:'pending',reward:400,created_at:'2026-12-08T00:00:00Z'};
 entries=[{...fixture,id:'native-pending'},{...fixture,id:'pubcrypto:rejected',status:'rejected'},fixture];
 busy=true;await check();assert.equal(reads,0);busy=false;
 await check();assert.equal(reads,1);assert.equal(shown.length,0);assert.equal(refreshes,0);
 cover=false;await check();assert.equal(shown.length,0);
 entries=[{...fixture,status:'approved',reviewed_at:'2026-12-08T00:01:00Z'}];await check();assert.equal(shown.length,0);assert.equal(refreshes,0);
 cover=false;await check();assert.equal(shown.length,0);
 state.me.user.id='member2';entries=[fixture];await check();assert.equal(shown.length,0);
 cover=false;document.visibilityState='hidden';await check();assert.equal(shown.length,0);
}
console.log('PASS: historical task pending/approval records never replay blocking result popups on page load; direct completion and dedicated return flows remain separate.');

// Only a real provider cooldown expiry triggers catalog refresh. No API call
// for every tick; no unlocking until the provider returns an available task.
{
 let now=100000,reads=0,tick,listener,stopped=0,active=true;
 const initial={...l.tasks[0],available:false,cooldown:8};
 const state={view:'tasks',taskFilter:'link',me:{user:{role:'member'}},memberTasks:[]};
 let networkFailure=false,node=null,card=null,nextResponse={enabled:true,tasks:[{...initial,available:true,cooldown:0}]};
 const doc={hidden:false,addEventListener:(e,fn)=>{listener=fn},removeEventListener:()=>{listener=null}};
 const root={querySelector:()=>node,querySelectorAll:s=>s==='[data-partner-cooldown]'?(node?[node]:[]):card?[card]:[]};
 const code=client.slice(client.indexOf('let stopPartnerCooldown=null;'),client.indexOf('async function tasks(){'));
 const controller=new Function('state','document','api','Date','setInterval','clearInterval','fmt','esc','chip',code+'\nreturn {startPartnerCooldownTimer,stopPartnerCooldownTimer,partnerLinkCard,renderMemberTaskCard};')(state,doc,async path=>{assert.equal(path,'/api/pubcrypto/list');reads++;if(networkFailure)throw Error('offline');return nextResponse},{now:()=>now},fn=>{tick=fn;return 1},()=>{stopped++},String,String,String);
 const setup=()=>{const task=controller.partnerLinkCard(initial);state.memberTasks=[task];node={dataset:{partnerCooldown:String(task.partner_cooldown_until)},textContent:''};card={dataset:{partnerTask:task.id},set outerHTML(s){this.html=s;node=null;}};controller.startPartnerCooldownTimer(root,()=>active);};
 setup();assert.equal(node.textContent,'Vui lòng đợi 8 giây');assert.equal(reads,0);
 now+=1000;await tick();assert.equal(node.textContent,'Vui lòng đợi 7 giây');assert.equal(reads,0);
 now+=7000;doc.hidden=true;await tick();assert.equal(reads,0);doc.hidden=false;await listener();
 assert.equal(reads,1);assert.match(card.html,/data-action="start-task"/);assert.equal(state.memberTasks[0].link_blocked,'');
 setup();nextResponse={enabled:true,tasks:[{...initial,cooldown:0,remaining:0,used:2,available:false}]};now+=8000;await tick();
 assert.equal(reads,2);assert.doesNotMatch(card.html,/data-action="start-task"/);assert.match(card.html,/Đã hết lượt/);
 setup();active=false;now+=8000;await tick();assert.equal(reads,2);
 active=true;setup();networkFailure=true;now+=8000;await tick();assert.equal(reads,3);assert.equal(state.memberTasks[0].link_blocked,'partner_cooldown');
 now+=10000;await tick();assert.equal(reads,3);
 networkFailure=false;nextResponse={enabled:true,tasks:[{...initial,available:true,cooldown:0}]};
 now+=10000;await tick();assert.equal(reads,4);assert.match(card.html,/data-action="start-task"/);
 setup();networkFailure=true;now+=8000;await tick();now+=20000;await tick();now+=40000;await tick();assert.equal(reads,7);assert.match(node.textContent,/Chưa cập nhật/);assert.equal(listener,null);assert.equal(state.memberTasks[0].link_blocked,'partner_cooldown');
 assert.ok(stopped>0);
}
console.log('PASS: local cooldown countdown, one catalog read at expiry, authoritative unlock, hidden and stale-view guards.');

// A waiting receipt is displayed once per launch, even when the real receipt arrives
// after dismissal, reload, or timeout. Approval is a separate once-only event.
{
 const code=client.slice(client.indexOf("const TASK_APPROVAL_SEEN_PREFIX="),client.indexOf("let adminBellSequence="));
 const state={me:{user:{id:'u',role:'member'}},view:'tasks',taskFilter:'link'};
 const store=new Map(),localStorage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)??null,removeItem:k=>store.delete(k)};
 let shown=[],reads=0,cover=null,visible=true,refreshes=0;
 const modal={get children(){return cover?[cover]:[]},querySelector:()=>cover};
 const doc={visibilityState:'visible',hidden:false,getElementById:()=>modal};
 const timers=[];
 let history={completions:[]};
 const make=()=>new Function('state','document','localStorage','location','sharedNoticeRead','noticeDate','renderTaskResultModal','refreshMe','setTimeout','toast','closeTaskResultModal',code+'\nreturn {checkApprovedTaskPopups,rememberPartnerReturn,checkPartnerReturnAfterRender,partnerReturnResult,readPartnerReturn};')(state,doc,localStorage,{search:''},async()=>{reads++;return history},Date.parse,(r,o)=>{shown.push({r,o});cover={}},async()=>{refreshes++},(fn,ms)=>timers.push({fn,ms}),(message,bad)=>shown.push({message,bad}),cb=>{cover=null;cb?.()});
 let x=make();
 const at=Date.now()-1000,task={title:'Direct Traffic',reward:300};
 const receipt={id:'pubcrypto:current',title:task.title,reward:300,created_at:new Date(at+1).toISOString(),status:'approved',reviewed_at:new Date(at+2).toISOString()};
 const hint={title:task.title,reward:300,at};
 assert.equal(x.partnerReturnResult({completions:[{...receipt,created_at:new Date(at-1).toISOString()}]},hint,new Set()),null);
 assert.equal(x.partnerReturnResult({completions:[receipt,{...receipt,id:'pubcrypto:other'}]},hint,new Set()),null);
 assert.equal(x.partnerReturnResult({completions:[{...receipt,title:'Other'}]},hint,new Set()),null);
 x.rememberPartnerReturn('u',task,at);await x.checkApprovedTaskPopups();assert.equal(reads,0);
 x.checkPartnerReturnAfterRender(()=>visible);assert.equal(shown.length,1);assert.equal(shown[0].o.partnerWaiting,true);
 x.checkPartnerReturnAfterRender(()=>visible);assert.equal(timers.length,1);
 // Dismiss and receive pending: no new modal.
 cover=null;history={completions:[{...receipt,status:'pending'}]};await timers.shift().fn();assert.equal(shown.length,1);
 history={completions:[receipt]};await timers.shift().fn();assert.equal(shown.length,2);assert.equal(shown[1].r.status,'approved');assert.equal(refreshes,1);
 cover=null;await x.checkApprovedTaskPopups();assert.equal(shown.length,2);
 // A reload before confirmation must not replay the original waiting popup.
 history={completions:[]};x.rememberPartnerReturn('u',task,at);
 x.checkPartnerReturnAfterRender(()=>visible);assert.equal(shown.length,3);
 cover=null;timers.length=0;x=make();
 x.checkPartnerReturnAfterRender(()=>visible);assert.equal(shown.length,3);
 for(let i=0;i<4;i++)await timers.shift().fn();
 await Promise.resolve();await Promise.resolve();
 assert.equal(x.readPartnerReturn('u'),null);
 history={completions:[{...receipt,id:'pubcrypto:late',status:'pending'}]};
 await x.checkApprovedTaskPopups();assert.equal(shown.length,3);
 history={completions:[{...receipt,id:'pubcrypto:late'}]};
 await x.checkApprovedTaskPopups();assert.equal(shown.length,3);assert.equal(refreshes,1,'Late approval after the return flow expired must not replay a popup.');
 cover=null;x=make();await x.checkApprovedTaskPopups();assert.equal(shown.length,3);
 // Pending confirmation and timeout while the popup stays open must not restart its animation.
 history={completions:[]};x.rememberPartnerReturn('u',task,at);x.checkPartnerReturnAfterRender(()=>visible);
 assert.equal(shown.length,4);for(let i=0;i<4;i++)await timers.shift().fn();
 await Promise.resolve();await Promise.resolve();assert.equal(shown.length,4);assert.ok(cover);
 history={completions:[{...receipt,id:'pubcrypto:last',status:'pending'}]};await x.checkApprovedTaskPopups();assert.equal(shown.length,4);
 history={completions:[{...receipt,id:'pubcrypto:last'}]};await x.checkApprovedTaskPopups();assert.equal(shown.length,5);assert.equal(shown[4].r.status,'approved');assert.equal(refreshes,2,'Only the matching currently-open return popup may be upgraded.');
 cover=null;await x.checkApprovedTaskPopups();assert.equal(shown.length,5);
}
assert.match(client,/rememberPartnerReturn\(account,partner,result\.issued_at\)/);
assert.match(client,/partnerWaiting\?'Đang chờ xác nhận kết quả/);
assert.doesNotMatch(client,/Chưa xác nhận được kết quả\. Bạn có thể xem lại trong lịch sử nhiệm vụ/);
console.log('PASS: once-only return, dismissal, reload, timeout, late pending and approved receipt deduplication.');

// The count uses displayed new-start cards, not remaining attempts or unavailable tasks.
{
 const cases=[{...direct,is_active:1}, {...direct,id:'soon',coming_soon:1,is_active:0}, {...direct,id:'blocked',link_blocked:'link_task_limit'}, {...direct,id:'resume',link_needs_confirmation:true}, {...direct,id:'submitted',my_status:'pending'}, {...direct,id:'app',category:'app'},ui.partnerLinkCard({...l.tasks[0],id:'pc-open',available:true,remaining:2,total:3,used:1,cooldown:0}),ui.partnerLinkCard({...l.tasks[0],id:'pc-cooldown',available:false,cooldown:8}),ui.partnerLinkCard({...l.tasks[0],id:'pc-exhausted',remaining:0,available:false,cooldown:0})];
 assert.equal(ui.availableLinkTaskLabel(cases),'2 nhiệm vụ có sẵn');
 assert.equal(ui.availableLinkTaskLabel([]),'0 nhiệm vụ có sẵn');
 assert.equal(cases.filter(t=>t.category==='link'&&ui.renderMemberTaskCard(t).includes('data-action="start-task"')).length,2);
 assert.match(client,/id="linkAvailableTaskCount" role="status"/);
 assert.match(client,/countNode.textContent=availableLinkTaskLabel\(state.memberTasks\)/);
}
console.log('PASS: available Link task count matches new-start cards and updates on cooldown refresh.');
