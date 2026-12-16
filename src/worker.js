import {linkRaceAPI} from './link-race.js';
import {pubcryptoPreview} from './pubcrypto.js';
import {pubcryptoLive,pubcryptoPostback,pubcryptoEnabled,pubcryptoMemberHistory,mergeMemberTaskHistory,PUBCRYPTO_REVIEW_SQL} from './pubcrypto-live.js';
import {rewardAuditAPI} from './reward-audit.js';
import {attachPayoutReferences,payoutReference} from './payout-references.js';
import { GMAIL_TASK_PREFIX, gmailPairClaimKey, prepareGmailProof, openGmailProof, isGmailProof } from './gmail-tasks.js';
import { operationsStatus,recordLinkRun } from './admin-operations.js';
import { readMemberRules,saveMemberRules,normalizeMemberRules } from './member-rules.js';
import { checkLinkProxy } from './link-proxy.js';
import { shopAPI } from './shop.js';
import { shopOrdersAPI } from './shop-orders.js';
import { telegramCardsAPI, sendWithdrawalTelegram } from './telegram-cards.js';
import { cardRedemptionsAPI } from './card-redemptions.js';
import { payoutAccountsAPI } from './payout-accounts.js';
import { taskDeviceEventDetail, attachTaskDeviceAudit } from './task-device.js';
import { fetchBbmktsViewJson, bbmktsTaskConfig } from './bbmkts.js';
import { SOURCE_PREFIX,SOURCE_IDENTITY_PREFIX,normalizeSourceIdentity,SOURCE_METHOD_PREFIX,SOURCE_PROFILE_PREFIX,SOURCE_PROFILES,profileSource,sourceConfigKey,normalizeCreationMethod,TASK_SOURCE_PREFIX,ATTEMPT_SOURCE_PREFIX,SourceDiagnosticError,autoRewardEnabled,autoRewardEligible,normalizeSource,getSource,resolveSharedSecret,presentSource,sourceReady,viewReady,sourceToken,reserveSourceLabel,createSourceLink,checkSourceView,validateTaskSource,getTaskSource,getAttemptSource } from './link-sources.js';
// Trạm Có Lúa - Cloudflare Worker API. Chỉ server mới được cộng/trừ Lúa.
const DAY = 86400000;
const SESSION_MS = 14 * DAY;
// Tín hiệu rà soát, KHÔNG phải bằng chứng người dùng chưa vượt link.
const LINK_RETURN_FAST_SECONDS = 20;
// Returned Link claims stay recoverable until processed; not a client timer.
const LINK_CONFIRM_OPEN = 253402300799000;
// A recovered claim may enter independent provider reconciliation only if its
// original server-recorded arrival was in the issuance window and on the
// submission day, with the same reserved network and browser ownership.
const LINK_RECOVERY_AUTO_WINDOW = `a.available_at<0
 AND -a.available_at>=CAST(strftime('%s',a.created_at) AS INTEGER)*1000
 AND -a.available_at<CAST(strftime('%s',a.created_at) AS INTEGER)*1000+86400000
 AND date(datetime(-a.available_at/1000,'unixepoch'),'+7 hours')=date(c.created_at,'+7 hours')
 AND a.device_code=c.device_code AND a.ip=c.ip
 AND json_extract(snap.value,'$.returnSession')=a.id`;
// Zero expiry on a returned Link means explicitly abandoned, not timed out.
// Cloudflare Workers WebCrypto supports at most 100000 PBKDF2 iterations.
const PBKDF2_ROUNDS = 100000;
const encoder = new TextEncoder();
// Phân biệt lý do STK sai mà không phải đổi CHECK constraint của D1 đang hoạt động.
const INVALID_BANK_ACCOUNT_PREFIX = '[TL_INVALID_BANK_ACCOUNT] ';
const WITHDRAWAL_APPROVED_PREFIX = '[TL_WITHDRAWAL_APPROVED] ';
const PAYOUT_HOLD_PENDING = '[TL_PAYOUT_HOLD_PENDING] ';
const PAYOUT_HOLD_APPROVED = '[TL_PAYOUT_HOLD_APPROVED] ';
// Biểu phí mới tính theo VNĐ khách nhận, không sửa cài đặt/phí các lệnh cũ.
const DEFAULT_WITHDRAW_MIN_VND = 5000;
function withdrawalMinimumVnd(settings){
 const value=Number(settings.withdrawal_min_vnd);
 return Number.isSafeInteger(value)&&value>=1&&value<=10000000?value:DEFAULT_WITHDRAW_MIN_VND;
}
const WITHDRAW_FREE_FROM_VND = 25000;
const WITHDRAW_FEE_VND = 2000;
const withdrawalFeeFor = (amountLua, luaPerVnd, feeVnd=WITHDRAW_FEE_VND, freeFrom=WITHDRAW_FREE_FROM_VND) => (amountLua/luaPerVnd < freeFrom ? feeVnd*luaPerVnd : 0);
const invalidBankAccountNote = 'Số tài khoản không đúng hoặc thông tin nhận tiền không hợp lệ. Vui lòng kiểm tra và tạo yêu cầu rút mới với thông tin chính xác.';
function presentWithdrawal(w) {
  if (!w) return w;
  const method = w.bank_name === 'ZaloPay' ? 'zalopay' : 'bank';
  const note=String(w.admin_note||'');
  const holdPrefix=[PAYOUT_HOLD_PENDING,PAYOUT_HOLD_APPROVED].find(prefix=>note.startsWith(prefix));
  if(w.status==='pending'&&holdPrefix)return {...w,payment_method:method,status:'held',admin_note:note.slice(holdPrefix.length)};
  if (w.status === 'pending' && String(w.admin_note || '').startsWith(WITHDRAWAL_APPROVED_PREFIX))
    return { ...w, payment_method: method, status: 'approved', admin_note: w.admin_note.slice(WITHDRAWAL_APPROVED_PREFIX.length) };
  if (w.status === 'rejected' && String(w.admin_note || '').startsWith(INVALID_BANK_ACCOUNT_PREFIX))
    return { ...w, payment_method: method, status: 'invalid_account', admin_note: w.admin_note.slice(INVALID_BANK_ACCOUNT_PREFIX.length) };
  return { ...w, payment_method: method };
}
const DEFAULTS = {
  site_name: 'Trạm Có Lúa', signup_enabled: '1', checkin_reward: '0',
  referral_reward: '0', min_withdraw_lua: '1000', withdrawal_min_vnd: String(DEFAULT_WITHDRAW_MIN_VND), lua_per_vnd: '0',
  withdrawals_enabled: '0', withdrawal_fee_lua: '0', withdrawal_fee_vnd: '2000', payout_free_from_vnd: '25000', card_fee_lua: '0', announcement: '',
  announcement_popup_enabled:'0', announcement_popup_title:'Thông báo từ Admin', announcement_popup_tone:'green', announcement_popup_share:'1', announcement_popup_share_label:'Sao chép link giới thiệu', announcement_popup_ack:'Đã hiểu', announcement_popup_frequency:'daily', announcement_popup_start:'', announcement_popup_end:'', announcement_popup_revision:'',
  withdrawal_rules: '✅ Yêu cầu hợp lệ và không vi phạm quy định sẽ được thanh toán.\n⚠️ Nếu xác minh có gian lận hoặc vi phạm quy định, yêu cầu sẽ bị từ chối thanh toán.',
  withdrawal_payment_time: '1–3 ngày làm việc',
  task_security_notice_vi: 'Quota chặn theo mã thiết bị và địa chỉ IP - đổi IP/VPN/4G không giúp vượt giới hạn.',
  task_security_notice_hmn: 'Qhov txwv raug xyuas raws tus lej cim browser thiab IP - hloov IP/VPN/4G tsis pab hla qhov txwv.',
  telegram_group_enabled: '0', telegram_group_url: '',
  quota_user_tasks_daily: '0', quota_device_accounts_daily: '1', quota_ip_accounts_daily: '6',
  quota_link_tasks_ip_24h: '0', quota_link_ip_exclusive: '1',
  quota_link_tasks_device_24h: '0', quota_link_device_exclusive: '1', link_proxy_enabled: '0'
};
const HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...HEADERS, ...extra }
});
class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra = {}) => { throw new HttpError(status, message, extra); };
const id = () => crypto.randomUUID();
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] % 10 + 1;
const now = () => Date.now();
const vnDay = (ms = now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
function vnWeekStart(ms=now()){
 const d=new Date(ms+7*3600000);
 d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
 return d.toISOString().slice(0,10);
}
const normEmail = v => String(v || '').trim().toLowerCase();
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const int = (v, defaultNum = 0) => /^-?\d+$/.test(String(v)) ? Number(v) : defaultNum;
const positive = (v, max = 10000000) => Number.isSafeInteger(Number(v)) && Number(v) > 0 && Number(v) <= max;
const isLocal = req => ['localhost', '127.0.0.1'].includes(new URL(req.url).hostname);
// IP công khai do Cloudflare cung cấp ở edge; không lấy từ biểu mẫu người dùng.
// Chỉ lấy CF-Connecting-IPv6 khi CF-Connecting-IP nằm trong lớp E (IPv4 giả của Cloudflare).
// Không tin CF-Connecting-IPv6 nếu kết nối thông thường có IPv4/IPv6 thật.
const clientIP = req => {
 const observed=str(req.headers.get('CF-Connecting-IP') || (isLocal(req)?'local':'unknown'),60);
 const originalIPv6=str(req.headers.get('CF-Connecting-IPv6'),60);
 if (/^2(?:4[0-9]|5[0-5])\./.test(observed)
     && originalIPv6.includes(':') && /^[a-f0-9:]+$/i.test(originalIPv6))
   return originalIPv6;
 return observed;
};
// Địa chỉ IPv4 công khai từ bên ngoài: validate để không lưu dữ liệu rác.
// IPv4 do trình duyệt gửi lên KHÔNG được dùng làm chứng cứ duy nhất để xử lý gian lận.
function isPublicIPv4(value){
 const parts=String(value||'').split('.');
 if(parts.length!==4||parts.some(p=>!/^(0|[1-9][0-9]{0,2})$/.test(p)||Number(p)>255))return false;
 const [a,b]=parts.map(Number);
 return a>=1&&a<=223&&a!==10&&a!==127&&a!==0
  && !(a===100&&b>=64&&b<=127) && !(a===169&&b===254)
  && !(a===172&&b>=16&&b<=31) && !(a===192&&b===168)
  && !(a===192&&b===0) && !(a===192&&b===88) && !(a===198&&[18,19].includes(b))
  && !(a===198&&b===51) && !(a===203&&b===0)
  && !(a===192&&b===0);
}
// Nhóm IPv6 /64 dùng cảnh báo mạng chung, không dùng để kết luận danh tính.
function ipv6Network(ip) {
 const value=String(ip||'').toLowerCase();
 if(!value.includes(':')||value.includes('.')||!/^[0-9a-f:]+$/.test(value))return null;
 const halves=value.split('::');if(halves.length>2)return null;
 const left=halves[0]?halves[0].split(':'):[];
 const right=halves.length===2&&halves[1]?halves[1].split(':'):[];
 if(halves.length===2&&left.length+right.length>7)return null;
 const parts=halves.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
 if(parts.length!==8||parts.some(p=>!/^[0-9a-f]{1,4}$/.test(p)))return null;
 return parts.slice(0,4).map(p=>parseInt(p,16).toString(16)).join(':')+'::/64';
}
// Giữ riêng IPv4 thật và dải IPv6. IPv4 được trình duyệt gửi lên chỉ để đối chiếu.
function networkAlerts(realIpRecords, reportedRecords) {
 const grouped=new Map();
 const add=(key,type,source,account,device,realIp)=>{
  if(!key||!account)return;
  const mapKey=source+'|'+type+'|'+key;
  if(!grouped.has(mapKey))grouped.set(mapKey,{
   address:key,ip_type:type,source,accounts:new Set(),devices:new Set(),samples:new Set(),
   relatedIpv4:new Map()
  });
  const g=grouped.get(mapKey);
  g.accounts.add(account);
  if(device)g.devices.add(device);
  if(realIp)g.samples.add(realIp);
 };
 for(const r of realIpRecords){
   const type=String(r.ip).includes(':')?'IPv6 /64':'IPv4';
   const addr=type==='IPv4'?r.ip:ipv6Network(r.ip);
   add(addr,type,'cloudflare',r.user_id,r.device_code,r.ip);
 }
 for(const r of reportedRecords){
   if(!isPublicIPv4(r.detail))continue;
   // Báo cáo do trình duyệt cung cấp; không tự biến IPv6 thành IPv4.
   add(r.detail,'IPv4','browser',r.user_id,r.device_code,r.ip);
   // Liên kết theo cùng phiên ghi nhận IPv6 /64, không gán IP của
   // người khác trong nhóm hoặc xem đây là bằng chứng gian lận.
   const ipv6Group=ipv6Network(r.ip);
   const g=ipv6Group&&grouped.get('cloudflare|IPv6 /64|'+ipv6Group);
   if(g&&g.accounts.has(r.user_id)){
     if(!g.relatedIpv4.has(r.detail))g.relatedIpv4.set(r.detail,new Set());
     g.relatedIpv4.get(r.detail).add(r.user_id);
   }
 }
 return [...grouped.values()].filter(g=>g.accounts.size>=2).map(g=>({
   address:g.address,ip_type:g.ip_type,source:g.source,
   account_count:g.accounts.size,device_count:g.devices.size,
   severity:g.source==='cloudflare'&&g.accounts.size>=5&&g.devices.size>=2?'serious':'review',
   related_ipv4:[...g.relatedIpv4].map(([ip,accounts])=>({
    ip,account_count:accounts.size,source:'browser'
   })).sort((a,b)=>b.account_count-a.account_count||a.ip.localeCompare(b.ip)).slice(0,8),
   sample_ip:[...g.samples].slice(0,3)
 })).sort((a,b)=>(b.severity==='serious')-(a.severity==='serious')||b.account_count-a.account_count).slice(0,70);
}
// Hiển thị cả IPv4 chỉ có 1 tài khoản, thay vì chỉ hiện nhóm IP bị trùng.
function ipv4Inventory(realIpRecords,reportedRecords){
 const data=new Map();
 const add=(address,source,userId,createdAt)=>{
  if(!isPublicIPv4(address)||!userId)return;
  const key=source+'|'+address;
  if(!data.has(key))data.set(key,{ip:address,source,accounts:new Set(),last_seen:''});
  const group=data.get(key);
  group.accounts.add(userId);
  if(createdAt&&(!group.last_seen||createdAt>group.last_seen))group.last_seen=createdAt;
 };
 for(const r of realIpRecords){
   if(!String(r.ip||'').includes(':'))add(r.ip,'cloudflare',r.user_id,r.created_at);
 }
 for(const r of reportedRecords)add(r.detail,'browser',r.user_id,r.created_at);
 return [...data.values()].map(x=>({
  ip:x.ip,source:x.source,account_count:x.accounts.size,last_seen:x.last_seen
 })).sort((a,b)=>b.account_count-a.account_count||String(b.last_seen).localeCompare(String(a.last_seen))).slice(0,100);
}


// Anti-Fraud 2.0: chấm điểm từ dữ liệu D1 đã có, không dùng dịch vụ trả phí.
// Điểm chỉ là mức ưu tiên kiểm tra, không xác minh danh tính hay kết luận gian lận.
// Chỉ tín hiệu IP KHÔNG BAO GIỜ đủ để đạt mức nghiêm trọng.
function computeFraudProfiles(users,events,withdrawals,completions){
 const deviceGroups=new Map(),networkGroups=new Map(),paymentGroups=new Map();
 const accountEvents=new Map(),accountNetworks=new Map(),hourlyClaims=new Map();
 const addGroup=(map,key,userId)=>{
  if(!key||!userId)return;
  if(!map.has(key))map.set(key,new Set());
  map.get(key).add(userId);
 };
 const current=Date.now();
 for(const e of events){
  if(!e.user_id)continue;
  const stats=accountEvents.get(e.user_id)||{captcha:0,devices:new Set()};
  if(e.event_type==='captcha_wrong')stats.captcha++;
  // Quota denials (including passive listing and legitimate shared networks) are audit-only.
  accountEvents.set(e.user_id,stats);
  if(e.event_type!=='device_seen')continue;
  if(e.detail==='browser_id'&&e.device_code){
    addGroup(deviceGroups,e.device_code,e.user_id);
    stats.devices.add(e.device_code);
  }
  const ip=String(e.ip||'');
  const net=ip.includes(':')?ipv6Network(ip):(isPublicIPv4(ip)?ip:null);
  // Không chấm điểm từ IPv4 do trình duyệt tự báo, hoặc IP riêng/tài liệu.
  if(net){
    addGroup(networkGroups,net,e.user_id);
    if(!accountNetworks.has(e.user_id))accountNetworks.set(e.user_id,new Set());
    accountNetworks.get(e.user_id).add(net);
  }
 }
 for(const w of withdrawals){
  if(!w.user_id||!w.bank_account||!w.bank_name)continue;
  const dest=String(w.bank_name).trim().toLowerCase()+'|'+String(w.bank_account).replace(/\s/g,'');
  addGroup(paymentGroups,dest,w.user_id);
 }
 for(const c of completions){
  if(!c.user_id||!c.created_at)continue;
  const timestamp=Date.parse(String(c.created_at).replace(' ','T')+'Z');
  if(Number.isFinite(timestamp)&&timestamp<=current&&current-timestamp<=3600000)
    hourlyClaims.set(c.user_id,(hourlyClaims.get(c.user_id)||0)+1);
 }
 const groupMax=map=>{
  const totals=new Map();
  for(const members of map.values()){
    if(members.size<2)continue;
    for(const userId of members)totals.set(userId,Math.max(totals.get(userId)||0,members.size));
  }
  return totals;
 };
 const deviceMax=groupMax(deviceGroups),networkMax=groupMax(networkGroups),paymentMax=groupMax(paymentGroups);
 return users.filter(u=>u.role==='member').map(u=>{
  const activity=accountEvents.get(u.id)||{captcha:0,devices:new Set()};
  const reasons=[];
  let points=0,strongSignals=0;
  const add=(score,reason,strong=false)=>{
   points+=score;reasons.push(reason);
   if(strong)strongSignals++;
  };
  const receivers=paymentMax.get(u.id)||0;
  const devices=deviceMax.get(u.id)||0;
  const networks=networkMax.get(u.id)||0;
  const claims=hourlyClaims.get(u.id)||0;
  if(receivers>=2)add(45,`${receivers} tài khoản dùng chung kênh nhận tiền (cần xác minh chủ sở hữu)`,true);
  if(devices>=2)add(35,`${devices} tài khoản có cùng mã trình duyệt (mã có thể bị thay đổi)`,true);
  // A quota denial alone is not evidence of abuse; do not use it to score payouts.
  if(claims>=12)add(15,`${claims} lần gửi nhiệm vụ trong một giờ`);
  if(activity.captcha>=5)add(10,`${activity.captcha} lần trả lời CAPTCHA sai trong 14 ngày`);
  if(networks>=3)add(10,`${networks} tài khoản cùng IP/dải IPv6 (không chứng minh gian lận)`);
  const ipCount=accountNetworks.get(u.id)?.size||0;
  if(ipCount>=5)add(5,`${ipCount} mạng IP khác nhau trong 14 ngày (có thể do đổi mạng)`);
  const score=Math.min(100,points);
  const level=score>=65&&strongSignals>0&&reasons.length>=2?'serious':score>=25?'review':'low';
  return {user_id:u.id,name:u.name,email:u.email,status:u.status,
   score,level,reasons,signals:reasons.length,
   payout_shared_accounts:receivers,device_shared_accounts:devices,
   network_shared_accounts:networks,claims_last_hour:claims};
 }).sort((a,b)=>b.score-a.score||a.email.localeCompare(b.email));
}
// Tập hợp quan hệ từ các phiên truy cập đã được máy chủ ghi nhận.
// Mã trình duyệt là giá trị có thể bị xóa/giả mạo, KHÔNG phải mã IMEI.
// IP giống nhau, nhất là IPv6 /64, chỉ phản ánh chung đường mạng.
function buildFraudConnections(rows){
 const byAccount=new Map(),byNetwork=new Map(),byBrowser=new Map();
 const acct=(r)=>{
  if(!byAccount.has(r.user_id))byAccount.set(r.user_id,{
   id:r.user_id,name:r.name||'',email:r.email||'',networks:new Set(),browsers:new Set()
  });
  return byAccount.get(r.user_id);
 };
 const group=(map,key,type)=>{
  if(!map.has(key))map.set(key,{
   value:key,type,accounts:new Set(),browsers:new Set(),networks:new Set(),last_seen:''
  });
  return map.get(key);
 };
 for(const r of rows){
  if(!r.user_id)continue;
  const account=acct(r),rawIp=String(r.ip||'');
  const net=rawIp.includes(':')?ipv6Network(rawIp):isPublicIPv4(rawIp)?rawIp:null;
  const browser=r.detail==='browser_id'&&/^[0-9A-F]{16}$/i.test(String(r.device_code||''))?
    String(r.device_code).toUpperCase():'';
  let networkGroup=null;
  if(net){
   const type=rawIp.includes(':')?'IPv6 /64':'IPv4';
   networkGroup=group(byNetwork,net,type);
   networkGroup.accounts.add(r.user_id);
   account.networks.add(net);
   if(browser)networkGroup.browsers.add(browser);
   if(r.created_at&&r.created_at>networkGroup.last_seen)networkGroup.last_seen=r.created_at;
  }
  if(browser){
   const g=group(byBrowser,browser,'browser');
   g.accounts.add(r.user_id);
   account.browsers.add(browser);
   if(net)g.networks.add(net);
   if(r.created_at&&r.created_at>g.last_seen)g.last_seen=r.created_at;
  }
 }
 const related=(set,own)=>[...set].filter(id=>id!==own).map(id=>{
  const a=byAccount.get(id);
  return {user_id:id,name:a?.name||'',email:a?.email||''};
 });
 const networkList=[...byNetwork.values()].map(g=>({
  address:g.value,ip_type:g.type,account_count:g.accounts.size,
  device_count:g.browsers.size,last_seen:g.last_seen,
  severity:g.accounts.size>=5&&g.browsers.size>=2?'serious':'review',
  accounts:[...g.accounts].slice(0,15).map(id=>({
   user_id:id,name:byAccount.get(id)?.name||'',email:byAccount.get(id)?.email||''
  }))
 })).sort((a,b)=>b.device_count-a.device_count||b.account_count-a.account_count);
 const browserList=[...byBrowser.values()].map(g=>({
  device_code:g.value,account_count:g.accounts.size,network_count:g.networks.size,
  networks:[...g.networks].slice(0,8),last_seen:g.last_seen,
  severity:g.accounts.size>=5?'serious':'review',
  accounts:[...g.accounts].slice(0,15).map(id=>({
   user_id:id,name:byAccount.get(id)?.name||'',email:byAccount.get(id)?.email||''
  }))
 })).sort((a,b)=>b.account_count-a.account_count||b.network_count-a.network_count);
 const accounts={};
 for(const a of byAccount.values()){
  const networks=[...a.networks].map(key=>byNetwork.get(key)).filter(Boolean);
  const browsers=[...a.browsers].map(key=>byBrowser.get(key)).filter(Boolean);
  const sameBrowser=new Set(),sameIP=new Set(),matches=new Map();
  const remember=(people,why)=>{
   for(const person of people){
    if(!matches.has(person.user_id))matches.set(person.user_id,{...person,reasons:[]});
    if(!matches.get(person.user_id).reasons.includes(why))matches.get(person.user_id).reasons.push(why);
   }
  };
  for(const g of networks){const people=related(g.accounts,a.id);
   people.forEach(x=>sameIP.add(x.user_id));
   if(people.length)remember(people,'Chung IP/dải mạng');
  }
  for(const g of browsers){const people=related(g.accounts,a.id);
   people.forEach(x=>sameBrowser.add(x.user_id));
   if(people.length)remember(people,'Chung mã trình duyệt');
  }
  accounts[a.id]={
   ip_count:a.networks.size,device_count:a.browsers.size,
   shared_ip_accounts:sameIP.size,shared_device_accounts:sameBrowser.size,
   max_devices_same_ip:networks.reduce((max,g)=>Math.max(max,g.browsers.size),0),
   networks:networks.map(g=>({
    address:g.value,ip_type:g.type,account_count:g.accounts.size,
    device_count:g.browsers.size,other_accounts:related(g.accounts,a.id).slice(0,10)
   })).sort((x,y)=>y.device_count-x.device_count||y.account_count-x.account_count).slice(0,12),
   browsers:browsers.map(g=>({
    device_code:g.value,account_count:g.accounts.size,network_count:g.networks.size,
    other_accounts:related(g.accounts,a.id).slice(0,10)
   })).sort((x,y)=>y.account_count-x.account_count).slice(0,12),
   related_accounts:[...matches.values()].sort((x,y)=>y.reasons.length-x.reasons.length)
    .slice(0,20)
  };
 }
 return {
  by_account:accounts,
  shared_networks:networkList.filter(x=>x.account_count>=2||x.device_count>=2).slice(0,80),
  shared_browsers:browserList.filter(x=>x.account_count>=2).slice(0,80),
  observed_accounts:byAccount.size,
  sampled_events:rows.length
 };
}
async function loadFraudConnections(env){
 const rows=await env.DB.prepare(`SELECT r.user_id,r.ip,r.device_code,r.detail,r.created_at,
     u.name,u.email FROM risk_events r JOIN users u ON u.id=r.user_id
    WHERE r.event_type='device_seen' AND r.user_id IS NOT NULL
      AND r.created_at>=datetime('now','-30 days')
    ORDER BY r.created_at DESC LIMIT 5000`).all();
 return buildFraudConnections(rows.results);
}

// Anti-Fraud 3.0: advisory relationships from recorded Link attempts, not hardware IDs.
function buildLinkBrowserHistory(rows,limit=5000){
 const truncated=rows.length>limit,accounts=new Map(),browsers=new Map();
 for(const r of rows.slice(0,limit)){
  const code=String(r.device_code||'').toUpperCase();
  if(!r.user_id||!/^[0-9A-F]{16}$/.test(code))continue;
  let a=accounts.get(r.user_id);
  if(!a){a={user_id:r.user_id,name:r.name||'',email:r.email||'',codes:new Set(),last_seen:r.created_at};accounts.set(r.user_id,a);}
  a.codes.add(code);
  if(r.created_at>a.last_seen)a.last_seen=r.created_at;
  let b=browsers.get(code);
  if(!b){b={device_code:code,accounts:new Map(),last_seen:r.created_at};browsers.set(code,b);}
  b.accounts.set(r.user_id,{user_id:r.user_id,name:r.name||'',email:r.email||''});
  if(r.created_at>b.last_seen)b.last_seen=r.created_at;
 }
 const changes=[...accounts.values()].filter(a=>a.codes.size>=3).map(a=>({
  user_id:a.user_id,name:a.name,email:a.email,code_count:a.codes.size,codes:[...a.codes].slice(0,10),last_seen:a.last_seen
 })).sort((a,b)=>b.code_count-a.code_count||String(b.last_seen).localeCompare(String(a.last_seen)));
 const shared=[...browsers.values()].filter(b=>b.accounts.size>=2).map(b=>({
  device_code:b.device_code,account_count:b.accounts.size,accounts:[...b.accounts.values()].slice(0,15),last_seen:b.last_seen
 })).sort((a,b)=>b.account_count-a.account_count||String(b.last_seen).localeCompare(String(a.last_seen)));
 return {window_hours:24,sampled_attempts:Math.min(rows.length,limit),truncated,
  observed_accounts:accounts.size,changed_accounts:changes.length,shared_codes:shared.length,
  changes:changes.slice(0,50),shared:shared.slice(0,50)};
}
async function loadLinkBrowserHistory(env){
 const rows=await env.DB.prepare(`SELECT a.user_id,a.device_code,a.created_at,u.name,u.email
  FROM task_attempts a JOIN tasks t ON t.id=a.task_id JOIN users u ON u.id=a.user_id
  WHERE t.category='link' AND u.role='member' AND a.created_at>=datetime('now','-24 hours')
  AND a.device_code IS NOT NULL AND a.device_code<>''
  ORDER BY a.created_at DESC,a.id DESC LIMIT 5001`).all();
 return buildLinkBrowserHistory(rows.results);
}

async function loadFraudProfiles(env,targetId=null){
 // Các giới hạn bảo vệ D1 Free: không quét toàn bộ lịch sử của site.
 // Khi chấm điểm cho một yêu cầu rút, luôn nạp đúng tài khoản đích dù cũ.
 const [users,events,withdrawals,completions,selected]=await Promise.all([
  env.DB.prepare("SELECT id,name,email,role,status FROM users WHERE role='member' ORDER BY created_at DESC LIMIT 1000").all(),
  env.DB.prepare("SELECT id,user_id,event_type,detail,ip,device_code FROM risk_events WHERE user_id IS NOT NULL AND created_at>=datetime('now','-14 days') ORDER BY created_at DESC LIMIT 5000").all(),
  env.DB.prepare("SELECT id,user_id,bank_name,bank_account FROM withdrawals WHERE status IN ('pending','paid') AND created_at>=datetime('now','-90 days') ORDER BY created_at DESC LIMIT 3000").all(),
  env.DB.prepare("SELECT id,user_id,created_at FROM task_completions WHERE created_at>=datetime('now','-1 hour') ORDER BY created_at DESC LIMIT 2000").all(),
  targetId?env.DB.prepare("SELECT id,name,email,role,status FROM users WHERE id=?").bind(targetId).first():Promise.resolve(null)
 ]);
 const members=users.results;
 if(selected&&!members.some(u=>u.id===selected.id))members.push(selected);
 if(targetId){
  const [ownEvents,relatedEvents,ownPayments,relatedPayments,ownClaims]=await Promise.all([
   env.DB.prepare("SELECT id,user_id,event_type,detail,ip,device_code FROM risk_events WHERE user_id=? AND created_at>=datetime('now','-14 days') ORDER BY created_at DESC LIMIT 5000").bind(targetId).all(),
   env.DB.prepare(`SELECT id,user_id,event_type,detail,ip,device_code FROM risk_events WHERE user_id<>? AND event_type='device_seen' AND detail='browser_id' AND created_at>=datetime('now','-14 days') AND device_code IN (SELECT device_code FROM risk_events WHERE user_id=? AND event_type='device_seen' AND detail='browser_id' AND created_at>=datetime('now','-14 days')) ORDER BY created_at DESC LIMIT 5000`).bind(targetId,targetId).all(),
   env.DB.prepare("SELECT id,user_id,bank_name,bank_account FROM withdrawals WHERE user_id=? AND status IN ('pending','paid') AND created_at>=datetime('now','-90 days') ORDER BY created_at DESC LIMIT 3000").bind(targetId).all(),
   env.DB.prepare(`SELECT w.id,w.user_id,w.bank_name,w.bank_account FROM withdrawals w WHERE w.user_id<>? AND w.status IN ('pending','paid') AND w.created_at>=datetime('now','-90 days') AND EXISTS(SELECT 1 FROM withdrawals x WHERE x.user_id=? AND x.status IN ('pending','paid') AND x.created_at>=datetime('now','-90 days') AND lower(trim(x.bank_name))=lower(trim(w.bank_name)) AND replace(x.bank_account,' ','')=replace(w.bank_account,' ','')) ORDER BY w.created_at DESC LIMIT 3000`).bind(targetId,targetId).all(),
   env.DB.prepare("SELECT id,user_id,created_at FROM task_completions WHERE user_id=? AND created_at>=datetime('now','-1 hour') ORDER BY created_at DESC LIMIT 2000").bind(targetId).all()
  ]);
  const merge=(...lists)=>[...new Map(lists.flat().map(row=>[row.id,row])).values()];
  return computeFraudProfiles(members,merge(events.results,ownEvents.results,relatedEvents.results),merge(withdrawals.results,ownPayments.results,relatedPayments.results),merge(completions.results,ownClaims.results));
 }
 return computeFraudProfiles(members,events.results,withdrawals.results,completions.results);
}

// Priority review is not a confirmed fraud verdict. Only exact intersections of
// browser and payout groups qualify; IP, CAPTCHA errors and quota denials alone never qualify.
function buildPriorityFraudGroups(users,events,withdrawals){
 const members=new Map(users.filter(u=>u.role==='member').map(u=>[u.id,u]));
 const payoutByUser=new Map(), browserGroups=new Map();
 for(const w of withdrawals){
  if(!members.has(w.user_id)||!w.bank_name||!w.bank_account)continue;
  const bank=String(w.bank_name).trim().toLowerCase(),account=String(w.bank_account).replace(/\s/g,'').toLowerCase();
  if(!bank||!account)continue;
  if(!payoutByUser.has(w.user_id))payoutByUser.set(w.user_id,new Set());
  payoutByUser.get(w.user_id).add(JSON.stringify([bank,account]));
 }
 for(const e of events){
  if(!members.has(e.user_id)||e.event_type!=='device_seen'||e.detail!=='browser_id'||!/^[0-9a-f]{16}$/i.test(String(e.device_code||'')))continue;
  const code=e.device_code.toLowerCase();
  if(!browserGroups.has(code))browserGroups.set(code,new Set());
  browserGroups.get(code).add(e.user_id);
 }
 const groups=new Map();
 for(const [code,ids] of browserGroups){
  if(ids.size<2)continue;
  const intersections=new Map();
  for(const uid of ids)for(const dest of payoutByUser.get(uid)||[]){
   if(!intersections.has(dest))intersections.set(dest,[]);
   intersections.get(dest).push(uid);
  }
  for(const [dest,ids] of intersections){
   if(ids.length<2)continue;
   ids.sort();
   const key=JSON.stringify(ids);
   if(!groups.has(key))groups.set(key,{ids,shared_browsers:new Set(),shared_payouts:new Set()});
   groups.get(key).shared_browsers.add(code);groups.get(key).shared_payouts.add(dest);
  }
 }
 return [...groups.values()].filter(g=>g.ids.some(uid=>members.get(uid).status==='active')).map(g=>({
  accounts:g.ids.map(uid=>{const u=members.get(uid);return {user_id:uid,name:u.name,email:u.email,status:u.status};}),
  browser_count:g.shared_browsers.size,payout_count:g.shared_payouts.size
 })).sort((a,b)=>b.accounts.length-a.accounts.length||a.accounts[0].user_id.localeCompare(b.accounts[0].user_id));
}
async function loadPriorityFraudGroups(env){
 const [users,events,withdrawals]=await Promise.all([
  env.DB.prepare("SELECT id,name,email,role,status FROM users WHERE role='member' ORDER BY created_at DESC LIMIT 1001").all(),
  env.DB.prepare("SELECT user_id,event_type,detail,device_code FROM risk_events WHERE event_type='device_seen' AND detail='browser_id' AND user_id IS NOT NULL AND created_at>=datetime('now','-14 days') ORDER BY created_at DESC LIMIT 5001").all(),
  env.DB.prepare("SELECT user_id,bank_name,bank_account FROM withdrawals WHERE status IN ('pending','paid') AND created_at>=datetime('now','-90 days') ORDER BY created_at DESC LIMIT 3001").all()
 ]);
 const groups=buildPriorityFraudGroups(users.results.slice(0,1000),events.results.slice(0,5000),withdrawals.results.slice(0,3000));
 const ids=[...new Set(groups.flatMap(g=>g.accounts.filter(a=>a.status==='active').map(a=>a.user_id)))].sort();
 const signature=await hash(JSON.stringify(groups.map(g=>g.accounts.map(a=>[a.user_id,a.status])).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))));
 return {groups:groups.slice(0,50),count:groups.length,active_accounts:ids.length,signature:signature.slice(0,24),limited:users.results.length>1000||events.results.length>5000||withdrawals.results.length>3000||groups.length>50,audit_only:true};
}

const browserDeviceId = req => {
 const value=str(req.headers.get('X-TL-Device'),80);
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():'';
};
const maskedAccount = value => {
 const digits=str(value,40).replace(/\D/g,'');
 return digits.length>=6?digits.slice(0,2)+'******'+digits.slice(-2):'••••';
};
const bytesToHex = a => [...new Uint8Array(a)].map(v => v.toString(16).padStart(2, '0')).join('');
const hexToBytes = hex => new Uint8Array(hex.match(/../g).map(v => parseInt(v, 16)));
const hash = async data => bytesToHex(await crypto.subtle.digest('SHA-256', encoder.encode(data)));
const newToken = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
async function passwordDigest(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  return bytesToHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(salt), iterations: PBKDF2_ROUNDS, hash: 'SHA-256' }, key, 256));
}
async function checkPassword(password, user) {
  const actual = await passwordDigest(password, user.password_salt);
  // Không dừng ở ký tự khác nhau đầu tiên.
  const a = hexToBytes(actual), b = hexToBytes(user.password_hash);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}
async function deviceCode(req, env) {
 // Mã giả danh theo trình duyệt (không phải IMEI), có thể bị người dùng đổi hoặc xóa.
 const stable=browserDeviceId(req);
 const seed=stable?'browser:'+stable:'temporary:'+clientIP(req)+'|'+str(req.headers.get('user-agent'),300);
 return (await hash((env.DEVICE_SALT || 'local-only')+'|'+seed)).slice(0,16).toUpperCase();
}
async function readBody(req, limit = 12000) {
  const size = Number(req.headers.get('content-length') || 0);
  if (size > limit) fail(413, 'Dữ liệu quá lớn.');
  const raw = await req.text();
  if (raw.length > limit) fail(413, 'Dữ liệu quá lớn.');
  try { return JSON.parse(raw || '{}'); }
  catch { fail(400, 'Dữ liệu JSON không hợp lệ.'); }
}

const APP_PHOTO_PREFIX = 'APP_PHOTO_V1|';
const APP_LOGO_PREFIX = 'app_logo:';
const APP_CONFIRM_PREFIX='app_confirmation_mode:';
async function appSimpleConfirmation(env,task){if(task.category!=='app')return false;const r=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(APP_CONFIRM_PREFIX+task.id).first();return r?.value==='simple';}
const validAppLogo = value => typeof value === 'string' && (value === '' || (/^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length <= 24000));
const COLOR_SORT_NO_PHOTO = 'COLOR_SORT_NO_PHOTO_V1';
async function isColorSortReferralTask(env, task) {
  if (task.category !== 'app' || !/color\s*sort/i.test(String(task.title || ''))) return false;
  const setting = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('app_referral_code:' + task.id).first();
  return setting?.value === '11493356';
}
const PROOF_REMOVED_MARKER = 'EVIDENCE_REMOVED_V1';
const ADMIN_REVIEW_CLEARED = 'ADMIN_REVIEW_CLEARED_V1';
const REVIEW_CATEGORY_SQL = "CASE WHEN t.category='other' AND EXISTS(SELECT 1 FROM settings gs WHERE gs.key='gmail_task:'||t.id AND gs.value='1') THEN 'gmail' WHEN t.category='app' OR (t.category='other' AND EXISTS (SELECT 1 FROM settings ss WHERE ss.key='app_referral_code:'||t.id AND ss.value<>'')) THEN 'app' ELSE t.category END";
const APP_PHOTO_MAX_BYTES = 180000;
// Ảnh do trình duyệt thu nhỏ, lưu trong D1 với mức dung lượng nhỏ;
// không cần R2, chỉ Admin mới có đường dẫn đọc ảnh.
function appPhotoEvidence(noteInput, dataUri) {
  const note = str(noteInput, 200);
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUri || ''));
  if (!match || match[1].length > 240010)
    fail(400, 'Cần chọn ảnh bằng chứng JPG hợp lệ, dung lượng dưới 180 KB sau khi nén.');
  let bytes;
  try { bytes = atob(match[1]); }
  catch { fail(400, 'Dữ liệu ảnh không hợp lệ.'); }
  if (bytes.length < 1000 || bytes.length > APP_PHOTO_MAX_BYTES ||
      bytes.charCodeAt(0) !== 255 || bytes.charCodeAt(1) !== 216 || bytes.charCodeAt(2) !== 255)
    fail(400, 'Ảnh bằng chứng JPG không hợp lệ hoặc vượt 180 KB.');
  return APP_PHOTO_PREFIX + encodeURIComponent(note) + '|' + match[1];
}
function readAppPhoto(evidence) {
  if (typeof evidence !== 'string' || !evidence.startsWith(APP_PHOTO_PREFIX)) return null;
  const separator = evidence.indexOf('|', APP_PHOTO_PREFIX.length);
  if (separator < 0) return null;
  return { note: decodeURIComponent(evidence.slice(APP_PHOTO_PREFIX.length, separator)),
    base64: evidence.slice(separator + 1) };
}

function requireSameOrigin(req) {
  const origin = req.headers.get('Origin');
  if (origin !== new URL(req.url).origin) fail(403, 'Yêu cầu sai nguồn gốc.');
  if (req.headers.get('X-Tram-Lua') !== '1') fail(403, 'Thiếu xác thực yêu cầu.');
  if (req.headers.get('Content-Type')?.split(';')[0]?.trim() !== 'application/json') fail(415, 'Yêu cầu JSON.');
}
function cookies(req) {
  const out = {};
  for (const pair of (req.headers.get('Cookie') || '').split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}
function sessionCookie(req, token, maxAge = SESSION_MS / 1000) {
  const name = isLocal(req) ? 'kl_session' : '__Host-kl_session';
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; ${isLocal(req) ? '' : 'Secure; '}Max-Age=${maxAge}`;
}
async function userSession(req, env) {
  const token = cookies(req)['__Host-kl_session'] || cookies(req).kl_session;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return env.DB.prepare(`SELECT u.id,u.email,u.name,u.role,u.status,u.referral_code,u.referred_by,u.created_at
   FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).bind(await hash(token), now()).first();
}
async function auth(req, env, role = null) {
  const user = await userSession(req, env);
  if (!user) fail(401, 'Bạn cần đăng nhập.');
  if (user.status !== 'active') fail(403, 'Tài khoản đã bị tạm khóa.');
  if (role && user.role !== role) fail(403, 'Chỉ quản trị viên được dùng chức năng này.');
  return user;
}
// Thông tin tài khoản bị khóa chỉ dành cho phiên của chính thành viên hoặc
// người đã nhập đúng mật khẩu. Việc khóa không tự hủy các khoản Lúa đã ghi.
async function suspendedInfo(env, userId) {
 const [reason,holdType,rows,count]=await Promise.all([
   env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('account_hold:'+userId).first(),
   env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('account_hold_type:'+userId).first(),
   env.DB.prepare('SELECT id,amount,vnd_amount,status,admin_note,created_at FROM withdrawals WHERE user_id=? ORDER BY created_at DESC LIMIT 5').bind(userId).all(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM withdrawals WHERE user_id=? AND status='pending'").bind(userId).first()
 ]);
 const withdrawals=rows.results.map(row=>{
   const w=presentWithdrawal(row);
   return {id:w.id,amount:w.amount,vnd_amount:w.vnd_amount,status:w.status,
    admin_note:w.admin_note,created_at:w.created_at};
 });
 return {account_status:'suspended',
   suspension_type:holdType?.value==='confirmed'?'confirmed':'review',
   reason:reason?.value||'Tài khoản cần được xác minh thêm.',
   pending_withdrawals:count?.n||0,
   withdrawals};
}
async function createSession(req, env, userId) {
  const token = newToken();
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .bind(await hash(token), userId, now() + SESSION_MS).run();
  return sessionCookie(req, token);
}
// Accept only Telegram public usernames or invite URLs; no redirects or credentials.
function telegramGroupUrl(raw){
 if(typeof raw!=='string'||raw.trim().length>300)return '';
 const value=raw.trim();
 return /^https:\/\/t\.me\/(?:\+[A-Za-z0-9_-]{5,200}|joinchat\/[A-Za-z0-9_-]{5,200}|[A-Za-z][A-Za-z0-9_]{3,31})\/?$/.test(value)?value.replace(/\/$/,''):'';
}
function announcementPopup(settings,day=vnDay()){
 const s=settings;
 if(s.announcement_popup_enabled!=='1'||!s.announcement.trim()||(s.announcement_popup_start&&day<s.announcement_popup_start)||(s.announcement_popup_end&&day>s.announcement_popup_end))return null;
 return {title:s.announcement_popup_title,body:s.announcement,tone:s.announcement_popup_tone,share:s.announcement_popup_share==='1',shareLabel:s.announcement_popup_share_label,ack:s.announcement_popup_ack,frequency:s.announcement_popup_frequency,revision:s.announcement_popup_revision||'legacy',day};
}
function telegramCommunity(settings){
 return settings.telegram_group_enabled==='1'?telegramGroupUrl(settings.telegram_group_url):'';
}
async function getSettings(env) {
  const keys=Object.keys(DEFAULTS);
  const rows=await env.DB.prepare('SELECT key,value FROM settings WHERE key IN ('+keys.map(()=>'?').join(',')+')').bind(...keys).all();
  // Legacy total caps are retired, including values saved before this update.
  const settings={...DEFAULTS,...Object.fromEntries(rows.results.map(r=>[r.key,r.value])),quota_link_tasks_ip_24h:'0',quota_link_tasks_device_24h:'0'};
  // Tên cũ trong D1 đang chạy được hiển thị theo thương hiệu mới, không xóa cấu hình khác.
  if(settings.site_name==='Trạm Lúa')settings.site_name='Trạm Có Lúa';
  // Preserve explicit disabled setting; legacy values >1 now mean one account per browser.
  settings.quota_device_accounts_daily=settings.quota_device_accounts_daily==='0'?'0':'1';
  // Per-task repetition remains enforced; no aggregate daily account cap.
  settings.quota_user_tasks_daily='0';
  return settings;
}
async function wallet(env, userId) {
  const v = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM wallet_entries WHERE user_id=?').bind(userId).first();
  return v?.balance || 0;
}
async function event(env, req, type, userId = null, detail = '') {
  await env.DB.prepare('INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) VALUES(?,?,?,?,?,?)')
    .bind(id(), userId, type, str(detail, 500), clientIP(req), await deviceCode(req, env)).run();
}
// Account-bound request budgets are atomic across Workers, including rejected calls.
async function takeLinkBudget(env,req,userId,kind){
 const policy=kind==='answer'?{limit:20,ms:5*60000}:{limit:60,ms:15*60000};
 const at=now(),key='af4_budget:'+kind+':'+userId;
 const write=await env.DB.prepare(`INSERT INTO settings(key,value) VALUES(?,json_object('n',1,'until',?))
 ON CONFLICT(key) DO UPDATE SET value=CASE WHEN CAST(json_extract(settings.value,'$.until') AS INTEGER)<=?
 THEN excluded.value ELSE json_set(settings.value,'$.n',CAST(json_extract(settings.value,'$.n') AS INTEGER)+1) END
 WHERE CAST(json_extract(settings.value,'$.until') AS INTEGER)<=? OR CAST(json_extract(settings.value,'$.n') AS INTEGER)<?`).bind(key,at+policy.ms,at,at,policy.limit).run();
 if(!write.meta?.changes){
  await env.DB.prepare(`INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code)
    SELECT ?,?,'link_request_limited',?,?,? WHERE NOT EXISTS (SELECT 1 FROM risk_events WHERE user_id=? AND event_type='link_request_limited' AND detail=? AND created_at>=datetime('now','-15 minutes'))`)
    .bind(id(),userId,kind,clientIP(req),await deviceCode(req,env),userId,kind).run().catch(()=>{});
  fail(429,'Bạn thao tác quá nhiều lần. Vui lòng thử lại sau. Lượt đã ghi nhận vẫn được giữ.');
 }
}
// Risk triage: server-recorded activity is independent of optional client signals.
// No client-only flag, common IP, or single behavioral signal automatically blocks an account.
async function linkRiskAssessment(env,userId,advisory=false,attemptId=''){
 const [attempts,events,sessionSignal]=await Promise.all([
  env.DB.prepare(`SELECT COUNT(DISTINCT CASE WHEN created_at>=datetime('now','-1 day') THEN device_code END) AS devices,
    COALESCE(SUM(CASE WHEN available_at<0 AND -available_at>=? AND -available_at<=? THEN 1 ELSE 0 END),0) AS returns
    FROM task_attempts WHERE user_id=? AND (created_at>=datetime('now','-1 day') OR (available_at<0 AND -available_at>=?))`).bind(now()-15*60000,now(),userId,now()-15*60000).first(),
  env.DB.prepare(`SELECT COALESCE(SUM(event_type='captcha_wrong'),0) AS wrong,
    COALESCE(MAX(event_type='link_preflight_observation'),0) AS advisory,
    COALESCE(MAX(event_type='link_request_limited' AND detail='answer'),0) AS limited
    FROM risk_events WHERE user_id=? AND created_at>=datetime('now','-15 minutes')
      AND event_type IN ('captcha_wrong','link_preflight_observation','link_request_limited')`).bind(userId).first(),
  attemptId?env.DB.prepare("SELECT id FROM risk_events WHERE user_id=? AND event_type='af4_attempt_observation' AND detail=? LIMIT 1").bind(userId,'attempt:'+attemptId).first():Promise.resolve(null)
 ]);
 const reasons=[];
 if(Number(attempts?.devices)>=3)reasons.push('Nhiều mã trình duyệt trong lịch sử nhiệm vụ');
 // Only recorded Link returns count, not repeated starts before returning.
 if(Number(attempts?.returns)>=12)reasons.push('Nhiều lượt quay về Link trong thời gian ngắn');
 if(Number(events?.wrong)>=5)reasons.push('Nhiều phép tính sai trong thời gian ngắn');
 // Answer rate limits overlap CAPTCHA signals; legacy start limits are audit-only.
 if(Number(events?.limited)&&!reasons.length)reasons.push('Yêu cầu vượt giới hạn');
 const independent=reasons.length;
 if(advisory||sessionSignal||Number(events?.advisory))reasons.push('Dấu hiệu trình duyệt hoặc mạng cần kiểm tra');
 return {hold:independent>=2||(independent>=1&&reasons.length>independent),reasons};
}
async function safeLinkRiskAssessment(env,userId,advisory=false,attemptId=''){
 try{return await linkRiskAssessment(env,userId,advisory,attemptId);}
 catch{return {hold:true,reasons:['Chưa kiểm tra được dữ liệu rủi ro']};}
}
// Opt-in additional challenge on risky NEW Link issuance only. No third-party
// script or verification request is used when the feature is disabled.
async function requireRiskChallenge(env,req,userId,taskId,body){
 if(env.AF4_TURNSTILE_ENABLED!=='1')return;
 const risk=await safeLinkRiskAssessment(env,userId,linkObservationTags(req,null).tags.length>0);
 if(!risk.hold)return;
 const siteKey=str(env.AF4_TURNSTILE_SITE_KEY,200),secret=str(env.AF4_TURNSTILE_SECRET_KEY,300);
 if(!siteKey||!secret)fail(503,'Chưa thể xác minh bảo mật. Vui lòng thử lại sau.');
 const context=(await hash('af4:'+userId+':'+taskId+':'+await deviceCode(req,env))).slice(0,40);
 const token=typeof body.turnstile_token==='string'?body.turnstile_token.trim():'';
 const extra={challenge_required:true,challenge_site_key:siteKey,challenge_context:context};
 if(!token||token.length>2048)fail(403,'Vui lòng xác minh bảo mật trước khi mở nhiệm vụ.',extra);
 const tokenKey='af4_turnstile_used:'+await hash(token);
 if(await env.DB.prepare('SELECT key FROM settings WHERE key=?').bind(tokenKey).first())fail(403,'Xác minh đã được sử dụng. Vui lòng thử lại.',extra);
 let timer,result;
 try{
  const controller=new AbortController();timer=setTimeout(()=>controller.abort(),5000);
  const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token,remoteip:clientIP(req)})});
  if(response.ok)result=await response.json();
 }catch{}finally{clearTimeout(timer);}
 if(result?.success!==true||result.hostname!==new URL(req.url).hostname||result.action!=='link_start'||result.cdata!==context)
  fail(403,'Chưa xác minh được bảo mật. Vui lòng thử lại.',extra);
 // Local uniqueness closes concurrent token reuse independently of Siteverify propagation.
 const consumed=await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').bind(tokenKey,String(now()+86400000)).run();
 if(!consumed.meta?.changes)fail(403,'Xác minh đã được sử dụng. Vui lòng thử lại.',extra);
 await event(env,req,'af4_challenge_verified',userId,taskId).catch(()=>{});
}
const linkRiskEvidence=risk=>risk.hold?' [LINK_RISK_HOLD_V1] Cần đối soát: '+risk.reasons.join('; ')+'.':'';
// Audit thiết bị chỉ là mô tả User-Agent để Admin đối chiếu, không phải định danh cứng.
// Ghi nhật ký vào risk_events đang có: không cần migration, không ảnh hưởng Lúa.
// Anti-Fraud 3.0: coarse advisory observations, never authorization or reward evidence.
function linkObservationTags(req,check){
 const reported=req.headers.get('X-TL-Link-Signals')||'';
 // Client data is untrusted. Missing or malformed values must remain unknown.
 const valid=/^[01?]{3}$/.test(reported);
 const tags=[];
 if(valid&&reported[0]==='1')tags.push('automation_reported');
 if(valid&&reported[1]==='1')tags.push('emulator_reported');
 if(valid&&reported[2]==='1')tags.push('graphics_reported');
 const ua=req.headers.get('user-agent')||'';
 if(/\b(?:bluestacks|noxplayer|ldplayer|mumuplayer|genymotion|android sdk built for x86|sdk_gphone|goldfish|ranchu)\b/i.test(ua))tags.push('emulator_ua');
 if(check?.hosting==='hosting')tags.push('hosting');
 return {tags,coverage:valid?'reported':'unknown',result:tags.length?'signal':reported==='000'&&Boolean(ua.trim())?'no_signal':'unknown',hosting:check?.hosting==='not_detected'?'not_detected':check?.hosting==='hosting'?'hosting':'unknown'};
}
// Aggregate only; do not fill the risk event log with normal traffic.
// One atomic upsert per recorded check, independent of reward and alert deduplication.
const LINK_PREFLIGHT_STATS_PREFIX='link_preflight_stats:';
async function countLinkPreflight(env,result,at=now()){
 const key=LINK_PREFLIGHT_STATS_PREFIX+vnDay(at)+':'+result;
 await env.DB.prepare(`INSERT INTO settings(key,value) VALUES(?,json_object('count',1,'last_at',?))
 ON CONFLICT(key) DO UPDATE SET value=json_object(
 'count',CAST(json_extract(settings.value,'$.count') AS INTEGER)+1,
 'last_at',MAX(CAST(json_extract(settings.value,'$.last_at') AS INTEGER),CAST(json_extract(excluded.value,'$.last_at') AS INTEGER)))`)
 .bind(key,at).run();
}
async function loadLinkPreflightStats(env){
 const day=vnDay(),prefix=LINK_PREFLIGHT_STATS_PREFIX+day+':';
 const rows=await env.DB.prepare('SELECT key,value FROM settings WHERE key IN (?,?,?)').bind(prefix+'signal',prefix+'no_signal',prefix+'unknown').all();
 const out={day,total:0,signal:0,no_signal:0,unknown:0,last_at:null};
 for(const row of rows.results){
  const kind=row.key.slice(prefix.length),v=JSON.parse(row.value);
  if(!['signal','no_signal','unknown'].includes(kind)||!Number.isSafeInteger(v.count)||v.count<1||!Number.isFinite(v.last_at))throw Error('Invalid preflight statistics');
  out[kind]=v.count;out.total+=v.count;out.last_at=Math.max(out.last_at||0,v.last_at);
 }
 return out;
}
async function recordLinkObservation(env,req,userId,taskId,check){
 try{
  const observation=linkObservationTags(req,check);
  try{await countLinkPreflight(env,observation.result);}catch(error){console.warn('Link preflight counter unavailable:',String(error?.message||error));}
  // Log only advisory positive signals; absence of records never proves a device is safe.
  if(!observation.tags.length)return;
  const detail=observation.tags.join(',')+':'+taskId+'|start';
  const ip=clientIP(req),code=await deviceCode(req,env);
  // Deduplicate the same observation per account/task/network/browser per Vietnam day.
  await env.DB.prepare(`INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code)
   SELECT ?,?,'link_preflight_observation',?,?,? WHERE NOT EXISTS (
    SELECT 1 FROM risk_events WHERE user_id=? AND event_type='link_preflight_observation' AND detail=? AND ip=? AND device_code=?
    AND date(created_at,'+7 hours')=date('now','+7 hours'))`)
   .bind(id(),userId,detail,ip,code,userId,detail,ip,code).run();
 }catch(error){console.warn('Link advisory observation unavailable:',String(error?.message||error));}
}
async function recordTaskDevice(env, req, userId, attemptId, stage) {
  try {
    await event(env, req, 'task_device_' + stage, userId,
      taskDeviceEventDetail(attemptId, req.headers.get('user-agent'), req.headers.get('sec-ch-ua-model')));
  } catch (error) {
    // Không báo nhiệm vụ thất bại nếu phiên đã ghi thành công nhưng nhật ký phụ lỗi.
    console.warn('Task device audit unavailable:', String(error?.message || error));
  }
}
async function giveReferral(env, userId, settings) {
  const amount = int(settings.referral_reward);
  if (amount <= 0) return;
  // Chỉ thưởng khi người được giới thiệu đã thực sự có ít nhất một khoản Lúa nhiệm vụ duyệt.
  await env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
    SELECT ?,u.referred_by,?,'Thưởng giới thiệu','referral',u.id FROM users u
    WHERE u.id=? AND u.referred_by IS NOT NULL AND EXISTS
    (SELECT 1 FROM wallet_entries w WHERE w.user_id=u.id AND w.reference_type='task')
    ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
    .bind(id(), amount, userId).run();
}
function referralCode() { return newToken().slice(0, 10).toUpperCase(); }
function ensureEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail(400, 'Email không hợp lệ.');
}

const TEMP_MAIL_DOMAINS=new Set([
 '10minutemail.com','10minutemail.net','mailinator.com','guerrillamail.com',
 'guerrillamail.info','sharklasers.com','grr.la','yopmail.com','yopmail.fr',
 'maildrop.cc','temp-mail.org','tempmail.com','tempmail.net','tempmail.dev',
 'trashmail.com','trashmail.net','getnada.com','dispostable.com',
 'throwawaymail.com','emailondeck.com','mailnesia.com','mohmal.com',
 'mintemail.com','tempmailo.com','fakeinbox.com','inboxkitten.com',
 'minuteinbox.com','dropmail.me','mail.tm','tempmail.plus',
 '1secmail.com','1secmail.net','1secmail.org','1secmail.cc'
]);
const gmailDomain=d=>d==='gmail.com'||d==='googlemail.com';
function canonicalEmail(input){
 const email=normEmail(input),at=email.lastIndexOf('@');
 if(at<0)return email;
 const domain=email.slice(at+1);
 if(!gmailDomain(domain))return email;
 return email.slice(0,at).split('+')[0].replace(/\./g,'')+'@gmail.com';
}
function preventDisposable(email){
 const domain=normEmail(email).split('@').pop();
 if(TEMP_MAIL_DOMAINS.has(domain))fail(400,'Không chấp nhận email tạm thời. Hãy dùng email cá nhân.');
}
async function registeredEmail(env,email){
 const exact=await env.DB.prepare('SELECT id,email FROM users WHERE email=?').bind(normEmail(email)).first();
 if(exact)return exact;
 if(!canonicalEmail(email).endsWith('@gmail.com'))return null;
 const canonical=canonicalEmail(email);
 const rows=await env.DB.prepare("SELECT id,email FROM users WHERE lower(email) LIKE '%@gmail.com' OR lower(email) LIKE '%@googlemail.com'").all();
 return rows.results.find(user=>canonicalEmail(user.email)===canonical)||null;
}
async function signupRateLimit(env,req,email=''){
 const ip=clientIP(req);
 const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE joined_ip=? AND created_at>=datetime('now','-1 day')").bind(ip).first();
 if(recent.n>=3){await event(env,req,'signup_rate_limited',null,'IP: 3 tài khoản/24h');fail(429,'Mạng này đã tạo quá nhiều tài khoản trong 24 giờ.');}
 if(browserDeviceId(req)&&gmailDomain(normEmail(email).split('@')[1])){
  const code=await deviceCode(req,env);
  const result=await env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM risk_events WHERE event_type='signup_completed' AND device_code=? AND created_at>=datetime('now','-1 day')").bind(code).first();
  if(result.n>=2){await event(env,req,'signup_device_limit',null,'mã trình duyệt');fail(429,'Trình duyệt này đã tạo quá nhiều tài khoản trong 24 giờ.');}
 }
}

function ensurePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) fail(400, 'Mật khẩu phải có 8–128 ký tự.');
}
async function registerUser(env, params) {
  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const userId = id();
  const entry=env.DB.prepare(`INSERT INTO users(id,email,name,password_hash,password_salt,role,referral_code,referred_by,joined_ip,terms_accepted_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(userId,params.email,params.name,
    await passwordDigest(params.password,salt),salt,params.role||'member',referralCode(),params.referredBy||null,params.ip,params.role==='admin'?null:new Date().toISOString());
  const additional=[];
  if(params.username)additional.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
    .bind('login_username:'+params.username,userId));
  if(params.role!=='admin'&&gmailDomain(normEmail(params.email).split('@')[1]))
    additional.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
      .bind('gmail_claim:'+await hash(canonicalEmail(params.email)),userId));
  // D1 batch giao dịch: không bao giờ tạo tài khoản nửa chừng nếu tên đăng nhập trùng.
  if(additional.length)await env.DB.batch([entry,...additional]);
  else await entry.run();
  return userId;
}


const OAUTH_WINDOW_MS=10*60*1000;
const googleReady=env=>Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET);
const googleCallbackUri=env=>String(env.GOOGLE_REDIRECT_URI||'https://nhiemvu.click/api/auth/google/callback');
function googleCookie(req,value,maxAge=600){
 const name=isLocal(req)?'tl_google_state':'__Host-tl_google_state';
 return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; '+(isLocal(req)?'':'Secure; ')+'Max-Age='+maxAge;
}
function googlePendingCookie(req,value,maxAge=600){
 const name=isLocal(req)?'tl_google_pending':'__Host-tl_google_pending';
 return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; '+(isLocal(req)?'':'Secure; ')+'Max-Age='+maxAge;
}
function pendingGoogleToken(req){
 const token=cookies(req)['__Host-tl_google_pending']||cookies(req).tl_google_pending||'';
 return /^[a-f0-9]{64}$/.test(token)?token:'';
}
async function pendingGoogleSignup(req,env){
 const token=pendingGoogleToken(req);
 if(!token)return null;
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('google_signup_pending:'+token).first();
 if(!row)return null;
 try{
  const pending=JSON.parse(row.value);
  return pending?.expires>now()&&pending.identity?.sub&&pending.identity?.email?{token,...pending}:null;
 }catch{return null;}
}
function googleReturn(req,error='',session='',pending=''){
 const destination=error?'/?google_error='+encodeURIComponent(error):(pending?'/?google_signup=1':'/');
 const headers=new Headers({...HEADERS,Location:destination});
 headers.append('Set-Cookie',googleCookie(req,'',0));
 headers.append('Set-Cookie',googlePendingCookie(req,pending,pending?600:0));
 if(session)headers.append('Set-Cookie',session);
 return new Response(null,{status:303,headers});
}
function base64urlBytes(input){
 if(!/^[A-Za-z0-9_-]+$/.test(input)||input.length>18000)fail(401,'Token Google không hợp lệ.');
 const s=input.replace(/-/g,'+').replace(/_/g,'/');
 const bytes=atob(s+'='.repeat((4-s.length%4)%4));
 return Uint8Array.from(bytes,c=>c.charCodeAt(0));
}
async function verifyGoogleIdToken(idToken,env,nonce){
 const parts=String(idToken||'').split('.');
 if(parts.length!==3)fail(401,'Token Google không hợp lệ.');
 let header,claims;
 try{
  header=JSON.parse(new TextDecoder().decode(base64urlBytes(parts[0])));
  claims=JSON.parse(new TextDecoder().decode(base64urlBytes(parts[1])));
 }catch{fail(401,'Token Google không hợp lệ.');}
 if(header.alg!=='RS256'||!header.kid)fail(401,'Thuật toán token Google không hợp lệ.');
 const response=await fetch('https://www.googleapis.com/oauth2/v3/certs');
 if(!response.ok)fail(502,'Không thể lấy khóa xác minh chữ ký Google.');
 const jwks=await response.json();
 const jwk=jwks.keys?.find(k=>k.kid===header.kid&&k.kty==='RSA'&&k.use==='sig'&&(!k.alg||k.alg==='RS256'));
 if(!jwk)fail(401,'Không tìm thấy khóa chữ ký Google.');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 const valid=await crypto.subtle.verify({name:'RSASSA-PKCS1-v1_5'},key,base64urlBytes(parts[2]),encoder.encode(parts[0]+'.'+parts[1]));
 if(!valid)fail(401,'Chữ ký token Google không hợp lệ.');
 const seconds=Math.floor(now()/1000);
 if(!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)
  ||claims.aud!==env.GOOGLE_CLIENT_ID||!Number.isFinite(claims.exp)||claims.exp<=seconds
  ||!Number.isFinite(claims.iat)||claims.iat>seconds+300||claims.nonce!==nonce
  ||claims.email_verified!==true||typeof claims.email!=='string'
  ||!(/^[A-Za-z0-9_-]{5,255}$/.test(String(claims.sub||''))))
   fail(401,'Tài khoản Google chưa được xác minh hợp lệ.');
 return {sub:claims.sub,email:normEmail(claims.email),name:str(claims.name||claims.email.split('@')[0],70)};
}
const googleIdentity=(env,sub)=>env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('google_sub:'+sub).first();
const googleForUser=(env,userId)=>env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('google_user:'+userId).first();
async function connectGoogleIdentity(env,sub,userId){
 const current=await googleIdentity(env,sub), linked=await googleForUser(env,userId);
 if(current&&current.value!==userId)fail(409,'Google này đã liên kết tài khoản Trạm Có Lúa khác.');
 if(linked&&linked.value!==sub)fail(409,'Tài khoản Trạm Có Lúa đã liên kết Google khác.');
 const changes=[];
 if(!current)changes.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('google_sub:'+sub,userId));
 if(!linked)changes.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('google_user:'+userId,sub));
 if(changes.length)await env.DB.batch(changes);
}
async function registerGoogleMember(env,req,identity,referredBy){
 const salt=bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
 const password=newToken()+newToken(),uid=id();
 await env.DB.batch([
  env.DB.prepare("INSERT INTO users(id,email,name,password_hash,password_salt,role,referral_code,referred_by,joined_ip,terms_accepted_at) VALUES(?,?,?,?,?,'member',?,?,?,?)")
   .bind(uid,identity.email,identity.name.length>=2?identity.name:'Thành viên Google',
    // Google đã xác minh email, nhưng không đánh dấu đã tích checkbox điều khoản khi chưa có thao tác đó.
    await passwordDigest(password,salt),salt,referralCode(),referredBy||null,clientIP(req),null),
  env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('google_sub:'+identity.sub,uid),
  env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('google_user:'+uid,identity.sub),
  ...(gmailDomain(identity.email.split('@')[1])?[env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
   .bind('gmail_claim:'+await hash(canonicalEmail(identity.email)),uid)]:[])
 ]);
 await event(env,req,'signup_completed',uid,'google');
 return uid;
}

// Quota được đếm theo ngày Việt Nam trên D1, không dựa vào số liệu trình duyệt.
// Mã trình duyệt do phía người dùng tự tạo: chỉ hỗ trợ hạn chế lạm dụng phổ thông.
const quotaNumber=(s,k)=>Math.max(0,Math.min(100,int(s[k],int(DEFAULTS[k]))));
async function taskQuota(env,req,userId,settings,category=''){
 if(category==='link')return {day:vnDay(),ip:clientIP(req),device:await deviceCode(req,env),maxUser:0,maxDevice:0,maxIP:0};
 const day=vnDay(),ip=clientIP(req),device=browserDeviceId(req)?await deviceCode(req,env):'';
 const maxUser=0;
 const maxDevice=device?quotaNumber(settings,'quota_device_accounts_daily'):0;
 const maxIP=(ip!=='unknown'&&ip!=='local')?quotaNumber(settings,'quota_ip_accounts_daily'):0;
 const [mine,devices,ips]=await Promise.all([
  env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE user_id=? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?").bind(userId,day).first(),
  maxDevice?env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM task_completions WHERE device_code=? AND user_id<>? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?").bind(device,userId,day).first():Promise.resolve({n:0}),
  maxIP?env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM task_completions WHERE ip=? AND user_id<>? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?").bind(ip,userId,day).first():Promise.resolve({n:0})
 ]);
 const denied=maxUser&&mine.n>=maxUser?'user':maxDevice&&devices.n>=maxDevice?'device':maxIP&&ips.n>=maxIP?'ip':null;
 if(denied){
  await event(env,req,'task_quota_denied',userId,denied+':'+day);
  const msg=denied==='user'?'Tài khoản đã đạt giới hạn nhiệm vụ hôm nay.':
   denied==='device'?'Trình duyệt đã đạt giới hạn tài khoản nhận nhiệm vụ hôm nay.':
   'Địa chỉ IP đã đạt giới hạn tài khoản nhận nhiệm vụ hôm nay.';
  fail(429,msg+' Nếu dùng mạng hoặc thiết bị chung, hãy liên hệ Admin để được xem xét.',{quota_scope:denied});
 }
 return {day,ip,device,maxUser,maxDevice,maxIP};
}
// Điều kiện được kiểm tra lại trong cùng transaction ghi nhận nhiệm vụ, tránh vượt
// quota khi nhiều yêu cầu đồng thời. Không ghi nhiệm vụ thì không cộng Lúa.
const TASK_CLAIM_UPDATE=`UPDATE task_attempts SET consumed_by=?
 WHERE id=? AND user_id=? AND consumed_by IS NULL AND expires_at>? AND (available_at<=? OR ?<>'video')
 AND (?=0 OR
  (SELECT COUNT(*) FROM task_completions WHERE user_id=? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?)<?)
 AND (?=0 OR
  (SELECT COUNT(DISTINCT user_id) FROM task_completions WHERE ip=? AND user_id<>?
   AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?)<?)
 AND (?=0 OR
  (SELECT COUNT(DISTINCT user_id) FROM task_completions WHERE device_code=? AND user_id<>?
   AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?)<?)
 AND (?=0 OR
   (SELECT COUNT(*) FROM task_completions c JOIN tasks t ON t.id=c.task_id
    WHERE (${linkNetworkSQL('c.ip')})=? AND t.category='link' AND c.status IN ('pending','approved')
      AND date(c.created_at,'+7 hours')=date('now','+7 hours'))<?)
 AND (?=0 OR NOT EXISTS
   (SELECT 1 FROM task_completions c JOIN tasks t ON t.id=c.task_id
    WHERE (${linkNetworkSQL('c.ip')})=? AND c.user_id<>? AND c.task_id=task_attempts.task_id AND t.category='link'
     AND c.status IN ('pending','approved')
     AND date(c.created_at,'+7 hours')=date('now','+7 hours')))
 AND (?=0 OR
  (SELECT COUNT(*) FROM task_completions WHERE user_id=? AND task_id=?
    AND status IN ('pending','approved') AND date(created_at,'+7 hours')=date('now','+7 hours'))<?)
 AND (?=0 OR
  (SELECT COUNT(*) FROM task_completions c JOIN tasks t ON t.id=c.task_id
   WHERE t.category='link' AND c.device_code=? AND c.status IN ('pending','approved')
   AND date(c.created_at,'+7 hours')=date('now','+7 hours'))<?)
 AND (?=0 OR NOT EXISTS
  (SELECT 1 FROM task_completions c JOIN tasks t ON t.id=c.task_id
   WHERE t.category='link' AND c.device_code=? AND c.user_id<>?
   AND c.status IN ('pending','approved')
   AND date(c.created_at,'+7 hours')=date('now','+7 hours')))`;

/* IP Cloudflare, không dùng IPv4 người dùng tự dán. Đặt lại lúc 00:00 giờ Việt Nam mỗi ngày.
 Pending giữ chỗ cho tới khi được duyệt/từ chối, rejected không giữ quota. */

// Canonical network keys for both current and historical edge IPs.
// Preserve raw addresses for audit; normalize in the atomic quota SQL as well.
function linkNetworkPattern(ip){
 const value=String(ip||'').toLowerCase();
 return ipv6Network(value)||value;
}
function linkNetworkSQL(col){
 return `CASE WHEN instr(${col},':')=0 THEN lower(${col}) ELSE COALESCE((
 WITH ip_input(v,p) AS (SELECT lower(${col}),instr(${col},'::')),
 ip_halves(l,r,p) AS (SELECT CASE WHEN p=0 THEN v ELSE substr(v,1,p-1) END,CASE WHEN p=0 THEN '' ELSE substr(v,p+2) END,p FROM ip_input),
 ip_arrays(l,r,p) AS (SELECT CASE WHEN l='' THEN '[]' ELSE '['||replace(json_quote(l),':','","')||']' END,CASE WHEN r='' THEN '[]' ELSE '['||replace(json_quote(r),':','","')||']' END,p FROM ip_halves),
 ip_sizes(l,r,p,n,m) AS (SELECT l,r,p,json_array_length(l),json_array_length(r) FROM ip_arrays),
 ip_groups(i) AS (VALUES(0),(1),(2),(3))
 SELECT (SELECT group_concat(COALESCE(NULLIF(ltrim(g,'0'),''),'0'),':') FROM (
 SELECT CASE WHEN i<n THEN json_extract(l,'$['||i||']') WHEN i<8-m THEN '0' ELSE json_extract(r,'$['||(i-(8-m))||']') END AS g FROM ip_groups ORDER BY i
 ))||'::/64' FROM ip_sizes WHERE ((p=0 AND n=8) OR (p>0 AND n+m<8))
 AND NOT EXISTS(SELECT 1 FROM json_each(l) WHERE length(value) NOT BETWEEN 1 AND 4 OR value GLOB '*[^0-9a-f]*')
 AND NOT EXISTS(SELECT 1 FROM json_each(r) WHERE length(value) NOT BETWEEN 1 AND 4 OR value GLOB '*[^0-9a-f]*')
 ),lower(${col})) END`;
}
const LINK_IP_OWNERS=`SELECT c.user_id,c.task_id,c.ip FROM task_completions c JOIN tasks t ON t.id=c.task_id
 WHERE t.category='link' AND c.status IN ('pending','approved') AND date(c.created_at,'+7 hours')=date('now','+7 hours')
 UNION ALL SELECT a.user_id,a.task_id,a.ip FROM task_attempts a JOIN tasks t ON t.id=a.task_id
 WHERE t.category='link' AND a.available_at<0 AND date(datetime(-a.available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours')
 AND NOT EXISTS (SELECT 1 FROM task_completions c WHERE c.id=a.consumed_by AND c.status IN ('pending','approved') AND date(c.created_at,'+7 hours')=date('now','+7 hours'))`;
async function linkIPUsage(env,ip,userId,taskId=null){
 if(!ip||ip==='unknown'||ip==='local')return {total:0,other:0};
 const row=await env.DB.prepare(
  "SELECT COUNT(*) total, COALESCE(SUM(CASE WHEN c.user_id<>? THEN 1 ELSE 0 END),0) other "+
  `FROM (${LINK_IP_OWNERS}) c WHERE (${linkNetworkSQL("c.ip")})=? AND (? IS NULL OR c.task_id=?)`
 ).bind(userId,linkNetworkPattern(ip),taskId,taskId).first();
 return {total:Number(row?.total||0),other:Number(row?.other||0)};
}

// Shared IP ownership begins only at the first server-recorded return, not at link issuance.
// The same guard is checked atomically on start and arrival; browser exclusivity remains separate.
const LINK_START_CONFLICT=`SELECT CASE
 WHEN ?=1 AND EXISTS(
  SELECT 1 FROM task_attempts a JOIN tasks t ON t.id=a.task_id
  WHERE t.category='link' AND a.user_id<>? AND a.task_id=? AND (${linkNetworkSQL('a.ip')})=?
    AND a.available_at<0 AND date(datetime(-a.available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours')
 ) THEN 'link_reserved_ip'
 WHEN ?=1 AND EXISTS(
  SELECT 1 FROM task_attempts a JOIN tasks t ON t.id=a.task_id
  WHERE t.category='link' AND a.user_id<>? AND a.device_code=?
    AND a.consumed_by IS NULL AND ((a.expires_at>? AND date(a.created_at,'+7 hours')=date('now','+7 hours')) OR (a.available_at<0 AND date(datetime(-a.available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours')))
 ) THEN 'link_reserved_browser'
 WHEN ?=1 AND EXISTS(
  SELECT 1 FROM task_completions c JOIN tasks t ON t.id=c.task_id
  WHERE t.category='link' AND c.user_id<>? AND c.task_id=? AND (${linkNetworkSQL('c.ip')})=?
    AND c.status IN ('pending','approved') AND date(c.created_at,'+7 hours')=date('now','+7 hours')
 ) THEN 'link_owner'
 WHEN ?=1 AND EXISTS(
  SELECT 1 FROM task_completions c JOIN tasks t ON t.id=c.task_id
  WHERE t.category='link' AND c.user_id<>? AND c.device_code=?
    AND c.status IN ('pending','approved') AND date(c.created_at,'+7 hours')=date('now','+7 hours')
 ) THEN 'link_browser_owner'
 ELSE NULL END`;
function linkStartConflictArgs(settings,userId,taskId,ip,code,at){
 const ipOn=settings.quota_link_ip_exclusive!=='0'?1:0,deviceOn=settings.quota_link_device_exclusive!=='0'?1:0;
 const network=linkNetworkPattern(ip);
 return [ipOn,userId,taskId,network,deviceOn,userId,code,at,ipOn,userId,taskId,network,deviceOn,userId,code];
}
async function denyLinkStartConflict(env,req,userId,taskId,args,stage='start'){
 const row=await env.DB.prepare(LINK_START_CONFLICT+' AS reason').bind(...args).first();
 const reason=row?.reason;
 if(!reason)return;
 const browser=reason==='link_reserved_browser'||reason==='link_browser_owner';
 await event(env,req,browser?'link_browser_quota_denied':'link_ip_quota_denied',userId,reason+':'+taskId+'|'+stage);
 fail(429,browser?'Mã trình duyệt này đang được tài khoản khác sử dụng cho nhiệm vụ Link. Chưa cấp Link.':'Mạng này đã có tài khoản khác giữ lượt nhiệm vụ này. Chưa cấp Link.',{quota_scope:reason});
}

function normalizeLinkTaskLimit(value){return Math.max(1,Math.min(20,int(value,1)));}
async function linkTaskPerAccountLimit(env,task){
 if(task.category!=='link')return 1;
 const limit=await env.DB.prepare('SELECT value FROM settings WHERE key=?')
  .bind('link_task_limit:'+task.id).first();
 return normalizeLinkTaskLimit(limit?.value);
}
// Đếm số LƯỢT QUAY VỀ theo từng nhiệm vụ trong ngày VN, không chỉ lượt được duyệt.
// Những lượt đã gửi (kể cả bị từ chối) nằm ở task_completions.
// Lượt đã đến trang đích nhưng chưa nộp CAPTCHA được đánh dấu bằng
// available_at < 0 trên phiên Link (dấu âm biểu thị thời điểm quay về, ms).
// Không thay đổi cấu trúc D1, và không ảnh hưởng available_at của Video.
// Dữ liệu duy nhất cho thẻ thanh toán: các giao dịch thực đã được Admin đánh
// dấu Đã thanh toán, từ 5.000đ trở lên. Lấy 24 khoản mới nhất rồi đảo sang
// thứ tự CŨ -> MỚI để chạy từ đầu tới cuối theo đúng thời gian thực.
async function publicPaidAnnouncements(env){
 const rows=await env.DB.prepare(
  "SELECT id,bank_account,vnd_amount,COALESCE(reviewed_at,created_at) AS paid_at " +
  "FROM withdrawals WHERE status='paid' AND vnd_amount>=5000 " +
  "ORDER BY COALESCE(reviewed_at,created_at) DESC,id DESC LIMIT 24"
 ).all();
 return rows.results.slice().reverse().map(w=>({
  id:w.id,masked_account:maskedAccount(w.bank_account),
  vnd_amount:w.vnd_amount,at:w.paid_at
 }));
}
async function linkReturnUsage(env,userId,taskId){
 const row=await env.DB.prepare(`SELECT
  (SELECT COUNT(*) FROM task_completions
   WHERE user_id=? AND task_id=? AND date(created_at,'+7 hours')=date('now','+7 hours'))
  + (SELECT COUNT(*) FROM task_attempts
   WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND available_at<0
   AND date(datetime(-available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours'))
   AS n`).bind(userId,taskId,userId,taskId).first();
 return Number(row?.n||0);
}
async function linkIPQuota(env,req,userId,task,settings,stage='unknown',reservedIP=null){
 if(task.category!=='link')return {enabled:0,owner:0,limit:0,ip:'',perTask:0};
 // Only a server-owned returned attempt can supply reservedIP; never trust request body.
 const ip=reservedIP??clientIP(req);
 if(ip==='unknown'||ip==='local')fail(429,'Không xác minh được IP mạng cho nhiệm vụ link. Vui lòng thử lại.',{quota_scope:'link_missing_ip'});
 // Aggregate IP cap was retired; preserve the legacy result shape for claim SQL.
 const exclusive=settings.quota_link_ip_exclusive!=='0';
 const used=exclusive?await linkIPUsage(env,ip,userId,task.id):{other:0};
 const perTaskLimit=await linkTaskPerAccountLimit(env,task);
 const own=perTaskLimit>1?await env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE user_id=? AND task_id=? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=date('now','+7 hours')")
   .bind(userId,task.id).first():{n:0};
 const denied=exclusive&&used.other>0?'link_owner':perTaskLimit>1&&Number(own.n)>=perTaskLimit?'link_task_limit':null;
 if(denied){
  await event(env,req,'link_ip_quota_denied',userId,denied+':'+task.id+'|'+stage);
  fail(429,denied==='link_owner'
   ?'IP này đã được tài khoản khác sử dụng cho nhiệm vụ này hôm nay. Bạn vẫn có thể làm các nhiệm vụ khác đủ điều kiện. Lượt mới mở lúc 00:00 (giờ Việt Nam).'
   :'Bạn đã hết lượt nhiệm vụ này hôm nay. Lượt mới được mở lúc 00:00 ngày mai (giờ Việt Nam).',
   {quota_scope:denied});
 }
 return {enabled:0,owner:exclusive?1:0,limit:0,ip:linkNetworkPattern(ip),perTask:perTaskLimit>1?perTaskLimit:0};
}

/* Lượt link theo mã trình duyệt giả danh; không đổi quota khi chỉ thay IP/VPN/4G.
 Mã này KHÔNG PHẢI ID phần cứng: xóa dữ liệu, trình duyệt mới hoặc giả mạo mã có thể qua mặt. */
async function linkBrowserUsage(env,code,userId){
 if(!code)return {total:0,other:0};
 const row=await env.DB.prepare(
  "SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN c.user_id<>? THEN 1 ELSE 0 END),0) AS other "+
  "FROM task_completions c JOIN tasks t ON t.id=c.task_id "+
  "WHERE t.category='link' AND c.device_code=? AND c.status IN ('pending','approved') "+
  "AND date(c.created_at,'+7 hours')=date('now','+7 hours')"
 ).bind(userId,code).first();
 return {total:Number(row?.total||0),other:Number(row?.other||0)};
}
async function linkBrowserQuota(env,req,userId,task,settings,stage='unknown'){
 if(task.category!=='link')return {enabled:0,owner:0,limit:0,code:''};
 if(!browserDeviceId(req)){
  await event(env,req,'link_browser_missing',userId,'Missing browser ID for link task');
  fail(429,'Chưa nhận diện được trình duyệt để làm nhiệm vụ link. Hãy tải lại trang bằng trình duyệt thông thường.',{quota_scope:'link_browser_missing'});
 }
 const code=await deviceCode(req,env);
 const exclusive=settings.quota_link_device_exclusive!=='0';
 const used=exclusive?await linkBrowserUsage(env,code,userId):{other:0};
 const denied=exclusive&&used.other>0?'link_browser_owner':null;
 if(denied){
  await event(env,req,'link_browser_quota_denied',userId,denied+':'+task.id+'|'+stage);
  fail(429,'Bạn đã làm hết nhiệm vụ hôm nay. Mã trình duyệt này đã được tài khoản khác sử dụng. Lượt mới được mở lúc 00:00 ngày mai (giờ Việt Nam).',
   {quota_scope:denied});
 }
 return {enabled:0,owner:exclusive?1:0,limit:0,code};
}
// D1 hiện hỗ trợ 3 loại ban đầu. Nhiệm vụ App lưu dạng 'other' kèm
// settings app_referral_code:<taskId> để không phải thay schema cũ.
const storedTaskCategory = category => ['app','gmail'].includes(category) ? 'other' : category;
async function resolveTaskCategory(env,task) {
 if(task.category!=='other')return task.category;
 const gmail=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(GMAIL_TASK_PREFIX+task.id).first();
 if(gmail?.value==='1')return 'gmail';
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('app_referral_code:'+task.id).first();
 return row?.value?'app':'other';
}
async function retainLegacyGmailPairs(env,scope,args){
 const rows=await env.DB.prepare(`SELECT id,user_id,task_id,evidence FROM task_completions WHERE (${scope})
  AND period_key NOT LIKE 'gmail:%' AND substr(evidence,1,15)='GMAIL_PROOF_V1|'`).bind(...args).all();
 for(const c of rows.results){
  const account=await openGmailProof(env,c.evidence,c);if(!account)continue;
  const key=await gmailPairClaimKey(env,account.email,account.temporary_password);
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind(key,c.id).run();
 }
}
const GMAIL_DAILY_LIMIT_PREFIX='gmail_daily_limit:';
function normalizeGmailDailyLimit(value){
 if(value===undefined)return 0;
 if((typeof value!=='number'&&typeof value!=='string')||typeof value==='string'&&!/^\d+$/.test(value))fail(400,'Số lượt gửi Gmail mỗi ngày phải là số nguyên từ 0 trở lên.');
 const limit=Number(value);
 if(!Number.isSafeInteger(limit)||limit<0)fail(400,'Số lượt gửi Gmail mỗi ngày phải là số nguyên từ 0 trở lên.');
 return limit;
}
async function gmailDailyQuota(env,taskId,userId){
 const row=await env.DB.prepare(`SELECT COALESCE((SELECT value FROM settings WHERE key=?),'0') AS limit_value,
  (SELECT COUNT(*) FROM task_completions WHERE task_id=? AND user_id=? AND date(created_at,'+7 hours')=date('now','+7 hours')) AS used,
  date('now','+7 hours') AS day`).bind(GMAIL_DAILY_LIMIT_PREFIX+taskId,taskId,userId).first();
 const limit=normalizeGmailDailyLimit(row.limit_value),used=Number(row.used)||0;
 return {gmail_daily_limit:limit,gmail_daily_used:used,gmail_daily_remaining:limit?Math.max(0,limit-used):null,gmail_quota_day:row.day};
}
async function submitGmailTask(env,req,me,task,body){
 if(me.role!=='member')fail(403,'Chỉ thành viên được gửi nhiệm vụ Gmail.');
 if(task.review_mode!=='manual')fail(409,'Nhiệm vụ Gmail bắt buộc Admin duyệt.');
 const completionId=id();
 const proof=await prepareGmailProof(env,body,{id:completionId,user_id:me.id,task_id:task.id},fail);
 // Retain exact-pair deduplication for the previously deployed email-only claims.
 const legacy=await env.DB.prepare('SELECT c.* FROM settings s JOIN task_completions c ON c.id=s.value WHERE s.key=?').bind(proof.legacyClaimKey).first();
 if(legacy){
  const previous=await openGmailProof(env,legacy.evidence,legacy);
  if(previous&&previous.temporary_password===body.gmail_password)fail(409,'Gmail và mật khẩu này đã được gửi trước đó.');
 }
 // Gmail has no start, network or browser quota. Its Admin daily cap is checked
 // atomically with the saved proof. Each proof
 // receives a distinct ledger reference; the transaction prevents repeated pairs.
 const batch=await env.DB.batch([
  env.DB.prepare(`INSERT INTO task_completions(id,user_id,task_id,period_key,status,reward,evidence,ip,device_code)
   SELECT ?,?,t.id,?,'pending',t.reward,?,'','' FROM tasks t
   WHERE t.id=? AND t.is_active=1 AND t.category='other' AND t.review_mode='manual'
    AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value='1')
    AND EXISTS(SELECT 1 FROM users WHERE id=? AND role='member' AND status='active')
    AND NOT EXISTS(SELECT 1 FROM settings WHERE key=?)
    AND (COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key='gmail_daily_limit:'||t.id),0)=0
     OR (SELECT COUNT(*) FROM task_completions gc WHERE gc.task_id=t.id AND gc.user_id=?
       AND date(gc.created_at,'+7 hours')=date('now','+7 hours'))
       < COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key='gmail_daily_limit:'||t.id),0))`)
   .bind(completionId,me.id,'gmail:'+completionId,proof.evidence,task.id,GMAIL_TASK_PREFIX+task.id,me.id,proof.claimKey,me.id),
  env.DB.prepare(`INSERT INTO settings(key,value) SELECT ?,id FROM task_completions WHERE id=? ON CONFLICT(key) DO NOTHING`).bind(proof.claimKey,completionId)
 ]);
 if(!batch[0].meta?.changes){
  const duplicate=await env.DB.prepare('SELECT key FROM settings WHERE key=?').bind(proof.claimKey).first();
  if(duplicate)fail(409,'Gmail và mật khẩu này đã được gửi trước đó.');
  const quota=await gmailDailyQuota(env,task.id,me.id);
  if(quota.gmail_daily_limit&&quota.gmail_daily_remaining===0)fail(429,'Bạn đã gửi đủ '+quota.gmail_daily_limit+' lượt cho nhiệm vụ này hôm nay. Lượt gửi được đặt lại lúc 00:00 (giờ Việt Nam).',quota);
  fail(409,'Nhiệm vụ vừa thay đổi. Vui lòng tải lại và kiểm tra.');
 }
 const saved=await env.DB.prepare('SELECT reward FROM task_completions WHERE id=? AND user_id=?').bind(completionId,me.id).first();
 const quota=await gmailDailyQuota(env,task.id,me.id);
 return json({ok:true,id:completionId,status:'pending',reward:saved.reward,...quota,message:'Đã gửi nhiệm vụ, đang chờ Admin duyệt.'});
}
function period(task) { return task.repeat_policy === 'daily' ? vnDay() : '*'; }
function validateTaskBody(b) {
  const title = str(b.title, 120), description = str(b.description, 1200), category = str(b.category, 20);
  const url = str(b.url, 700), reward = Number(b.reward), minSeconds = category === 'video' ? Number(b.min_seconds) : 5;
  const review = str(b.review_mode, 20), repeat = str(b.repeat_policy, 20);
  if (title.length < 3) fail(400, 'Tiêu đề nhiệm vụ phải có ít nhất 3 ký tự.');
  if (!['video', 'link', 'other', 'app', 'gmail'].includes(category)) fail(400, 'Loại nhiệm vụ không hợp lệ.');
  if (url && (!/^https:\/\//i.test(url) || !URL.canParse(url))) fail(400, 'Liên kết phải là HTTPS hợp lệ.');
  if (!positive(reward)) fail(400, 'Thưởng nhiệm vụ phải là số nguyên dương.');
  if (!Number.isInteger(minSeconds) || minSeconds < 5 || minSeconds > 3600) fail(400, 'Thời gian thực hiện từ 5–3600 giây.');
  if (!['manual', 'auto'].includes(review) || !['once', 'daily'].includes(repeat)) fail(400, 'Cấu hình nhiệm vụ không hợp lệ.');
  if(category==='gmail'&&review!=='manual')fail(400,'Nhiệm vụ Gmail bắt buộc Admin duyệt.');
  const gmailDailyLimit=category==='gmail'?normalizeGmailDailyLimit(b.gmail_daily_limit):0;
  const appCode = str(b.app_referral_code, 80);
  const appConfirmation=b.app_confirmation_mode||'photo';
  if(category==='app'&&!['simple','photo'].includes(appConfirmation))fail(400,'Cách gửi App không hợp lệ.');
  if (category === 'app' && (review !== 'manual' || repeat !== 'once'))
    fail(400, 'Nhiệm vụ App bắt buộc Admin duyệt và mỗi tài khoản chỉ làm một lần.');
  if (category === 'app' && (!url || appCode.length < 2))
    fail(400, 'Nhiệm vụ App cần URL tải ứng dụng và mã giới thiệu (ít nhất 2 ký tự).');
  const linkLimit=int(b.link_24h_limit,1);
  if(!Number.isInteger(linkLimit)||linkLimit<1||linkLimit>20)fail(400,'Số lượt link/tài khoản/ngày phải từ 1 đến 20.');
  let bbmkts;
  try { bbmkts = bbmktsTaskConfig(b,category); }
  catch (error) { fail(400,error.message); }
  const comingSoon=category==='link'&&b.coming_soon===true&&!b.is_active;
  return {title,description,category,url,reward,minSeconds,review,repeat,comingSoon,active:b.is_active?1:0,linkLimit,gmailDailyLimit,appCode:category==='app'?appCode:'',appConfirmation:category==='app'?appConfirmation:'photo',bbmkts};
}
const isPath = (p, prefix) => p.startsWith(prefix);
async function handler(req, env) {
  const u = new URL(req.url), p = u.pathname, m = req.method;
  if (!env.DB) fail(500, 'Chưa kết nối cơ sở dữ liệu D1.');
  if(p.startsWith('/api/postback/pubcrypto'))return pubcryptoPostback(req,env,{fail,now});
  if(p==='/api/telegram/card-webhook')return telegramCardsAPI(req,env,{auth,readBody,fail,json});
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(m)) requireSameOrigin(req);
  if(p.startsWith('/api/admin/reward-audit'))return rewardAuditAPI(req,env,{auth,readBody,fail,json,id});
  if(p==='/api/telegram/cards'||p==='/api/admin/telegram/cards')return telegramCardsAPI(req,env,{auth,readBody,fail,json});
  // Sổ tài khoản nhận tiền của chính thành viên; không áp dụng cho người dùng khác.
  if (p === '/api/payout-accounts' || p.startsWith('/api/payout-accounts/')) {
    const result=await payoutAccountsAPI(req,env,{auth,readBody,fail,json,id,str});
    if(result)return result;
  }
  // Đổi thẻ cào: độc lập với chức năng rút tiền, mặc định tắt cho đến khi Admin bật.
  if (p === '/api/card-redemptions' || p.startsWith('/api/admin/card-redemptions')) {
    const cards=await cardRedemptionsAPI(req,env,{auth,readBody,fail,json,id,str});
    if(cards)return cards;
  }
  if (p === '/api/shop' || p.startsWith('/api/shop/') || p === '/api/admin/shop' || p.startsWith('/api/admin/shop/')) {
    const orderResult = await shopOrdersAPI(req, env, { auth, readBody, fail, json, id, str });
    if (orderResult) return orderResult;
    const shopResult = await shopAPI(req, env, { auth, readBody, fail, json, id, str });
    if (shopResult) return shopResult;
  }
  if(['/api/admin/pubcrypto/config','/api/admin/pubcrypto/test','/api/admin/pubcrypto/transactions','/api/admin/pubcrypto/reconcile','/api/pubcrypto/list','/api/pubcrypto/start'].includes(p))return pubcryptoLive(req,env,{auth,readBody,fail,json,now,checkStart:async(req,env,user)=>{
    const settings=await getSettings(env);
    if(!browserDeviceId(req)||['unknown','local'].includes(clientIP(req)))fail(429,'Chưa xác minh được trình duyệt hoặc IP.');
    await linkBrowserQuota(env,req,user.id,{category:'link',id:'pubcrypto'},settings,'start');
    if(settings.link_proxy_enabled==='1'){
      const check=await checkLinkProxy(env.IPAPI_API_KEY,clientIP(req));
      if(check.status!=='clear')fail(check.status==='blocked'?403:503,'Chưa đủ điều kiện kiểm tra mạng. Vui lòng thử lại.');
    }
  }});
  if(p==='/api/admin/pubcrypto/preview'||p==='/api/admin/pubcrypto/draft')return pubcryptoPreview(req,env,{auth,fail,json,readBody});
  if(p==='/api/link-race'||p==='/api/admin/link-race'||p==='/api/admin/link-race/settle')return linkRaceAPI(req,env,{auth,readBody,fail,json,id,now});
  if(m==='GET'&&p==='/api/member-rules'){
    await auth(req,env);
    return json({rules:await readMemberRules(env)});
  }
  if (m === 'GET' && p === '/api/meta') {
    const [settings,admin,partnerEnabled]=await Promise.all([
      getSettings(env),env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first(),pubcryptoEnabled(env)
    ]);
    return json({ site_name: settings.site_name, announcement: settings.announcement,
      signup_enabled: settings.signup_enabled === '1', setup_required: admin.n === 0,
      google_auth_enabled: googleReady(env), gmail_google_required: googleReady(env),
      checkin_reward: int(settings.checkin_reward), referral_reward: int(settings.referral_reward),
      withdrawals_enabled: settings.withdrawals_enabled === '1' && int(settings.lua_per_vnd) > 0,
      min_withdraw_lua: withdrawalMinimumVnd(settings)*int(settings.lua_per_vnd),
      lua_per_vnd: int(settings.lua_per_vnd),pubcrypto_enabled:partnerEnabled,
      withdrawal_fee_lua: 0, // Chỉ để tương thích client cũ; phí thực tế tính theo số tiền rút.
      withdrawal_min_vnd: withdrawalMinimumVnd(settings), withdrawal_free_from_vnd: int(settings.payout_free_from_vnd),
      withdrawal_fee_vnd: int(settings.withdrawal_fee_vnd), withdrawal_rules: settings.withdrawal_rules,
      withdrawal_payment_time: settings.withdrawal_payment_time });
  }
  if (m === 'POST' && p === '/api/setup') {
    const b = await readBody(req), email = normEmail(b.email), password = b.password;
    if (!env.SETUP_KEY || env.SETUP_KEY.length < 24) fail(503, 'Chưa đặt SETUP_KEY an toàn ở máy chủ.');
    if (b.setup_key !== env.SETUP_KEY) fail(403, 'Mã thiết lập Admin không đúng.');
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first();
    if (count.n) fail(409, 'Admin đã được khởi tạo.');
    ensureEmail(email); ensurePassword(password);
    const name = str(b.name, 70);
    if (name.length < 2) fail(400, 'Nhập tên ít nhất 2 ký tự.');
    const newId = await registerUser(env, { email, password, name, role: 'admin', ip: clientIP(req) });
    return json({ ok: true, message: 'Đã tạo tài khoản Admin.', id: newId }, 201,
      { 'Set-Cookie': await createSession(req, env, newId) });
  }
  if (m === 'POST' && p === '/api/auth/register') {
    const b = await readBody(req), settings = await getSettings(env);
    if (settings.signup_enabled !== '1') fail(403, 'Hệ thống tạm khóa đăng ký.');
    const email = normEmail(b.email), password = b.password;
    const username=String(b.username||'').trim().toLowerCase();
    const name=username||str(b.name,70);
    if(b.username!==undefined&&!/^[a-z0-9]{4,20}$/.test(username))
      fail(400,'Tên đăng nhập phải dài 4–20 ký tự, chỉ gồm a-z và 0-9.');
    if (b.accept_terms !== 'yes') fail(400, 'Bạn cần đồng ý với điều khoản và chính sách dữ liệu.');
    ensureEmail(email); ensurePassword(password);
    preventDisposable(email);
    if(googleReady(env)&&gmailDomain(email.split('@')[1]))
      fail(400,'Gmail mới phải đăng ký bằng Google để xác minh địa chỉ. Tài khoản cũ vẫn đăng nhập bằng mật khẩu.');
    if(name.length<2)fail(400,'Họ tên cần ít nhất 2 ký tự.');
    const ip=clientIP(req);
    await signupRateLimit(env,req,email);
    if(await registeredEmail(env,email))fail(409,'Email đã được đăng ký hoặc trùng biến thể Gmail.');
    if(username){
      const existed=await env.DB.prepare('SELECT id FROM users WHERE lower(name)=? LIMIT 1').bind(username).first();
      if(existed)fail(409,'Tên đăng nhập đã có người sử dụng, vui lòng chọn tên khác.');
    }
    const ref = str(b.referral_code, 30).toUpperCase();
    const refUser = ref ? await env.DB.prepare('SELECT id FROM users WHERE referral_code=? AND status=\'active\'').bind(ref).first() : null;
    if (ref && !refUser) fail(400, 'Mã giới thiệu không tồn tại.');
    let userId;
    try{
      userId=await registerUser(env,{ email,password,name,username,role:'member',ip,referredBy:refUser?.id });
    }catch(err){
      if(username&&/UNIQUE constraint failed: settings\.key/i.test(String(err)))fail(409,'Tên đăng nhập đã được sử dụng.');
      throw err;
    }
    await event(env,req,'signup_completed',userId,'email_password');
    return json({ ok: true, message: 'Đăng ký thành công.' }, 201, { 'Set-Cookie': await createSession(req, env, userId) });
  }

  if(m==='GET' && p==='/api/auth/google/pending'){
    const pending=await pendingGoogleSignup(req,env);
    return json(pending?{pending:true,email:pending.identity.email,name:pending.identity.name}:{pending:false});
  }
  if(m==='POST' && p==='/api/auth/google/cancel'){
    const token=pendingGoogleToken(req);
    if(token)await env.DB.prepare('DELETE FROM settings WHERE key=?').bind('google_signup_pending:'+token).run();
    return json({ok:true},200,{'Set-Cookie':googlePendingCookie(req,'',0)});
  }
  if(m==='POST' && p==='/api/auth/google/complete'){
    if(!googleReady(env))fail(503,'Google chưa được cấu hình.');
    // Cho phiên Google cũ đang chờ hoàn tất tiếp tục mà không yêu cầu checkbox.
    // Không ghi nhận đồng ý điều khoản nếu khách không thực sự tích chọn.
    await readBody(req);
    const pending=await pendingGoogleSignup(req,env);
    if(!pending)fail(401,'Phiên đăng ký Google đã hết hạn. Vui lòng thử lại.');
    const settings=await getSettings(env);
    if(settings.signup_enabled!=='1')fail(403,'Hệ thống đang tắt đăng ký mới.');
    const identity=pending.identity;
    ensureEmail(identity.email);
    preventDisposable(identity.email);
    if(await googleIdentity(env,identity.sub)||await registeredEmail(env,identity.email))
      fail(409,'Email đã có tài khoản. Hãy đăng nhập tài khoản cũ để liên kết Google.');
    await signupRateLimit(env,req,identity.email);
    const removed=await env.DB.prepare('DELETE FROM settings WHERE key=?').bind('google_signup_pending:'+pending.token).run();
    if(!removed.meta?.changes)fail(409,'Phiên đăng ký Google đã được sử dụng.');
    const userId=await registerGoogleMember(env,req,identity,null);
    const response=json({ok:true,message:'Đăng ký Google thành công.'});
    response.headers.append('Set-Cookie',googlePendingCookie(req,'',0));
    response.headers.append('Set-Cookie',await createSession(req,env,userId));
    return response;
  }
  if(m==='POST' && p==='/api/auth/google/start'){
    if(!googleReady(env))fail(503,'Đăng nhập Google chưa được cấu hình.');
    const redirectUri=googleCallbackUri(env);
    if(!URL.canParse(redirectUri)||(!isLocal(req)&&!redirectUri.startsWith('https://')))
      fail(503,'GOOGLE_REDIRECT_URI phải là URL HTTPS.');
    if(new URL(req.url).origin!==new URL(redirectUri).origin)
      fail(400,'Vui lòng mở https://nhiemvu.click để sử dụng Google.');
    const body=await readBody(req),intent=str(body.intent,20);
    if(!['login','register','link'].includes(intent))fail(400,'Thao tác Google không hợp lệ.');
    const settings=await getSettings(env);
    let linkingId='';
    if(intent==='link')linkingId=(await auth(req,env)).id;
    if(intent==='register'&&settings.signup_enabled!=='1')
      fail(403,'Hệ thống đang tắt đăng ký mới.');
    const ref=intent==='register'?str(body.referral_code,30).toUpperCase():'';
    if(ref){
      const inviter=await env.DB.prepare("SELECT id FROM users WHERE referral_code=? AND status='active'").bind(ref).first();
      if(!inviter)fail(400,'Mã giới thiệu không tồn tại.');
    }
    const state=newToken(),nonce=newToken();
    await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
     .bind('google_oauth_flow:'+state,JSON.stringify({nonce,intent,ref,linkingId,expires:now()+OAUTH_WINDOW_MS})).run();
    const endpoint=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for(const [k,v] of Object.entries({
      client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirectUri,
      response_type:'code',scope:'openid email profile',state,nonce,prompt:'select_account'
    }))endpoint.searchParams.set(k,v);
    return json({url:endpoint.toString()},200,{'Set-Cookie':googleCookie(req,state)});
  }
  if(m==='GET' && p==='/api/auth/google/callback'){
    const cookie=cookies(req)['__Host-tl_google_state']||cookies(req).tl_google_state;
    const state=str(u.searchParams.get('state'),100);
    try{
      if(!googleReady(env))fail(503,'Google chưa được bật.',{auth_code:'not_ready'});
      if(!/^[a-f0-9]{64}$/.test(state)||state!==cookie)
        fail(401,'Phiên Google không hợp lệ.',{auth_code:'expired'});
      const flowRow=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('google_oauth_flow:'+state).first();
      if(!flowRow)fail(401,'Phiên Google không còn hiệu lực.',{auth_code:'expired'});
      const removed=await env.DB.prepare('DELETE FROM settings WHERE key=?').bind('google_oauth_flow:'+state).run();
      if(!removed.meta?.changes)fail(401,'Phiên Google đã được sử dụng.',{auth_code:'expired'});
      let flow;
      try{flow=JSON.parse(flowRow.value);}catch{fail(401,'Phiên Google sai định dạng.',{auth_code:'expired'});}
      if(!flow||flow.expires<now()||!flow.nonce||!['login','register','link'].includes(flow.intent))
        fail(401,'Phiên Google đã hết hạn.',{auth_code:'expired'});
      const code=u.searchParams.get('code')||'';
      if(u.searchParams.get('error')||code.length<8||code.length>4096)
        fail(400,'Đã hủy đăng nhập Google.',{auth_code:'cancelled'});
      const tokenRes=await fetch('https://oauth2.googleapis.com/token',{
       method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
       body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,
        client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:googleCallbackUri(env),
        grant_type:'authorization_code'}).toString()
      });
      if(!tokenRes.ok)fail(401,'Google không xác nhận được mã.',{auth_code:'failed'});
      const identity=await verifyGoogleIdToken((await tokenRes.json()).id_token,env,flow.nonce);
      ensureEmail(identity.email);preventDisposable(identity.email);
      const mapped=await googleIdentity(env,identity.sub);
      let userId='';
      if(flow.intent==='link'){
        const me=await auth(req,env);
        if(flow.linkingId!==me.id)fail(403,'Tài khoản đăng nhập đã thay đổi.',{auth_code:'expired'});
        if(canonicalEmail(me.email)!==canonicalEmail(identity.email))
          fail(409,'Email Google phải trùng email tài khoản Trạm Có Lúa.',{auth_code:'email_mismatch'});
        await connectGoogleIdentity(env,identity.sub,me.id);
        userId=me.id;
      }else if(mapped){
        const found=await env.DB.prepare('SELECT id,status FROM users WHERE id=?').bind(mapped.value).first();
        if(!found)fail(403,'Tài khoản không tồn tại.',{auth_code:'failed'});
        if(found.status!=='active')
          return googleReturn(req,'',await createSession(req,env,found.id));
        userId=found.id;
      }else{
        // Gmail đã dùng đăng ký mật khẩu: Google chứng minh quyền sở hữu hộp thư.
        // Chỉ tự liên kết tài khoản thành viên, không tự giành quyền Admin,
        // và không ghép tài khoản Google của tên miền email bên thứ ba.
        if(flow.intent==='login'&&gmailDomain(identity.email.split('@')[1])){
          const matched=await registeredEmail(env,identity.email);
          if(matched){
            const existing=await env.DB.prepare('SELECT id,role,status FROM users WHERE id=?').bind(matched.id).first();
            if(!existing)fail(403,'Tài khoản không tồn tại.',{auth_code:'failed'});
            if(existing.status!=='active')
              return googleReturn(req,'',await createSession(req,env,existing.id));
            if(existing.role!=='member')
              fail(409,'Tài khoản quản trị cần liên kết Google trong Hồ sơ.',{auth_code:'email_exists'});
            const attached=await googleForUser(env,existing.id);
            if(attached&&attached.value!==identity.sub)
              fail(409,'Tài khoản đã liên kết Google khác.',{auth_code:'email_exists'});
            await connectGoogleIdentity(env,identity.sub,existing.id);
            userId=existing.id;
          }
        }
        if(!userId&&flow.intent==='login'&&await registeredEmail(env,identity.email))
          fail(409,'Email đã có tài khoản. Hãy đăng nhập bằng mật khẩu rồi liên kết Google.',{auth_code:'email_exists'});
        // Google lần đầu: tự tạo thành viên và đăng nhập ngay trong callback.
        // Không tạo phiên chờ hay yêu cầu tích checkbox như đăng ký email.
        if(!userId){
          const settings=await getSettings(env);
          if(settings.signup_enabled!=='1')fail(403,'Hệ thống đã tắt đăng ký.',{auth_code:'signup_closed'});
          if(await registeredEmail(env,identity.email))
            fail(409,'Email đã có tài khoản. Hãy đăng nhập mật khẩu và liên kết Google.',{auth_code:'email_exists'});
          await signupRateLimit(env,req,identity.email);
          let referredBy=null;
          if(flow.ref){
            const inviter=await env.DB.prepare("SELECT id FROM users WHERE referral_code=? AND status='active'").bind(flow.ref).first();
            if(!inviter)fail(400,'Mã giới thiệu không hợp lệ.',{auth_code:'bad_ref'});
            referredBy=inviter.id;
          }
          userId=await registerGoogleMember(env,req,identity,referredBy);
        }
      }
      return googleReturn(req,'',await createSession(req,env,userId));
    }catch(err){
      return googleReturn(req,err instanceof HttpError?err.extra?.auth_code||'failed':'failed');
    }
  }

  if (m === 'POST' && p === '/api/auth/login') {
    const b = await readBody(req), identifier=String(b.email||'').trim().toLowerCase();
    const email=identifier.includes('@')?normEmail(identifier):identifier;
    const password=String(b.password||'');
    const ip = clientIP(req);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip=? AND success=0 AND created_at>=datetime('now','-15 minutes')").bind(ip).first();
    if (n.n >= 12) fail(429, 'Đăng nhập sai quá nhiều. Vui lòng thử sau 15 phút.');
    let user=null;
    if(email.includes('@'))user=await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
    else if(/^[a-z0-9]{4,20}$/.test(email)){
      const record=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('login_username:'+email).first();
      if(record)user=await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(record.value).first();
    }
    const correct = user && password && await checkPassword(password,user);
    await env.DB.prepare('INSERT INTO login_attempts(id,ip,email,success) VALUES(?,?,?,?)').bind(id(), ip, email, correct ? 1 : 0).run();
    if (!correct) { await event(env, req, 'login_failed', user?.id || null, email); fail(401, 'Email hoặc mật khẩu không đúng.'); }
    if (user.status !== 'active')
      return json({error:'Tài khoản đang tạm khóa để kiểm tra.',...(await suspendedInfo(env,user.id))},403);
    return json({ ok: true }, 200, { 'Set-Cookie': await createSession(req, env, user.id) });
  }
  if (m === 'POST' && p === '/api/auth/logout') {
    const token = cookies(req)['__Host-kl_session'] || cookies(req).kl_session;
    if (token && /^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  // Phiên bị tạm khóa vẫn xem được tình trạng xét duyệt và rút tiền của chính mình.
  if (m === 'GET' && p === '/api/account-status') {
    const current=await userSession(req,env);
    if(!current)fail(401,'Bạn cần đăng nhập.');
    return json(current.status==='suspended'
      ?await suspendedInfo(env,current.id):{account_status:'active'});
  }
  if (m === 'GET' && p === '/api/me') {
    const me = await auth(req, env);
    const [result,earned,code,googleLinked] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE referred_by=?').bind(me.id).first(),
      env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM wallet_entries WHERE user_id=? AND amount>0 AND reference_type IN (\'task\',\'pubcrypto_task\',\'referral\',\'checkin\',\'shop_order\',\'link_race\')').bind(me.id).first(),
      deviceCode(req,env),googleForUser(env,me.id)
    ]);
    const ip=clientIP(req);
    // Bổ sung nhật ký IP hiện tại một lần/ngày theo tài khoản, IP và mã.
    const seen=await env.DB.prepare("SELECT id FROM risk_events WHERE user_id=? AND device_code=? AND ip=? AND event_type='device_seen' AND created_at>=datetime('now','-1 day') LIMIT 1").bind(me.id,code,ip).first();
    if(!seen)await event(env,req,'device_seen',me.id,browserDeviceId(req)?'browser_id':'temporary');
    return json({ user: me, balance: await wallet(env, me.id), earned: earned.n, referral_count: result.n,
      ip, device_code: code, device_registered: Boolean(browserDeviceId(req)),
      google_linked:Boolean(googleLinked) });
  }
  if (m === 'POST' && p === '/api/me/ipv4-report') {
    const me = await auth(req, env), body = await readBody(req);
    const reported = str(body.ip, 48), actual = clientIP(req);
    if (!isPublicIPv4(reported)) fail(400, 'IPv4 công khai được gửi không hợp lệ.');
    // Nếu kết nối đến Cloudflare bằng IPv4, phải khớp chính địa chỉ Cloudflare quan sát.
    // Nếu kết nối bằng IPv6 thì đây chỉ là báo cáo từ trình duyệt, không xác minh độc lập.
    if (isPublicIPv4(actual) && reported !== actual)
      fail(409, 'IPv4 trình duyệt báo không khớp với kết nối đến máy chủ.');
    const seen = await env.DB.prepare(`SELECT id FROM risk_events
      WHERE event_type='browser_ipv4_report' AND user_id=? AND ip=? AND detail=?
       AND created_at>=datetime('now','-1 day') LIMIT 1`)
      .bind(me.id, actual, reported).first();
    if (!seen) await event(env, req, 'browser_ipv4_report', me.id, reported);
    return json({ ok:true, recorded:true, verified_by_cloudflare:reported===actual });
  }
  if (m === 'POST' && p === '/api/me/password') {
    const me = await auth(req, env), b = await readBody(req);
    ensurePassword(b.new_password);
    const oldUser = await env.DB.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(me.id).first();
    if (!await checkPassword(String(b.old_password || ''), oldUser)) fail(400, 'Mật khẩu cũ không đúng.');
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash=?,password_salt=? WHERE id=?').bind(await passwordDigest(b.new_password, salt), salt, me.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(me.id)
    ]);
    return json({ ok: true, message: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại.' }, 200,
      { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (m === 'GET' && p === '/api/tasks') {
    const me = await auth(req, env);
    const ip=clientIP(req);
    const [results,settings,used,browserCode]=await Promise.all([
      env.DB.prepare(`SELECT t.*, c.status AS my_status, CASE WHEN t.category='link' AND t.is_active=0 AND EXISTS(SELECT 1 FROM settings s WHERE s.key='task_coming_soon:'||t.id AND s.value='1') THEN 1 ELSE 0 END AS coming_soon FROM tasks t
      LEFT JOIN task_completions c ON c.task_id=t.id AND c.user_id=?
      AND c.period_key=CASE WHEN t.repeat_policy='daily' THEN ? ELSE '*' END
      WHERE (t.is_active=1 OR (t.category='link' AND EXISTS(SELECT 1 FROM settings s WHERE s.key='task_coming_soon:'||t.id AND s.value='1'))) AND NOT EXISTS(SELECT 1 FROM settings s WHERE s.key='task_deleted:'||t.id) AND (t.category='link' OR (t.category='other' AND (EXISTS (SELECT 1 FROM settings s WHERE s.key='app_referral_code:'||t.id AND s.value<>'') OR EXISTS(SELECT 1 FROM settings s WHERE s.key='gmail_task:'||t.id AND s.value='1')))) ORDER BY t.is_active DESC,t.created_at DESC LIMIT 100`).bind(me.id, vnDay()).all(),
      getSettings(env),linkIPUsage(env,ip,me.id),browserDeviceId(req)?deviceCode(req,env):''
    ]);
    const limit=0;
    const [browserUsed,ipOwners]=await Promise.all([
      linkBrowserUsage(env,browserCode,me.id),
      settings.quota_link_ip_exclusive!=='0'&&ip!=='unknown'&&ip!=='local'
       ?env.DB.prepare(`SELECT DISTINCT c.task_id FROM (${LINK_IP_OWNERS}) c JOIN tasks t ON t.id=c.task_id
        WHERE t.is_active=1 AND (${linkNetworkSQL('c.ip')})=? AND c.user_id<>?`).bind(linkNetworkPattern(ip),me.id).all()
       :{results:[]}
    ]);
    const browserLimit=0;
    const browserDenied=!browserCode?'link_browser_missing':
      settings.quota_link_device_exclusive!=='0'&&browserUsed.other>0?'link_browser_owner':null;
    const denied=null;
    const ipBlockedTasks=new Set(ipOwners.results.map(r=>r.task_id));
    // Record at most one passive warning per task/day on this network.
    if(ipBlockedTasks.size){
      const seen=await env.DB.prepare(`SELECT detail FROM risk_events WHERE user_id=? AND ip=? AND device_code=?
        AND event_type='link_ip_quota_denied' AND date(created_at,'+7 hours')=date('now','+7 hours')`).bind(me.id,ip,browserCode).all();
      const recorded=new Set(seen.results.map(r=>r.detail));
      for(const taskId of ipBlockedTasks)if(!recorded.has('link_owner:'+taskId+'|list'))
        await event(env,req,'link_ip_quota_denied',me.id,'link_owner:'+taskId+'|list');
    }
    if(browserDenied==='link_browser_owner'){
      const seen=await env.DB.prepare(`SELECT id FROM risk_events WHERE user_id=? AND ip=? AND device_code=?
        AND event_type='link_browser_quota_denied' AND detail IN ('link_browser_owner:list','link_browser_owner:list|list')
        AND date(created_at,'+7 hours')=date('now','+7 hours') LIMIT 1`).bind(me.id,ip,browserCode).first();
      if(!seen)await event(env,req,'link_browser_quota_denied',me.id,'link_browser_owner:list|list');
    }
    const [overrides,counts,linkReturnCounts,unfinishedReturns,gmailCounts]=await Promise.all([
      env.DB.prepare("SELECT key,value FROM settings WHERE key GLOB 'link_task_limit:*' OR key GLOB 'app_referral_code:*' OR key GLOB 'app_logo:*' OR key GLOB 'gmail_task:*' OR key GLOB 'gmail_daily_limit:*'").all(),
      env.DB.prepare("SELECT task_id,COUNT(*) AS n,SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending FROM task_completions WHERE user_id=? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=date('now','+7 hours') GROUP BY task_id").bind(me.id).all(),
      // Một lượt đến link đích được tính ngay khi quay về, kể cả chưa giải phép tính;
      // lượt đã gửi (kể cả bị từ chối) tính một lần, không đếm lại phiên đã tiêu thụ.
      env.DB.prepare(`SELECT task_id,SUM(n) AS n FROM (
        SELECT task_id,COUNT(*) n FROM task_completions
          WHERE user_id=? AND date(created_at,'+7 hours')=date('now','+7 hours') GROUP BY task_id
        UNION ALL
        SELECT task_id,COUNT(*) n FROM task_attempts
          WHERE user_id=? AND consumed_by IS NULL AND available_at<0
            AND date(datetime(-available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours')
          GROUP BY task_id
       ) GROUP BY task_id`).bind(me.id,me.id).all(),
      env.DB.prepare('SELECT DISTINCT task_id FROM task_attempts WHERE user_id=? AND consumed_by IS NULL AND available_at<0 AND expires_at<>0').bind(me.id).all(),
      env.DB.prepare("SELECT task_id,COUNT(*) AS n FROM task_completions WHERE user_id=? AND date(created_at,'+7 hours')=date('now','+7 hours') GROUP BY task_id").bind(me.id).all()
    ]);
    const rawOverrides=new Map(overrides.results.map(r=>[r.key,r.value]));
    const limits=new Map(overrides.results.map(r=>[r.key,int(r.value,1)]));
    const done=new Map(counts.results.map(r=>[r.task_id,{n:Number(r.n),pending:Number(r.pending||0)}]));
    const returned=new Map(linkReturnCounts.results.map(r=>[r.task_id,Number(r.n||0)]));
    const unfinished=new Set(unfinishedReturns.results.map(r=>r.task_id));
    const gmailUsed=new Map(gmailCounts.results.map(r=>[r.task_id,Number(r.n)||0]));
    const tasks=results.results.map(t=>{
      const appCode=str(rawOverrides.get('app_referral_code:'+t.id),80);
      const displayCategory=t.category==='other'&&rawOverrides.get(GMAIL_TASK_PREFIX+t.id)==='1'?'gmail':t.category==='other'&&appCode?'app':t.category;
      const gmailLimit=displayCategory==='gmail'?normalizeGmailDailyLimit(rawOverrides.get(GMAIL_DAILY_LIMIT_PREFIX+t.id)):0;
      const gmailCount=gmailUsed.get(t.id)||0;
      const max=t.category==='link'?normalizeLinkTaskLimit(limits.get('link_task_limit:'+t.id)):1;
      const entry=done.get(t.id)||{n:0,pending:0};
      const used=t.category==='link'?(returned.get(t.id)||0):entry.n;
      const blocked=t.category==='link'?(used>=max?'link_task_limit':(browserDenied||(ipBlockedTasks.has(t.id)?'link_owner':denied))):null;
      return {...t,...(displayCategory==='gmail'?{gmail_daily_limit:gmailLimit,gmail_daily_used:gmailCount,gmail_daily_remaining:gmailLimit?Math.max(0,gmailLimit-gmailCount):null}:{}),url:t.category==='link'?'':t.url,category:displayCategory,app_referral_code:displayCategory==='app'?appCode:'',app_logo:displayCategory==='app'?(rawOverrides.get(APP_LOGO_PREFIX+t.id)||''):'',link_24h_limit:max,link_24h_count:used,link_blocked:blocked,link_needs_confirmation:t.category==='link'&&unfinished.has(t.id),
        my_status:t.category==='link'&&max>1?(used>=max?(entry.pending>0?'pending':'approved'):null):t.my_status};
    });
    return json({tasks,link_quota:{limit,used:used.total,blocked:denied,scope:'task',
      exclusive:settings.quota_link_ip_exclusive!=='0',reset_timezone:'Asia/Ho_Chi_Minh',reset_at_hour:0},
      browser_quota:{limit:browserLimit,used:browserUsed.total,blocked:browserDenied,
        exclusive:settings.quota_link_device_exclusive!=='0',reset_timezone:'Asia/Ho_Chi_Minh',reset_at_hour:0}});
  }
  if (m === 'GET' && p === '/api/public-paid-announcements') {
    await auth(req,env);
    // Nạp nhẹ để thẻ thanh toán tự cập nhật; chỉ giao dịch đã thanh toán >= 5.000đ.
    return json({recent_payments:await publicPaidAnnouncements(env)});
  }
  // Read-only member overview: exact totals and seven local-calendar days, independent of history pagination.
  if (m === 'GET' && p === '/api/member-overview') {
    const me=await auth(req,env);
    const at=now(),today=vnDay(at),first=vnDay(at-6*DAY);
    const active="consumed_by IS NULL AND ((available_at<0 AND expires_at<>0) OR expires_at>?)";
    const [counts,ongoing,earnings,recent,settings,partnerCounts,partnerRecent]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN status='approved' THEN 1 ELSE 0 END),0) AS approved,COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END),0) AS pending FROM task_completions WHERE user_id=?").bind(me.id).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM task_attempts WHERE user_id=? AND "+active).bind(me.id,at).first(),
      env.DB.prepare("SELECT date(created_at,'+7 hours') AS day,SUM(amount) AS lua FROM wallet_entries WHERE user_id=? AND amount>0 AND reference_type IN ('task','pubcrypto_task','referral','checkin','shop_order','link_race') AND date(created_at,'+7 hours') BETWEEN ? AND ? GROUP BY day").bind(me.id,first,today).all(),
      env.DB.prepare(`SELECT title,status,created_at,category FROM (
        SELECT t.title,c.status,c.created_at,t.category FROM task_completions c JOIN tasks t ON t.id=c.task_id WHERE c.user_id=? AND (c.status='pending' OR COALESCE(c.reviewed_at,c.created_at)>=datetime('now','-7 days'))
        UNION ALL
        SELECT t.title,'in_progress',a.created_at,t.category FROM task_attempts a JOIN tasks t ON t.id=a.task_id WHERE a.user_id=? AND ${active}
      ) ORDER BY created_at DESC LIMIT 5`).bind(me.id,me.id,at).all(),getSettings(env),
      env.DB.prepare(`SELECT COUNT(*) total,COUNT(CASE WHEN status='approved' THEN 1 END) approved,COUNT(CASE WHEN status='pending' THEN 1 END) pending FROM (${PUBCRYPTO_REVIEW_SQL}) WHERE user_id=?`).bind(me.id).first(),
      env.DB.prepare(`SELECT title,status,created_at,'link' category FROM (${PUBCRYPTO_REVIEW_SQL}) WHERE user_id=? ORDER BY created_at DESC LIMIT 5`).bind(me.id).all()
    ]);
    const byDay=new Map(earnings.results.map(r=>[r.day,Number(r.lua)||0]));
    const days=Array.from({length:7},(_,i)=>{const day=vnDay(at-(6-i)*DAY);return {day,lua:byDay.get(day)||0};});
    return json({total:Number(counts.total)+Number(ongoing.n)+Number(partnerCounts.total),approved:Number(counts.approved)+Number(partnerCounts.approved),pending:Number(counts.pending)+Number(partnerCounts.pending),in_progress:Number(ongoing.n),days,recent:mergeMemberTaskHistory(recent.results,partnerRecent.results).slice(0,5),telegram_group_url:telegramCommunity(settings),announcement:settings.announcement,announcement_popup:announcementPopup(settings),min_withdraw_lua:withdrawalMinimumVnd(settings)*int(settings.lua_per_vnd)});
  }
  if (m === 'GET' && p === '/api/task-dashboard') {
    const me=await auth(req,env),at=now(),today=vnDay(at),weekStart=vnWeekStart(at);
    const weekStartUtc=new Date(Date.parse(weekStart+'T00:00:00+07:00')).toISOString().slice(0,19).replace('T',' ');
    const weekEndUtc=new Date(Date.parse(weekStart+'T00:00:00+07:00')+7*DAY).toISOString().slice(0,19).replace('T',' ');
    const [todayLua,linkLua,submittedToday,submittedWeek,paidAnnouncements,settings,partnerStats] = await Promise.all([
      env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS n FROM wallet_entries WHERE user_id=? AND amount>0 AND reference_type IN ('task','pubcrypto_task') AND date(created_at,'+7 hours')=?").bind(me.id,today).first(),
      env.DB.prepare("SELECT COALESCE(SUM(w.amount),0) AS n FROM wallet_entries w JOIN task_completions c ON c.id=w.reference_id AND c.user_id=w.user_id JOIN tasks t ON t.id=c.task_id WHERE w.user_id=? AND w.reference_type='task' AND w.amount>0 AND c.status='approved' AND t.category='link'").bind(me.id).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE user_id=? AND status IN ('pending','approved') AND date(created_at,'+7 hours')=?").bind(me.id,today).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions c JOIN tasks t ON t.id=c.task_id WHERE c.user_id=? AND c.status IN ('pending','approved') AND t.category='link' AND c.created_at>=? AND c.created_at<?").bind(me.id,weekStartUtc,weekEndUtc).first(),
      publicPaidAnnouncements(env),getSettings(env),
      env.DB.prepare(`WITH partner AS (${PUBCRYPTO_REVIEW_SQL}) SELECT (SELECT COALESCE(SUM(w.amount),0) FROM wallet_entries w JOIN partner p ON p.trans_id=w.reference_id AND p.user_id=w.user_id WHERE w.user_id=? AND w.reference_type='pubcrypto_task' AND w.amount>0 AND p.status='approved') AS lua,COUNT(CASE WHEN status IN ('pending','approved') AND date(created_at,'+7 hours')=? THEN 1 END) AS today,COUNT(CASE WHEN status IN ('pending','approved') AND created_at>=? AND created_at<? THEN 1 END) AS week FROM partner WHERE user_id=?`).bind(me.id,today,weekStartUtc,weekEndUtc,me.id).first()
    ]);
    return json({
      task_security_notice_vi:settings.task_security_notice_vi,task_security_notice_hmn:settings.task_security_notice_hmn,
      today_lua:todayLua.n,link_lua:Number(linkLua.n)+Number(partnerStats.lua),submitted_today:Number(submittedToday.n)+Number(partnerStats.today),submitted_week:Number(submittedWeek.n)+Number(partnerStats.week),week_start:weekStart,server_now:at,
      next_reset_at:Date.parse(today+'T00:00:00+07:00')+DAY,
      ip:clientIP(req),device_code:await deviceCode(req,env),device_registered:Boolean(browserDeviceId(req)),
      // Thẻ thanh toán chỉ công khai khoản đã chi từ 5.000đ trở lên theo ngưỡng công khai cố định, độc lập với mức rút mới.
      // Giữ nguyên lịch sử giao dịch cũ (kể cả dưới 5.000đ) trong D1 và màn hình đối soát Admin.
      // Không công khai user_id hoặc số TK đầy đủ.
      recent_payments:paidAnnouncements,
      latest_payment:paidAnnouncements.length?{
        masked_account:paidAnnouncements[paidAnnouncements.length-1].masked_account,
        vnd_amount:paidAnnouncements[paidAnnouncements.length-1].vnd_amount,
        at:paidAnnouncements[paidAnnouncements.length-1].at
      }:null
    });
  }
  // Trang đích của link tĩnh: /?link_return=<task_id>.
  // Chỉ ghi nhận phiên đăng nhập đã quay về, KHÔNG xác minh quảng cáo/tiền
  // và TUYỆT ĐỐI không tự cộng Lúa. URL trang đích có thể bị mở trực tiếp.
  const returnMatch = p.match(/^\/api\/tasks\/([^/]+)\/return$/);
  if (m === 'POST' && returnMatch) {
    const me = await auth(req, env);
    const body=await readBody(req); // POST cùng nguồn gốc, không xử lý phép tính ở trình duyệt.
    // Recovery is read-only, tied to the authenticated member and exact attempt.
    const returnTaskId=returnMatch[1];
    const exactAttempt=str(body.link_session||body.attempt_id,60);
    async function savedReturn(){
      if(!exactAttempt)return null;
      const old=await env.DB.prepare('SELECT id,consumed_by FROM task_attempts WHERE id=? AND user_id=? AND task_id=?').bind(exactAttempt,me.id,returnTaskId).first();
      if(!old?.consumed_by)return null;
      const source=await getAttemptSource(env,old.id);
      if(source?.returnSession&&body.link_session!==source.returnSession)return null;
      const receipt=await env.DB.prepare('SELECT status,reward FROM task_completions WHERE id=? AND user_id=? AND task_id=?').bind(old.consumed_by,me.id,returnTaskId).first();
      return receipt?{ok:true,id:old.consumed_by,status:receipt.status,reward:receipt.reward,attempt_id:old.id,recovered:true}:null;
    }
    const receipt=await savedReturn();
    if(receipt)return json(receipt);
    const task = await env.DB.prepare("SELECT * FROM tasks WHERE id=? AND category='link' AND is_active=1")
      .bind(returnMatch[1]).first();
    if (!task) fail(404, 'Link nhiệm vụ không còn hoạt động.');
    const sourceConfig=await getTaskSource(env,task.id);
    if(!task.url&&sourceConfig.creation!=='api')fail(404,'Link nhiệm vụ không còn hoạt động.');
    if (task.review_mode !== 'manual')
      fail(409, 'Admin cần chọn chế độ duyệt thủ công cho nhiệm vụ Link trước khi sử dụng xác minh quay về.');
    let attempt = exactAttempt
      ? await env.DB.prepare('SELECT * FROM task_attempts WHERE id=? AND user_id=? AND task_id=? AND consumed_by IS NULL').bind(exactAttempt,me.id,task.id).first()
      : await env.DB.prepare('SELECT * FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND ((available_at<0 AND expires_at<>0) OR expires_at>?) ORDER BY created_at DESC,id DESC LIMIT 1').bind(me.id,task.id,now()).first();
    // A static destination has no session token. Recover only an unambiguous
    // expired attempt, never guess between multiple old starts.
    if(!attempt&&!exactAttempt&&sourceConfig.creation!=='api'){
      const candidates=await env.DB.prepare('SELECT * FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND expires_at<>0 ORDER BY created_at DESC,id DESC LIMIT 2').bind(me.id,task.id).all();
      if(candidates.results.length===1)attempt=candidates.results[0];
    }
    if (!attempt) fail(409, 'Chưa tìm được đúng phiên nhiệm vụ. Hãy giữ đường dẫn này và liên hệ Admin để đối soát; không cần làm lại ngay.');
    const sourceLink=await getAttemptSource(env,attempt.id);
    const returnIP=clientIP(req);
    if(attempt.device_code!==await deviceCode(req,env))
      fail(409,'Hãy xác minh bằng trình duyệt đã mở nhiệm vụ.');
    if(sourceLink?.returnSession&&body.link_session!==sourceLink.returnSession){
      // Missing session recovery requires independent provider evidence and one
      // unambiguous issuance; never accept a wrong token or a direct CAPTCHA answer.
      if(body.link_session||Object.hasOwn(body,'answer')||body.abandon===true)
        fail(409,'Link quay về không thuộc phiên này. Hãy mở lại đúng link nhiệm vụ đã cấp.');
      await takeLinkBudget(env,req,me.id,'return_recovery');
      const candidates=await env.DB.prepare(`SELECT a.id FROM task_attempts a
        JOIN settings s ON s.key=?||a.id
        WHERE a.user_id=? AND a.task_id=? AND a.consumed_by IS NULL
          AND (a.created_at>=datetime('now','-1 day') OR (a.available_at<0 AND a.expires_at<>0))
        LIMIT 2`).bind(ATTEMPT_SOURCE_PREFIX,me.id,task.id).all();
      const owner=sourceLink.id&&sourceLink.alias?await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('link_source_alias:'+sourceLink.id+':'+sourceLink.alias).first():null;
      let views=null;
      if(candidates.results.length===1&&candidates.results[0].id===attempt.id&&sourceLink.returnSession===attempt.id&&sourceLink.shortUrl&&owner?.value===attempt.id&&attempt.expires_at!==0){
        try{
          const current=await getSource(env,sourceLink.id,sourceLink.profile||'');
          if(current&&sourceConfig.creation==='api'&&sourceConfig.id===sourceLink.id&&(sourceConfig.method||'')===(sourceLink.method||'')&&sourceConfigKey(current)===(sourceLink.source_key||SOURCE_PREFIX+sourceLink.id)&&JSON.stringify(current)===sourceLink.config&&viewReady(env,current))
            views=await checkSourceView(current,sourceLink.alias,sourceToken(env,current,'view'));
        }catch{}
      }
      if(Number.isSafeInteger(views)&&views>0&&(sourceLink.baseline==null||views>sourceLink.baseline)){
        // Mark BEFORE returning the session. The immediate claim stays pending;
        // a separate eligible cron check can reconcile the original alias.
        // No quota or wallet changes at this stage.
        const marked=await env.DB.prepare(`INSERT INTO settings(key,value)
          SELECT ?, '1' WHERE EXISTS(SELECT 1 FROM task_attempts WHERE id=? AND user_id=? AND task_id=? AND consumed_by IS NULL AND device_code=? AND expires_at<>0)
          AND (SELECT COUNT(*) FROM task_attempts a JOIN settings s ON s.key=?||a.id WHERE a.user_id=? AND a.task_id=? AND a.consumed_by IS NULL AND (a.created_at>=datetime('now','-1 day') OR (a.available_at<0 AND a.expires_at<>0)))=1
          ON CONFLICT(key) DO UPDATE SET value='1'`)
          .bind('link_return_recovery:'+attempt.id,attempt.id,me.id,task.id,attempt.device_code,ATTEMPT_SOURCE_PREFIX,me.id,task.id).run();
        if(marked.meta?.changes)return json({ok:true,recovered_session:attempt.id});
      }
      const detail='attempt:'+attempt.id+'; nguồn:'+sourceLink.id+'; alias:'+sourceLink.alias;
      if(!await env.DB.prepare("SELECT id FROM risk_events WHERE user_id=? AND event_type='link_return_missing_session' AND detail=? LIMIT 1").bind(me.id,detail).first())
        await event(env,req,'link_return_missing_session',me.id,detail).catch(()=>{});
      fail(409,'Link quay về thiếu mã phiên. Lượt đã cấp vẫn được giữ. Hãy giữ trang này và liên hệ Admin để đối soát; không cần làm lại ngay.',{link_session_missing:true});
    }
    let recoverRetired=false;
    if(attempt.available_at>=0&&attempt.expires_at===0){
      // The exact issued alias may finish after the member starts another Link.
      // Recover its own evidence only, never attribute it to the replacement.
      // Failed issuances, unbound/static URLs and old replay attempts are excluded.
      const aliasOwner=sourceLink?.id&&sourceLink?.alias
        ?await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('link_source_alias:'+sourceLink.id+':'+sourceLink.alias).first():null;
      recoverRetired=Boolean(exactAttempt&&sourceLink?.returnSession===attempt.id&&body.link_session===attempt.id&&sourceLink?.shortUrl&&aliasOwner?.value===attempt.id&&attempt.available_at>0&&attempt.available_at<=now()&&attempt.available_at+86400000>now());
      if(!recoverRetired)
        fail(409,'Phiên Link cũ không còn hiệu lực. Quay lại nhiệm vụ để tiếp tục lượt hợp lệ.',{link_session_retired:true});
    }
    if(sourceConfig.creation==='api'&&!sourceLink)fail(409,'Phiên chưa được cấp link riêng. Hãy bắt đầu lại.');
    // Once the confirmation is open, the same account and browser may resume on a different IP.
    // Keep attempt.ip pinned to the original reservation for all quota checks.
    if(attempt.available_at<0&&attempt.expires_at===0){
      if(body.abandon===true)return json({ok:true,status:'abandoned'});
      fail(409,'Bạn đã xác nhận bỏ lượt này. Lượt vẫn được ghi nhận, không nhận Lúa.',{confirmation_abandoned:true});
    }
    if(body.abandon===true){
      if(!exactAttempt||attempt.available_at>=0)fail(409,'Chỉ có thể bỏ phiên xác minh đã quay về.');
      // Same row as the reward claim: only one of abandon or consume can win.
      const abandoned=await env.DB.prepare('UPDATE task_attempts SET expires_at=0 WHERE id=? AND user_id=? AND task_id=? AND available_at<0 AND consumed_by IS NULL')
        .bind(attempt.id,me.id,task.id).run();
      if(!abandoned.meta?.changes){
        const receipt=await savedReturn();
        if(receipt)return json(receipt);
        fail(409,'Phiên đã thay đổi. Hãy thử lại để kiểm tra kết quả.');
      }
      return json({ok:true,status:'abandoned'});
    }
    if(attempt.available_at<0&&attempt.expires_at!==LINK_CONFIRM_OPEN){
      // Legacy 60-minute claims remain owned by the original account and browser.
      // Reopen confirmation only; the claim still checks all quotas and provider evidence.
      if(attempt.expires_at<=now())await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind('link_return_recovery:'+attempt.id,'1').run();
      await env.DB.prepare('UPDATE task_attempts SET expires_at=? WHERE id=? AND consumed_by IS NULL AND available_at=? AND expires_at<>0').bind(LINK_CONFIRM_OPEN,attempt.id,attempt.available_at).run();
      attempt.expires_at=LINK_CONFIRM_OPEN;
    }
    const hasAnswer=Object.prototype.hasOwnProperty.call(body,'answer');
    // Ghi một lượt quay về CHỈ MỘT LẦN mỗi phiên, ngay lúc khách đến trang đích.
    // Nhiều lần tải lại cùng phiên không tăng 0/2 -> 1/2 nhiều lần; CAPTCHA
    // có thể mở lại trong phiên để người dùng thật không mất lượt vì reload.
    if(attempt.available_at>=0){
      if(hasAnswer)
        fail(409,'Chưa xác nhận được phiên thực hiện. Hãy bắt đầu nhiệm vụ từ Trạm Có Lúa rồi làm theo hướng dẫn.');
      const perTaskLimit=await linkTaskPerAccountLimit(env,task);
      if(await linkReturnUsage(env,me.id,task.id)>=perTaskLimit)
        fail(429,'Bạn đã sử dụng hết số lượt của nhiệm vụ này hôm nay. Lượt mới mở lúc 00:00 (giờ Việt Nam).');
      // Preserve the server-owned original reservation, never move quota to the current network.
      const arrivalSettings=await getSettings(env);
      await linkIPQuota(env,req,me.id,task,arrivalSettings,'return',attempt.ip);
      await linkBrowserQuota(env,req,me.id,task,arrivalSettings,'return');
      const arrivalConflict=linkStartConflictArgs(arrivalSettings,me.id,task.id,attempt.ip,attempt.device_code,now());
      const arrivedAt=now();
      const late=attempt.expires_at<=arrivedAt;
      if(late){
        // A recovered old link is evidence for manual reconciliation only.
        // Do not guess an API session or accept a link that was never issued.
        if(sourceConfig.creation==='api'&&(!exactAttempt||!sourceLink?.returnSession||!sourceLink.alias))
          fail(409,'Không đủ dữ liệu phiên Link đã cấp. Hãy liên hệ Admin để đối soát.');
        await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING')
          .bind('link_return_recovery:'+attempt.id,'1').run();
      }
      const mark=await env.DB.prepare(`UPDATE task_attempts SET available_at=?,expires_at=?
        WHERE id=? AND user_id=? AND consumed_by IS NULL AND available_at>=0 AND (expires_at<>0 OR (?=1 AND expires_at=0 AND available_at>0 AND available_at+86400000>?))
          AND NOT EXISTS (SELECT 1 FROM task_attempts x WHERE x.user_id=? AND x.task_id=? AND x.id<>? AND x.consumed_by IS NULL AND x.available_at<0 AND x.expires_at<>0)
          AND ((SELECT COUNT(*) FROM task_completions WHERE user_id=? AND task_id=? AND date(created_at,'+7 hours')=date('now','+7 hours'))
            + (SELECT COUNT(*) FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND available_at<0
              AND date(datetime(-available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours'))) < ?
          AND (${LINK_START_CONFLICT}) IS NULL`)
        .bind(-arrivedAt,LINK_CONFIRM_OPEN,attempt.id,me.id,recoverRetired?1:0,arrivedAt,me.id,task.id,attempt.id,me.id,task.id,me.id,task.id,perTaskLimit,...arrivalConflict).run();
      if(!mark.meta?.changes){
        const same=await env.DB.prepare('SELECT * FROM task_attempts WHERE id=? AND user_id=? AND consumed_by IS NULL AND available_at<0 AND expires_at<>0 AND device_code=?').bind(attempt.id,me.id,attempt.device_code).first();
        if(!same){
          await denyLinkStartConflict(env,req,me.id,task.id,arrivalConflict,'return');
          const receipt=await savedReturn();
          if(receipt)return json(receipt);
          fail(409,'Bạn còn phiên xác minh khác hoặc phiên đã thay đổi. Hãy giữ Link và liên hệ Admin nếu chưa thấy kết quả.');
        }
        attempt=same;
      }else{
        if(attempt.ip!==returnIP)await event(env,req,'link_return_network_changed',me.id,'attempt:'+attempt.id).catch(()=>{});
        attempt.available_at=-arrivedAt;
        attempt.expires_at=LINK_CONFIRM_OPEN;
        if(recoverRetired)await event(env,req,'link_retired_return_recovered',me.id,'attempt:'+attempt.id).catch(()=>{});
      }
    }
    // Lượt quay về sớm bất thường cần được Admin xem xét. Người dùng có thể
    // mở trực tiếp link đích sau khi Bắt đầu; thời gian không chứng minh đã vượt link.
    const startedAt=Date.parse(String(attempt.created_at||'').replace(' ','T')+'Z');
    const secondsSinceStart=Number.isFinite(startedAt)?Math.max(0,Math.floor((now()-startedAt)/1000)):null;
    const riskKey='attempt:'+attempt.id;
    if(secondsSinceStart!==null&&secondsSinceStart<LINK_RETURN_FAST_SECONDS){
      const marked=await env.DB.prepare(
        "SELECT id FROM risk_events WHERE user_id=? AND event_type='link_return_too_fast' AND detail=? LIMIT 1"
      ).bind(me.id,riskKey).first();
      if(!marked)await event(env,req,'link_return_too_fast',me.id,riskKey);
    }
    // Lần đến trang đích đã được đếm; hiển thị phép tính không tự cộng Lúa.
    // Nạp lại link cùng phiên chỉ lấy lại phép tính, không tạo thêm lượt quay về.
    if (!hasAnswer){
      // Display metadata only: an accepted return session is not proof of provider revenue.
      // Return the masked observed network, not the stored IP used for quota ownership.
      const maskedIP=/^\d{1,3}(\.\d{1,3}){3}$/.test(returnIP)
        ? returnIP.split('.').slice(0,3).join('.')+'.•••'
        : /^[0-9a-f:]+$/i.test(returnIP)&&returnIP.includes(':')
          ? returnIP.split(':').filter(Boolean).slice(0,2).join(':')+':…' : '';
      const country=/^[A-Z]{2}$/.test(String(req.cf?.country||''))?req.cf.country:'';
      return json({ok:true,challenge:true,a:attempt.captcha_a,b:attempt.captcha_b,
        attempt_id:attempt.id,expires_at:attempt.expires_at,session_verified:true,observed_ip_masked:maskedIP,observed_country:country});
    }
    await takeLinkBudget(env,req,me.id,'answer');
    if (!/^\d+$/.test(String(body.answer)) ||
        Number(body.answer)!==attempt.captcha_a+attempt.captcha_b) {
      const a=rand(),b=rand();
      await env.DB.prepare('UPDATE task_attempts SET captcha_a=?,captcha_b=? WHERE id=? AND consumed_by IS NULL')
        .bind(a,b,attempt.id).run();
      await event(env,req,'captcha_wrong',me.id,'link_return:'+task.id);
      fail(422,'Phép tính chưa đúng. Hãy giải phép tính mới.',{a,b});
    }
    const settings=await getSettings(env);
    const quota=await taskQuota(env,req,me.id,settings,'link');
    // Charge the stored reservation network even if Wi-Fi/4G changes during CAPTCHA.
    // The actual new IP is recorded separately, not used to move or reset the reserved quota.
    const confirmationIP=attempt.ip;
    const link=await linkIPQuota(env,req,me.id,task,settings,'submit',confirmationIP);
    const browserLink=await linkBrowserQuota(env,req,me.id,task,settings,'submit');
    const completionId=id();
    const completionPeriod=link.perTask>1?'link24:'+completionId:period(task);
    const fastReturn=await env.DB.prepare(
      "SELECT id FROM risk_events WHERE user_id=? AND event_type='link_return_too_fast' AND detail=? LIMIT 1"
    ).bind(me.id,riskKey).first();
    const recoveredLate=Boolean(await env.DB.prepare('SELECT key FROM settings WHERE key=?').bind('link_return_recovery:'+attempt.id).first())||vnDay(-attempt.available_at)!==vnDay();
    let sourceAudit='',views=null,verifiedSource=null;
    if(sourceLink){
      if(['api_view','api_auto'].includes(sourceLink.verification))try{
        const source=await getSource(env,sourceLink.id,sourceLink.profile||'');
        if(source&&sourceConfigKey(source)===(sourceLink.source_key||SOURCE_PREFIX+sourceLink.id)&&JSON.stringify(source)===sourceLink.config){views=await checkSourceView(source,sourceLink.alias,sourceToken(env,source,'view'));verifiedSource=source;}
      }catch{}
      sourceAudit='; Nguồn: '+sourceLink.id+'; Alias: '+sourceLink.alias+'; View API: '+(views===null?'Chưa xác nhận':views)+' (chờ đối soát doanh thu)';
    }
    const risk=await safeLinkRiskAssessment(env,me.id,linkObservationTags(req,null).tags.length>0,attempt.id);
    const evidence='[LINK_RETURN_V1] Thành viên đã quay về và giải phép tính trên Trạm Có Lúa (không phải xác nhận lượt xem hoặc doanh thu của bên rút gọn). Phiên: ' +
      attempt.id + '; UTC: ' + new Date().toISOString() +
      (fastReturn?' [LINK_RETURN_FAST_V1] Cảnh báo: phiên quay về trong dưới 20 giây, cần đối soát riêng.':'')+(recoveredLate?' [LINK_RETURN_RECOVERED_V1] Phiên được khôi phục hoặc xác minh qua ngày; cần đối soát lại.':'')+sourceAudit+linkRiskEvidence(risk);
    const batch=await env.DB.batch([
      env.DB.prepare(TASK_CLAIM_UPDATE)
        .bind(completionId,attempt.id,me.id,now(),now(),task.category,
          quota.maxUser,me.id,quota.day,quota.maxUser,
          quota.maxIP,quota.ip,me.id,quota.day,quota.maxIP,
          quota.maxDevice,quota.device,me.id,quota.day,quota.maxDevice,
          link.enabled,link.ip,link.limit,
          link.owner,link.ip,me.id,
          link.perTask,me.id,task.id,link.perTask,
          browserLink.enabled,browserLink.code,browserLink.limit,
          browserLink.owner,browserLink.code,me.id),
      env.DB.prepare(
        'INSERT OR IGNORE INTO task_completions (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code) ' +
        "SELECT ?,?,?,?,'pending',?,?,?,? FROM task_attempts WHERE id=? AND user_id=? AND consumed_by=?"
      ).bind(completionId,me.id,task.id,completionPeriod,task.reward,evidence,
        confirmationIP,await deviceCode(req,env),attempt.id,me.id,completionId)
    ]);
    if (!batch[0].meta?.changes || !batch[1].meta?.changes){
      const existing=await savedReturn();
      if(existing)return json(existing);
      fail(409, 'Lượt thực hiện đã được ghi nhận hoặc đã hết hạn mức. Không cộng Lúa trùng.');
    }
    await recordTaskDevice(env, req, me.id, attempt.id, 'submit');
    if(confirmationIP!==returnIP)await event(env,req,'link_confirmation_network_changed',me.id,'attempt:'+attempt.id).catch(()=>{});
    if(!risk.hold&&!recoveredLate&&sourceLink?.verification==='api_auto'&&sourceConfig.verification==='api_auto'&&autoRewardEligible({views,baseline:sourceLink.baseline,fastReturn:Boolean(fastReturn),confirmed:autoRewardEnabled(env,verifiedSource),unchanged:sourceConfig.id===sourceLink.id&&(sourceConfig.method||'')===(sourceLink.method||'')})){
      // Re-check current settings, task and user inside the atomic write; no client-supplied view.
      const approved=await env.DB.batch([
        env.DB.prepare(`UPDATE task_completions SET status='approved',reviewed_at=CURRENT_TIMESTAMP,evidence=evidence||' [API_AUTO_V1] Đã xét tự động theo nguồn được xác nhận.' WHERE id=? AND status='pending'
          AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='active')
          AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND is_active=1 AND category='link')
          AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)
          AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)`).bind(completionId,me.id,task.id,TASK_SOURCE_PREFIX+task.id,JSON.stringify(sourceConfig),sourceLink.source_key||SOURCE_PREFIX+sourceLink.id,sourceLink.config),
        env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
          SELECT ?,user_id,reward,'Tự động xác minh nguồn link','task',id FROM task_completions WHERE id=? AND status='approved' AND instr(evidence,'[API_AUTO_V1]')>0
          ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`).bind(id(),completionId)
      ]);
      if(approved[0].meta?.changes){await giveReferral(env,me.id,settings);return json({ok:true,id:completionId,status:'approved',reward:task.reward,message:'Đã xác minh lượt hợp lệ và cộng Lúa.'});}
    }
    return json({ok:true,id:completionId,status:'pending',reward:task.reward,
      message:'Đã nhận yêu cầu xác minh. Đang chờ Admin đối soát; chưa cộng Lúa.'});
  }
  if(m==='GET'&&p==='/api/tasks/gmail/history'){
    const me=await auth(req,env);
    const raw=u.searchParams.get('page')||'1',page=Number(raw),pageSize=20;
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(page)||page<1||page>1000000)fail(400,'Trang lịch sử không hợp lệ.');
    const rows=await env.DB.prepare(`SELECT c.id,c.user_id,c.task_id,c.status,c.reward,c.evidence,c.created_at,c.reviewed_at,t.title
      FROM task_completions c JOIN tasks t ON t.id=c.task_id WHERE c.user_id=?
       AND (c.period_key LIKE 'gmail:%' OR substr(c.evidence,1,15)='GMAIL_PROOF_V1|' OR c.id IN
        (SELECT value FROM settings WHERE key LIKE 'gmail_account_claim:%'))
       AND (c.status='pending' OR COALESCE(c.reviewed_at,c.created_at)>=datetime('now','-7 days'))
      ORDER BY c.created_at DESC,c.id DESC LIMIT ? OFFSET ?`).bind(me.id,pageSize+1,(page-1)*pageSize).all();
    const submissions=[];
    for(const c of rows.results.slice(0,pageSize)){
      const proof=await openGmailProof(env,c.evidence,c);
      submissions.push({id:c.id,task_id:c.task_id,title:c.title,gmail_email:proof?.email||'',status:c.status,reward:c.reward,created_at:c.created_at,reviewed_at:c.reviewed_at});
    }
    return json({submissions,page,page_size:pageSize,has_more:rows.results.length>pageSize});
  }
  const startMatch = p.match(/^\/api\/tasks\/([^/]+)\/start$/);
  if (m === 'POST' && startMatch) {
    const me = await auth(req, env), task = await env.DB.prepare('SELECT * FROM tasks WHERE id=? AND is_active=1').bind(startMatch[1]).first();
    if (!task) fail(404, 'Nhiệm vụ không còn hoạt động.');
    task.category=await resolveTaskCategory(env,task);
    if(task.category==='gmail')return json({category:'gmail',direct_submission:true,review_mode:'manual',reward:task.reward});
    // A returned attempt has already reserved a daily slot. Resume it before checking
    // new-start quotas; the existing CAPTCHA submission still enforces all claim quotas.
    if(task.category==='link'){
      const unfinished=await env.DB.prepare('SELECT * FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND available_at<0 AND expires_at<>0 ORDER BY available_at ASC,id DESC LIMIT 1').bind(me.id,task.id).first();
      if(unfinished){
        if(unfinished.device_code!==await deviceCode(req,env))
          fail(409,'Bạn còn lượt chưa xác minh. Hãy dùng lại trình duyệt ban đầu hoặc liên hệ Admin. Lượt cũ vẫn được giữ.');
        const assigned=await getAttemptSource(env,unfinished.id);
        const query=new URLSearchParams({link_return:task.id,return_attempt:unfinished.id});
        if(assigned?.returnSession)query.set('link_session',assigned.returnSession);
        return json({attempt_id:unfinished.id,category:'link',review_mode:'manual',resume_confirmation:true,task_url:'https://nhiemvu.click/verify-link?'+query.toString()});
      }
    }
    if(await linkTaskPerAccountLimit(env,task)<=1){
      const existing=await env.DB.prepare('SELECT id FROM task_completions WHERE user_id=? AND task_id=? AND period_key=?')
        .bind(me.id,task.id,period(task)).first();
      if(existing)fail(409,'Bạn đã nhận hoặc gửi yêu cầu cho nhiệm vụ này trong kỳ.');
    }
    const settings=await getSettings(env);
    await taskQuota(env,req,me.id,settings,task.category);
    await linkIPQuota(env,req,me.id,task,settings,'start');
    await linkBrowserQuota(env,req,me.id,task,settings,'start');
    if(task.category==='link'&&await linkReturnUsage(env,me.id,task.id)>=await linkTaskPerAccountLimit(env,task))
      fail(429,'Bạn đã sử dụng hết số lượt của nhiệm vụ này hôm nay. Lượt mới mở lúc 00:00 (giờ Việt Nam).');
    const sourceConfig=task.category==='link'?await getTaskSource(env,task.id):{creation:'manual'};
    const source=sourceConfig.creation==='api'?await getSource(env,sourceConfig.id,sourceConfig.method):null;
    if(sourceConfig.creation==='api'&&(!sourceReady(env,source)||task.review_mode!=='manual'))fail(409,'Nguồn API chưa sẵn sàng.');
    if(task.category==='app'){
      const ongoing=await env.DB.prepare('SELECT id,captcha_a,captcha_b,available_at,expires_at FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1')
        .bind(me.id,task.id,now()).first();
      if(ongoing)return json({attempt_id:ongoing.id,a:ongoing.captcha_a,b:ongoing.captcha_b,
        available_at:ongoing.available_at,expires_in_seconds:Math.max(1,Math.ceil((ongoing.expires_at-now())/1000)),
        review_mode:task.review_mode,category:task.category,task_url:task.url,
        app_no_photo:await isColorSortReferralTask(env,task),app_simple_confirmation:await appSimpleConfirmation(env,task),resumed:true});
    }
    // Link retries before return do not consume a start-frequency budget.
    // Keep the existing start throttle for non-Link tasks and the separate CAPTCHA budget.
    if(task.category!=='link'){
      const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM task_attempts WHERE user_id=? AND created_at>=datetime('now','-15 minutes')").bind(me.id).first();
      if (count.n >= 30) { await event(env, req, 'too_many_task_starts', me.id); fail(429, 'Bạn mở nhiệm vụ quá nhiều lần. Vui lòng thử lại sau.'); }
    }
    // No new external URL or provider API call until the network check passes.
    // Resume of a previously returned confirmation is deliberately not a new issuance.
    let startObservation=null;
    if(task.category==='link'&&settings.link_proxy_enabled==='1'){
      const check=await checkLinkProxy(env.IPAPI_API_KEY,clientIP(req));
      startObservation=check;
      await recordLinkObservation(env,req,me.id,task.id,check);
      if(check.status!=='clear'){
        const blocked=check.status==='blocked';
        await event(env,req,blocked?'link_proxy_blocked':'link_proxy_unavailable',me.id,check.reason+':'+task.id+'|start');
        if(blocked)fail(403,'Kết nối bị nhận diện là VPN, Proxy hoặc Tor. Vui lòng tắt công cụ đổi IP rồi thử lại.',{network_check:'blocked'});
        fail(503,'Chưa kiểm tra được kết nối mạng. Tạm dừng cấp Link để bảo vệ lượt truy cập. Vui lòng thử lại sau.',{network_check:'unavailable'});
      }
    }
    if(task.category==='link'&&settings.link_proxy_enabled!=='1')await recordLinkObservation(env,req,me.id,task.id,null);
    let replaceAttempt=null;
    const startBody=task.category==='link'?await readBody(req):{};
    const restartUnreturned=startBody.restart_unreturned===true;
    if(task.category==='link'){
      const ongoing=await env.DB.prepare('SELECT * FROM task_attempts WHERE user_id=? AND task_id=? AND consumed_by IS NULL AND available_at>=0 AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 1').bind(me.id,task.id,now()).first();
      if(ongoing){
        if(ongoing.device_code!==await deviceCode(req,env))
          fail(409,'Bạn còn phiên Link đã mở. Hãy sử dụng trình duyệt ban đầu hoặc liên hệ Admin.');
        const existing=source?await getAttemptSource(env,ongoing.id):null;
        if(source&&!existing?.shortUrl)fail(409,'Phiên đang được cấp Link hoặc chưa có phản hồi từ đối tác. Vui lòng thử lại sau.');
        if(source&&(existing.id!==source.id||existing.config!==JSON.stringify(source)))fail(409,'Cấu hình nguồn đã thay đổi. Hãy giữ Link cũ và liên hệ Admin.');
        if(restartUnreturned||ongoing.ip!==clientIP(req)){
          // Explicit member restart before CAPTCHA, or network change: atomically retire old session.
          replaceAttempt=ongoing;
        }else{
        const url=existing?.shortUrl||task.url;
        await denyLinkStartConflict(env,req,me.id,task.id,linkStartConflictArgs(settings,me.id,task.id,clientIP(req),ongoing.device_code,now()));
        return json({attempt_id:ongoing.id,a:ongoing.captcha_a,b:ongoing.captcha_b,available_at:ongoing.available_at,expires_in_seconds:Math.max(1,Math.ceil((ongoing.expires_at-now())/1000)),review_mode:task.review_mode,category:'link',task_url:url,resumed:true});
        }
      }
    }
    if(task.category==='link')await requireRiskChallenge(env,req,me.id,task.id,startBody);
    const startedNow=now();
    const a = rand(), b = rand(), attempt = id(), available = startedNow + (task.category === 'video' ? task.min_seconds * 1000 : 0);
    // Khách có thể tìm mã trên Google lâu: Link được phép quay về trong 24 giờ.
    // Video và các nhiệm vụ khác giữ nguyên thời hạn 20 phút.
    const attemptSeconds=task.category==='app'?7*86400:task.category==='link'?86400:1200;
    const startIP=clientIP(req),startCode=await deviceCode(req,env);
    const baseArgs=[attempt,me.id,task.id,a,b,available,startedNow+attemptSeconds*1000,startIP,startCode];
    if(task.category==='link'){
      const conflictArgs=linkStartConflictArgs(settings,me.id,task.id,startIP,startCode,startedNow);
      const sourceId=sourceConfig.id||'';
      // Early rejection is for clarity; the INSERT below is the actual atomic gate.
      await denyLinkStartConflict(env,req,me.id,task.id,conflictArgs);
      const reserve=env.DB.prepare(`INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,ip,device_code)
        SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (
         SELECT 1 FROM task_attempts WHERE user_id=? AND task_id=? AND id<>? AND consumed_by IS NULL AND ((available_at<0 AND expires_at<>0) OR expires_at>?)
        ) AND (?='' OR EXISTS(SELECT 1 FROM task_attempts WHERE id=? AND user_id=? AND task_id=? AND device_code=? AND (ip<>? OR ?=1) AND consumed_by IS NULL AND available_at>=0 AND expires_at>?)) AND (${LINK_START_CONFLICT}) IS NULL
          AND COALESCE((SELECT json_extract(value,'$.id') FROM settings WHERE key=?),'')=?`)
        .bind(...baseArgs,me.id,task.id,replaceAttempt?.id||'',startedNow,replaceAttempt?.id||'',replaceAttempt?.id||'',me.id,task.id,startCode,startIP,restartUnreturned?1:0,startedNow,...conflictArgs,TASK_SOURCE_PREFIX+task.id,sourceId);
      // D1 batch is transactional: a rejected replacement never cancels the existing attempt.
      const writes=await env.DB.batch([reserve,
        ...(replaceAttempt?[env.DB.prepare('UPDATE task_attempts SET expires_at=0 WHERE id=? AND user_id=? AND task_id=? AND consumed_by IS NULL AND available_at>=0 AND EXISTS(SELECT 1 FROM task_attempts WHERE id=?)').bind(replaceAttempt.id,me.id,task.id,attempt)]:[])]);
      if(writes[0].meta?.changes&&replaceAttempt)await event(env,req,replaceAttempt.ip===startIP?'link_restart_unreturned':'link_restart_network_changed',me.id,'attempt:'+replaceAttempt.id+'|new:'+attempt).catch(()=>{});
      if(!writes[0].meta?.changes){
        await denyLinkStartConflict(env,req,me.id,task.id,conflictArgs);
        fail(409,'Đang có yêu cầu cấp link hoặc lượt chờ xác minh. Không tạo thêm link.');
      }
    }else{
      await env.DB.prepare(`INSERT INTO task_attempts(id,user_id,task_id,captcha_a,captcha_b,available_at,expires_at,ip,device_code)
        VALUES(?,?,?,?,?,?,?,?,?)`).bind(...baseArgs).run();
    }
    // Preserve the coarse advisory signal with this specific issued session, even if the member returns hours later.
    if(task.category==='link'&&linkObservationTags(req,startObservation).tags.length)
      await event(env,req,'af4_attempt_observation',me.id,'attempt:'+attempt).catch(()=>{});
    let assignedUrl=task.url;
    if(source){
      try{
        const returnSession=attempt;
        // Keep identifiers in the path so a provider cannot lose just the second query parameter.
        const destination='https://nhiemvu.click/verify-link/'+encodeURIComponent(task.id)+'/'+encodeURIComponent(returnSession);
        const label=await reserveSourceLabel(env,source,attempt);
        const link=await createSourceLink(source,destination,sourceToken(env,source),fetch,label);
        let baseline=null;
        if(sourceConfig.verification==='api_auto'&&autoRewardEnabled(env,source))try{baseline=await checkSourceView(source,link.alias,sourceToken(env,source,'view'));}catch{}
        // Alias cannot be assigned to two attempts. No fallback to a shared link.
        const current=await env.DB.prepare('SELECT id FROM task_attempts WHERE id=? AND consumed_by IS NULL AND expires_at>?').bind(attempt,now()).first();
        if(!current)throw Error('Phiên đã thay đổi');
        const aliasKey='link_source_alias:'+source.id+':'+link.alias;
        if(await env.DB.prepare('SELECT key FROM settings WHERE key=?').bind(aliasKey).first())throw new SourceDiagnosticError('Nhà cung cấp trả lại Alias đã cấp. Không thể sử dụng chung link.');
        await env.DB.batch([
          env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind(aliasKey,attempt),
          env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind(ATTEMPT_SOURCE_PREFIX+attempt,JSON.stringify({id:source.id,...link,config:JSON.stringify(source),verification:sourceConfig.verification,baseline,returnSession,...(sourceConfig.method?{method:sourceConfig.method}:{}),...(source.profile_method?{profile:source.profile_method,source_key:sourceConfigKey(source)}:{})}))
        ]);
        assignedUrl=link.shortUrl;
      }catch(error){
        // No URL was returned to the member. Retire only an unreturned session
        // without a persisted provider snapshot. Keep the audit row and rate limit;
        // never auto-retry or reuse a possibly-created upstream alias.
        const reason=error instanceof SourceDiagnosticError?error.message:'Không lưu được phiên hoặc Alias đã tồn tại.';
        await env.DB.prepare(`UPDATE task_attempts SET expires_at=0
          WHERE id=? AND user_id=? AND consumed_by IS NULL AND available_at>=0
          AND NOT EXISTS(SELECT 1 FROM settings WHERE key=?)`)
          .bind(attempt,me.id,ATTEMPT_SOURCE_PREFIX+attempt).run();
        await event(env,req,'link_source_create_failed',me.id,'Nguồn '+source.id+': '+reason).catch(()=>{});
        fail(502,'Chưa cấp được link riêng. Bạn có thể thử lại. '+reason);
      }
    }
    await recordTaskDevice(env, req, me.id, attempt, 'start');
    if(task.category==='link'&&browserDeviceId(req)){
      // Record actual issuance as well as /me visits, without collecting a hardware fingerprint.
      await env.DB.prepare(`INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code)
        SELECT ?,?,'device_seen','browser_id',?,? WHERE NOT EXISTS(SELECT 1 FROM risk_events WHERE user_id=? AND event_type='device_seen' AND detail='browser_id' AND ip=? AND device_code=? AND created_at>=datetime('now','-1 day'))`)
       .bind(id(),me.id,startIP,startCode,me.id,startIP,startCode).run().catch(()=>{});
    }
    return json({ attempt_id: attempt, a, b, available_at: available, expires_in_seconds: attemptSeconds,
      review_mode: task.review_mode, category: task.category, task_url: assignedUrl,
      app_no_photo: await isColorSortReferralTask(env, task), app_simple_confirmation:await appSimpleConfirmation(env,task) });
  }
  const submitMatch = p.match(/^\/api\/tasks\/([^/]+)\/submit$/);
  if (m === 'POST' && submitMatch) {
    const me = await auth(req, env), body = await readBody(req, 260000), task = await env.DB.prepare('SELECT * FROM tasks WHERE id=? AND is_active=1').bind(submitMatch[1]).first();
    if (!task) fail(404, 'Nhiệm vụ đã ngừng hoạt động.');
    task.category=await resolveTaskCategory(env,task);
    if(task.category==='gmail')return submitGmailTask(env,req,me,task,body);
    const attempt = await env.DB.prepare('SELECT * FROM task_attempts WHERE id=? AND user_id=? AND task_id=?')
      .bind(str(body.attempt_id, 60), me.id, task.id).first();
    if (!attempt || attempt.consumed_by || attempt.expires_at <= now()) fail(410, 'Phiên nhiệm vụ hết hạn. Vui lòng mở lại nhiệm vụ.');
    if(task.category==='link'&&(task.review_mode==='manual'||attempt.available_at<0||(await getTaskSource(env,task.id)).creation==='api'||await getAttemptSource(env,attempt.id)))fail(409,'Nhiệm vụ Link phải xác nhận qua trang đích.');
    if (task.category === 'video' && now() < attempt.available_at) fail(425, 'Chưa đủ thời gian thực hiện nhiệm vụ.', { remaining_seconds: Math.ceil((attempt.available_at - now()) / 1000) });
    if (task.category!=='app' && (Number(body.answer) !== attempt.captcha_a + attempt.captcha_b || !/^\d+$/.test(String(body.answer)))) {
      const a = rand(), b = rand();
      await env.DB.prepare('UPDATE task_attempts SET captcha_a=?,captcha_b=? WHERE id=? AND consumed_by IS NULL').bind(a, b, attempt.id).run();
      await event(env, req, 'captcha_wrong', me.id, `task:${task.id}`);
      fail(422, 'Phép tính chưa đúng. Hãy giải phép tính mới.', { a, b });
    }
    const completionId = id();
    const colorSortNoPhoto = await isColorSortReferralTask(env, task);
    const simpleApp=await appSimpleConfirmation(env,task);
    const evidence = colorSortNoPhoto ? COLOR_SORT_NO_PHOTO : simpleApp?'[APP_CONFIRM_V1] Thành viên xác nhận đã thực hiện hướng dẫn. Chờ Admin xét duyệt.':task.category === 'app' ? appPhotoEvidence(body.evidence, body.photo) : str(body.evidence, 2000);
    if (task.category!=='app' && task.review_mode === 'manual' && evidence.length < 12) fail(400, 'Nhiệm vụ này cần bằng chứng ít nhất 12 ký tự.');
    if(task.category==='link'&&attempt.ip!==clientIP(req))
      fail(409,'IP mạng thay đổi trong lúc thực hiện link. Hãy mở nhiệm vụ lại trên mạng hiện tại.');
    const settings=await getSettings(env);
    const quota=await taskQuota(env,req,me.id,settings,task.category);
    if(task.category==='link'&&attempt.device_code!==await deviceCode(req,env))
      fail(409,'Mã trình duyệt thay đổi trong lúc làm nhiệm vụ link. Vui lòng mở lại trên cùng trình duyệt.');
    const link=await linkIPQuota(env,req,me.id,task,settings,'submit');
    const browserLink=await linkBrowserQuota(env,req,me.id,task,settings,'submit');
    const status = task.review_mode === 'manual' ? 'pending' : 'approved';
    const completionPeriod=link.perTask>1?'link24:'+completionId:period(task);
    const batch = await env.DB.batch([
      env.DB.prepare(TASK_CLAIM_UPDATE)
        .bind(completionId, attempt.id, me.id, now(), now(), task.category,
          quota.maxUser,me.id,quota.day,quota.maxUser,
          quota.maxIP,quota.ip,me.id,quota.day,quota.maxIP,
          quota.maxDevice,quota.device,me.id,quota.day,quota.maxDevice,
          link.enabled,link.ip,link.limit,
          link.owner,link.ip,me.id,
          link.perTask,me.id,task.id,link.perTask,
          browserLink.enabled,browserLink.code,browserLink.limit,
          browserLink.owner,browserLink.code,me.id),
      env.DB.prepare(`INSERT OR IGNORE INTO task_completions
        (id,user_id,task_id,period_key,status,reward,evidence,ip,device_code)
        SELECT ?,?,?,?,?,?,?,?,? FROM task_attempts
        WHERE id=? AND user_id=? AND consumed_by=?`)
        .bind(completionId, me.id, task.id, completionPeriod, status, task.reward, evidence,
          clientIP(req), await deviceCode(req, env), attempt.id, me.id, completionId),
      env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
        SELECT ?,?,?,?,'task',? WHERE EXISTS
        (SELECT 1 FROM task_completions WHERE id=? AND status='approved')
        ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
        .bind(id(), me.id, task.reward, `Nhiệm vụ: ${task.title}`, completionId, completionId)
    ]);
    if ((batch[0].meta?.changes || 0) < 1 || (batch[1].meta?.changes || 0) < 1) {
      if(task.category==='link'){
        await linkIPQuota(env,req,me.id,task,settings,'submit');
        await linkBrowserQuota(env,req,me.id,task,settings,'submit');
      }
      fail(409,'Nhiệm vụ đã được gửi hoặc nhận thưởng trước đó.');
    }
    await recordTaskDevice(env, req, me.id, attempt.id, 'submit');
    if (status === 'approved') await giveReferral(env, me.id, await getSettings(env));
    return json({ ok: true, status, reward: task.reward,
      message: status === 'approved' ? 'Đã ghi nhận Lúa vào ví.' : 'Đã gửi bằng chứng, đang chờ Admin duyệt.' });
  }
  if (m === 'GET' && p === '/api/history') {
    const me = await auth(req, env);
    const [walletEntries, completionRows, withdrawals, partnerHistory] = await Promise.all([
      env.DB.prepare("SELECT * FROM wallet_entries WHERE user_id=? AND created_at>=datetime('now','-7 days') ORDER BY created_at DESC LIMIT 80").bind(me.id).all(),
      env.DB.prepare(`SELECT c.id,c.user_id,c.task_id,c.period_key,c.status,c.reward,
            CASE WHEN substr(c.evidence,1,15)='GMAIL_PROOF_V1|' THEN '[Thông tin Gmail đã gửi]' WHEN substr(c.evidence,1,13)='APP_PHOTO_V1|' THEN '[Ảnh bằng chứng đã gửi]' WHEN c.evidence IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') THEN '[Bằng chứng đã xóa sau xét duyệt]' ELSE c.evidence END AS evidence,
            c.ip,c.device_code,c.created_at,c.reviewed_at,t.title FROM task_completions c JOIN tasks t ON t.id=c.task_id
          WHERE c.user_id=? AND (c.status='pending' OR COALESCE(c.reviewed_at,c.created_at)>=datetime('now','-7 days')) ORDER BY c.created_at DESC LIMIT 80`).bind(me.id).all(),
      env.DB.prepare(`SELECT w.*,
        COALESCE((SELECT -e.amount-w.amount FROM wallet_entries e
          WHERE e.user_id=w.user_id AND e.reference_type='withdraw_hold' AND e.reference_id=w.id LIMIT 1),0) AS fee_lua
        FROM withdrawals w WHERE w.user_id=? AND (w.status='pending' OR COALESCE(w.reviewed_at,w.created_at)>=datetime('now','-7 days')) ORDER BY w.created_at DESC LIMIT 80`).bind(me.id).all(),
      pubcryptoMemberHistory(env,me.id)
    ]);
    // Member history reports the outcome; the ledger and Admin audit retain original reasons.
    return json({ wallet_entries: walletEntries.results.map(w=>['task','pubcrypto_task'].includes(w.reference_type)&&w.amount>0?{...w,reason:'Nhiệm vụ đã duyệt'}:w),
      completions: mergeMemberTaskHistory(completionRows.results.map(c=>String(c.evidence||'').startsWith('[LINK_RETURN_V1]')?{...c,evidence:'Đã gửi xác minh nhiệm vụ'}:c),partnerHistory),
      withdrawals: await attachPayoutReferences(env,'bank',withdrawals.results.map(presentWithdrawal)) });
  }
  if (m === 'GET' && p === '/api/referrals') {
    const me = await auth(req, env);
    const result = await env.DB.prepare('SELECT name,created_at FROM users WHERE referred_by=? ORDER BY created_at DESC LIMIT 100').bind(me.id).all();
    return json({ referrals: result.results, referral_code: me.referral_code });
  }
  if (m === 'POST' && p === '/api/checkin') {
    const me = await auth(req, env), settings = await getSettings(env), reward = int(settings.checkin_reward), day = vnDay();
    const results = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO checkins(user_id,day) VALUES(?,?)').bind(me.id, day),
      // Nếu thưởng bằng 0, vẫn điểm danh nhưng không tạo dòng ví 0.
      env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
        SELECT ?,?,?, 'Điểm danh hằng ngày','checkin',? WHERE ?>0 AND EXISTS
        (SELECT 1 FROM checkins WHERE user_id=? AND day=?)
        ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
        .bind(id(), me.id, Math.max(1, reward), day, reward, me.id, day)
    ]);
    if (!results[0].meta?.changes) fail(409, 'Bạn đã điểm danh hôm nay.');
    return json({ ok: true, reward, message: 'Điểm danh thành công.' });
  }
  if (m === 'GET' && p === '/api/checkin') {
    const me = await auth(req, env);
    const check = await env.DB.prepare('SELECT day FROM checkins WHERE user_id=? AND day=?').bind(me.id, vnDay()).first();
    return json({ checked_today: !!check, today: vnDay() });
  }
  if (m === 'POST' && p === '/api/withdrawals') {
    const me = await auth(req, env), b = await readBody(req), settings = await getSettings(env);
    const rate = int(settings.lua_per_vnd), amount = Number(b.amount);
    if (settings.withdrawals_enabled !== '1' || rate <= 0) fail(403, 'Admin chưa bật chức năng rút tiền hoặc chưa đặt tỷ giá.');
    if (!positive(amount, 1000000000)) fail(400, 'Số Lúa muốn rút không hợp lệ.');
    if (amount % rate !== 0) fail(400, `Số Lúa cần chia hết cho ${rate} để quy đổi ra VNĐ.`);
    const vndAmount = amount/rate;
    const minimumVnd=withdrawalMinimumVnd(settings);
    if (vndAmount < minimumVnd)
      fail(400, `Rút tối thiểu ${minimumVnd.toLocaleString('vi-VN')}đ.`);
    const fee = withdrawalFeeFor(amount,rate,int(settings.withdrawal_fee_vnd),int(settings.payout_free_from_vnd));
    if (!Number.isSafeInteger(fee) || !Number.isSafeInteger(amount+fee) || amount+fee>1000000000)
      fail(409,'Khoản rút và phí vượt giới hạn cho phép.');
    // Máy chủ tính phí theo VNĐ; phiên bản Safari cũ hoặc khách sửa HTML không được bỏ qua phí.
    if((fee>0 || b.expected_fee_lua!==undefined) && Number(b.expected_fee_lua)!==fee)
      fail(409,'Phí rút tiền đã thay đổi. Vui lòng tải lại trang và xác nhận tổng Lúa trước khi gửi.');
    // Chọn tài khoản đã lưu: CHỈ đọc thông tin từ server của chính thành viên.
    // Không tin số tài khoản, tên hoặc kênh nhận do trình duyệt gửi khi chọn tài khoản đã lưu.
    let saved=null;
    if(b.saved_account_id){
      const savedId=str(b.saved_account_id,40);
      if(!/^[0-9a-f-]{36}$/i.test(savedId))fail(400,'Tài khoản nhận tiền đã lưu không hợp lệ.');
      saved=await env.DB.prepare(`SELECT payment_method,bank_name,account_number,account_owner
        FROM payout_accounts WHERE id=? AND user_id=?`).bind(savedId,me.id).first();
      if(!saved)fail(404,'Tài khoản nhận tiền đã lưu không còn tồn tại. Vui lòng chọn lại.');
    }
    // Khi chọn tài khoản đã lưu thì tạo snapshot để lần sửa/xóa sau không thay đổi lệnh rút đang chờ.
    const method=saved?saved.payment_method:str(b.payment_method || 'bank',20);
    // Không nhận yêu cầu ví ZaloPay mới; giao dịch cũ vẫn giữ nguyên trong D1.
    if(method!=='bank')fail(400,'Hiện chỉ hỗ trợ rút qua tài khoản ngân hàng. Vui lòng chọn ngân hàng nhận tiền.');
    const bank=saved?saved.bank_name:str(b.bank_name==='other'?b.bank_other:b.bank_name,90);
    const account=saved?saved.account_number:str(b.bank_account,40).replace(/\s/g,'');
    const owner=saved?saved.account_owner:str(b.bank_owner,100);
    const validBankAccount=bank.toLowerCase()==='bvbank'?/^[a-z0-9]{5,30}$/i.test(account):/^[0-9]{5,30}$/.test(account);
    if(bank.length<2||bank.toLowerCase()==='zalopay'||!validBankAccount||owner.length<3)
      fail(400,'Thông tin tài khoản ngân hàng chưa hợp lệ.');
    const wid = id();
    const results = await env.DB.batch([
      env.DB.prepare(`INSERT INTO withdrawals(id,user_id,amount,vnd_amount,rate_lua_per_vnd,bank_name,bank_account,bank_owner)
        SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM wallet_entries WHERE user_id=?) >= ?`)
        .bind(wid, me.id, amount, amount / rate, rate, bank, account, owner, me.id, amount+fee),
      env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
        SELECT ?,?,-?,'Giữ Lúa rút tiền (bao gồm phí)','withdraw_hold',? WHERE EXISTS
        (SELECT 1 FROM withdrawals WHERE id=? AND user_id=? AND status='pending')`)
        .bind(id(), me.id, amount+fee, wid, wid, me.id)
    ]);
    if (!results[0].meta?.changes || !results[1].meta?.changes) fail(400, 'Số dư Lúa không đủ cho khoản rút và phí xử lý.');
    const public_code=await payoutReference(env,'bank',wid);
    const telegram=await sendWithdrawalTelegram(env,{id:wid,user_id:me.id,vnd_amount:vndAmount,bank_name:bank,bank_account:account,public_code},'pending');
    return json({ ok: true, telegram, message: 'Yêu cầu rút tiền đã lưu, bao gồm phí xử lý. Đang chờ Admin duyệt.', id: wid, public_code,
      amount_lua: amount, fee_lua: fee, total_lua: amount+fee });
  }
  // -------------------- KHU VỰC ADMIN --------------------
  if (isPath(p, '/api/admin/')) {
    const admin = await auth(req, env, 'admin');
    if(m==='GET'&&p==='/api/admin/operations')return json(await operationsStatus(env,await getSettings(env)));
    if(m==='GET'&&p==='/api/admin/member-rules')return json({rules:await readMemberRules(env)});
    if(m==='PUT'&&p==='/api/admin/member-rules'){
      const body=await readBody(req,90000);
      let validated;try{validated=normalizeMemberRules(body);}catch(error){fail(400,error.message);}
      const result=await saveMemberRules(env,validated);
      await event(env,req,'admin_member_rules',admin.id,result.language).catch(()=>{});
      return json({ok:true,...result});
    }
    if(m==='POST'&&p==='/api/admin/proxy-test'){
      // Admin diagnostic only: no task attempt, reward, risk event, or provider Link creation.
      const settings=await getSettings(env),ip=clientIP(req),key=String(env.IPAPI_API_KEY||'').trim();
      const testedAt=now();
      if(key&&ip!=='unknown'&&ip!=='local'){
        const throttle=await env.DB.prepare(`INSERT INTO settings(key,value) VALUES(?,?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(settings.value AS INTEGER)<=?`)
          .bind('proxy_diagnostic_last:'+admin.id,String(testedAt),testedAt-10000).run();
        if(!throttle.meta?.changes)fail(429,'Vui lòng đợi 10 giây giữa hai lần kiểm tra API.');
      }
      const result=await checkLinkProxy(key,ip,undefined,Date.now,{fresh:true});
      return json({provider:'ipapi.is',enabled:settings.link_proxy_enabled==='1',key_configured:!!key,
        status:result.status,reason:result.reason,http_status:result.http_status||null,
        hosting:result.hosting||'unknown',
        ip,checked_at:new Date(now()).toISOString(),duration_ms:now()-testedAt});
    }
    if (m === 'GET' && p === '/api/admin/overview') {
      // Bell only needs work counts; do not rescan the full ledger every minute.
      const workOnly=u.searchParams.get('work_only')==='1';
      const queries = [
        "SELECT COUNT(*) n FROM users WHERE role='member'",
        'SELECT COUNT(*) n FROM tasks WHERE is_active=1',
        `WITH pending AS (
          SELECT c.rowid rid, CASE WHEN substr(c.evidence,1,15)='GMAIL_PROOF_V1|' THEN 'gmail' ELSE (${REVIEW_CATEGORY_SQL}) END category
          FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id
          WHERE c.status='pending' AND c.evidence<>'ADMIN_REVIEW_CLEARED_V1'
        ) SELECT COUNT(*) n, COALESCE(MAX(rid),0) notice_revision,
          COUNT(CASE WHEN category='link' THEN 1 END) link,
          COUNT(CASE WHEN category='app' THEN 1 END) app,
          COUNT(CASE WHEN category='gmail' THEN 1 END) gmail,
          COUNT(CASE WHEN category NOT IN ('link','app','gmail') THEN 1 END) archive FROM pending`,
        "SELECT COUNT(*) n FROM withdrawals WHERE status='pending' AND admin_note NOT LIKE '[TL_WITHDRAWAL_APPROVED] %'",
        "SELECT COALESCE(SUM(amount),0) n FROM wallet_entries WHERE amount>0 AND reference_type IN ('task','pubcrypto_task','referral','checkin','shop_order','link_race')",
        "SELECT COUNT(*) n FROM risk_events WHERE date(created_at,'+7 hours')=date('now','+7 hours')"
      ];
      const r = await Promise.all(queries.map((q,i) => workOnly&&[0,1,3,4,5].includes(i)?{n:null}:env.DB.prepare(q).first()));
      const [withdrawWork,shopWork,cardWork,shopRequestWork,partnerWork]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) n, COALESCE(MAX(rowid),0) notice_revision FROM withdrawals WHERE status='pending'").first(),
        env.DB.prepare("SELECT COUNT(*) n, COALESCE(MAX(rowid),0) notice_revision FROM shop_orders WHERE status IN ('pending','provisional')").first().catch(()=>null),
        env.DB.prepare("SELECT COUNT(*) n, COALESCE(MAX(rowid),0) notice_revision FROM card_redemptions WHERE status IN ('pending','approved')").first().catch(()=>null),
        env.DB.prepare("SELECT COUNT(*) n, COALESCE(MAX(rowid),0) notice_revision FROM shop_requests WHERE status='pending'").first().catch(()=>null),
        env.DB.prepare(`SELECT COUNT(*) n,COALESCE(MAX(s.rowid),0) notice_revision FROM settings s JOIN users u ON u.id=json_extract(s.value,'$.user') WHERE s.key>='pubcrypto_tx:' AND s.key<'pubcrypto_tx;' AND json_extract(s.value,'$.test')=0 AND json_extract(s.value,'$.status')=0`).first()
      ]);
      return json({ members: r[0].n, tasks: r[1].n, pending_evidence: Number(r[2].n)+Number(partnerWork.n),
        pending_withdrawals: r[3].n, total_issued_lua: r[4].n, risk_events_today: r[5].n,
        pending_evidence_by_category:{link:Number(r[2].link)+Number(partnerWork.n),app:r[2].app,gmail:r[2].gmail,archive:r[2].archive},
        withdrawals_to_process:withdrawWork.n,shop_orders_to_process:shopWork?.n??null,shop_requests_to_process:shopRequestWork?.n??null,cards_to_process:cardWork?.n??null,
        work_notice_revisions:{reviews:Number(r[2].notice_revision)+Number(partnerWork.notice_revision),withdrawals:withdrawWork.notice_revision,shop:shopWork?.notice_revision??null,shop_requests:shopRequestWork?.notice_revision??null,cards:cardWork?.notice_revision??null} });
    }
    if(m==='GET'&&p==='/api/admin/link-sources'){
      const rows=await env.DB.prepare("SELECT value FROM settings WHERE key LIKE 'link_source_config:%' ORDER BY key LIMIT 100").all();
      const sources=new Map();
      for(const row of rows.results){const source=normalizeSource(JSON.parse(row.value));sources.set(source.id,source);}
      if(!sources.has('azlink'))sources.set('azlink',await getSource(env,'azlink'));
      const methods=await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE 'link_source_method:%'").all();
      const methodMap=new Map(methods.results.map(row=>[row.key,row.value]));
      const profileRows=await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE 'link_source_profile:%'").all();
      const profileMap=new Map(profileRows.results.map(row=>[row.key,row.value]));
      const identityRows=await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE 'link_source_identity:%'").all();
      const identities=new Map(identityRows.results.map(row=>[row.key,JSON.parse(row.value)]));
      return json({sources:await Promise.all([...sources.values()].map(async source=>({...presentSource(env,await resolveSharedSecret(env,source,sources),methodMap.get(SOURCE_METHOD_PREFIX+source.id)||(source.id==='azlink'?'quick':'auto')),config_name:source.name,code:identities.get(SOURCE_IDENTITY_PREFIX+source.id)?.code||source.id,name:identities.get(SOURCE_IDENTITY_PREFIX+source.id)?.name||source.name,profiles:Object.fromEntries((await Promise.all(SOURCE_PROFILES.map(async method=>{const stored=profileMap.get(SOURCE_PROFILE_PREFIX+source.id+':'+method);return stored?[method,presentSource(env,await resolveSharedSecret(env,profileSource(normalizeSource(JSON.parse(stored)),method),sources),method)]:null;}))).filter(Boolean))}))) });
    }
    if(m==='POST'&&p==='/api/admin/link-sources/identity'){
      const body=await readBody(req),source=await getSource(env,String(body.id||''));
      if(!source)fail(404,'Không tìm thấy nguồn.');
      let identity;try{identity=normalizeSourceIdentity(body);}catch(error){fail(400,error.message);}
      if(identity.code==='azlink'&&source.id!=='azlink')fail(409,'Mã nguồn đã được sử dụng.');
      const key=SOURCE_IDENTITY_PREFIX+source.id;
      // Display identity is separate from stable source ID, API snapshots, quotas and secrets.
      const changed=await env.DB.prepare(`INSERT INTO settings(key,value) SELECT ?,? WHERE NOT EXISTS (
        SELECT 1 FROM settings WHERE (key=? AND key<>?) OR (key LIKE 'link_source_identity:%' AND key<>? AND json_extract(value,'$.code')=?)
      ) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(key,JSON.stringify(identity),SOURCE_PREFIX+identity.code,SOURCE_PREFIX+source.id,key,identity.code).run();
      if(!changed.meta?.changes)fail(409,'Mã nguồn đã được sử dụng.');
      return json({ok:true,id:source.id,...identity});
    }
    if(m==='POST'&&p==='/api/admin/link-sources'){
      const body=await readBody(req);
      // Keep an existing shared choice when an older cached client omits the field.
      if(!Object.hasOwn(body,'shared_secret_id')){
        const key=body.profile_method?SOURCE_PROFILE_PREFIX+String(body.id||'').toLowerCase()+':'+body.profile_method:SOURCE_PREFIX+String(body.id||'').toLowerCase();
        const old=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
        if(old)body.shared_secret_id=JSON.parse(old.value).shared_secret_id||'';
      }
      const validateShared=async source=>{await resolveSharedSecret(env,source);if(source.shared_secret_id&&source.shared_secret_valid!==true)fail(400,source.shared_secret_error||'Không xác nhận được nguồn giữ Secret.');};
      if(body.profile_method){
        let source;try{source=profileSource(normalizeSource(body),body.profile_method);}catch(error){fail(400,error.message);}
        await validateShared(source);
        if(!await getSource(env,source.id))fail(400,'Lưu thông tin nguồn trước khi thêm cấu hình API.');
        await env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(sourceConfigKey(source),JSON.stringify(source)).run();
        return json({ok:true,source:presentSource(env,source,body.profile_method)});
      }
      let source,method;try{source=normalizeSource(body);const old=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(SOURCE_METHOD_PREFIX+source.id).first();method=normalizeCreationMethod(Object.hasOwn(body,'create_method')?body.create_method:old?.value||(source.id==='azlink'?'quick':'auto'));}catch(error){fail(400,error.message);}
      const createOnly=body.create_only==='1';
      if(createOnly&&source.id==='azlink')fail(409,'Mã nguồn đã tồn tại. Chọn mã khác hoặc chỉnh nguồn hiện có.');
      await validateShared(source);
      const sourceKey=SOURCE_PREFIX+source.id;
      const writes=await env.DB.batch([
        env.DB.prepare(`INSERT INTO settings(key,value) SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key LIKE 'link_source_identity:%' AND key<>? AND json_extract(value,'$.code')=?) ON CONFLICT(key) ${createOnly?'DO NOTHING':'DO UPDATE SET value=excluded.value'}`).bind(sourceKey,JSON.stringify(source),SOURCE_IDENTITY_PREFIX+source.id,source.id),
        env.DB.prepare("INSERT INTO settings(key,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM settings WHERE key=?)"+(createOnly?" AND changes()=1":"")+" ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(SOURCE_METHOD_PREFIX+source.id,method,sourceKey)
      ]);
      if(!writes[0].meta?.changes)fail(409,'Mã nguồn đã được sử dụng.');
      return json({ok:true,source:presentSource(env,source,method)});
    }
    if(m==='POST'&&p==='/api/admin/link-sources/remove'){
      const body=await readBody(req),requestedId=String(body.id||'').trim().toLowerCase();
      const purgeIds=['2ktraffic','lentop','link4m','link999','traffictop'];
      if(purgeIds.includes(requestedId)){
        const placeholders=purgeIds.map(()=>'?').join(',');
        // Never remove a secret owner while one of the six retained sources still depends on it.
        const retainedRef=await env.DB.prepare(`SELECT key FROM settings
          WHERE (key LIKE 'link_source_config:%' OR key LIKE 'link_source_profile:%')
            AND json_valid(value)
            AND json_extract(value,'$.shared_secret_id') IN (${placeholders})
            AND COALESCE(json_extract(value,'$.id'),'') NOT IN (${placeholders})
          LIMIT 1`).bind(...purgeIds,...purgeIds).first();
        if(retainedRef)fail(409,'Chưa xóa để bảo vệ 6 nguồn cần giữ: một nguồn khác vẫn dùng chung Secret với nhóm nguồn này. Hãy chuyển nguồn đó sang Secret riêng trước.');
        const statements=[
          // Stop any task still assigned to one of the five removed providers.
          env.DB.prepare(`UPDATE tasks SET is_active=0 WHERE category='link' AND id IN (
            SELECT substr(s.key,length(?) + 1) FROM settings s
            WHERE s.key LIKE 'link_source_task:%' AND json_valid(s.value)
              AND json_extract(s.value,'$.id') IN (${placeholders})
          )`).bind(TASK_SOURCE_PREFIX,...purgeIds),
          // Remove temporary reconciliation markers belonging only to these providers.
          env.DB.prepare(`DELETE FROM settings WHERE key IN (
            SELECT 'link_view_retry:'||a.consumed_by FROM task_attempts a
            JOIN settings snap ON snap.key=?||a.id
            WHERE a.consumed_by IS NOT NULL AND json_valid(snap.value)
              AND json_extract(snap.value,'$.id') IN (${placeholders})
          )`).bind(ATTEMPT_SOURCE_PREFIX,...purgeIds),
          env.DB.prepare(`DELETE FROM settings WHERE key IN (
            SELECT 'link_return_recovery:'||substr(s.key,length(?) + 1)
            FROM settings s WHERE s.key LIKE 'link_source_attempt:%'
              AND json_valid(s.value) AND json_extract(s.value,'$.id') IN (${placeholders})
          )`).bind(ATTEMPT_SOURCE_PREFIX,...purgeIds),
          ...purgeIds.map(sourceId=>env.DB.prepare("DELETE FROM settings WHERE key LIKE ?").bind('link_source_alias:'+sourceId+':%')),
          env.DB.prepare(`DELETE FROM settings WHERE key LIKE 'link_source_attempt:%'
            AND json_valid(value) AND json_extract(value,'$.id') IN (${placeholders})`).bind(...purgeIds),
          env.DB.prepare(`DELETE FROM settings WHERE key LIKE 'link_source_task:%'
            AND json_valid(value) AND json_extract(value,'$.id') IN (${placeholders})`).bind(...purgeIds),
          env.DB.prepare("DELETE FROM settings WHERE key IN (?,?,?,?,?)").bind(...purgeIds.map(sourceId=>SOURCE_PREFIX+sourceId)),
          env.DB.prepare("DELETE FROM settings WHERE key IN (?,?,?,?,?,?,?,?,?,?)").bind(...purgeIds.flatMap(sourceId=>[SOURCE_METHOD_PREFIX+sourceId,SOURCE_IDENTITY_PREFIX+sourceId])),
          ...purgeIds.map(sourceId=>env.DB.prepare("DELETE FROM settings WHERE key LIKE ?").bind(SOURCE_PROFILE_PREFIX+sourceId+':%'))
        ];
        const results=await env.DB.batch(statements);
        return json({ok:true,removed:purgeIds,disabled_tasks:Number(results[0]?.meta?.changes||0)});
      }
      const source=await getSource(env,requestedId);
      if(!source)fail(404,'Không tìm thấy nguồn.');
      const result=await env.DB.prepare(`DELETE FROM settings WHERE key=? AND NOT EXISTS (
        SELECT 1 FROM settings AS s WHERE (s.key LIKE 'link_source_task:%' OR s.key LIKE 'link_source_attempt:%')
        AND json_valid(s.value) AND json_extract(s.value,'$.id')=?
      ) AND NOT EXISTS (SELECT 1 FROM settings AS s WHERE (s.key LIKE 'link_source_config:%' OR s.key LIKE 'link_source_profile:%') AND json_valid(s.value) AND json_extract(s.value,'$.shared_secret_id')=?)`).bind(SOURCE_PREFIX+source.id,source.id,source.id).run();
      if(!result.meta?.changes)fail(409,'Nguồn đang được dùng, có lịch sử hoặc được nguồn khác dùng chung Secret. Hãy bỏ liên kết trước; dữ liệu phiên cũ được bảo vệ.');
      await env.DB.prepare("DELETE FROM settings WHERE key IN (?,?,?,?,?)").bind(SOURCE_METHOD_PREFIX+source.id,SOURCE_IDENTITY_PREFIX+source.id,...SOURCE_PROFILES.map(method=>SOURCE_PROFILE_PREFIX+source.id+':'+method)).run();
      return json({ok:true});
    }
    if(m==='POST'&&p==='/api/admin/link-sources/check'){
      const body=await readBody(req),source=await getSource(env,String(body.id||''),body.profile_method||'');
      if(!source)fail(404,'Không tìm thấy nguồn.');
      try{
        if(body.kind==='create'){
          const label=await reserveSourceLabel(env,source,'test:'+crypto.randomUUID());
          const result=await createSourceLink(source,'https://nhiemvu.click/',sourceToken(env,source),fetch,label);
          return json({ok:true,...result,profile:source.profile_method||'',api_kind:(source.create_url?.includes('api.phienchoso.com/tukhoa-dev.php?')||source.create_url?.includes('api.phienchoso.com/tukhoa.php?'))?'tk':(source.create_url?.includes('api.phienchoso.com/review-dev.php?')||source.create_url?.includes('api.phienchoso.com/review.php?'))?'rv':'',message:'Đã tạo link kiểm thử; không có thưởng.'});
        }
        if(body.kind!=='view')fail(400,'Loại kiểm tra không hợp lệ.');
        const views=await checkSourceView(source,String(body.alias||''),sourceToken(env,source,'view'));
        return json({ok:true,views,message:'Số view trong dữ liệu API trả về (có thể chỉ là kỳ thống kê hiện tại); chưa xác minh doanh thu.'});
      }catch(error){fail(502,error instanceof SourceDiagnosticError?error.message:'Không đọc được phản hồi API. Kiểm tra kết nối hoặc thử lại.');}
    }
    // Read-only review lookup: exact saved provider/profile and alias.
    if(m==='POST'&&p==='/api/admin/reviews/check-view'){
      const body=await readBody(req),completionId=str(body.id,100);
      const row=await env.DB.prepare(`SELECT a.id AS attempt_id,c.evidence FROM task_completions c JOIN tasks t ON t.id=c.task_id
        JOIN task_attempts a ON a.consumed_by=c.id AND a.user_id=c.user_id AND a.task_id=c.task_id
        WHERE c.id=? AND t.category='link'`).bind(completionId).first();
      if(!row||!String(row.evidence||'').startsWith('[LINK_RETURN_V1]'))fail(404,'Không tìm thấy hồ sơ Link có phiên xác minh.');
      const snap=await getAttemptSource(env,row.attempt_id);
      if(!snap?.alias||!snap.id)fail(409,'Hồ sơ chưa có nguồn hoặc mã Check View đã lưu. Dùng công cụ tra cứu chung nếu có mã chính xác.');
      const source=await getSource(env,snap.id,snap.profile||'');
      if(!source||sourceConfigKey(source)!==(snap.source_key||SOURCE_PREFIX+snap.id)||JSON.stringify(source)!==snap.config)
        fail(409,'Cấu hình nguồn của phiên này đã thay đổi. Hãy đối soát thủ công hoặc dùng công cụ tra cứu chung đúng nguồn.');
      if(!viewReady(env,source))fail(409,'Nguồn này chưa đủ cấu hình API kiểm tra lượt. Hãy đối soát thủ công.');
      let views;
      try{views=await checkSourceView(source,snap.alias,sourceToken(env,source,'view'));}
      catch(error){fail(502,error instanceof SourceDiagnosticError?error.message:'Không đọc được phản hồi API. Kiểm tra kết nối hoặc thử lại.');}
      return json({ok:true,views,source:snap.id,alias:snap.alias,profile:snap.profile||'',checked_at:new Date().toISOString(),reward_eligible:false});
    }
    // Admin-only diagnostic. No database writes, no member reward, no provider credentials.
    if (m === 'POST' && p === '/api/admin/bbmkts/check-view') {
      const body = await readBody(req);
      const alias = typeof body.alias === 'string' ? body.alias.trim() : '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(alias)) fail(400, 'Alias BBMKTS không hợp lệ.');
      try {
        const result = await fetchBbmktsViewJson(alias);
        return json({ ok: true, ...result, reward_eligible: false, checked_at: new Date().toISOString() });
      } catch {
        fail(502, 'Chưa đọc được JSON từ BBMKTS. Vui lòng kiểm tra lại alias hoặc thử lại sau.');
      }
    }
    if (m === 'GET' && p === '/api/admin/tasks') {
      const [rows,settings,activity]=await Promise.all([
        env.DB.prepare("SELECT t.*, CASE WHEN t.category='link' AND t.is_active=0 AND EXISTS(SELECT 1 FROM settings s WHERE s.key='task_coming_soon:'||t.id AND s.value='1') THEN 1 ELSE 0 END AS coming_soon FROM tasks t WHERE NOT EXISTS (SELECT 1 FROM settings s WHERE s.key='task_deleted:'||t.id) ORDER BY t.created_at DESC LIMIT 200").all(),
        env.DB.prepare("SELECT key,value FROM settings WHERE key GLOB 'link_task_limit:*' OR key GLOB 'app_referral_code:*' OR key GLOB 'app_logo:*' OR key GLOB 'gmail_task:*' OR key GLOB 'gmail_daily_limit:*' OR key GLOB 'bbmkts_task_creation:*' OR key GLOB 'bbmkts_task_verification:*' OR key GLOB 'link_source_task:*' OR key GLOB 'app_confirmation_mode:*'").all(),
        env.DB.prepare(`SELECT task_id,COUNT(*) AS submitted_today,
          SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending_today
          FROM task_completions WHERE date(created_at,'+7 hours')=date('now','+7 hours')
          GROUP BY task_id`).all()
      ]);
      const limits=new Map(settings.results.map(r=>[r.key,int(r.value,1)]));
      const dailyActivity=new Map(activity.results.map(r=>[r.task_id,r]));
      return json({tasks:rows.results.map(t=>{
        const appCode=str(settings.results.find(r=>r.key==='app_referral_code:'+t.id)?.value,80);
        const usage=dailyActivity.get(t.id);
        const source=JSON.parse(settings.results.find(r=>r.key===TASK_SOURCE_PREFIX+t.id)?.value||'{}');
        return {...t,gmail_daily_limit:normalizeGmailDailyLimit(settings.results.find(r=>r.key===GMAIL_DAILY_LIMIT_PREFIX+t.id)?.value),app_confirmation_mode:settings.results.find(r=>r.key===APP_CONFIRM_PREFIX+t.id)?.value||'photo',link_source_id:source.id||'',link_source_creation:source.creation||'manual',link_source_method:source.method||'',link_source_verification:source.verification||'manual',
          bbmkts_creation:settings.results.find(r=>r.key==='bbmkts_task_creation:'+t.id)?.value||'manual',
          bbmkts_verification:settings.results.find(r=>r.key==='bbmkts_task_verification:'+t.id)?.value||'manual',category:t.category==='other'&&settings.results.some(r=>r.key===GMAIL_TASK_PREFIX+t.id&&r.value==='1')?'gmail':t.category==='other'&&appCode?'app':t.category,
          link_24h_limit:t.category==='link'?normalizeLinkTaskLimit(limits.get('link_task_limit:'+t.id)):1,app_referral_code:appCode,app_logo:settings.results.find(r=>r.key===APP_LOGO_PREFIX+t.id)?.value||'',
          submitted_today:Number(usage?.submitted_today||0),pending_today:Number(usage?.pending_today||0)};
      })});
    }
    if (m === 'POST' && p === '/api/admin/tasks') {
      const body=await readBody(req),t=validateTaskBody(body),taskId=id();
      let source;try{source=await validateTaskSource(env,body,t.category);}catch(error){fail(400,error.message);}
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO tasks(id,title,description,category,url,reward,min_seconds,review_mode,repeat_policy,is_active)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(taskId,t.title,t.description,storedTaskCategory(t.category),t.url,t.reward,t.minSeconds,t.review,t.repeat,t.active),
        ...(t.comingSoon?[env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('task_coming_soon:'+taskId,'1')]:[]),
        env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('link_task_limit:'+taskId,String(t.linkLimit)),
        env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('app_referral_code:'+taskId,t.appCode),
        env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind(GMAIL_TASK_PREFIX+taskId,t.category==='gmail'?'1':'0'),
        ...(t.category==='gmail'?[env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind(GMAIL_DAILY_LIMIT_PREFIX+taskId,String(t.gmailDailyLimit))]:[]),
        env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('bbmkts_task_creation:'+taskId,t.bbmkts.creation),
        env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('bbmkts_task_verification:'+taskId,t.bbmkts.verification),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(TASK_SOURCE_PREFIX+taskId,JSON.stringify(source)),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(APP_CONFIRM_PREFIX+taskId,t.appConfirmation)
      ]);
      return json({ ok: true, id: taskId }, 201);
    }
    const taskLogo = p.match(/^\/api\/admin\/tasks\/([^/]+)\/logo$/);
    if (m === 'PUT' && taskLogo) {
      const body = await readBody(req, 30000);
      if (!validAppLogo(body.logo)) fail(400,'Logo không hợp lệ hoặc vượt quá dung lượng cho phép.');
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id=? AND NOT EXISTS (SELECT 1 FROM settings WHERE key='task_deleted:'||tasks.id)").bind(taskLogo[1]).first();
      if (!task || await resolveTaskCategory(env,task) !== 'app') fail(404,'Không tìm thấy nhiệm vụ App.');
      await env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .bind(APP_LOGO_PREFIX+task.id,body.logo).run();
      return json({ok:true});
    }
    const taskDelete = p.match(/^\/api\/admin\/tasks\/([^/]+)$/);
    if (m === 'DELETE' && taskDelete) {
      const taskId = taskDelete[1];
      const task = await env.DB.prepare('SELECT id FROM tasks WHERE id=?').bind(taskId).first();
      if (!task) fail(404,'Không tìm thấy nhiệm vụ.');
      // Delete unused definitions; otherwise retain history and pending reviews.
      const result = await env.DB.prepare('DELETE FROM tasks WHERE id=? AND NOT EXISTS (SELECT 1 FROM task_attempts WHERE task_id=?) AND NOT EXISTS (SELECT 1 FROM task_completions WHERE task_id=?)')
        .bind(taskId,taskId,taskId).run();
      if (!result.meta?.changes) {
        await env.DB.batch([
          env.DB.prepare('UPDATE tasks SET is_active=0 WHERE id=?').bind(taskId),
          env.DB.prepare('DELETE FROM settings WHERE key=?').bind('task_coming_soon:'+taskId),
          env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING").bind('task_deleted:'+taskId,new Date().toISOString())
        ]);
        return json({ok:true,history_preserved:true});
      }
      await env.DB.prepare("DELETE FROM settings WHERE key IN (?,?,?,?,?,?,?,?,?,?)")
        .bind('link_task_limit:'+taskId,'app_referral_code:'+taskId,APP_LOGO_PREFIX+taskId,'bbmkts_task_creation:'+taskId,'bbmkts_task_verification:'+taskId,TASK_SOURCE_PREFIX+taskId,APP_CONFIRM_PREFIX+taskId,GMAIL_TASK_PREFIX+taskId,GMAIL_DAILY_LIMIT_PREFIX+taskId,'task_coming_soon:'+taskId).run();
      return json({ok:true});
    }
    const taskEdit = p.match(/^\/api\/admin\/tasks\/([^/]+)$/);
    if (m === 'PATCH' && taskEdit) {
      const body = await readBody(req);
      for (const field of ['creation','verification']) {
        const key='bbmkts_'+field;
        if (!Object.prototype.hasOwnProperty.call(body,key)) {
          const previous=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('bbmkts_task_'+field+':'+taskEdit[1]).first();
          body[key]=previous?.value||'manual';
        }
      }
      if(!Object.hasOwn(body,'app_confirmation_mode')){const old=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(APP_CONFIRM_PREFIX+taskEdit[1]).first();body.app_confirmation_mode=old?.value||'photo';}
      const previousSource=await getTaskSource(env,taskEdit[1]);
      for(const key of ['id','creation','verification','method'])if(!Object.hasOwn(body,'link_source_'+key))body['link_source_'+key]=previousSource[key];
      if(body.category==='gmail'&&!Object.hasOwn(body,'gmail_daily_limit')){const old=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(GMAIL_DAILY_LIMIT_PREFIX+taskEdit[1]).first();body.gmail_daily_limit=old?.value??'0';}
      const t = validateTaskBody(body);
      let source;try{source=await validateTaskSource(env,body,t.category);}catch(error){fail(400,error.message);}
      const exists=await env.DB.prepare("SELECT id FROM tasks WHERE id=? AND NOT EXISTS (SELECT 1 FROM settings WHERE key='task_deleted:'||tasks.id)").bind(taskEdit[1]).first();
      if(!exists)fail(404,'Không tìm thấy nhiệm vụ.');
      await env.DB.batch([
        env.DB.prepare(`UPDATE tasks SET title=?,description=?,category=?,url=?,reward=?,min_seconds=?,
          review_mode=?,repeat_policy=?,is_active=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM settings WHERE key='task_deleted:'||tasks.id)`)
          .bind(t.title,t.description,storedTaskCategory(t.category),t.url,t.reward,t.minSeconds,t.review,t.repeat,t.active,taskEdit[1]),
        t.comingSoon?env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind('task_coming_soon:'+taskEdit[1],'1'):env.DB.prepare('DELETE FROM settings WHERE key=?').bind('task_coming_soon:'+taskEdit[1]),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .bind('link_task_limit:'+taskEdit[1],String(t.linkLimit)),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .bind('app_referral_code:'+taskEdit[1],t.appCode),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(GMAIL_TASK_PREFIX+taskEdit[1],t.category==='gmail'?'1':'0'),
        ...(t.category==='gmail'?[env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(GMAIL_DAILY_LIMIT_PREFIX+taskEdit[1],String(t.gmailDailyLimit))]:[]),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .bind('bbmkts_task_creation:'+taskEdit[1],t.bbmkts.creation),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .bind('bbmkts_task_verification:'+taskEdit[1],t.bbmkts.verification),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(TASK_SOURCE_PREFIX+taskEdit[1],JSON.stringify(source)),
        env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(APP_CONFIRM_PREFIX+taskEdit[1],t.appConfirmation)
      ]);
      return json({ ok: true });
    }
    if (m === 'GET' && p === '/api/admin/users') {
      const rows = await env.DB.prepare(`SELECT u.id,u.name,u.email,u.role,u.status,u.referral_code,u.joined_ip,u.created_at,
        COALESCE((SELECT SUM(amount) FROM wallet_entries w WHERE w.user_id=u.id),0) balance
        FROM users u ORDER BY u.created_at DESC LIMIT 150`).all();
      const observations=await env.DB.prepare(`SELECT user_id,detail AS observed_ipv4,ip AS cloudflare_ip,created_at
        FROM risk_events WHERE event_type='browser_ipv4_report'
          AND created_at>=datetime('now','-7 days') ORDER BY created_at DESC LIMIT 500`).all();
      const latest=new Map();
      for (const row of observations.results) if (!latest.has(row.user_id)) latest.set(row.user_id,row);
      const holdRows=await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE 'account_hold:%' OR key LIKE 'account_hold_type:%' OR key LIKE 'account_hold_evidence:%'").all();
      const holds=new Map(),types=new Map(),evidence=new Map();
      for(const row of holdRows.results){
       if(row.key.startsWith('account_hold_type:'))types.set(row.key.slice(18),row.value);
       else if(row.key.startsWith('account_hold_evidence:'))evidence.set(row.key.slice(22),row.value);
       else if(row.key.startsWith('account_hold:'))holds.set(row.key.slice(13),row.value);
      }
      return json({users:rows.results.map(u=>({...u,ipv4_observation:latest.get(u.id)||null,
       suspension_type:u.status==='suspended'?(types.get(u.id)==='confirmed'?'confirmed':'review'):null,
       suspension_reason:holds.get(u.id)||'',suspension_evidence:evidence.get(u.id)||''}))});
    }
    const userEdit = p.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (m === 'PATCH' && userEdit) {
      const b = await readBody(req);
      if (!['active', 'suspended'].includes(b.status)) fail(400, 'Trạng thái không hợp lệ.');
      if (userEdit[1] === admin.id) fail(403, 'Bạn không thể tự khóa tài khoản Admin của mình.');
      const reason=str(b.suspension_reason,240);
      const suspensionType=str(b.suspension_type||'review',16);
      const evidence=str(b.suspension_evidence,500);
      if(b.status==='suspended' && reason.length<10)
        fail(400,'Cần ghi lý do tạm khóa rõ ràng (ít nhất 10 ký tự).');
      if(b.status==='suspended'&&!['review','confirmed'].includes(suspensionType))
        fail(400,'Loại khóa không hợp lệ.');
      if(b.status==='suspended'&&suspensionType==='confirmed'&&evidence.length<20)
        fail(400,'Khóa vĩnh viễn phải có mô tả bằng chứng vi phạm ít nhất 20 ký tự.');
      const target=await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='member'").bind(userEdit[1]).first();
      if(!target)fail(404,'Không tìm thấy thành viên.');
      const holdKey='account_hold:'+target.id, typeKey='account_hold_type:'+target.id;
      const evidenceKey='account_hold_evidence:'+target.id;
      const upsertKey=(key,value)=>env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,value);
      const deleteKey=key=>env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key);
      const statements=[
       env.DB.prepare("UPDATE users SET status=? WHERE id=? AND role='member'").bind(b.status,target.id),
       b.status==='suspended'?upsertKey(holdKey,reason):deleteKey(holdKey),
       b.status==='suspended'?upsertKey(typeKey,suspensionType):deleteKey(typeKey),
       b.status==='suspended'&&suspensionType==='confirmed'?upsertKey(evidenceKey,evidence):deleteKey(evidenceKey)
      ];
      await env.DB.batch(statements);
      await event(env, req, 'admin_user_status', admin.id, `${target.id}:${b.status}:${b.status==='suspended'?suspensionType:'unlocked'}`);
      return json({ok:true,suspension_type:b.status==='suspended'?suspensionType:null});
    }
    if (m === 'GET' && p === '/api/admin/reviews') {
      // Keep the original unfiltered endpoint compatible with existing Admin clients.
      const reviewStatus=u.searchParams.get('status'),reviewCategory=u.searchParams.get('category');
      const scoped=reviewStatus!==null||reviewCategory!==null;
      if(scoped&&(!['pending','approved','rejected'].includes(reviewStatus)||!['link','app','gmail','archive'].includes(reviewCategory)))fail(400,'Bộ lọc duyệt nhiệm vụ không hợp lệ.');
      const pageRaw=u.searchParams.get('page')||'1',page=Number(pageRaw),pageSize=150;
      if(scoped&&(!/^\d+$/.test(pageRaw)||!Number.isSafeInteger(page)||page<1||page>1000000))fail(400,'Trang không hợp lệ.');
      const effectiveCategory="CASE WHEN substr(c.evidence,1,15)='GMAIL_PROOF_V1|' THEN 'gmail' ELSE ("+REVIEW_CATEGORY_SQL+") END";
      const retryOnly=u.searchParams.get('retry_only')==='1';
      if(retryOnly&&(!scoped||reviewCategory!=='app'||reviewStatus!=='rejected'))fail(400,'Bộ lọc lượt App không hợp lệ.');
      const visibleWhere=retryOnly?"c.evidence='ADMIN_REVIEW_CLEARED_V1' AND c.period_key NOT LIKE 'app_retry_rejected:%'":"c.evidence<>'ADMIN_REVIEW_CLEARED_V1'";
      const categoryWhere=reviewCategory==='archive'?`(${effectiveCategory}) NOT IN ('link','app','gmail')`:`(${effectiveCategory})=?`;
      const categoryArgs=reviewCategory==='archive'?[]:[reviewCategory];
      const taskId=u.searchParams.get('task_id')||'';
      if(taskId&&(!scoped||taskId.length>(taskId.startsWith('pc-title:')?180:100)))fail(400,'Bộ lọc nhiệm vụ không hợp lệ.');
      const taskWhere=taskId?' AND c.task_id=?':'';
      const scopeArgs=taskId?[...categoryArgs,taskId]:categoryArgs;
      const statusCounts={pending:0,approved:0,rejected:0};
      let taskOptions=[];
      if(scoped){
        const options=await env.DB.prepare(`SELECT t.id,t.title,COUNT(*) AS n FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id WHERE ${categoryWhere} AND ${visibleWhere} GROUP BY t.id,t.title ORDER BY t.title,t.id`).bind(...categoryArgs).all();
        taskOptions=options.results;
        const grouped=await env.DB.prepare(`SELECT c.status,COUNT(*) AS n FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id WHERE ${categoryWhere} AND ${visibleWhere}${taskWhere} GROUP BY c.status`).bind(...scopeArgs).all();
        for(const row of grouped.results)if(Object.hasOwn(statusCounts,row.status))statusCounts[row.status]=Number(row.n)||0;
      }
      const nativeProcessedCount=scoped&&!taskId&&!retryOnly&&reviewStatus!=='pending'?statusCounts[reviewStatus]:0;
      const includePartner=scoped&&reviewCategory==='link'&&!retryOnly;
      let partnerRows=[],selectedIds=null;
      if(includePartner){
        const partWhere=taskId?' AND p.task_id=?':'',partArgs=taskId?[taskId]:[];
        const [options,grouped]=await Promise.all([
          env.DB.prepare(`SELECT p.task_id id,p.title,COUNT(*) n FROM (${PUBCRYPTO_REVIEW_SQL}) p JOIN users u ON u.id=p.user_id GROUP BY p.task_id,p.title ORDER BY p.title`).bind().all(),
          env.DB.prepare(`SELECT p.status,COUNT(*) n FROM (${PUBCRYPTO_REVIEW_SQL}) p JOIN users u ON u.id=p.user_id WHERE 1=1${partWhere} GROUP BY p.status`).bind(...partArgs).all()
        ]);
        taskOptions=[...taskOptions,...options.results].sort((a,b)=>a.title.localeCompare(b.title,'vi'));
        for(const row of grouped.results)if(Object.hasOwn(statusCounts,row.status))statusCounts[row.status]+=Number(row.n)||0;
        const chosenPage=Math.min(page,Math.max(1,Math.ceil(statusCounts[reviewStatus]/pageSize)));
        const candidates=await env.DB.prepare(`WITH partner AS (${PUBCRYPTO_REVIEW_SQL}), candidates AS (
          SELECT c.id,0 partner,CASE WHEN c.status='pending' AND instr(c.evidence,'[LINK_RISK_HOLD_V1]')>0 THEN 0 ELSE 1 END priority,${reviewStatus==='pending'?'c.created_at':'COALESCE(c.reviewed_at,c.created_at)'} stamp
          FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id WHERE ${visibleWhere} AND ${categoryWhere}${taskWhere} AND c.status=?
          UNION ALL SELECT p.id,1 partner,1 priority,${reviewStatus==='pending'?'p.created_at':'COALESCE(p.reviewed_at,p.created_at)'} stamp FROM partner p JOIN users u ON u.id=p.user_id WHERE p.status=?${partWhere}
        ) SELECT id,partner FROM candidates ORDER BY priority,stamp DESC,id DESC LIMIT ? OFFSET ?`).bind(...scopeArgs,reviewStatus,reviewStatus,...partArgs,pageSize,(chosenPage-1)*pageSize).all();
        selectedIds=candidates.results;
        const ids=selectedIds.filter(x=>x.partner===1).map(x=>x.id);
        if(ids.length)partnerRows=(await env.DB.prepare(`SELECT p.*,u.name,u.email,'link' category,1 partner_link,0 has_photo,0 evidence_removed,'Giao dịch PubCrypto' evidence FROM (${PUBCRYPTO_REVIEW_SQL}) p JOIN users u ON u.id=p.user_id WHERE p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all()).results;
      }
      const safePage=scoped?Math.min(page,Math.max(1,Math.ceil(statusCounts[reviewStatus]/pageSize))):1;
      const rowsQuery = await env.DB.prepare(`SELECT c.id,c.user_id,c.task_id,c.period_key,c.status,c.reward,
        CASE WHEN substr(c.evidence,1,13)='APP_PHOTO_V1|' THEN 1 ELSE 0 END AS has_photo,
        CASE WHEN c.evidence IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') THEN 1 ELSE 0 END AS evidence_removed,
        CASE WHEN c.evidence NOT IN ('','EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') THEN 1 ELSE 0 END AS has_evidence,
        CASE WHEN substr(c.evidence,1,13)='APP_PHOTO_V1|'
          THEN substr(c.evidence,14,instr(substr(c.evidence,14),'|')-1)
          WHEN c.evidence IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') THEN ''
          ELSE c.evidence END AS evidence,
        c.ip,c.device_code,c.created_at,c.reviewed_at,t.title,
        ${effectiveCategory} AS category,
        u.name,u.email,
        a.id AS attempt_id,a.created_at AS started_at,
        COALESCE((SELECT e.ip FROM risk_events e WHERE e.user_id=a.user_id AND e.event_type='task_device_start' AND substr(e.detail,1,36)=a.id ORDER BY e.created_at ASC LIMIT 1),a.ip) AS started_ip,
        a.device_code AS started_device_code,
        CASE WHEN json_valid(rv.value) THEN json_extract(rv.value,'$.last') END AS auto_retry_last,
        CASE WHEN json_valid(rv.value) THEN json_extract(rv.value,'$.views') END AS auto_retry_views,
        CASE WHEN json_valid(rv.value) THEN json_extract(rv.value,'$.stopped') END AS auto_retry_stopped,
        CASE WHEN c.status='pending' AND json_valid(snap.value) THEN json_extract(snap.value,'$.verification') END AS link_verification_mode,
        CASE WHEN json_valid(snap.value) THEN json_extract(snap.value,'$.label') END AS link_reconcile_label,
        CASE WHEN c.created_at>=datetime('now','-72 hours') THEN 1 ELSE 0 END AS auto_retry_window_open,
        CASE WHEN json_valid(snap.value) THEN CASE WHEN (${LINK_RECOVERY_AUTO_WINDOW}) AND json_extract(snap.value,'$.baseline')=0 THEN 1 ELSE 0 END ELSE 0 END AS auto_recovery_window_ok
        FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id
        LEFT JOIN task_attempts a ON a.consumed_by=c.id AND a.user_id=c.user_id
        LEFT JOIN settings rv ON rv.key='link_view_retry:'||c.id AND c.status='pending' AND t.category='link'
        LEFT JOIN settings snap ON snap.key='link_source_attempt:'||a.id AND t.category='link'
        WHERE ${visibleWhere}${scoped?` AND ${categoryWhere}${taskWhere} AND c.status=?`:''}${includePartner?' AND c.id IN (SELECT value FROM json_each(?))':''}
        ORDER BY CASE WHEN c.status='pending' THEN 0 ELSE 1 END, CASE WHEN c.status='pending' AND instr(c.evidence,'[LINK_RISK_HOLD_V1]')>0 THEN 0 ELSE 1 END, ${scoped&&reviewStatus!=='pending'?'COALESCE(c.reviewed_at,c.created_at)':'c.created_at'} DESC,c.id DESC LIMIT 150${scoped?' OFFSET ?':''}`);
      const rows=await (scoped?rowsQuery.bind(...scopeArgs,reviewStatus,...(includePartner?[JSON.stringify(selectedIds.filter(x=>x.partner===0).map(x=>x.id)),0]:[(safePage-1)*pageSize])):rowsQuery).all();
      // Query only the attempts visible in this Admin page; older records without
      // User-Agent events remain 'Chưa ghi nhận' instead of being guessed.
      const attemptIds=[...new Set(rows.results.map(c=>c.attempt_id).filter(Boolean))];
      const deviceEvents=[];
      for(let offset=0;offset<attemptIds.length;offset+=75){
        const group=attemptIds.slice(offset,offset+75);
        const result=await env.DB.prepare(`SELECT event_type,detail,ip FROM risk_events
          WHERE event_type IN ('task_device_start','task_device_submit')
          AND substr(detail,1,36) IN (${group.map(()=>'?').join(',')})
          ORDER BY created_at DESC LIMIT ${group.length*3+10}`).bind(...group).all();
        deviceEvents.push(...result.results);
      }
      const audited=attachTaskDeviceAudit(rows.results,deviceEvents);
      for(const c of audited){
        if(!isGmailProof(c.evidence))continue;
        c.gmail_credentials=await openGmailProof(env,c.evidence,c);
        c.gmail_credentials_unavailable=!c.gmail_credentials;
        c.evidence='[Thông tin Gmail đã gửi]';
      }
      // Admin-only reconciliation. Match the exact observed IPv6, account, browser
      // and a prior report within six hours; never infer IPv4 from an IPv6 prefix.
      const stages=audited.filter(c=>c.category==='link').flatMap(c=>[
        {id:c.id,stage:'started',user:c.user_id,device:c.started_device_code,ip:c.started_ip,at:c.started_at},
        {id:c.id,stage:'submitted',user:c.user_id,device:c.device_code,ip:c.submitted_ip,at:c.submitted_at}
      ]);
      const candidates=stages.filter(s=>s.device&&s.at&&ipv6Network(s.ip));
      const observations=new Map();
      if(candidates.length){
        const found=await env.DB.prepare(`SELECT json_extract(j.value,'$.id') AS id,json_extract(j.value,'$.stage') AS stage,
          (SELECT json_object('ip',r.detail,'at',r.created_at) FROM risk_events r
           WHERE r.event_type='browser_ipv4_report' AND r.user_id=json_extract(j.value,'$.user')
             AND r.device_code=json_extract(j.value,'$.device') AND r.ip=json_extract(j.value,'$.ip')
             AND julianday(r.created_at)<=julianday(json_extract(j.value,'$.at'))
             AND julianday(r.created_at)>=julianday(json_extract(j.value,'$.at'))-0.25
           ORDER BY r.created_at DESC,r.id DESC LIMIT 1) AS observation
          FROM json_each(?) j`).bind(JSON.stringify(candidates)).all();
        for(const r of found.results){
          const o=JSON.parse(r.observation||'null');
          if(o&&isPublicIPv4(o.ip))observations.set(r.id+':'+r.stage,{ip:o.ip,at:o.at,source:'browser'});
        }
      }
      for(const s of stages){
        const o=isPublicIPv4(s.ip)?{ip:s.ip,at:s.at,source:'cloudflare'}:observations.get(s.id+':'+s.stage)||null;
        const row=audited.find(c=>c.id===s.id);row[s.stage+'_ipv4']=o;
      }
      const nativeRows=audited.map(c=>({...c,evidence:c.has_photo?decodeURIComponent(c.evidence):c.evidence}));
      const byId=new Map([...nativeRows,...partnerRows].map(c=>[c.id,c]));
      return json({
        reviews: includePartner?selectedIds.map(x=>byId.get(x.id)).filter(Boolean):nativeRows,
        processed_evidence_count: nativeProcessedCount,
        ...(scoped?{status_counts:statusCounts,task_options:taskOptions,page:safePage,page_size:pageSize,total:statusCounts[reviewStatus]}:{})
      });
    }
    // Xóa thật ảnh/nội dung bằng chứng, chỉ giữ bản ghi tối thiểu phục vụ ví,
    // chống trùng lượt, lịch sử thành viên và đối soát. Không xóa bản ghi chờ.
    if(m==='POST' && p==='/api/admin/reviews/erase-processed')fail(400,'Thao tác xóa chung đã bị khóa. Vui lòng tải lại trang Admin.');
    if(m==='POST' && p==='/api/admin/reviews/erase-scoped'){
      const b=await readBody(req);
      if(b.confirm!=='DELETE_REVIEWED_EVIDENCE')
        fail(400,'Cần xác nhận thao tác xóa hồ sơ.');
      if(!['approved','rejected'].includes(b.status)||!['link','app','gmail','archive'].includes(b.category))
        fail(400,'Cần chọn đúng loại nhiệm vụ và mục Đã duyệt hoặc Từ chối.');
      const expected=Number(b.expected_count);
      if(!Number.isSafeInteger(expected)||expected<1)
        fail(400,'Cần xác nhận số lượng hồ sơ muốn xóa.');
      const single=b.id!==undefined;
      if(single&&(typeof b.id!=='string'||!b.id||expected!==1))fail(400,'Hồ sơ muốn xóa không hợp lệ.');
      const effectiveCategory="CASE WHEN substr(c.evidence,1,15)='GMAIL_PROOF_V1|' THEN 'gmail' ELSE ("+REVIEW_CATEGORY_SQL+") END";
      const categoryWhere=b.category==='archive'?`(${effectiveCategory}) NOT IN ('link','app','gmail')`:`(${effectiveCategory})=?`;
      const scope=`status=? AND evidence<>? AND id IN (SELECT c.id FROM task_completions c JOIN tasks t ON t.id=c.task_id WHERE ${categoryWhere})${single?' AND id=?':''}`;
      const args=[b.status,ADMIN_REVIEW_CLEARED,...(b.category==='archive'?[]:[b.category]),...(single?[b.id]:[])];
      await retainLegacyGmailPairs(env,scope,args);
      // One atomic statement: a changed count cannot partially clear a selection.
      const result=await env.DB.prepare(`UPDATE task_completions SET evidence=? WHERE ${scope}
        AND (SELECT COUNT(*) FROM task_completions WHERE ${scope})=?`)
        .bind(ADMIN_REVIEW_CLEARED,...args,...args,expected).run();
      const count=Number(result.meta?.changes||0);
      if(count!==expected)fail(409,'Danh sách đã thay đổi. Vui lòng tải lại trước khi xóa.');
      await event(env,req,'admin_evidence_deleted_bulk',admin.id,'Đã dọn '+count+' hồ sơ '+b.category+'/'+b.status+'; giữ sổ Lúa và giới hạn lượt.');
      return json({ok:true,deleted:count,message:'Đã xóa bằng chứng và dọn '+count+' hồ sơ trong mục đã chọn. Lúa và giới hạn lượt được giữ nguyên.'});
    }
    const eraseProof=p.match(/^\/api\/admin\/reviews\/([^/]+)\/erase-evidence$/);
    if(m==='POST' && eraseProof){
      const b=await readBody(req);
      if(b.confirm!=='DELETE_EVIDENCE')fail(400,'Cần xác nhận xóa bằng chứng.');
      await retainLegacyGmailPairs(env,"id=? AND status IN ('approved','rejected')",[eraseProof[1]]);
      const result=await env.DB.prepare(`UPDATE task_completions SET evidence=?
        WHERE id=? AND status IN ('approved','rejected')
        AND evidence NOT IN ('',?,?)`)
        .bind(PROOF_REMOVED_MARKER,eraseProof[1],PROOF_REMOVED_MARKER,ADMIN_REVIEW_CLEARED).run();
      if(!result.meta?.changes)fail(409,'Không tìm thấy bằng chứng đã xử lý để xóa. Hãy duyệt hoặc từ chối trước.');
      await event(env,req,'admin_evidence_deleted',admin.id,'Nhiệm vụ đã xử lý: '+eraseProof[1]);
      return json({ok:true,message:'Đã xóa bằng chứng. Quyết định duyệt và số Lúa được giữ nguyên.'});
    }
    const proofRead = p.match(/^\/api\/admin\/reviews\/([^/]+)\/photo$/);
    if (m === 'GET' && proofRead) {
      const c = await env.DB.prepare('SELECT evidence FROM task_completions WHERE id=?').bind(proofRead[1]).first();
      const proof = c ? readAppPhoto(c.evidence) : null;
      if (!proof) fail(404, 'Không tìm thấy ảnh bằng chứng.');
      const binary = atob(proof.base64);
      const bytes = Uint8Array.from(binary, char=>char.charCodeAt(0));
      return new Response(bytes, { headers: { ...HEADERS, 'Content-Type':'image/jpeg',
        'Content-Disposition':'inline; filename="tram-lua-app-proof.jpg"',
        'Cache-Control':'private, no-store' } });
    }
    const appRetry = p.match(/^\/api\/admin\/reviews\/([^/]+)\/allow-retry$/);
    if(m==='POST' && appRetry){
      const c=await env.DB.prepare('SELECT * FROM task_completions WHERE id=?').bind(appRetry[1]).first();
      if(!c||c.status!=='rejected')fail(409,'Chỉ có thể mở lại yêu cầu App đã bị từ chối.');
      const task=await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(c.task_id).first();
      if(!task||isGmailProof(c.evidence)||await resolveTaskCategory(env,task)!=='app')fail(400,'Chỉ áp dụng nhiệm vụ App.');
      const other=await env.DB.prepare("SELECT id FROM task_completions WHERE user_id=? AND task_id=? AND status IN ('pending','approved') LIMIT 1")
        .bind(c.user_id,c.task_id).first();
      if(other)fail(409,'Thành viên đã có yêu cầu chờ duyệt hoặc đã nhận thưởng.');
      const result=await env.DB.prepare("UPDATE task_completions SET period_key='app_retry_rejected:'||id WHERE id=? AND status='rejected' AND period_key NOT LIKE 'app_retry_rejected:%'")
        .bind(c.id).run();
      if(!result.meta?.changes)fail(409,'Yêu cầu đã được mở lại trước đó.');
      return json({ok:true});
    }
    const review = p.match(/^\/api\/admin\/reviews\/([^/]+)$/);
    if (m === 'POST' && review) {
      const b = await readBody(req);
      if (!['approved', 'rejected'].includes(b.status)) fail(400, 'Trạng thái không hợp lệ.');
      const c = await env.DB.prepare('SELECT * FROM task_completions WHERE id=?').bind(review[1]).first();
      if (!c || c.status !== 'pending') fail(409, 'Không tìm thấy bằng chứng đang chờ duyệt.');
      if(b.status==='approved'&&isGmailProof(c.evidence)&&!await openGmailProof(env,c.evidence,c))fail(409,'Chưa đọc được thông tin Gmail để xét duyệt. Vui lòng kiểm tra lại.');
      const reviewTask = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(c.task_id).first();
      const isAppReview = !isGmailProof(c.evidence) && reviewTask && await resolveTaskCategory(env,reviewTask)==='app';
      if (b.retry_allowed !== undefined && (b.status!=='rejected' || !isAppReview || typeof b.retry_allowed!=='boolean'))
        fail(400,'Chỉ được chọn cho làm lại khi từ chối nhiệm vụ App.');
      const colorSortNoPhoto = c.evidence === COLOR_SORT_NO_PHOTO;
      const taskForReview = colorSortNoPhoto ? await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(c.task_id).first() : null;
      if (colorSortNoPhoto && (!taskForReview || !(await isColorSortReferralTask(env, {...taskForReview, category:'app'})))) fail(409,'Nhiệm vụ không còn hợp lệ để xét thưởng Color Sort.');
      const approvedReward = colorSortNoPhoto && b.status === 'approved' ? Number(b.reward) : Number(c.reward);
      if (colorSortNoPhoto && b.status === 'approved' && ![30,40].includes(approvedReward)) fail(400,'Chọn mức thưởng 30 hoặc 40 Lúa.');
      const isReturn=String(c.evidence||'').startsWith('[LINK_RETURN_V1]');
      const isFastReturn=isReturn&&String(c.evidence).includes('[LINK_RETURN_FAST_V1]');
      if (b.status === 'approved' && isReturn && b.revenue_confirmed !== true)
        fail(400, 'Cần xác nhận đã tự đối soát nguồn thu thật trước khi duyệt lượt quay về.');
      const isRiskHold=isReturn&&String(c.evidence).includes('[LINK_RISK_HOLD_V1]');
      const riskReason=str(b.risk_override_reason,500);
      if(b.status==='approved'&&isRiskHold&&riskReason.length<20)fail(400,'Hồ sơ cần đối soát rủi ro. Ghi căn cứ đối soát độc lập (tối thiểu 20 ký tự) trước khi duyệt.');
      if(b.status==='approved'&&isFastReturn&&riskReason.length<20)
        fail(400, 'Lượt quay về quá nhanh. Cần ghi lý do đối soát độc lập (tối thiểu 20 ký tự) trước khi duyệt.');
      const actionId = id();
      const r = await env.DB.batch([
        env.DB.prepare("UPDATE task_completions SET status=?,reward=?,period_key=CASE WHEN ?='rejected' AND ?=1 THEN 'app_retry_rejected:'||id ELSE period_key END,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'")
          .bind(b.status, approvedReward, b.status, isAppReview && b.retry_allowed===true ? 1 : 0, c.id),
        env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
          SELECT ?,?,?,'Admin duyệt nhiệm vụ','task',? WHERE ?='approved' AND EXISTS
          (SELECT 1 FROM task_completions WHERE id=? AND status='approved')
          ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
          .bind(actionId, c.user_id, approvedReward, c.id, b.status, c.id)
      ]);
      if (!r[0].meta?.changes) fail(409, 'Bằng chứng đã được xử lý.');
      if(b.status==='approved'&&isRiskHold)await event(env,req,'link_risk_hold_approved',c.user_id,'completion:'+c.id+'; đối soát: '+riskReason);
      if(b.status==='approved'&&isFastReturn)
        await event(env,req,'link_fast_return_approved',c.user_id,'completion:'+c.id+'; đối soát: '+riskReason);
      if (b.status === 'approved') await giveReferral(env, c.user_id, await getSettings(env));
      return json({ ok: true });
    }
    if (m === 'GET' && p === '/api/admin/withdrawals') {
      const rows = await env.DB.prepare(`SELECT w.*,u.email,u.name,u.status AS account_status,
        COALESCE((SELECT -e.amount-w.amount FROM wallet_entries e
          WHERE e.user_id=w.user_id AND e.reference_type='withdraw_hold' AND e.reference_id=w.id LIMIT 1),0) AS fee_lua
        FROM withdrawals w JOIN users u ON u.id=w.user_id
        ORDER BY CASE WHEN w.status='pending' THEN 0 ELSE 1 END,w.created_at DESC LIMIT 150`).all();
      return json({ withdrawals: await attachPayoutReferences(env,'bank',rows.results.map(presentWithdrawal)) });
    }
    const wd = p.match(/^\/api\/admin\/withdrawals\/([^/]+)$/);
    if (m === 'POST' && wd) {
      const b = await readBody(req), status = str(b.status, 20), note = str(b.admin_note, 500);
      if (!['approved','paid','rejected','invalid_account','held','resume'].includes(status)) fail(400, 'Trạng thái rút tiền không hợp lệ.');
      if (status === 'rejected' && !note) fail(400, 'Cần lý do khi từ chối.');
      if (status === 'paid' && !note) fail(400, 'Nhập mã giao dịch hoặc ghi chú thanh toán thật trước khi xác nhận.');
      const w = await env.DB.prepare('SELECT * FROM withdrawals WHERE id=?').bind(wd[1]).first();
      if (!w || w.status !== 'pending') fail(409, 'Yêu cầu không còn chờ xử lý.');
      const previousNote=String(w.admin_note||'');
      const holdPrefix=[PAYOUT_HOLD_PENDING,PAYOUT_HOLD_APPROVED].find(prefix=>previousNote.startsWith(prefix));
      if(status==='held'||status==='resume'){
        if(status==='held'&&(holdPrefix||!note))fail(409,'Cần lý do tạm giữ và yêu cầu chưa bị tạm giữ.');
        if(status==='resume'&&!holdPrefix)fail(409,'Yêu cầu không ở trạng thái tạm giữ.');
        const nextNote=status==='held'?(previousNote.startsWith(WITHDRAWAL_APPROVED_PREFIX)?PAYOUT_HOLD_APPROVED:PAYOUT_HOLD_PENDING)+note:(holdPrefix===PAYOUT_HOLD_APPROVED?WITHDRAWAL_APPROVED_PREFIX+'Đã duyệt, đang chờ thanh toán.':'');
        const result=await env.DB.prepare("UPDATE withdrawals SET admin_note=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND COALESCE(admin_note,'')=?").bind(nextNote,w.id,previousNote).run();
        if(!result.meta?.changes)fail(409,'Yêu cầu đã thay đổi, vui lòng tải lại.');
        await event(env,req,'admin_withdrawal_action',admin.id,`${w.id}:${status}`);
        const telegram=await sendWithdrawalTelegram(env,w,status);
        return json({ok:true,telegram,message:status==='held'?'Đã tạm giữ yêu cầu.':'Đã bỏ tạm giữ.'});
      }
      if(holdPrefix&&['approved','paid'].includes(status))fail(409,'Yêu cầu đang tạm giữ. Hãy bỏ tạm giữ trước.');
      if(['approved','paid'].includes(status)){
       const owner=await env.DB.prepare('SELECT status FROM users WHERE id=?').bind(w.user_id).first();
       if(owner?.status==='suspended')fail(409,'Tài khoản đang tạm khóa để đối chiếu. Không được duyệt hoặc ghi thanh toán khi chưa giải quyết.');
      }
      let payoutRiskOverride='',payoutRiskScore=0;
      if(['approved','paid'].includes(status)){
       const profiles=await loadFraudProfiles(env,w.user_id);
       const risk=profiles.find(x=>x.user_id===w.user_id);
       if(risk?.level==='serious'){
        payoutRiskScore=risk.score;
        payoutRiskOverride=str(b.risk_override_note,500);
        if(payoutRiskOverride.length<20)
         fail(409,'Phát hiện nhiều dấu hiệu rủi ro. Cần đối chiếu và ghi lý do cho phép chi trả trước khi tiếp tục.',{
           requires_risk_override:true,risk_score:risk.score,risk_reasons:risk.reasons
         });
       }
      }
      const wasApproved = String(w.admin_note || '').startsWith(WITHDRAWAL_APPROVED_PREFIX);
      if (status === 'approved' && wasApproved) fail(409, 'Yêu cầu đã được duyệt trước đó.');
      if (status === 'paid' && !wasApproved) fail(409, 'Bạn phải duyệt yêu cầu trước khi xác nhận đã thanh toán.');
      if (status === 'approved') {
        // Chưa thanh toán, chưa ghi thêm sổ ví. Prefix để giữ tương thích CHECK
        // status đang có trên các D1 đã triển khai (pending/paid/rejected).
        const approvedNote = WITHDRAWAL_APPROVED_PREFIX + 'Đã duyệt, đang chờ thanh toán.';
        const result = await env.DB.prepare(`UPDATE withdrawals SET admin_note=?
          WHERE id=? AND status='pending' AND admin_note NOT LIKE '[TL_WITHDRAWAL_APPROVED] %' AND COALESCE(admin_note,'')=?`)
          .bind(approvedNote, w.id, previousNote).run();
        if (!result.meta?.changes) fail(409, 'Yêu cầu đã thay đổi, vui lòng tải lại.');
        if(payoutRiskOverride)
          await event(env,req,'fraud_payout_override',admin.id,
           `${w.id}:approved:score=${payoutRiskScore}; ${payoutRiskOverride}`);
        await event(env, req, 'admin_withdrawal_action', admin.id, `${w.id}:approved`);
        const telegram=await sendWithdrawalTelegram(env,w,'approved');
        return json({ ok: true, telegram, message: 'Đã duyệt yêu cầu, đang chờ chuyển tiền.' });
      }
      const dbStatus = status === 'invalid_account' ? 'rejected' : status;
      const dbNote = status === 'invalid_account' ? INVALID_BANK_ACCOUNT_PREFIX + invalidBankAccountNote : note;
      const condition = status === 'paid'
        ? " AND admin_note LIKE '[TL_WITHDRAWAL_APPROVED] %'" : '';
      const results = await env.DB.batch([
        env.DB.prepare(`UPDATE withdrawals SET status=?,admin_note=?,reviewed_at=CURRENT_TIMESTAMP
          WHERE id=? AND status='pending'${condition} AND COALESCE(admin_note,'')=?`)
          .bind(dbStatus, dbNote, w.id, previousNote),
        env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
          SELECT ?,?,(SELECT -hold.amount FROM wallet_entries hold WHERE hold.user_id=? AND hold.reference_type='withdraw_hold' AND hold.reference_id=? LIMIT 1),'Hoàn toàn bộ Lúa rút và phí','withdraw_refund',? WHERE ?='rejected' AND EXISTS
          (SELECT 1 FROM withdrawals WHERE id=? AND status='rejected')
          ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
          .bind(id(), w.user_id, w.user_id, w.id, w.id, dbStatus, w.id)
      ]);
      if (!results[0].meta?.changes) fail(409, 'Yêu cầu đã được xử lý hoặc thay đổi.');
      if(payoutRiskOverride)
        await event(env,req,'fraud_payout_override',admin.id,
          `${w.id}:${status}:score=${payoutRiskScore}; ${payoutRiskOverride}`);
      await event(env, req, 'admin_withdrawal_action', admin.id, `${w.id}:${status}`);
      const telegram=await sendWithdrawalTelegram(env,w,status);
      return json({ ok: true, telegram, message: status === 'paid' ? 'Đã đánh dấu thanh toán. Giao dịch đã được đối chiếu.' : status === 'invalid_account' ? 'Đã báo thông tin nhận tiền không đúng và hoàn Lúa để khách gửi lại.' : 'Đã từ chối và hoàn Lúa.' });
    }
    if (m === 'POST' && p === '/api/admin/preflight-test') {
      return json({ok:true,observation:linkObservationTags(req,null),server_at:now(),test_only:true});
    }
    if (m === 'GET' && p === '/api/admin/fraud-priority') return json(await loadPriorityFraudGroups(env));
    if (m === 'GET' && p === '/api/admin/fraud-scores') {
      const [profiles,links]=await Promise.all([loadFraudProfiles(env),loadFraudConnections(env)]);
      const accountProfiles=profiles.map(p=>({
        ...p,
        ...(links.by_account[p.user_id]||{
          ip_count:0,device_count:0,shared_ip_accounts:0,shared_device_accounts:0,
          max_devices_same_ip:0,networks:[],browsers:[],related_accounts:[]
        })
      }));
      return json({profiles:accountProfiles,
        shared_networks:links.shared_networks,shared_browsers:links.shared_browsers,
        summary:{
          serious:accountProfiles.filter(x=>x.level==='serious').length,
          review:accountProfiles.filter(x=>x.level==='review').length,
          low:accountProfiles.filter(x=>x.level==='low').length,
          checked_accounts:accountProfiles.length,
          seen_accounts_30d:links.observed_accounts
        },rules_version:'d1-multi-signal-v2',audit_only:true,
        limits:{member_rows:1000,event_rows:5000,window_days:30}});
    }
    const fraudDetail=p.match(/^\/api\/admin\/fraud-account\/([^/]+)$/);
    if(m==='GET'&&fraudDetail){
      const userId=fraudDetail[1];
      const [profiles,links]=await Promise.all([
        loadFraudProfiles(env,userId),loadFraudConnections(env)
      ]);
      const profile=profiles.find(x=>x.user_id===userId);
      if(!profile||profile.status===undefined)fail(404,'Không tìm thấy thành viên.');
      return json({profile:{...profile,...(links.by_account[userId]||{
         ip_count:0,device_count:0,shared_ip_accounts:0,shared_device_accounts:0,
         max_devices_same_ip:0,networks:[],browsers:[],related_accounts:[]
       })},window_days:30});
    }
    if (m === 'GET' && p === '/api/admin/risk-events') {
      const risks = await env.DB.prepare('SELECT r.*,u.email,u.name FROM risk_events r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 150').all();
      const [recentIP,sharedDevice]=await Promise.all([
        env.DB.prepare(`SELECT ip,COUNT(DISTINCT user_id) AS n FROM risk_events
          WHERE event_type='device_seen' AND user_id IS NOT NULL AND ip NOT IN ('unknown','local','')
          AND created_at>=datetime('now','-30 days')
          GROUP BY ip HAVING COUNT(DISTINCT user_id)>=2 ORDER BY n DESC LIMIT 40`).all(),
        env.DB.prepare(`SELECT device_code,COUNT(DISTINCT user_id) AS n FROM risk_events
          WHERE event_type='device_seen' AND detail='browser_id' AND user_id IS NOT NULL
          AND created_at>=datetime('now','-30 days')
          GROUP BY device_code HAVING COUNT(DISTINCT user_id)>=2 ORDER BY n DESC LIMIT 40`).all()
      ]);
      // Historical IP warnings did not record request stage. Never infer an action from those rows.
      // Match the same canonical IPv6 /64 key as the Link quota.
      // Only link submissions existing at the warning time qualify as evidence.
      const linkAlerts=await env.DB.prepare(`WITH RECURSIVE raw AS (
        SELECT r.*,u.email,u.name,substr(r.detail,1,instr(r.detail,':')-1) AS reason,
          CASE WHEN instr(r.detail,'|')>0 THEN substr(r.detail,instr(r.detail,'|')+1)
               WHEN r.detail='link_browser_owner:list' THEN 'list' ELSE 'unknown' END AS stage,
          CASE WHEN instr(r.detail,'|')>0 THEN substr(r.detail,instr(r.detail,':')+1,instr(r.detail,'|')-instr(r.detail,':')-1)
               ELSE substr(r.detail,instr(r.detail,':')+1) END AS alert_task_id
        FROM risk_events r LEFT JOIN users u ON u.id=r.user_id
        WHERE r.event_type IN ('link_ip_quota_denied','link_browser_quota_denied')
          AND date(r.created_at,'+7 hours')=date('now','+7 hours')
        ORDER BY r.created_at DESC LIMIT 100
      ), alerts AS (
        SELECT raw.*,(${linkNetworkSQL('raw.ip')}) AS network_pattern FROM raw
      ), evidence AS (
        SELECT a.*,t.title AS task_title,
          (SELECT c.id FROM task_completions c JOIN tasks lt ON lt.id=c.task_id
           WHERE lt.category='link' AND c.user_id<>a.user_id AND c.status IN ('pending','approved','rejected')
            AND date(c.created_at,'+7 hours')=date(a.created_at,'+7 hours') AND c.created_at<=a.created_at
            AND ((a.reason='link_owner' AND (${linkNetworkSQL('c.ip')})=a.network_pattern AND c.task_id=a.alert_task_id)
              OR (a.reason='link_browser_owner' AND c.device_code=a.device_code))
           ORDER BY CASE WHEN c.status IN ('pending','approved') THEN 0 ELSE 1 END,c.created_at,c.id LIMIT 1) AS related_completion_id,
          (SELECT x.id FROM task_attempts x JOIN tasks xt ON xt.id=x.task_id
           WHERE xt.category='link' AND x.user_id<>a.user_id AND x.created_at<=a.created_at
            AND ((a.reason IN ('link_owner','link_reserved_ip') AND (${linkNetworkSQL('x.ip')})=a.network_pattern AND x.task_id=a.alert_task_id
              AND x.available_at<0 AND date(datetime(-x.available_at/1000,'unixepoch'),'+7 hours')=date(a.created_at,'+7 hours')
              AND -x.available_at<=(CAST(strftime('%s',a.created_at) AS INTEGER)+1)*1000)
              OR (a.reason='link_reserved_browser' AND x.device_code=a.device_code AND x.expires_at>CAST(strftime('%s',a.created_at) AS INTEGER)*1000
              AND date(x.created_at,'+7 hours')=date(a.created_at,'+7 hours')))
           ORDER BY x.created_at DESC,x.id LIMIT 1) AS related_attempt_id
        FROM alerts a LEFT JOIN tasks t ON t.id=a.alert_task_id
      )
      SELECT e.*,u2.email AS owner_email,u2.name AS owner_name,c.user_id AS owner_user_id,
         c.status AS owner_completion_status,c.created_at AS owner_submitted_at,ot.title AS owner_task_title,
         x.user_id AS reserved_user_id,ru.email AS reserved_email,ru.name AS reserved_name,
         x.created_at AS reserved_at,rt.title AS reserved_task_title
      FROM evidence e LEFT JOIN task_completions c ON c.id=e.related_completion_id
        LEFT JOIN users u2 ON u2.id=c.user_id LEFT JOIN tasks ot ON ot.id=c.task_id
        LEFT JOIN task_attempts x ON x.id=e.related_attempt_id LEFT JOIN users ru ON ru.id=x.user_id LEFT JOIN tasks rt ON rt.id=x.task_id
      ORDER BY e.created_at DESC`).all();
      const alertCount=await env.DB.prepare(`SELECT COUNT(*) AS n,COUNT(DISTINCT user_id) AS accounts
        FROM risk_events WHERE event_type IN ('link_ip_quota_denied','link_browser_quota_denied')
        AND date(created_at,'+7 hours')=date('now','+7 hours')`).first();
      const ipv4Observations=await env.DB.prepare(`SELECT r.user_id,u.email,u.name,
         r.ip AS cloudflare_ip,r.detail AS observed_ipv4,r.created_at
        FROM risk_events r LEFT JOIN users u ON u.id=r.user_id
        WHERE r.event_type='browser_ipv4_report'
         AND r.created_at>=datetime('now','-7 days')
        ORDER BY r.created_at DESC LIMIT 150`).all();
      const [networkSeen,unverifiedIPv4]=await Promise.all([
        env.DB.prepare(`SELECT user_id,ip,device_code,created_at FROM risk_events
          WHERE event_type='device_seen' AND user_id IS NOT NULL
          AND ip NOT IN ('unknown','local','') AND created_at>=datetime('now','-30 days')
          ORDER BY created_at DESC LIMIT 5000`).all(),
        env.DB.prepare(`SELECT user_id,detail,ip,device_code,created_at FROM risk_events
          WHERE event_type='browser_ipv4_report' AND user_id IS NOT NULL
          AND created_at>=datetime('now','-30 days')
          ORDER BY created_at DESC LIMIT 2000`).all()
      ]);
      const proxySettings=await getSettings(env);
      const [proxyEvents,proxyCounts]=await Promise.all([
        env.DB.prepare(`SELECT r.*,u.email,u.name,t.title AS task_title
          FROM risk_events r LEFT JOIN users u ON u.id=r.user_id
          LEFT JOIN tasks t ON t.id=substr(r.detail,instr(r.detail,':')+1,instr(r.detail,'|')-instr(r.detail,':')-1)
          WHERE r.event_type IN ('link_proxy_blocked','link_proxy_unavailable')
          AND date(r.created_at,'+7 hours')=date('now','+7 hours')
          ORDER BY r.created_at DESC LIMIT 100`).all(),
        env.DB.prepare(`SELECT event_type,substr(detail,1,instr(detail,':')-1) AS reason,COUNT(*) AS n
          FROM risk_events WHERE event_type IN ('link_proxy_blocked','link_proxy_unavailable')
          AND date(created_at,'+7 hours')=date('now','+7 hours') GROUP BY event_type,reason`).all()
      ]);
      const [observed,observedCount]=await Promise.all([
        env.DB.prepare(`SELECT r.*,u.email,u.name,t.title AS task_title
          FROM risk_events r LEFT JOIN users u ON u.id=r.user_id
          LEFT JOIN tasks t ON t.id=substr(r.detail,instr(r.detail,':')+1,instr(r.detail,'|')-instr(r.detail,':')-1)
          WHERE r.event_type='link_preflight_observation' AND date(r.created_at,'+7 hours')=date('now','+7 hours')
          ORDER BY r.created_at DESC LIMIT 100`).all(),
        env.DB.prepare(`SELECT COUNT(*) AS n,COUNT(DISTINCT user_id) AS accounts FROM risk_events
          WHERE event_type='link_preflight_observation' AND date(created_at,'+7 hours')=date('now','+7 hours')`).first()
      ]);
      const [browserHistory,preflightStats]=await Promise.all([loadLinkBrowserHistory(env).catch(()=>null),loadLinkPreflightStats(env).catch(()=>null)]);
      return json({ proxy_guard:{enabled:proxySettings.link_proxy_enabled==='1',key_configured:!!String(env.IPAPI_API_KEY||'').trim(),counts:proxyCounts.results,events:proxyEvents.results},browser_history:browserHistory,link_observations:{events:observed.results,count:observedCount?.n||0,accounts:observedCount?.accounts||0,checks:preflightStats},events: risks.results, repeated_ips: recentIP.results, repeated_devices:sharedDevice.results,
        ipv4_observations:ipv4Observations.results,
        network_alerts:networkAlerts(networkSeen.results,unverifiedIPv4.results),
        ipv4_inventory:ipv4Inventory(networkSeen.results,unverifiedIPv4.results),
        link_alerts:linkAlerts.results,link_alert_count:alertCount.n,link_alert_accounts:alertCount.accounts });
    }
    if (m === 'GET' && p === '/api/admin/settings') return json({ settings: await getSettings(env),proxy_key_configured:!!String(env.IPAPI_API_KEY||'').trim() });
    if (m === 'PUT' && p === '/api/admin/settings') {
      const body = await readBody(req), entries = [];
      if(Object.hasOwn(body,'telegram_group_enabled')||Object.hasOwn(body,'telegram_group_url')){
        const current=await getSettings(env);
        const enabled=Object.hasOwn(body,'telegram_group_enabled')?String(body.telegram_group_enabled):current.telegram_group_enabled;
        const raw=Object.hasOwn(body,'telegram_group_url')?body.telegram_group_url:current.telegram_group_url;
        if(!['0','1'].includes(enabled))fail(400,'Chọn Bật hoặc Tắt nhóm Telegram.');
        if(typeof raw!=='string'||(raw.trim()&&!telegramGroupUrl(raw)))fail(400,'Link Telegram không hợp lệ. Dùng liên kết mời https://t.me/+... hoặc https://t.me/tennhom.');
        if(enabled==='1'&&!telegramGroupUrl(raw))fail(400,'Nhập liên kết mời nhóm Telegram trước khi bật.');
        if(Object.hasOwn(body,'telegram_group_url'))body.telegram_group_url=telegramGroupUrl(raw);
      }
      const popupKeys=Object.keys(DEFAULTS).filter(k=>k.startsWith('announcement_popup_')&&k!=='announcement_popup_revision');
      if(['announcement',...popupKeys].some(k=>Object.hasOwn(body,k))){
        const current=await getSettings(env),next={...current};
        for(const k of ['announcement',...popupKeys])if(Object.hasOwn(body,k)){
          const max=k==='announcement'?1000:k==='announcement_popup_title'?100:60;
          if(typeof body[k]!=='string'||body[k].trim().length>max)fail(400,'Nội dung thông báo không hợp lệ hoặc quá dài.');
          next[k]=body[k].trim();
        }
        for(const k of ['announcement_popup_enabled','announcement_popup_share'])if(!['0','1'].includes(next[k]))fail(400,'Chọn bật hoặc tắt thông báo.');
        if(!['green','gold','blue'].includes(next.announcement_popup_tone)||!['daily','once'].includes(next.announcement_popup_frequency))fail(400,'Màu hoặc tần suất không hợp lệ.');
        for(const k of ['announcement_popup_start','announcement_popup_end']){
          const v=next[k];if(v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))fail(400,'Ngày hiển thị không hợp lệ.');
        }
        if(next.announcement_popup_start&&next.announcement_popup_end&&next.announcement_popup_start>next.announcement_popup_end)fail(400,'Ngày kết thúc phải từ ngày bắt đầu.');
        if(next.announcement_popup_enabled==='1'&&(!next.announcement||!next.announcement_popup_title||!next.announcement_popup_ack||(next.announcement_popup_share==='1'&&!next.announcement_popup_share_label)))fail(400,'Nhập đủ tiêu đề, nội dung và tên nút thông báo.');
        if(['announcement',...popupKeys].some(k=>next[k]!==current[k]))entries.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('announcement_popup_revision',id()));
      }
      for (const key of Object.keys(DEFAULTS)) {
        if(key==='announcement_popup_revision')continue;
        if (!(key in body)) continue;
        const noticeKey=['task_security_notice_vi','task_security_notice_hmn'].includes(key);
        const maxLength=noticeKey?500:key==='withdrawal_rules'?2000:key==='withdrawal_payment_time'?120:key==='announcement'?1000:key==='telegram_group_url'?300:100;
        if(['withdrawal_rules','withdrawal_payment_time'].includes(key)&&
          (typeof body[key]!=='string'||!body[key].trim()||body[key].trim().length>maxLength))
          fail(400,'Nhập nội dung quy định (tối đa 2000 ký tự) và thời gian thanh toán (tối đa 120 ký tự) hợp lệ.');
        if(noticeKey&&(typeof body[key]!=='string'||!body[key].trim()||body[key].trim().length>maxLength))fail(400,'Cảnh báo nhiệm vụ phải có nội dung, tối đa 500 ký tự mỗi ngôn ngữ.');
        let value = str(body[key], maxLength);
        if (['signup_enabled', 'withdrawals_enabled','telegram_group_enabled'].includes(key) && !['0', '1'].includes(value)) fail(400, `${key}: chỉ 0 hoặc 1.`);
        if (['checkin_reward', 'referral_reward', 'min_withdraw_lua', 'lua_per_vnd', 'withdrawal_fee_lua', 'card_fee_lua', 'withdrawal_fee_vnd', 'payout_free_from_vnd'].includes(key)
            && (!/^\d+$/.test(value) || Number(value) > 10000000)) fail(400, `${key}: chỉ số từ 0 đến 10 triệu.`);
        if(key==='withdrawal_min_vnd'&&(!/^\d+$/.test(value)||Number(value)<1||Number(value)>10000000))fail(400,'Mức rút tối thiểu phải từ 1 đến 10.000.000đ.');
        if(key==='payout_free_from_vnd'&&Number(value)<5000)fail(400,'Ngưỡng miễn phí phải từ 5.000đ trở lên.');
        if(key==='link_proxy_enabled'&&!['0','1'].includes(value))fail(400,'Chọn Bật hoặc Tắt kiểm tra VPN/Proxy.');
        if(key==='link_proxy_enabled'&&value==='1'&&!String(env.IPAPI_API_KEY||'').trim())fail(400,'Chưa có Secret IPAPI_API_KEY trên Cloudflare.');
        if(key==='quota_link_ip_exclusive'&&!['0','1'].includes(value))fail(400,'Chọn Bật hoặc Tắt giới hạn IP.');
        if(key==='quota_link_device_exclusive'&&!['0','1'].includes(value))fail(400,'Chọn Bật hoặc Tắt giới hạn trình duyệt.');
        if (['quota_user_tasks_daily','quota_device_accounts_daily','quota_ip_accounts_daily','quota_link_tasks_ip_24h','quota_link_tasks_device_24h'].includes(key)
            && (!/^\d+$/.test(value) || Number(value)>100)) fail(400, `${key}: chỉ số nguyên từ 0 đến 100; 0 để tắt.`);
        if(key==='quota_device_accounts_daily'&&Number(value)>1)value='1';
        if(key==='quota_user_tasks_daily')value='0';
        if (key === 'site_name' && value.length < 2) fail(400, 'Tên website quá ngắn.');
        entries.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key, value));
      }
      if (!entries.length) fail(400, 'Chưa có cài đặt nào.');
      await env.DB.batch(entries);
      await event(env, req, 'admin_settings', admin.id, entries.length + ' giá trị');
      return json({ ok: true });
    }
  }
  fail(404, 'Không tìm thấy đường dẫn API.');
}
// Read-only provider reconciliation of previously submitted, eligible link attempts.
// Never create a link, reopen a rejected completion, or infer a paid view from an error.
async function retryPendingLinkViews(env){
 const stats={selected:0,checked:0,approved:0,errors:0};
 const rows=await env.DB.prepare(`SELECT c.id,c.user_id,c.task_id,c.evidence,a.id AS attempt_id, snap.value AS snapshot,
    ts.value AS task_config, retry.value AS retry_state
  FROM task_completions c JOIN task_attempts a ON a.consumed_by=c.id AND a.user_id=c.user_id AND a.task_id=c.task_id
  JOIN tasks t ON t.id=c.task_id AND t.category='link' AND t.is_active=1
  JOIN users u ON u.id=c.user_id AND u.status='active'
  JOIN settings snap ON snap.key='link_source_attempt:'||a.id
  JOIN settings ts ON ts.key='link_source_task:'||c.task_id
  JOIN settings src ON src.key=COALESCE(json_extract(snap.value,'$.source_key'),'link_source_config:'||json_extract(snap.value,'$.id'))
  JOIN settings alias ON alias.key='link_source_alias:'||json_extract(snap.value,'$.id')||':'||json_extract(snap.value,'$.alias') AND alias.value=a.id
  LEFT JOIN settings retry ON retry.key='link_view_retry:'||c.id
  WHERE c.status='pending' AND c.created_at>=datetime('now','-72 hours')
    AND c.evidence LIKE '[LINK_RETURN_V1]%' AND instr(c.evidence,'[LINK_RETURN_FAST_V1]')=0 AND instr(c.evidence,'[LINK_RISK_HOLD_V1]')=0
    AND (instr(c.evidence,'[LINK_RETURN_RECOVERED_V1]')=0 OR (${LINK_RECOVERY_AUTO_WINDOW}))
    AND (instr(c.evidence,'; View API: 0 (chờ đối soát doanh thu)')>0 OR instr(c.evidence,'; View API: 1 (chờ đối soát doanh thu)')>0 OR instr(c.evidence,'; View API: Chưa xác nhận (chờ đối soát doanh thu)')>0)
    AND json_extract(snap.value,'$.verification')='api_auto' AND json_extract(snap.value,'$.baseline')=0
    AND json_extract(ts.value,'$.verification')='api_auto' AND json_extract(ts.value,'$.id')=json_extract(snap.value,'$.id')
    AND COALESCE(json_extract(ts.value,'$.method'),'')=COALESCE(json_extract(snap.value,'$.method'),'')
    AND src.value=json_extract(snap.value,'$.config')
    AND COALESCE(json_extract(retry.value,'$.stopped'),0)=0
    AND COALESCE(json_extract(retry.value,'$.last'),0)<=?
    AND NOT EXISTS(SELECT 1 FROM risk_events e WHERE e.user_id=c.user_id AND e.event_type='link_return_too_fast' AND e.detail='attempt:'||a.id)
  ORDER BY COALESCE(json_extract(retry.value,'$.last'),0),c.created_at,c.id LIMIT 5`).bind(now()-90*1000).all();
 stats.selected=rows.results.length;
 for(const row of rows.results){
  try{
   const snap=JSON.parse(row.snapshot),source=await getSource(env,snap.id,snap.profile||'');
   // Reserve this check; concurrent cron executions cannot claim the same old state.
   const key='link_view_retry:'+row.id, stamp=JSON.stringify({last:now(),views:null,stopped:false});
   const lease=row.retry_state===null||row.retry_state===undefined
    ?await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').bind(key,stamp).run()
    :await env.DB.prepare('UPDATE settings SET value=? WHERE key=? AND value=?').bind(stamp,key,row.retry_state).run();
   if(!lease.meta?.changes)continue;
   // Rotate unavailable sources too, so one disabled provider cannot starve the queue.
   if(!autoRewardEnabled(env,source)||sourceConfigKey(source)!==(snap.source_key||SOURCE_PREFIX+snap.id)||JSON.stringify(source)!==snap.config)continue;
   let views=null;
   try{stats.checked++;views=await checkSourceView(source,snap.alias,sourceToken(env,source,'view'));}catch{stats.errors++;}
   await env.DB.prepare('UPDATE settings SET value=? WHERE key=? AND value=?').bind(JSON.stringify({last:now(),views,stopped:views!==null&&views>1}),key,stamp).run();
   if(!autoRewardEligible({views,baseline:snap.baseline,fastReturn:false,confirmed:autoRewardEnabled(env,source),unchanged:true}))continue;
   const risk=await safeLinkRiskAssessment(env,row.user_id,false,row.attempt_id);
   if(risk.hold){await env.DB.prepare("UPDATE task_completions SET evidence=evidence||? WHERE id=? AND status='pending' AND evidence=?").bind(linkRiskEvidence(risk),row.id,row.evidence).run();continue;}
   const approved=await env.DB.batch([
    env.DB.prepare(`UPDATE task_completions SET status='approved',reviewed_at=CURRENT_TIMESTAMP,
      evidence=evidence||' [API_AUTO_V1] Đã xét tự động sau đối soát lại.'
      WHERE id=? AND status='pending' AND evidence=? AND created_at>=datetime('now','-72 hours')
      AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='active')
      AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND is_active=1 AND category='link')
      AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)
      AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)
      AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)
      AND EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)
      AND EXISTS(SELECT 1 FROM task_attempts a JOIN settings snap ON snap.key='link_source_attempt:'||a.id
        WHERE a.id=? AND a.consumed_by=? AND a.user_id=? AND a.task_id=?
        AND (instr(task_completions.evidence,'[LINK_RETURN_RECOVERED_V1]')=0 OR EXISTS(
          SELECT 1 FROM task_completions c WHERE c.id=a.consumed_by AND (${LINK_RECOVERY_AUTO_WINDOW}))))
      AND NOT EXISTS(SELECT 1 FROM risk_events WHERE user_id=? AND event_type='link_return_too_fast' AND detail=?)`)
      .bind(row.id,row.evidence,row.user_id,row.task_id,TASK_SOURCE_PREFIX+row.task_id,row.task_config,snap.source_key||SOURCE_PREFIX+snap.id,snap.config,ATTEMPT_SOURCE_PREFIX+row.attempt_id,row.snapshot,'link_source_alias:'+snap.id+':'+snap.alias,row.attempt_id,row.attempt_id,row.id,row.user_id,row.task_id,row.user_id,'attempt:'+row.attempt_id),
    env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
      SELECT ?,user_id,reward,'Tự động xác minh nguồn link','task',id FROM task_completions WHERE id=? AND status='approved' AND instr(evidence,'[API_AUTO_V1]')>0
      ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`).bind(id(),row.id)
   ]);
   if(approved[0].meta?.changes){stats.approved++;await giveReferral(env,row.user_id,await getSettings(env));}
  }catch(error){stats.errors++;console.error('Link reconciliation failed:',error?.name||'Error');}
 }
 return stats;
}
export default {
  async scheduled(event, env) {
    if(event.cron==='0 * * * *'){
      const started_at=new Date().toISOString();
      try{const stats=await retryPendingLinkViews(env);await recordLinkRun(env,{started_at,finished_at:new Date().toISOString(),status:stats.errors?'partial':'completed',...stats}).catch(()=>{});}
      catch(error){await recordLinkRun(env,{started_at,finished_at:new Date().toISOString(),status:'failed'}).catch(()=>{});throw error;}
      return;
    }
    // Ignore obsolete or unknown triggers during deployment propagation.
    if(event.cron!=='0 2 * * *')return;
    // Chuyển chi tiết cũ của thành viên sang trạng thái đã dọn; giữ bản ghi lõi
    // để Admin tra cứu/đối soát và để bộ đếm trọn đời không bị giảm.
    // Chuyển bằng chứng Gmail cũ sang khóa chống gửi trùng trước khi xóa chi tiết.
    await retainLegacyGmailPairs(env,
      "status IN ('approved','rejected') AND COALESCE(reviewed_at,created_at)<datetime('now','-7 days') AND evidence NOT IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') AND user_id IN (SELECT id FROM users WHERE role='member')",[]);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now()),
      env.DB.prepare(`UPDATE task_completions SET
        evidence=CASE WHEN evidence IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1') THEN evidence ELSE ? END
        WHERE id IN (
          SELECT c.id FROM task_completions c JOIN users u ON u.id=c.user_id
          WHERE u.role='member' AND c.status IN ('approved','rejected')
            AND COALESCE(c.reviewed_at,c.created_at)<datetime('now','-7 days')
            AND c.evidence NOT IN ('EVIDENCE_REMOVED_V1','ADMIN_REVIEW_CLEARED_V1')
          ORDER BY c.created_at,c.id LIMIT 5000
        )`).bind(PROOF_REMOVED_MARKER),
      env.DB.prepare(`UPDATE card_redemptions SET card_payload_encrypted=''
        WHERE rowid IN (
          SELECT r.rowid FROM card_redemptions r JOIN users u ON u.id=r.user_id
          WHERE u.role='member' AND r.status='delivered'
            AND r.delivered_at<datetime('now','-7 days') AND r.card_payload_encrypted<>''
          ORDER BY r.delivered_at,r.id LIMIT 5000
        )`),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'af4_budget:%' AND CAST(json_extract(value,'$.until') AS INTEGER)<?").bind(now()),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'af4_turnstile_used:%' AND CAST(value AS INTEGER)<?").bind(now()),
      env.DB.prepare("DELETE FROM login_attempts WHERE created_at<datetime('now','-30 days')"),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'link_view_retry:%' AND NOT EXISTS(SELECT 1 FROM task_completions c WHERE c.id=substr(settings.key,17) AND c.status='pending' AND c.created_at>=datetime('now','-72 hours'))"),
      env.DB.prepare("DELETE FROM task_attempts WHERE created_at<datetime('now','-7 days') AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id=task_attempts.task_id AND t.category='link')"),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'link_source_issued:%' AND NOT EXISTS(SELECT 1 FROM task_attempts a WHERE a.id=substr(settings.key,20) AND a.created_at>=datetime('now','-2 days'))"),
      env.DB.prepare("DELETE FROM risk_events WHERE created_at<datetime('now','-90 days')"),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'link_preflight_stats:%' AND substr(key,22,10)<?").bind(vnDay(now()-90*DAY)),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'google_oauth_flow:%' AND json_extract(value,'$.expires')<?").bind(now()),
      env.DB.prepare("DELETE FROM settings WHERE key LIKE 'google_signup_pending:%' AND json_extract(value,'$.expires')<?").bind(now())
    ]);
  },
  async fetch(req, env) {
    const incoming=new URL(req.url);
    // Upgrade the public site before serving a page or accessing D1.
    // Never forward an insecure write body; keep localhost test/dev unchanged.
    if(incoming.hostname==='nhiemvu.click'&&incoming.protocol==='http:'){
      incoming.protocol='https:';incoming.port='';
      if(['GET','HEAD'].includes(req.method))
        return new Response(null,{status:302,headers:{Location:incoming.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
      return json({error:'Kết nối chưa an toàn. Vui lòng mở https://nhiemvu.click và thử lại.'},400);
    }
    const path=incoming.pathname;
    const pathReturn=/^\/verify-link\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/?$/i.exec(path);
    if(pathReturn&&['GET','HEAD'].includes(req.method)){
      const destination=new URL('/verify-link',req.url);
      destination.searchParams.set('link_return',pathReturn[1]);
      destination.searchParams.set('link_session',pathReturn[2]);
      return new Response(null,{status:302,headers:{Location:destination.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(path==='/verify-link')return env.ASSETS.fetch(new Request(new URL('/',req.url),req));
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return json({ error: 'Phương thức không được hỗ trợ.' }, 405);
    try { return await handler(req, env); }
    catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      console.error('API error:', e?.message || e);
      if (String(e?.message || '').includes('UNIQUE constraint')) return json({ error: 'Thông tin đã tồn tại hoặc thao tác đã được thực hiện.' }, 409);
      return json({ error: 'Máy chủ gặp lỗi. Vui lòng kiểm tra cài đặt hoặc thử lại.' }, 500);
    }
  }
};
