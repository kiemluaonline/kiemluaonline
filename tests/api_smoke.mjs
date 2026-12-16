// Test không dùng internet: mô phỏng D1 bằng SQLite gốc của Node 22.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { adminOperationsPage, adminOverviewPage } from '../public/admin-dashboard-ui.js';

const sqlite = new DatabaseSync(':memory:');
for(const migration of [
 '0001_init.sql','0002_shop.sql','0003_shop_orders.sql','0004_shop_estimated_lua.sql',
 '0005_cards.sql','0006_payout_accounts.sql','0007_bbmkts_attempt_links.sql',
 '0008_card_catalog.sql','0009_telegram_cards.sql','0010_d1_read_indexes.sql',
]){
 sqlite.exec(readFileSync(new URL('../migrations/'+migration,import.meta.url),'utf8'));
}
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
async function call(path,method='GET',body, cookie='',ip='192.0.2.15',device='11111111-2222-4333-8444-555555555555'){
 const headers={'CF-Connecting-IP':ip,'User-Agent':'Test-Browser/1.0','X-TL-Device':device};
 if(body!==undefined){headers['Content-Type']='application/json';headers['Origin']=origin;headers['X-Tram-Lua']='1';}
 if(cookie)headers['Cookie']=cookie;
 const r=await worker.fetch(new Request(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 let data;try{data=await r.json();}catch{data={};}
 return {status:r.status, data, cookie:r.headers.get('Set-Cookie')?.split(';')[0]||''};
}
// Trang chủ mới là HTML công khai (Google đọc được ngay cả trước khi chạy JS).
const publicHomepage=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const frontendForWelcome=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
assert.match(publicHomepage,/<title>Trạm Có Lúa/);
assert.match(publicHomepage,/<meta name="description"/);
assert.match(publicHomepage,/rel="canonical" href="https:\/\/nhiemvu\.click\/"/);
assert.match(publicHomepage,/<main>/);
assert.match(publicHomepage,/data-action="open-auth" data-auth-mode="register"/);
assert.match(publicHomepage,/data-action="open-auth" data-auth-mode="login"/);
assert.match(publicHomepage,/href="\/terms\.html"/);
assert.match(publicHomepage,/href="\/privacy\.html"/);
assert.match(publicHomepage,/<section id="nhiem-vu"/);
assert.match(frontendForWelcome,/const publicHomeHTML = app\.innerHTML;/);
assert.match(frontendForWelcome,/function renderHome\(\)/);
assert.match(frontendForWelcome,/if\(act==='open-auth'\)/);
assert.match(frontendForWelcome,/if\(act==='back-home'\)/);
assert.match(frontendForWelcome,/data-action="back-home"/);
assert.match(frontendForWelcome,/const withdrawalCode = id/);
assert.match(frontendForWelcome,/Mã lệnh:/);
assert.match(frontendForWelcome,/data-action="toggle-notifications"/);
 assert.match(frontendForWelcome,/checkApprovedTaskPopups/);
 assert.match(frontendForWelcome,/approvalPopupSeen/);
 assert.match(frontendForWelcome,/window.addEventListener\('pageshow'/);
 assert.match(frontendForWelcome,/Không phát lại popup từ lịch sử/);
 assert.doesNotMatch(frontendForWelcome,/const approved=\(history\.completions\|\|\)\.filter\(c=>c\.status==='approved'&&c\.reviewed_at\)/,'Historical approvals must not replay result popups on page load.');
assert.match(frontendForWelcome,/class="avatar header-avatar" data-go="profile"/);
assert.match(frontendForWelcome,/function startPaidRotation\(\)/);
assert.match(frontendForWelcome,/recent_payments/);
assert.doesNotMatch(frontendForWelcome,/data-action="paid-next"/,'Paid ticker must be fully automatic without arrows');
assert.doesNotMatch(frontendForWelcome,/paid-rotation-count/,'Do not show the 2\/2 counter');
assert.doesNotMatch(frontendForWelcome,/paid-slide-progress/,'Approved payment ticker has no progress bar');
assert.match(frontendForWelcome,/id="global-payment-wrap"/,'Payment banner must be global to member pages');
assert.match(frontendForWelcome,/initGlobalPaidCard\(user\.id\)/);
const initPaidCode=frontendForWelcome.slice(frontendForWelcome.indexOf('async function initGlobalPaidCard('),frontendForWelcome.indexOf('function renderSidebarNav('));
assert.ok(initPaidCode.includes("api('/api/public-paid-announcements')"));
assert.ok(!initPaidCode.includes("api('/api/task-dashboard')"));
assert.ok(frontendForWelcome.includes("sharedNoticeRead('/api/admin/overview?work_only=1')"));
assert.ok(frontendForWelcome.includes("isLinkView?api('/api/task-dashboard'):Promise.resolve(null)"));
assert.match(frontendForWelcome,/function taskPaymentCard\(d\)/);
const taskCardFunction=frontendForWelcome.slice(frontendForWelcome.indexOf('function taskDashboardCard('),
 frontendForWelcome.indexOf('function taskDashboardCard(')+240);
assert.doesNotMatch(taskCardFunction,/paid-rotation/,'Task page should not create a second payment ticker');
assert.doesNotMatch(frontendForWelcome,/if\(view==='tasks'\)startPaidRotation\(\)/);
const rotationLogic=frontendForWelcome.slice(frontendForWelcome.indexOf('function startPaidRotation('),
 frontendForWelcome.indexOf('const BANK_LIST',frontendForWelcome.indexOf('function startPaidRotation(')));
assert.doesNotMatch(rotationLogic,/state\.view!=='tasks'/,'Payment rotation must continue on Overview, Shop and Profile');
assert.match(frontendForWelcome,/async function collectHeaderNotices\(\)/);
{
 const code=frontendForWelcome.slice(frontendForWelcome.indexOf('function adminBellCount('),frontendForWelcome.indexOf('function noticeDate('));
 const {adminBellModel,renderAdminBell}=new Function('fmt','esc',code+'\nreturn {adminBellModel,renderAdminBell};')(String,String);
 const s={pending_evidence:5,pending_evidence_by_category:{link:3,app:1,gmail:1,archive:0},withdrawals_to_process:2,shop_orders_to_process:3,shop_requests_to_process:0,cards_to_process:1};
 const p={count:2,active_accounts:4};
 const full=adminBellModel(s,p);
 assert.equal(full.total,11);assert.equal(full.badge,'11');assert.equal(full.rows.length,8);
 assert.equal(full.rows[0].filter,'link');assert.equal(full.rows[1].filter,'app');
 assert.equal(full.rows[6].filter,'bank');assert.equal(full.rows[7].filter,'card');
 assert.equal(full.risk,2);assert.equal(full.partial,false);
 const html=renderAdminBell(full);assert.match(html,/Tổng hồ sơ cần xử lý/);assert.match(html,/data-filter="card"/);assert.match(html,/Cảnh báo chống gian lận/);
 assert.equal(adminBellModel(s,p).badge,'11'); // Opening cannot consume work.
 assert.equal(adminBellModel({...s,shop_orders_to_process:2},p).total,10);
 assert.equal(adminBellModel({...s,shop_orders_to_process:null},p).badge,'8+?');
 assert.equal(adminBellModel(null,null).badge,'?');
 assert.equal(adminBellModel({...s,pending_evidence_by_category:null},p).total,11);
 const empty={pending_evidence:0,pending_evidence_by_category:{link:0,app:0,gmail:0,archive:0},withdrawals_to_process:0,shop_orders_to_process:0,shop_requests_to_process:0,cards_to_process:0};
 assert.equal(adminBellModel(empty,{count:0}).badge,'');assert.equal(adminBellModel(empty,p).badge,'!');
 assert.equal(adminBellModel({...empty,withdrawals_to_process:105},p).badge,'99+');
 assert.match(frontendForWelcome,/user\.role==='admin'\?60000:180000/);
 assert.match(frontendForWelcome,/state\.adminBellPayoutFilter=\['bank','card'\]/);
 console.log('PASS: Admin bell sums unresolved records, category breakdown, separate fraud, partial data and zero/large counts.');
}

assert.match(frontendForWelcome,/api\('\/api\/history'\)/);
assert.match(frontendForWelcome,/state\.me\?\.user\?\.id/);

assert.match(frontendForWelcome,/data-action="withdraw-max"/);
assert.match(frontendForWelcome,/maximumWithdrawLua/);
const maxStart=frontendForWelcome.indexOf('function maximumWithdrawLua(');
const maxEnd=frontendForWelcome.indexOf('function updateWithdrawalPreview(',maxStart);
assert.ok(maxStart>0 && maxEnd>maxStart,'Maximum withdrawal helper must exist before fee preview');
const maxLua=(await import('node:vm')).runInNewContext(frontendForWelcome.slice(maxStart,maxEnd)+'\n maximumWithdrawLua',{});
assert.equal(maxLua(6999,1),0,'Cannot request below 5,000 VND plus 2,000 VND fee');
assert.equal(maxLua(7000,1),5000,'Keep 2,000 VND-equivalent Lúa for fee');
assert.equal(maxLua(10000,1),8000,'Do not fill full balance when fee applies');
assert.equal(maxLua(24999,1),22999,'Fee must be reserved at 24,999 VND equivalent balance');
assert.equal(maxLua(25000,1),25000,'At exactly 25,000 VND no fee');
assert.equal(maxLua(70000,10),50000,'Fee respects 10 Lúa = 1 VND conversion');
assert.equal(maxLua(249990,10),229990,'Only whole VNĐ in paid tier');
assert.equal(maxLua(250000,10),250000,'The 25k VND threshold is free');
assert.equal(maxLua(25000,1,30000),0,'Free tier cannot bypass a higher minimum');
assert.equal(maxLua(30000,1,30000),30000);
assert.equal(maxLua(11999,1,10000),0);
assert.equal(maxLua(12000,1,10000),10000);
assert.equal(maxLua(1_000_000_500,1),1_000_000_000,'Respect server amount limit');
console.log('PASS: max-balance button preserves tiered fees, VNĐ rounding and backend amount limits.');

const withdrawalCodeSource=frontendForWelcome.split('\n').find(x=>x.includes('const withdrawalCode = id'));
assert.ok(withdrawalCodeSource,'Payout code formatter should be present on frontend');
const payoutReference=(await import('node:vm')).runInNewContext(withdrawalCodeSource+'\nwithdrawalCode', {});
assert.equal(payoutReference('12345678-abcd-4ef0-bb99-123456789abc'),'#12345678ABCD');
assert.equal(payoutReference('12345678-abcd-4ef0-bb99-123456789abc'),'#12345678ABCD','References stay stable without a D1 migration');
const {payoutAccountsPage:testSavedAccountsPage}=await import('../public/payout-accounts-ui.js');
let extraSavedCalls=0;
const missingSaved=await testSavedAccountsPage({
 api:async()=>{extraSavedCalls++;throw new Error('Unexpected duplicate call');},
 esc:String,heading:()=>'',bankList:[],embedded:true,initialData:{accounts:[],unavailable:true}
});
assert.equal(extraSavedCalls,0,'Failed saved-account GET must not be repeated when rendering withdrawal page');
assert.match(missingSaved,/Cloudflare D1/);
assert.doesNotMatch(missingSaved,/Admin cần chạy bảng dữ liệu mới trước/);
assert.doesNotMatch(missingSaved,/TRẠM CÓ LÚA/);
// Báo đơn tách khỏi thẻ mua; modal thu gọn vừa iPhone và không tự zoom.
const {shopCard:renderShopCard,shopPage:renderShopPage}=await import('../public/shop-ui.js');
const sampleProduct={id:'test-product-a',title:'Sản phẩm thử nghiệm',description:'Ví dụ',
 category:'beauty',link:'https://www.tiktok.com/'};
const productCardHTML=renderShopCard(sampleProduct,s=>String(s));
assert.match(productCardHTML,/Xem & mua ngay – Tích Lúa/);
assert.doesNotMatch(productCardHTML,/shop-report-order/,'Product cards must show only the buy link');
const shopHTML=await renderShopPage({
 api:async p=>{assert.equal(p,'/api/shop');return {
  products:[sampleProduct],requests:[],contacts:{zalo:null,telegram:null}
 };},
 esc:s=>String(s),state:{shopCategory:'all'}
});
assert.match(shopHTML,/id="shop-report-order"/,'Report orders in a separate area below catalog');
assert.doesNotMatch(shopHTML,/id="shop-report-product"/,'Remove the product selection field');
assert.match(shopHTML,/data-action="shop-report-order"/,'Keep the independent report order button');
assert.doesNotMatch(shopHTML,/data-action="shop-report-selected"/);
assert.doesNotMatch(shopHTML,/class="shop-products"|shop-product-card/,'No product catalogue in new member shopping page');
assert.match(shopHTML,/Đã mua – Báo ID đơn hàng/);
const orderSource=readFileSync(new URL('../public/shop-orders-ui.js',import.meta.url),'utf8');
const orderCss=readFileSync(new URL('../public/shop-orders.css',import.meta.url),'utf8');
assert.doesNotMatch(orderSource,/root\.querySelector\('#sorder-report-id'\)\?\.focus\(\);/,
 'Safari iPhone should not auto-focus a small order ID input');
assert.match(orderCss,/\.sorder-report-modal \.sorder-admin-form input/);
assert.match(orderCss,/font-size:16px!important/,'iPhone input font-size must prevent auto zoom');
assert.match(orderCss,/max-height:calc\(100dvh - 24px\)/);
assert.doesNotMatch(orderSource,/shop-report-product/,'Reporting order must not ask for a product');
console.log('PASS: ID-only shop order report, global payment card, mobile modal sizing and no auto-focus zoom.');

const brandMeta=await call('/api/meta');
assert.equal(brandMeta.status,200);
assert.equal(brandMeta.data.site_name,'Trạm Có Lúa');
sqlite.prepare("UPDATE settings SET value='Trạm Lúa' WHERE key='site_name'").run();
const migratedBrandMeta=await call('/api/meta');
assert.equal(migratedBrandMeta.data.site_name,'Trạm Có Lúa',
 'Existing D1 old brand must render the new name automatically');
sqlite.prepare("UPDATE settings SET value='Trạm Có Lúa' WHERE key='site_name'").run();
console.log('PASS: public crawlable landing page, auth navigation hooks, legal links, new brand and legacy D1 name compatibility.');

const oldRiceLogoHtml=/class="brand-mark"[^>]*>🌾|class="welcome-logo-icon"[^>]*>🌾|class="hero-icon"[^>]*>🌾/;
assert.ok(!oldRiceLogoHtml.test(publicHomepage),'Public homepage must not use the old emoji as logo.');
assert.ok(!oldRiceLogoHtml.test(frontendForWelcome),'Member dashboard and auth screens must not use old emoji as brand logo.');
assert.match(frontendForWelcome,/class="auth-brand-new-logo"><img src="\/logo\.svg"/);
assert.match(frontendForWelcome,/class="side-brand"><span class="brand-mark brand-mark-image"><img src="\/logo\.svg"/);
assert.match(publicHomepage,/class="welcome-art-label"><img src="\/logo\.svg"/);
for(const legalDoc of ['privacy.html','terms.html']){
 const html=readFileSync(new URL('../public/'+legalDoc,import.meta.url),'utf8');
 assert.match(html,/class="legal-brand"[^>]*><img src="\/logo\.svg"/);
 assert.match(html,/rel="icon" type="image\/svg\+xml" href="\/logo\.svg"/);
}
assert.match(frontendForWelcome,/id="topBalance">🌾/,'Reward balance should keep its grain symbol.');
console.log('PASS: new logo across public, member dashboard, auth, legal and site favicon; Lúa symbols retained for rewards.');
// Lus Hmoob / Tiếng Việt: chuyển trực tiếp trên cùng website, không chạm API.
const translator=readFileSync(new URL('../public/i18n.js',import.meta.url),'utf8');
assert.match(publicHomepage,/data-language="vi"/);
assert.match(publicHomepage,/data-language="hmn"/);
assert.match(publicHomepage,/\/i18n\.js/);
assert.match(frontendForWelcome,/function languageSwitcher\(\)|const languageSwitcher =/);
for(const legalDoc of ['privacy.html','terms.html']){
 const html=readFileSync(new URL('../public/'+legalDoc,import.meta.url),'utf8');
 assert.match(html,/data-language="hmn"/);
 assert.match(html,/\/i18n\.js/);
}
assert.match(translator,/tramco-lua\.language\.v1/);
assert.match(translator,/MutationObserver/);
const {runInNewContext:runLocaleScript}=await import('node:vm');
let selectedVi=null,selectedHm=null;
function langButton(language){
 const info={};
 const el={dataset:{language},nodeType:1,classList:{toggle(name,yes){info[name]=yes;}},
  setAttribute(name,value){info[name]=value;}};
 el.info=info;return el;
}
selectedVi=langButton('vi');selectedHm=langButton('hmn');
const textNode={nodeType:3,nodeValue:'Đăng nhập',parentElement:{closest(){return null;}}};
const mockBody={nodeType:1,hasAttribute(){return false;},querySelectorAll(sel){
 return sel==='[data-language]'?[selectedVi,selectedHm]:[];
}};
let localeWalks=0,localeObserve;
const mockDoc={readyState:'complete',body:mockBody,documentElement:{lang:'vi'},
 addEventListener(){},dispatchEvent(){},createTreeWalker(){localeWalks++;let done=false;return{nextNode(){
  if(done)return null;done=true;return textNode;
 }};}};
const stored=new Map();
const browserContext={
 document:mockDoc,window:{},NodeFilter:{SHOW_TEXT:4},
 localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},
 CustomEvent:class{constructor(name,init){this.name=name;this.detail=init.detail;}},
 MutationObserver:class{constructor(fn){localeObserve=fn;}observe(){}}
};
runLocaleScript(translator,browserContext);
assert.equal(textNode.nodeValue,'Đăng nhập');
assert.equal(localeWalks,0,'Vietnamese initial render must not traverse all text nodes');
localeObserve([{type:'childList',addedNodes:[mockBody]},{type:'characterData',target:textNode}]);
assert.equal(localeWalks,0,'Vietnamese updates must not traverse fresh text');
browserContext.window.TramI18n.setLanguage('hmn');
assert.equal(textNode.nodeValue,'Nkag mus');
assert.equal(localeWalks,1);
textNode.nodeValue='Đăng ký';localeObserve([{type:'characterData',target:textNode}]);assert.equal(textNode.nodeValue,'Sau npe');
textNode.nodeValue='Đăng nhập';localeObserve([{type:'characterData',target:textNode}]);assert.equal(textNode.nodeValue,'Nkag mus');
assert.equal(mockDoc.documentElement.lang,'hmn');
assert.equal(stored.get('tramco-lua.language.v1'),'hmn');
assert.equal(selectedHm.info['aria-pressed'],'true');
browserContext.window.TramI18n.setLanguage('vi');
assert.equal(textNode.nodeValue,'Đăng nhập');
assert.equal(mockDoc.documentElement.lang,'vi');
assert.equal(selectedVi.info['aria-pressed'],'true');
console.log('PASS: Hmoob/Vietnamese toggle translates text both ways, remembers choice, keeps same URL and has legal-page controls.');



// POST từ nguồn ngoài hoặc thiếu header không được truy cập.
const csrf=await call('/api/auth/register','POST',{name:'A',email:'a@example.com',password:'passpasspass'});
assert.equal(csrf.status,400); // Có header CSRF, nhưng chưa chấp nhận điều khoản.
const adm=await call('/api/setup','POST',{setup_key:env.SETUP_KEY,email:'admin@example.com',name:'Chủ trang',password:'A-secure-password-2026'});
assert.equal(adm.status,201,JSON.stringify(adm));assert.ok(adm.cookie.includes('kl_session='));
const admCookie=adm.cookie;
const setupAgain=await call('/api/setup','POST',{setup_key:env.SETUP_KEY,email:'admin2@example.com',name:'Chủ trang',password:'A-secure-password-2026'});
assert.equal(setupAgain.status,409);
let rsp=await call('/api/admin/tasks','POST',{title:'Nhiệm vụ kiểm tra liên kết',description:'Truy cập liên kết được cấp',category:'link',url:'https://example.com',reward:100,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true},admCookie);
assert.equal(rsp.status,201,JSON.stringify(rsp));const taskId=rsp.data.id;
const referralUser=await call('/api/auth/register','POST',{name:'Người giới thiệu',email:'ref@example.com',password:'test-password-2026',accept_terms:'yes'});
assert.equal(referralUser.status,201,JSON.stringify(referralUser));const refCookie=referralUser.cookie;

// Coming-soon links are visible, never startable, and can be opened or hidden by Admin.
{
 const cfg={title:'Link sắp mở kiểm thử',description:'Đang chờ nguồn xác nhận',category:'link',url:'https://example.com/soon',reward:10,review_mode:'manual',repeat_policy:'daily',is_active:false,coming_soon:true};
 const made=await call('/api/admin/tasks','POST',cfg,admCookie);
 assert.equal(made.status,201,JSON.stringify(made));
 const tid=made.data.id;
 const list=async()=> (await call('/api/tasks','GET',undefined,refCookie)).data.tasks.find(t=>t.id===tid);
 const draft=await list();
 assert.equal(draft.coming_soon,1);assert.equal(draft.is_active,0);assert.equal(draft.url,'');
 assert.equal((await call('/api/tasks/'+tid+'/start','POST',{},refCookie)).status,404);
 assert.equal((await call('/api/tasks/'+tid+'/submit','POST',{},refCookie)).status,404);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_attempts WHERE task_id=?').get(tid).n,0);
 assert.equal((await call('/api/admin/tasks','GET',undefined,admCookie)).data.tasks.find(t=>t.id===tid).coming_soon,1);
 assert.equal((await call('/api/admin/tasks/'+tid,'PATCH',{...cfg,is_active:true,coming_soon:false},admCookie)).status,200);
 assert.equal((await list()).coming_soon,0);assert.equal((await list()).is_active,1);
 assert.equal((await call('/api/admin/tasks/'+tid,'PATCH',{...cfg,coming_soon:false},admCookie)).status,200);
 assert.equal(await list(),undefined);
 assert.equal((await call('/api/admin/tasks/'+tid,'PATCH',cfg,admCookie)).status,200);
 assert.equal((await list()).coming_soon,1);
 assert.equal((await call('/api/admin/tasks/'+tid,'DELETE',{},admCookie)).status,200);
 assert.equal(await list(),undefined);
}
const chosenUsername='luaxanh2026';
const newSignup=await call('/api/auth/register','POST',{
 username:chosenUsername,email:'luaxanh2026@example.com',password:'A1234567',accept_terms:'yes'
},'','198.51.100.211','abcddddd-2222-4333-8444-555555555555');
assert.equal(newSignup.status,201,JSON.stringify(newSignup));
assert.equal(sqlite.prepare("SELECT name FROM users WHERE email=?").get('luaxanh2026@example.com').name,chosenUsername);
assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?')
 .get('login_username:'+chosenUsername).value,
 sqlite.prepare("SELECT id FROM users WHERE email=?").get('luaxanh2026@example.com').id);
const unameLogin=await call('/api/auth/login','POST',{
 email:'LuaXanh2026',password:'A1234567'
},'','198.51.100.212');
assert.equal(unameLogin.status,200,JSON.stringify(unameLogin));
const emailForUnameLogin=await call('/api/auth/login','POST',{
 email:'luaxanh2026@example.com',password:'A1234567'
},'','198.51.100.213');
assert.equal(emailForUnameLogin.status,200,JSON.stringify(emailForUnameLogin));
const unameWrongPassword=await call('/api/auth/login','POST',{
 email:chosenUsername,password:'wrong-password'
},'','198.51.100.214');
assert.equal(unameWrongPassword.status,401);
const unameDuplicate=await call('/api/auth/register','POST',{
 username:chosenUsername,email:'another-username@example.com',password:'A1234567',accept_terms:'yes'
},'','198.51.100.215');
assert.equal(unameDuplicate.status,409,JSON.stringify(unameDuplicate));
const unameInvalid=await call('/api/auth/register','POST',{
 username:'ten_co_dau',email:'invalid-username@example.com',password:'A1234567',accept_terms:'yes'
},'','198.51.100.216');
assert.equal(unameInvalid.status,400);
const tooShortPassword=await call('/api/auth/register','POST',{
 username:'luamoi2026',email:'short-password@example.com',password:'1234567',accept_terms:'yes'
},'','198.51.100.217');
assert.equal(tooShortPassword.status,400);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE email='short-password@example.com'").get().n,0);
const newBrandClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const svgBrand=readFileSync(new URL('../public/logo.svg',import.meta.url),'utf8');
assert.match(newBrandClient,/authField\('username','Tên đăng nhập','4–20 ký tự, a-z, 0-9'/);
assert.match(newBrandClient,/authField\('email','Email','you@example\.com'/);
assert.match(newBrandClient,/authField\('password','Mật khẩu','Ít nhất 8 ký tự'/);
assert.match(newBrandClient,/Ví dụ: A1B2C3D4E5 \(10 ký tự\)/);
assert.match(newBrandClient,/if\(act==='toggle-password'\)/);
assert.match(newBrandClient,/data-action="google-register"/);
assert.match(publicHomepage,/href="\/logo\.svg"/);
assert.match(svgBrand,/<svg/);
assert.match(svgBrand,/Biểu tượng Trạm Có Lúa/);
console.log('PASS: distinct real usernames, email/username sign-in, 8+ password validation, dark auth placeholders and new vector logo.');

const refMe=await call('/api/me','GET',undefined,refCookie);
assert.equal(refMe.status,200);
const code=refMe.data.user.referral_code;
const user=await call('/api/auth/register','POST',{name:'Thành viên A',email:'user@example.com',password:'user-password-2026',referral_code:code,accept_terms:'yes'},'','203.0.113.10');
assert.equal(user.status,201,JSON.stringify(user));const cookie=user.cookie;
assert.equal((await call('/api/admin/users','GET',undefined,cookie)).status,403);
await call('/api/admin/settings','PUT',{referral_reward:'25',checkin_reward:'5',lua_per_vnd:'10',min_withdraw_lua:'10',withdrawals_enabled:'1'},admCookie);
const start=await call(`/api/tasks/${taskId}/start`,'POST',{},cookie,'203.0.113.10');
assert.equal(start.status,200,JSON.stringify(start));
const a=start.data;
assert.ok(a.available_at<=Date.now());
// Existing attempts created before removal of the timer must also work.
sqlite.prepare('UPDATE task_attempts SET available_at=? WHERE id=?').run(Date.now()+60000,a.attempt_id);
const wrong=await call(`/api/tasks/${taskId}/submit`,'POST',{attempt_id:a.attempt_id,answer:999},cookie,'203.0.113.10');
assert.equal(wrong.status,422,JSON.stringify(wrong));
const claim=await call(`/api/tasks/${taskId}/submit`,'POST',{attempt_id:a.attempt_id,answer:wrong.data.a+wrong.data.b},cookie,'203.0.113.10');
assert.equal(claim.status,200,JSON.stringify(claim));
assert.equal(claim.data.status,'approved');
const dup=await call(`/api/tasks/${taskId}/submit`,'POST',{attempt_id:a.attempt_id,answer:wrong.data.a+wrong.data.b},cookie,'203.0.113.10');
assert.equal(dup.status,410);
const userMe=await call('/api/me','GET',undefined,cookie,'203.0.113.10');
assert.equal(userMe.data.balance,100);assert.equal(userMe.data.device_code.length,16);
// Khi khách có IPv4 công khai qua dịch vụ bên ngoài, lưu là báo cáo riêng,
// không ghi đè IP thật do Cloudflare quan sát và không dùng làm điều kiện khóa.
const realIPv6='2401:d800:26c9:8e5d:39ba:4b48:aafa:1745';
const observed=await call('/api/me/ipv4-report','POST',{ip:'125.235.15.67'},cookie,realIPv6);
assert.equal(observed.status,200,JSON.stringify(observed));
assert.equal(observed.data.verified_by_cloudflare,false);
const observedAgain=await call('/api/me/ipv4-report','POST',{ip:'125.235.15.67'},cookie,realIPv6);
assert.equal(observedAgain.status,200);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM risk_events WHERE user_id=? AND event_type='browser_ipv4_report'").get(userMe.data.user.id).n,1);
assert.equal((await call('/api/me/ipv4-report','POST',{ip:'241.175.137.167'},cookie,realIPv6)).status,400);
assert.equal((await call('/api/me/ipv4-report','POST',{ip:'125.235.15.68'},cookie,'125.235.15.67')).status,409);
const realV4=await call('/api/me/ipv4-report','POST',{ip:'125.235.15.67'},cookie,'125.235.15.67');
assert.equal(realV4.status,200);
assert.equal(realV4.data.verified_by_cloudflare,true);
const observedUsers=await call('/api/admin/users','GET',undefined,admCookie);
assert.equal(observedUsers.data.users.find(x=>x.id===userMe.data.user.id).ipv4_observation.observed_ipv4,'125.235.15.67');
const observedRisks=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.ok(observedRisks.data.ipv4_observations.some(x=>x.observed_ipv4==='125.235.15.67'&&x.cloudflare_ip===realIPv6));

 // Kiểm tra frontend thu thập IPv4 tự động ngay cả khi KHÔNG mở trang Nhiệm vụ.
 // Giả lập trình duyệt, không yêu cầu kết nối tới dịch vụ IP thật.
 const frontendSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(frontendSource,/setTimeout\(\(\)=>captureMemberIPv4\(\)\.catch\(\(\)=>\{\}\),0\)/,
   'loadMe must trigger optional background IPv4 collection for members with IPv6.');
 const captureStart=frontendSource.indexOf('const IPV4_AUTO_STORAGE_KEY=');
 const captureEnd=frontendSource.indexOf('function updateIPv4Diagnostics(',captureStart);
 assert.ok(captureStart>0&&captureEnd>captureStart);
 const {runInNewContext}=await import('node:vm');
 const browserStore=new Map(),captureRequests=[];
 const memberState={me:{user:{id:'member-1',role:'member'},ip:realIPv6}};
 const fakeBrowser={
   state:memberState,
   sessionStorage:{
     getItem:key=>browserStore.get(key)||null,
     setItem:(key,value)=>browserStore.set(key,String(value))
   },
   resolvePublicIPv4:async()=> '125.235.15.67',
   api:async(...args)=>{captureRequests.push(args);return {ok:true};}
 };
 const captureAuto=runInNewContext(frontendSource.slice(captureStart,captureEnd)
   +'\n captureMemberIPv4',fakeBrowser);
 await captureAuto();
 assert.equal(captureRequests.length,1);
 assert.equal(captureRequests[0][0],'/api/me/ipv4-report');
 assert.equal(captureRequests[0][1],'POST');
 assert.equal(captureRequests[0][2].ip,'125.235.15.67');
 await captureAuto();
 assert.equal(captureRequests.length,1,'Do not query IPv4 services repeatedly for unchanged member IP.');
 memberState.me.ip='2401:d800:26c9:8e5d:39ba:4b48:aafa:1746';
 await captureAuto();
 assert.equal(captureRequests.length,2,'A changed IPv6 network should be checked again.');
 memberState.me.user.role='admin';
 await captureAuto();
 assert.equal(captureRequests.length,2,'Do not send automatic IPv4 reports for the Admin.');
 console.log('PASS: frontend captures genuine IPv4 on member sign-in over IPv6, caches checks, retries on different IP and skips Admin.');


assert.equal(userMe.data.device_registered,true);
const changedIp=await call('/api/me','GET',undefined,cookie,'198.51.100.22');
assert.equal(changedIp.data.device_code,userMe.data.device_code,'Same browser ID must survive IP change');
const changedDevice=await call('/api/me','GET',undefined,cookie,'203.0.113.10','99999999-2222-4333-8444-555555555555');
assert.notEqual(changedDevice.data.device_code,userMe.data.device_code);
const beforePayment=await call('/api/task-dashboard','GET',undefined,cookie);
assert.equal(beforePayment.status,200);
assert.equal(beforePayment.data.latest_payment,null,'No invented payout');
assert.deepEqual(beforePayment.data.recent_payments,[],'No fake ticker entries without paid withdrawals');
assert.equal((await call('/api/public-paid-announcements','GET',undefined,'')).status,401,
 'Payment announcements require a logged-in session');
assert.deepEqual((await call('/api/public-paid-announcements','GET',undefined,cookie)).data.recent_payments,[],
 'Payment feed starts empty: no manufactured payouts');
assert.equal(typeof beforePayment.data.submitted_today,'number');
assert.equal(typeof beforePayment.data.submitted_week,'number');
assert.equal(new Date(beforePayment.data.week_start+'T00:00:00Z').getUTCDay(),1);
assert.ok(Number.isFinite(beforePayment.data.server_now));
const referralMe=await call('/api/me','GET',undefined,refCookie);
assert.equal(referralMe.data.balance,25);
const checkin=await call('/api/checkin','POST',{},cookie,'203.0.113.10');assert.equal(checkin.status,200);
assert.equal((await call('/api/checkin','POST',{},cookie,'203.0.113.10')).status,409);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,105);
// Fund only the isolated SQLite fixture, preserving earlier small-balance assertions.
// Telegram bank notices: isolated SQLite + mocked Bot, never sends real messages.
sqlite.exec(readFileSync(new URL('../migrations/0009_telegram_cards.sql',import.meta.url),'utf8'));
sqlite.prepare("INSERT INTO settings(key,value) VALUES('telegram_card_enabled','1')").run();
sqlite.prepare("INSERT INTO telegram_card_links(user_id,chat_id) VALUES(?,?)").run(userMe.data.user.id,'123456');
env.TELEGRAM_BOT_TOKEN='123456:FAKE_TEST_TOKEN_NOT_REAL_12345';
const bankBotMessages=[],bankBotOriginalFetch=globalThis.fetch;
let bankBotFail=false;
globalThis.fetch=async(url,options)=>{
 assert.match(String(url),/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/);
 const b=JSON.parse(options.body);assert.equal(b.chat_id,'123456');assert.equal(b.protect_content,true);
 assert.doesNotMatch(b.text,/1234567890|NGUYEN VAN A|Giao dich da doi chieu/);
 bankBotMessages.push(b);
 return Response.json({ok:!bankBotFail,result:{}});
};
adjustPayoutTestWallet(userMe.data.user.id,69960);
const w1=await call('/api/withdrawals','POST',{amount:50000,expected_fee_lua:20000,bank_name:'Ngan hang A',bank_account:'1234567890',bank_owner:'NGUYEN VAN A'},cookie,'203.0.113.10');
assert.equal(w1.status,200,JSON.stringify(w1));
assert.equal(w1.data.telegram,'sent');assert.equal(bankBotMessages.length,1);assert.match(bankBotMessages[0].text,/Chờ duyệt/);
assert.match(w1.data.public_code,/^#\d{5}$/);assert.ok(bankBotMessages[0].text.includes(w1.data.public_code));assert.match(bankBotMessages[0].text,/12\*{6}90/);assert.match(bankBotMessages[0].text,/Ngày: \d{2}\/\d{2}\/\d{4}/);assert.match(bankBotMessages[0].text,/Thời gian: \d{2}:\d{2}:\d{2}/);assert.doesNotMatch(bankBotMessages[0].text,/https?:\/\//);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,65);
assert.equal((await call('/api/withdrawals','POST',{amount:80,bank_name:'Ngan hang A',bank_account:'1234567890',bank_owner:'NGUYEN VAN A'},cookie,'203.0.113.10')).status,400);
const reject=await call(`/api/admin/withdrawals/${w1.data.id}`,'POST',{status:'rejected',admin_note:'Admin đã từ chối yêu cầu rút tiền.'},admCookie);
assert.equal(reject.status,200,JSON.stringify(reject));
assert.equal(bankBotMessages.length,2);assert.match(bankBotMessages.at(-1).text,/Đã hoàn Lúa và phí/);
adjustPayoutTestWallet(userMe.data.user.id,-69960);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,105);
// STK không đúng: hiển thị trạng thái riêng cho khách, nhưng vẫn hoàn Lúa
// và giữ DB tương thích với schema đang chạy trên Cloudflare D1.
adjustPayoutTestWallet(userMe.data.user.id,69980);
const invalidWd=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,bank_name:'Ngan hang A',bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie,'203.0.113.10');
assert.equal(invalidWd.status,200,JSON.stringify(invalidWd));
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,85);
bankBotFail=true;
const invalidAction=await call('/api/admin/withdrawals/'+invalidWd.data.id,'POST',{status:'invalid_account'},admCookie);
assert.equal(invalidAction.status,200,JSON.stringify(invalidAction));
assert.equal(invalidAction.data.telegram,'failed');assert.equal(bankBotMessages.length,4);bankBotFail=false;
adjustPayoutTestWallet(userMe.data.user.id,-69980);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,105);
const invalidHistory=await call('/api/history','GET',undefined,cookie,'203.0.113.10');
const invalidRecord=invalidHistory.data.withdrawals.find(w=>w.id===invalidWd.data.id);
assert.equal(invalidRecord.status,'invalid_account');
assert.match(invalidRecord.admin_note,/Số tài khoản không đúng/);
assert.ok(!invalidRecord.admin_note.includes('[TL_INVALID_BANK_ACCOUNT]'));
const adminWrongAccount=await call('/api/admin/withdrawals','GET',undefined,admCookie);
assert.equal(adminWrongAccount.data.withdrawals.find(w=>w.id===invalidWd.data.id).status,'invalid_account');
assert.equal((await call('/api/admin/withdrawals/'+invalidWd.data.id,'POST',{status:'invalid_account'},admCookie)).status,409);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,105);
const taskManual=await call('/api/admin/tasks','POST',{title:'Gửi minh chứng thủ công',description:'Gửi ảnh/bằng chứng dạng liên kết',category:'other',url:'',reward:30,min_seconds:5,review_mode:'manual',repeat_policy:'once',is_active:true},admCookie);
assert.equal(taskManual.status,201,JSON.stringify(taskManual));
const mid=taskManual.data.id;
const ms=await call(`/api/tasks/${mid}/start`,'POST',{},cookie,'203.0.113.10');
assert.ok(ms.data.available_at<=Date.now());
const evidence=await call(`/api/tasks/${mid}/submit`,'POST',{attempt_id:ms.data.attempt_id,answer:ms.data.a+ms.data.b,evidence:'Bằng chứng là đường dẫn https://example.com/task'},cookie,'203.0.113.10');
assert.equal(evidence.status,200,JSON.stringify(evidence));assert.equal(evidence.data.status,'pending');
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,105);
const reviews=await call('/api/admin/reviews','GET',undefined,admCookie);
const pending=reviews.data.reviews.find(r=>r.task_id===mid);
assert.ok(pending);
const approval=await call(`/api/admin/reviews/${pending.id}`,'POST',{status:'approved'},admCookie);
assert.equal(approval.status,200,JSON.stringify(approval));
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,135);
assert.equal((await call(`/api/admin/reviews/${pending.id}`,'POST',{status:'approved'},admCookie)).status,409);
assert.equal((await call('/api/me','GET',undefined,refCookie)).data.balance,25);
const history=await call('/api/history','GET',undefined,cookie,'203.0.113.10');
assert.ok(history.data.wallet_entries.length>=4);
assert.ok(history.data.wallet_entries.some(w=>w.reference_type==='task'&&w.amount>0));
assert.ok(history.data.wallet_entries.filter(w=>w.reference_type==='task'&&w.amount>0).every(w=>w.reason==='Nhiệm vụ đã duyệt'));
// Chỉ duyệt trước khi thanh toán; thử bỏ qua bước duyệt phải bị từ chối.
adjustPayoutTestWallet(userMe.data.user.id,69980);
const w2=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,payment_method:'bank',bank_name:'Vietcombank',
 bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie,'203.0.113.10');
assert.equal(w2.status,200);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'paid',admin_note:'Giao dich da doi chieu'},admCookie)).status,409);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'held',admin_note:'Kiểm tra thử nghiệm'},admCookie)).status,200);
assert.equal((await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(w=>w.id===w2.data.id).status,'held');
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'approved'},admCookie)).status,409);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'resume'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'approved'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'approved'},admCookie)).status,409);
const approvedWithdrawal=(await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(w=>w.id===w2.data.id);
assert.equal(approvedWithdrawal.status,'approved');
assert.equal(approvedWithdrawal.payment_method,'bank');
assert.ok(approvedWithdrawal.admin_note.includes('chờ thanh toán'));
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,115);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'paid'},admCookie)).status,400);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'held',admin_note:'Đối chiếu trước chi'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'paid',admin_note:'Giao dich da doi chieu'},admCookie)).status,409);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'resume'},admCookie)).status,200);
assert.equal((await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(w=>w.id===w2.data.id).status,'approved');
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'paid',admin_note:'Admin xác nhận đã chuyển tiền.'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+w2.data.id,'POST',{status:'paid',admin_note:'Trung lap'},admCookie)).status,409);
const paidWithdrawal=(await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(w=>w.id===w2.data.id);
assert.equal(paidWithdrawal.status,'paid');
assert.equal(paidWithdrawal.admin_note,'Admin xác nhận đã chuyển tiền.');
assert.equal(bankBotMessages.length,11,'Only successful transitions notify; no duplicate notices');
assert.match(bankBotMessages.at(-1).text,/Đã thanh toán/);
assert.ok(bankBotMessages.some(b=>b.text.includes('Đã duyệt – Chờ chuyển khoản')));
assert.ok(bankBotMessages.some(b=>b.text.includes('tạm giữ')));
globalThis.fetch=bankBotOriginalFetch;
delete env.TELEGRAM_BOT_TOKEN;
sqlite.prepare("DELETE FROM telegram_card_links WHERE user_id=?").run(userMe.data.user.id);
sqlite.prepare("DELETE FROM settings WHERE key='telegram_card_enabled'").run();
console.log('PASS: bank Telegram notices after successful writes, failures preserve refunds, no sensitive bank fields and no duplicate transition notices.');

assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).data.balance,115);
const dashboard=await call('/api/task-dashboard','GET',undefined,cookie,'203.0.113.10');
assert.equal(dashboard.status,200);
assert.equal(dashboard.data.latest_payment.vnd_amount,5000);
assert.equal(dashboard.data.latest_payment.masked_account,'12******90');
assert.equal(dashboard.data.latest_payment.bank_account,undefined);
assert.equal(dashboard.data.recent_payments.length,1);
assert.equal(dashboard.data.recent_payments[0].id,w2.data.id);
assert.equal(dashboard.data.recent_payments[0].masked_account,'12******90');
assert.equal(dashboard.data.recent_payments[0].bank_account,undefined,'No full bank account exposed publicly');
assert.equal(dashboard.data.recent_payments[0].user_id,undefined,'No member ID exposed publicly');
assert.ok(dashboard.data.link_lua>=100);
// Daily task earnings exclude non-task rewards and positive refunds.
// Overview remains a separate all-earned-rewards chart.
const overviewBeforeRefund=await call('/api/member-overview','GET',undefined,cookie);
assert.equal(overviewBeforeRefund.status,200);
assert.ok(overviewBeforeRefund.data.days.at(-1).lua>=dashboard.data.today_lua);
assert.ok(dashboard.data.today_lua>0,'Real task earnings remain counted');
const statsUser=userMe.data.user.id;
const statsMeBefore=(await call('/api/me','GET',undefined,cookie)).data;
const statsBalance=statsMeBefore.balance;
const adminStatsBefore=await call('/api/admin/overview','GET',undefined,admCookie);
assert.equal(adminStatsBefore.status,200);
const statsInsert=sqlite.prepare('INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES(?,?,?,?,?,?)');
for(const [type,amount] of [['withdraw_refund',11500],['card_redemption_refund',6000],['task',400],['referral',100],['checkin',50],['shop_order',250],['link_race',300]]){
 const key='daily-earned-test-'+type;
 statsInsert.run(key,statsUser,amount,'Daily earnings fixture',type,key);
}
const afterRefundDashboard=await call('/api/task-dashboard','GET',undefined,cookie);
assert.equal(afterRefundDashboard.status,200);
assert.equal(afterRefundDashboard.data.today_lua,dashboard.data.today_lua+400,'Only newly earned task rewards count, not other rewards or refunds');
assert.equal(afterRefundDashboard.data.link_lua,dashboard.data.link_lua,'Unlinked task ledger entry, referral, shop and refunds cannot inflate Link earnings');
assert.equal((await call('/api/member-overview','GET',undefined,cookie)).data.days.at(-1).lua,overviewBeforeRefund.data.days.at(-1).lua+1100,'Overview keeps its separate all-earned rewards statistic');
const statsMeAfter=(await call('/api/me','GET',undefined,cookie)).data;
assert.equal(statsMeAfter.balance,statsBalance+18600,'Refunds still restore spendable balance');
assert.equal(statsMeAfter.earned,statsMeBefore.earned+1100,'Lifetime earned excludes refunds');
const adminStatsAfter=await call('/api/admin/overview','GET',undefined,admCookie);
assert.equal(adminStatsAfter.status,200);
assert.equal(adminStatsAfter.data.total_issued_lua,adminStatsBefore.data.total_issued_lua+1100,'Issued Lua excludes refunds');
const bellStats=await call('/api/admin/overview?work_only=1','GET',undefined,admCookie);
assert.equal(bellStats.status,200);assert.equal(bellStats.data.total_issued_lua,null);
for(const key of ['pending_evidence','pending_evidence_by_category','withdrawals_to_process','shop_orders_to_process','shop_requests_to_process','cards_to_process','work_notice_revisions'])
 assert.deepEqual(bellStats.data[key],adminStatsAfter.data[key],key);
assert.equal((await call('/api/admin/overview?work_only=1','GET',undefined,cookie)).status,403);
assert.deepEqual((await call('/api/link-race','GET',undefined,cookie)).data,{enabled:false});
assert.equal((await call('/api/admin/link-race','GET',undefined,cookie)).status,403);
assert.equal((await call('/api/admin/link-race','GET',undefined,admCookie)).data.phase,'off');
const refundHistory=await call('/api/history','GET',undefined,cookie);
assert.ok(refundHistory.data.wallet_entries.some(w=>w.reference_id==='daily-earned-test-withdraw_refund'&&w.amount===11500));
assert.ok(refundHistory.data.wallet_entries.some(w=>w.reference_id==='daily-earned-test-card_redemption_refund'&&w.amount===6000));
assert.ok(refundHistory.data.wallet_entries.some(w=>w.reference_type==='link_race'&&w.amount===300));
sqlite.prepare("DELETE FROM wallet_entries WHERE user_id=? AND id LIKE 'daily-earned-test-%'").run(statsUser);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,statsBalance);
const taskStatsUI=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const totalCard=taskStatsUI.slice(taskStatsUI.indexOf('function taskDashboardCard('),taskStatsUI.indexOf('class="task-security-card"',taskStatsUI.indexOf('function taskDashboardCard('))>0?taskStatsUI.indexOf('class="task-security-card"',taskStatsUI.indexOf('function taskDashboardCard(')):taskStatsUI.indexOf('function taskDashboardCard(')+1000);
assert.ok(totalCard.includes('☑ TỔNG LÚA VƯỢT LINK'));
assert.ok(totalCard.includes('fmt(d.link_lua)'));
assert.ok(!totalCard.includes('fmt(state.me.balance)'));
assert.ok(totalCard.includes('fmt(d.submitted_week)'));
assert.ok(totalCard.includes('taskWeekLabel(d.week_start)'));
assert.ok(totalCard.includes('↻ ĐỔI NGÀY SAU'));
assert.ok(totalCard.includes('taskResetCountdown'));
assert.ok(!totalCard.includes('GIỜ VIỆT NAM'));
{
 const worker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
 const week=new Function(worker.slice(worker.indexOf('function vnWeekStart('),worker.indexOf('const normEmail'))+'\nreturn vnWeekStart;')();
 assert.equal(week(Date.parse('2026-12-06T16:59:59Z')),'2026-11-30');
 assert.equal(week(Date.parse('2026-12-06T17:00:00Z')),'2026-12-07');
 assert.equal(week(Date.parse('2027-01-01T00:00:00Z')),'2026-12-28');
 const funcs=new Function(taskStatsUI.slice(taskStatsUI.indexOf('function taskWeekLabel('),taskStatsUI.indexOf('function taskDashboardCard('))+'\nreturn {taskWeekLabel,taskResetText};')();
 assert.equal(funcs.taskWeekLabel('2026-06-06'),'Từ 6/6/2026');
 const reset=Date.parse('2026-12-06T17:00:00Z');
 assert.equal(funcs.taskResetText(reset-12943000,reset),'03:35:43');
 assert.equal(funcs.taskResetText(reset-1000,reset),'00:00:01');
 assert.equal(funcs.taskResetText(reset,reset),'00:00:00');
 assert.equal(funcs.taskResetText(reset+1000,reset),'00:00:00');
 assert.equal(funcs.taskResetText(reset,reset+86400000),'24:00:00');
 const linkTask=sqlite.prepare("SELECT id FROM tasks WHERE category='link' LIMIT 1").get().id;
 const before=await call('/api/task-dashboard','GET',undefined,cookie);
 const start=Date.parse(before.data.week_start+'T00:00:00+07:00');
 const utc=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
 const insert=sqlite.prepare('INSERT INTO task_completions(id,user_id,task_id,period_key,status,reward,created_at) VALUES(?,?,?,?,?,?,?)');
 for(const [key,status,time] of [['previous','pending',start-1000],['pending','pending',start],['approved','approved',start],['no-credit','approved',start],['rejected','rejected',start],['next','pending',start+7*86400000]]){
  const id='week-stat-fixture-'+key;insert.run(id,statsUser,linkTask,id,status,999,utc(time));
 }
 statsInsert.run('week-stat-fixture-credit',statsUser,137,'Fixture actual reward','task','week-stat-fixture-approved');
 const result=await call('/api/task-dashboard','GET',undefined,cookie);
 assert.equal(result.data.submitted_week,before.data.submitted_week+3);
 assert.equal(result.data.link_lua,before.data.link_lua+137,'Actual ledger reward, not configured or uncredited amount');
 sqlite.prepare("DELETE FROM wallet_entries WHERE id='week-stat-fixture-credit'").run();
 sqlite.prepare("DELETE FROM task_completions WHERE id LIKE 'week-stat-fixture-%'").run();
 assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,statsBalance);
}
console.log('PASS: daily task rewards, actual Link earnings, weekly boundaries and wallet history preserved.');
// Chỉ rút qua ngân hàng (BVBank cũng hỗ trợ số tài khoản có chữ).
// Form cũ và API giả mạo phương thức ZaloPay phải bị từ chối, không trừ ví.
const invalidZaloPhone=await call('/api/withdrawals','POST',{
 amount:10,payment_method:'zalopay',zalopay_phone:'123',zalopay_owner:'NGUYEN VAN A'
},cookie);
assert.equal(invalidZaloPhone.status,400);
const blockedWallet=await call('/api/withdrawals','POST',{
 amount:50000,payment_method:'zalopay',zalopay_phone:'0912345678',zalopay_owner:'NGUYEN VAN A',expected_fee_lua:20000
},cookie);
assert.equal(blockedWallet.status,400);
assert.equal((await call('/api/payout-accounts','POST',{
 payment_method:'zalopay',account_number:'0912345678',account_owner:'NGUYEN VAN A'
},cookie)).status,400);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,115);

// D1 có thể còn giao dịch Ví ZaloPay đã tạo ở phiên bản cũ.
// Chèn bản ghi *chỉ trong cơ sở dữ liệu test* để kiểm tra Admin và lịch sử cũ.
const legacyUser=userMe.data.user.id;
function addLegacyWalletWithdrawal(wid,holdId){
 sqlite.prepare(`INSERT INTO withdrawals
  (id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner)
  VALUES (?,?,?,?,?,?,?,?)`).run(wid,legacyUser,10,1,10,'ZaloPay','0912345678','NGUYEN VAN A');
 sqlite.prepare(`INSERT INTO wallet_entries
  (id,user_id,amount,reason,reference_type,reference_id)
  VALUES (?,?,?,?,?,?)`).run(holdId,legacyUser,-10,'Giữ Lúa rút cũ','withdraw_hold',wid);
}
const oldWalletID='00000000-0000-4000-8000-0000000000aa';
addLegacyWalletWithdrawal(oldWalletID,'00000000-0000-4000-8000-0000000000ba');
const oldWalletAdmin=(await call('/api/admin/withdrawals','GET',undefined,admCookie)).data.withdrawals.find(w=>w.id===oldWalletID);
assert.equal(oldWalletAdmin.payment_method,'zalopay');
assert.equal(oldWalletAdmin.bank_name,'ZaloPay');
assert.equal(oldWalletAdmin.bank_account,'0912345678');
assert.equal((await call('/api/admin/withdrawals/'+oldWalletID,'POST',{status:'approved'},admCookie)).status,200);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,105);
assert.equal((await call('/api/admin/withdrawals/'+oldWalletID,'POST',{status:'invalid_account'},admCookie)).status,200);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,115);
assert.equal((await call('/api/admin/withdrawals/'+oldWalletID,'POST',{status:'invalid_account'},admCookie)).status,409);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,115);

const oldPaidID='00000000-0000-4000-8000-0000000000ab';
addLegacyWalletWithdrawal(oldPaidID,'00000000-0000-4000-8000-0000000000bb');
assert.equal((await call('/api/admin/withdrawals/'+oldPaidID,'POST',{status:'approved'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+oldPaidID,'POST',{status:'paid',admin_note:'GD ZaloPay cu da doi chieu'},admCookie)).status,200);
const legacyPaid=(await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(w=>w.id===oldPaidID);
assert.equal(legacyPaid.status,'paid');
assert.equal(legacyPaid.payment_method,'zalopay');
// Giao dịch lịch sử dưới mức rút hiện hành vẫn tồn tại cho Admin và thành viên
// tự kiểm tra, nhưng KHÔNG được xuất hiện trên thẻ thông báo công khai.
const legacyOneThousandID='00000000-0000-4000-8000-0000000000ac';
sqlite.prepare(`INSERT INTO withdrawals
  (id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status)
  VALUES(?,?,10000,1000,10,'Vietcombank','555544443333','TEST MEMBER','paid')`)
  .run(legacyOneThousandID,legacyUser);
const rotatingPaid=await call('/api/task-dashboard','GET',undefined,cookie);
assert.equal(rotatingPaid.status,200);
assert.equal(rotatingPaid.data.recent_payments.length,1,
 'Only payouts meeting current 5.000 VND minimum are public');
assert.equal(rotatingPaid.data.recent_payments[0].id,w2.data.id);
assert.equal(rotatingPaid.data.latest_payment.vnd_amount,5000,
 'Most recent eligible payment must be at least 5.000 VND');
assert.ok(rotatingPaid.data.recent_payments.every(x=>x.vnd_amount>=5000),
 'Amounts under 5.000 VND, including 1.000 VND, never appear on the public ticker');
assert.ok(!rotatingPaid.data.recent_payments.some(x=>x.id===oldPaidID||x.id===legacyOneThousandID));
assert.ok(rotatingPaid.data.recent_payments.every(x=>!('bank_account' in x)&&!('user_id' in x)));
const legacyAdminPaid=(await call('/api/admin/withdrawals','GET',undefined,admCookie)).data.withdrawals;
assert.equal(legacyAdminPaid.find(x=>x.id===legacyOneThousandID).vnd_amount,1000,
 'Admin audit still retains the historical 1.000 VND paid transaction');
assert.equal(legacyAdminPaid.find(x=>x.id===oldPaidID).status,'paid');
const legacyMemberPaid=(await call('/api/history','GET',undefined,cookie)).data.withdrawals;
assert.equal(legacyMemberPaid.find(x=>x.id===legacyOneThousandID).status,'paid',
 'Member own withdrawal history is not deleted by public display filter');
assert.equal(legacyMemberPaid.find(x=>x.id===oldPaidID).status,'paid',
 'Historic low-value ZaloPay payments stay in member history');
assert.equal(rotatingPaid.data.latest_payment.masked_account,rotatingPaid.data.recent_payments[0].masked_account);

assert.equal((await call('/api/public-paid-announcements','GET',undefined,cookie)).data.recent_payments.length,1,
 'Even one eligible payment remains visible; automatic poll keeps waiting for the next');
const oldEligibleID='00000000-0000-4000-8000-0000000000ad';
sqlite.prepare(`INSERT INTO withdrawals
 (id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status,reviewed_at)
 VALUES (?,?,70000,7000,10,'Vietcombank','444433332222','TEST MEMBER','paid',datetime('now','-1 day'))`)
 .run(oldEligibleID,legacyUser);
const afterOlder=await call('/api/public-paid-announcements','GET',undefined,cookie);
assert.equal(afterOlder.status,200);
assert.deepEqual(afterOlder.data.recent_payments.map(x=>x.id),[oldEligibleID,w2.data.id],
 'A newly loaded historical payment is shown before newer paid withdrawals');
const newestPaidID='00000000-0000-4000-8000-0000000000ae';
sqlite.prepare(`INSERT INTO withdrawals
 (id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status,reviewed_at)
 VALUES (?,?,120000,12000,10,'Vietcombank','666655554444','TEST MEMBER','paid',datetime('now','+1 day'))`)
 .run(newestPaidID,legacyUser);
const afterNewest=await call('/api/public-paid-announcements','GET',undefined,cookie);
assert.equal(afterNewest.status,200);
assert.deepEqual(afterNewest.data.recent_payments.map(x=>x.id),
 [oldEligibleID,w2.data.id,newestPaidID],
 'The public ticker always receives eligible payments oldest -> newest');
assert.ok(afterNewest.data.recent_payments.every(x=>x.vnd_amount>=5000));
assert.ok(afterNewest.data.recent_payments.every(x=>!('bank_account' in x)&&!('user_id' in x)),
 'Only masked bank numbers and no user IDs in public rotation');
const updatedDashboard=await call('/api/task-dashboard','GET',undefined,cookie);
assert.deepEqual(updatedDashboard.data.recent_payments,afterNewest.data.recent_payments,
 'Initial member dashboard and background polling share the same chronological feed');
assert.equal(updatedDashboard.data.latest_payment.vnd_amount,12000);
assert.equal(updatedDashboard.data.latest_payment.at,afterNewest.data.recent_payments[2].at);
assert.equal((await call('/api/history','GET',undefined,cookie)).data.withdrawals
 .find(x=>x.id===legacyOneThousandID).vnd_amount,1000,
 'Filtering the public ticker must not delete old 1,000 VND withdrawal history');


assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,105);
console.log('PASS: new ZaloPay withdrawals and wallet saving blocked; old ZaloPay D1 history/admin approve, pay and refund preserved.'); 
// Biểu phí rút mới tự động theo VND; không phụ thuộc phí rút cố định cũ.
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_fee_lua:'3',card_fee_lua:'7'},admCookie)).status,200);
const feeMeta=await call('/api/meta');
assert.equal(feeMeta.data.withdrawal_fee_lua,0,'Legacy fixed withdrawal fee is not used');
assert.equal(feeMeta.data.withdrawal_fee_vnd,2000);
assert.equal(feeMeta.data.withdrawal_free_from_vnd,25000);
assert.equal(feeMeta.data.withdrawal_min_vnd,5000);
assert.equal(feeMeta.data.min_withdraw_lua,50000,'5,000 VND converts to Lua at configured rate');
assert.equal((await call('/api/admin/settings','PUT',{min_withdraw_lua:'90000'},admCookie)).status,200);
assert.equal((await call('/api/meta')).data.min_withdraw_lua,50000,'Obsolete Admin minimum cannot silently override 5,000 VND policy');
assert.equal((await call('/api/admin/settings','PUT',{min_withdraw_lua:'10'},admCookie)).status,200);
assert.equal((await call('/api/admin/settings','GET',undefined,admCookie)).data.settings.card_fee_lua,'7');
const feeBefore=(await call('/api/me','GET',undefined,cookie)).data.balance;
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:'10000'},cookie)).status,403);
for(const invalid of ['0','-1','1.5','10000001','abc'])assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:invalid},admCookie)).status,400);
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:'30000'},admCookie)).status,200);
assert.equal((await call('/api/meta')).data.withdrawal_min_vnd,30000);
assert.equal((await call('/api/member-overview','GET',undefined,cookie)).data.min_withdraw_lua,300000);
const raisedMin=await call('/api/withdrawals','POST',{amount:250000,expected_fee_lua:0,payment_method:'bank',bank_name:'Vietcombank',bank_account:'1234567890',bank_owner:'NGUYEN VAN A'},cookie);
assert.equal(raisedMin.status,400);
assert.match(raisedMin.data.error||raisedMin.data.message,/30[.,]000/);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:'5000'},admCookie)).status,200);

// Dưới 5.000đ không cho rút, kể cả khi đủ Lúa.
const tooSmall=await call('/api/withdrawals','POST',{
 amount:49990,expected_fee_lua:20000,payment_method:'bank',bank_name:'Vietcombank',
 bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(tooSmall.status,400);
const blockedOldBrowser=await call('/api/withdrawals','POST',{
 amount:50000,payment_method:'bank',bank_name:'Vietcombank',
 bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(blockedOldBrowser.status,409,'Old Safari form cannot bypass a newly required 2,000đ fee');
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
adjustPayoutTestWallet(userMe.data.user.id,70000);
const withFee=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,payment_method:'bank',bank_name:'Vietcombank',
 bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(withFee.status,200,JSON.stringify(withFee));
assert.equal(withFee.data.amount_lua,50000);
assert.equal(withFee.data.fee_lua,20000);
assert.equal(withFee.data.total_lua,70000);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
const feeHistory=(await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(x=>x.id===withFee.data.id);
assert.equal(feeHistory.fee_lua,20000);
assert.equal(feeHistory.vnd_amount,5000,'Fee does not reduce actual transfer amount');
assert.equal((await call('/api/admin/withdrawals','GET',undefined,admCookie)).data.withdrawals.find(x=>x.id===withFee.data.id).fee_lua,20000);

// Changing the minimum leaves an already submitted request and held fee unchanged.
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:'10000'},admCookie)).status,200);
const unchangedWithdrawal=(await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(x=>x.id===withFee.data.id);
assert.equal(unchangedWithdrawal.vnd_amount,5000);
assert.equal(unchangedWithdrawal.fee_lua,20000);
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_min_vnd:'5000'},admCookie)).status,200);
// Admin setting for old fixed fee no longer affects any new request or old held fee.
assert.equal((await call('/api/admin/settings','PUT',{withdrawal_fee_lua:'99999'},admCookie)).status,200);
assert.equal((await call('/api/history','GET',undefined,cookie)).data.withdrawals.find(x=>x.id===withFee.data.id).fee_lua,20000);
assert.equal((await call('/api/admin/withdrawals/'+withFee.data.id,'POST',{status:'rejected',admin_note:'Kiểm thử hoàn số Lúa đầy đủ'},admCookie)).status,200);
adjustPayoutTestWallet(userMe.data.user.id,-70000);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
assert.equal((await call('/api/admin/withdrawals/'+withFee.data.id,'POST',{status:'rejected',admin_note:'Trùng lặp'},admCookie)).status,409);

// 24.999đ vẫn thu đúng 2.000đ, 25.000đ miễn hoàn toàn.
adjustPayoutTestWallet(userMe.data.user.id,269990);
const almostFree=await call('/api/withdrawals','POST',{
 amount:249990,expected_fee_lua:20000,payment_method:'bank',bank_name:'BVBank',
 bank_account:'99ZP123456',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(almostFree.status,200,JSON.stringify(almostFree));
assert.equal(almostFree.data.fee_lua,20000);
assert.equal(almostFree.data.total_lua,269990);
assert.equal((await call('/api/admin/withdrawals/'+almostFree.data.id,'POST',{status:'rejected',admin_note:'Kiểm thử biên 24.999đ'},admCookie)).status,200);
adjustPayoutTestWallet(userMe.data.user.id,-269990);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
adjustPayoutTestWallet(userMe.data.user.id,250000);
const freeWd=await call('/api/withdrawals','POST',{
 amount:250000,expected_fee_lua:0,payment_method:'bank',bank_name:'BIDV',
 bank_account:'1234567890',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(freeWd.status,200,JSON.stringify(freeWd));
assert.equal(freeWd.data.fee_lua,0);
assert.equal(freeWd.data.total_lua,250000);
assert.equal((await call('/api/admin/withdrawals/'+freeWd.data.id,'POST',{status:'rejected',admin_note:'Kiểm thử miễn phí 25.000đ'},admCookie)).status,200);
adjustPayoutTestWallet(userMe.data.user.id,-250000);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);

// STK sai sau khi Admin duyệt vẫn hoàn một lần cả tiền rút lẫn phí.
adjustPayoutTestWallet(userMe.data.user.id,70000);
const feeInvalid=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,payment_method:'bank',bank_name:'BVBank',
 bank_account:'99ZP123456',bank_owner:'NGUYEN VAN A'
},cookie);
assert.equal(feeInvalid.status,200,JSON.stringify(feeInvalid));
assert.equal(feeInvalid.data.total_lua,70000);
assert.equal((await call('/api/admin/withdrawals/'+feeInvalid.data.id,'POST',{status:'approved'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+feeInvalid.data.id,'POST',{status:'invalid_account'},admCookie)).status,200);
adjustPayoutTestWallet(userMe.data.user.id,-70000);
assert.equal((await call('/api/me','GET',undefined,cookie)).data.balance,feeBefore);
assert.equal((await call('/api/admin/settings','PUT',{card_fee_lua:'0'},admCookie)).status,200);
console.log('PASS: 5,000–24,999 VND costs 2,000 VND; 25,000+ is free; legacy fees ignored, refused/invalid requests refund exact held Lua.');
const riskSummary=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.equal(riskSummary.status,200);
assert.ok(Array.isArray(riskSummary.data.repeated_devices));

// Quota theo IP, trình duyệt, tài khoản: mỗi giới hạn do Admin tự thay đổi.
const defaultQuota=await call('/api/admin/settings','GET',undefined,admCookie);
assert.equal(defaultQuota.status,200);
assert.equal(defaultQuota.data.settings.quota_user_tasks_daily,'0');
assert.equal(defaultQuota.data.settings.quota_device_accounts_daily,'1');
assert.equal((await call('/api/admin/settings','PUT',{quota_device_accounts_daily:'2'},admCookie)).status,200);
assert.equal((await call('/api/admin/settings','GET',undefined,admCookie)).data.settings.quota_device_accounts_daily,'1');
assert.equal(defaultQuota.data.settings.quota_ip_accounts_daily,'6');
assert.equal((await call('/api/admin/settings','PUT',{quota_ip_accounts_daily:'200'},admCookie)).status,400);
// General quotas apply to non-link categories only.
sqlite.prepare("UPDATE tasks SET category='other' WHERE id=?").run(taskId);
// Các test quota cũ kiểm tra riêng quy tắc thiết bị và IP theo ngày.
assert.equal((await call('/api/admin/settings','PUT',{
 quota_link_ip_exclusive:'0',quota_link_tasks_ip_24h:'0',
  quota_link_device_exclusive:'0',quota_link_tasks_device_24h:'0'
},admCookie)).status,200);
const otherIP='203.0.113.10';
// A fresh browser isolates this quota fixture from earlier member claims.
const browserID='b9911111-2222-4333-8444-555555555555';
const user2=await call('/api/auth/register','POST',{name:'Người dùng hai',email:'quota2@example.com',password:'test-password-2026',accept_terms:'yes'},'',otherIP,browserID);
assert.equal(user2.status,201,JSON.stringify(user2));
async function claimFor(cookieFor, taskFor, ipFor=otherIP, deviceFor=browserID){
 const startFor=await call('/api/tasks/'+taskFor+'/start','POST',{},cookieFor,ipFor,deviceFor);
 if(startFor.status!==200)return startFor;
 sqlite.prepare('UPDATE task_attempts SET available_at=0 WHERE id=?').run(startFor.data.attempt_id);
 return call('/api/tasks/'+taskFor+'/submit','POST',{
  attempt_id:startFor.data.attempt_id,answer:startFor.data.a+startFor.data.b
 },cookieFor,ipFor,deviceFor);
}
const user2Claim=await claimFor(user2.cookie,taskId);
assert.equal(user2Claim.status,200,JSON.stringify(user2Claim));
const user3=await call('/api/auth/register','POST',{name:'Người dùng ba',email:'quota3@example.com',password:'test-password-2026',accept_terms:'yes'},'',otherIP,browserID);
assert.equal(user3.status,201,JSON.stringify(user3));
const blockedDevice=await call('/api/tasks/'+taskId+'/start','POST',{},user3.cookie,otherIP,browserID);
assert.equal(blockedDevice.status,429,JSON.stringify(blockedDevice));
assert.equal(blockedDevice.data.quota_scope,'device');
assert.equal((await call('/api/me','GET',undefined,user3.cookie,otherIP)).status,200,'Quota không khóa tài khoản');
// Tắt thiết bị để kiểm tra IP độc lập, kể cả khi mã trình duyệt khác.
assert.equal((await call('/api/admin/settings','PUT',{
 quota_device_accounts_daily:'0',quota_ip_accounts_daily:'2'
},admCookie)).status,200);
const differentBrowser='99999999-2222-4333-8444-555555555555';
const blockedIP=await call('/api/tasks/'+taskId+'/start','POST',{},user3.cookie,otherIP,differentBrowser);
assert.equal(blockedIP.status,429,JSON.stringify(blockedIP));
assert.equal(blockedIP.data.quota_scope,'ip');
// Tắt giới hạn IP và hạn chế mỗi tài khoản: tài khoản có 2 nhiệm vụ đã duyệt sẽ bị từ chối.
assert.equal((await call('/api/admin/settings','PUT',{
 quota_ip_accounts_daily:'0',quota_user_tasks_daily:'1'
},admCookie)).status,200);
const extraTask=await call('/api/admin/tasks','POST',{
 title:'Kiểm thử quota theo tài khoản',description:'Nhiệm vụ kiểm thử',
 category:'other',url:'https://example.com',reward:10,min_seconds:5,
 review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
assert.equal(extraTask.status,201,JSON.stringify(extraTask));
assert.equal((await call('/api/admin/settings','GET',undefined,admCookie)).data.settings.quota_user_tasks_daily,'0');
const allowedAccount=await call('/api/tasks/'+extraTask.data.id+'/start','POST',{},cookie,otherIP,browserID);
assert.equal(allowedAccount.status,200,JSON.stringify(allowedAccount));
// Quay về mặc định, không can thiệp dữ liệu ví.
assert.equal((await call('/api/admin/settings','PUT',{
 quota_user_tasks_daily:'0',quota_device_accounts_daily:'1',quota_ip_accounts_daily:'6',
 quota_link_ip_exclusive:'1',quota_link_tasks_ip_24h:'2'
},admCookie)).status,200);
const riskQuota=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.equal(riskQuota.status,200);
assert.ok(riskQuota.data.events.some(e=>e.event_type==='task_quota_denied'));

sqlite.prepare("UPDATE tasks SET category='link' WHERE id=?").run(taskId);
// === Mới: IP giữ cho tài khoản đầu tiên tham gia link trong đúng ngày Việt Nam ===
const linkIp='198.51.100.210',user2Device='22222222-2222-4333-8444-555555555555',
 user3Device='33333333-2222-4333-8444-555555555555';
const linkA=await call('/api/admin/tasks','POST',{
 title:'Link A, quota IP',description:'Link thử A',category:'link',url:'https://example.com/link-a',
 reward:10,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
const linkB=await call('/api/admin/tasks','POST',{
 title:'Link B, quota IP',description:'Link thử B',category:'link',url:'https://example.com/link-b',
 reward:10,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
const linkC=await call('/api/admin/tasks','POST',{
 title:'Link C, quota IP',description:'Link thử C',category:'link',url:'https://example.com/link-c',
 reward:10,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
assert.equal(linkA.status,201);assert.equal(linkB.status,201);assert.equal(linkC.status,201);
assert.equal((await claimFor(user2.cookie,linkA.data.id,linkIp,user2Device)).status,200);
const wrongOwner=await call('/api/tasks/'+linkA.data.id+'/start','POST',{},user3.cookie,linkIp,user3Device);
assert.equal(wrongOwner.status,429,JSON.stringify(wrongOwner));
assert.equal(wrongOwner.data.quota_scope,'link_owner');
const listWrongOwner=await call('/api/tasks','GET',undefined,user3.cookie,linkIp,user3Device);
assert.equal(listWrongOwner.data.link_quota.blocked,null);
assert.equal(listWrongOwner.data.tasks.find(x=>x.id===linkA.data.id).link_blocked,'link_owner');
assert.equal(listWrongOwner.data.tasks.find(x=>x.id===linkB.data.id).link_blocked,null);
assert.equal((await call('/api/me','GET',undefined,user3.cookie,linkIp)).status,200,'Người dùng vẫn đăng nhập được');
assert.equal((await claimFor(user2.cookie,linkB.data.id,linkIp,user2Device)).status,200);
const exceeded2=await call('/api/tasks/'+linkC.data.id+'/start','POST',{},user2.cookie,linkIp,user2Device);
assert.equal(exceeded2.status,200,JSON.stringify(exceeded2)); // No global cap after two links.
// Đúng ngày Việt Nam: sau khi các lượt trên IP đều đã cũ, tài khoản thứ hai có thể thực hiện.
sqlite.prepare("UPDATE task_completions SET created_at=datetime('now','-25 hours') WHERE ip=?").run(linkIp);
// Simulate the old day for unconsumed reservations as well, not just completions.
sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-25 hours'),expires_at=? WHERE id=?").run(Date.now()-3600000,exceeded2.data.attempt_id);
assert.equal((await claimFor(user3.cookie,linkC.data.id,linkIp,user3Device)).status,200);
// Hai điện thoại cùng một dải IPv6 /64 (host khác nhau) vẫn bị giới hạn cùng IP mạng.
const v6Task1=await call('/api/admin/tasks','POST',{
 title:'Kiểm tra IPv6 A',description:'Một thiết bị A dùng IPv6',
 category:'link',url:'https://example.com/ipv6-a',reward:10,min_seconds:5,
 review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
const v6Task2=await call('/api/admin/tasks','POST',{
 title:'Kiểm tra IPv6 B',description:'Một thiết bị B dùng IPv6',
 category:'link',url:'https://example.com/ipv6-b',reward:10,min_seconds:5,
 review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
assert.equal(v6Task1.status,201);assert.equal(v6Task2.status,201);
const v6IPa='2401:d800:f641:5dcd:b19f:6845:c9c4:af71';
const v6IPb='2401:d800:f641:5dcd:abcd:1234:5678:9abc';
assert.equal((await claimFor(user2.cookie,v6Task1.data.id,v6IPa,user2Device)).status,200);
const sharedV6=await call('/api/tasks/'+v6Task1.data.id+'/start','POST',{},user3.cookie,v6IPb,user3Device);
assert.equal(sharedV6.status,429,JSON.stringify(sharedV6));
assert.equal(sharedV6.data.quota_scope,'link_owner');
// Dải IPv6 /64 khác có thể bắt đầu lại, vẫn chịu các quota toàn hệ thống.
const differentV6='2401:d800:f641:5dce:abcd:1234:5678:9abc';
assert.equal((await claimFor(user3.cookie,v6Task2.data.id,differentV6,user3Device)).status,200);
// Khi đang chờ duyệt, một tài khoản khác dùng cùng IP tạm thời cũng không được gửi.
const pendingTask=await call('/api/admin/tasks','POST',{
 title:'Link cần duyệt thủ công',description:'Chờ Admin xét bằng chứng',
 category:'link',url:'https://example.com/manual-ip',reward:10,min_seconds:5,
 review_mode:'manual',repeat_policy:'once',is_active:true
},admCookie);
const pendingTask2=await call('/api/admin/tasks','POST',{
 title:'Link cho người khác',description:'Kiểm tra giữ chỗ khi chờ duyệt',
 category:'link',url:'https://example.com/after-pending',reward:10,min_seconds:5,
 review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
assert.equal(pendingTask.status,201);assert.equal(pendingTask2.status,201);
const pendingIP='198.51.100.240';
const pendingStart=await call('/api/tasks/'+pendingTask.data.id+'/start','POST',{},user2.cookie,pendingIP,user2Device);
assert.equal(pendingStart.status,200);
sqlite.prepare('UPDATE task_attempts SET available_at=0 WHERE id=?').run(pendingStart.data.attempt_id);
const pendingDirect=await call('/api/tasks/'+pendingTask.data.id+'/submit','POST',{
 attempt_id:pendingStart.data.attempt_id,answer:pendingStart.data.a+pendingStart.data.b,
 evidence:'Bằng chứng kiểm thử bằng liên kết https://example.com/test-pending'
},user2.cookie,pendingIP,user2Device);
assert.equal(pendingDirect.status,409,'Manual Link cannot use old direct-submit route');
const pendingLanding=await call('/api/tasks/'+pendingTask.data.id+'/return','POST',{},user2.cookie,pendingIP,user2Device);
assert.equal(pendingLanding.status,200,JSON.stringify(pendingLanding));
const pendingSubmit=await call('/api/tasks/'+pendingTask.data.id+'/return','POST',{
 attempt_id:pendingLanding.data.attempt_id,answer:pendingLanding.data.a+pendingLanding.data.b
},user2.cookie,pendingIP,user2Device);
assert.equal(pendingSubmit.status,200,JSON.stringify(pendingSubmit));
assert.equal(pendingSubmit.data.status,'pending');
const pendingBlocked=await call('/api/tasks/'+pendingTask.data.id+'/start','POST',{},user3.cookie,pendingIP,user3Device);
assert.equal(pendingBlocked.status,429);
assert.equal(pendingBlocked.data.quota_scope,'link_owner');
assert.equal((await claimFor(user3.cookie,pendingTask2.data.id,pendingIP,user3Device)).status,200,'Pending on one task must not block another task');
const pendingRecord=sqlite.prepare('SELECT id FROM task_completions WHERE user_id=(SELECT user_id FROM task_completions WHERE task_id=? LIMIT 1) AND task_id=? ORDER BY created_at DESC LIMIT 1').get(pendingTask.data.id,pendingTask.data.id);
const rejection=await call('/api/admin/reviews/'+pendingRecord.id,'POST',{status:'rejected'},admCookie);
assert.equal(rejection.status,200);
assert.equal((await call('/api/tasks/'+pendingTask.data.id+'/start','POST',{},user3.cookie,pendingIP,user3Device)).status,429,'A recorded CAPTCHA arrival keeps IP ownership even if the submission is rejected');
// Kiểm thử Admin đặt một nhiệm vụ link cho cùng tài khoản làm 2 lần trong ngày Việt Nam.
assert.equal((await call('/api/admin/settings','PUT',{quota_link_tasks_ip_24h:'4'},admCookie)).status,200);
const twice=await call('/api/admin/tasks','POST',{
 title:'Link cho làm hai lượt',description:'Làm được 2 lượt trong ngày Việt Nam',
 category:'link',url:'https://example.com/twice',reward:10,min_seconds:5,
 review_mode:'auto',repeat_policy:'once',is_active:true,link_24h_limit:2
},admCookie);
assert.equal(twice.status,201,JSON.stringify(twice));
const twiceIP='198.51.100.230';
assert.equal((await claimFor(user2.cookie,twice.data.id,twiceIP,user2Device)).status,200);
let oneOfTwo=await call('/api/tasks','GET',undefined,user2.cookie,twiceIP,user2Device);
assert.equal(oneOfTwo.data.tasks.find(x=>x.id===twice.data.id).link_24h_count,1);
assert.equal(oneOfTwo.data.tasks.find(x=>x.id===twice.data.id).my_status,null);
assert.equal((await claimFor(user2.cookie,twice.data.id,twiceIP,user2Device)).status,200);
const thirdOfTwo=await call('/api/tasks/'+twice.data.id+'/start','POST',{},user2.cookie,twiceIP,user2Device);
assert.equal(thirdOfTwo.status,429,JSON.stringify(thirdOfTwo));
assert.equal(thirdOfTwo.data.quota_scope,'link_task_limit');
// Giữ nguyên ví, chỉ đặt lại thời điểm thử nghiệm.
sqlite.prepare("UPDATE task_completions SET created_at=datetime('now','-25 hours') WHERE task_id=?").run(twice.data.id);
assert.equal((await claimFor(user2.cookie,twice.data.id,twiceIP,user2Device)).status,200);
assert.equal((await call('/api/admin/settings','PUT',{quota_link_tasks_ip_24h:'2'},admCookie)).status,200);
assert.equal((await call('/api/admin/settings','PUT',{quota_link_ip_exclusive:'8'},admCookie)).status,400);
// Nhiệm vụ khác loại không chịu giới hạn link IP.
const otherCategory=await call('/api/admin/tasks','POST',{
 title:'Nhiệm vụ khác loại',description:'Kiểm thử loại khác',category:'other',
 url:'',reward:1,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true
},admCookie);
assert.equal(otherCategory.status,201);
assert.equal((await claimFor(user2.cookie,otherCategory.data.id,linkIp,user2Device)).status,200);
const change=await call('/api/me/password','POST',{old_password:'user-password-2026',new_password:'My-new-2026-password'},cookie,'203.0.113.10');
assert.equal(change.status,200);
assert.equal((await call('/api/me','GET',undefined,cookie,'203.0.113.10')).status,401);
const newLogin=await call('/api/auth/login','POST',{email:'user@example.com',password:'My-new-2026-password'},'','203.0.113.10');
assert.equal(newLogin.status,200);
assert.ok(newLogin.cookie);

 // Nhiệm vụ App dùng schema cũ, bắt buộc ảnh và Admin duyệt.
 const appBad=await call('/api/admin/tasks','POST',{title:'App thử tự động',category:'app',url:'https://example.com/app',app_referral_code:'REF123',reward:30,min_seconds:5,review_mode:'auto',repeat_policy:'once',is_active:true},admCookie);
 assert.equal(appBad.status,400);
 const appTask=await call('/api/admin/tasks','POST',{title:'App nhập mã',category:'app',url:'https://example.com/app',app_referral_code:'REF123',reward:30,min_seconds:5,review_mode:'manual',repeat_policy:'once',is_active:true},admCookie);
 assert.equal(appTask.status,201,JSON.stringify(appTask));
 const appTaskID=appTask.data.id, appIP='198.51.100.251';
 assert.equal(sqlite.prepare('SELECT category FROM tasks WHERE id=?').get(appTaskID).category,'other');
 const appList=await call('/api/tasks','GET',undefined,user2.cookie,appIP,user2Device);
 assert.equal(appList.data.tasks.find(t=>t.id===appTaskID).category,'app');
 assert.equal(appList.data.tasks.find(t=>t.id===appTaskID).app_referral_code,'REF123');
 const appStart=await call('/api/tasks/'+appTaskID+'/start','POST',{},user2.cookie,appIP,user2Device);
 assert.equal(appStart.status,200,JSON.stringify(appStart));
 assert.equal(appStart.data.category,'app');
 assert.ok(appStart.data.available_at<=Date.now());
 sqlite.prepare('UPDATE task_attempts SET available_at=? WHERE id=?').run(Date.now()+60000,appStart.data.attempt_id);
 const missingPhoto=await call('/api/tasks/'+appTaskID+'/submit','POST',{attempt_id:appStart.data.attempt_id,answer:appStart.data.a+appStart.data.b},user2.cookie,appIP,user2Device);
 assert.equal(missingPhoto.status,400);
 const jpg=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.alloc(1300)]).toString('base64');
 const submitted=await call('/api/tasks/'+appTaskID+'/submit','POST',{attempt_id:appStart.data.attempt_id,answer:appStart.data.a+appStart.data.b,evidence:'Đã nhập mã REF123',photo:'data:image/jpeg;base64,'+jpg},user2.cookie,appIP,user2Device);
 assert.equal(submitted.status,200,JSON.stringify(submitted));
 assert.equal(submitted.data.status,'pending');
 const proofId=sqlite.prepare('SELECT id FROM task_completions WHERE task_id=?').get(appTaskID).id;
 const reviewList=await call('/api/admin/reviews','GET',undefined,admCookie);
 const proof=reviewList.data.reviews.find(r=>r.id===proofId);
 assert.equal(proof.has_photo,1);
 assert.equal(proof.evidence,'Đã nhập mã REF123');
 assert.ok(!JSON.stringify(reviewList.data).includes(jpg));
 assert.equal((await call('/api/admin/reviews/'+proofId+'/photo','GET',undefined,admCookie)).status,200);
 assert.equal((await call('/api/admin/reviews/'+proofId+'/photo','GET',undefined,user2.cookie)).status,403);
 assert.ok(!JSON.stringify((await call('/api/history','GET',undefined,user2.cookie)).data).includes(jpg));
 assert.equal((await call('/api/admin/reviews/'+proofId,'POST',{status:'approved'},admCookie)).status,200);
 assert.equal((await call('/api/admin/reviews/'+proofId,'POST',{status:'approved'},admCookie)).status,409);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=? AND reference_type='task'").get(proofId).n,1);
 // Chỉ Admin được xóa ảnh và bằng chứng đã xử lý; không được xóa khi chưa duyệt.
 const memberDeletion=await call('/api/admin/reviews/'+proofId+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},user2.cookie);
 assert.equal(memberDeletion.status,403);
 const missingDeleteConfirm=await call('/api/admin/reviews/'+proofId+'/erase-evidence','POST',{},admCookie);
 assert.equal(missingDeleteConfirm.status,400);
 const deleteProof=await call('/api/admin/reviews/'+proofId+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},admCookie);
 assert.equal(deleteProof.status,200,JSON.stringify(deleteProof));
 const proofRowAfter=sqlite.prepare('SELECT status,reward,evidence FROM task_completions WHERE id=?').get(proofId);
 assert.equal(proofRowAfter.status,'approved');
 assert.equal(proofRowAfter.reward,30);
 assert.equal(proofRowAfter.evidence,'EVIDENCE_REMOVED_V1');
 assert.equal((await call('/api/admin/reviews/'+proofId+'/photo','GET',undefined,admCookie)).status,404);
 const reviewsAfterDelete=await call('/api/admin/reviews','GET',undefined,admCookie);
 const sanitizedRecord=reviewsAfterDelete.data.reviews.find(c=>c.id===proofId);
 assert.equal(sanitizedRecord.has_photo,0);
 assert.equal(sanitizedRecord.has_evidence,0);
 assert.equal(sanitizedRecord.evidence_removed,1);
 assert.equal(sanitizedRecord.evidence,'');
 assert.equal((await call('/api/admin/reviews/'+proofId+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},admCookie)).status,409);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_id=? AND reference_type='task'").get(proofId).n,1);
 const waitingProof=sqlite.prepare("SELECT id FROM task_completions WHERE status='pending' AND evidence <> '' LIMIT 1").get();
 if(waitingProof){
  assert.equal((await call('/api/admin/reviews/'+waitingProof.id+'/erase-evidence','POST',{confirm:'DELETE_EVIDENCE'},admCookie)).status,409);
  assert.notEqual(sqlite.prepare('SELECT evidence FROM task_completions WHERE id=?').get(waitingProof.id).evidence,'EVIDENCE_REMOVED_V1');
 }
 const pendingBeforeCleanup=sqlite.prepare("SELECT COUNT(*) n FROM task_completions WHERE status='pending'").get().n;
 const approvedBalanceBeforeCleanup=(await call('/api/me','GET',undefined,user2.cookie,appIP,user2Device)).data.balance;
 const trackedTables=['users','tasks','task_completions','wallet_entries','withdrawals'];
 const rowCountsBefore=Object.fromEntries(trackedTables.map(t=>[t,sqlite.prepare('SELECT COUNT(*) AS n FROM '+t).get().n]));
 const scopeSQL="status='approved' AND task_id IN (SELECT id FROM tasks WHERE category='app' OR (category='other' AND EXISTS (SELECT 1 FROM settings ss WHERE ss.key='app_referral_code:'||tasks.id AND ss.value<>''))) AND evidence<>'ADMIN_REVIEW_CLEARED_V1'";
 const beforeCleanup=sqlite.prepare("SELECT COUNT(*) n FROM task_completions WHERE "+scopeSQL).get().n;
 assert.ok(beforeCleanup>=1);
 const outsideBefore=sqlite.prepare("SELECT id,evidence,status,reward FROM task_completions WHERE NOT ("+scopeSQL+") ORDER BY id").all();
 const outsideIds=new Set(outsideBefore.map(x=>x.id));
 const serverPreview=await call('/api/admin/reviews?category=app&status=approved','GET',undefined,admCookie);
 assert.equal(serverPreview.data.processed_evidence_count,beforeCleanup);
 const eraseBody={confirm:'DELETE_REVIEWED_EVIDENCE',expected_count:beforeCleanup,status:'approved',category:'app'};
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',{...eraseBody,confirm:'wrong'},admCookie)).status,400);
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',eraseBody,user2.cookie)).status,403);
 assert.equal((await call('/api/admin/reviews/erase-processed','POST',{confirm:'DELETE_REVIEWED_EVIDENCE',expected_count:beforeCleanup},admCookie)).status,400,'Legacy unscoped bulk deletion must fail.');
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',{confirm:'DELETE_REVIEWED_EVIDENCE',expected_count:beforeCleanup},admCookie)).status,400);
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',{...eraseBody,status:'pending'},admCookie)).status,400);
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',{...eraseBody,expected_count:beforeCleanup+1},admCookie)).status,409);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM task_completions WHERE "+scopeSQL).get().n,beforeCleanup);
 const bulkDeletion=await call('/api/admin/reviews/erase-scoped','POST',eraseBody,admCookie);
 assert.equal(bulkDeletion.status,200,JSON.stringify(bulkDeletion));
 assert.equal(bulkDeletion.data.deleted,beforeCleanup);
 assert.deepEqual(Object.fromEntries(trackedTables.map(t=>[t,sqlite.prepare('SELECT COUNT(*) AS n FROM '+t).get().n])),rowCountsBefore);
 assert.deepEqual(sqlite.prepare("SELECT id,evidence,status,reward FROM task_completions ORDER BY id").all().filter(x=>outsideIds.has(x.id)),outsideBefore,'Other review status/category and pending evidence must be unchanged.');
 const cleanPreview=await call('/api/admin/reviews?category=app&status=approved','GET',undefined,admCookie);
 assert.equal(cleanPreview.data.processed_evidence_count,0);
 assert.equal(cleanPreview.data.total,0);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM task_completions WHERE status='pending'").get().n,pendingBeforeCleanup);
 assert.equal(sqlite.prepare("SELECT evidence FROM task_completions WHERE id=?").get(proofId).evidence,'ADMIN_REVIEW_CLEARED_V1');
 assert.equal((await call('/api/admin/reviews/'+proofId+'/photo','GET',undefined,admCookie)).status,404);
 assert.equal((await call('/api/admin/reviews/erase-scoped','POST',{...eraseBody,id:proofId,expected_count:1},admCookie)).status,409);
 assert.equal((await call('/api/me','GET',undefined,user2.cookie,appIP,user2Device)).data.balance,approvedBalanceBeforeCleanup);
 assert.equal((await call('/api/tasks/'+appTaskID+'/start','POST',{},user2.cookie,appIP,user2Device)).status,409);
 console.log('PASS: admin-only individual/bulk proof deletion, pending protection, unchanged Lúa ledger and lost-proof 404.');


 // Chống email tạm thời, biến thể Gmail và đăng ký trùng.
 const badMail=await call('/api/auth/register','POST',{name:'Thành viên thử',email:'try@yopmail.com',password:'test-password-2026',accept_terms:'yes'},'','192.0.2.101');
 assert.equal(badMail.status,400,JSON.stringify(badMail));
 const gmail1=await call('/api/auth/register','POST',{name:'Google cũ',email:'first.last@gmail.com',password:'test-password-2026',accept_terms:'yes'},'','192.0.2.102','a1111111-2222-4333-8444-555555555555');
 assert.equal(gmail1.status,201,JSON.stringify(gmail1));
 const gmailAlias=await call('/api/auth/register','POST',{name:'Bản sao Gmail',email:'firstlast+tag@googlemail.com',password:'test-password-2026',accept_terms:'yes'},'','192.0.2.103','a2222222-2222-4333-8444-555555555555');
 assert.equal(gmailAlias.status,409,JSON.stringify(gmailAlias));
 const gmailCode=sqlite.prepare("SELECT value FROM settings WHERE key LIKE 'gmail_claim:%' LIMIT 1").get();
 assert.ok(gmailCode,'Email Gmail gốc có khóa chống trùng.');

 // Mô phỏng chữ ký Google RS256 bằng khóa thử ngẫu nhiên; KHÔNG gọi mạng trong kiểm thử.
 env.GOOGLE_CLIENT_ID='google-test-client.apps.googleusercontent.com';
 env.GOOGLE_CLIENT_SECRET='google-test-secret';
 env.GOOGLE_REDIRECT_URI=origin+'/api/auth/google/callback';
 const {publicKey,privateKey}=await crypto.subtle.generateKey({
  name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
  publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'
 },true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',publicKey),kid:'test-google-key',alg:'RS256',use:'sig'};
 const encode64=value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url');
 async function mockJwt(nonce,email,sub,verified=true){
   const header=encode64({alg:'RS256',typ:'JWT',kid:'test-google-key'});
   const payload=encode64({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,
     exp:Math.floor(Date.now()/1000)+3600,iat:Math.floor(Date.now()/1000),
     nonce,email,email_verified:verified,name:'Thành viên Google',sub});
   const signed=new TextEncoder().encode(header+'.'+payload);
   const signature=await crypto.subtle.sign({name:'RSASSA-PKCS1-v1_5'},privateKey,signed);
   return header+'.'+payload+'.'+Buffer.from(signature).toString('base64url');
 }
 let googleMock={nonce:'',email:'google.member@gmail.com',sub:'google-id-123456789'};
 const priorFetch=globalThis.fetch;
 globalThis.fetch=async function(url){
  const address=String(url);
  if(address==='https://oauth2.googleapis.com/token')
   return new Response(JSON.stringify({id_token:await mockJwt(googleMock.nonce,googleMock.email,googleMock.sub,googleMock.verified!==false)}),{status:200,headers:{'Content-Type':'application/json'}});
  if(address==='https://www.googleapis.com/oauth2/v3/certs')
   return new Response(JSON.stringify({keys:[jwk]}),{status:200,headers:{'Content-Type':'application/json'}});
  throw new Error('Ngoài danh sách máy chủ Google thử nghiệm: '+address);
 };
 async function googleFlow(intent,email,sub,existingCookie='',ip='192.0.2.150'){
  const device='b1111111-2222-4333-8444-555555555555';
  const startGoogle=await call('/api/auth/google/start','POST',{intent,...(intent==='register'?{accept_terms:'yes'}:{})},existingCookie,ip,device);
  assert.equal(startGoogle.status,200,JSON.stringify(startGoogle));
  const googleUrl=new URL(startGoogle.data.url);
  assert.equal(googleUrl.hostname,'accounts.google.com');
  googleMock={nonce:googleUrl.searchParams.get('nonce'),email,sub,verified:true};
  const cookie=[startGoogle.cookie,existingCookie].filter(Boolean).join('; ');
  const callback=new Request(origin+'/api/auth/google/callback?state='+encodeURIComponent(googleUrl.searchParams.get('state'))+'&code=test-real-length-code',{
   headers:{Cookie:cookie,'CF-Connecting-IP':ip,'X-TL-Device':device}
  });
  const response=await worker.fetch(callback,env);
  return {response,redirect:response.headers.get('Location'),cookies:response.headers.getSetCookie()};
 }
 assert.equal((await call('/api/meta')).data.google_auth_enabled,true);
 const gmailPasswordDenied=await call('/api/auth/register','POST',{name:'Gmail mới',email:'brand.new@gmail.com',password:'test-password-2026',accept_terms:'yes'},'','192.0.2.105');
 assert.equal(gmailPasswordDenied.status,400);
 const createdGoogle=await googleFlow('register','google.member@gmail.com','google-id-123456789','','192.0.2.150');
 assert.equal(createdGoogle.response.status,303);
 assert.equal(createdGoogle.redirect,'/');
 const googleSession=createdGoogle.cookies.find(x=>x.startsWith('kl_session='));
 assert.ok(googleSession,'Google tạo cookie đăng nhập thật, không dựa vào giao diện.');
 const googleCookieValue=googleSession.split(';')[0];
 const googleMe=await call('/api/me','GET',undefined,googleCookieValue,'192.0.2.150');
 assert.equal(googleMe.status,200,JSON.stringify(googleMe));
 assert.equal(googleMe.data.user.email,'google.member@gmail.com');
 assert.equal(googleMe.data.google_linked,true);
 const reLogin=await googleFlow('login','google.member@gmail.com','google-id-123456789','','192.0.2.150');
 assert.equal(reLogin.response.status,303);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM users WHERE email=?').get('google.member@gmail.com').n,1);
 const noAutoMerge=await googleFlow('register','firstlast@gmail.com','google-id-987654321','','192.0.2.151');
 assert.equal(noAutoMerge.redirect,'/?google_error=email_exists');
 const legacyLink=await googleFlow('link','firstlast@gmail.com','google-id-987654321',gmail1.cookie,'192.0.2.151');
 assert.equal(legacyLink.response.status,303);
 assert.equal(legacyLink.redirect,'/');
 const linked=await call('/api/me','GET',undefined,gmail1.cookie,'192.0.2.102');
 assert.equal(linked.data.google_linked,true);
 const linkedLogin=await googleFlow('login','firstlast@gmail.com','google-id-987654321','','192.0.2.151');
 assert.equal(linkedLogin.redirect,'/');
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE email IN ('first.last@gmail.com','firstlast@gmail.com')").get().n,1);
 const expiredFlow=await worker.fetch(new Request(origin+'/api/auth/google/callback?state=bad&code=anythinglong'),env);
 assert.equal(expiredFlow.headers.get('Location'),'/?google_error=expired');
 globalThis.fetch=priorFetch;

await worker.scheduled({cron:'0 2 * * *'},env); // Xác nhận tác vụ dọn dẹp hoạt động trong mô phỏng.
console.log('PASS: link IP theo ngày Việt Nam, bỏ tổng 2 lượt/IP, giữ lượt riêng từng nhiệm vụ, quota chống nhiều tài khoản/IP/trình duyệt, Admin cấu hình, tài khoản không bị khóa, admin setup một lần, thành viên, giới thiệu, CAPTCHA đổi câu hỏi, chờ thời gian, cộng Lúa một lần, điểm danh, giữ/hoàn Lúa, duyệt bằng chứng, chống duyệt trùng, phân quyền, lịch sử.');

// Video continues to enforce its configured wait on the server.
const videoTask=await call('/api/admin/tasks','POST',{title:'Video giữ thời gian',category:'video',url:'https://example.com/video',reward:1,min_seconds:60,review_mode:'auto',repeat_policy:'once',is_active:true},admCookie);
assert.equal(videoTask.status,201,JSON.stringify(videoTask));
const videoStart=await call(`/api/tasks/${videoTask.data.id}/start`,'POST',{},admCookie,'198.51.100.252','a1111111-2222-4333-8444-555555555555');
assert.equal(videoStart.status,200,JSON.stringify(videoStart));
const va=videoStart.data;
assert.ok(va.available_at>Date.now());
const videoEarly=await call(`/api/tasks/${videoTask.data.id}/submit`,'POST',{attempt_id:va.attempt_id,answer:va.a+va.b},admCookie,'198.51.100.252','a1111111-2222-4333-8444-555555555555');
assert.equal(videoEarly.status,425,JSON.stringify(videoEarly));
sqlite.prepare('UPDATE task_attempts SET available_at=0 WHERE id=?').run(va.attempt_id);
const videoDone=await call(`/api/tasks/${videoTask.data.id}/submit`,'POST',{attempt_id:va.attempt_id,answer:va.a+va.b},admCookie,'198.51.100.252','a1111111-2222-4333-8444-555555555555');
assert.equal(videoDone.status,200,JSON.stringify(videoDone));
console.log('PASS: App/Link/Other submit without wait, legacy attempts accepted, Video wait enforced.');

// Daily link ownership: two accounts, different devices, shared network; no total cap.
const sharedIP='203.0.113.240';
const phone1='f1111111-2222-4333-8444-555555555555',phone2='f2222222-2222-4333-8444-555555555555';
const firstPhone=await call('/api/auth/register','POST',{name:'Phone One',email:'phoneone@example.com',password:'test-password-2026',accept_terms:'yes'},'',sharedIP,phone1);
const secondPhone=await call('/api/auth/register','POST',{name:'Phone Two',email:'phonetwo@example.com',password:'test-password-2026',accept_terms:'yes'},'',sharedIP,phone2);
assert.equal(firstPhone.status,201);assert.equal(secondPhone.status,201);
await call('/api/admin/settings','PUT',{quota_user_tasks_daily:'1',quota_device_accounts_daily:'1',quota_ip_accounts_daily:'1',quota_link_ip_exclusive:'1',quota_link_device_exclusive:'1',quota_link_tasks_ip_24h:'2',quota_link_tasks_device_24h:'2'},admCookie);
const effectiveSettings=await call('/api/admin/settings','GET',undefined,admCookie);
assert.equal(effectiveSettings.data.settings.quota_link_tasks_ip_24h,'0','Ignore retired saved total caps');
assert.equal(effectiveSettings.data.settings.quota_link_tasks_device_24h,'0');
const ten=[];
for(let i=0;i<10;i++){
 const t=await call('/api/admin/tasks','POST',{title:'Shared network task '+i,category:'link',url:'https://example.com/'+i,reward:1,review_mode:'auto',repeat_policy:'daily',link_24h_limit:i===0?2:1,is_active:true},admCookie);
 assert.equal(t.status,201);ten.push(t.data.id);
}
// A shared network can start the same task until the first recorded return/completion.
const preopened=await call('/api/tasks/'+ten[0]+'/start','POST',{},firstPhone.cookie,sharedIP,phone1);
assert.equal(preopened.status,200,JSON.stringify(preopened));
const earlyBlocked=await call('/api/tasks/'+ten[0]+'/start','POST',{},secondPhone.cookie,sharedIP,phone2);
assert.equal(earlyBlocked.status,200,JSON.stringify(earlyBlocked));
assert.notEqual(earlyBlocked.data.attempt_id,preopened.data.attempt_id);
assert.equal((await call('/api/tasks','GET',undefined,secondPhone.cookie,sharedIP,phone2)).data.tasks.find(t=>t.id===ten[0]).url,'','Member listing must not expose provider URL before start');
const earlyDeviceBlocked=await call('/api/tasks/'+ten[1]+'/start','POST',{},secondPhone.cookie,'203.0.113.241',phone1);
assert.equal(earlyDeviceBlocked.status,429,JSON.stringify(earlyDeviceBlocked));
assert.equal(earlyDeviceBlocked.data.quota_scope,'link_reserved_browser');
assert.equal(earlyDeviceBlocked.data.task_url,undefined);
const earlyAlerts=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.ok(!earlyAlerts.data.link_alerts.some(r=>r.stage==='start'&&r.reason==='link_reserved_ip'&&r.related_attempt_id===preopened.data.attempt_id));
assert.equal((await call('/api/tasks/'+ten[0]+'/submit','POST',{attempt_id:preopened.data.attempt_id,answer:preopened.data.a+preopened.data.b},firstPhone.cookie,sharedIP,phone1)).status,200);
assert.equal((await call('/api/tasks/'+ten[0]+'/submit','POST',{attempt_id:earlyBlocked.data.attempt_id,answer:earlyBlocked.data.a+earlyBlocked.data.b},secondPhone.cookie,sharedIP,phone2)).status,429);
assert.equal((await call('/api/me','GET',undefined,secondPhone.cookie,sharedIP,phone2)).data.balance,0);
const blocked=await call('/api/tasks/'+ten[0]+'/start','POST',{},secondPhone.cookie,sharedIP,phone2);
assert.equal(blocked.status,429);assert.equal(blocked.data.quota_scope,'link_owner');
assert.match(blocked.data.error,/nhiệm vụ này/);
const openList=await call('/api/tasks','GET',undefined,secondPhone.cookie,sharedIP,phone2);
assert.equal(openList.data.tasks.find(t=>t.id===ten[0]).link_blocked,'link_owner');
assert.ok(ten.slice(1).every(id=>openList.data.tasks.find(t=>t.id===id).link_blocked===null));
// Second phone can use another task on the same IP; first phone then cannot.
assert.equal((await claimFor(secondPhone.cookie,ten[1],sharedIP,phone2)).status,200);
assert.equal((await call('/api/tasks/'+ten[1]+'/start','POST',{},firstPhone.cookie,sharedIP,phone1)).data.quota_scope,'link_owner');
assert.equal((await claimFor(firstPhone.cookie,ten[0],sharedIP,phone1)).status,200);
assert.equal((await claimFor(firstPhone.cookie,ten[0],sharedIP,phone1)).data.quota_scope,'link_task_limit');
for(const task of ten.slice(2))assert.equal((await claimFor(firstPhone.cookie,task,sharedIP,phone1)).status,200);
assert.equal((await call('/api/me','GET',undefined,firstPhone.cookie,sharedIP,phone1)).data.balance,10);
const sameDeviceNewIP=await call('/api/tasks/'+ten[2]+'/start','POST',{},secondPhone.cookie,'203.0.113.241',phone1);
assert.equal(sameDeviceNewIP.status,429);assert.equal(sameDeviceNewIP.data.quota_scope,'link_browser_owner');
const blockedList=await call('/api/tasks','GET',undefined,secondPhone.cookie,sharedIP,phone2);
assert.equal(blockedList.data.link_quota.reset_at_hour,0);
assert.ok(ten.filter((_,i)=>i!==1).every(id=>blockedList.data.tasks.find(t=>t.id===id).link_blocked==='link_owner'));
const warnings=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.ok(warnings.data.link_alerts.some(r=>r.email==='phonetwo@example.com'&&r.owner_email==='phoneone@example.com'&&r.task_title==='Shared network task 0'));
assert.equal((await call('/api/admin/risk-events','GET',undefined,secondPhone.cookie,sharedIP,phone2)).status,403);
// Previous VN day, even if less than 24 hours ago: ownership and daily counts reset.
const firstUserId=sqlite.prepare('SELECT id FROM users WHERE email=?').get('phoneone@example.com').id;
sqlite.prepare("UPDATE task_completions SET created_at=datetime('now','+7 hours','start of day','-7 hours','-1 second') WHERE user_id=?").run(firstUserId);
assert.equal((await claimFor(secondPhone.cookie,ten[0],sharedIP,phone2)).status,200);
const nextDayList=await call('/api/tasks','GET',undefined,secondPhone.cookie,sharedIP,phone2);
assert.equal(nextDayList.data.tasks.find(t=>t.id===ten[0]).link_24h_count,1);
console.log('PASS: shared IP ownership per task in both directions; remaining per-task slots protected; changed IP/same device blocked; midnight reset; named Admin alerts; Admin-only access.');

const passive=await call('/api/tasks','GET',undefined,firstPhone.cookie,sharedIP,phone1);
assert.equal(passive.data.link_quota.blocked,null);
assert.equal(passive.data.tasks.find(t=>t.id===ten[0]).link_blocked,'link_owner');
const countPassive=()=>sqlite.prepare("SELECT COUNT(*) n FROM risk_events WHERE user_id=? AND detail=?").get(firstUserId,'link_owner:'+ten[0]+'|list').n;
const beforePassive=countPassive();assert.ok(beforePassive>=1);
await call('/api/tasks','GET',undefined,firstPhone.cookie,sharedIP,phone1);
assert.equal(countPassive(),beforePassive,'Refresh does not duplicate daily shared-IP warning');
console.log('PASS: passive shared-IP warning appears when listing tasks, deduplicated per day.');

// ==== Cảnh báo IP thật và trạng thái tài khoản tạm khóa/chi trả ====
const networkMembers=[];
for(let i=0;i<5;i++){
 const member=await call('/api/auth/register','POST',{
   name:'Network Member '+i,email:'network-member-'+i+'@example.com',
   password:'network-test-password-2026',accept_terms:'yes'
 },'','198.51.100.'+(31+i),'c0000000-2222-4333-8444-00000000000'+i);
 assert.equal(member.status,201,JSON.stringify(member));
 const device='c0000000-2222-4333-8444-00000000000'+i;
 assert.equal((await call('/api/me','GET',undefined,member.cookie,'203.0.113.199',device)).status,200);
 assert.equal((await call('/api/me','GET',undefined,member.cookie,
   '2401:d800:26c9:8e5d:1234:5678:abcd:000'+(i+1),device)).status,200);
 assert.equal((await call('/api/me/ipv4-report','POST',{ip:'125.235.15.67'},member.cookie,
   '2401:d800:26c9:8e5d:1234:5678:abcd:000'+(i+1),device)).status,200);
 networkMembers.push({...member,device,id:sqlite.prepare('SELECT id FROM users WHERE email=?').get('network-member-'+i+'@example.com').id});
}
const groupedWarnings=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.equal(groupedWarnings.status,200);
const groups=groupedWarnings.data.network_alerts;
assert.ok(groups.some(g=>g.ip_type==='IPv4'&&g.source==='cloudflare'&&g.address==='203.0.113.199'
 &&g.account_count>=5&&g.severity==='serious'),JSON.stringify(groups));
assert.ok(groups.some(g=>g.ip_type==='IPv6 /64'&&g.source==='cloudflare'
 &&g.address==='2401:d800:26c9:8e5d::/64'&&g.account_count>=5&&g.severity==='serious'),JSON.stringify(groups));
assert.ok(groups.some(g=>g.ip_type==='IPv4'&&g.source==='browser'
 &&g.address==='125.235.15.67'&&g.severity==='review'),'Browser-supplied IPv4 cannot be treated as a serious verified finding by itself.');

const ipv6Alerts=groups.find(g=>g.ip_type==='IPv6 /64'&&g.source==='cloudflare'&&g.address==='2401:d800:26c9:8e5d::/64');
assert.ok(ipv6Alerts,'IPv6 /64 warning must exist');
assert.ok(ipv6Alerts.related_ipv4.some(x=>x.ip==='125.235.15.67'&&x.account_count>=5&&x.source==='browser'),
 'IPv6 alert should display actual correlated browser-reported IPv4, never synthetic IPv4');
assert.ok(groupedWarnings.data.ipv4_inventory.some(x=>x.ip==='125.235.15.67'&&x.source==='browser'&&x.account_count>=5),
 'IPv4 inventory includes browser observed real IPv4 even if Cloudflare connects by IPv6');
const soloRealIPv4='8.8.4.4';
assert.equal((await call('/api/me','GET',undefined,networkMembers[2].cookie,soloRealIPv4,networkMembers[2].device)).status,200);
const soloList=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.ok(soloList.data.ipv4_inventory.some(x=>x.ip===soloRealIPv4&&x.source==='cloudflare'&&x.account_count===1),
 'IPv4 list must include even an address used by only one member');
assert.ok(!soloList.data.network_alerts.some(x=>x.address===soloRealIPv4),
 'One account IP should not be misreported as duplicate-network warning');
console.log('PASS: matched true browser IPv4 visible inside IPv6 group, individual real IPv4 shown separately, no invented IPv4.');

// Tài khoản bị khóa không tự mất Lúa và yêu cầu rút không tự bị từ chối.
const heldMember=networkMembers[0];
sqlite.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
 VALUES(?,?,30,'Test reward','smoke','hold-member')`).run('hold-reward-2026',heldMember.id);
await call('/api/admin/settings','PUT',{withdrawals_enabled:'1',lua_per_vnd:'10',min_withdraw_lua:'10'},admCookie);
adjustPayoutTestWallet(heldMember.id,69980);
const heldWithdrawal=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,payment_method:'bank',bank_name:'BIDV',
 bank_account:'1234567890',bank_owner:'NETWORK MEMBER'
},heldMember.cookie);
assert.equal(heldWithdrawal.status,200,JSON.stringify(heldWithdrawal));
assert.equal((await call('/api/me','GET',undefined,heldMember.cookie)).data.balance,10);
const hold=await call('/api/admin/users/'+heldMember.id,'PATCH',{
 status:'suspended',suspension_reason:'Tài khoản đang được kiểm tra thông tin và đối chiếu giao dịch.'
},admCookie);
assert.equal(hold.status,200,JSON.stringify(hold));
const lockedStatus=await call('/api/account-status','GET',undefined,heldMember.cookie);
assert.equal(lockedStatus.status,200,JSON.stringify(lockedStatus));
assert.equal(lockedStatus.data.account_status,'suspended');
assert.equal(lockedStatus.data.pending_withdrawals,1);
assert.match(lockedStatus.data.reason,/đối chiếu giao dịch/);
assert.equal(lockedStatus.data.withdrawals[0].status,'pending');
assert.equal((await call('/api/me','GET',undefined,heldMember.cookie)).status,403);
const verifiedLockedLogin=await call('/api/auth/login','POST',{
 email:'network-member-0@example.com',password:'network-test-password-2026'
});
assert.equal(verifiedLockedLogin.status,403);
assert.equal(verifiedLockedLogin.data.account_status,'suspended');
assert.equal(verifiedLockedLogin.data.pending_withdrawals,1);
assert.equal((await call('/api/withdrawals','POST',{
 amount:10,payment_method:'bank',bank_name:'BIDV',
 bank_account:'1234567890',bank_owner:'NETWORK MEMBER'
},heldMember.cookie)).status,403);
assert.equal((await call('/api/admin/withdrawals/'+heldWithdrawal.data.id,'POST',
 {status:'approved'},admCookie)).status,409);
assert.equal((await call('/api/admin/withdrawals/'+heldWithdrawal.data.id,'POST',
 {status:'paid',admin_note:'No proof of payment'},admCookie)).status,409);
const adminHeld=await call('/api/admin/withdrawals','GET',undefined,admCookie);
assert.equal(adminHeld.data.withdrawals.find(w=>w.id===heldWithdrawal.data.id).account_status,'suspended');
assert.equal(sqlite.prepare('SELECT status FROM withdrawals WHERE id=?').get(heldWithdrawal.data.id).status,'pending');
assert.equal(sqlite.prepare("SELECT COALESCE(SUM(amount),0) AS n FROM wallet_entries WHERE user_id=?").get(heldMember.id).n,10);
assert.equal((await call('/api/admin/users/'+heldMember.id,'PATCH',{status:'active'},admCookie)).status,200);
assert.equal((await call('/api/account-status','GET',undefined,heldMember.cookie)).data.account_status,'active');
assert.equal((await call('/api/admin/withdrawals/'+heldWithdrawal.data.id,'POST',{status:'approved'},admCookie)).status,200);
assert.equal((await call('/api/admin/withdrawals/'+heldWithdrawal.data.id,'POST',{
 status:'paid',admin_note:'Paid and verified by administrator'
},admCookie)).status,200);
assert.equal((await call('/api/me','GET',undefined,heldMember.cookie)).data.balance,10);
console.log('PASS: IPv4 and IPv6 /64 severity alerts, unverified IPv4 limited, suspended status, unpaid withdrawals held, reactivation restores payout flow.');

// Hai quyết định Admin được lưu riêng: xác minh / vi phạm nghiêm trọng.
const stageMember=networkMembers[1];
const stageReview=await call('/api/admin/users/'+stageMember.id,'PATCH',{
 status:'suspended',suspension_type:'review',
 suspension_reason:'Hoạt động bất thường cần kiểm tra trước khi kết luận.'
},admCookie);
assert.equal(stageReview.status,200,JSON.stringify(stageReview));
assert.equal(stageReview.data.suspension_type,'review');
const reviewCustomer=await call('/api/account-status','GET',undefined,stageMember.cookie);
assert.equal(reviewCustomer.data.suspension_type,'review');
assert.equal(reviewCustomer.data.account_status,'suspended');
const invalidSerious=await call('/api/admin/users/'+stageMember.id,'PATCH',{
 status:'suspended',suspension_type:'confirmed',
 suspension_reason:'Vi phạm nghiêm trọng quy định chống gian lận.'
},admCookie);
assert.equal(invalidSerious.status,400,'Cannot permanently ban without specific confirmed evidence.');
const invalidEvidence=await call('/api/admin/users/'+stageMember.id,'PATCH',{
 status:'suspended',suspension_type:'confirmed',
 suspension_reason:'Vi phạm nghiêm trọng quy định chống gian lận.',
 suspension_evidence:'trùng IP'
},admCookie);
assert.equal(invalidEvidence.status,400,'Shared IP by itself is not verified evidence.');
const serious=await call('/api/admin/users/'+stageMember.id,'PATCH',{
 status:'suspended',suspension_type:'confirmed',
 suspension_reason:'Tài khoản vi phạm nghiêm trọng điều khoản chương trình.',
 suspension_evidence:'Đã đối chiếu bằng chứng nhiệm vụ trùng nhau và kết quả kiểm tra giao dịch.'
},admCookie);
assert.equal(serious.status,200,JSON.stringify(serious));
assert.equal(serious.data.suspension_type,'confirmed');
const seriousCustomer=await call('/api/account-status','GET',undefined,stageMember.cookie);
assert.equal(seriousCustomer.data.suspension_type,'confirmed');
assert.equal(seriousCustomer.data.account_status,'suspended');
assert.equal(seriousCustomer.data.suspension_evidence,undefined,'Private Admin evidence never disclosed to members.');
const seriousLogin=await call('/api/auth/login','POST',{
 email:'network-member-1@example.com',password:'network-test-password-2026'
});
assert.equal(seriousLogin.status,403);
assert.equal(seriousLogin.data.suspension_type,'confirmed');
const holdsAdmin=await call('/api/admin/users','GET',undefined,admCookie);
const rowSerious=holdsAdmin.data.users.find(x=>x.id===stageMember.id);
assert.equal(rowSerious.suspension_type,'confirmed');
assert.match(rowSerious.suspension_evidence,/bằng chứng nhiệm vụ/);
assert.equal((await call('/api/admin/users/'+stageMember.id,'PATCH',{status:'active'},admCookie)).status,200);
const reviewCleared=await call('/api/admin/users','GET',undefined,admCookie);
assert.equal(reviewCleared.data.users.find(x=>x.id===stageMember.id).suspension_type,null);
assert.equal(reviewCleared.data.users.find(x=>x.id===stageMember.id).suspension_evidence,'');
assert.equal((await call('/api/account-status','GET',undefined,stageMember.cookie)).data.account_status,'active');
console.log('PASS: Admin chooses review or confirmed fraud lock, evidence is required and private, member sees selected type, unlock removes decision.');

// Anti-Fraud 2.0: nhiều tín hiệu độc lập, không tự khóa hay tự tịch thu Lúa.
const antiA=networkMembers[3],antiB=networkMembers[4];
const antiBrowser='e7777777-2222-4333-8444-555555555555';
for(const member of [antiA,antiB]){
 const seen=await call('/api/me','GET',undefined,member.cookie,'203.0.113.200',antiBrowser);
 assert.equal(seen.status,200,JSON.stringify(seen));
}
for(const [n,member] of [antiA,antiB].entries()){
 sqlite.prepare(`INSERT INTO withdrawals
   (id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner,status)
   VALUES(?,?,20,2,10,'BIDV','908070605040','TEST HOLDER','paid')`)
  .run('antifraud-historical-'+n,member.id);
}
const riskView=await call('/api/admin/fraud-scores','GET',undefined,admCookie);
assert.equal(riskView.status,200,JSON.stringify(riskView));
assert.equal(riskView.data.audit_only,true);
const antiProfile=riskView.data.profiles.find(x=>x.user_id===antiA.id);
assert.ok(antiProfile,JSON.stringify(riskView.data));
assert.ok(antiProfile.score>=80&&antiProfile.score<=100,JSON.stringify(antiProfile));
assert.equal(antiProfile.level,'serious');
assert.ok(antiProfile.reasons.some(x=>x.includes('nhận tiền')));
assert.ok(antiProfile.reasons.some(x=>x.includes('mã trình duyệt')));
assert.equal((await call('/api/admin/fraud-scores','GET',undefined,antiA.cookie)).status,403);
const activeAnti=await call('/api/me','GET',undefined,antiA.cookie,'203.0.113.200',antiBrowser);
assert.equal(activeAnti.status,200,'Scoring does not auto-suspend a customer');
sqlite.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
 VALUES(?,?,100,'Mock task reward','smoke','antifraud-funds')`).run('antifraud-funds-entry',antiA.id);
adjustPayoutTestWallet(antiA.id,69980);
const antiWD=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,payment_method:'bank',bank_name:'BIDV',
 bank_account:'908070605040',bank_owner:'TEST HOLDER'
},antiA.cookie,'203.0.113.200',antiBrowser);
assert.equal(antiWD.status,200,JSON.stringify(antiWD));
const antiBlocked=await call('/api/admin/withdrawals/'+antiWD.data.id,'POST',{status:'approved'},admCookie);
assert.equal(antiBlocked.status,409,JSON.stringify(antiBlocked));
assert.equal(antiBlocked.data.requires_risk_override,true);
assert.ok(antiBlocked.data.risk_score>=80);
const antiShortOverride=await call('/api/admin/withdrawals/'+antiWD.data.id,'POST',{
 status:'approved',risk_override_note:'đã kiểm tra'
},admCookie);
assert.equal(antiShortOverride.status,409);
assert.equal(sqlite.prepare('SELECT status FROM withdrawals WHERE id=?').get(antiWD.data.id).status,'pending');
const antiApproved=await call('/api/admin/withdrawals/'+antiWD.data.id,'POST',{
 status:'approved',risk_override_note:'Admin đã đối chiếu bằng chứng và xác minh đây là giao dịch hợp lệ.'
},admCookie);
assert.equal(antiApproved.status,200,JSON.stringify(antiApproved));
const antiPaidBlocked=await call('/api/admin/withdrawals/'+antiWD.data.id,'POST',{
 status:'paid',admin_note:'Test successful bank transfer'
},admCookie);
assert.equal(antiPaidBlocked.status,409);
const antiPaid=await call('/api/admin/withdrawals/'+antiWD.data.id,'POST',{
 status:'paid',admin_note:'Test successful bank transfer',
 risk_override_note:'Admin đã kiểm tra độc lập nguồn thưởng và tài khoản nhận tiền.'
},admCookie);
assert.equal(antiPaid.status,200,JSON.stringify(antiPaid));
const overrideEvents=await call('/api/admin/risk-events','GET',undefined,admCookie);
assert.ok(overrideEvents.data.events.some(e=>e.event_type==='fraud_payout_override'&&e.detail.includes(antiWD.data.id)));
assert.equal(sqlite.prepare('SELECT status FROM withdrawals WHERE id=?').get(antiWD.data.id).status,'paid');
console.log('PASS: free anti-fraud score independent signals, safe member access, guarded withdrawals, verified Admin override and auditable payments.');

// Cảnh báo theo từng tài khoản: chung IP có nhiều mã trình duyệt và
// chung mã trình duyệt có nhiều tài khoản. Không đồng nhất mã với IMEI.
const publicIPForTest='125.235.15.67';
const otherBrowser='f8888888-2222-4333-8444-555555555555';
const browserA=await call('/api/me','GET',undefined,antiA.cookie,publicIPForTest,antiBrowser);
const browserB=await call('/api/me','GET',undefined,antiB.cookie,publicIPForTest,antiBrowser);
const browserC=await call('/api/me','GET',undefined,networkMembers[2].cookie,publicIPForTest,otherBrowser);
assert.equal(browserA.status,200);assert.equal(browserB.status,200);assert.equal(browserC.status,200);
assert.equal(browserA.data.device_code,browserB.data.device_code,'Same browser ID yields same server identifier');
assert.notEqual(browserA.data.device_code,browserC.data.device_code,'Different browser IDs yield different identifiers');
const accountRiskList=await call('/api/admin/fraud-scores','GET',undefined,admCookie);
assert.equal(accountRiskList.status,200,JSON.stringify(accountRiskList));
assert.equal(accountRiskList.data.rules_version,'d1-multi-signal-v2');
const pA=accountRiskList.data.profiles.find(x=>x.user_id===antiA.id);
assert.ok(pA,'Each registered member must be shown, not only accounts score >= 25');
assert.ok(pA.ip_count>=1&&pA.device_count>=1,JSON.stringify(pA));
assert.ok(pA.shared_device_accounts>=1,'Several member accounts share one browser identifier');
assert.ok(pA.shared_ip_accounts>=2,'Different members share public IPv4 in observed sessions');
assert.ok(pA.max_devices_same_ip>=2,'An IP can be used by distinct browser identifiers');
assert.ok(pA.related_accounts.some(x=>x.user_id===antiB.id&&x.reasons.includes('Chung mã trình duyệt')));
assert.ok(pA.related_accounts.some(x=>x.user_id===networkMembers[2].id&&x.reasons.includes('Chung IP/dải mạng')));
const deviceShared=accountRiskList.data.shared_browsers.find(x=>x.device_code===browserA.data.device_code);
assert.ok(deviceShared&&deviceShared.account_count>=2,JSON.stringify(accountRiskList.data.shared_browsers));
const ipDevices=accountRiskList.data.shared_networks.find(x=>x.ip_type==='IPv4'&&x.address===publicIPForTest);
assert.ok(ipDevices&&ipDevices.device_count>=2&&ipDevices.account_count>=3,JSON.stringify(accountRiskList.data.shared_networks));
assert.ok(accountRiskList.data.shared_networks.some(x=>x.ip_type==='IPv6 /64'&&x.device_count>=2),
 'IPv6 /64 groups should list distinct browser identifiers without inventing IPv4');
const perMember=await call('/api/admin/fraud-account/'+antiA.id,'GET',undefined,admCookie);
assert.equal(perMember.status,200,JSON.stringify(perMember));
assert.equal(perMember.data.profile.user_id,antiA.id);
assert.equal(perMember.data.profile.shared_device_accounts,pA.shared_device_accounts);
assert.ok(perMember.data.profile.networks.some(x=>x.address===publicIPForTest));
assert.ok(perMember.data.profile.browsers.some(x=>x.device_code===browserA.data.device_code));
assert.equal((await call('/api/admin/fraud-account/'+antiA.id,'GET',undefined,antiA.cookie)).status,403,
 'Individual fraud details must only be available to Admin');
assert.equal((await call('/api/admin/fraud-account/nonexistent-id','GET',undefined,admCookie)).status,404);
const stillActive=await call('/api/me','GET',undefined,networkMembers[2].cookie,publicIPForTest,otherBrowser);
assert.equal(stillActive.status,200,'Shared Wi-Fi never automatically suspends a member');
console.log('PASS: per-member fraud statistics, shared IPv4 or IPv6 devices, multiple accounts per browser and Admin-only detailed drilldown.');





 // Lưu ngân hàng mới; ví ZaloPay đã lưu từ bản cũ chỉ được giữ làm lịch sử, không mở yêu cầu mới.
assert.equal((await call('/api/payout-accounts')).status,401);
const emptyPayout=await call('/api/payout-accounts','GET',undefined,newLogin.cookie);
assert.equal(emptyPayout.status,200);
assert.deepEqual(emptyPayout.data.accounts,[]);
const ownBank=await call('/api/payout-accounts','POST',{
 payment_method:'bank',bank_name:'BVBank',account_number:'99ZP987654321',
 account_owner:'ZALOPAY TEST USER',nickname:'Tài khoản BVBank',is_default:true
},newLogin.cookie);
assert.equal(ownBank.status,201,JSON.stringify(ownBank));
const bankId=ownBank.data.id;
const duplicate=await call('/api/payout-accounts','POST',{
 payment_method:'bank',bank_name:'BVBank',account_number:'99ZP987654321',account_owner:'ZALOPAY TEST USER'
},newLogin.cookie);
assert.equal(duplicate.status,409);
const ownBank2=await call('/api/payout-accounts','POST',{
 payment_method:'bank',bank_name:'Vietcombank',account_number:'1234567890',
 account_owner:'TEST ACCOUNT OWNER',nickname:'Ngân hàng dự phòng'
},newLogin.cookie);
assert.equal(ownBank2.status,201);
const bank2id=ownBank2.data.id;
const blockedZaloSave=await call('/api/payout-accounts','POST',{
 payment_method:'zalopay',account_number:'0912345678',
 account_owner:'TEST WALLET OWNER',nickname:'Ví ZaloPay'
},newLogin.cookie);
assert.equal(blockedZaloSave.status,400,'Cannot save a new direct wallet account');
// Simulate an existing ZaloPay saved recipient from an older D1 schema record.
const oldSavedId='00000000-0000-4000-8000-0000000000cc';
const ownerOfOld=(await call('/api/me','GET',undefined,newLogin.cookie)).data.user.id;
sqlite.prepare(`INSERT INTO payout_accounts
 (id,user_id,payment_method,bank_name,account_number,account_owner,nickname,is_default)
 VALUES (?,?,?,?,?,?,?,0)`).run(oldSavedId,ownerOfOld,'zalopay','ZaloPay','0912345678','TEST WALLET OWNER','Ví cũ');
const savedAccounts=(await call('/api/payout-accounts','GET',undefined,newLogin.cookie)).data.accounts;
assert.equal(savedAccounts.length,3);
assert.equal(savedAccounts.filter(x=>x.is_default).length,1,'Only bank is available as default for new withdrawals');
assert.equal((await call('/api/payout-accounts/'+oldSavedId+'/default','POST',{},newLogin.cookie)).status,400);
assert.equal(savedAccounts.find(x=>x.id===bankId).is_default,1);
assert.equal((await call('/api/payout-accounts','GET',undefined,refCookie)).data.accounts.length,0,'Other user cannot list saved recipients');
assert.equal((await call('/api/payout-accounts/'+bankId,'PATCH',{
 bank_name:'BVBank',account_number:'99ZP12345',account_owner:'FOREIGN',nickname:'X'
},refCookie)).status,404,'Other user cannot edit');
assert.equal((await call('/api/payout-accounts/'+bankId,'DELETE',{},refCookie)).status,404,'Other user cannot delete');
assert.equal((await call('/api/payout-accounts/'+bankId+'/default','POST',{},refCookie)).status,404,'Other user cannot change defaults');
assert.equal((await call('/api/admin/settings','PUT',{
 withdrawals_enabled:'1',lua_per_vnd:'10',min_withdraw_lua:'10',withdrawal_fee_lua:'0'
},admCookie)).status,200);
const savedBalance=(await call('/api/me','GET',undefined,newLogin.cookie)).data.balance;
assert.equal((await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,saved_account_id:oldSavedId,payment_method:'bank',
 bank_name:'INVALID',bank_account:'not-valid',bank_owner:'OTHER'
},refCookie)).status,404,'Cannot withdraw using another member saved account');
assert.equal((await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,saved_account_id:oldSavedId,payment_method:'bank'
},newLogin.cookie)).status,400,'Old saved wallet cannot be used for new requests');
adjustPayoutTestWallet(ownerOfOld,69990);
const savedRequest=await call('/api/withdrawals','POST',{
 amount:50000,expected_fee_lua:20000,saved_account_id:bankId,payment_method:'zalopay',
 bank_name:'ATTACKER BANK',bank_account:'00000',bank_owner:'ATTACKER'
},newLogin.cookie);
assert.equal(savedRequest.status,200,JSON.stringify(savedRequest));
const savedHistory=(await call('/api/history','GET',undefined,newLogin.cookie)).data.withdrawals.find(x=>x.id===savedRequest.data.id);
assert.equal(savedHistory.bank_name,'BVBank');
assert.equal(savedHistory.bank_account,'99ZP987654321');
assert.equal(savedHistory.bank_owner,'ZALOPAY TEST USER');
assert.equal(savedHistory.payment_method,'bank');
assert.equal((await call('/api/me','GET',undefined,newLogin.cookie)).data.balance,savedBalance-10);
const edited=await call('/api/payout-accounts/'+bankId,'PATCH',{
 bank_name:'BVBank',account_number:'99ZP123456',account_owner:'UPDATED OWNER',
 nickname:'Đã sửa',is_default:true
},newLogin.cookie);
assert.equal(edited.status,200,JSON.stringify(edited));
const afterEdit=(await call('/api/history','GET',undefined,newLogin.cookie)).data.withdrawals.find(x=>x.id===savedRequest.data.id);
assert.equal(afterEdit.bank_account,'99ZP987654321','Editing saved account never modifies pending withdrawal snapshot');
assert.equal((await call('/api/payout-accounts/'+bank2id+'/default','POST',{},newLogin.cookie)).status,200);
const newDefaults=(await call('/api/payout-accounts','GET',undefined,newLogin.cookie)).data.accounts;
assert.equal(newDefaults.find(x=>x.id===bank2id).is_default,1);
assert.equal(newDefaults.find(x=>x.id===bankId).is_default,0);
assert.equal((await call('/api/payout-accounts/'+bank2id,'DELETE',{},newLogin.cookie)).status,200);
const defaultAfterDelete=(await call('/api/payout-accounts','GET',undefined,newLogin.cookie)).data.accounts;
assert.equal(defaultAfterDelete.find(x=>x.id===bankId).is_default,1,'Deleting a default account promotes remaining bank');
assert.equal((await call('/api/admin/withdrawals/'+savedRequest.data.id,'POST',{
 status:'rejected',admin_note:'Kiểm thử hoàn số Lúa đầy đủ'
},admCookie)).status,200);
adjustPayoutTestWallet(ownerOfOld,-69990);
assert.equal((await call('/api/me','GET',undefined,newLogin.cookie)).data.balance,savedBalance);
assert.equal((await call('/api/payout-accounts/'+bankId,'DELETE',{},newLogin.cookie)).status,200);
assert.equal((await call('/api/history','GET',undefined,newLogin.cookie)).data.withdrawals.find(x=>x.id===savedRequest.data.id).bank_account,
 '99ZP987654321','Deleting saved account keeps withdrawal history intact');
assert.equal((await call('/api/payout-accounts','GET',undefined,newLogin.cookie)).data.accounts.length,1,'Old wallet record remains until member deletes it');
assert.equal((await call('/api/payout-accounts/'+oldSavedId,'DELETE',{},newLogin.cookie)).status,200,'Member may delete obsolete wallet recipient');
assert.match(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),/saved_account_id/);
assert.match(readFileSync(new URL('../public/payout-accounts-ui.js',import.meta.url),'utf8'),/Đặt mặc định/);
console.log('PASS: bank-only saved recipients and BVBank IDs, blocked new ZaloPay, legacy wallet retention, owner isolation, snapshots and safe deletions.');


// Trang đích Shortlink: chỉ ghi nhận tín hiệu quay về, không tự ghi Lúa.
const returnDevice='44444444-3333-4333-8444-555555555555',returnIP='198.51.100.251';
const returnMember=await call('/api/auth/register','POST',{
 name:'Thành viên thử quay về',email:'link-return-test@example.com',
 password:'test-password-2026',accept_terms:'yes'
},'',returnIP,returnDevice);
assert.equal(returnMember.status,201,JSON.stringify(returnMember));
const returnTask=await call('/api/admin/tasks','POST',{
 title:'Nhiệm vụ Link quay về website',description:'Chỉ báo đã đến trang đích',
 category:'link',url:'https://example.com/short-link-test',reward:77,
 min_seconds:5,review_mode:'manual',repeat_policy:'daily',is_active:true
},admCookie);
assert.equal(returnTask.status,201,JSON.stringify(returnTask));
const returnPath='/api/tasks/'+returnTask.data.id+'/return';
assert.equal((await call(returnPath,'POST',{},returnMember.cookie,returnIP,returnDevice)).status,409,
 'Truy cập URL đích trước khi bắt đầu nhiệm vụ không được ghi nhận');
assert.equal((await call(returnPath,'POST',{},'',returnIP,returnDevice)).status,401,
 'Không thể ghi nhận lượt quay về khi chưa đăng nhập');
const memberBefore=(await call('/api/me','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.balance;
const startedReturn=await call('/api/tasks/'+returnTask.data.id+'/start','POST',{},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(startedReturn.status,200,JSON.stringify(startedReturn));
const startedReturnAgain=await call('/api/tasks/'+returnTask.data.id+'/start','POST',{restart_unreturned:true},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(startedReturnAgain.status,200,'Bắt đầu lại tạo một phiên Link mới');
assert.notEqual(startedReturnAgain.data.attempt_id,startedReturn.data.attempt_id);
const returnMemberId=sqlite.prepare("SELECT id FROM users WHERE email='link-return-test@example.com'").get().id;
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND expires_at>?')
 .get(returnMemberId,returnTask.data.id,Date.now()).n,1,
 'Bắt đầu lại phải vô hiệu hóa các phiên Link cũ');
assert.equal((await call(returnPath,'POST',{},returnMember.cookie,returnIP,
 '55555555-3333-4333-8444-555555555555')).status,409,'Sai mã trình duyệt không được ghi nhận');
const challenge=await call(returnPath,'POST',{},returnMember.cookie,returnIP,returnDevice);
assert.equal(challenge.status,200,JSON.stringify(challenge));
const sameReturnOnNewIP=await call(returnPath,'POST',{},returnMember.cookie,'198.51.100.253',returnDevice);
assert.equal(sameReturnOnNewIP.status,200,'Đổi mạng không làm mất phiên xác minh đã ghi nhận');
assert.equal(sameReturnOnNewIP.data.attempt_id,challenge.data.attempt_id);
assert.equal(sqlite.prepare('SELECT ip FROM task_attempts WHERE id=?').get(challenge.data.attempt_id).ip,returnIP,'Giữ IP gốc cho hạn mức');
assert.equal(challenge.data.challenge,true,'Khi quay về phải hiện phép tính, chưa ghi lượt');
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM risk_events WHERE user_id=? AND event_type='link_return_too_fast'")
 .get(returnMemberId).n,1,'Quay về ngay sau khi bắt đầu phải ghi cảnh báo rủi ro');
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(returnTask.data.id).n,0,
 'Chưa giải phép tính thì chưa được ghi nhận nhiệm vụ');
const wrongReturn=await call(returnPath,'POST',{answer:'999'},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(wrongReturn.status,422,'Trả sai phải đổi phép tính');
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(returnTask.data.id).n,0,
 'Giải sai vẫn không được ghi nhận');
const newChallenge=await call(returnPath,'POST',{},returnMember.cookie,returnIP,returnDevice);
assert.equal(newChallenge.data.challenge,true);
assert.equal(newChallenge.data.a,wrongReturn.data.a);
assert.equal(newChallenge.data.b,wrongReturn.data.b);
const returned=await call(returnPath,'POST',{answer:newChallenge.data.a+newChallenge.data.b},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(returned.status,200,JSON.stringify(returned));
assert.equal(returned.data.status,'pending');
assert.equal((await call('/api/me','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.balance,
 memberBefore,'Quay về trang đích KHÔNG tự cộng Lúa');
const returnRow=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(returnTask.data.id);
assert.equal(returnRow.status,'pending');
const recoveredReturn=await call(returnPath,'POST',{attempt_id:startedReturnAgain.data.attempt_id},returnMember.cookie,returnIP,returnDevice);
assert.equal(recoveredReturn.status,200);assert.equal(recoveredReturn.data.status,'pending');assert.equal(recoveredReturn.data.recovered,true);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(returnTask.data.id).n,1);
// New Admin-only audit: server logs device stages without changing the existing D1 schema.
const deviceAuditReview=await call('/api/admin/reviews','GET',undefined,admCookie);
assert.equal(deviceAuditReview.status,200,JSON.stringify(deviceAuditReview.data));
const deviceAuditRow=deviceAuditReview.data.reviews.find(c=>c.id===returnRow.id);
assert.ok(deviceAuditRow,'The returned link remains in Admin review history.');
assert.equal(deviceAuditRow.attempt_id,startedReturnAgain.data.attempt_id);
assert.equal(deviceAuditRow.started_ip,returnIP);
assert.equal(deviceAuditRow.submitted_ip,returnIP);
assert.equal(deviceAuditRow.started_device,'Thiết bị không rõ · Trình duyệt không rõ');
assert.equal(deviceAuditRow.submitted_device,'Thiết bị không rõ · Trình duyệt không rõ');
assert.ok(deviceAuditRow.started_at && deviceAuditRow.submitted_at);
 // Existing browser IPv4 reports are reference-only, matched to the exact account, device, IP and prior time.
 const auditV6='2401:d800:abcd:1234::1234',auditV4='125.235.15.67';
 const auditAttempt=deviceAuditRow.attempt_id;
 const insertAuditReport=sqlite.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code,created_at) VALUES(?,?,'browser_ipv4_report',?,?,?,?)");
 const updateAuditIP=sqlite.prepare("UPDATE risk_events SET ip=? WHERE event_type IN ('task_device_start','task_device_submit') AND substr(detail,1,36)=?");
 const reportIds=['review-v4-fixture-good','review-v4-fixture-wrong-device','review-v4-fixture-future'];
 try {
  updateAuditIP.run(auditV6,auditAttempt);
  insertAuditReport.run(reportIds[1],returnMemberId,'125.235.15.68',auditV6,'different-device',deviceAuditRow.started_at);
  insertAuditReport.run(reportIds[2],returnMemberId,'125.235.15.69',auditV6,deviceAuditRow.started_device_code,'2099-01-01 00:00:00');
  const noMatch=(await call('/api/admin/reviews','GET',undefined,admCookie)).data.reviews.find(c=>c.id===returnRow.id);
  assert.equal(noMatch.started_ipv4,null);assert.equal(noMatch.submitted_ipv4,null);
  const prior=sqlite.prepare("SELECT datetime(?,'-1 minute') AS at").get(deviceAuditRow.started_at).at;
  insertAuditReport.run(reportIds[0],returnMemberId,auditV4,auditV6,deviceAuditRow.started_device_code,prior);
  const observedReview=await call('/api/admin/reviews','GET',undefined,admCookie);
  assert.equal(observedReview.status,200,JSON.stringify(observedReview.data));
  const item=observedReview.data.reviews.find(c=>c.id===returnRow.id);
  assert.equal(item.started_ipv4?.ip,auditV4);assert.equal(item.started_ipv4?.source,'browser');
  assert.equal(item.submitted_ipv4?.ip,auditV4);
 } finally {
  updateAuditIP.run(returnIP,auditAttempt);
  for(const reportId of reportIds)sqlite.prepare('DELETE FROM risk_events WHERE id=?').run(reportId);
 }

const taskAuditEvents=sqlite.prepare(
 "SELECT event_type FROM risk_events WHERE detail LIKE ? AND event_type IN ('task_device_start','task_device_submit')"
).all(startedReturnAgain.data.attempt_id+'|%').map(x=>x.event_type).sort();
assert.deepEqual(taskAuditEvents,['task_device_start','task_device_submit']);
assert.ok(!JSON.stringify((await call('/api/history','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data)
 .includes('task_device_start'),'Members must never see Admin-only audit events.');
console.log('PASS: Admin task audit retains start/submission IP, browser labels, timestamps and prior history.');
const adminLinkTasks=await call('/api/admin/tasks','GET',undefined,admCookie);
assert.equal(adminLinkTasks.status,200);
const adminReturnTask=adminLinkTasks.data.tasks.find(t=>t.id===returnTask.data.id);
assert.equal(adminReturnTask.link_24h_limit,1,'Admin should see each task own link quota');
assert.equal(adminReturnTask.submitted_today,1,'Admin today count is from actual pending completion');
assert.equal(adminReturnTask.pending_today,1,'Admin pending count must include returned-link review');

assert.match(returnRow.evidence,/\[LINK_RETURN_V1\]/);
assert.match(returnRow.evidence,/\[LINK_RETURN_FAST_V1\]/,
 'Ghi cờ quay về nhanh trong bằng chứng để Admin kiểm tra');
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?")
 .get(returnRow.id).n,0,'Chưa có giao dịch Lúa khi chưa đối soát');
assert.equal((await call(returnPath,'POST',{},returnMember.cookie,returnIP,returnDevice)).status,409,
 'Không thể dùng lại lượt quay về đã ghi nhận');
assert.equal((await call('/api/admin/reviews/'+returnRow.id,'POST',{status:'approved'},admCookie)).status,400,
 'Để duyệt tín hiệu quay về, Admin phải xác nhận đã tự đối soát nguồn thu');
assert.equal((await call('/api/admin/reviews/'+returnRow.id,'POST',{
 status:'approved',revenue_confirmed:true
},admCookie)).status,400,'Lượt quay về quá nhanh phải có ghi chú đối soát độc lập');
assert.equal((await call('/api/admin/reviews/'+returnRow.id,'POST',{
 status:'approved',revenue_confirmed:true,
 risk_override_reason:'Đã đối chiếu độc lập kết quả với báo cáo đối tác hợp lệ.'
},admCookie)).status,200);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM risk_events WHERE user_id=? AND event_type='link_fast_return_approved'")
 .get(returnMemberId).n,1,'Lưu nhật ký về quyết định Admin duyệt lượt có cảnh báo');
assert.equal((await call('/api/me','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.balance,
 memberBefore+77,'Chỉ ghi Lúa sau khi Admin chủ động xác nhận nguồn thu và duyệt');
assert.equal((await call('/api/admin/reviews/'+returnRow.id,'POST',{
 status:'approved',revenue_confirmed:true
},admCookie)).status,409,'Không thể duyệt trùng');

// Giới hạn đích Link theo từng lượt: 0/2 -> 1/2 -> 2/2, không phụ thuộc thời gian 20 phút.
const quotaReturnTask=await call('/api/admin/tasks','POST',{
 title:'Link chỉ quay về hai lượt',description:'Kiểm thử hai lần quay về độc lập',
 category:'link',url:'https://example.com/quota-return-test',reward:23,
 min_seconds:5,review_mode:'manual',repeat_policy:'daily',link_24h_limit:2,is_active:true
},admCookie);
assert.equal(quotaReturnTask.status,201,JSON.stringify(quotaReturnTask));
const quotaPath='/api/tasks/'+quotaReturnTask.data.id+'/return';
const taskViewBefore=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks
 .find(t=>t.id===quotaReturnTask.data.id);
assert.equal(taskViewBefore.link_24h_count,0,'Ban đầu là 0/2');
const qStart1=await call('/api/tasks/'+quotaReturnTask.data.id+'/start','POST',{},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(qStart1.status,200,JSON.stringify(qStart1));
assert.equal(qStart1.data.expires_in_seconds,86400,'Nhiệm vụ Link cho phép tìm mã tối đa 24 giờ');
sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-80 minutes') WHERE id=?").run(qStart1.data.attempt_id);
const qLanding1=await call(quotaPath,'POST',{},returnMember.cookie,returnIP,returnDevice);
assert.equal(qLanding1.status,200,JSON.stringify(qLanding1));
assert.equal(qLanding1.data.challenge,true);
const taskViewFirst=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks
 .find(t=>t.id===quotaReturnTask.data.id);
assert.equal(taskViewFirst.link_24h_count,1,'Lượt quay về đầu tiên hiển thị 1/2 trước cả CAPTCHA');
const confirmationDeadline=qLanding1.data.expires_at;
assert.equal(confirmationDeadline,253402300799000,'Returned claims do not expire before confirmation');
const qLandingSame=await call(quotaPath,'POST',{},returnMember.cookie,returnIP,returnDevice);
assert.equal(qLandingSame.data.expires_at,confirmationDeadline,'Reload keeps the existing confirmation');
assert.equal(qLandingSame.status,200,'Tải lại cùng phiên không dùng thêm lượt; khách vẫn giải được CAPTCHA');
const taskViewSame=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks
 .find(t=>t.id===quotaReturnTask.data.id);
assert.equal(taskViewSame.link_24h_count,1,'Tải lại link đích không được tự biến 1/2 thành 2/2');
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM risk_events WHERE user_id=? AND event_type='link_return_too_fast' AND detail=?")
 .get(returnMemberId,'attempt:'+qStart1.data.attempt_id).n,0,
 'Người vượt lâu hơn 20 giây không bị cảnh báo về quá nhanh');
const qAnswer1=await call(quotaPath,'POST',{answer:qLanding1.data.a+qLanding1.data.b},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(qAnswer1.status,200,JSON.stringify(qAnswer1));
assert.equal(qAnswer1.data.status,'pending');
const qStart2=await call('/api/tasks/'+quotaReturnTask.data.id+'/start','POST',{},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(qStart2.status,200,'Sau lần quay về đầu tiên vẫn cho Bắt đầu lần hai');
const qLanding2=await call(quotaPath,'POST',{},returnMember.cookie,returnIP,returnDevice);
assert.equal(qLanding2.status,200,JSON.stringify(qLanding2));
const taskViewSecond=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks
 .find(t=>t.id===quotaReturnTask.data.id);
assert.equal(taskViewSecond.link_24h_count,2,'Lượt về thứ hai hiển thị 2/2');
assert.equal(taskViewSecond.link_blocked,'link_task_limit','Hết lượt phải khóa nút bắt đầu');
const qStart3=await call('/api/tasks/'+quotaReturnTask.data.id+'/start','POST',{},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(qStart3.status,200,'Chỉ cho tiếp tục xác minh lượt hai, không tạo lượt thứ ba');
assert.equal(qStart3.data.attempt_id,qStart2.data.attempt_id);
assert.equal(qStart3.data.resume_confirmation,true);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_attempts WHERE task_id=?').get(quotaReturnTask.data.id).n,2);
assert.equal(taskViewSecond.link_needs_confirmation,true);
const qAnswer2=await call(quotaPath,'POST',{answer:qLanding2.data.a+qLanding2.data.b},
 returnMember.cookie,returnIP,returnDevice);
assert.equal(qAnswer2.status,200,JSON.stringify(qAnswer2));
const qReviewRow=sqlite.prepare('SELECT id FROM task_completions WHERE task_id=? ORDER BY created_at DESC LIMIT 1').get(quotaReturnTask.data.id);
assert.equal((await call('/api/admin/reviews/'+qReviewRow.id,'POST',{status:'rejected'},admCookie)).status,200);
const afterReject=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks
 .find(t=>t.id===quotaReturnTask.data.id);
assert.equal(afterReject.link_24h_count,2,'Từ chối một lượt không làm hồi số lần quay về hôm nay');
assert.equal((await call('/api/tasks/'+quotaReturnTask.data.id+'/start','POST',{},
 returnMember.cookie,returnIP,returnDevice)).status,429,
 'Hai lần đến đích vẫn hết lượt dù một lần bị Admin từ chối');

// Admin can edit the daily quota of a BBMKTS task just like any other link.
{
 const payload={title:'BBMKTS quota fixture',category:'link',url:'https://example.com/quota-fixture',reward:9,review_mode:'manual',repeat_policy:'daily',link_24h_limit:1,is_active:false};
 const created=await call('/api/admin/tasks','POST',payload,admCookie);
 assert.equal(created.status,201,JSON.stringify(created));
 const taskId=created.data.id;
 assert.equal((await call('/api/admin/tasks/'+taskId,'PATCH',{...payload,link_24h_limit:3},admCookie)).status,200);
 const listed=(await call('/api/admin/tasks','GET',undefined,admCookie)).data.tasks.find(t=>t.id===taskId);
 assert.equal(listed.link_24h_limit,3);
 assert.equal((await call('/api/admin/tasks/'+taskId,'PATCH',{...payload,link_24h_limit:2,is_active:true},admCookie)).status,200);
 const memberTask=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks.find(t=>t.id===taskId);
 assert.equal(memberTask.link_24h_limit,2);
}
// Legacy confirmations that expired after 60 minutes are recoverable without new issuance or automatic payout.
{
 const created=await call('/api/admin/tasks','POST',{title:'BBMKTS khôi phục xác minh',category:'link',url:'https://example.com/timeout',reward:9,review_mode:'manual',repeat_policy:'daily',link_24h_limit:1,is_active:true},admCookie);
 assert.equal(created.status,201,JSON.stringify(created));
 const taskId=created.data.id,path='/api/tasks/'+taskId+'/return';
 const start=await call('/api/tasks/'+taskId+'/start','POST',{},returnMember.cookie,returnIP,returnDevice);
 assert.equal(start.status,200,JSON.stringify(start));
 const landing=await call(path,'POST',{},returnMember.cookie,returnIP,returnDevice);
 assert.equal(landing.status,200);assert.equal(landing.data.expires_at,253402300799000);
 const old=Date.now()-3600001;
 sqlite.prepare('UPDATE task_attempts SET available_at=?,expires_at=? WHERE id=?').run(-old,old+3600000,start.data.attempt_id);
 const before=(await call('/api/me','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.balance;
 const listing=(await call('/api/tasks','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.tasks.find(t=>t.id===taskId);
 assert.equal(listing.link_needs_confirmation,true);
 const resume=await call('/api/tasks/'+taskId+'/start','POST',{},returnMember.cookie,returnIP,returnDevice);
 assert.equal(resume.status,200);assert.equal(resume.data.attempt_id,start.data.attempt_id);assert.equal(resume.data.resume_confirmation,true);
 const recovered=await call(path,'POST',{attempt_id:start.data.attempt_id,answer:landing.data.a+landing.data.b},returnMember.cookie,returnIP,returnDevice);
 assert.equal(recovered.status,200,JSON.stringify(recovered));assert.equal(recovered.data.status,'pending');
 const completion=sqlite.prepare('SELECT evidence,status FROM task_completions WHERE task_id=?').get(taskId);
 assert.match(completion.evidence,/LINK_RETURN_RECOVERED_V1/);assert.equal(completion.status,'pending');
 assert.equal((await call('/api/me','GET',undefined,returnMember.cookie,returnIP,returnDevice)).data.balance,before);
 const repeated=await call(path,'POST',{attempt_id:start.data.attempt_id,answer:landing.data.a+landing.data.b},returnMember.cookie,returnIP,returnDevice);
 assert.equal(repeated.status,200);assert.equal(repeated.data.recovered,true);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(taskId).n,1);
}
assert.match(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),/Sao chép (?:trang )?đích/);
assert.match(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),/async function processLinkReturn/);
assert.match(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),/renderLinkReturnModal/);
assert.match(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),/link-return-captcha/);
const linkOpenClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const linkStartCode=linkOpenClient.slice(linkOpenClient.indexOf('async function startTask('),linkOpenClient.indexOf('function renderAttemptModal('));
assert.match(linkStartCode,/const autoOpenLink=data.category==='link'&&data.review_mode==='manual'/,
 'Chỉ nhiệm vụ Link với Admin duyệt được đi thẳng, các loại nhiệm vụ cũ giữ nguyên');
assert.match(linkStartCode,/location\.assign\(url\)/,
 'Nút Bắt đầu phải mở thẳng link trong cùng tab iPhone');
assert.ok(linkStartCode.indexOf('location.assign(url)')<linkStartCode.indexOf('renderAttemptModal()'),
 'Không hiển thị phép tính / bằng chứng trước khi mở Link');
assert.match(linkOpenClient,/data-form="link-return-captcha"/,
 'CAPTCHA chỉ cần hiển thị khi người xem đã quay về trang đích');

console.log('PASS: link destination return records pending evidence, blocks duplication, requires Admin reconciliation, and never auto-credits wallet.');

const rulesSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const rulesOverlay=rulesSource.slice(rulesSource.indexOf('function showTaskRules('),
 rulesSource.indexOf('async function startTask('));
assert.match(rulesOverlay,/Xác nhận nhiệm vụ/);
assert.match(rulesOverlay,/QUY TẮC BẮT BUỘC/);
assert.match(rulesOverlay,/Không dùng tool, script, auto/);
assert.match(rulesOverlay,/Không dùng VPN, proxy/);
assert.match(rulesOverlay,/Không tạo nhiều tài khoản/);
assert.match(rulesOverlay,/Không hoàn thành cùng một nhiệm vụ trên website kiếm thưởng khác/);
assert.match(rulesOverlay,/Muốn nhận Lúa, phải bắt đầu nhiệm vụ tại Trạm Có Lúa/);
assert.doesNotMatch(rulesOverlay,/Không lấy kết quả nhiệm vụ từ website khác/);
assert.match(rulesOverlay,/data-action="cancel-task-rules"/);
assert.match(rulesOverlay,/data-action="confirm-task-rules"/);
assert.doesNotMatch(rulesOverlay,/\/api\/tasks\//,
 'Mở bảng lưu ý không tạo phiên nhiệm vụ hay tiêu hao lượt');
assert.match(rulesSource,/if\(act==='start-task'\)\{const t=state\.memberTasks\.find\(x=>x\.id===el\.dataset\.id\);if\(t\?\.category==='app'\)\{await startTask\(el\.dataset\.id\);return;\}showTaskRules\(el\.dataset\.id\);return;\}/,
 'App mở trực tiếp; Link vẫn phải mở thông báo trước, Gmail dùng biểu mẫu riêng');
assert.match(rulesSource,/if\(act==='confirm-task-rules'\)/);
assert.match(rulesSource,/await startTask\(taskId,true\)/,
 'Chỉ bắt đầu phiên nhiệm vụ khi thành viên xác nhận');
assert.match(rulesSource,/if\(act==='cancel-task-rules'\)/);
assert.match(rulesSource,/const autoOpenLink=data.category==='link'&&data.review_mode==='manual'/,
 'Sau xác nhận, Link được mở trực tiếp mà không có hộp nộp bằng chứng cũ');
const rulesCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(rulesCss,/\.task-rules-modal/);
assert.match(rulesCss,/\.task-rules-actions/);
assert.match(rulesCss,/@media\(max-width:480px\)/);
console.log('PASS: task start requires member rules confirmation before opening link; Hủy creates no attempt.');

const cardClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const cardBlock=cardClient.slice(cardClient.indexOf('function renderMemberTaskCard('),cardClient.indexOf('async function tasks(){'));
assert.ok(cardBlock.length>1000,'Member task card renderer must be present');
assert.match(cardBlock,/t\.link_24h_limit/,'Per-task limits must come from the server');
assert.match(cardBlock,/t\.link_24h_count/,'Used daily counts must come from the server');
assert.match(cardBlock,/t\.my_status/,'Keep server review status and hide CTA when completed');
assert.match(cardBlock,/t\.link_blocked/,'Keep network/device and quota block messages');
assert.match(cardBlock,/task-card-modern-action/,'Large mobile action button must be present');
assert.match(cardBlock,/data-action="start-task"/,'New CTA must preserve original task action');
assert.match(cardClient,/shownTasks\.map\(renderMemberTaskCard\)/,
 'Use modern cards for each real task');
assert.doesNotMatch(cardBlock,/90 giây|~90s|400 Lúa/,
 'Do not hardcode example durations or rewards');
assert.match(cardBlock,/Math\.max\(0,maxUses-used\)/,'Remaining tries never go negative');
assert.match(cardBlock,/task-card-modern-track/,'Show server-backed progress');
assert.match(cardBlock,/Còn \$\{left\}\/\$\{maxUses\} lượt hôm nay/,
 'Show real daily limit for recurring tasks');
const cardCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(cardCss,/\.task-card-modern-grid/);
assert.match(cardCss,/\.task-card-modern-action/);
assert.match(cardCss,/@media\(max-width:600px\)/,'Responsive Android / iPhone layout');
assert.match(cardCss,/min-height:58px/,'Mobile touch target must be large');
console.log('PASS: redesigned task cards use real API quota counts, status, blocked reasons, rewards and mobile-sized buttons.');

{
 const render=new Function('esc','fmt','chip',cardBlock+'\nreturn renderMemberTaskCard;')(v=>String(v??''),String,String);
 const base={id:'fixture',category:'link',title:'Fixture',reward:275,link_24h_limit:3,link_24h_count:1,repeat_policy:'daily'};
 const out=render({...base,description:'90s'});
 assert.match(out,/task-card-link-premium/);
 assert.match(out,/task-card-modern-clock[^>]*>[\s\S]*?90s<\/span>\s*<span class="task-card-modern-reward">🌾 \+275 Lúa/);
 assert.doesNotMatch(out,/task-card-modern-description/);
 assert.match(out,/Còn 2\/3 lượt hôm nay/);
 assert.match(render({...base,description:'120 giây'}),/120 giây<\/span>/);
 const long=render({...base,description:'Chờ 90s rồi làm theo hướng dẫn'});
 assert.match(long,/task-card-modern-description">Chờ 90s rồi làm theo hướng dẫn/);
 assert.doesNotMatch(long,/task-card-modern-clock/);
 const app=render({...base,category:'app',description:'90s'});
 assert.doesNotMatch(app,/task-card-link-premium|task-card-modern-clock/);
 assert.match(app,/task-card-modern-description">90s/);
 assert.match(render({...base,description:'90s',link_blocked:'link_task_limit'}),/is-disabled/);
 assert.match(render({...base,description:'90s',link_needs_confirmation:true}),/data-action="resume-link-confirmation"/);
 const previewCss=readFileSync(new URL('../public/member-sample-a.css',import.meta.url),'utf8');
 assert.match(previewCss,/\.task-card-link-premium\{min-height:208px\}/);
 assert.match(previewCss,/\.task-card-link-premium \.task-card-modern-clock/);
 assert.match(previewCss,/\.task-card-link-premium \.task-card-modern-action:not\(\.is-disabled\):not\(:disabled\):active\{[\s\S]*?transform:none/);
 console.log('PASS: link-only emerald and gold cards, true duration beside reward, descriptions retained and stable controls.');
}


const latestAdminClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const adminTaskCode=latestAdminClient.slice(latestAdminClient.indexOf('async function adminTasks(){'),
 latestAdminClient.indexOf('async function adminUsers(){'));
assert.match(adminTaskCode,/class="admin-task-metrics"/);
assert.match(adminTaskCode,/class="admin-task-today"/);
assert.match(adminTaskCode,/t\.link_24h_limit/,'Admin display per-task quota from backend');
assert.match(adminTaskCode,/t\.pending_today/,'Admin display pending count from backend');
assert.match(adminTaskCode,/t\.submitted_today/,'Admin display submitted count from backend');
assert.match(adminTaskCode,/Sao chép (?:trang )?đích/,'Keep shortlink destination URL copy button');
assert.match(adminTaskCode,/Admin đối soát/,'Show manual shortlink review guidance');
assert.match(latestAdminClient,/admin-link-task-hint/,'Admin link setup notes present');
assert.match(latestAdminClient,/if\(b\.category==='link'&&b\.review_mode!=='manual'\)/,
 'Admin form must not allow automatic credit mode for returned link');
const adminReviewCode=latestAdminClient.slice(latestAdminClient.indexOf('async function adminReviews(){'),
 latestAdminClient.indexOf('async function adminWithdrawals(){'));
assert.match(adminReviewCode,/pendingReturns/);
assert.match(adminReviewCode,/Đã quay về và giải phép tính/);
assert.match(adminReviewCode,/Duyệt sau đối soát/);
const adminCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(adminCss,/\.admin-tasks-panel/);
assert.match(adminCss,/min-height:44px/);
console.log('PASS: Admin can see per-task quotas, daily submissions, pending reconciliations, and mobile-accessible actions.');
const securityClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const securityCard=securityClient.slice(securityClient.indexOf('function taskDashboardCard('),
 securityClient.indexOf('// Dữ liệu IPv4 dùng để HIỂN THỊ'));
const ipPosition=securityCard.indexOf('class="task-security-ip"');
const noticePosition=securityCard.indexOf('class="task-security-policy"');
const devicePosition=securityCard.indexOf('class="task-security-id"');
assert.ok(ipPosition>=0&&ipPosition<noticePosition&&noticePosition<devicePosition,
 'Quota policy must be directly below current IP and above masked device code');
assert.match(securityCard,/taskSecurityNotice\(d,/);
assert.match(securityClient,/Quota chặn theo mã thiết bị và địa chỉ IP - đổi IP\/VPN\/4G không giúp vượt giới hạn\./);
const securityStyle=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(securityStyle,/\.task-security-compact p\.task-security-policy/);
const hmoobExtra=readFileSync(new URL('../public/i18n-extra.js',import.meta.url),'utf8');
assert.match(hmoobExtra,/Quota chặn theo mã thiết bị và địa chỉ IP - đổi IP\/VPN\/4G không giúp vượt giới hạn\./);
console.log('PASS: compact member fraud card shows visible IP/device quota policy right below IP in Vietnamese and Hmoob.');

const taskTabsCode=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const taskTabsView=taskTabsCode.slice(taskTabsCode.indexOf('async function tasks(){'),
 taskTabsCode.indexOf('async function referrals(){'));
const sidebarTasks=taskTabsCode.slice(taskTabsCode.indexOf('function renderSidebarNav('),taskTabsCode.indexOf('function renderShell(){'));
assert.match(sidebarTasks,/\['app','📱 Nhiệm vụ App'\]/);
assert.match(sidebarTasks,/\['link','🔗 Link'\]/);
assert.doesNotMatch(taskTabsView,/task-filter-row|data-action="filter-tasks"/);
assert.match(sidebarTasks,/aria-controls="task-nav-children"/);
assert.match(sidebarTasks,/user.role!=='member'/);
assert.doesNotMatch(taskTabsView,/\['other','Khác'\]/);
assert.doesNotMatch(taskTabsView,/\['all','Tất cả'\]|\['video','🎬 Video'\]/,
 'Neither All nor Video filter should be visible to members');
assert.match(taskTabsCode,/taskFilter:'link'/,'Link should be the default task tab');
assert.match(taskTabsView,/\['app','link','gmail'\]\.includes\(t\.category\)/,
 'Do not display video tasks in remaining member tabs');
assert.match(taskTabsCode,/\['app','link','gmail'\]\.includes\(el\.dataset\.filter\)/,
 'Only App, Link and Gmail filters can be selected');
assert.match(taskTabsCode,/function renderMemberTaskCard\(t\)/,
 'Existing member task card design must remain unchanged');
console.log('PASS: member task tabs show App, Link and Gmail, with Link default and no legacy video/other tasks.');

const cleanedReturnClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const cleanedReturnMethod=cleanedReturnClient.slice(
 cleanedReturnClient.indexOf('async function processLinkReturn(){'),
 cleanedReturnClient.indexOf('async function boot(){')
);
assert.match(cleanedReturnMethod,/params\.set\('return_attempt',result\.attempt_id\)/);
assert.match(cleanedReturnMethod,/rememberReturn\(result\.expires_at\)/);
const finishReturnClient=cleanedReturnClient.slice(cleanedReturnClient.indexOf('async function finishLinkReturn('),cleanedReturnClient.indexOf('function showReturnGate('));
assert.ok(finishReturnClient.indexOf('renderTaskResultModal')<finishReturnClient.indexOf('clearLinkReturnQuery()'));
assert.match(cleanedReturnClient,/params\.delete\('link_return'\)/);
assert.match(cleanedReturnClient,/attempt_id:c\.attemptId/);
console.log('PASS: exact return session retained until server receipt is displayed.');
{
 const client=cleanedReturnClient;
 const code=client.slice(client.indexOf('function cleanLandingTracking(){'),client.indexOf('// Link4M quay về'));
 const fixtureState={returnChallenge:null};
 const cases=[
  ['/?tv_st=fixture','/',true],
  ['/?ref=AB%20CD&tv_st=one&telegram=cards&tv_st=two&google_error=expired#section','/?ref=AB%20CD&telegram=cards&google_error=expired#section',true],
  ['/?%74v_st=fixture&other=a%2fb+z','/?other=a%2fb+z',true],
  ['/?tv_st=fixture&link_return=task','/?tv_st=fixture&link_return=task',false],
  ['/?tv_st=fixture&link_session=session','/?tv_st=fixture&link_session=session',false],
  ['/?tv_st=fixture&return_attempt=attempt','/?tv_st=fixture&return_attempt=attempt',false],
  ['/verify-link?tv_st=fixture&link_return=task','/verify-link?tv_st=fixture&link_return=task',false],
  ['/verify-link/task/session?tv_st=fixture','/verify-link/task/session?tv_st=fixture',false],
  ['/?ref=abc#section','/?ref=abc#section',false],
  ['/?tv_st_other=fixture','/?tv_st_other=fixture',false]
 ];
 for(const [input,expected,changed] of cases){
  const location=new URL(input,'https://nhiemvu.click'),savedState={menu:'tasks'};
  let writes=0;
  const history={state:savedState,replaceState(s,title,url){assert.equal(s,savedState);writes++;location.href=new URL(url,location).href;}};
  const run=new Function('state','location','window',code+'\nreturn cleanLandingTracking;')(fixtureState,location,{history});
  assert.equal(run(),changed);
  assert.equal(location.pathname+location.search+location.hash,expected);
  assert.equal(writes,changed?1:0);
  assert.equal(run(),false);
 }
 const location=new URL('/?tv_st=fixture','https://nhiemvu.click');
 const blocked=new Function('state','location','window',code+'\nreturn cleanLandingTracking;')({returnChallenge:{}},location,{history:{replaceState(){throw Error('must not write')}}});
 assert.equal(blocked(),false);assert.equal(location.search,'?tv_st=fixture');
 const boot=client.slice(client.indexOf('async function boot(){'),client.indexOf('async function loadMe('));
 assert.ok(boot.indexOf('resumeStoredReturn()')<boot.indexOf('cleanLandingTracking()'));
 assert.ok(boot.indexOf('processLinkReturn()')<boot.indexOf('cleanLandingTracking()'));
 const clear=client.slice(client.indexOf('function clearLinkReturnQuery(){'),client.indexOf('function returnStorageKey(){'));
 assert.ok(clear.indexOf('replaceState')<clear.indexOf('cleanLandingTracking()'));
 console.log('PASS: landing-only tv_st removal, preserves exact unrelated query, history state and active verification; no reload.');
}

const linkFraudWorkerSource=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
{
 const source=linkFraudWorkerSource.slice(linkFraudWorkerSource.indexOf('function linkObservationTags('),linkFraudWorkerSource.indexOf('async function recordTaskDevice('));
 const tag=new Function(source+'\nreturn linkObservationTags;')();
 for(const [flags,ua,check,expected] of [['000','fixture',null,'no_signal'],['00?','fixture',null,'unknown'],['','fixture',null,'unknown'],['000','',null,'unknown'],['100','fixture',null,'signal'],['???','fixture',{hosting:'hosting'},'signal'],['000','Genymotion',null,'signal']]){
  const req=new Request('https://example.com',{headers:{'X-TL-Link-Signals':flags,'User-Agent':ua}});
  assert.equal(tag(req,check).result,expected);
 }
 const before=await call('/api/admin/risk-events','GET',undefined,admCookie);
 assert.equal((await call('/api/admin/preflight-test','POST',{},newLogin.cookie)).status,403);
 const probe=await call('/api/admin/preflight-test','POST',{},admCookie);
 assert.equal(probe.status,200);assert.equal(probe.data.test_only,true);
 const after=await call('/api/admin/risk-events','GET',undefined,admCookie);
 assert.deepEqual(after.data.link_observations.checks,before.data.link_observations.checks,'Admin test must not count as live member traffic');
}

{
 const source=linkFraudWorkerSource.slice(linkFraudWorkerSource.indexOf('function telegramGroupUrl('),linkFraudWorkerSource.indexOf('async function getSettings('));
 const {telegramGroupUrl,telegramCommunity}=new Function(source+'\nreturn {telegramGroupUrl,telegramCommunity};')();
 const invite='https://t.me/+fixture_12345';
 assert.equal(telegramGroupUrl(invite),invite);
 assert.equal(telegramGroupUrl('https://t.me/joinchat/fixture_12345'),'https://t.me/joinchat/fixture_12345');
 assert.equal(telegramGroupUrl('https://t.me/tramcolua/'),'https://t.me/tramcolua');
 for(const invalid of ['https://t.me.evil.test/+fixture_12345','https://t.me@evil.test/+fixture_12345','javascript:alert(1)','https://t.me/+fixture_12345?x=1'])assert.equal(telegramGroupUrl(invalid),'');
 assert.equal(telegramCommunity({telegram_group_enabled:'0',telegram_group_url:invite}),'');
 assert.equal(telegramCommunity({telegram_group_enabled:'1',telegram_group_url:invite}),invite);
 const initialNoticeBalance=(await call('/api/me','GET',undefined,newLogin.cookie)).data.balance;
 const noticeConfig={announcement:'Thông báo thử nghiệm <script>',announcement_popup_enabled:'1',announcement_popup_title:'Thông báo thử',announcement_popup_tone:'gold',announcement_popup_share:'1',announcement_popup_frequency:'once',announcement_popup_start:'',announcement_popup_end:''};
 assert.equal((await call('/api/admin/settings','PUT',noticeConfig,newLogin.cookie)).status,403);
 assert.equal((await call('/api/admin/settings','PUT',{...noticeConfig,announcement_popup_tone:'invalid'},admCookie)).status,400);
 assert.equal((await call('/api/admin/settings','PUT',{...noticeConfig,announcement_popup_start:'2026-02-30'},admCookie)).status,400);
 assert.equal((await call('/api/admin/settings','PUT',noticeConfig,admCookie)).status,200);
 const notice=(await call('/api/member-overview','GET',undefined,newLogin.cookie)).data.announcement_popup;
 assert.equal(notice.body,noticeConfig.announcement);assert.equal(notice.tone,'gold');assert.equal(notice.frequency,'once');assert.ok(notice.revision);
 assert.equal((await call('/api/admin/settings','PUT',{announcement_popup_start:'9999-01-01'},admCookie)).status,200);
 assert.equal((await call('/api/member-overview','GET',undefined,newLogin.cookie)).data.announcement_popup,null);
 assert.equal((await call('/api/admin/settings','PUT',{announcement_popup_start:'',announcement_popup_enabled:'0'},admCookie)).status,200);
 assert.equal((await call('/api/member-overview','GET',undefined,newLogin.cookie)).data.announcement_popup,null);
 assert.equal((await call('/api/me','GET',undefined,newLogin.cookie)).data.balance,initialNoticeBalance);
 assert.equal((await call('/api/admin/settings','PUT',{announcement:''},admCookie)).status,200);
 assert.equal((await call('/api/admin/settings','PUT',{telegram_group_enabled:'1',telegram_group_url:invite},newLogin.cookie)).status,403);
 assert.equal((await call('/api/admin/settings','PUT',{telegram_group_enabled:'1',telegram_group_url:''},admCookie)).status,400);
 assert.equal((await call('/api/admin/settings','PUT',{telegram_group_enabled:'1',telegram_group_url:invite},admCookie)).status,200);
 assert.equal((await call('/api/member-overview','GET',undefined,newLogin.cookie)).data.telegram_group_url,invite);
 assert.equal((await call('/api/meta','GET')).data.telegram_group_url,undefined);
 assert.equal((await call('/api/admin/settings','PUT',{telegram_group_enabled:'0'},admCookie)).status,200);
 assert.equal((await call('/api/member-overview','GET',undefined,newLogin.cookie)).data.telegram_group_url,'');
 assert.equal((await call('/api/admin/settings','GET',undefined,admCookie)).data.settings.telegram_group_url,invite);
 assert.equal((await call('/api/admin/settings','PUT',{telegram_group_enabled:'0',telegram_group_url:''},admCookie)).status,200);
}

{
 const source=linkFraudWorkerSource.slice(linkFraudWorkerSource.indexOf('function buildPriorityFraudGroups('),linkFraudWorkerSource.indexOf('async function loadPriorityFraudGroups('));
 const build=new Function(source+'\nreturn buildPriorityFraudGroups;')();
 const users=['a','b','c'].map(id=>({id,role:'member',status:'active'}));
 const event=(user_id,device_code)=>({user_id,device_code,event_type:'device_seen',detail:'browser_id'});
 const payout=(user_id,bank_account)=>({user_id,bank_name:'Fixture',bank_account});
 const events=[event('a','aaaaaaaaaaaaaaaa'),event('b','aaaaaaaaaaaaaaaa'),event('c','cccccccccccccccc')];
 const withdrawals=[payout('a','100'),payout('b','200'),payout('c','100')];
 assert.equal(build(users,events,withdrawals).length,0,'Different counterparties do not create a priority fraud group');
 withdrawals.push(payout('b','100'));
 assert.deepEqual(build(users,events,withdrawals)[0].accounts.map(a=>a.user_id),['a','b']);
 assert.equal(build(users,events,[]).length,0);
 assert.equal(build(users,[],withdrawals).length,0);
 assert.equal(build(users.map(u=>({...u,status:'suspended'})),events,withdrawals).length,0);
 assert.equal((await call('/api/admin/fraud-priority','GET',undefined,newLogin.cookie)).status,403);
 const priority=await call('/api/admin/fraud-priority','GET',undefined,admCookie);
 assert.equal(priority.status,200);
 assert.equal(priority.data.audit_only,true);
}

{
 const source=linkFraudWorkerSource.slice(linkFraudWorkerSource.indexOf('function computeFraudProfiles('),linkFraudWorkerSource.indexOf('// Tập hợp quan hệ'));
 const score=new Function('isPublicIPv4','ipv6Network',source+'\nreturn computeFraudProfiles;')(()=>true,()=>null);
 const user={id:'quota-fixture',role:'member',email:'quota@example.com',status:'active'};
 const warnings=Array.from({length:20},(_,i)=>({user_id:user.id,event_type:i%2?'link_ip_quota_denied':'link_browser_quota_denied',detail:'link_owner:test|list'}));
 assert.equal(score([user],warnings,[],[])[0].score,0,'Quota warnings alone never increase payout risk');
}

assert.match(linkFraudWorkerSource,/LINK_RETURN_FAST_SECONDS = 20/);
assert.match(linkFraudWorkerSource,/event\(env,req,'link_return_too_fast'/);
assert.match(linkFraudWorkerSource,/LINK_CONFIRM_OPEN = 253402300799000/,'Returned Link verification remains recoverable');
assert.match(linkFraudWorkerSource,/task_url:url,resumed:true/,'Restart resumes original issuance');
assert.match(linkFraudWorkerSource,/risk_override_reason/);
assert.match(linkFraudWorkerSource,/link_fast_return_approved/);
const reviewFraudClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
assert.match(reviewFraudClient,/Lượt quay về dưới 20 giây/);
assert.match(reviewFraudClient,/data-fast-return/);
assert.match(reviewFraudClient,/Cần ít nhất 20 ký tự ghi rõ căn cứ đối soát/);
assert.match(reviewFraudClient,/admin-link-risk-warning/);
console.log('PASS: anti-fraud flags very fast returns, allows only one active Link attempt, requires Admin override evidence, and preserves manual reward approval.');

const oneReturnWorker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
assert.match(oneReturnWorker,/async function linkReturnUsage\(/);
assert.match(oneReturnWorker,/UPDATE task_attempts SET available_at=\?/);
assert.match(oneReturnWorker,/attemptSeconds=task\.category==='app'\?7\*86400:task\.category==='link'\?86400:1200/);
assert.match(oneReturnWorker,/link_24h_count:used/);
console.log('PASS: unique counted destination returns, 0/2 -> 1/2 -> 2/2, long genuine sessions, no duplicate or rejected return refunds.');

const outcomeClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const outcomeCode=outcomeClient.slice(
 outcomeClient.indexOf('function closeTaskResultModal(onClosed){'),
 outcomeClient.indexOf('async function api(',outcomeClient.indexOf('function closeTaskResultModal(onClosed){'))
);
assert.ok(outcomeCode.length>1500,'Task result modal renderer must exist');
const outcomeCover={};
const outcomeRoot={
 innerHTML:'',
 querySelector(selector){return selector==='.task-result-primary'?{focus(){}}:selector==='.task-result-cover'&&this.innerHTML?outcomeCover:null;}
};
const outcomeClasses=new Set();
const outcomeDocument={
 getElementById(id){return id==='modal-root'?outcomeRoot:null;},
 body:{classList:{
  add(v){outcomeClasses.add(v);},
  remove(v){outcomeClasses.delete(v);}
 }}
};
let overviewResumeCalls=0;
const outcomeFns=new Function('document','fmt','showOverviewNotice','window',outcomeCode+
 '\nreturn {renderTaskResultModal,closeTaskResultModal};')(
 outcomeDocument,n=>String(n),()=>{overviewResumeCalls++;},{matchMedia:()=>({matches:true})}
);
outcomeFns.renderTaskResultModal({status:'approved',reward:400});
assert.match(outcomeRoot.innerHTML,/task-result-success/);
assert.match(outcomeRoot.innerHTML,/Hoàn thành nhiệm vụ!/);
assert.match(outcomeRoot.innerHTML,/Bạn vừa nhận được/);
assert.match(outcomeRoot.innerHTML,/\+<span class="tl-reward-number">400<\/span> Lúa/);
assert.match(outcomeRoot.innerHTML,/Đã cộng Lúa/);
assert.doesNotMatch(outcomeRoot.innerHTML,/Chờ Admin duyệt/);
assert.ok(outcomeClasses.has('task-result-open'));
outcomeFns.closeTaskResultModal();
assert.equal(overviewResumeCalls,1);
assert.equal(outcomeRoot.innerHTML,'');
assert.ok(!outcomeClasses.has('task-result-open'));
outcomeFns.renderTaskResultModal({status:'pending',reward:400});
assert.match(outcomeRoot.innerHTML,/task-result-pending/);
assert.match(outcomeRoot.innerHTML,/Đang chờ duyệt!/);
assert.match(outcomeRoot.innerHTML,/tl-pending-clock/);
assert.match(outcomeRoot.innerHTML,/>\s*<span class="tl-reward-number">400<\/span> Lúa/);
assert.doesNotMatch(outcomeRoot.innerHTML,/\+<span class="tl-reward-number">|tl-reward-check/);
assert.match(outcomeRoot.innerHTML,/Phần thưởng dự kiến/);
assert.match(outcomeRoot.innerHTML,/Chờ Admin duyệt/);
assert.match(outcomeRoot.innerHTML,/Lúa chỉ được cộng sau khi Admin xác nhận/);
assert.doesNotMatch(outcomeRoot.innerHTML,/Bạn vừa nhận được|Đã cộng Lúa/);
outcomeFns.renderTaskResultModal({status:'pending',reward:400},{linkReturn:true});
assert.match(outcomeRoot.innerHTML,/Nhiệm vụ đang chờ Admin đối soát/);
assert.doesNotMatch(outcomeRoot.innerHTML,/task-result-success|Đã cộng Lúa/);
outcomeFns.renderTaskResultModal({status:'pending',reward:400},{partnerPending:true});
assert.match(outcomeRoot.innerHTML,/task-result-pending|Đang chờ duyệt!/);
assert.match(outcomeRoot.innerHTML,/Phần thưởng dự kiến/);
assert.match(outcomeRoot.innerHTML,/Lúa sẽ được cộng khi nhiệm vụ được duyệt/);
assert.doesNotMatch(outcomeRoot.innerHTML,/Đã cộng Lúa|Chờ Admin|tl-reward-check/);
let closed=0;outcomeFns.closeTaskResultModal(()=>{closed++;assert.equal(outcomeRoot.innerHTML,'');});assert.equal(closed,1);
outcomeFns.renderTaskResultModal({status:'rejected',reward:0});
assert.doesNotMatch(outcomeRoot.innerHTML,/task-result-success|Bạn vừa nhận được/);
assert.match(outcomeRoot.innerHTML,/task-result-pending/);
assert.match(outcomeClient,/await afterAction\('tasks'\);\s*if\(state\.me\?\.user\?\.id!==receiptUser[\s\S]*?renderTaskResultModal\(r\);\s*if\(receiptKey&&document\.getElementById\('modal-root'\)\?\.querySelector\('\.task-result-cover'\)\)markApprovalPopupSeen\(receiptKey\);/,
 'Task claim should show result popup only after server response and wallet refresh');
assert.match(outcomeClient,/async function finishLinkReturn\(result\)\{[\s\S]*?await afterAction\('tasks'\);[\s\S]*?renderTaskResultModal\(result,\{linkReturn:true\}\)/,
 'Link return must show amber pending popup after server response');
assert.match(outcomeClient,/if\(act==='close-task-result'\)/);
assert.match(outcomeClient,/e\.target\.classList\?\.contains\('task-result-cover'\)/);
const outcomeCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(outcomeCss,/\.task-result-success/);
assert.match(outcomeCss,/\.task-result-pending/);
assert.match(outcomeCss,/\.task-result-pending \.task-result-modal\.modal\{[^}]*border-radius:50%/);
assert.match(outcomeCss,/\.task-result-pending \.task-result-modal \.task-result-primary\.btn\{[^}]*min-height:44px/);
assert.match(outcomeCss,/\.task-result-pending \.tl-pending-clock/);
assert.match(outcomeCss,/min-height:58px/,'Result button must have a large mobile tap target');
assert.match(outcomeCss,/@media\(prefers-reduced-motion:reduce\)/);
const outcomeI18n=readFileSync(new URL('../public/i18n-extra.js',import.meta.url),'utf8');
assert.match(outcomeI18n,/"Hoàn thành nhiệm vụ!":/);
assert.match(outcomeI18n,/"Đã gửi nhiệm vụ thành công!":/);
assert.match(outcomeI18n,/"Đang chờ duyệt!":/);
assert.match(outcomeI18n,/"Chờ Admin duyệt":/);
console.log('PASS: styled task outcome dialog selects green only for approved with real reward, amber for Admin pending, mobile controls and Hmoob.');

const startProgressClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const startProgressCode='let navigationSequence=1;\n'+startProgressClient.slice(
 startProgressClient.indexOf('function renderTaskStartProgress('),
 startProgressClient.indexOf('function renderAttemptModal(){')
);
assert.ok(startProgressCode.length>1500,'Task start progress flow must be present');
const startProgressEvents=[];
const startProgressRoot={
 _html:'',
 set innerHTML(html){this._html=html;startProgressEvents.push(html);},
 get innerHTML(){return this._html;},
 querySelector(selector){
  if(selector==='.task-start-modal')return {focus(){}};
  if(selector==='.task-start-cover'&&this._html.includes('task-start-cover'))return {};
  return null;
 }
};
const startProgressDoc={getElementById(id){return id==='modal-root'?startProgressRoot:null;}};
const startProgressState={
 memberTasks:[{id:'link4m-id',title:'Link4M & thật',reward:400}],
 pendingTaskRules:'link4m-id',attempt:null
};
let resolveStartProgress;
let startProgressReadyAtTimer='',startProgressRulesRestored=0,startProgressAttemptShown=0;
const startProgressNavigated=[];
const startProgressFns=new Function(
 'state','document','esc','safeUrl','api','location','showTaskRules','renderAttemptModal','setTimeout',
 startProgressCode+'\nreturn {renderTaskStartProgress,startTask};'
)(
 startProgressState,startProgressDoc,
 v=>String(v).replaceAll('&','&amp;'),v=>String(v),
 ()=>new Promise(resolve=>{resolveStartProgress=resolve;}),
 {assign(url){startProgressNavigated.push(url);}},
 ()=>{startProgressRulesRestored++;},
 ()=>{startProgressAttemptShown++;},
 (callback,ms)=>{assert.equal(ms,750);startProgressReadyAtTimer=startProgressRoot.innerHTML;callback();}
);
const startProgressPromise=startProgressFns.startTask('link4m-id');
assert.match(startProgressRoot.innerHTML,/task-start-modal is-checking/);
assert.match(startProgressRoot.innerHTML,/Đang kiểm tra phiên nhiệm vụ/);
assert.match(startProgressRoot.innerHTML,/Hệ thống đang kiểm tra tài khoản và giới hạn/);
assert.doesNotMatch(startProgressRoot.innerHTML,/Đã khởi tạo nhiệm vụ/);
resolveStartProgress({attempt_id:'attempt-test',category:'link',
 review_mode:'manual',task_url:'https://example.com/short-link'});
await startProgressPromise;
assert.equal(startProgressReadyAtTimer,'','No artificial delay after a successful start');
assert.deepEqual(startProgressNavigated,['https://example.com/short-link'],
 'After server-created stage, manual link must open in same tab');
assert.equal(startProgressAttemptShown,0,'Do not show CAPTCHA/evidence before link redirect');
assert.equal(startProgressRulesRestored,0,'Successful task start must not restore rules modal');
// Simulate older Chrome: URL constructor exists, static canParse does not.
function LegacyURL(...args){return new URL(...args);}
const legacyNavigated=[];
let legacyRestored=0,legacyURL='https://example.com/legacy';
const legacyStart=new Function('state','document','esc','safeUrl','api','location','showTaskRules','renderAttemptModal','setTimeout','URL',startProgressCode+'\nreturn startTask;')(
 startProgressState,startProgressDoc,String,String,
 async()=>({attempt_id:'legacy-test',category:'link',review_mode:'manual',task_url:legacyURL}),
 {assign:url=>legacyNavigated.push(url)},()=>{legacyRestored++;},()=>{throw Error('Unexpected modal');},()=>{},LegacyURL);
assert.equal(LegacyURL.canParse,undefined);
await legacyStart('link4m-id');assert.deepEqual(legacyNavigated,['https://example.com/legacy']);
for(const invalid of ['http://example.com','javascript:alert(1)','https://','https://user:pass@example.com']){
 legacyURL=invalid;await assert.rejects(()=>legacyStart('link4m-id'),/HTTPS hợp lệ/);
}
assert.equal(legacyNavigated.length,1);assert.equal(legacyRestored,4);
const ipv4RaceCode=linkOpenClient.slice(linkOpenClient.indexOf('function firstSuccessfulIPv4('),linkOpenClient.indexOf('async function resolvePublicIPv4('));
const ipv4Race=new Function(ipv4RaceCode+'\nreturn firstSuccessfulIPv4;')();
assert.equal(await ipv4Race([Promise.reject(Error('offline')),Promise.resolve('203.0.113.1')]),'203.0.113.1');
await assert.rejects(()=>ipv4Race([Promise.reject(Error('a')),Promise.reject(Error('b'))]),e=>e.errors.length===2);
console.log('PASS: legacy URL constructor redirects safe HTTPS only; invalid URLs blocked; IPv4 provider fallback.');
assert.match(startProgressEvents[0],/Link4M &amp; thật/,'Task name must be HTML escaped');
assert.ok(startProgressEvents.some(v=>v.includes('is-checking')),
 'Checking stage must be visible before redirect');
let apiRejectCount=0,recoveredRules=0;
const errorStartFns=new Function(
 'state','document','esc','safeUrl','api','location','showTaskRules','renderAttemptModal','setTimeout',
 startProgressCode+'\nreturn {startTask};'
)(
 startProgressState,startProgressDoc,v=>String(v),v=>String(v),
 async()=>{apiRejectCount++;throw new Error('Quota đã hết');},
 {assign(){throw new Error('No redirect on API failure');}},
 ()=>{recoveredRules++;startProgressRoot.innerHTML='<div class="task-rules-cover">Quy tắc</div>';},
 ()=>{throw new Error('No attempt modal on API failure');},
 (callback)=>callback()
);
await assert.rejects(errorStartFns.startTask('link4m-id'),/Quota đã hết/);
assert.equal(apiRejectCount,1);
assert.equal(recoveredRules,1,'API errors should restore rules rather than leaving spinner forever');
assert.doesNotMatch(startProgressRoot.innerHTML,/task-start-modal is-ready/,
 'API error must never show created success');
const startProgressCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
assert.match(startProgressCss,/\.task-start-cover\.modal-cover/);
assert.match(startProgressCss,/\.task-start-modal\.modal/);
assert.match(startProgressCss,/\.task-start-spinner/);
assert.match(startProgressCss,/@media\(max-width:480px\)/);
assert.match(startProgressCss,/min-height:44px/,'Touch-accessible fallback link must be available');
const startProgressHmoob=readFileSync(new URL('../public/i18n-extra.js',import.meta.url),'utf8');
assert.match(startProgressHmoob,/"Đang kiểm tra nhiệm vụ\.\.\.":/);
assert.match(startProgressHmoob,/"Đã khởi tạo nhiệm vụ":/);
console.log('PASS: start-task modal shows checking, redirects only after server success, restores rules on failure.');

const memberSafeWorker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
const memberSafeClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const memberQuotaUi=memberSafeClient.slice(memberSafeClient.indexOf('function renderMemberTaskCard('),memberSafeClient.indexOf('async function tasks(){'));
assert.ok(memberQuotaUi.length>1500,'Member task card renderer must exist');
assert.doesNotMatch(memberQuotaUi,/link đích|trang đích|lượt quay về/i,'Member quota must not reveal destination-link terminology');
assert.match(memberQuotaUi,/Đã sử dụng \$\{used\}\/\$\{maxUses\} lượt/);
assert.match(memberQuotaUi,/Đã hết lượt\./);
assert.match(memberQuotaUi,/Không khả dụng/);
assert.doesNotMatch(memberQuotaUi,/IP này đã|Mã trình duyệt đã|Tạm khóa lượt theo mạng/);
assert.match(memberQuotaUi,/const blockNote=exhausted\?'Đã hết lượt\.'/);
assert.match(memberSafeWorker,/Bạn đã sử dụng hết số lượt của nhiệm vụ này hôm nay/);
assert.doesNotMatch(memberSafeWorker,/fail\(429,'Bạn đã dùng hết lượt quay về/);
assert.doesNotMatch(memberSafeWorker,/fail\(409,'Chưa ghi nhận lượt quay về/);
assert.match(memberSafeClient,/Sao chép (?:trang )?đích/,'Admin must keep destination copy utility');
const memberSafeHmoob=readFileSync(new URL('../public/i18n-extra.js',import.meta.url),'utf8');
assert.match(memberSafeHmoob,/"Bạn đã sử dụng hết số lượt của nhiệm vụ này hôm nay\./);
assert.match(memberSafeHmoob,/"Đã nhận yêu cầu xác minh\. Nhiệm vụ đang chờ Admin đối soát\."/);
const memberSafeI18n=readFileSync(new URL('../public/i18n.js',import.meta.url),'utf8');
assert.match(memberSafeI18n,/Đã sử dụng/);
console.log('PASS: member task quota avoids destination-link jargon while preserving Admin destination copy and security limits.');
assert.match(readFileSync(new URL('../src/worker.js',import.meta.url),'utf8'),
 /WHERE status='paid' AND vnd_amount>=5000/,
 'Server must exclude paid withdrawals below configured current min from public carousel');
console.log('PASS: legacy 1.000 VND transaction kept for audit but excluded from public 5.000 VND-minimum payment ticker.');

const paymentAutoClient=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const paymentAutoSrc=paymentAutoClient.slice(
 paymentAutoClient.indexOf('function paidAnnouncementSignature('),
 paymentAutoClient.indexOf('const BANK_LIST',paymentAutoClient.indexOf('function paidAnnouncementSignature('))
);
assert.ok(paymentAutoSrc.includes("api('/api/public-paid-announcements')"),
 'New payments must poll their lightweight endpoint without a manual update');
assert.match(paymentAutoSrc,/paidRefreshTimer=setInterval\(refreshPaidRotation,15000\)/,
 'Members check fresh paid transactions every 15 seconds while viewing');
assert.match(paymentAutoSrc,/document.addEventListener\('visibilitychange'/,
 'iPhone tab resume must refresh new paid transactions right away');
assert.match(paymentAutoSrc,/displayPaidRotation\(Number\(box.dataset.active\|\|0\)\+1\)/,
 'Successive slides must automatically rotate in chronological order');
assert.match(paymentAutoSrc,/if\(slides.length>1\)\{/,
 'Multiple eligible payments rotate automatically on every iPhone');
assert.doesNotMatch(paymentAutoSrc,/matchMedia\('prefers-reduced-motion/,
 'Reduce Motion should disable visual animation, not freeze the payment list');

assert.match(paymentAutoClient,/const signature=paidAnnouncementSignature\(payments\)/,
 'Initial dashboard and refresh must compare identical signatures');
console.log('PASS: public paid ticker cycles old -> new, polls automatically every 15 seconds and refreshes after iPhone tab resume.');



// Giao diện compact dùng chung: được nạp SAU các stylesheet cũ để thay đổi
// khoảng trắng mà không sửa dữ liệu, điều kiện xét thưởng hay API.
const compactStyle=readFileSync(new URL('../public/compact.css',import.meta.url),'utf8');
const compactLink=publicHomepage.match(/\/compact\.css\?v=[^"\s]+/)?.[0];
assert.ok(compactLink,'Versioned compact CSS link must be present');
assert.ok(publicHomepage.includes(compactLink),'Compact CSS must be loaded on the public app shell');
assert.ok(publicHomepage.indexOf(compactLink)>publicHomepage.indexOf('/payout-accounts.css?'),
 'Compact stylesheet must load last to override member/Admin page styles');
for(const section of [
 '.layout .global-payment-wrap:not([hidden])',
 '.layout .task-stats',
 '.layout .task-security-compact',
 '.layout .content .task-card-modern',
 '.layout .withdraw-fee-preview',
 '.layout .shop-hero',
 '.layout .sorder-summary',
 '.layout .cards-hero',
 '.layout .admin-tasks-panel'
]){
 assert.ok(compactStyle.includes(section),'Missing compact styling for '+section);
}
assert.match(compactStyle,/@media\(max-width:730px\)/,
 'Compact layout must have dedicated mobile styles');
assert.match(compactStyle,/min-height:44px/,
 'Mobile forms and buttons must retain 44px touch height');
assert.match(compactStyle,/font-size:16px;min-height:44px/,
 'Form controls must avoid iPhone Safari input auto zoom');
assert.match(compactStyle,/\.layout \.task-payment \.paid-slide\{min-height:79px\}/,
 'Paid ticker must retain its rotating slides while reducing vertical height');
assert.doesNotMatch(compactStyle,/\.task-payment\s*\{[^}]*display\s*:\s*none/,
 'Compact mode must not hide the paid notification carousel');
assert.doesNotMatch(compactStyle,/\.layout\s+\.task-security-compact\s*\{[^}]*display\s*:\s*none/,
 'Fraud prevention information must remain visible');
console.log('PASS: unified compact responsive UI loaded last for tasks, payout, shopping, cards and admin; mobile tap targets retained.');


// Kiểm thử vuốt quay lại từ link nhiệm vụ: BFCache không được giữ popup cũ.
const swipeGuardStart=frontendForWelcome.indexOf('let taskPageWasLeft=false;');
const swipeGuardEnd=frontendForWelcome.indexOf('// Refresh only a pending Telegram link on return;',swipeGuardStart);
assert.ok(swipeGuardStart>0&&swipeGuardEnd>swipeGuardStart,
 'Task page must register mobile history return handlers');
const swipeGuardSource=frontendForWelcome.slice(swipeGuardStart,swipeGuardEnd);
const swipeVM=await import('node:vm');
function swipeBackFixture({role='member',view='tasks',taskDialog=false}={}){
 const windowHandlers={},documentHandlers={};
 let reloadCount=0;
 const fakeDocument={
  hidden:false,
  getElementById(id){return id==='modal-root'?{
   querySelector(){return taskDialog?{}:null;}
  }:null;},
  addEventListener(name,cb){documentHandlers[name]=cb;}
 };
 const fakeWindow={
  location:{reload(){reloadCount++;}},
  addEventListener(name,cb){windowHandlers[name]=cb;}
 };
 swipeVM.runInNewContext(swipeGuardSource,{
  state:{me:role?{user:{role}}:null,view},
  window:fakeWindow,
  document:fakeDocument
 });
 return {windowHandlers,documentHandlers,fakeDocument,get reloadCount(){return reloadCount;}};
}
const swipeOld=swipeBackFixture();
swipeOld.windowHandlers.pageshow({persisted:true});
assert.equal(swipeOld.reloadCount,0,'Ordinary initial page load must not reload again');
swipeOld.windowHandlers.pagehide();
swipeOld.windowHandlers.pageshow({persisted:true});
assert.equal(swipeOld.reloadCount,1,'Returning via Chrome/Safari swipe-back must reload frozen task page');
swipeOld.documentHandlers.visibilitychange();
swipeOld.windowHandlers.pageshow({persisted:true});
assert.equal(swipeOld.reloadCount,1,'Multiple mobile resume events must not cause reload loop');
const swipeForeground=swipeBackFixture({taskDialog:true,view:'overview'});
swipeForeground.windowHandlers.pagehide();
swipeForeground.fakeDocument.hidden=true;
swipeForeground.windowHandlers.pageshow({persisted:true});
assert.equal(swipeForeground.reloadCount,0,'Do not refresh while the restored task page remains hidden');
swipeForeground.fakeDocument.hidden=false;
swipeForeground.documentHandlers.visibilitychange();
assert.equal(swipeForeground.reloadCount,1,'Chrome visibilitychange fallback refreshes on return');
const swipeOtherPage=swipeBackFixture({view:'profile'});
swipeOtherPage.windowHandlers.pagehide();
swipeOtherPage.windowHandlers.pageshow({persisted:true});
assert.equal(swipeOtherPage.reloadCount,0,'Normal member profile navigation must not refresh needlessly');
const swipeAdmin=swipeBackFixture({role:'admin'});
swipeAdmin.windowHandlers.pagehide();
swipeAdmin.windowHandlers.pageshow({persisted:true});
assert.equal(swipeAdmin.reloadCount,0,'Admin work must not be interrupted by member task refresh');
assert.doesNotMatch(swipeGuardSource,/api\s*\(|\/api\/tasks|startTask\s*\(|processLinkReturn\s*\(/,
 'Returning without completing a task must never create a claim, consume quota or submit a return');
console.log('PASS: Android and iPhone swipe-back reloads frozen task page once, but normal navigation and Admin stay intact.');

// BBMKTS draft settings persist without publishing or touching existing wallets.
{
 const config={title:'BBMKTS thử nghiệm cấu hình',category:'link',url:'',reward:10,review_mode:'manual',repeat_policy:'daily',is_active:false,bbmkts_creation:'developer',bbmkts_verification:'api_view'};
 const made=await call('/api/admin/tasks','POST',config,admCookie);
 assert.equal(made.status,201);
 const taskId=made.data.id;
 const listed=await call('/api/admin/tasks','GET',undefined,admCookie);
 const item=listed.data.tasks.find(x=>x.id===taskId);
 assert.equal(item.bbmkts_creation,'developer');
 assert.equal(item.bbmkts_verification,'api_view');
 assert.equal(Number(item.is_active),0);
 assert.equal((await call('/api/admin/tasks/'+taskId,'PATCH',{...config,is_active:true},admCookie)).status,400);
 const oldClient={...config,is_active:true};delete oldClient.bbmkts_creation;delete oldClient.bbmkts_verification;
 assert.equal((await call('/api/admin/tasks/'+taskId,'PATCH',oldClient,admCookie)).status,400);
 assert.equal((await call('/api/admin/tasks/'+taskId,'DELETE',{},admCookie)).status,200);
 console.log('PASS: admin BBMKTS draft saved, old-client activation blocked, clean deletion.');
}

{
 const source={id:'example_source',name:'Nguồn thử',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?token={token}&url={destination}',short_path:'shortenedUrl',view_url:'https://example.com/view/{alias}',view_path:'views'};
 assert.equal((await call('/api/admin/link-sources','POST',{...source,create_method:'quick'},admCookie)).status,200);
 const beforeMethod=sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_config:'+source.id).value;
 assert.equal((await call('/api/admin/link-sources','POST',{...source,create_method:'developer'},admCookie)).status,200);
 assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_config:'+source.id).value,beforeMethod,'Method label must not invalidate historical API configuration');
 assert.equal((await call('/api/admin/link-sources','POST',source,admCookie)).data.source.create_method,'developer','Old client must preserve custom method');
 assert.equal((await call('/api/admin/link-sources','POST',{...source,create_method:'invalid'},admCookie)).status,400);
 const list=await call('/api/admin/link-sources','GET',undefined,admCookie);
 assert.equal(list.data.sources.find(s=>s.id===source.id).create_method,'developer');
 assert.ok(list.data.sources.some(s=>s.id==='example_source'&&!s.create_ready));
 assert.ok(!list.data.sources.some(s=>s.id==='bbmkts'),'BBMKTS is not registered unless Admin explicitly saves it');
 assert.equal((await call('/api/admin/tasks','POST',{title:'Nguồn chưa đăng ký',category:'link',url:'https://example.com/manual',reward:1,review_mode:'manual',repeat_policy:'daily',is_active:false,link_source_id:'bbmkts',link_source_creation:'manual'},admCookie)).status,400);
 const cfg={title:'Nguồn chung thử nghiệm',category:'link',url:'',reward:1,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:'example_source',link_source_creation:'api',link_source_verification:'api_view'};
 assert.equal((await call('/api/admin/tasks','POST',cfg,admCookie)).status,400);
 const made=await call('/api/admin/tasks','POST',{...cfg,is_active:false},admCookie);assert.equal(made.status,201);
 const listed=await call('/api/admin/tasks','GET',undefined,admCookie);
 assert.equal(listed.data.tasks.find(t=>t.id===made.data.id).link_source_id,'example_source');
 assert.equal((await call('/api/admin/link-sources/identity','POST',{id:source.id,code:'PCS_CUSTOM',name:'Tên mới'},admCookie)).status,200);
 const renamed=(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources.find(s=>s.id===source.id);
 assert.equal(renamed.code,'pcs_custom');assert.equal(renamed.name,'Tên mới');assert.equal(renamed.secret_name,'LINK_PROVIDER_TOKEN_EXAMPLE_SOURCE');
 assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_config:'+source.id).value,beforeMethod);
 assert.equal((await call('/api/admin/tasks','GET',undefined,admCookie)).data.tasks.find(t=>t.id===made.data.id).link_source_id,source.id);
 assert.equal((await call('/api/admin/link-sources/identity','POST',{id:source.id,code:'azlink',name:'Tên mới'},admCookie)).status,409);
 assert.equal((await call('/api/admin/link-sources','POST',{...source,id:'pcs_custom'},admCookie)).status,409);
 const removeWithLinkedTask=await call('/api/admin/link-sources/remove','POST',{id:'example_source'},admCookie);
 assert.equal(removeWithLinkedTask.status,200,JSON.stringify(removeWithLinkedTask));
 assert.equal(sqlite.prepare('SELECT is_active FROM tasks WHERE id=?').get(made.data.id).is_active,0,'Only the task attached to the deleted source must be disabled.');
 assert.equal((await call('/api/admin/tasks/'+made.data.id,'DELETE',{},admCookie)).status,200);
 assert.ok(!(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources.some(s=>s.id==='example_source'));
 assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_identity:'+source.id),undefined);
 console.log('PASS: explicit source registration, safe deletion, incomplete source cannot publish.');
}

{
 const source={id:'mock_source',name:'Nguồn mô phỏng',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?token={token}&url={destination}',short_path:'shortenedUrl',view_url:'https://example.com/view/{alias}',view_path:'views'};
 env.LINK_PROVIDER_TOKEN_MOCK_SOURCE='mock-only-secret';
 assert.equal((await call('/api/admin/link-sources','POST',source,admCookie)).status,200);
 const cfg={title:'Link riêng mô phỏng',category:'link',url:'',reward:11,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:'mock_source',link_source_creation:'api',link_source_verification:'api_view'};
 const made=await call('/api/admin/tasks','POST',cfg,admCookie);assert.equal(made.status,201,JSON.stringify(made));
 const taskId=made.data.id;
 const ip='203.0.113.211',device='c1234567-1234-4123-8123-123456789abc';
 const member=await call('/api/auth/register','POST',{name:'Thử nguồn chung',email:'generic-source-member@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);
 assert.equal(member.status,201,JSON.stringify(member));
 const balance=(await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance;
 let creates=0,checks=0;
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async (raw,options)=>{
  const u=new URL(raw);assert.equal(u.hostname,'example.com');assert.equal(options.redirect,'manual');
  if(u.pathname==='/create'){
   creates++;assert.equal(u.searchParams.get('token'),'mock-only-secret');const dest=new URL(u.searchParams.get('url'));assert.equal(dest.origin,'https://nhiemvu.click');assert.match(dest.pathname,new RegExp('^/verify-link/'+taskId+'/[0-9a-f-]{36}$','i'));assert.equal(dest.search,'');const routed=await worker.fetch(new Request(dest),env);assert.equal(routed.status,302);assert.equal(routed.headers.get('Cache-Control'),'no-store');const canonical=new URL(routed.headers.get('Location'));assert.equal(canonical.searchParams.get('link_return'),taskId);assert.equal(canonical.searchParams.get('link_session'),dest.pathname.split('/').pop());
   return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/mock'+creates}),{headers:{'Content-Type':'application/json'}});
  }
  if(u.pathname==='/view/mock2'){checks++;return new Response('{"views":1}',{headers:{'Content-Type':'application/json'}});}
  throw Error('Unexpected provider URL');
 };
 try{
  // A saved pre-upgrade source policy is intentionally inert; do not delete historical settings.
  sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('link_source_quota:mock_source',JSON.stringify({account:1,ip:1,browser:1}));
  assert.equal((await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources.find(s=>s.id==='mock_source').quota,undefined);
  assert.equal((await call('/api/admin/link-sources/quota','POST',{id:'mock_source',account:1,ip:1,browser:1},admCookie)).status,404);
  const start=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);
  assert.equal(start.status,200,JSON.stringify(start));assert.equal(start.data.task_url,'https://example.com/go/mock1');
  const newIP='203.0.113.210';
  const repeatStart=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);
  assert.equal(repeatStart.status,200,JSON.stringify(repeatStart));
  assert.equal(repeatStart.data.attempt_id,start.data.attempt_id);
  assert.equal(repeatStart.data.task_url,start.data.task_url);
  assert.equal(creates,1,'Same-network retry reuses original alias');
  const changedNetwork=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,newIP,device);
  assert.equal(changedNetwork.status,200,JSON.stringify(changedNetwork));
  assert.notEqual(changedNetwork.data.attempt_id,start.data.attempt_id);
  assert.equal(changedNetwork.data.task_url,'https://example.com/go/mock2');
  assert.equal(creates,2);
  assert.equal(sqlite.prepare('SELECT expires_at FROM task_attempts WHERE id=?').get(start.data.attempt_id).expires_at,0);
  const path='/api/tasks/'+taskId+'/return';
  const fresh=changedNetwork.data;
  const direct=await call('/api/tasks/'+taskId+'/submit','POST',{attempt_id:fresh.attempt_id,answer:fresh.a+fresh.b,evidence:'mock proof direct bypass'},member.cookie,newIP,device);
  assert.equal(direct.status,409);
  assert.equal((await call(path,'POST',{},member.cookie,newIP,device)).status,409);
  // A recoverable old issuance may return on a new IP, but the reservation stays at issuance IP.
  sqlite.prepare('UPDATE task_attempts SET expires_at=? WHERE id=?').run(Date.now()-1,fresh.attempt_id);
  const challenge=await call(path,'POST',{link_session:fresh.attempt_id},member.cookie,ip,device);
  assert.equal(challenge.status,200,JSON.stringify(challenge));
  assert.equal(sqlite.prepare('SELECT ip FROM task_attempts WHERE id=?').get(fresh.attempt_id).ip,newIP);
  assert.ok([409,429].includes((await call(path,'POST',{link_session:start.data.attempt_id},member.cookie,ip,device)).status),'Older alias cannot replace the confirmation already reserved on the new network');
  const resumeConfirm=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);
  assert.equal(resumeConfirm.status,200);assert.equal(resumeConfirm.data.resume_confirmation,true);
  assert.equal(resumeConfirm.data.attempt_id,fresh.attempt_id);assert.equal(creates,2);
  const result=await call(path,'POST',{answer:challenge.data.a+challenge.data.b,link_session:fresh.attempt_id},member.cookie,ip,device);
  assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.status,'pending');assert.equal(checks,1);
  const audit=(await call('/api/admin/reviews','GET',undefined,admCookie)).data.reviews.find(x=>x.task_id===taskId);
  assert.equal(audit.started_ip,newIP);assert.equal(audit.submitted_ip,ip);
  const record=sqlite.prepare('SELECT evidence,status,ip FROM task_completions WHERE task_id=?').get(taskId);
  assert.match(record.evidence,/Alias: mock2; View API: 1/);assert.match(record.evidence,/LINK_RETURN_RECOVERED_V1/);
  assert.equal(record.status,'pending');assert.equal(record.ip,newIP);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,balance);
  // The old account/browser source cap must not block a different eligible task of this source.
  const failedTask=await call('/api/admin/tasks','POST',{title:'Mock timeout guard',category:'link',url:'',reward:3,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:'mock_source',link_source_creation:'api',link_source_verification:'api_view'},admCookie);
  assert.equal(failedTask.status,201,JSON.stringify(failedTask));
  let calls=0;
  globalThis.fetch=async()=>{calls++;throw new Error('mock upstream timeout');};
  const failedPath='/api/tasks/'+failedTask.data.id+'/start';
  const firstFailure=await call(failedPath,'POST',{},member.cookie,ip,device);
  assert.equal(firstFailure.status,502,JSON.stringify(firstFailure));
  assert.equal(calls,1,'No automatic provider retry');
  const failedAttempt=sqlite.prepare('SELECT id,expires_at FROM task_attempts WHERE task_id=?').get(failedTask.data.id);
  assert.equal(failedAttempt.expires_at,0,'Failed issuance releases reservation');
  assert.equal((await call('/api/tasks/'+failedTask.data.id+'/return','POST',{link_session:failedAttempt.id},member.cookie,ip,device)).status,409,'Failed session cannot return');
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/mock-retry'}),{headers:{'Content-Type':'application/json'}});};
  const retried=await call(failedPath,'POST',{},member.cookie,ip,device);
  assert.equal(retried.status,200,JSON.stringify(retried));
  assert.notEqual(retried.data.attempt_id,failedAttempt.id);
  assert.equal(calls,2,'Only explicit retry creates a fresh alias');
  assert.equal((await call(failedPath,'POST',{},member.cookie,ip,device)).data.attempt_id,retried.data.attempt_id);
  assert.equal(calls,2,'Transport retry without explicit restart reuses alias');
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/mock-restart'}),{headers:{'Content-Type':'application/json'}});};
  const restarted=await call(failedPath,'POST',{restart_unreturned:true},member.cookie,ip,device);
  assert.equal(restarted.status,200,JSON.stringify(restarted));
  assert.notEqual(restarted.data.attempt_id,retried.data.attempt_id);
  assert.equal(restarted.data.task_url,'https://example.com/go/mock-restart');
  assert.equal(calls,3,'Explicit same-network restart creates new alias');
  const stillUnused=(await call('/api/tasks','GET',undefined,member.cookie,ip,device)).data.tasks.find(x=>x.id===failedTask.data.id);
  assert.equal(stillUnused.link_24h_count,0,'Restart before landing consumes no task quota');
  const landed=await call('/api/tasks/'+failedTask.data.id+'/return','POST',{link_session:restarted.data.attempt_id},member.cookie,ip,device);
  assert.equal(landed.status,200,JSON.stringify(landed));
  assert.ok([409,429].includes((await call('/api/tasks/'+failedTask.data.id+'/return','POST',{link_session:retried.data.attempt_id},member.cookie,ip,device)).status),'Old session cannot displace a valid open confirmation');
  const afterLanding=await call(failedPath,'POST',{restart_unreturned:true},member.cookie,ip,device);
  assert.equal(afterLanding.status,200);assert.equal(afterLanding.data.resume_confirmation,true);
  assert.equal(afterLanding.data.attempt_id,restarted.data.attempt_id);assert.equal(calls,3,'Never restart a returned confirmation');
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,balance);
 }finally{globalThis.fetch=originalFetch;delete env.LINK_PROVIDER_TOKEN_MOCK_SOURCE;}
 console.log('PASS: real member start path with mock provider, one alias reused, direct submit blocked, API view audit, wallet untouched.');
}

assert.doesNotMatch(latestAdminClient,/data-form="link-source-quota"|Giới hạn nguồn \(tùy chọn\)/);
assert.match(latestAdminClient,/data-action="admin-task-filter"/);
assert.match(latestAdminClient,/data-action="admin-review-filter"/);
assert.match(latestAdminClient,/app_confirmation_mode/);

{
 const body={title:'App xác nhận đơn giản',category:'app',url:'https://example.com/app',app_referral_code:'SIMPLE123',app_confirmation_mode:'simple',reward:13,review_mode:'manual',repeat_policy:'once',is_active:true};
 const created=await call('/api/admin/tasks','POST',body,admCookie);assert.equal(created.status,201,JSON.stringify(created));
 const taskId=created.data.id,ip='203.0.113.225',device='f1234567-1234-4123-8123-123456789abc';
 const member=await call('/api/auth/register','POST',{name:'Thử App đơn giản',email:'simple-app-test@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(member.status,201);
 const before=(await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance;
 const start=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);assert.equal(start.status,200,JSON.stringify(start));assert.equal(start.data.app_simple_confirmation,true);
 const sent=await call('/api/tasks/'+taskId+'/submit','POST',{attempt_id:start.data.attempt_id},member.cookie,ip,device);assert.equal(sent.status,200,JSON.stringify(sent));assert.equal(sent.data.status,'pending');
 assert.match(sqlite.prepare('SELECT evidence FROM task_completions WHERE task_id=?').get(taskId).evidence,/APP_CONFIRM_V1/);
 assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before);
 assert.equal((await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device)).status,409);
 const listing=await call('/api/tasks','GET',undefined,member.cookie,ip,device);assert.equal(listing.status,200);assert.ok(listing.data.tasks.every(t=>['link','app'].includes(t.category)));
 console.log('PASS: simple App confirmation without photo or CAPTCHA, manual pending, no duplicate, legacy tasks hidden from members.');
}

assert.match(latestAdminClient,/data-action="add-link-source"/);
assert.match(latestAdminClient,/Link thủ công \(không cần nguồn\)/);

assert.doesNotMatch(latestAdminClient,/Công cụ đọc JSON thô BBMKTS|data-form="bbmkts-check-view"|BBMKTS: /);
assert.match(latestAdminClient,/data-action="delete-link-source"/);

// An already used task can disappear permanently without losing its financial history.
{
 const cfg={title:'App dùng rồi cần xóa',category:'app',url:'https://example.com/app',app_referral_code:'DELTEST',app_confirmation_mode:'simple',reward:17,review_mode:'manual',repeat_policy:'once',is_active:true};
 const made=await call('/api/admin/tasks','POST',cfg,admCookie);assert.equal(made.status,201);
 const taskId=made.data.id,ip='203.0.113.228',device='d1234567-1234-4123-8123-123456789abc';
 const member=await call('/api/auth/register','POST',{name:'Test xóa nhiệm vụ',email:'delete-used-task@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(member.status,201);
 const start=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);assert.equal(start.status,200);
 const sent=await call('/api/tasks/'+taskId+'/submit','POST',{attempt_id:start.data.attempt_id},member.cookie,ip,device);assert.equal(sent.status,200);
 const completion=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(taskId);assert.equal(completion.status,'pending');
 const balance=(await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance;
 const removed=await call('/api/admin/tasks/'+taskId,'DELETE',{},admCookie);assert.equal(removed.status,200);assert.equal(removed.data.history_preserved,true);
 const list=await call('/api/admin/tasks','GET',undefined,admCookie);assert.ok(!list.data.tasks.some(t=>t.id===taskId));
 const memberList=await call('/api/tasks','GET',undefined,member.cookie,ip,device);assert.ok(!memberList.data.tasks.some(t=>t.id===taskId));
 assert.equal(sqlite.prepare('SELECT is_active FROM tasks WHERE id=?').get(taskId).is_active,0);
 assert.equal((await call('/api/admin/tasks/'+taskId,'PATCH',cfg,admCookie)).status,404);
 assert.equal((await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device)).status,404);
 assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(completion.id).status,'pending');
 assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,balance);
 const newTask=await call('/api/admin/tasks','POST',{...cfg,title:'App thay thế'},admCookie);assert.equal(newTask.status,201);
 assert.equal((await call('/api/admin/tasks/'+newTask.data.id,'PATCH',{...cfg,is_active:false},admCookie)).status,200);
 assert.ok((await call('/api/admin/tasks','GET',undefined,admCookie)).data.tasks.some(t=>t.id===newTask.data.id&&!t.is_active));
 console.log('PASS: delete used task hides admin and member lists, pending completion and wallet preserved, off remains editable.');
}

// Exercise the actual browser API wrapper, including bodyless DELETE.
{
 const {runInNewContext}=await import('node:vm');
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=client.indexOf('async function api('),end=client.indexOf('const PUBLIC_TITLE',start);
 const sent=[];
 const browserApi=runInNewContext(client.slice(start,end)+'\napi',{browserDeviceId:()=> 'test-device',fetch:async(path,options)=>{sent.push({path,...options});return {ok:true,json:async()=>({ok:true})};}});
 await browserApi('/api/admin/tasks/test','DELETE');
 assert.equal(sent[0].headers['X-Tram-Lua'],'1');assert.equal(sent[0].headers['Content-Type'],'application/json');assert.equal(sent[0].body,'{}');assert.equal(sent[0].credentials,'same-origin');
 await browserApi('/api/admin/tasks');assert.equal(sent[1].body,undefined);assert.equal(sent[1].headers['X-Tram-Lua'],undefined);
 console.log('PASS: browser DELETE sends required request authentication headers; GET remains bodyless.');
 // Shared notification reads: concurrent only, account scoped, cleared by writes, no payment/task coalescing.
 const state={me:{user:{id:'a',role:'member'}}};const requests=[];
 const {api,sharedNoticeRead}=runInNewContext(client.slice(start,end)+'\n({api,sharedNoticeRead})',{state,browserDeviceId:()=> 'test-device',fetch:(path,opts)=>new Promise(resolve=>requests.push({path,opts,resolve:()=>resolve({ok:true,json:async()=>({ok:true})})}))});
 const first=sharedNoticeRead('/api/shop/alerts'),duplicate=sharedNoticeRead('/api/shop/alerts');
 assert.equal(first,duplicate);assert.equal(requests.length,1);
 state.me.user.id='b';const other=sharedNoticeRead('/api/shop/alerts');assert.equal(requests.length,2);
 requests[0].resolve();requests[1].resolve();await Promise.all([first,other]);
 const fresh=sharedNoticeRead('/api/shop/alerts');assert.equal(requests.length,3);
 const write=api('/api/auth/logout','POST',{});assert.equal(requests.length,4);
 const after=sharedNoticeRead('/api/shop/alerts');assert.equal(requests.length,5);
 requests[2].resolve();requests[3].resolve();requests[4].resolve();await Promise.all([fresh,write,after]);
 const pay1=sharedNoticeRead('/api/payout-accounts'),pay2=sharedNoticeRead('/api/payout-accounts');assert.equal(requests.length,7);
 requests[5].resolve();requests[6].resolve();await Promise.all([pay1,pay2]);
 const nav=client.slice(client.indexOf('async function navigate('),client.indexOf('async function page('));
 assert.ok(nav.indexOf('root.innerHTML=html')<nav.indexOf('top.textContent=nextTitle'));
 assert.match(nav,/root.inert=true/);
 console.log('PASS: concurrent read reuse, fresh requests after writes, isolated accounts, synchronized menu title.');
}

// A distinct reconciliation label is stored with each issued session, never credited by itself.
{
 const source={id:'label_fixture',name:'Nguồn nhãn mô phỏng',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?url={destination}&label={label}',short_path:'shortenedUrl'};
 assert.equal((await call('/api/admin/link-sources','POST',source,admCookie)).status,200);
 const cfg={title:'Nhãn đối soát mô phỏng',category:'link',url:'',reward:19,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:source.id,link_source_creation:'api',link_source_verification:'manual'};
 const task=await call('/api/admin/tasks','POST',cfg,admCookie);assert.equal(task.status,201);
 const ip='203.0.113.231',device='f1234567-1234-4123-8123-123456789abc';
 const member=await call('/api/auth/register','POST',{name:'Test nhãn',email:'label-fixture@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(member.status,201);
 const before=(await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance;
 const seen=[],oldFetch=globalThis.fetch;
 globalThis.fetch=async raw=>{const u=new URL(raw);const label=u.searchParams.get('label');assert.match(label,/^[A-HJ-NP-Z2-9]{6}$/);assert.ok(!u.searchParams.get('url').includes(label));seen.push(label);return new Response(JSON.stringify({shortenedUrl:'https://example.com/go/labelFixture'+seen.length}),{headers:{'Content-Type':'application/json'}});};
 try{
  const p='/api/tasks/'+task.data.id;
  const start=await call(p+'/start','POST',{},member.cookie,ip,device);assert.equal(start.status,200,JSON.stringify(start));
  const snapshot=JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_attempt:'+start.data.attempt_id).value);
  assert.equal(snapshot.label,seen[0]);assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_label:'+snapshot.label).value,start.data.attempt_id);
  assert.ok(!JSON.stringify(start.data).includes(snapshot.label));
  sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 minute') WHERE id=?").run(start.data.attempt_id);
  const challenge=await call(p+'/return','POST',{link_session:start.data.attempt_id},member.cookie,ip,device);assert.equal(challenge.status,200);
  const refresh=await call(p+'/return','POST',{link_session:start.data.attempt_id},member.cookie,ip,device);assert.equal(refresh.status,200);assert.equal(seen.length,1);
  const result=await call(p+'/return','POST',{answer:challenge.data.a+challenge.data.b,link_session:start.data.attempt_id},member.cookie,ip,device);assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.status,'pending');
  const completion=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(task.data.id);
  const adminHistory=await call('/api/admin/reviews','GET',undefined,admCookie);
  assert.equal(adminHistory.data.reviews.find(c=>c.id===completion.id).link_reconcile_label,snapshot.label);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(completion.id).n,0);
  assert.ok(!JSON.stringify((await call('/api/history','GET',undefined,member.cookie,ip,device)).data).includes(snapshot.label));
  const diagnostic=await call('/api/admin/link-sources/check','POST',{id:source.id,kind:'create'},admCookie);assert.equal(diagnostic.status,200,JSON.stringify(diagnostic));
  assert.equal(diagnostic.data.label,seen[1]);assert.notEqual(diagnostic.data.label,snapshot.label);
  assert.match(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_source_label:'+diagnostic.data.label).value,/^test:/);
 }finally{globalThis.fetch=oldFetch;}
 console.log('PASS: stored label survives refresh, visible in Admin review only, no automatic reward.');
}

// Automatic credit is opt-in, gated and tested only in the isolated mock database.
{
 const source={id:'auto_fixture',name:'Nguồn mô phỏng tự động',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?url={destination}',short_path:'shortenedUrl',view_url:'https://example.com/view/{alias}',view_path:'views'};
 assert.equal((await call('/api/admin/link-sources','POST',source,admCookie)).status,200);
 const cfg={title:'Tự duyệt mô phỏng',category:'link',url:'',reward:19,review_mode:'manual',repeat_policy:'daily',is_active:true,link_source_id:'auto_fixture',link_source_creation:'api',link_source_verification:'api_auto'};
 assert.equal((await call('/api/admin/tasks','POST',cfg,admCookie)).status,400);
 const draft=await call('/api/admin/tasks','POST',{...cfg,is_active:false},admCookie);assert.equal(draft.status,201);
 env.LINK_PROVIDER_PAID_VIEW_CONFIRMED_AUTO_FIXTURE='confirmed';
 assert.equal((await call('/api/admin/tasks/'+draft.data.id,'PATCH',cfg,admCookie)).status,200);
 const taskId=draft.data.id,ip='203.0.113.232',device='e1234567-1234-4123-8123-123456789abc';
 const member=await call('/api/auth/register','POST',{name:'Test tự duyệt',email:'auto-link-fixture@example.com',password:'test-password-2026',accept_terms:'yes'},'',ip,device);assert.equal(member.status,201);
 const before=(await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance;
 let views=0;const oldFetch=globalThis.fetch;
 globalThis.fetch=async raw=>{const path=new URL(raw).pathname;return new Response(JSON.stringify(path==='/create'?{shortenedUrl:'https://example.com/go/autoFixture'}:{views}),{headers:{'Content-Type':'application/json'}});};
 try{
  const start=await call('/api/tasks/'+taskId+'/start','POST',{},member.cookie,ip,device);assert.equal(start.status,200,JSON.stringify(start));
  sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 minute') WHERE id=?").run(start.data.attempt_id);
  views=1;const path='/api/tasks/'+taskId+'/return';const challenge=await call(path,'POST',{link_session:start.data.attempt_id},member.cookie,ip,device);assert.equal(challenge.status,200);
  const result=await call(path,'POST',{answer:challenge.data.a+challenge.data.b,link_session:start.data.attempt_id},member.cookie,ip,device);assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.status,'approved',JSON.stringify(result));
  const completion=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(taskId);assert.equal(completion.status,'approved');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(completion.id).n,1);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before+19);
  const memberHistory=await call('/api/history','GET',undefined,member.cookie,ip,device);
  assert.equal(memberHistory.status,200);
  assert.equal(memberHistory.data.wallet_entries.find(w=>w.reference_id===completion.id).reason,'Nhiệm vụ đã duyệt');
  assert.equal(memberHistory.data.completions.find(c=>c.id===completion.id).evidence,'Đã gửi xác minh nhiệm vụ');
  assert.equal(memberHistory.data.completions.find(c=>c.id===completion.id).status,'approved');
  assert.equal(sqlite.prepare('SELECT reason FROM wallet_entries WHERE reference_id=? AND reference_type=?').get(completion.id,'task').reason,'Tự động xác minh nguồn link');
  assert.match(completion.evidence,/API_AUTO_V1/);
  const adminHistory=await call('/api/admin/reviews','GET',undefined,admCookie);
  assert.match(adminHistory.data.reviews.find(c=>c.id===completion.id).evidence,/Alias: autoFixture/);
  const replay=await call(path,'POST',{answer:challenge.data.a+challenge.data.b,link_session:start.data.attempt_id},member.cookie,ip,device);
  assert.equal(replay.status,200);assert.equal(replay.data.status,'approved');assert.equal(replay.data.recovered,true);
  const refreshed=await call(path,'POST',{link_session:start.data.attempt_id},member.cookie,ip,device);
  assert.equal(refreshed.data.status,'approved');
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before+19);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(completion.id).n,1);
  // A recovered claim remains pending until an independent scheduled check;
  // a historical initial view=1 alone is never enough to pay.
  const recoveryTask=await call('/api/admin/tasks','POST',{...cfg,title:'Missing session fixture'},admCookie);assert.equal(recoveryTask.status,201);
  views=0;
  globalThis.fetch=async raw=>new Response(JSON.stringify(new URL(raw).pathname==='/create'?{shortenedUrl:'https://example.com/go/recoverFixture'}:{views}),{headers:{'Content-Type':'application/json'}});
  const recoveryPath='/api/tasks/'+recoveryTask.data.id;
  const rs=await call(recoveryPath+'/start','POST',{},member.cookie,ip,device);assert.equal(rs.status,200,JSON.stringify(rs));
  sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 minute') WHERE id=?").run(rs.data.attempt_id);
  const noView=await call(recoveryPath+'/return','POST',{},member.cookie,ip,device);assert.equal(noView.status,409);assert.equal(noView.data.link_session_missing,true);
  assert.equal(sqlite.prepare('SELECT consumed_by FROM task_attempts WHERE id=?').get(rs.data.attempt_id).consumed_by,null);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM task_completions WHERE task_id=?').get(recoveryTask.data.id).n,0);
  views=1;
  const recovered=await call(recoveryPath+'/return','POST',{},member.cookie,ip,device);assert.equal(recovered.status,200,JSON.stringify(recovered));assert.equal(recovered.data.recovered_session,rs.data.attempt_id);
  const rc=await call(recoveryPath+'/return','POST',{link_session:rs.data.attempt_id},member.cookie,ip,device);assert.equal(rc.status,200,JSON.stringify(rc));
  const rr=await call(recoveryPath+'/return','POST',{link_session:rs.data.attempt_id,answer:rc.data.a+rc.data.b},member.cookie,ip,device);assert.equal(rr.status,200,JSON.stringify(rr));assert.equal(rr.data.status,'pending');
  const recoveredRow=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(recoveryTask.data.id);
  assert.match(recoveredRow.evidence,/LINK_RETURN_RECOVERED_V1/);
  assert.match(recoveredRow.evidence,/View API: 1/);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before+19);
  const recoveredReview=(await call('/api/admin/reviews','GET',undefined,admCookie)).data.reviews.find(c=>c.id===recoveredRow.id);
  assert.equal(recoveredReview.auto_recovery_window_ok,1);
  const recoveryCron={cron:'0 * * * *'};
  const arrival=sqlite.prepare('SELECT available_at FROM task_attempts WHERE id=?').get(rs.data.attempt_id).available_at;
  sqlite.prepare('UPDATE task_attempts SET available_at=? WHERE id=?').run(arrival+86400000<0?arrival+86400000:arrival-86400000,rs.data.attempt_id);
  await worker.scheduled(recoveryCron,env);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(recoveredRow.id).status,'pending');
  assert.equal(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('link_view_retry:'+recoveredRow.id),undefined);
  sqlite.prepare('UPDATE task_attempts SET available_at=? WHERE id=?').run(arrival,rs.data.attempt_id);
  const aliasKey='link_source_alias:auto_fixture:recoverFixture';
  sqlite.prepare('UPDATE settings SET value=? WHERE key=?').run('wrong-attempt',aliasKey);
  await worker.scheduled(recoveryCron,env);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(recoveredRow.id).status,'pending');
  sqlite.prepare('UPDATE settings SET value=? WHERE key=?').run(rs.data.attempt_id,aliasKey);
  views=0;await worker.scheduled(recoveryCron,env);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(recoveredRow.id).status,'pending');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(recoveredRow.id).n,0);
  sqlite.prepare("UPDATE settings SET value=json_set(value,'$.last',?) WHERE key=?").run(Date.now()-120000,'link_view_retry:'+recoveredRow.id);
  views=1;await worker.scheduled(recoveryCron,env);await worker.scheduled(recoveryCron,env);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(recoveredRow.id).status,'approved');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(recoveredRow.id).n,1);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before+38);
  const second=await call('/api/admin/tasks','POST',{...cfg,title:'Delayed view fixture'},admCookie);assert.equal(second.status,201);
  views=0;let viewCalls=0;
  globalThis.fetch=async raw=>{const p=new URL(raw).pathname;if(p!=='/create')viewCalls++;return new Response(JSON.stringify(p==='/create'?{shortenedUrl:'https://example.com/go/delayedFixture'}:{views}),{headers:{'Content-Type':'application/json'}});};
  const late=await call('/api/tasks/'+second.data.id+'/start','POST',{},member.cookie,ip,device);assert.equal(late.status,200,JSON.stringify(late));
  sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 minute') WHERE id=?").run(late.data.attempt_id);
  const lp='/api/tasks/'+second.data.id+'/return';
  const lc=await call(lp,'POST',{link_session:late.data.attempt_id},member.cookie,ip,device);assert.equal(lc.status,200);
  const lr=await call(lp,'POST',{answer:lc.data.a+lc.data.b,link_session:late.data.attempt_id},member.cookie,ip,device);assert.equal(lr.data.status,'pending');
  const delayed=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(second.data.id);
  assert.equal((await call('/api/admin/reviews/check-view','POST',{id:delayed.id},member.cookie,ip,device)).status,403);
  const diagnostic=await call('/api/admin/reviews/check-view','POST',{id:delayed.id,alias:'wrong',source:'wrong'},admCookie);
  assert.equal(diagnostic.status,200,JSON.stringify(diagnostic));assert.equal(diagnostic.data.views,0);assert.equal(diagnostic.data.alias,'delayedFixture');assert.equal(diagnostic.data.source,'auto_fixture');assert.equal(diagnostic.data.reward_eligible,false);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(delayed.id).status,'pending');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(delayed.id).n,0);
  assert.equal((await call('/api/admin/reviews/check-view','POST',{id:'unknown'},admCookie)).status,404);
  const cron={cron:'0 * * * *'};
  await worker.scheduled(cron,env);assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(delayed.id).status,'pending');
  const checked=viewCalls;await worker.scheduled(cron,env);assert.equal(viewCalls,checked);
  const retryKey='link_view_retry:'+delayed.id;
  // Two-minute cadence with a 90-second minimum retry interval: immediate
  // duplicate executions skip, the next scheduled run can check the same row.
  const lastRetry=JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get(retryKey).value).last;
  sqlite.prepare("UPDATE settings SET value=json_set(value,'$.last',?) WHERE key=?").run(Date.now()-60000,retryKey);
  await worker.scheduled(cron,env);assert.equal(viewCalls,checked);
  await worker.scheduled({cron:'*/15 * * * *'},env);assert.equal(viewCalls,checked);
   await worker.scheduled({cron:'*/2 * * * *'},env);assert.equal(viewCalls,checked);
  assert.ok(Number.isFinite(lastRetry));
  sqlite.prepare("UPDATE settings SET value=json_set(value,'$.last',?) WHERE key=?").run(Date.now()-120000,retryKey);
  views=1;await worker.scheduled(cron,env);await worker.scheduled(cron,env);
  assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(delayed.id).status,'approved');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(delayed.id).n,1);
  assert.equal((await call('/api/me','GET',undefined,member.cookie,ip,device)).data.balance,before+57);
  const lateHistory=(await call('/api/history','GET',undefined,member.cookie,ip,device)).data;
  assert.equal(lateHistory.wallet_entries.find(w=>w.reference_id===delayed.id).reason,'Nhiệm vụ đã duyệt');
  assert.doesNotMatch(JSON.stringify(lateHistory),/delayedFixture|API_AUTO_V1|link_view_retry/);
  // New risk hold: two independent server-observed activity signals.
  const heldTask=await call('/api/admin/tasks','POST',{...cfg,title:'Risk hold fixture'},admCookie);assert.equal(heldTask.status,201);
  views=0;globalThis.fetch=async raw=>new Response(JSON.stringify(new URL(raw).pathname==='/create'?{shortenedUrl:'https://example.com/go/riskHeldFixture'}:{views}),{headers:{'Content-Type':'application/json'}});
  const hp='/api/tasks/'+heldTask.data.id;
  const hs=await call(hp+'/start','POST',{},member.cookie,ip,device);assert.equal(hs.status,200,JSON.stringify(hs));
  sqlite.prepare("UPDATE task_attempts SET created_at=datetime('now','-1 minute') WHERE id=?").run(hs.data.attempt_id);
  const hc=await call(hp+'/return','POST',{link_session:hs.data.attempt_id},member.cookie,ip,device);assert.equal(hc.status,200);
  const uid=sqlite.prepare('SELECT user_id FROM task_attempts WHERE id=?').get(hs.data.attempt_id).user_id;
  const insert=sqlite.prepare('INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,ip,device_code) VALUES(?,?,?,?,?,?,?,?,?)');
  for(let n=0;n<2;n++)insert.run('af4-test-'+n,uid,taskId,1,1,0,0,ip,'ABCD12340000000'+n);
  for(let n=0;n<5;n++)sqlite.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) VALUES(?,?,'captcha_wrong','fixture',?,?)").run('af4-wrong-'+n,uid,ip,'ABCD123400000000');
  views=1;
  const hr=await call(hp+'/return','POST',{link_session:hs.data.attempt_id,answer:hc.data.a+hc.data.b},member.cookie,ip,device);assert.equal(hr.status,200,JSON.stringify(hr));assert.equal(hr.data.status,'pending');
  const held=sqlite.prepare('SELECT * FROM task_completions WHERE task_id=?').get(heldTask.data.id);assert.match(held.evidence,/LINK_RISK_HOLD_V1/);
  await worker.scheduled(cron,env);assert.equal(sqlite.prepare('SELECT status FROM task_completions WHERE id=?').get(held.id).status,'pending');
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(held.id).n,0);
  assert.equal((await call('/api/admin/reviews/'+held.id,'POST',{status:'approved',revenue_confirmed:true},admCookie)).status,400);
  assert.equal((await call('/api/admin/reviews/'+held.id,'POST',{status:'approved',revenue_confirmed:true,risk_override_reason:'Đã đối chiếu độc lập nguồn thu mô phỏng.'},admCookie)).status,200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM wallet_entries WHERE reference_type='task' AND reference_id=?").get(held.id).n,1);
  console.log('PASS: AF4 multi-signal risk hold prevents immediate and cron credit; independent Admin review can approve once.');

 }finally{globalThis.fetch=oldFetch;delete env.LINK_PROVIDER_PAID_VIEW_CONFIRMED_AUTO_FIXTURE;}
 console.log('PASS: opt-in auto reward gated, zero baseline then one view, one wallet entry, replay blocked.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function renderReviewCheckView('),client.indexOf('async function adminReviews()'));
 const render=new Function('esc',code+'\nreturn renderReviewCheckView;')(v=>String(v));
 const audit={category:'link',evidence:'[LINK_RETURN_V1] test; Nguồn: bbmkts; Alias: test_abc-123; View API: 1 (chờ đối soát doanh thu)'};
 const html=render(audit);
 assert.match(html,/Mã Check View/);assert.match(html,/test_abc-123/);assert.match(html,/data-action="copy-check-view"/);assert.match(html,/View API lúc xác minh: 1/);
 assert.match(render({...audit,evidence:'[LINK_RETURN_V1] test'}),/Chưa ghi nhận/);
 const label='LUA0123456789abcdef0123456789abcdef';
 const labeled=render({...audit,link_reconcile_label:label});
 assert.match(labeled,/Nhãn đối soát/);assert.ok(labeled.includes(label));assert.match(labeled,/data-action="copy-reconcile-label"/);
 const compact=render({...audit,link_reconcile_label:'AB7K9Q'});assert.match(compact,/Nhãn đối soát/);assert.match(compact,/AB7K9Q/);assert.match(compact,/data-action="copy-reconcile-label"/);
 assert.doesNotMatch(html,/Nhãn đối soát/);assert.doesNotMatch(render({...audit,link_reconcile_label:'<img>'}),/<img>/);

 assert.equal(render({...audit,category:'app'}),'');
 assert.equal(render({...audit,evidence:'Member text; Nguồn: bbmkts; Alias: fake; View API: 1 (chờ đối soát doanh thu)'}),'');
 console.log('PASS: Admin review displays and copies historical recorded provider alias without reward changes.');
}


{
 const {createSourceLink}=await import('../src/link-sources.js');
 const source={create_url:'https://example.com/create?url={destination}',short_host:'example.com',short_path:'shortenedUrl'};
 const mock=link=>async()=>new Response(JSON.stringify({shortenedUrl:link}),{headers:{'Content-Type':'application/json'}});
 const dest='https://nhiemvu.click/';
 for(const [link,pattern] of [
  ['http://other.example/get/a123',/HTTP không đủ điều kiện/],
  ['https://www.example.com/get/a123',/có www/],
  ['https://other.example/get/a123',/tên miền khác/],
  ['https://example.com/get/a123#fragment',/fragment/],
  ['https://example.com:8443/get/a123',/cổng riêng/]
 ])await assert.rejects(()=>createSourceLink(source,dest,'',mock(link)),pattern);
 for(const scheme of ['http','https'])assert.deepEqual(await createSourceLink(source,dest,'',mock(scheme+'://example.com/get/a123')),{alias:'a123',shortUrl:'https://example.com/get/a123'});
 console.log('PASS: HTTP/HTTPS response normalization and exact hostname protection.');
}


{
 const {createSourceLink}=await import('../src/link-sources.js');
 const source={id:'trafficvn',host:'trafficvn.com',short_host:'trafficvn.com',create_url:'https://trafficvn.com/apidevelop?url={destination}',short_path:'shortenedUrl'};
 const dest='https://nhiemvu.click/';
 const mock=link=>async()=>new Response(JSON.stringify({shortenedUrl:link}),{headers:{'Content-Type':'application/json'}});
 for(const path of ['/get/Ab123xy','/links/Ab123xy']){
  const result=await createSourceLink(source,dest,'',mock('http://trafficvn.com'+path));
  assert.deepEqual(result,{alias:'Ab123xy',shortUrl:'https://trafficvn.com'+path});
 }
 for(const link of ['http://other.example/get/Ab123xy','http://trafficvn.com:8080/get/Ab123xy','http://user@trafficvn.com/get/Ab123xy','http://trafficvn.com/get/Ab123xy#x','http://trafficvn.com/get/Ab123xy?x=1','http://trafficvn.com/other/Ab123xy'])await assert.rejects(()=>createSourceLink(source,dest,'',mock(link)),/HTTP không đủ điều kiện/);
 assert.equal((await createSourceLink({...source,id:'other'},dest,'',mock('http://trafficvn.com/get/Ab123xy'))).shortUrl,'https://trafficvn.com/get/Ab123xy');
 await assert.rejects(()=>createSourceLink({...source,host:'other.example',id:'trafficvn'},dest,'',mock('http://trafficvn.com/get/Ab123xy')),/HTTP không đủ điều kiện/);
 console.log('PASS: TrafficVN HTTPS normalization only for exact host and documented alias routes.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function sourceCreationLabel('),client.indexOf('function taskForm('));
 const {sourceCreationChoices:creationChoices,sourceVerificationChoices:choices,sourceVerificationHint:hint}=new Function(code+'\nreturn {sourceCreationChoices,sourceVerificationChoices,sourceVerificationHint};')();
 assert.deepEqual(creationChoices(null).map(x=>x[0]),['manual']);
 assert.match(creationChoices({create_method:'quick',create_ready:true})[1][1],/Quick Link/);
 assert.match(creationChoices({create_method:'developer',create_ready:true})[1][1],/Developer API/);
 assert.deepEqual(creationChoices({create_method:'quick',create_ready:true}).map(x=>x[0]),['manual','api','developer','quick','other']);
 assert.match(creationChoices({create_method:'quick',create_ready:true}).find(x=>x[0]==='developer')[1],/chưa cấu hình/);
 assert.doesNotMatch(creationChoices({create_method:'quick',create_ready:true}).find(x=>x[0]==='quick')[1],/chưa cấu hình/);
 assert.match(client,/data-manual-link-field/);
 const manual={id:'trafficvn',create_ready:true};
 const views={...manual,view_url:true,view_path:true};
 for(const [source,creation] of [[null,'api'],[manual,'api'],[views,'api'],[{...views,auto_reward_ready:true},'api'],[views,'manual']])assert.deepEqual(choices(source,creation).map(x=>x[0]),['manual','api_view','api_auto']);
 assert.match(choices(manual,'api')[1][1],/chưa đủ cấu hình/);
 assert.match(choices(views,'api')[2][1],/chưa xác nhận nguồn/);
 assert.doesNotMatch(choices({...views,auto_reward_ready:true},'api')[2][1],/chưa/);
 assert.match(choices(views,'manual')[1][1],/cần link riêng/);
 assert.match(hint(manual,'api'),/Alias vẫn được lưu/);
 assert.match(hint(manual,'api','api_view'),/lưu nháp/);
 assert.match(hint(views,'api','api_auto'),/Chưa xác nhận/);
 assert.match(hint({...views,auto_reward_ready:true},'api','api_auto'),/đúng 1 View/);
 console.log('PASS: Admin source capability choices, old settings preserved, helpful guidance.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function showReturnGate('),client.indexOf('async function processLinkReturn('));
 const app={className:'',innerHTML:''};
 const state={returnChallenge:{a:4,b:2,expiresAt:Date.now()+60000,sessionVerified:true,observedIP:'203.0.113.•••',country:'VN'}};
 const render=new Function('app','state','esc',code+'\nreturn renderLinkReturnModal;')(app,state,v=>String(v));
 render();
 assert.match(app.innerHTML,/return-gate-icon/);
 assert.match(app.innerHTML,/Phiên nhiệm vụ hợp lệ/);
 assert.match(app.innerHTML,/203\.0\.113\.•••/);
 assert.match(app.innerHTML,/IP: 203\.0\.113\.•••/);
 assert.doesNotMatch(app.innerHTML,/IP đã nhận diện|Chưa xác nhận lượt hợp lệ từ đối tác|<code>/);
 state.returnChallenge.sessionVerified=false;render();
 assert.doesNotMatch(app.innerHTML,/Phiên nhiệm vụ hợp lệ|203\.0\.113/);
 state.returnChallenge.sessionVerified=true;render();
 assert.match(app.innerHTML,/Trạm Có Lúa/);
 assert.match(app.innerHTML,/4 \+ 2 = \?/);
 assert.doesNotMatch(app.innerHTML,/Hạn xác minh:|60 phút|return-gate-deadline/);
 assert.match(app.innerHTML,/Thoát khi chưa xác minh sẽ mất Lúa và không được hoàn lại lượt/);
 assert.match(app.innerHTML,/return-session-panel/);
 assert.doesNotMatch(app.innerHTML,/return-gate-intro|<span>Phép tính<\/span>/);
 assert.match(app.innerHTML,/inputmode="numeric"/);
 assert.match(app.innerHTML,/data-action="leave-link-return"/);
 assert.match(app.innerHTML,/Quay lại nhiệm vụ/);
 assert.match(app.innerHTML,/data-form="link-return-captcha"/);
 assert.match(app.innerHTML,/name="answer"/);
 assert.doesNotMatch(app.innerHTML,/data-action="close-modal"|href="\/"/);
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/width:min\(100%,400px\)/);
 assert.match(html,/\.return-gate-verified \.return-gate-card \{ width:min\(100%,400px\)/);
 assert.match(html,/\.return-gate-verified \.return-network span \{[^}]*background:transparent; color:#527562/);
 assert.match(html,/\.return-gate\.return-gate-verified \{[^}]*min-height:100svh/);
 assert.match(html,/\.return-gate-verified input \{[^}]*font-size:20px; min-height:50px/);
 assert.match(html,/\.return-gate-verified button\.btn:not\(:disabled\):active \{ transform:none/);
 assert.match(html,/\.return-gate-verified \.return-gate-head \{ flex-direction:row/);
 assert.doesNotMatch(html,/user-scalable=no|maximum-scale=1/);
 assert.match(html,/min-height:48px/);
 const actions=[];
 const liveState={me:{user:{role:'member'}},returnChallenge:{taskId:'task',attemptId:'attempt',linkSession:'session',expiresAt:12345}};
 let confirmChoice=false,busy=false,failRequest=false;
 const leave=new Function('state','app','localizedConfirm','api','returnStorageKey','localStorage','clearLinkReturnQuery','renderShell','navigate','toast','finishLinkReturn',code+'\nreturn leaveLinkReturn;')(
  liveState,{querySelector:()=>({disabled:busy})},msg=>{assert.match(msg,/không nhận được Lúa/);assert.match(msg,/không được hoàn lại/);return confirmChoice;},
  async (path,method,body)=>{assert.equal(path,'/api/tasks/task/return');assert.equal(method,'POST');assert.deepEqual(body,{attempt_id:'attempt',link_session:'session',abandon:true});actions.push('abandon');if(failRequest)throw new Error('offline');return {ok:true,status:'abandoned'};},
  ()=>'return-key',{removeItem:key=>actions.push(['remove',key])},()=>actions.push('clear'),()=>actions.push('shell'),async v=>actions.push(v),()=>actions.push('toast'),()=>{throw new Error('unexpected receipt');});
 await leave();assert.deepEqual(actions,[]);assert.ok(liveState.returnChallenge);
 confirmChoice=true;busy=true;await leave();assert.deepEqual(actions,[]);assert.ok(liveState.returnChallenge);
 busy=false;failRequest=true;await assert.rejects(leave(),/offline/);assert.deepEqual(actions,['abandon']);assert.ok(liveState.returnChallenge);
 actions.length=0;failRequest=false;await leave();assert.deepEqual(actions,['abandon',['remove','return-key'],'clear','shell','tasks','toast']);assert.equal(liveState.returnChallenge,null);
 console.log('PASS: branded verification gate hides deadline, explicit warning before leaving, server-confirmed abandonment, failed request preserves recovery, no departure during submission.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function renderMemberTaskCard('),client.indexOf('async function tasks(){'));
 const render=new Function('esc','fmt','chip',code+'\nreturn renderMemberTaskCard;')(v=>String(v??''),String,String);
 const base={id:'fixture',category:'link',title:'Fixture',reward:1,link_24h_limit:1,link_24h_count:0,repeat_policy:'daily'};
 for(const block of ['link_owner','link_browser_owner','link_browser_missing','link_browser_limit','link_limit']){
  const out=render({...base,link_blocked:block});
  assert.match(out,/disabled><span aria-hidden="true">🔒<\/span> Không khả dụng/);
  assert.match(out,/0\/1/);
  assert.doesNotMatch(out,/IP này|Mã trình duyệt|mạng\/thiết bị|data-action="start-task"/);
 }
 assert.match(render({...base,link_blocked:'link_task_limit',link_24h_count:1}),/Đã hết lượt\./);
 assert.match(render({...base,link_blocked:'link_owner',link_needs_confirmation:true}),/Tiếp tục xác minh/);
 assert.match(render(base),/data-action="start-task"/);
 const apiCode=client.slice(client.indexOf('async function api('),client.indexOf('const PUBLIC_TITLE'));
 const memberApi=new Function('browserDeviceId','fetch',apiCode+'\nreturn api;')(()=>'',async()=>({ok:false,status:429,json:async()=>({error:'IP chi tiết',quota_scope:'link_owner'})}));
 await assert.rejects(()=>memberApi('/api/tasks/fixture/start','POST',{}),/Nhiệm vụ hiện không khả dụng/);
 console.log('PASS: neutral member lock label, true quota count, recovery and Admin diagnostics unchanged.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function renderMemberTaskCard('),client.indexOf('async function tasks(){'));
 const render=new Function('esc','fmt','chip',code+'\nreturn renderMemberTaskCard;')(v=>String(v??''),String,String);
 for(const limit of [1,2,3,4,7,20]){
  for(let used=0;used<=limit;used++){
   const base={id:'test',category:'link',title:'Test',reward:1,link_24h_limit:limit,link_24h_count:used,repeat_policy:'daily'};
   const out=render(base),width=Number((used/limit*100).toFixed(2));
   assert.match(out,new RegExp('aria-valuemax="'+limit+'" aria-valuenow="'+used+'"'));
   assert.ok(out.includes('width:'+width+'%;background-size:'+(width?Number((10000/width).toFixed(4)):100)+'% 100%'));
   assert.doesNotMatch(out,/task-card-modern-track is-unavailable/);
   const locked=render({...base,link_blocked:'link_owner'});
   assert.match(locked,/task-card-modern-track is-unavailable/);
   assert.match(locked,/width:100%;background-size:100% 100%/);
   assert.ok(locked.includes('aria-valuenow="'+used+'"'));
   const resume=render({...base,link_blocked:'link_owner',link_needs_confirmation:true});
   assert.doesNotMatch(resume,/task-card-modern-track is-unavailable/);
  }
 }
 const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(css,/border-radius:99px;background:#fff/);
 assert.match(css,/linear-gradient\(90deg,#16865c 0%,#42bd65 25%,#e6c43a 50%,#f09b39 75%,#ed475c 100%\)/);
 console.log('PASS: continuous adaptive task gradient, empty zero progress, red disabled state and truthful counts.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const helpers=client.slice(client.indexOf('function menuKey('),client.indexOf('function overviewNoticeKey('));
 const saved=new Map(),state={me:{user:{id:'a',role:'member'}},taskFilter:'app'};
 const sessionStorage={get length(){return saved.size;},key:i=>[...saved.keys()][i],getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 const location={search:'',href:'https://nhiemvu.click/'};
 const history={state:null,replaceState(_state,_title,url){location.href=String(url);location.search=new URL(url).search;}};
 const menus=new Function('state','sessionStorage','NAV','ADMIN_NAV','location','history',helpers+'\nreturn {rememberMenu,restoreMenu,clearMenuMemory,noteMenuDeparture,menuAwayTooLong};')(state,sessionStorage,[['overview'],['tasks'],['withdrawals']],[['admin-overview'],['admin-reviews']],location,history);
 menus.rememberMenu('withdrawals');assert.equal(menus.restoreMenu(),'withdrawals');
 menus.rememberMenu('tasks');state.taskFilter='link';assert.equal(menus.restoreMenu(),'tasks');assert.equal(state.taskFilter,'app');
 state.me.user.id='b';assert.equal(menus.restoreMenu(),'overview');
 state.me.user={id:'a',role:'admin'};assert.equal(menus.restoreMenu(),'admin-overview');
 menus.rememberMenu('tasks');assert.equal(menus.restoreMenu(),'admin-overview');
 state.me.user={id:'a',role:'member'};location.href='https://nhiemvu.click/?telegram=cards';location.search='?telegram=cards';
 assert.equal(menus.restoreMenu(),'withdrawals');assert.equal(state.payoutMethod,'card');assert.equal(location.search,'');
 menus.rememberMenu('withdrawals');menus.noteMenuDeparture();
 const key='tram-lua.menu.v1.member.a';
 const recent=JSON.parse(saved.get(key));assert.ok(recent.leftAt>0);
 menus.noteMenuDeparture();assert.equal(JSON.parse(saved.get(key)).leftAt,recent.leftAt);
 assert.equal(menus.restoreMenu(),'withdrawals');
 saved.set(key,JSON.stringify({...recent,leftAt:Date.now()-31*60*1000}));
 assert.equal(menus.restoreMenu(),'overview');assert.equal(state.payoutMethod,'bank');assert.equal(saved.has(key),false);
 menus.rememberMenu('withdrawals');saved.set('tram-lua.return.a','preserved');saved.set('other-key','preserved');
 menus.clearMenuMemory();assert.equal(menus.restoreMenu(),'overview');assert.equal(saved.get('tram-lua.return.a'),'preserved');assert.equal(saved.get('other-key'),'preserved');
 assert.match(client,/auth\/logout','POST',\{\}\);clearMenuMemory\(\)/);
 assert.match(client,/if\(intent!=='link'\)clearMenuMemory\(\)/);
 assert.match(client,/state\.view=restoreMenu\(\)/);
 assert.match(client,/view==='overview'&&user\.role==='member'/);
 assert.match(client,/cache:'no-store'/);
 assert.match(client,/Date\.now\(\)\+12\*60\*60\*1000/);
 console.log('PASS: per-account menu restoration, role validation, fresh GET and overview-only notice.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const helper=client.slice(client.indexOf('function renderSidebarNav('),client.indexOf('function setTaskNavOpen('));
 const state={view:'tasks',taskFilter:'app'};
 const render=new Function('state','esc',helper+'\nreturn renderSidebarNav;')(state,String);
 const nav=[['overview','◈','Tổng quan'],['tasks','▤','Nhiệm vụ']];
 let html=render(nav,{role:'member'});
 assert.match(html,/aria-expanded="true"/);
 assert.match(html,/data-filter="app" class="active" aria-current="page"/);
 assert.doesNotMatch(html,/data-filter="link" class="active"/);
 state.view='overview';html=render(nav,{role:'member'});
 assert.match(html,/aria-expanded="false"/);assert.match(html,/class="task-nav-children" hidden/);
 assert.doesNotMatch(render(nav,{role:'admin'}),/task-nav-children/);
 console.log('PASS: member-only collapsible task navigation, correct selected submenu, no page tabs.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('async function loadMe('),client.indexOf('function renderLocked(){'));
 const state={me:null,accountHold:null};let failure=null,hold=null,role='';
 const api=async path=>{if(path==='/api/account-status')return hold;if(failure)throw failure;return {user:{id:'fixture',role:'member'},ip:'203.0.113.1',device_registered:true};};
 const load=new Function('state','api','rememberStartupRole','setTimeout','captureMemberIPv4',code+'\nreturn loadMe;')(state,api,r=>{role=r;},()=>{},()=>{});
 await load({strict:true});assert.equal(state.me.device_registered,true);assert.equal(role,'member');
 failure=Object.assign(new Error('offline'),{status:503});await assert.rejects(()=>load({strict:true}),/offline/);assert.equal(role,'member');
 failure=Object.assign(new Error('locked'),{status:403});hold={account_status:'suspended'};await load({strict:true});assert.equal(state.accountHold.account_status,'suspended');
 failure=Object.assign(new Error('expired'),{status:401});await load({strict:true});assert.equal(role,null);
 const start=client.slice(client.indexOf('async function boot(){'),client.indexOf('async function loadMe('));
 assert.match(start,/await loadMe\(\{strict:true\}\)/);assert.match(start,/resumeStoredReturn\(\)/);assert.match(start,/navigate\(state.view,\{checkedMe:true\}\)/);assert.doesNotMatch(start,/await new Promise|await sleep/);
 const device=client.slice(client.indexOf('function browserDeviceId(){'),client.indexOf('function toast('));
 const badStorage={getItem:()=>'',setItem:()=>{}};
 const getDevice=new Function('DEVICE_STORAGE_KEY','localStorage','crypto',device+'\nreturn browserDeviceId;')('device',badStorage,{randomUUID:()=> '12345678-1234-1234-1234-123456789abc'});
 assert.equal(getDevice(),'');
 const values=new Map();const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const makeDevice=new Function('DEVICE_STORAGE_KEY','localStorage','crypto',device+'\nreturn browserDeviceId;');
 let randomCalls=0;
 const legacyCrypto={getRandomValues:bytes=>{randomCalls++;bytes.fill(17);return bytes;}};
 const legacy=makeDevice('device',storage,legacyCrypto);
 const first=legacy();assert.match(first,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(legacy(),first);assert.equal(randomCalls,1);
 assert.equal(makeDevice('device',storage,{} )(),first,'Existing browser identity unchanged after update');
 assert.equal(makeDevice('device',badStorage,legacyCrypto)(),'','Unpersisted identity must remain rejected');
 assert.equal(makeDevice('device',{getItem:()=>null,setItem:()=>{}},{})(),'','No insecure randomness fallback');
 console.log('PASS: real boot session/device check, fail-safe retry, suspended and expired session distinction, storage readback and no fake timer.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const navCode=client.slice(client.indexOf('const ADMIN_NAV ='),client.indexOf('const esc ='));
 const sidebar=client.slice(client.indexOf('function renderSidebarNav('),client.indexOf('function setTaskNavOpen('));
 const nav=new Function('state','esc',navCode+sidebar+'\nreturn {nav:ADMIN_NAV,render:renderSidebarNav};')({view:'admin-overview'},String);
 const html=nav.render(nav.nav,{role:'admin'});
 for(const [key] of nav.nav)assert.ok(html.includes('data-go="'+key+'"'));
 const overview=await adminOverviewPage({api:async()=>({total_issued_lua:123,members:2,tasks:4,pending_evidence:1,pending_withdrawals:2,withdrawals_to_process:3,shop_orders_to_process:null,cards_to_process:5,shop_requests_to_process:4,risk_events_today:7}),fmt:String});
 for(const key of ['admin-reviews','admin-withdrawals','admin-shop-orders','admin-cards','admin-security','admin-settings','admin-open-sources','Chưa tải được số lượng'])assert.ok(overview.includes(key));
 assert.ok(overview.includes('Đã ghi nhận 13 yêu cầu'));
 assert.match(overview,/data-view="admin-shop"[^>]*>[\s\S]*?Yêu cầu mua sắm/);
 const queueCode=client.slice(client.indexOf("if(['admin-bell-queue','admin-queue'].includes(act)"),client.indexOf("if(act==='admin-open-sources'"));
 const queueState={me:{user:{role:'admin'}}};const opened=[];
 const go=new Function('state','navigate','return async function(act,el){'+queueCode+'}') (queueState,async view=>opened.push(view));
 await go('admin-queue',{dataset:{view:'admin-cards'}});
 assert.equal(queueState.adminBellPayoutFilter,'card');assert.equal(queueState.adminLocalFilters['admin-withdrawals'],'work');
 await go('admin-queue',{dataset:{view:'admin-withdrawals'}});
 assert.equal(queueState.adminBellPayoutFilter,'bank');
 await go('admin-queue',{dataset:{view:'admin-shop'}});
 assert.deepEqual(opened,['admin-withdrawals','admin-withdrawals','admin-shop']);
 await go('admin-bell-queue',{dataset:{view:'admin-reviews',filter:'gmail'}});
 assert.equal(queueState.adminReviewFilter,'gmail');assert.equal(queueState.adminReviewStatus,'pending');
 console.log('PASS: Admin overview includes all work groups, unified queue routing, payout method filters and unknown count not zero.');
}

{
 const original=await call('/api/member-rules','GET',undefined,admCookie);
 assert.equal(original.status,200);assert.match(original.data.rules.vi.content,/Tool, Script, Bot/);
 assert.match(original.data.rules.vi.content,/quay lại Trạm Có Lúa/);assert.match(original.data.rules.hmn.content,/Nqe 9/);
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'vi',content:'Unauthorized'})).status,401);
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'vi',content:' '},admCookie)).status,400);
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'en',content:'test'},admCookie)).status,400);
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'vi',content:'x'.repeat(20001)},admCookie)).status,400);
 const content='# Test\n## Điều 1\n- **Text**\n<script>alert(1)</script>';
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'vi',content},admCookie)).status,200);
 const saved=await call('/api/member-rules','GET',undefined,admCookie);
 assert.equal(saved.data.rules.vi.content,content);assert.equal(saved.data.rules.hmn.content,original.data.rules.hmn.content);
 assert.ok(saved.data.rules.vi.updated_at);
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const render=new Function('esc',client.slice(client.indexOf('function rulesMarkup('),client.indexOf('async function memberRulesPage('))+'\nreturn rulesMarkup;')(v=>String(v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x])));
 assert.match(render(content),/<details/);assert.match(render(content),/<strong>Text<\/strong>/);assert.doesNotMatch(render(content),/<script>/);
 assert.equal((await call('/api/admin/member-rules','PUT',{language:'vi',content:original.data.rules.vi.content},admCookie)).status,200);
 console.log('PASS: member rules default content, independently editable languages, admin-only writes, validation, escaped rendering.');
}

{
 const old=(await call('/api/admin/settings','GET',undefined,admCookie)).data.settings;
 assert.match(old.task_security_notice_vi,/không giúp vượt giới hạn/);
 const update={task_security_notice_vi:'Cảnh báo thử <script>alert(1)</script>',task_security_notice_hmn:'Ceeb toom sim'};
 const noticeMember=await call('/api/auth/register','POST',{name:'Notice fixture',email:'notice-fixture@example.com',password:'test-password-2026',accept_terms:'yes'},'','203.0.113.243','abcf4567-1234-4123-8123-123456789abc');
 assert.equal(noticeMember.status,201,JSON.stringify(noticeMember));
 assert.equal((await call('/api/admin/settings','PUT',update,noticeMember.cookie)).status,403);
 assert.equal((await call('/api/admin/settings','PUT',{task_security_notice_vi:' '},admCookie)).status,400);
 assert.equal((await call('/api/admin/settings','PUT',{task_security_notice_hmn:'x'.repeat(501)},admCookie)).status,400);
 assert.equal((await call('/api/admin/settings','PUT',update,admCookie)).status,200);
 const fresh=(await call('/api/task-dashboard','GET',undefined,noticeMember.cookie)).data;
 assert.equal(fresh.task_security_notice_vi,update.task_security_notice_vi);
 assert.equal(fresh.task_security_notice_hmn,update.task_security_notice_hmn);
 const after=(await call('/api/admin/settings','GET',undefined,admCookie)).data.settings;
 for(const key of ['quota_link_ip_exclusive','quota_link_device_exclusive','link_proxy_enabled'])assert.equal(after[key],old[key]);
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const render=new Function('esc',src.slice(src.indexOf('function taskSecurityNotice('),src.indexOf('function taskDashboardCard('))+'\nreturn taskSecurityNotice;')(v=>String(v).replace(/[&<>]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch])));
 assert.match(render(fresh,'hmn'),/lang="vi" hidden/);assert.match(render(fresh,'vi'),/lang="hmn" hidden/);assert.doesNotMatch(render(fresh,'vi'),/<script>/);
 assert.equal((await call('/api/admin/settings','PUT',{task_security_notice_vi:old.task_security_notice_vi,task_security_notice_hmn:old.task_security_notice_hmn},admCookie)).status,200);
 console.log('PASS: editable bilingual task security notice; admin-only; escaped text; unchanged enforcement settings.');
}

{
 const before=await call('/api/admin/operations','GET',undefined,admCookie);
 assert.equal(before.status,200,JSON.stringify(before));
 assert.ok(Array.isArray(before.data.tasks));assert.ok(Number.isInteger(before.data.auto_today.count));
 assert.equal((await call('/api/admin/operations','GET')).status,401);
 await worker.scheduled({cron:'0 * * * *'},env);
 const after=await call('/api/admin/operations','GET',undefined,admCookie);
 assert.equal(after.status,200);assert.ok(after.data.last_run.finished_at);
 assert.ok(['completed','partial'].includes(after.data.last_run.status));
 assert.ok(Number.isInteger(after.data.last_run.checked));
 assert.ok(!JSON.stringify(after.data).includes('test_setup_key'));
 assert.equal(after.data.security.turnstile_enabled,false);assert.equal(after.data.security.turnstile_configured,false);
 assert.ok(Number.isInteger(after.data.security.risk_holds));
 env.AF4_TURNSTILE_SITE_KEY='test-ops-site';env.AF4_TURNSTILE_SECRET_KEY='test-ops-secret';env.AF4_TURNSTILE_ENABLED='1';
 const configured=await call('/api/admin/operations','GET',undefined,admCookie);assert.equal(configured.data.security.turnstile_enabled,true);assert.equal(configured.data.security.turnstile_configured,true);assert.doesNotMatch(JSON.stringify(configured.data),/test-ops-(site|secret)/);
 delete env.AF4_TURNSTILE_SITE_KEY;delete env.AF4_TURNSTILE_SECRET_KEY;delete env.AF4_TURNSTILE_ENABLED;
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=await adminOperationsPage({api:async()=>({...after.data,last_run:null}),fmt:String,esc:String,heading:()=>'<h2>Test</h2>'});assert.match(html,/Chưa có ghi nhận/);assert.match(html,/admin-open-sources/);assert.match(html,/Anti-Fraud 4.0/);
 console.log('PASS: Admin operations dashboard exposes real run heartbeat, source configuration status and safe queues.');
}

{
 const all=await call('/api/admin/reviews?category=link&status=approved','GET',undefined,admCookie);
 assert.equal(all.status,200);
 assert.ok(Array.isArray(all.data.task_options));
 const item=all.data.task_options[0];
 if(item){
  const scoped=await call('/api/admin/reviews?category=link&status=approved&task_id='+encodeURIComponent(item.id),'GET',undefined,admCookie);
  assert.equal(scoped.status,200);assert.ok(scoped.data.reviews.every(row=>row.task_id===item.id));assert.equal(scoped.data.processed_evidence_count,0);
 }
 const none=await call('/api/admin/reviews?category=link&status=approved&task_id=nonexistent','GET',undefined,admCookie);
 assert.equal(none.data.total,0);assert.equal(none.data.reviews.length,0);
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const taskPage=src.slice(src.indexOf('async function adminTasks(){'),src.indexOf('async function adminUsers(){'));
 assert.doesNotMatch(taskPage,/id="link-source-manager"/);
 assert.match(src,/case 'admin-sources':return adminSources\(\)/);
 assert.match(src,/navigate\('admin-sources'\);reopenSource/);
 console.log('PASS: dedicated source management, task-scoped server review filtering and safe bulk deletion visibility.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function renderLinkReviewStatus('),client.indexOf('async function adminWithdrawals(){'));
 const row={id:'test-id',name:'Test Member',email:'test@example.com',title:'BBMKTS',category:'link',status:'pending',reward:300,started_ip:'2001:db8::1',ip:'2001:db8::2',evidence:'[LINK_RETURN_V1] [LINK_RETURN_FAST_V1]; Nguồn: bbmkts; Alias: example; View API: 0 (chờ đối soát doanh thu)'};
 row.submitted_ip='2001:db8::2';row.started_ipv4={ip:'125.235.15.67',source:'browser',at:'2026-12-01 10:00:00'};
 const render=new Function('api','state','esc','fmt','dt','chip','heading','empty','isIPv4',code+'\nreturn adminReviews;')(async()=>({reviews:[row],total:1}),{adminReviewFilter:'link',adminReviewStatus:'pending',adminReviewPage:1},String,String,()=> 'test date',()=>'<span>Pending</span>',()=>'',()=> '',ip=>/^\d+\.\d+\.\d+\.\d+$/.test(ip||''));
 const html=await render();
 assert.match(html,/class="review-compact-item"/);
 assert.match(html,/Cần Admin đối soát · phiên đặc biệt/);
 const renderStatus=new Function('esc','fmt',code.slice(0,code.indexOf('function renderReviewCheckView('))+'\nreturn renderLinkReviewStatus;')(String,String);
 const recoveredRow={...row,evidence:'[LINK_RETURN_V1] [LINK_RETURN_RECOVERED_V1]',link_verification_mode:'api_auto',auto_recovery_window_ok:1,auto_retry_window_open:1};
 assert.match(renderStatus(recoveredRow),/Phiên khôi phục · máy tự đối soát lại/);
 assert.match(renderStatus({...recoveredRow,auto_recovery_window_ok:0}),/phiên ngoài điều kiện tự duyệt/);
 assert.match(renderStatus({...recoveredRow,auto_retry_window_open:0}),/đã quá 72 giờ/);
 assert.match(html,/<details class="review-more"><summary>Chi tiết IP, thiết bị & bằng chứng<\/summary>/);
 assert.ok(html.indexOf('data-action="copy-check-view"')<html.indexOf('class="review-more"'));
 assert.ok(html.indexOf('data-action="copy-ip"')>html.indexOf('class="review-more"'));
 assert.match(html,/IPv4 bắt đầu:/);assert.match(html,/data-value="125\.235\.15\.67"/);assert.match(html,/IPv4 gửi: Chưa ghi nhận/);assert.match(html,/Tham khảo/);
 assert.ok(html.indexOf('class="review-fast-warning admin-link-risk-warning"')<html.indexOf('class="review-more"'));
 assert.match(html,/data-fast-return="1"/);assert.match(html,/data-status="approved"/);assert.match(html,/data-status="rejected"/);
 assert.doesNotMatch(html,/<table/);
 console.log('PASS: compact review cards preserve copy, risk warning, evidence, and review actions.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const users=client.slice(client.indexOf('async function adminUsers(){'),client.indexOf('function renderReviewCheckView('));
 const user={id:'u1',name:'Member',email:'test@example.com',status:'active',role:'member',balance:10,joined_ip:'192.0.2.1'};
 const renderUser=new Function('api','esc','fmt','dt','chip','heading','empty','adminIP',users+'\nreturn adminUsers;')(async()=>({users:[user]}),String,String,String,String,()=>'',()=>'',String);
 const u=await renderUser();assert.match(u,/class="admin-record"/);assert.match(u,/data-action="change-user"/);assert.match(u,/data-lock-type="confirmed"/);assert.match(u,/data-action="view-fraud-account"/);
 const wd=client.slice(client.indexOf('async function adminWithdrawals(){'),client.indexOf('// Chỉ Admin mới gọi'));
 const w={id:'w1',user_id:'u1',name:'Member',email:'test@example.com',vnd_amount:5000,amount:5000,fee_lua:2000,bank_name:'Test Bank',bank_account:'123456789',bank_owner:'MEMBER',status:'approved',account_status:'suspended'};
 const renderW=new Function('api','esc','fmt','dt','chip','heading','empty','withdrawalCode',wd+'\nreturn adminWithdrawals;')(async(path)=>path.endsWith('fraud-scores')?{profiles:[{user_id:'u1',level:'serious',score:99}]}:{withdrawals:[w]},String,String,String,String,()=>'',()=>'',String);
 const html=await renderW();assert.match(html,/data-value="123456789"/);assert.match(html,/data-status="paid"[^>]*disabled/);assert.match(html,/Tạm dừng chi trả/);assert.match(html,/Cần đối chiếu/);assert.match(html,/data-status="invalid_account"/);assert.match(html,/data-status="rejected"/);
 assert.match(client,/selector:'.admin-users-panel .admin-record'/);
 assert.match(client,/sortPayoutRows\(rows\)/);assert.match(client,/cardHistoryRows\(card\?\.redemptions/);assert.match(client,/payout-type-filter/);assert.match(client,/selector:'.admin-withdrawals-panel .admin-record'/);
 assert.match(client,/fold\(card.querySelector\('\[data-form="shop-order-resolve"\]'\)/);
 console.log('PASS: compact admin member and withdrawal records retain safety actions, filtering and bank copy; shop forms fold without recreation.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function renderLinkReviewStatus('),client.indexOf('async function adminWithdrawals(){'));
 const row={id:'r1',name:'Test',email:'test@example.com',title:'Generic',category:'link',status:'pending',reward:10,evidence:'[LINK_RETURN_V1]; Nguồn: other_source; Alias: abc; View API: 0 (chờ đối soát doanh thu)'};
 const render=new Function('api','state','esc','fmt','dt','chip','heading','empty',code+'\nreturn adminReviews;')(async path=>{assert.match(path,/^\/api\/admin\/reviews\?/);return {reviews:[row],total:1};},{adminReviewFilter:'link',adminReviewStatus:'pending',adminReviewPage:1},String,String,String,String,()=>'',()=> '');
 const html=await render();
 assert.doesNotMatch(html,/Check View mọi nguồn|review-source-lookup/);assert.match(html,/data-action="review-check-view" data-id="r1"/);assert.match(html,/OTHER_SOURCE/);assert.match(html,/data-action="copy-check-view"/);assert.match(client,/data-form="link-source-test"/);
 console.log('PASS: simplified review page keeps generic direct per-record check and source diagnostics.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const page=client.slice(client.indexOf('async function adminSources()'),client.indexOf('function reopenSource('));
 assert.equal((page.match(/data-action="add-link-source"/g)||[]).length,1);
 assert.ok(!client.includes('preset-phienchoso-keyword'));
 assert.ok(client.includes('id="new-link-source" hidden'));
 assert.ok(client.includes('panel.hidden=false;'));
 console.log('PASS: one shared source-add action and no separate provider card.');
}

{
 const owner={id:'share_owner',name:'Shared owner',host:'example.com',short_host:'example.com',create_url:'https://example.com/create?token={token}&url={destination}',short_path:'url'};
 env.LINK_PROVIDER_TOKEN_SHARE_OWNER='fixture-shared-only';
 assert.equal((await call('/api/admin/link-sources','POST',owner,admCookie)).status,200);
 const consumer={...owner,id:'share_user',name:'Shared user',shared_secret_id:owner.id};
 assert.equal((await call('/api/admin/link-sources','POST',consumer,admCookie)).status,200);
 for(const id of ['share_user2','share_user3','share_user4']){
  const result=await call('/api/admin/link-sources','POST',{...consumer,id,create_only:'1'},admCookie);
  assert.equal(result.status,200);assert.equal(result.data.source.secret_name,'LINK_PROVIDER_TOKEN_SHARE_OWNER');
  assert.equal(result.data.source.create_ready,true);
 }
 const dup=await call('/api/admin/link-sources','POST',{...owner,create_only:'1',create_method:'quick'},admCookie);
 assert.equal(dup.status,409);
 const list=(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources;
 assert.notEqual(list.find(s=>s.id===owner.id).create_method,'quick');
 const item=list.find(s=>s.id===consumer.id);assert.equal(item.secret_name,'LINK_PROVIDER_TOKEN_SHARE_OWNER');assert.equal(item.create_ready,true);assert.ok(!JSON.stringify(item).includes('fixture-shared-only'));
 assert.equal((await call('/api/admin/link-sources','POST',{...consumer,id:'bad_host',host:'other.example.org',short_host:'other.example.org',create_url:'https://other.example.org/create?token={token}&url={destination}'},admCookie)).status,400);
 assert.equal((await call('/api/admin/link-sources','POST',{...consumer,id:'bad_chain',shared_secret_id:consumer.id},admCookie)).status,400);
 assert.equal((await call('/api/admin/link-sources','POST',{...owner,profile_method:'developer',shared_secret_id:owner.id},admCookie)).status,200);
 const removeOwner=await call('/api/admin/link-sources/remove','POST',{id:owner.id},admCookie);
 assert.equal(removeOwner.status,200,JSON.stringify(removeOwner));
 assert.equal(removeOwner.data.preserved_shared_secret,true);
 assert.ok(sqlite.prepare('SELECT key FROM settings WHERE key=?').get('link_secret_owner:'+owner.id));
 const afterOwnerRemoval=(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources;
 for(const id of ['share_user','share_user2','share_user3','share_user4']){
  const remaining=afterOwnerRemoval.find(s=>s.id===id);
  assert.ok(remaining,'Shared consumer disappeared: '+id);
  assert.equal(remaining.secret_name,'LINK_PROVIDER_TOKEN_SHARE_OWNER');
  assert.equal(remaining.create_ready,true,'Shared consumer must remain usable after owner removal.');
 }
 const oldClient={...consumer};delete oldClient.shared_secret_id;
 assert.equal((await call('/api/admin/link-sources','POST',oldClient,admCookie)).data.source.secret_name,'LINK_PROVIDER_TOKEN_SHARE_OWNER');
 assert.equal((await call('/api/admin/link-sources','POST',{...consumer,shared_secret_id:''},admCookie)).data.source.secret_name,'LINK_PROVIDER_TOKEN_SHARE_USER');
 console.log('PASS: deleting a credential owner preserves shared dependents, backwards compatibility and independent source IDs.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function sourceApiLabel('),client.indexOf('function sourceProfileForm('));
 const sourceMethods=[['developer','Developer API'],['quick','Quick Link'],['other','API khác']];
 const choices=new Function('sourceMethods',code+'\nreturn sourceTestChoices;')(sourceMethods);
 const source={create_url:'https://api.phienchoso.com/tukhoa-dev.php?token={token}',profiles:{developer:{create_url:'https://api.phienchoso.com/review-dev.php?token={token}'}}};
 assert.deepEqual(choices(source).map(([method,title])=>[method,title]),[['','API chính · Từ Khóa (.tk)'],['developer','Developer API riêng · Review (.rv)']]);
 const forms=client.slice(client.indexOf('function sourceProfileForm('),client.indexOf('async function adminSources('));
 assert.equal((forms.match(/data-form="link-source-test"/g)||[]).length,1);
 assert.match(forms,/Cấu hình API và Secret/);assert.match(forms,/Đổi loại API và URL ngay tại đây/);assert.doesNotMatch(forms,/Nâng cao · API bổ sung|Thêm cấu hình/);assert.match(forms,/sourceMethods\.filter\(\(\[method\]\)=>source\.profiles\?\.\[method\]\)/);assert.match(forms,/data-source-edit-panel/);assert.doesNotMatch(forms,/Thêm API khác \(tùy chọn\)|<summary>Thông tin kết nối<\/summary>|<summary>Tạo link và Secret<\/summary>/);
 console.log('PASS: single API settings group and explicit saved-profile test choice.');
}

{
 // Convert an existing source without creating a new identity or changing its secret.
 const base={id:'pcs_switch_fixture',name:'PCS switch fixture',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/review-dev.php?token={token}&url={destination}&url_duphong=https%3A%2F%2Fnhiemvu.click%2F',short_path:'url',create_method:'developer'};
 assert.equal((await call('/api/admin/link-sources','POST',base,admCookie)).status,200);
 const before=(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources;
 const switched=await call('/api/admin/link-sources','POST',{...base,create_url:'https://api.phienchoso.com/tukhoa.php?token={token}&url={destination}',create_method:'quick',create_format:'redirect'},admCookie);
 assert.equal(switched.status,200,JSON.stringify(switched));
 assert.equal(switched.data.source.id,base.id);assert.equal(switched.data.source.create_method,'quick');assert.equal(switched.data.source.short_path,'');
 assert.equal(switched.data.source.secret_name,'LINK_PROVIDER_TOKEN_PCS_SWITCH_FIXTURE');
 const after=(await call('/api/admin/link-sources','GET',undefined,admCookie)).data.sources;
 assert.equal(after.length,before.length);assert.equal(after.find(x=>x.id===base.id).create_format,'redirect');
 console.log('PASS: same source can switch API type with old hidden JSON field; identity and secret unchanged.');
}


{
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=src.indexOf("  if(act==='withdraw-admin'){");
 const end=src.indexOf("\n }catch(err)",start);
 assert.ok(start>=0&&end>start);
 const code=src.slice(start,end);
 const run=new Function('act','el','localizedConfirm','localizedPrompt','api','toast','afterAction','return (async()=>{'+code+'})()');
 for(const confirmed of [false,true]){
  const calls=[];let confirms=0;
  await run('withdraw-admin',{isConnected:true,dataset:{status:'rejected',id:'fixture'}},async message=>{confirms++;assert.match(message,/hoàn lại/);return confirmed;},async()=>{throw Error('Reject must not open keyboard');},async(...args)=>calls.push(args),()=>{},async()=>{});
  assert.equal(confirms,1);assert.equal(calls.length,confirmed?1:0);
  if(confirmed)assert.deepEqual(calls[0],['/api/admin/withdrawals/fixture','POST',{status:'rejected',admin_note:'Admin đã từ chối yêu cầu rút tiền.',risk_override_note:''}]);
 }
 for(const confirmed of [false,true]){
  const calls=[];let confirms=0;
  await run('withdraw-admin',{isConnected:true,dataset:{status:'paid',id:'fixture',riskLevel:'low'}},async message=>{confirms++;assert.match(message,/CHUYỂN TIỀN THẬT/);return confirmed;},async()=>{throw Error('Ordinary payment must not open keyboard');},async(...args)=>calls.push(args),()=>{},async()=>{});
  assert.equal(confirms,1);assert.equal(calls.length,confirmed?1:0);
  if(confirmed)assert.deepEqual(calls[0],['/api/admin/withdrawals/fixture','POST',{status:'paid',admin_note:'Admin xác nhận đã chuyển tiền.',risk_override_note:''}]);
 }
 const riskCalls=[];
 await run('withdraw-admin',{isConnected:true,dataset:{status:'paid',id:'fixture',riskLevel:'serious'}},async()=>true,async()=>'',async(...args)=>riskCalls.push(args),()=>{},async()=>{});
 assert.equal(riskCalls.length,0,'High-risk override still requires an explanation');
 assert.doesNotMatch(code,/Nhập mã giao dịch hoặc ghi chú đối chiếu thanh toán/);
 assert.match(code,/Nhập lý do tạm giữ/);
 console.log('PASS: bank rejection confirmation only; cancellation sends no request; payment and hold safeguards retained.');
}


{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const isolated=client.slice(client.indexOf('function showReturnGate('),client.indexOf('// This hint only controls the startup illustration'));
 const app={className:'',innerHTML:''},state={me:{user:{role:'member'}}};
 let failure;
 const taskId='11111111-1111-1111-1111-111111111111';
 const run=new Function('app','state','esc','api','location',isolated+'\nreturn processLinkReturn;')(app,state,v=>String(v),async()=>{throw failure;},{search:'?link_return='+taskId});
 for(const scope of ['link_owner','link_reserved_ip']){
  failure=Object.assign(new Error('neutral'),{status:429,quota_scope:scope});
  assert.equal(await run(),true);
  assert.match(app.innerHTML,/IP KHÔNG HỢP LỆ/);
  assert.match(app.innerHTML,/toàn bộ nhiệm vụ Link/);
  assert.match(app.innerHTML,/KHÓA VĨNH VIỄN VÀ TỪ CHỐI THANH TOÁN/);
  assert.match(app.innerHTML,/return-ip-icon/);
  assert.doesNotMatch(app.innerHTML,/<button|<form|<a\s|retry-link-return/);
 }
 for(const scope of ['link_browser_owner','link_task_limit','source_ip','link_reserved_browser']){
  failure=Object.assign(new Error('neutral'),{status:429,quota_scope:scope});
  await run();assert.match(app.innerHTML,/retry-link-return/);assert.doesNotMatch(app.innerHTML,/IP KHÔNG HỢP LỆ/);
 }
 failure=Object.assign(new Error('retired'),{status:409,link_session_retired:true});
 await run();assert.match(app.innerHTML,/data-action="exit-retired-link-return"/);assert.doesNotMatch(app.innerHTML,/retry-link-return|link-return-captcha/);
 failure=new Error('offline');await run();assert.match(app.innerHTML,/retry-link-return/);
 failure=Object.assign(new Error('wrong status'),{status:500,quota_scope:'link_owner'});await run();assert.match(app.innerHTML,/retry-link-return/);
 console.log('PASS: dedicated IP return warning only for IP ownership conflicts, no actions, unrelated errors recoverable.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('function showSavedSourceEditor('),client.indexOf('function reopenSource('));
 const show=new Function(code+'\nreturn showSavedSourceEditor;'.replace('\\n','\n'))();
 const forms=client.slice(client.indexOf('function sharedSecretChoices('),client.indexOf('async function adminSources('));
 const methods=[['developer','Developer API'],['quick','Quick Link'],['other','API khác']];
 const field=(key,label,value)=>'<input name="'+key+'" value="'+String(value??'')+'">';
 const select=(key,label,options,value)=>'<select name="'+key+'">'+options.map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select>';
 const render=new Function('sourceMethods','field','select','esc',forms+'\nreturn sourceSettingsForm;')(methods,field,select,String);
 for(const id of ['pcs','pcs1','bbmkts','trafficvn','azlink','2ktraffic']){
  const source={id,name:id,host:'fixture.org',short_host:'fixture.org',create_ready:true};
  const simple=render(source,[source]);
  assert.equal((simple.match(/data-form="link-source-save"/g)||[]).length,1);
  assert.doesNotMatch(simple,/name="edit_saved_api"|Nâng cao · API bổ sung|Thêm API khác/);
  const legacy=render({...source,profiles:{developer:{...source}}},[source]);
  assert.equal((legacy.match(/data-form="link-source-save"/g)||[]).length,2);
  assert.match(legacy,/name="edit_saved_api"/);assert.match(legacy,/<form hidden data-source-edit-panel="developer"/);
  assert.doesNotMatch(legacy,/data-source-edit-panel="quick"|data-source-edit-panel="other"/);
 }
 const choice={value:''},panels=['','developer','quick'].map(method=>({dataset:{sourceEditPanel:method},hidden:false}));
 const entry={querySelector:()=>({querySelector:()=>choice,querySelectorAll:()=>panels})};
 for(const method of ['','quick','developer']){show(entry,method);assert.equal(choice.value,method);assert.equal(panels.filter(p=>!p.hidden).length,1);assert.equal(panels.find(p=>!p.hidden).dataset.sourceEditPanel,method);}
 console.log('PASS: one visible source API editor, existing profiles selectable without new duplicate forms.');
}


{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function memberHistoryDate('),source.indexOf('async function profile(){'));
 const {renderMemberHistory,memberHistoryDate,applyMemberHistoryFilter,handleMemberHistoryAction}=new Function('esc','fmt','chip','heading','api',code+'\nreturn {renderMemberHistory,memberHistoryDate,applyMemberHistoryFilter,handleMemberHistoryAction};')(v=>String(v??'').replace(/</g,'&lt;'),String,v=>'<span class="chip '+v+'">'+v+'</span>',String,()=>{throw Error('Unexpected request')});
 assert.deepEqual(memberHistoryDate('2026-11-30 17:00:01'),{day:'01/12/2026',time:'00:00:01'});
 assert.deepEqual(memberHistoryDate('2026-12-01T10:47:45.720Z'),{day:'01/12/2026',time:'17:47:45'});
 const html=renderMemberHistory({wallet_entries:[{created_at:'2026-12-01 10:00:00',reason:'<test>',amount:20,reference_type:'checkin'},{created_at:'2026-12-01 09:00:00',reason:'Rút tiền',amount:-11500}],completions:[{created_at:'2026-12-01 08:00:00',title:'BBMKTS',reward:300,status:'pending'},{created_at:'2026-12-01 08:00:00',title:'PCS',reward:200,status:'approved'}]});
 assert.match(html,/Lịch sử Lúa/);assert.match(html,/Lịch sử nhiệm vụ/);
 assert.match(html,/data-mh-panel="tasks" hidden/);assert.match(html,/data-mh-row="in"/);assert.match(html,/data-mh-row="out"/);
 assert.match(html,/data-mh-row="pending"/);assert.match(html,/data-mh-row="approved"/);assert.match(html,/&lt;test>/);
 assert.doesNotMatch(html,/<table|<test>/);
 const row=value=>({dataset:{mhRow:value},hidden:false});
 const day=(...rows)=>({hidden:false,rows,querySelectorAll:()=>rows});
 const first=day(row('in'),row('out')),second=day(row('out'));
 const buttons=['all','in','out'].map(filter=>({dataset:{filter},setAttribute(k,v){this[k]=v;}}));
 const blank={hidden:true},panel={dataset:{mhPanel:'lua'},querySelectorAll:s=>s==='[data-filter]'?buttons:[first,second],querySelector:()=>blank};
 applyMemberHistoryFilter(panel,'in');assert.equal(first.rows[0].hidden,false);assert.equal(first.rows[1].hidden,true);assert.equal(second.hidden,true);assert.equal(blank.hidden,true);
 applyMemberHistoryFilter(panel,'all');assert.equal(second.hidden,false);assert.equal(first.rows[1].hidden,false);
 const pending=day(row('pending')),approved=day(row('approved')),taskBlank={hidden:true};
 const taskButtons=['all','pending','approved','rejected'].map(filter=>({dataset:{filter},setAttribute(k,v){this[k]=v;}}));
 const taskPanel={dataset:{mhPanel:'tasks'},querySelectorAll:s=>s==='[data-filter]'?taskButtons:[pending,approved],querySelector:()=>taskBlank};
 const tabs=['lua','tasks'].map(tab=>({dataset:{tab,action:'member-history-tab'},setAttribute(k,v){this[k]=v;}}));
 const root={querySelectorAll:s=>s==='[data-tab]'?tabs:[panel,taskPanel]};tabs[1].closest=()=>root;
 handleMemberHistoryAction(tabs[1]);assert.equal(panel.hidden,true);assert.equal(taskPanel.hidden,false);assert.equal(tabs[1]['aria-pressed'],'true');
 applyMemberHistoryFilter(taskPanel,'rejected');assert.equal(taskBlank.hidden,false);assert.equal(pending.hidden,true);assert.equal(approved.hidden,true);
 console.log('PASS: member history tabs, Vietnamese day boundaries, signed ledger, task statuses, safe text and local filters.');
}

{
 const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const code=client.slice(client.indexOf('async function exitRetiredLinkReturn(){'),client.indexOf('async function processLinkReturn(){'));
 const key='fixture',current='?link_return=task-a&link_session=old';
 for(const [saved,removed] of [['/verify-link?link_return=task-a&link_session=old&return_attempt=old',true],['/verify-link?link_return=task-a&link_session=new',false],['/verify-link?link_return=task-b&link_session=old',false]]){
  const state={me:{user:{role:'member'}},returnChallenge:null,taskFilter:'app'},calls=[];
  const run=new Function('state','location','returnStorageKey','localStorage','clearLinkReturnQuery','renderShell','navigate',code+'\nreturn exitRetiredLinkReturn;')(state,{search:current,origin:'https://example.com'},()=>key,{getItem:()=>JSON.stringify({url:saved}),removeItem:k=>calls.push('remove:'+k)},()=>calls.push('clear'),()=>calls.push('shell'),async v=>calls.push(v));
  await run();assert.deepEqual(calls,[...(removed?['remove:'+key]:[]),'clear','shell','tasks']);assert.equal(state.taskFilter,'link');
 }
 console.log('PASS: retired return exits to fresh Link list without deleting another session recovery record.');
}


{
 const source=frontendForWelcome.slice(frontendForWelcome.indexOf('async function benefits(){'),frontendForWelcome.indexOf('function withdrawalHistoryRows('));
 for(const checked_today of [true,false]){
  const render=new Function('api','heading','state','fmt','esc',source+'\nreturn benefits;')(async()=>({today:'2026-12-02',checked_today}),()=>'',{meta:{checkin_reward:20}},String,String);
  const html=await render();
  assert.match(html,/\+20 Lúa/);
  assert.match(html,/Nhận quà mỗi ngày một lần/);
  assert.equal((html.match(/<section /g)||[]).length,1);
  assert.doesNotMatch(html,/Điều kiện nhận thưởng|Admin có thể điều chỉnh mức quà|Nếu mức thưởng đang bằng 0/);
  if(checked_today){assert.match(html,/Đã nhận quà hôm nay/);assert.match(html,/00:00 ngày mai/);assert.doesNotMatch(html,/data-action="checkin"/);}else{assert.match(html,/data-action="checkin"/);assert.doesNotMatch(html,/Đã nhận quà hôm nay/);}
 }
}
