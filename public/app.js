import {adminToggle,memberRaceCard,memberRaceNav,adminRaceCard,adminRaceCatalog,startRaceClock} from './link-race-ui.js?v=20261207-race-private';
import { adminOperationsPage, adminOverviewPage } from './admin-dashboard-ui.js?v=20261204-queue-audit';
import { shopPage, adminShopPage, handleShopAction, handleShopSubmit, previewShopPhoto } from './shop-ui.js?v=20261204-legacy-browser';
import { shopOrdersPage, adminShopOrdersPage, handleShopOrderAction, handleShopOrderSubmit, filterShopHistory } from './shop-orders-ui.js?v=20261202-text-guides';
import { cardRedemptionsPage, cardHistoryRows, adminCardRedemptionsPage, handleCardAction, handleCardSubmit, telegramPayoutCard } from './card-redemptions-ui.js?v=20261204-race-switch';
import { payoutAccountsPage, handlePayoutAccountAction, handlePayoutAccountSubmit } from './payout-accounts-ui.js?v=20261114-withdraw-max-v1';
// Dịch thông báo trình duyệt mà không thay đổi dữ liệu Admin nhập.
let tlDialogAnchor=null;
// Stable action/record keys survive rerenders; never store passwords, tokens or form contents.
const pendingInteractions=new Set();
function interactionKey(type,name,id=''){
 const record=String(id||'');
 if(name==='link-race-save'||name==='link-race-settle'||name==='link-race-pause'||name==='link-race-cancel')return 'link-race-config';
 if(name==='withdraw'||name==='card-redeem')return 'member-payout';
 if(name==='leave-link-return'||name==='retry-link-return'||name==='link-return-captcha')return 'link-return';
 if(name==='review'||name==='allow-app-retry'||name==='erase-review-record')return 'review:'+record;
 if(name==='withdraw-admin')return 'withdrawal:'+record;
 if(name.startsWith('card-admin-')||name==='card-deliver')return 'card-record:'+record;
 if(name.startsWith('card-telegram-'))return 'telegram-link';
 if(name==='shop-showcase-ready'||name==='shop-request-ready'||name==='shop-request-reject'||name==='shop-direct-reply'||name==='shop-fulfill')return 'shop-request:'+record;
 if(['shop-order-provisional','shop-order-estimate','shop-order-resolve','shop-order-reject'].includes(name))return 'shop-order:'+record;
 if(name==='payout-account-default'||name==='payout-account-delete'||name==='payout-account')return 'payout-account:'+record;
 if(name==='delete-task'||name==='admin-task')return 'task-edit:'+record;
 if(name==='delete-link-source'||name==='link-source-identity'||name==='link-source-save')return 'source-edit:'+record;
 if(['login','register','google-login','google-register','google-complete','google-cancel','google-link','logout','setup'].includes(name))return 'auth-operation';
 return type+':'+name+':'+record;
}
function beginInteraction(key){
 if(pendingInteractions.has(key))return null;
 pendingInteractions.add(key);
 let released=false;
 return ()=>{if(!released){released=true;pendingInteractions.delete(key);}};
}
let tlActiveDialog=null;
const reviewDecisionsPending=new Set();
// One Admin card decision at a time, including both dialogs and the API request.
let adminCardDecisionPending=false;
document.addEventListener('click',e=>{const b=e.target.closest('button');if(b&&!tlActiveDialog&&!b.closest('.tl-inline-dialog'))tlDialogAnchor=b;},true);
document.addEventListener('submit',e=>{if(!tlActiveDialog)tlDialogAnchor=e.target;},true);
function tlAsk(message,initial,entry){
 // A second click must cancel its own request, never share the first confirmation.
 if(tlActiveDialog){
  if(tlActiveDialog.panel.isConnected)return Promise.resolve(entry?null:false);
  tlActiveDialog.cancel();
 }
 return new Promise(resolve=>{
  const anchor=tlDialogAnchor;
  if(anchor&&!anchor.isConnected){resolve(entry?null:false);return;}
  const scope=anchor?.isConnected?anchor.closest('form,.admin-record,.cards-admin-item,.card,.modal,.auth-card')||anchor.parentElement:app.querySelector('.modal,.auth-card,.content')||app;
  const panel=document.createElement('div');panel.className='tl-inline-dialog';panel.setAttribute('role','group');panel.setAttribute('aria-label','Xác nhận thao tác');
  const title=document.createElement('strong');title.textContent=entry?'Nhập thông tin':'Xác nhận thao tác';
  const copy=document.createElement('p');copy.textContent=message;panel.append(title,copy);
  let input;if(entry){input=document.createElement('textarea');input.value=initial??'';input.setAttribute('aria-label',message);panel.append(input);}
  const actions=document.createElement('div');actions.className='tl-dialog-actions';
  const cancel=document.createElement('button'),ok=document.createElement('button');cancel.type=ok.type='button';cancel.textContent='Hủy';ok.textContent='Xác nhận';ok.className='btn';
  let done=false;const finish=value=>{if(done)return;done=true;observer.disconnect();if(tlActiveDialog?.panel===panel)tlActiveDialog=null;panel.remove();resolve(value);};
  const observer=new MutationObserver(()=>{if(!panel.isConnected)finish(entry?null:false);});
  cancel.onclick=()=>finish(entry?null:false);ok.onclick=()=>finish(entry?input.value:true);actions.append(cancel,ok);panel.append(actions);
  const target=anchor?.matches('form')?anchor.querySelector('button[type="submit"]'):anchor;
  if(target?.isConnected&&scope.contains(target)&&target!==scope){const row=target.closest('.form-row,.actions,.btn-row,.cards-admin-actions,.admin-record-actions,.shop-direct-fields,.shop-order-paste-row');(row&&scope.contains(row)?row:target).insertAdjacentElement('afterend',panel);}else scope.append(panel);
  tlActiveDialog={panel,cancel:()=>finish(entry?null:false)};
  observer.observe(document.body,{childList:true,subtree:true});panel.scrollIntoView({block:'nearest',behavior:'smooth'});(input||cancel).focus({preventScroll:true});
 });
}
window.tlConfirm=message=>tlAsk(message,'',false);
window.tlPrompt=(message,initial='')=>tlAsk(message,initial,true);
const localizedConfirm=message=>window.tlConfirm((typeof window.TramI18n?.translateLabel==='function'?window.TramI18n.translateLabel(message):message));
const localizedPrompt=(message,defaultValue='')=>window.tlPrompt((typeof window.TramI18n?.translateLabel==='function'?window.TramI18n.translateLabel(message):message),defaultValue);
// Giao diện dùng dữ liệu thật từ /api. Không gán Lúa ở phía trình duyệt.
const app = document.getElementById('app');
// Trang chủ được viết sẵn trong HTML để cả khách và công cụ tìm kiếm đọc được.
const publicHomeHTML = app.innerHTML;
function themeToggle(){return `<button type="button" class="theme-toggle" data-theme-toggle aria-label="Chế độ tối" aria-pressed="${window.TramTheme?.current==='dark'}" title="Đổi giao diện sáng / tối"><svg class="theme-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/></svg><svg class="theme-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg></button>`;}
const state = { meta: {}, me: null, googlePending: null, accountHold: null, view: 'overview', authMode: 'login', adminTasks: [], taskEdit: null, attempt: null, returnChallenge: null, pendingTaskRules: null, memberTasks: [], taskFilter:'link',adminTaskFilter:'link',adminReviewFilter:'link',adminReviewStatus:'pending',adminReviewPage:1,adminReviewRetryOnly:false,rewardAuditSource:'',rewardAuditQuery:'',rewardAuditPage:1,fraudFilter:'serious',fraudSearch:'',shopCategory:'all',shopEdit:null,savedPayoutAccounts:[],savedManagerOpen:false,payoutMethod:'bank' };
let paidRotationTimer=null,paidRefreshTimer=null;
function stopPaidRotation(){
 if(paidRotationTimer!==null){clearInterval(paidRotationTimer);paidRotationTimer=null;}
 if(paidRefreshTimer!==null){clearInterval(paidRefreshTimer);paidRefreshTimer=null;}
}
function paidRelativeTime(at){
 const t=new Date(at).getTime();if(!Number.isFinite(t))return dt(at);
 const m=Math.max(0,Math.floor((Date.now()-t)/60000));
 return m<1?'Vừa xong':m<60?m+' phút trước':m<1440?Math.floor(m/60)+' giờ trước':Math.floor(m/1440)+' ngày trước';
}
function paymentSlides(payments){
 return payments.map((p,i)=>`<div class="paid-slide" data-payment-index="${i}" ${i?'hidden':''}>
 <span class="paid-ref-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12l4 4 8-9" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
 <div class="paid-ref-head"><strong>Rút tiền thành công</strong><span class="paid-ref-meta">TK <b>${esc(p.masked_account)}</b></span></div>
 <div class="paid-ref-amount"><b>${fmt(p.vnd_amount)} đ</b><time title="${esc(dt(p.at))}">${esc(paidRelativeTime(p.at))}</time></div>
 </div>`).join('');
}
function displayPaidRotation(index){
 const box=document.getElementById('paid-rotation');if(!box)return;
 const slides=[...box.querySelectorAll('.paid-slide')];if(!slides.length)return;
 const next=((index%slides.length)+slides.length)%slides.length;
 const old=slides.find(x=>!x.hidden);
 const show=()=>{if(!box.isConnected||!slides[next].isConnected)return;slides.forEach((slide,i)=>{slide.classList.remove('paid-ref-exit');slide.hidden=i!==next;});box.dataset.active=String(next);};
 if(old&&old!==slides[next]&&!matchMedia('(prefers-reduced-motion: reduce)').matches){old.classList.add('paid-ref-exit');setTimeout(show,160);}else show();
}
function paidAnnouncementSignature(records){
 return records.map(p=>[p.id||'',p.vnd_amount||'',p.at||''].join(':')).join('|');
}
let paidRefreshInFlight=false;
async function refreshPaidRotation(){
 const box=document.getElementById('paid-rotation');
 if(!box||!box.isConnected||state.me?.user?.role!=='member'||document.hidden||paidRefreshInFlight)return;
 paidRefreshInFlight=true;
 try{
  // Endpoint nhỏ chỉ đọc giao dịch thật đã được Admin chuyển khoản, không tải lại
  // toàn bộ thống kê nhiệm vụ sau mỗi lần kiểm tra.
  const r=await api('/api/public-paid-announcements');
  if(!box.isConnected||document.getElementById('paid-rotation')!==box||
     state.me?.user?.role!=='member')return;
  const records=r.recent_payments||[];
  const signature=paidAnnouncementSignature(records);
  if(signature===box.dataset.signature)return;
  const slidesHost=box.querySelector('.paid-rotation-slides');
  if(!slidesHost)return;
  slidesHost.innerHTML=records.length?paymentSlides(records):
   '<strong>↗ THÔNG BÁO THANH TOÁN</strong><p>Chưa có khoản rút từ 5.000đ nào được Admin xác nhận đã chuyển.</p>';
  box.dataset.signature=signature;
  box.classList.toggle('has-paid-rotation',records.length>1);
  // Giao dịch mới của Admin xuất hiện tự động: chạy lại theo thứ tự cũ -> mới.
  displayPaidRotation(0);
  startPaidRotation();
 }catch{
  // Lỗi mạng không được tạo giao dịch giả hoặc xóa dữ liệu đang hiển thị.
 }finally{paidRefreshInFlight=false;}
}
function startPaidRotation(){
 stopPaidRotation();
 const box=document.getElementById('paid-rotation');if(!box)return;
 const slides=box.querySelectorAll('.paid-slide');
 // Tự chuyển giữa các giao dịch cũ -> mới, kể cả khi bật Giảm chuyển động trên iPhone.
 // Nếu chọn Giảm chuyển động, CSS sẽ tắt hiệu ứng nhưng vẫn cập nhật nội dung.
 // Nếu chỉ có 1 giao dịch thật từ 5.000đ, giữ nguyên; không nhân bản giao dịch.
 if(slides.length>1){
  paidRotationTimer=setInterval(()=>{
   if(!box.isConnected||state.me?.user?.role!=='member'){stopPaidRotation();return;}
   if(!document.hidden)displayPaidRotation(Number(box.dataset.active||0)+1);
  },2000);
 }
 // Luôn theo dõi giao dịch mới kể cả lúc chỉ có 0/1 khoản thanh toán.
 // Khi Admin xác nhận Đã thanh toán, mọi thẻ đang mở sẽ cập nhật trong ~15 giây.
 paidRefreshTimer=setInterval(refreshPaidRotation,15000);
}
// iPhone tạm dừng timer khi chuyển tab: tự kiểm tra ngay lúc mở website trở lại.
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)refreshPaidRotation();
});
const BANK_LIST = [
  ['','-- Chọn ngân hàng nhận tiền --'],
  ['BVBank','BVBank (hỗ trợ số tài khoản liên kết ZaloPay 99ZP)'],['Vietcombank','Vietcombank'],['BIDV','BIDV'],['VietinBank','VietinBank'],
  ['Agribank','Agribank'],['MB Bank','MB Bank'],['Techcombank','Techcombank'],
  ['ACB','ACB'],['VPBank','VPBank'],['TPBank','TPBank'],
  ['Sacombank','Sacombank'],['VIB','VIB'],['SHB','SHB'],
  ['HDBank','HDBank'],['MSB','MSB'],['OCB','OCB'],
  ['SeABank','SeABank'],['Eximbank','Eximbank'],['LPBank','LPBank'],
  ['Nam A Bank','Nam A Bank'],['PVcomBank','PVcomBank'],['Bac A Bank','Bac A Bank'],
  ['NCB','NCB'],['BaoViet Bank','BaoViet Bank'],['VietABank','VietABank'],
  ['other','Ngân hàng khác (nhập tên)']
];
const NAV = [
  ['overview','◈','Tổng quan'],['tasks','▤','Nhiệm vụ'],['race','🏆','Đua Top'],['shop','🛍️','Mua sắm nhận Lúa'],['shop-orders','📦','Đơn hàng & Lúa'],['referrals','♧','Tuyển Ref'],
  ['benefits','✦','Phúc lợi'],['withdrawals','⇢','Rút tiền'],['history','◷','Lịch sử'],['member-rules','▧','Nội quy & Chính sách'],['profile','☻','Hồ sơ']
];
const ADMIN_NAV = [
  ['admin-overview','◈','Tổng quan Admin'],['admin-tasks','▤','Quản lý nhiệm vụ'],['admin-shop','🛍️','Quản lý mua sắm'],['admin-shop-orders','📦','Duyệt đơn TikTok'],
  ['admin-users','☻','Thành viên'],['admin-reviews','✓','Duyệt bằng chứng'],['admin-reward-audit','↻','Đối soát thưởng'],
  ['admin-withdrawals','⇢','Quản lý giao dịch'],['admin-security','♙','Chống gian lận'],
  ['admin-sources','↗','Nguồn API'],['admin-rules','▧','Nội quy & Chính sách'],['admin-settings','⚙','Cài đặt'],['profile','☻','Hồ sơ của tôi']
];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const viNumberFormat=new Intl.NumberFormat('vi-VN');
const fmt = v => viNumberFormat.format(Number(v || 0));
// Mã tham chiếu ổn định dựa trên UUID hiện có; không phải thêm cột hay đánh lại lịch sử D1.
const withdrawalCode = id => '#'+String(id||'').replace(/-/g,'').slice(0,12).toUpperCase();
// Chỉ che trong giao diện thành viên; mã gốc và kiểm tra chống gian lận không đổi.
const maskDeviceCode = value => {
 const raw=String(value||'').trim();
 return raw ? raw.slice(0,10)+'•'.repeat(Math.max(0,raw.length-10)) : '—';
};
const dt = v => v ? new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z')).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}) : '—';
const safeUrl = v => /^https:\/\//i.test(String(v || '')) ? esc(v) : '';
const chip = v => `<span class="chip ${esc(v)}">${({approved:'Đã duyệt',pending:'Đang chờ',review:'Không nghiêm trọng',serious:'Nghiêm trọng',rejected:'Từ chối',invalid_account:'Số tài khoản không đúng',low:'Thấp',paid:'Đã thanh toán',active:'Hoạt động',suspended:'Tạm khóa'})[v] || esc(v)}</span>`;
const field = (key, label, value='', attrs='') => `<div class="field"><label for="${esc(key)}">${esc(label)}</label><input id="${esc(key)}" name="${esc(key)}" value="${esc(value)}" ${attrs}></div>`;
const AUTH_ICONS={
 username:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.7 20a7.3 7.3 0 0 1 14.6 0"/></svg>',
 email:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
 password:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/></svg>',
 gift:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="9" width="16" height="12" rx="1"/><path d="M2 9h20M12 9v12"/><path d="M12 9C4 9 5 2 8 3c2 .5 4 6 4 6Zm0 0c8 0 7-7 4-6-2 .5-4 6-4 6Z"/></svg>'
};
const authField=(key,label,placeholder,attrs='',icon='username',value='')=>`<div class="auth-input-field">
 <label for="${esc(key)}">${esc(label)}</label>
 <div class="auth-input-wrap">
  <span class="auth-input-icon">${AUTH_ICONS[icon]||AUTH_ICONS.username}</span>
  <input id="${esc(key)}" name="${esc(key)}" placeholder="${esc(placeholder)}" value="${esc(value)}" ${attrs}>
  ${icon==='password'?'<button class="auth-password-eye" data-action="toggle-password" type="button" aria-label="Hiện mật khẩu" aria-pressed="false">◉</button>':''}
 </div></div>`;
const languageSwitcher = () => '<div class="language-toggle" role="group" aria-label="Chọn ngôn ngữ">'+
 '<button type="button" data-language="vi" aria-pressed="true">Tiếng Việt</button>'+
 '<button type="button" data-language="hmn" aria-pressed="false">Hmoob</button></div>';
const select = (key,label,options,value) => `<div class="field"><label for="${esc(key)}">${esc(label)}</label><select name="${esc(key)}" id="${esc(key)}">${options.map(([v,t])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select></div>`;
const heading = (title,sub,action='') => `<div class="page-head"><div><div class="eyebrow">TRẠM CÓ LÚA • HỆ THỐNG THÀNH VIÊN</div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div>${action}</div>`;
const empty = (title,body='') => `<div class="empty"><div class="big">☘</div><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`;
const table = (heads, rows) => rows.length ? `<div class="table-wrap"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : empty('Chưa có dữ liệu thực tế', 'Các bản ghi sẽ xuất hiện sau khi người dùng thực hiện thao tác.');
const formData = form => Object.fromEntries(new FormData(form).entries());
let toastTimer;
const DEVICE_STORAGE_KEY='tram-lua.browser-device.v1';
function browserDeviceId(){
 try {
  let value=localStorage.getItem(DEVICE_STORAGE_KEY)||'';
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)){
   value=secureBrowserUUID();
   localStorage.setItem(DEVICE_STORAGE_KEY,value);
  }
  // A generated ID is not considered persistent until storage really returns it.
  return localStorage.getItem(DEVICE_STORAGE_KEY)===value?value:'';
 }catch{return '';}
}
function secureBrowserUUID(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 const bytes=crypto.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>('0'+b.toString(16)).slice(-2)).join('');
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}
function inlineToast(anchor,msg,bad=false){
 const form=anchor?.closest('form');
 let target=anchor?.matches('form')?anchor.querySelector('button[type="submit"]')||anchor:anchor;
 if(!target?.isConnected){
  const kind=form?.dataset.form||anchor?.dataset.form;
  const action=anchor?.dataset.action;
  const candidates=kind?[...app.querySelectorAll('form[data-form]')].filter(x=>x.dataset.form===kind):action?[...app.querySelectorAll('button[data-action]')].filter(x=>x.dataset.action===action&&Object.keys(anchor.dataset).every(k=>x.dataset[k]===anchor.dataset[k])):[];
  target=candidates.length===1?candidates[0]:null;
  if(target?.matches('form'))target=target.querySelector('button[type="submit"]')||target;
 }
 const scope=target?.closest('form,.admin-record,.cards-admin-item,.card,.modal,.auth-card')||target?.parentElement||app.querySelector('.modal,.auth-card,.content')||app;
 const slot=scope.matches('form[data-form="shop-direct-request"]')?scope.querySelector('[data-shop-submit-notice]'):null;
 const previous=scope.querySelector('.tl-inline-notice');if(previous)previous.remove();
 const notice=document.createElement('div');notice.className='tl-inline-notice'+(bad?' bad':'');notice.setAttribute('role',bad?'alert':'status');
 const icon=document.createElement('span');icon.className='tl-inline-icon';icon.textContent=bad?'!':'✓';icon.setAttribute('aria-hidden','true');
 const copy=document.createElement('span');copy.textContent=String(msg);notice.append(icon,copy);
 const close=document.createElement('button');close.type='button';close.className='tl-inline-close';close.setAttribute('aria-label','Đóng thông báo');close.textContent='×';close.addEventListener('click',()=>notice.remove());notice.append(close);
 if(slot){slot.append(notice);return;}
 if(target?.isConnected&&target!==scope){const row=target.closest('.form-row,.actions,.btn-row,.cards-admin-actions,.admin-record-actions,.admin-bank-line,.shop-direct-fields,.shop-order-paste-row');const place=row&&scope.contains(row)?row:target;place.insertAdjacentElement('afterend',notice);}else scope.prepend(notice);
}
function toast(msg,bad=false){inlineToast(null,msg,bad);}

// Popup kết quả nhiệm vụ: chỉ tin trạng thái server, tuyệt đối không tự cộng Lúa ở giao diện.
function closeTaskResultModal(onClosed){
 const root=document.getElementById('modal-root');
 const cover=root?.querySelector('.task-result-cover');
 const finish=()=>{if(cover&&root?.querySelector('.task-result-cover')!==cover)return;if(cover)root.innerHTML='';document.body.classList.remove('task-result-open');showOverviewNotice();onClosed?.();};
 if(!cover||window.matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return;}
 if(cover.classList.contains('tl-result-closing'))return;
 cover.classList.add('tl-result-closing');
 setTimeout(finish,240);
}
function renderTaskResultModal(result,{linkReturn=false,partnerPending=false,partnerWaiting=false,partnerWaitingLong=false}={}){
 const root=document.getElementById('modal-root');
 if(!root)return;
 const approved=result?.status==='approved';
 const reward=Number(result?.reward);
 const hasReward=Number.isSafeInteger(reward)&&reward>0;
 const icon=approved?
  '<span class="tl-reward-rice" aria-hidden="true">🌾</span><span class="tl-reward-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12 L10 17 L19 7" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>':
  '<span class="tl-reward-rice" aria-hidden="true">🌾</span><span class="tl-pending-clock" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 5v7l5 3" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
 const heading=approved?'Hoàn thành nhiệm vụ!':partnerWaitingLong?'Đang chờ xác nhận':'Đang chờ duyệt!';
 const description=approved?'Lúa đã được cộng vào ví của bạn.':
  partnerWaiting?'Đang chờ xác nhận kết quả nhiệm vụ.':
  partnerPending?'Nhiệm vụ của bạn đang chờ xác minh.':
  linkReturn?'Đã nhận yêu cầu xác minh. Nhiệm vụ đang chờ Admin đối soát.':
  'Nhiệm vụ của bạn đang chờ Admin duyệt.';
 const statusLabel=approved?'Đã cộng Lúa':partnerWaiting?'Đang chờ xác nhận':partnerPending?'Chờ duyệt':'Chờ Admin duyệt';
 const rewardLabel=approved?'Bạn vừa nhận được':'Phần thưởng dự kiến';
 root.innerHTML=`<div class="modal-cover task-result-cover ${approved?'task-result-success':'task-result-pending'}">
  <section class="modal task-result-modal" role="dialog" aria-modal="true" aria-labelledby="task-result-title" aria-describedby="task-result-description">
   <button type="button" class="task-result-close" data-action="close-task-result" aria-label="Đóng thông báo">×</button>
   <div class="task-result-icon-wrap"><div class="task-result-glow"></div><div class="task-result-icon">${icon}</div></div>
   <div class="task-result-eyebrow">🌾 TRẠM CÓ LÚA</div>
   <h3 id="task-result-title">${heading}</h3>
   <p class="task-result-description" id="task-result-description">${description}</p>
   <div class="task-result-reward-block">
    <span class="task-result-reward-label">${rewardLabel}</span>
    ${hasReward?`<strong class="task-result-reward-amount">${approved?'+':''}<span class="tl-reward-number">${fmt(reward)}</span> Lúa</strong>`:'<strong class="task-result-reward-amount">🌾 Trạm Có Lúa</strong>'}
    <span class="task-result-status"><span class="task-result-status-dot"></span>${statusLabel}</span>
   </div>
   ${approved?'<p class="task-result-note">Bạn có thể kiểm tra số Lúa trong ví hoặc lịch sử nhận thưởng.</p>':
    (partnerWaiting||partnerPending)?'<p class="task-result-note">Lúa sẽ được cộng khi nhiệm vụ được duyệt.</p>':
    '<p class="task-result-note">Lúa chỉ được cộng sau khi Admin xác nhận nhiệm vụ hợp lệ.</p>'}
   <button type="button" class="btn task-result-primary" data-action="close-task-result">${approved?'Tuyệt vời!':'Đã hiểu'}</button>
   <div class="task-result-accent" aria-hidden="true"></div>
  </section>
 </div>`;
 document.body.classList.add('task-result-open');
 if(approved&&hasReward&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
  const number=root.querySelector('.tl-reward-number');
  if(number){number.textContent=fmt(0);const start=performance.now()+550;
   const tick=now=>{if(!number.isConnected)return;const p=Math.max(0,Math.min(1,(now-start)/1100));number.textContent=fmt(Math.round(reward*(1-Math.pow(1-p,3))));if(p<1)requestAnimationFrame(tick);};requestAnimationFrame(tick);}
 }
 root.querySelector('.task-result-primary')?.focus({preventScroll:true});
}
async function api(path, method='GET', body=null, linkSignals=''){
  const device=browserDeviceId();
  // All state-changing requests require same-origin JSON, including bodyless DELETE.
  if(body===null&&['POST','PUT','PATCH','DELETE'].includes(method.toUpperCase()))body={};
  const headers={...(body===null?{}:{'Content-Type':'application/json','X-Tram-Lua':'1'}),...(device?{'X-TL-Device':device}:{})};
  if(method==='POST'&&(/^\/api\/tasks\/[^/]+\/start$/.test(path)||path==='/api/admin/preflight-test')&&/^[01?]{3}$/.test(linkSignals))headers['X-TL-Link-Signals']=linkSignals;
  const read=method.toUpperCase()==='GET';
  if(!read)sharedNoticeRead.pending?.clear();
  let r;
  try{r=await fetch(path,{method,headers,body:body===null?undefined:JSON.stringify(body),credentials:'same-origin',...(read?{cache:'no-store'}:{})});}
  finally{if(!read)sharedNoticeRead.pending?.clear();}
  const data=await r.json().catch(()=>({error:'Không nhận được phản hồi máy chủ.'}));
  if(!r.ok){ const error=new Error(data.error||'Thao tác thất bại.');Object.assign(error,data);error.status=r.status;
    // Member-facing task errors keep recovery information but avoid exposing quota diagnostics.
    if(r.status===429&&(/^\/api\/tasks\/[^/]+\/(?:start|return|submit)$/.test(path)||path==='/api/pubcrypto/start'&&data.quota_scope==='partner_exhausted')&&data.quota_scope){
      error.message=data.quota_scope==='link_browser_missing'?'Chưa thể xác minh trình duyệt. Hãy mở bằng Chrome hoặc Safari thông thường, cho phép lưu dữ liệu website rồi tải lại.':['link_task_limit','partner_exhausted'].includes(data.quota_scope)?'Đã hết lượt.':'Nhiệm vụ hiện không khả dụng. Nếu cần hỗ trợ, hãy liên hệ Admin.';
    }
    throw error; }
  return data;
}
// Share only identical background notification reads while they are in flight.
 // No persistent cache; never coalesce task starts, account checks or payment actions.
function sharedNoticeRead(path){
 const user=state.me?.user;
 if(!user||!['/api/history','/api/shop/alerts','/api/shop/orders/alerts','/api/admin/overview?work_only=1','/api/admin/fraud-priority'].includes(path))return api(path);
 const pending=sharedNoticeRead.pending??=new Map();
 const key=JSON.stringify([user.id,user.role,browserDeviceId(),path]);
 if(pending.has(key))return pending.get(key);
 const request=api(path).finally(()=>{if(pending.get(key)===request)pending.delete(key);});
 pending.set(key,request);return request;
}
const PUBLIC_TITLE = 'Trạm Có Lúa – Làm nhiệm vụ, tích Lúa mỗi ngày';
function renderHome(){
 clearGmailTaskContext();
 app.className='';
 app.innerHTML=publicHomeHTML;
 window.TramTheme?.sync();
 document.title=PUBLIC_TITLE;
}
// Cosmetic URL cleanup only. Preserve all task/auth/referral parameters and
// the exact encoding of unrelated query entries. Never reload or touch storage.
function cleanLandingTracking(){
 if(location.pathname!=='/'||state.returnChallenge)return false;
 const params=new URLSearchParams(location.search);
 if(!params.has('tv_st')||['link_return','link_session','return_attempt'].some(key=>params.has(key)))return false;
 const remaining=location.search.slice(1).split('&').filter(part=>!new URLSearchParams(part).has('tv_st')).join('&');
 try{
  window.history.replaceState(window.history.state,'',location.pathname+(remaining?'?'+remaining:'')+location.hash);
  return true;
 }catch{return false;}
}
// Link4M quay về thì mở CAPTCHA, chưa ghi nhiệm vụ hay cộng Lúa.
function clearLinkReturnQuery(){
 const params=new URLSearchParams(location.search);
 if(!params.has('link_return'))return;
 document.documentElement.classList.remove('link-return-entry');
 params.delete('link_return');
 params.delete('link_session');
 params.delete('return_attempt');
 const remain=params.toString();
 const destination=location.pathname==='/verify-link'?'/':location.pathname;
 window.history.replaceState(null,'',destination+(remain?'?'+remain:'')+location.hash);
 cleanLandingTracking();
}
function returnStorageKey(){
 return state.me?.user?.id?'tram-lua.return.'+state.me.user.id:'';
}
function rememberReturn(expiresAt){
 try{const key=returnStorageKey();if(key)localStorage.setItem(key,JSON.stringify({url:location.pathname+location.search,expiresAt:Number(expiresAt)}));}catch{}
}
function resumeStoredReturn(){
 try{
  const key=returnStorageKey(),value=key&&localStorage.getItem(key);
  if(!value)return false;
  const saved=JSON.parse(value);
  // Do not discard a saved confirmation merely because an old client-side deadline elapsed.
  const target=new URL(saved.url,location.origin);
  if(target.origin!==location.origin||!['/','/verify-link'].includes(target.pathname)||!target.searchParams.has('link_return'))return false;
  location.replace(target.pathname+target.search);return true;
 }catch{return false;}
}
async function finishLinkReturn(result){
 // Keep the recovery URL until the member page and real server receipt are displayed.
 const key=returnStorageKey();
 try{
  renderShell();
  await afterAction('tasks');
  if(!state.me)throw new Error('Không tải được tài khoản. Hãy thử lại để xem kết quả đã lưu.');
  if(result.status==='rejected')toast('Nhiệm vụ đã được xử lý: Từ chối.',true);
  else if(!result.id||!approvalPopupSeen().has(result.status==='pending'?'pending:'+result.id:String(result.id))){
   renderTaskResultModal(result,{linkReturn:true});
   if(result.id&&document.getElementById('modal-root')?.querySelector('.task-result-cover'))markApprovalPopupSeen(result.status==='pending'?'pending:'+result.id:String(result.id));
  }
  state.returnChallenge=null;
  try{if(key)localStorage.removeItem(key);}catch{}
  clearLinkReturnQuery();
 }catch(error){
  showReturnGate(`<p role="alert">${esc(error.message)}</p><button type="button" class="btn" data-action="retry-link-return">Thử lại</button>`);
 }
}
function showReturnGate(content,verifiedLayout=false){
 app.className='';
 app.innerHTML=`<main class="return-gate${verifiedLayout?' return-gate-verified':''}"><section class="return-gate-card" aria-labelledby="linkReturnTitle">
 <header class="return-gate-head"><span class="return-gate-icon" aria-hidden="true"><svg viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M24 5 40 11v12c0 10-6 16-16 21C14 39 8 33 8 23V11L24 5Z" fill="#176c50" stroke="#0e513c" stroke-width="1.6"/><path d="m16 24 6 6 11-13" stroke="#f6d56a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 3v8M36 7h8" stroke="#d4a12d" stroke-width="2.5" stroke-linecap="round"/></svg></span>
 <div><h1 id="linkReturnTitle">Xác minh nhiệm vụ</h1><p class="return-gate-brand">Trạm Có Lúa</p></div></header>${content}</section></main>`;
}
function renderLinkIPWarning(){
 app.className='';
 app.innerHTML=`<main class="return-gate return-ip-warning"><section class="return-gate-card" role="alert" aria-labelledby="linkIPWarningTitle">
 <svg class="return-ip-icon" viewBox="0 0 100 100" width="88" height="88" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#ef4444" opacity=".08"/><circle cx="50" cy="50" r="39" fill="#ef4444" opacity=".13"/><path d="M50 19 L76 30 V49 Q76 70 50 83 Q24 70 24 49 V30 Z" fill="#dc2626"/><path d="M50 35 V53" stroke="white" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="64" r="3.5" fill="white"/></svg>
 <h1 id="linkIPWarningTitle">IP KHÔNG HỢP LỆ</h1>
 <p>IP này đã được tài khoản khác sử dụng cho nhiệm vụ hôm nay. Vui lòng sử dụng IP hợp lệ, chưa được sử dụng cho nhiệm vụ này, để bắt đầu lượt mới nếu đủ điều kiện.</p>
 <p>Nghiêm cấm sử dụng chung IP để thực hiện cùng một nhiệm vụ. Quy định áp dụng cho toàn bộ nhiệm vụ Link. Nếu xác minh có hành vi cố tình vi phạm, tài khoản sẽ bị</p>
 <strong class="return-ip-penalty">KHÓA VĨNH VIỄN VÀ TỪ CHỐI THANH TOÁN</strong>
 </section></main>`;
}
function renderLinkReturnModal(){
 const c=state.returnChallenge;
 if(!c)return;
 const verified=c.sessionVerified===true;
 const ipBadge=verified&&c.observedIP?`<div class="return-network"><span>${c.country==='VN'?'🇻🇳 ':''}IP: ${esc(c.observedIP)}</span></div>`:'';
 const sessionStatus=verified?`<div class="return-session-status" role="status"><span aria-hidden="true">✓</span><strong>Phiên nhiệm vụ hợp lệ</strong></div>`:'';
 showReturnGate(`${verified?`<div class="return-session-panel">${sessionStatus}${ipBadge}</div>`:'' }<div class="return-security-panel">
 <p class="return-security-title">Kiểm tra bảo mật</p>
 ${verified?'':'<p class="return-gate-intro">Hoàn thành phép tính để xác minh lượt thực hiện nhiệm vụ.</p>'}
 <form data-form="link-return-captcha">
 <label for="return-answer"><strong>${Number(c.a)} + ${Number(c.b)} = ?</strong></label>
 <input id="return-answer" name="answer" aria-label="Kết quả phép tính" type="number"
 inputmode="numeric" min="0" max="30" required autocomplete="off" placeholder="Nhập kết quả">
 <button class="btn" type="submit">Xác nhận nhiệm vụ</button></form></div>
 <button type="button" class="btn alt return-gate-back" data-action="leave-link-return">Quay lại nhiệm vụ</button>
 <p class="return-gate-foot">⚠️ Thoát khi chưa xác minh sẽ mất Lúa và không được hoàn lại lượt.</p>`,verified);
}
async function leaveLinkReturn(){
 const c=state.returnChallenge;
 if(!c||state.me?.user?.role!=='member')return;
 // Do not navigate away while a reward receipt may be arriving.
 if(app.querySelector('form[data-form="link-return-captcha"] button[type="submit"]')?.disabled)return;
 if(!await localizedConfirm('Nếu thoát bây giờ, bạn sẽ không nhận được Lúa và lượt nhiệm vụ đã sử dụng không được hoàn lại. Bạn có chắc muốn thoát?'))return;
 const button=app.querySelector('[data-action="leave-link-return"]');
 const submit=app.querySelector('form[data-form="link-return-captcha"] button[type="submit"]');
 if(button?.disabled)return;
 if(button)button.disabled=true;if(submit)submit.disabled=true;
 try{
  const result=await api('/api/tasks/'+encodeURIComponent(c.taskId)+'/return','POST',{attempt_id:c.attemptId,...(c.linkSession?{link_session:c.linkSession}:{}),abandon:true});
  if(result.ok&&['approved','pending','rejected'].includes(result.status)){await finishLinkReturn(result);return;}
  if(!result.ok||result.status!=='abandoned')throw new Error('Chưa xác nhận bỏ lượt. Vui lòng thử lại.');
  try{const key=returnStorageKey();if(key)localStorage.removeItem(key);}catch{}
  state.returnChallenge=null;
  clearLinkReturnQuery();
  renderShell();
  await navigate('tasks');
  toast('Đã bỏ xác minh. Lượt nhiệm vụ không được hoàn lại.');
 }finally{if(button)button.disabled=false;if(submit)submit.disabled=false;}
}
// A retired URL is not a confirmation. Remove only its own recovery record;
// another tab may have saved a valid CAPTCHA for a different session.
async function exitRetiredLinkReturn(){
 if(state.me?.user?.role!=='member'||state.returnChallenge)return;
 const current=new URLSearchParams(location.search);
 try{
  const key=returnStorageKey(),raw=key&&localStorage.getItem(key);
  if(raw){
   const saved=new URL(JSON.parse(raw).url,location.origin).searchParams;
   const session=current.get('link_session')||current.get('return_attempt');
   const savedSession=saved.get('link_session')||saved.get('return_attempt');
   if(session&&session===savedSession&&current.get('link_return')===saved.get('link_return'))localStorage.removeItem(key);
  }
 }catch{}
 clearLinkReturnQuery();
 state.taskFilter='link';
 renderShell();
 await navigate('tasks');
}
async function processLinkReturn(){
 const params=new URLSearchParams(location.search);
 if(!params.has('link_return'))return false;
 const taskId=params.get('link_return'),linkSession=params.get('link_session')||'',attemptId=params.get('return_attempt')||'';
 state.returnChallenge=null;
 showReturnGate('<p role="status">Đang kiểm tra phiên…</p>');
 try{
  if(!/^[0-9a-f-]{36}$/i.test(taskId))throw new Error('Đường dẫn quay về không hợp lệ.');
  if(state.me?.user?.role!=='member')throw new Error('Hãy đăng nhập đúng tài khoản thành viên đã mở nhiệm vụ.');
  const result=await api('/api/tasks/'+encodeURIComponent(taskId)+'/return','POST',{...(linkSession?{link_session:linkSession}:{}),...(attemptId?{attempt_id:attemptId}:{})});
  if(result.ok&&['approved','pending','rejected'].includes(result.status)){await finishLinkReturn(result);return true;}
   if(result.ok&&typeof result.recovered_session==='string'&&/^[0-9a-f-]{36}$/i.test(result.recovered_session)){
    params.set('link_session',result.recovered_session);
    params.delete('return_attempt');
    location.replace('/verify-link?'+params.toString());return true;
   }
  if(result.ok!==true||result.challenge!==true||!result.attempt_id||!Number.isInteger(result.a)||!Number.isInteger(result.b))throw new Error('Máy chủ chưa trả về phép tính xác minh.');
  params.set('return_attempt',result.attempt_id);
  window.history.replaceState(null,'',location.pathname+'?'+params.toString());
  rememberReturn(result.expires_at);
  state.returnChallenge={taskId,linkSession,attemptId:result.attempt_id,a:result.a,b:result.b,expiresAt:result.expires_at,
    sessionVerified:result.session_verified===true,observedIP:typeof result.observed_ip_masked==='string'?result.observed_ip_masked:'',country:result.observed_country};
  renderLinkReturnModal();
 }catch(error){
  if(error.status===409&&error.link_session_retired===true){
   showReturnGate('<p role="status">Phiên Link cũ không còn hiệu lực. Lượt chưa xác minh của phiên cũ không được tính. Bạn có thể quay lại danh sách nhiệm vụ để tiếp tục nếu còn lượt.</p><button type="button" class="btn" data-action="exit-retired-link-return">Quay lại nhiệm vụ</button>');
  }else if(error.confirmation_abandoned){
   try{const key=returnStorageKey();if(key)localStorage.removeItem(key);}catch{}
   state.returnChallenge=null;
   showReturnGate(`<p role="alert">${esc(error.message)}</p><a class="btn" href="/">Về trang chủ</a>`);
  }else if(error.confirmation_expired){
   showReturnGate(`<p role="alert">${esc(error.message)}</p><p class="note">Giữ đường dẫn xác minh để Admin đối soát nếu cần.</p><button type="button" class="btn" data-action="retry-link-return">Thử lại</button>`);
  }else if(error.status===429&&['link_owner','link_reserved_ip'].includes(error.quota_scope)){
    renderLinkIPWarning();
   }else showReturnGate(`<p role="alert">${esc(error.message)}</p><button type="button" class="btn" data-action="retry-link-return">Thử lại</button>`);
 }
 return true;
}
// This hint only controls the startup illustration; it never grants authentication.
const STARTUP_ROLE_HINT='tram-lua.startup-role.v1';
function rememberStartupRole(role){
 try{if(role==='member'||role==='admin')localStorage.setItem(STARTUP_ROLE_HINT,role);else localStorage.removeItem(STARTUP_ROLE_HINT);}catch{}
}
function memberStartupHint(){
 try{
  const hint=localStorage.getItem(STARTUP_ROLE_HINT);
  if(hint)return hint==='member';
  // Upgrade path for a previously opened member tab.
  return Array.from({length:sessionStorage.length},(_,i)=>sessionStorage.key(i)).some(k=>k?.startsWith('tram-lua.menu.v1.member.'));
 }catch{return false;}
}
function showStartupCheck(failed=false,member=true){
 app.className='';
 if(!failed){
  app.innerHTML=`<main class="startup-check-page startup-check-compact"><section class="startup-check-pill" role="status" aria-live="polite" aria-busy="true"><svg class="startup-check-shield" viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M12 2 21 6v6c0 5-5 8-9 10-4-2-9-5-9-10V6Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m8 12 3 3 5-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${member?'Đang kiểm tra thiết bị…':'Đang kết nối hệ thống…'}</span><span class="startup-check-spinner" aria-hidden="true"></span></section></main>`;
  return;
 }
 app.innerHTML=`<main class="startup-check-page"><section class="startup-check-card" role="${failed?'alert':'status'}" aria-live="polite" aria-busy="${!failed}">
  <div class="startup-check-symbol"><svg viewBox="0 0 48 48" width="46" height="46" fill="none" aria-hidden="true"><path d="M24 5 40 11v12c0 10-6 16-16 21C14 39 8 33 8 23V11L24 5Z" fill="#176c50" stroke="#176c50" stroke-width="2"/><path d="M16 24l6 6 11-13" stroke="#ffe29a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
  <p class="startup-check-brand">TRẠM CÓ LÚA</p>
  <h2>${failed?'Chưa thể kết nối hệ thống':member?'Đang kiểm tra thiết bị…':'Đang kết nối hệ thống…'}</h2>
  <p>${failed?'Vui lòng kiểm tra kết nối mạng và thử lại.':'Vui lòng chờ trong giây lát.'}</p>
  ${failed?'<button type="button" class="btn" data-action="retry-startup">Thử lại</button>':'<div class="startup-check-track" aria-hidden="true"><span></span></div>'}
 </section></main>`;
}
async function boot(){
  const returning=new URLSearchParams(location.search).has('link_return');
  const member=memberStartupHint();
  if(member&&!returning)showStartupCheck();
  try{
   state.meta=await api('/api/meta');document.title=state.meta.site_name+' · Nhiệm vụ';
   // Wait for real server session, network and browser audit. No artificial delay.
   await loadMe({strict:true});
  }catch(e){showStartupCheck(true,member);return;}
  if(new URLSearchParams(location.search).has('link_return')){
   if(state.accountHold)renderLocked();
   else if(!state.me){state.authMode='login';renderAuth();toast('Đăng nhập đúng tài khoản đã mở nhiệm vụ.');}
   else await processLinkReturn();
   return;
  }
  if(state.me?.user?.role==='member'&&resumeStoredReturn())return;
  cleanLandingTracking();
  if(state.me){state.view=restoreMenu();renderShell();await navigate(state.view,{checkedMe:true});
   if(state.me?.user?.role==='member'&&state.me.device_registered===false)toast('Chưa thể xác minh đầy đủ thiết bị. Một số nhiệm vụ có thể không khả dụng.',true);
  }
  else if(state.accountHold){renderLocked();}
  else {
    if(state.meta.setup_required) state.authMode='setup';
    if(state.meta.google_auth_enabled){
      const pending=await api('/api/auth/google/pending').catch(()=>null);
      state.googlePending=pending?.pending?pending:null;
    }
    // Giữ trang giới thiệu cho khách mới; chỉ mở biểu mẫu khi khách chọn.
    if(state.meta.setup_required||state.googlePending||
       new URLSearchParams(location.search).has('google_error'))renderAuth();
    else renderHome();
  }
const googleError=new URLSearchParams(location.search).get('google_error');
if(googleError==='suspended'){
 // Chỉ hiện thông tin riêng sau khi có phiên đăng nhập hợp lệ.
 state.accountHold={account_status:'suspended',suspension_type:'review',reason:'Tài khoản cần được xác minh thêm.',pending_withdrawals:null,withdrawals:[]};
 renderLocked();
 history.replaceState(null,'',location.pathname);
}else if(googleError){
 const messages={
  email_exists:'Email đã có tài khoản. Hãy đăng nhập bằng mật khẩu rồi vào Hồ sơ để liên kết Google.',
  not_registered:'Google này chưa đăng ký. Hãy chọn Đăng ký bằng Google.',
  email_mismatch:'Email Google phải trùng email tài khoản Trạm Có Lúa.',
  expired:'Phiên Google đã hết hạn. Hãy thử lại.',
  cancelled:'Bạn đã hủy đăng nhập Google.',
  signup_closed:'Hệ thống đã tắt đăng ký mới.',
  suspended:'Tài khoản đang tạm khóa.',
  bad_ref:'Mã giới thiệu không hợp lệ.',
  not_ready:'Chủ website chưa cấu hình Google.'
 };
 toast(messages[googleError]||'Đăng nhập Google chưa thành công. Hãy thử lại.',true);
 window.history.replaceState(null,'',location.pathname);
}
}
async function loadMe({strict=false}={}){
 try{state.me=await api('/api/me');state.accountHold=null;
  rememberStartupRole(state.me?.user?.role);
  if(state.me?.user?.role==='member'&&String(state.me.ip||'').includes(':'))
   setTimeout(()=>captureMemberIPv4().catch(()=>{}),0);
 }
 catch(err){
  state.me=null;state.accountHold=null;
  if(err.status===403){
   const hold=await api('/api/account-status').catch(()=>null);
   if(hold?.account_status==='suspended'){state.accountHold=hold;return;}
  }
  if(err.status===401){rememberStartupRole(null);return;}
  if(strict)throw err;
 }
}
function renderLocked(){
 clearGmailTaskContext();
 const info=state.accountHold||{};
 const severe=info.suspension_type==='confirmed';
 const pending=info.pending_withdrawals;
 const money=Array.isArray(info.withdrawals)?info.withdrawals:[];
 const headingText=severe?'🚫 TÀI KHOẢN ĐÃ BỊ KHÓA VĨNH VIỄN':'⚠️ TÀI KHOẢN TẠM THỜI BỊ KHÓA';
 const intro=severe
  ?'Hệ thống của chúng tôi đã phát hiện tài khoản của bạn có hành vi gian lận nghiêm trọng, vi phạm chính sách và quy định của Trạm Có Lúa.'
  :'Hệ thống của chúng tôi đã phát hiện hoạt động bất thường liên quan đến tài khoản của bạn, có dấu hiệu vi phạm quy định của Trạm Có Lúa.';
 const decisions=severe
  ?'<li><strong>Tài khoản:</strong> Khóa vĩnh viễn.</li><li><strong>Nhiệm vụ và nhận thưởng:</strong> Chấm dứt.</li><li><strong>Yêu cầu rút tiền:</strong> Từ chối thanh toán đối với các khoản thưởng gian lận theo quy định.</li>'
  :'<li><strong>Tài khoản:</strong> Tạm khóa để xác minh.</li><li><strong>Nhiệm vụ và nhận thưởng:</strong> Tạm đình chỉ.</li><li><strong>Yêu cầu rút tiền:</strong> Tạm dừng thanh toán trong thời gian xác minh.</li>';
 const pendingText=pending===null||pending===undefined
  ?'Các yêu cầu chưa thanh toán đang tạm dừng xử lý.'
  :pending>0?`Có ${fmt(pending)} yêu cầu rút tiền chưa thanh toán đang được giữ để đối chiếu.`
  :'Hiện không có yêu cầu rút tiền đang chờ xử lý.';
 app.className='';
 app.innerHTML=`<div class="auth-page"><div class="auth-brand">
  <div class="brand-mark brand-mark-image"><img src="/logo.svg" alt="Logo Trạm Có Lúa" width="52" height="52"></div><p class="eyebrow">TRẠM CÓ LÚA • THÔNG BÁO TÀI KHOẢN</p>
  <h1>Thông báo từ Trạm Có Lúa</h1><p>Trạng thái tài khoản và yêu cầu rút tiền.</p></div>
  <section class="auth-card account-locked ${severe?'account-locked-severe':'account-locked-review'}">
   <div class="auth-language-row">${themeToggle()}${languageSwitcher()}</div>
   <h2>${headingText}</h2>
   <p>${intro}</p>
   <h3>⛔ Quyết định xử lý</h3>
   <ul class="lock-decisions">${decisions}</ul>
   ${severe?'':`<p>Sau khi xác minh, hệ thống sẽ quyết định mở khóa hoặc áp dụng biện pháp xử lý phù hợp.</p>`}
   <div class="lock-payment-status"><strong>Tình trạng rút tiền hiện tại</strong>
    <p>${esc(pendingText)}</p>
    ${money.length?`<div class="table-wrap"><table><thead><tr><th>Giá trị</th><th>Trạng thái thực tế</th></tr></thead><tbody>${money.map(w=>`<tr><td>${fmt(w.vnd_amount)} ₫</td><td>${chip(w.status)}</td></tr>`).join('')}</tbody></table></div>`:''}
   </div>
   ${severe?'':info.reason&&info.reason!=='Tài khoản cần được xác minh thêm.'?`<p class="note">Thông tin thêm: ${esc(info.reason)}</p>`:''}
   <p class="lock-signature">🛡️ <strong>Trạm Có Lúa – Hệ thống chống gian lận</strong></p>
   <button class="btn alt" data-action="logout" type="button">Đăng xuất</button>
  </section></div>`;
}

function googleAuthPanel(active){
 if(active==='setup')return '';
 if(!state.meta.google_auth_enabled)return '<p class="note auth-google-disabled">Đăng nhập Google sẽ hiển thị sau khi chủ website cấu hình Google Cloud.</p>';
 if(active==='register')return '<div class="oauth-separator"><span>HOẶC</span></div>'+
  '<button class="google-auth-btn" type="button" data-action="google-register">'+
  '<span class="google-g" aria-hidden="true">G</span>Đăng ký với Google</button>'+
  '<p class="note">Đăng ký với Google không cần tích ô điều khoản. Tài khoản mới sẽ được tạo sau khi Google xác minh thành công.</p>';
 return '<div class="oauth-separator">hoặc</div>'+
  '<button class="google-auth-btn" type="button" data-action="google-login">'+
  '<span class="google-g" aria-hidden="true">G</span>'+
  'Tiếp tục với Google</button>'+
  '<p class="note">Gmail mới sẽ tự tạo tài khoản sau khi Google xác minh; Gmail đã liên kết đăng nhập ngay. Không cần tích điều khoản.</p>';
}
function googleProfilePanel(){
 const connected=Boolean(state.me.google_linked);
 if(!state.meta.google_auth_enabled)return '<section class="card"><h3>Đăng nhập bằng Google</h3>'+
  '<p>'+(connected?'Tài khoản đã liên kết Google, nhưng máy chủ hiện chưa bật đăng nhập Google.':'Tính năng liên kết Google tạm thời chưa khả dụng.')+'</p>'+
  (state.me.user.role==='admin'?'<div class="callout">Quản trị viên: vào Cloudflare → Workers & Pages → tram-lua → Settings → Variables and Secrets. Kiểm tra GOOGLE_CLIENT_ID (Variable) và GOOGLE_CLIENT_SECRET (Secret) trong Production. Nếu thiếu GOOGLE_CLIENT_ID, hãy thêm lại Client ID lấy từ Google Cloud. Không chia sẻ Client Secret.</div>':'<p class="note">Vui lòng thử lại sau hoặc liên hệ quản trị viên.</p>')+'</section>';
 return '<section class="card"><h3>Đăng nhập bằng Google</h3><p>'+
  (connected?'Đã liên kết Google. Bạn có thể đăng nhập bằng Google.':'Liên kết Google cùng email để giữ nguyên Lúa và lịch sử.')+
  '</p>'+(connected?'<span class="chip approved">Đã liên kết</span>':'<button class="btn alt" data-action="google-link">Liên kết Google</button>')+'</section>';
}

function renderAuth(){
 clearGmailTaskContext();
 if(state.googlePending){
  app.className='';
  app.innerHTML=`<div class="auth-page auth-page-login">
   <div class="auth-brand"><div class="auth-brand-new-logo"><img src="/logo.svg" width="83" height="83" alt="Logo Trạm Có Lúa"></div>
    <p class="eyebrow">TRẠM CÓ LÚA • NỀN TẢNG NHIỆM VỤ</p><h1>Chào mừng bạn đến Trạm Có Lúa.</h1>
    <p>Đăng ký bằng Google để khám phá nhiệm vụ và quản lý điểm Lúa.</p></div>
   <section class="auth-card">
    <div class="auth-language-row">${themeToggle()}${languageSwitcher()}</div>
    <div class="auth-logo-line"><img src="/logo.svg" alt="" width="56" height="56"><div><strong>TRẠM CÓ LÚA</strong><span>ĐĂNG KÝ BẰNG GOOGLE</span></div></div>
    <span class="auth-form-kicker"><i></i> THÀNH VIÊN MỚI</span>
    <h2>Hoàn tất đăng ký Google</h2>
    <p class="auth-intro">Email <strong>${esc(state.googlePending.email)}</strong> đã được Google xác minh. Đây là phiên đăng nhập Google cũ, bạn chỉ cần tiếp tục để hoàn tất tạo tài khoản, không cần mật khẩu hoặc tích ô điều khoản.</p>
    <p class="note">Bạn có thể đọc <a href="/terms.html" target="_blank" rel="noopener">Điều khoản</a> và <a href="/privacy.html" target="_blank" rel="noopener">Chính sách quyền riêng tư</a>.</p>
    <form data-form="google-complete"><button class="auth-submit" type="submit">Tiếp tục với Google</button></form>
    <button class="google-auth-btn" type="button" data-action="google-cancel" style="margin-top:13px">Hủy và trở lại</button>
   </section></div>`;
  return;
 }
 const mode=state.authMode;
 const ref=new URLSearchParams(location.search).get('ref')||'';
 const tabs=state.meta.setup_required? [['setup','Thiết lập Admin'],['login','Đăng nhập'],['register','Đăng ký']] : [['login','Đăng nhập'],['register','Đăng ký email']];
 // Không ép quay lại Thiết lập Admin khi người dùng chọn tab Đăng nhập.
 const active=state.authMode;
 const form=active==='setup'? `<form data-form="setup">
  ${authField('setup_key','Khóa cài đặt bí mật','Nhập khóa quản trị','required type="password" autocomplete="off"','password')}
  ${authField('name','Tên quản trị viên','Tên quản trị viên','required minlength="2"','username')}
  ${authField('email','Email','you@example.com','required type="email" autocomplete="email"','email')}
  ${authField('password','Mật khẩu','Ít nhất 8 ký tự','required type="password" minlength="8" maxlength="128" autocomplete="new-password"','password')}
  <button class="auth-submit" type="submit">Tạo Admin đầu tiên</button>
  <p class="note">Khóa cài đặt được đặt trên máy chủ, không phải mật khẩu tài khoản.</p>
 </form>`:
 active==='register'?`<form data-form="register">
  ${authField('username','Tên đăng nhập','4–20 ký tự, a-z, 0-9','required minlength="4" maxlength="20" pattern="[a-z0-9]{4,20}" autocapitalize="none" spellcheck="false" autocomplete="username"','username')}
  ${authField('email','Email','you@example.com','required type="email" autocomplete="email"','email')}
  ${state.meta.gmail_google_required?'<p class="note">Gmail mới cần xác minh qua Đăng ký với Google bên dưới. Tài khoản Gmail đã đăng ký trước đó vẫn có thể dùng mật khẩu.</p>':''}
  ${authField('password','Mật khẩu','Ít nhất 8 ký tự','required type="password" minlength="8" maxlength="128" autocomplete="new-password"','password')}
  ${authField('referral_code','Mã giới thiệu (không bắt buộc)','Ví dụ: A1B2C3D4E5 (10 ký tự)','maxlength="10" autocapitalize="characters" autocomplete="off"','gift',ref)}
  <div class="auth-legal"><label><input type="checkbox" name="accept_terms" value="yes" required>
   Tôi đồng ý <a href="/terms.html" target="_blank" rel="noopener">Điều khoản</a> và <a href="/privacy.html" target="_blank" rel="noopener">Chính sách quyền riêng tư</a>.
  </label></div>
  <button class="auth-submit" type="submit">Đăng ký</button>
 </form>`:
 `<form data-form="login">
  ${authField('email','Email hoặc tên đăng nhập','Nhập email hoặc tên đăng nhập','required type="text" autocomplete="username" autocapitalize="none" spellcheck="false"','email')}
  ${authField('password','Mật khẩu','Nhập mật khẩu của bạn','required type="password" autocomplete="current-password"','password')}
  <button class="auth-submit" type="submit">Đăng nhập</button>
 </form>`;
 app.className='';
 app.innerHTML=`<div class="auth-page auth-page-login">
  <div class="auth-brand">
    <div class="auth-brand-new-logo"><img src="/logo.svg" width="83" height="83" alt="Logo Trạm Có Lúa"></div>
    <p class="eyebrow">TRẠM CÓ LÚA • NỀN TẢNG NHIỆM VỤ</p>
    <h1>Làm nhiệm vụ.<br>Tích Lúa.<br>Nhận thành quả.</h1>
    <p>Đăng ký miễn phí để bắt đầu làm nhiệm vụ và quản lý điểm Lúa. Mọi phần thưởng phụ thuộc kết quả được xác minh.</p>
  </div>
  <section class="auth-card">
   <div class="auth-language-row">${themeToggle()}${languageSwitcher()}</div>
   <button class="welcome-home-back" type="button" data-action="back-home">← Quay lại trang chủ</button>
   <div class="auth-logo-line"><img src="/logo.svg" alt="" width="56" height="56"><div><strong>TRẠM CÓ LÚA</strong><span>LÀM NHIỆM VỤ · TÍCH LÚA</span></div></div>
   <span class="auth-form-kicker"><i></i>${active==='setup'?'QUẢN TRỊ HỆ THỐNG':active==='register'?'THÀNH VIÊN MỚI':'CHÀO MỪNG TRỞ LẠI'}</span>
   <h2>${active==='setup'?'Khởi tạo hệ thống':active==='register'?'Tạo tài khoản':'Đăng nhập'}</h2>
   <p class="auth-intro">${active==='setup'?'Chỉ dành cho chủ website.':active==='register'?'Bắt đầu hoàn thành nhiệm vụ, tích Lúa và theo dõi phần thưởng của bạn.':'Tiếp tục hành trình làm nhiệm vụ và quản lý tài khoản của bạn.'}</p>
   ${form}
   ${googleAuthPanel(active)}
   ${active==='register'?'<p class="auth-switch">Đã có tài khoản? <button type="button" data-auth="login">Đăng nhập</button></p>':active==='login'?'<p class="auth-switch">Chưa có tài khoản? <button type="button" data-auth="register">Đăng ký</button></p>':''}
  </section>
 </div>`;
}

function setMenuOpen(open,restoreFocus=false){
 const shell=app.querySelector('.layout');
 const menu=document.getElementById('site-menu'),trigger=document.getElementById('menu-toggle');
 if(!shell||!menu||!trigger)return;
 const mobile=window.matchMedia('(max-width:730px)').matches;
 const visible=mobile&&Boolean(open);
 shell.classList.toggle('menu-open',visible);
 document.body.classList.toggle('menu-active',visible);
 trigger.setAttribute('aria-expanded',String(visible));
 trigger.setAttribute('aria-label',visible?'Đóng menu':'Mở menu');
 menu.inert=mobile&&!visible;
 if(mobile)menu.setAttribute('aria-hidden',String(!visible));
 else menu.removeAttribute('aria-hidden');
 if(visible){menu.querySelector('.sidebar-close')?.focus();if(document.getElementById('race-nav-toggle')?.getAttribute('aria-expanded')==='true')refreshRaceNav().catch(()=>{});}
 else if(restoreFocus&&mobile)trigger.focus();
}

function closeHeaderNotifications(){
 const panel=document.getElementById('header-notification-panel');
 const button=document.getElementById('header-notice-button');
 if(panel)panel.hidden=true;
 if(button)button.setAttribute('aria-expanded','false');
}
function noticeStoreKey(){
 return 'tramco-lua.seen-notices.v1.'+String(state.me?.user?.id||'guest');
}
function getSeenNotices(){
 try{return new Set(JSON.parse(localStorage.getItem(noticeStoreKey())||'[]'));}catch{return new Set();}
}
function saveSeenNotices(keys){
 try{localStorage.setItem(noticeStoreKey(),JSON.stringify([...keys].slice(-120)));}catch{}
}
// Admin's badge counts unresolved records, not read/unread messages.
function adminBellCount(n){
 return Number.isSafeInteger(n)&&n>=0?n:null;
}
function adminBellModel(summary,priority){
 const counts=summary?.pending_evidence_by_category;
 const categories=['link','app','gmail','archive'];
 const split=categories.map(key=>adminBellCount(counts?.[key]));
 const reviewTotal=adminBellCount(summary?.pending_evidence);
 const rows=[];
 const add=(title,count,go,filter='')=>rows.push({title,count:adminBellCount(count),go,filter});
 if(reviewTotal!==null&&split.every(n=>n!==null)&&split.reduce((a,b)=>a+b,0)===reviewTotal){
  for(const [i,title] of ['Link chờ duyệt','App chờ duyệt','Gmail chờ duyệt','Hồ sơ lưu trữ chờ duyệt'].entries())
   add(title,split[i],'admin-reviews',categories[i]);
 }else add('Nhiệm vụ chờ duyệt',reviewTotal,'admin-reviews','link');
 add('Đơn TikTok cần xử lý',summary?.shop_orders_to_process,'admin-shop-orders');
 add('Yêu cầu mua sắm',summary?.shop_requests_to_process,'admin-shop');
 add('Rút tiền cần xử lý',summary?.withdrawals_to_process,'admin-withdrawals','bank');
 add('Đổi thẻ cào cần xử lý',summary?.cards_to_process,'admin-withdrawals','card');
 const total=rows.reduce((sum,row)=>sum+(row.count??0),0),partial=rows.some(row=>row.count===null);
 const risk=adminBellCount(priority?.count);
 return {rows,total,partial,risk,riskText:risk>0?fmt(priority.active_accounts)+' tài khoản cần đối soát, chưa kết luận vi phạm':'',
  badge:partial?(total?(total>99?'99+':String(total)+'+?'):'?'):total?(total>99?'99+':String(total)):risk>0?'!':risk===null?'?':''};
}
function renderAdminBell(model){
 const {rows,total,partial,risk,riskText}=model;
 return `<div class="admin-bell-total"><strong>Tổng hồ sơ cần xử lý</strong><b>${partial?(total?esc(fmt(total))+'+':'?'):esc(fmt(total))}</b></div>
 ${partial?'<p class="header-notification-empty">Chưa tải đủ số liệu. Tổng chỉ tính các nhóm đã tải.</p>':''}
 ${rows.map(r=>`<button type="button" class="header-notification-item admin-bell-row" data-action="admin-bell-queue" data-view="${esc(r.go)}" data-filter="${esc(r.filter)}"><strong>${esc(r.title)}</strong><b class="admin-bell-number">${r.count===null?'?':esc(fmt(r.count))}</b></button>`).join('')}
 ${risk>0?`<button type="button" class="header-notification-item" data-go="admin-security"><strong>⚠️ Cảnh báo chống gian lận · ${esc(fmt(risk))}</strong><span>${esc(riskText)}</span></button>`:risk===null?'<button type="button" class="header-notification-item" data-go="admin-security"><strong>⚠️ Chưa tải được cảnh báo chống gian lận</strong></button>':''}
 <p class="admin-bell-note">Số hồ sơ chưa xử lý · Không giảm khi mở chuông. Cảnh báo chống gian lận tính riêng.</p>`;
}
function noticeDate(s){
 const v=String(s||'');
 const d=Date.parse(v.includes('T')?v:v.replace(' ','T')+'Z');
 return Number.isFinite(d)?d:0;
}
async function collectHeaderNotices(){
 const userId=state.me?.user?.id;
 const items=[];
 {
  const [history,shop,orders]=await Promise.all([
   sharedNoticeRead('/api/history'),sharedNoticeRead('/api/shop/alerts').catch(()=>({unread:0})),
   sharedNoticeRead('/api/shop/orders/alerts').catch(()=>({unread:0}))
  ]);
  // Reuse this already-requested history so delayed postbacks are not missed.
  if(state.me?.user?.id===userId)checkApprovedTaskPopups(history).catch(()=>{});
  for(const w of (history.withdrawals||[]).filter(w=>['paid','approved','rejected','invalid_account'].includes(w.status)).slice(0,30)){
   const title=({paid:'Yêu cầu rút đã thanh toán',approved:'Yêu cầu rút đã được duyệt',
    rejected:'Yêu cầu rút bị từ chối',invalid_account:'Số tài khoản nhận tiền không đúng'})[w.status];
   items.push({id:'withdraw-'+w.id+':'+w.status,title,
    body:fmt(w.vnd_amount)+'đ • Mã '+(w.public_code||withdrawalCode(w.id)),at:w.reviewed_at||w.created_at,go:'withdrawals'});
  }
  for(const c of (history.completions||[]).filter(c=>['approved','rejected'].includes(c.status)).slice(0,25)){
   items.push({id:'task-'+c.id+':'+c.status,
    title:c.status==='approved'?'Nhiệm vụ đã được duyệt':'Nhiệm vụ bị từ chối',
    body:String(c.title||'Kiểm tra lịch sử nhiệm vụ'),at:c.reviewed_at||c.created_at,go:'history'});
  }
  for(const r of (shop.items||[]))items.push({id:'shop-request:'+r.id,title:r.status==='rejected'?'Chưa thể thêm sản phẩm':r.showcase_confirmed?'Sản phẩm của bạn đã có!':'Yêu cầu mua sắm có cập nhật',body:'#'+r.code+' · '+(r.status==='rejected'?'Bạn có thể gửi yêu cầu khác.':r.showcase_confirmed?'Vào trang trưng bày TikTok để mua hàng.':'Xem lịch sử yêu cầu.'),go:'shop-orders',shopHistory:'requests',requestId:r.id,at:r.updated_at,serverUnread:true});
  if(Number(shop.unread)>(shop.items||[]).length)items.push({id:'shop-requests',title:'Yêu cầu mua sắm có cập nhật',body:fmt(shop.unread-(shop.items||[]).length)+' cập nhật khác chưa xem',go:'shop-orders',shopHistory:'requests',at:null,serverUnread:true});
  if(Number(orders.unread)>0)items.push({id:'shop-orders',title:'Đơn hàng mua sắm có cập nhật',
   body:fmt(orders.unread)+' cập nhật chưa xem • Mở Đơn hàng & Lúa',go:'shop-orders',at:null,serverUnread:true});
 }
 if(state.meta?.announcement?.trim()){
  items.push({id:'announcement:'+state.meta.announcement,title:'Thông báo từ Admin',
   body:state.meta.announcement,go:'overview',at:null});
 }
 // Các mục chưa xem của chính tài khoản; không thông báo dữ liệu của người khác.
 items.sort((a,b)=>Number(Boolean(b.priority))-Number(Boolean(a.priority))||noticeDate(b.at)-noticeDate(a.at));
 return items.slice(0,30);
}
// Dùng lịch sử máy chủ cho popup đã duyệt và PubCrypto chờ duyệt; không tự ghi thưởng.
const TASK_APPROVAL_SEEN_PREFIX='tramco-lua.approval-popups.v1.';
let approvalPopupChecking=false;
let taskReceiptDisplayOwner=null;
let partnerResultCover=null,partnerResultPendingId=null,partnerResultOwner=null,partnerResultReturnSignature=null,partnerResultWaitHint=null;
function ownedPartnerCover(){const cover=document.getElementById('modal-root')?.querySelector('.task-result-cover');return !!cover&&cover===partnerResultCover&&partnerResultOwner===state.me?.user?.id;}
function renderPartnerResult(result,options,signature=null){partnerResultWaitHint=null;partnerResultReturnSignature=signature;renderTaskResultModal(result,options);partnerResultCover=document.getElementById('modal-root')?.querySelector('.task-result-cover')||null;partnerResultOwner=state.me?.user?.id;return !!partnerResultCover;}
function approvalPopupStoreKey(){return TASK_APPROVAL_SEEN_PREFIX+String(state.me?.user?.id||'guest');}
function approvalPopupSeen(){
 const key=approvalPopupStoreKey(),memory=approvalSeenMemory.get(key)||new Set();
 try{return new Set([...memory,...JSON.parse(localStorage.getItem(key)||'[]')]);}catch{return new Set(memory);}
}
const approvalSeenMemory=new Map();
function markApprovalPopupSeen(id){
 const seen=approvalPopupSeen();seen.add(String(id));
 approvalSeenMemory.set(approvalPopupStoreKey(),seen);
 try{localStorage.setItem(approvalPopupStoreKey(),JSON.stringify([...seen]));}catch{}
}
async function checkApprovedTaskPopups(historySnapshot=null){
 if(new URLSearchParams(location.search).has('link_return'))return;
 if(approvalPopupChecking||state.me?.user?.role!=='member'||document.visibilityState==='hidden'||taskReceiptDisplayOwner?.user===state.me.user.id)return;
 if(readPartnerReturn(state.me.user.id))return; // dedicated return owns the result first
 if(document.getElementById('modal-root')?.children.length&&!(ownedPartnerCover()&&(partnerResultPendingId||partnerResultWaitHint)))return;
 approvalPopupChecking=true;
 const userId=state.me.user.id;
 try{
  const history=historySnapshot??await sharedNoticeRead('/api/history');
  if(state.me?.user?.id!==userId||state.me?.user?.role!=='member'||document.visibilityState==='hidden'||readPartnerReturn(userId)||taskReceiptDisplayOwner?.user===userId)return;
  reconcileShownPartnerHints(history,userId);
  const seen=approvalPopupSeen();
  if(document.getElementById('modal-root')?.children.length){
   if(!ownedPartnerCover())return;
   let final;
   if(partnerResultPendingId)final=(history.completions||[]).find(c=>String(c.id)===partnerResultPendingId&&['approved','rejected'].includes(c.status));
   else if(partnerResultWaitHint){
    const matched=partnerReturnResult(history,partnerResultWaitHint,seen);
    if(!matched)return;
    if(matched.c.status==='pending'){
     partnerResultPendingId=String(matched.c.id);partnerResultWaitHint=null;markApprovalPopupSeen(matched.key);
     return;
    }
    final=matched.c;
   }
   if(!final)return;
   partnerResultWaitHint=null;
   partnerResultPendingId=null;
   const key=final.status==='rejected'?'rejected:'+final.id:String(final.id);
   if(seen.has(key)){closeTaskResultModal();return;}
   if(final.status==='rejected'){closeTaskResultModal(()=>toast('Nhiệm vụ '+final.title+' bị từ chối.',true));markApprovalPopupSeen(key);}
   else if(renderPartnerResult({status:'approved',reward:final.reward},{})){markApprovalPopupSeen(key);refreshMe().catch(()=>{});}
   return;
  }
  // Không phát lại popup từ lịch sử khi mở/tải lại website.
  // Popup thường chỉ hiện ngay trong phản hồi gửi nhiệm vụ.
  // PubCrypto chỉ được cập nhật ở nhánh xử lý popup chờ đang mở phía trên.
  return;
 }catch{/* Mất mạng không làm gián đoạn trang; thử lại lần sau. */}
 finally{approvalPopupChecking=false;}
}
// A successful start records a display-only return hint, not proof of completion.
// Local storage also covers the provider returning in a new tab in the same browser.
const PARTNER_RETURN_KEY='tram-lua.pubcrypto-return.v2.';
function readPartnerReturn(userId){
 try{
  const raw=localStorage.getItem(PARTNER_RETURN_KEY+userId);
  const x=JSON.parse(raw||'null');
  if(x&&typeof x.title==='string'&&Number.isSafeInteger(x.reward)&&Number.isFinite(x.at)&&Number.isFinite(x.savedAt)&&Date.now()-x.savedAt>=0&&Date.now()-x.savedAt<=2*60*60*1000)return x;
 }catch{}
 return null;
}
function rememberPartnerReturn(userId,task,issuedAt){
 try{localStorage.setItem(PARTNER_RETURN_KEY+userId,JSON.stringify({title:task.title,reward:task.reward,at:Number.isFinite(issuedAt)?issuedAt:Date.now(),savedAt:Date.now(),nonce:globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)}));}catch{}
}
function clearPartnerReturn(userId,hint){
 try{if(JSON.stringify(readPartnerReturn(userId))===JSON.stringify(hint))localStorage.removeItem(PARTNER_RETURN_KEY+userId);}catch{}
}
function partnerReturnResult(history,hint,seen){
 const normal=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
 const rows=(history?.completions||[]).filter(c=>String(c.id).startsWith('pubcrypto:')&&['pending','approved','rejected'].includes(c.status)&&noticeDate(c.created_at)>=hint.at&&c.reward===hint.reward&&normal(c.title)===normal(hint.title));
 // A callback has no attempt ID; never guess among several same-name/reward records.
 if(rows.length!==1)return null;
 const c=rows[0],key=c.status==='pending'?'pending:'+c.id:c.status==='rejected'?'rejected:'+c.id:String(c.id);
 return {c,key,seen:seen.has(key)};
}
// Once a return popup has been shown, keep its identity until a real receipt is matched.
const shownHintMemory=new Map();
function shownPartnerHints(userId){
 const key='tram-lua.pubcrypto-shown.v1.'+userId;
 let saved=[];try{saved=JSON.parse(localStorage.getItem(key)||'[]');}catch{}
 const all=[...(Array.isArray(saved)?saved:[]),...(shownHintMemory.get(key)||[])];
 return [...new Map(all.filter(h=>h&&Number.isFinite(h.savedAt)&&Date.now()-h.savedAt<2*60*60*1000).map(h=>[JSON.stringify(h),h])).values()];
}
function saveShownPartnerHints(userId,hints){
 const key='tram-lua.pubcrypto-shown.v1.'+userId;
 shownHintMemory.set(key,hints);
 try{localStorage.setItem(key,JSON.stringify(hints));}catch{}
}
function rememberShownPartnerHint(userId,hint){
 const hints=shownPartnerHints(userId);
 if(!hints.some(h=>JSON.stringify(h)===JSON.stringify(hint)))saveShownPartnerHints(userId,[...hints,hint]);
}
function reconcileShownPartnerHints(history,userId){
 const hints=shownPartnerHints(userId),matches=hints.map(h=>partnerReturnResult(history,h,new Set()));
 const remaining=hints.filter((h,i)=>{
  const r=matches[i];
  if(!r||matches.filter(m=>m?.c.id===r.c.id).length!==1)return true;
  markApprovalPopupSeen('pending:'+r.c.id);
  return false;
 });
 if(remaining.length!==hints.length)saveShownPartnerHints(userId,remaining);
}
let partnerReturnRun=0,partnerReturnActive=null;
function checkPartnerReturnAfterRender(current){
 const user=state.me?.user;
 if(user?.role!=='member'||document.hidden)return;
 const hint=readPartnerReturn(user.id);
 if(!hint){checkApprovedTaskPopups().catch(()=>{});return;}
 const modal=document.getElementById('modal-root');
 if(!modal)return;
 const signature=JSON.stringify([user.id,hint]);
 if(partnerReturnActive?.signature===signature&&partnerReturnActive.modal===modal)return;
 const run=++partnerReturnRun;
 partnerReturnActive={signature,modal};
 const live=()=>run===partnerReturnRun&&current()&&state.me?.user?.id===user.id&&state.me?.user?.role==='member'&&!document.hidden&&document.getElementById('modal-root')===modal&&JSON.stringify(readPartnerReturn(user.id))===JSON.stringify(hint);
 const release=()=>{if(run===partnerReturnRun)partnerReturnActive=null;};
 const ownsRun=()=>ownedPartnerCover()&&partnerResultReturnSignature===signature;
 const free=()=>!modal.children.length||ownsRun();
 let attempts=0,confirmed=ownsRun()?partnerResultPendingId:null,waitingShown=ownsRun()||shownPartnerHints(user.id).some(h=>JSON.stringify(h)===JSON.stringify(hint))||approvalPopupSeen().has('return:'+signature);
 function showWaiting(){
  if(!waitingShown&&free()){
   partnerResultPendingId=null;
   waitingShown=renderPartnerResult({status:'pending',reward:hint.reward},{partnerPending:true,partnerWaiting:true},signature);
   if(waitingShown){rememberShownPartnerHint(user.id,hint);markApprovalPopupSeen('return:'+signature);}
  }
 }
 showWaiting(); // Presentation only: a launch/return is not proof of completion.
 async function check(){
  if(!live()){release();return;}
  showWaiting();
  attempts++;
  try{
   const history=await sharedNoticeRead('/api/history');
   if(!live()){release();return;}
   const result=partnerReturnResult(history,hint,approvalPopupSeen());
   if(result&&free()){
    const {c,key,seen}=result;
    if(c.status==='pending'){
     confirmed=String(c.id);
     if(waitingShown){
      if(ownsRun())partnerResultPendingId=confirmed;
      markApprovalPopupSeen(key);
     }else if(!seen&&renderPartnerResult({status:'pending',reward:c.reward},{partnerPending:true},signature)){
      waitingShown=true;partnerResultPendingId=confirmed;markApprovalPopupSeen(key);
     }
     reconcileShownPartnerHints(history,user.id);
    }else{
     partnerResultPendingId=null;
     if(waitingShown)markApprovalPopupSeen('pending:'+c.id);
     reconcileShownPartnerHints(history,user.id);
     if(!seen){
      if(c.status==='rejected'){
       if(ownsRun())closeTaskResultModal(()=>toast('Nhiệm vụ '+c.title+' bị từ chối.',true));
       else toast('Nhiệm vụ '+c.title+' bị từ chối.',true);
       markApprovalPopupSeen(key);
      }else if(renderPartnerResult({status:'approved',reward:c.reward},{})){
       markApprovalPopupSeen(key);refreshMe().catch(()=>{});
      }else throw Error('Missing result modal');
     }else if(ownsRun())closeTaskResultModal();
     clearPartnerReturn(user.id,hint);release();return;
    }
   }
  }catch{}
  if(!live()){release();return;}
  if(attempts<4){setTimeout(check,[0,1200,2500,5000][attempts]);return;}
  clearPartnerReturn(user.id,hint);release();
  if(!confirmed&&ownsRun()){
   // Keep the same receipt design without claiming that a completion exists.
   partnerResultWaitHint=hint;
  }
  checkApprovedTaskPopups().catch(()=>{});
 }
 // Give the immediate waiting popup a chance to paint; never delay server credit.
 setTimeout(check,250);
}
function resumePartnerReturn(){
 if(new URLSearchParams(location.search).has('link_return')||taskReceiptDisplayOwner?.user===state.me?.user?.id&&taskReceiptDisplayOwner)return;
 const modal=document.getElementById('modal-root');
 if(!modal||document.hidden)return;
 if(readPartnerReturn(state.me?.user?.id))checkPartnerReturnAfterRender(()=>document.getElementById('modal-root')===modal);
 else checkApprovedTaskPopups().catch(()=>{});
}
let adminBellSequence=0;
async function refreshHeaderNotifications(openPanel=false){
 const panel=document.getElementById('header-notification-panel'),
       button=document.getElementById('header-notice-button'),
       container=document.getElementById('header-notification-content'),
       badge=document.getElementById('header-notice-badge');
 if(!panel||!button||!state.me)return;
 if(openPanel&&!panel.hidden){closeHeaderNotifications();return;}
 if(openPanel){
  panel.hidden=false;button.setAttribute('aria-expanded','true');
  if(container)container.textContent='Đang tải thông báo...';
 }
 const userId=state.me.user.id;
 if(state.me.user.role==='admin'){
  const sequence=++adminBellSequence;
  const [summary,priority]=await Promise.all([sharedNoticeRead('/api/admin/overview?work_only=1').catch(()=>null),sharedNoticeRead('/api/admin/fraud-priority').catch(()=>null)]);
  if(sequence!==adminBellSequence||!panel.isConnected||state.me?.user?.id!==userId||state.me.user.role!=='admin')return;
  const model=adminBellModel(summary,priority);
  if(container)container.innerHTML=renderAdminBell(model);
  if(badge){badge.hidden=!model.badge;badge.textContent=model.badge;}
  button.setAttribute('aria-label','Hồ sơ cần xử lý: '+(model.partial?'Chưa tải đủ số liệu, ít nhất ':'')+model.total+(model.risk>0?' · Có cảnh báo chống gian lận':''));
  return;
 }
 try{
  const collected=await collectHeaderNotices();
  if(!panel.isConnected||state.me?.user?.id!==userId)return;
  const seen=getSeenNotices(),notices=collected;
  if(container){
   container.innerHTML=notices.length
    ?notices.map(n=>`<button type="button" class="header-notification-item" data-go="${esc(n.go)}" ${n.shopHistory?'data-shop-history="'+esc(n.shopHistory)+'"':''} ${n.requestId?'data-request-id="'+esc(n.requestId)+'"':''}>
     <strong>${esc(n.title)}</strong><span>${esc(n.body)}</span>
     ${n.at?`<small>${dt(n.at)}</small>`:''}</button>`).join('')
    :'<p class="header-notification-empty">Hiện chưa có thông báo mới.</p>';
  }
  if(openPanel){
   for(const n of notices){if(!n.serverUnread)seen.add(n.id);}
   saveSeenNotices(seen);
  }
  const count=notices.filter(n=>n.serverUnread||!seen.has(n.id)).length;
  if(badge){badge.hidden=count===0;badge.textContent=count>9?'9+':String(count);}
 }catch{
  if(openPanel&&container)container.textContent='Chưa tải được thông báo. Bạn có thể mở lại chuông để thử lần nữa.';
 }
}
document.addEventListener('click',e=>{
 const panel=document.getElementById('header-notification-panel');
 if(panel&&!panel.hidden&&!e.target.closest('#header-notification-panel, #header-notice-button'))closeHeaderNotifications();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')closeHeaderNotifications();
});
async function initGlobalPaidCard(userId){
 const holder=document.getElementById('global-payment-wrap');
 if(!holder)return;
 try{
  const stats=await api('/api/public-paid-announcements');
  if(!holder.isConnected||state.me?.user?.id!==userId||state.me?.user?.role!=='member')return;
  holder.innerHTML=taskPaymentCard(stats);
  holder.hidden=false;
  startPaidRotation();
 }catch{
  // Không làm hỏng trang khác nếu API thông báo thanh toán lỗi.
  if(holder.isConnected&&state.me?.user?.id===userId){
   holder.innerHTML='<div class="callout">Chưa tải được các giao dịch đã thanh toán. Bạn có thể tải lại trang để thử.</div>';
   holder.hidden=false;
  }
 }
}
function renderSidebarNav(nav,user){
 if(user.role==='admin'){
  const groups=[['Tổng quan',['admin-overview']],['Xử lý yêu cầu',['admin-reviews','admin-reward-audit','admin-withdrawals','admin-shop-orders']],['Quản lý nhiệm vụ',['admin-tasks','admin-sources']],['Quản lý khác',['admin-users','admin-shop']],['Hệ thống',['admin-security','admin-rules','admin-settings','profile']]];
  return groups.map(([title,keys])=>`<div class="admin-nav-group"><div class="admin-nav-label">${esc(title)}</div>${keys.map(key=>{const item=nav.find(n=>n[0]===key);return item?`<button type="button" data-go="${key}" class="${state.view===key?'active':''}"><span class="symbol">${item[1]}</span><span>${esc(item[2])}</span></button>`:'';}).join('')}</div>`).join('');
 }
 return nav.map(([key,symbol,name])=>{
  if(user.role==='member'&&key==='race'){
   const open=['race','race-link','race-app','race-shopping'].includes(state.view);
   return `<div class="task-nav-group"><button type="button" id="race-nav-toggle" class="task-nav-parent ${open?'active':''}" data-action="toggle-race-nav" aria-expanded="${open}" aria-controls="race-nav-children"><span class="symbol">${symbol}</span><span>${esc(name)}</span><svg class="task-nav-chevron" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></button><div id="race-nav-children" class="task-nav-children" ${open?'':'hidden'}></div></div>`;
  }
  if(user.role!=='member'||key!=='tasks')return `<button type="button" data-go="${key}" class="${state.view===key?'active':''}"><span class="symbol">${symbol}</span>${esc(name)}</button>`;
  const open=state.view==='tasks';
  return `<div class="task-nav-group"><button type="button" id="task-nav-toggle" class="task-nav-parent ${open?'active':''}" data-action="toggle-task-nav" aria-expanded="${open}" aria-controls="task-nav-children"><span class="symbol">${symbol}</span><span>${esc(name)}</span><svg class="task-nav-chevron" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></button>
   <div id="task-nav-children" class="task-nav-children" ${open?'':'hidden'}>${[['link','🔗 Link'],['app','📱 Nhiệm vụ App'],['gmail','✉ Gmail']].map(([filter,label])=>`<button type="button" data-go="tasks" data-filter="${filter}" class="${open&&state.taskFilter===filter?'active':''}" ${open&&state.taskFilter===filter?'aria-current="page"':''}><span aria-hidden="true" class="task-nav-branch">–</span><span>${esc(label)}</span></button>`).join('')}</div></div>`;
 }).join('');
}
function setTaskNavOpen(open){
 const parent=document.getElementById('task-nav-toggle'),children=document.getElementById('task-nav-children');
 if(!parent||!children)return;
 parent.setAttribute('aria-expanded',String(Boolean(open)));
 children.hidden=!open;
}
async function refreshRaceNav(){
 const children=document.getElementById('race-nav-children'),user=state.me?.user;
 if(!children||children.hidden||user?.role!=='member')return;
 const sequence=Number(children.dataset.loadSequence||0)+1;
 children.dataset.loadSequence=String(sequence);
 if(!children.children.length)children.innerHTML='<span class="note" role="status">Đang cập nhật…</span>';
 try{
  const catalog=await api('/api/link-race?catalog=1');
  if(!children.isConnected||children.dataset.loadSequence!==String(sequence)||state.me?.user?.id!==user.id)return;
  children.innerHTML=memberRaceNav(catalog,{esc,view:state.view});
 }catch{
  if(children.isConnected&&children.dataset.loadSequence===String(sequence)&&state.me?.user?.id===user.id)children.innerHTML='<button type="button" data-action="refresh-race-nav">↻ Thử lại</button>';
 }
}
function setRaceNavOpen(open,refresh=false){
 const parent=document.getElementById('race-nav-toggle'),children=document.getElementById('race-nav-children');
 if(!parent||!children)return;
 parent.setAttribute('aria-expanded',String(Boolean(open)));
 children.hidden=!open;
 if(open&&refresh)refreshRaceNav().catch(()=>{});
}
function syncSidebarSelection(view){
 document.querySelectorAll('[data-go]').forEach(btn=>{
  const sub=btn.closest('.task-nav-children');
  const active=btn.dataset.go===view&&(!sub||sub.id!=='task-nav-children'||btn.dataset.filter===state.taskFilter);
  btn.classList.toggle('active',active);
  if(sub){if(active)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');}
 });
 const parent=document.getElementById('task-nav-toggle');
 if(parent){parent.classList.toggle('active',view==='tasks');setTaskNavOpen(view==='tasks');}
 const raceParent=document.getElementById('race-nav-toggle');
 if(raceParent){const active=['race','race-link','race-app','race-shopping'].includes(view);raceParent.classList.toggle('active',active);setRaceNavOpen(active);}
}
let adminNoticeTimer=null;
function renderShell(){
 stopRaceAutoRefresh();
 stopPartnerCooldownTimer();
 clearGmailTaskContext();
 if(adminNoticeTimer!==null){clearInterval(adminNoticeTimer);adminNoticeTimer=null;}
 document.body.classList.remove('task-result-open');
 stopPaidRotation(); // tránh giữ timer của người đăng nhập trước
 const nav=state.me.user.role==='admin'?ADMIN_NAV:NAV;
 const user=state.me.user;
 app.className='';app.innerHTML=`<div class="layout${user.role==='admin'?' admin-workspace':''}"><aside class="sidebar" id="site-menu" aria-label="Menu điều hướng">
  <div class="side-header"><div class="side-brand"><span class="brand-mark brand-mark-image"><img src="/logo.svg" alt="" width="40" height="40"></span><span>${esc(state.meta.site_name)}</span></div><button type="button" class="sidebar-close" data-action="close-menu" aria-label="Đóng menu">×</button></div>
  <div class="side-kicker">${user.role==='admin'?'BẢNG QUẢN TRỊ':'KHÔNG GIAN THÀNH VIÊN'}</div>
  <div class="sidebar-language">${languageSwitcher()}</div>
  <nav class="nav">${renderSidebarNav(nav,user)}</nav>
  <div class="sidebar-bottom"><strong>${esc(user.name)}</strong>${esc(user.email)}<button data-action="logout">Đăng xuất ↗</button></div>
 </aside><button type="button" class="menu-backdrop" tabindex="-1" data-action="close-menu" aria-label="Đóng menu"></button><section class="main-area"><header class="topbar"><div class="topbar-leading"><button type="button" class="menu-toggle" id="menu-toggle" data-action="toggle-menu" aria-controls="site-menu" aria-expanded="false" aria-label="Mở menu"><span aria-hidden="true">☰</span></button><div class="topbar-title"><h1 id="topTitle">Bảng điều khiển</h1><p>Quản lý minh bạch • Cập nhật theo dữ liệu thật</p></div></div>
 <div class="top-right">${languageSwitcher()}<span class="balance-pill" id="topBalance">🌾 ${fmt(state.me.balance)} Lúa</span>
 ${themeToggle()}
 <button type="button" class="header-icon-button" id="header-notice-button" data-action="toggle-notifications" aria-label="Mở thông báo" aria-expanded="false" aria-controls="header-notification-panel" title="Thông báo">
  <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span class="header-notice-badge" id="header-notice-badge" hidden></span>
 </button>
 <button type="button" class="avatar header-avatar" data-go="profile" title="Hồ sơ: ${esc(user.name)}" aria-label="Mở hồ sơ của tôi">${esc(user.name[0]?.toUpperCase()||'T')}</button></div>
 <section id="header-notification-panel" class="header-notification-panel" aria-label="Thông báo tài khoản" hidden>
   <div class="header-notification-title"><strong>🔔 Thông báo</strong><button type="button" data-action="close-notifications" aria-label="Đóng thông báo">×</button></div>
   <div class="header-notification-content" id="header-notification-content">Nhấn chuông để tải thông báo.</div>
 </section></header>
 <main class="content"><div id="global-payment-wrap" class="global-payment-wrap" hidden></div><div id="viewLoadStatus" class="note" role="status" hidden></div><div id="viewContent"></div></main></section></div><div id="modal-root"></div>`;
 setMenuOpen(false);
 if(user.role==='member'){initGlobalPaidCard(user.id).catch(()=>{});refreshRaceNav().catch(()=>{});}
 refreshHeaderNotifications(false).catch(()=>{});
 adminNoticeTimer=setInterval(()=>{
  if(state.me?.user?.id!==user.id||state.me?.user?.role!==user.role||!document.getElementById('header-notice-button')){clearInterval(adminNoticeTimer);adminNoticeTimer=null;return;}
  if(!document.hidden&&(user.role==='admin'||document.getElementById('header-notification-panel')?.hidden))refreshHeaderNotifications(false).catch(()=>{});
 },user.role==='admin'?60000:180000);
 if(user.role==='member')resumePartnerReturn();
}
async function refreshMe(){await loadMe();if(!state.me){if(state.accountHold)renderLocked();else renderHome();return;}document.getElementById('topBalance').textContent='🌾 '+fmt(state.me.balance)+' Lúa';}
// Keep the selected menu within this browser tab, isolated by signed-in account and role.
function menuKey(user){return 'tram-lua.menu.v1.'+user.role+'.'+user.id;}
const MEMBER_MENU_AWAY_MS=30*60*1000;
function clearMenuMemory(){
 try{for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith('tram-lua.menu.v1.'))sessionStorage.removeItem(key);}}catch{}
 state.payoutMethod='bank';state.taskFilter='link';
}
function menuAwayTooLong(saved,at=Date.now()){return Number.isFinite(saved?.leftAt)&&saved.leftAt>0&&at-saved.leftAt>=MEMBER_MENU_AWAY_MS;}
function noteMenuDeparture(){
 const user=state.me?.user;if(user?.role!=='member')return;
 try{const key=menuKey(user),saved=JSON.parse(sessionStorage.getItem(key)||'null');if(saved&&!saved.leftAt)sessionStorage.setItem(key,JSON.stringify({...saved,leftAt:Date.now()}));}catch{}
}
function validMenu(user,view){
 if(user.role==='member'&&view==='cards')view='withdrawals';
 if(user.role==='member'&&view==='race')return 'race-link';
 if(user.role==='member'&&['race-link','race-app','race-shopping'].includes(view))return view;
 if(user.role==='admin'&&view==='admin-cards')view='admin-withdrawals';
 if(user.role==='admin'&&view==='admin-operations')return 'admin-operations';
 const nav=user.role==='admin'?ADMIN_NAV:NAV;
 return nav.some(n=>n[0]===view)?view:(user.role==='admin'?'admin-overview':'overview');
}
function restoreMenu(){
 const user=state.me.user;
 state.payoutMethod='bank';
 if(user.role==='member'&&new URLSearchParams(location.search).get('telegram')==='cards'){state.payoutMethod='card';const url=new URL(location.href);url.searchParams.delete('telegram');history.replaceState(history.state,'',url);return 'withdrawals';}
 try{
  const saved=JSON.parse(sessionStorage.getItem(menuKey(user))||'null');
  if(user.role==='member'&&menuAwayTooLong(saved)){sessionStorage.removeItem(menuKey(user));state.taskFilter='link';return 'overview';}
  if(user.role==='member'&&(saved?.view==='cards'||saved?.payoutMethod==='card'))state.payoutMethod='card';
  if(saved?.filter==='pubcrypto')state.taskFilter='link';
  else if(['app','link','gmail'].includes(saved?.filter))state.taskFilter=saved.filter;
  return validMenu(user,saved?.view);
 }catch{return validMenu(user,null);}
}
function rememberMenu(view){
 const user=state.me?.user;if(!user)return;
 try{sessionStorage.setItem(menuKey(user),JSON.stringify({view:validMenu(user,view),filter:state.taskFilter,payoutMethod:state.payoutMethod,leftAt:0}));}catch{}
}
function overviewNoticeKey(user){return 'tram-lua.overview-notice.v1.'+user.id;}
let overviewNoticePending=false;
const communitySeen=new Map();
function communityNoticeKey(user){return 'tram-lua.community-notice.v1.'+user.id;}
function communityNoticeStamp(n){return n.revision+':'+(n.frequency==='once'?'once':n.day);}
function communityNoticeDue(user,n){
 if(!n)return false;
 const key=communityNoticeKey(user),stamp=communityNoticeStamp(n);
 try{if(localStorage.getItem(key)===stamp)return false;}catch{}
 return communitySeen.get(key)!==stamp;
}
function communityNoticeMarkup(n,preview=false){
 const tone=['green','gold','blue'].includes(n.tone)?n.tone:'green';
 return '<div class="modal-cover overview-notice-cover community-notice-cover"><section class="modal overview-notice community-notice community-tone-'+tone+'" role="dialog" aria-modal="true" aria-labelledby="overview-notice-title"><header class="overview-notice-head"><span class="overview-notice-mark" aria-hidden="true">📢</span><div><h3 id="overview-notice-title">'+esc(n.title||'Thông báo từ Admin')+'</h3>'+(preview?'<p>Xem trước • Chưa gửi</p>':'<p>🌾 Trạm Có Lúa</p>')+'</div></header><p class="community-notice-body">'+esc(n.body||'')+'</p>'+(n.share?'<button type="button" class="btn alt community-share" data-action="community-share">'+esc(n.shareLabel||'Sao chép link giới thiệu')+'</button><p class="community-copy-status note" role="status"></p>':'')+'<button type="button" class="btn overview-notice-action" data-action="ack-community-notice">'+esc(n.ack||'Đã hiểu')+'</button></section></div>';
}
function openCommunityNotice(n,user=null){
 const root=document.getElementById('modal-root');if(!root||root.children.length)return false;
 root.innerHTML=communityNoticeMarkup(n,!user);
 if(user){
  const key=communityNoticeKey(user),stamp=communityNoticeStamp(n);
  communitySeen.set(key,stamp);try{localStorage.setItem(key,stamp);}catch{}
 }
 root.querySelector('[data-action="ack-community-notice"]')?.focus({preventScroll:true});
 return true;
}
function closeCommunityNotice(){
 const root=document.getElementById('modal-root');if(!root?.querySelector('.community-notice-cover'))return;
 root.innerHTML='';
}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&document.querySelector('#modal-root .community-notice-cover')){e.preventDefault();closeCommunityNotice();}
});
function showOverviewNotice(){
 const user=state.me?.user;
 if(!overviewNoticePending||user?.role!=='member'||state.view!=='overview'||state.returnChallenge||['link_return','link_session','return_attempt'].some(k=>new URLSearchParams(location.search).has(k)))return;
 const root=document.getElementById('modal-root');if(!root||root.children.length)return;
 const community=state.communityNotice;
 if(communityNoticeDue(user,community)&&openCommunityNotice(community,user)){overviewNoticePending=false;return;}
 try{if(Number(localStorage.getItem(overviewNoticeKey(user)))>Date.now()){overviewNoticePending=false;return;}}catch{}
 overviewNoticePending=false;
 root.innerHTML=`<div class="modal-cover overview-notice-cover"><section class="modal overview-notice" role="dialog" aria-modal="true" aria-labelledby="overview-notice-title">
  <header class="overview-notice-head"><span class="overview-notice-mark" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="M24 5 40 11v12c0 10-6 16-16 21C14 39 8 33 8 23V11L24 5Z" stroke="currentColor" stroke-width="2.5"/><path d="m16 24 6 6 11-13" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div><h3 id="overview-notice-title">Chào mừng đến với Trạm Có Lúa</h3><p>Vài lưu ý quan trọng trước khi bắt đầu</p></div></header>
  <div class="overview-notice-rules">
   <div><span aria-hidden="true">①</span><p>Chỉ sử dụng một tài khoản cho tất cả nhiệm vụ.</p></div>
   <div><span aria-hidden="true">✓</span><p>Thực hiện nhiệm vụ đúng hướng dẫn và trung thực.</p></div>
   <div><span aria-hidden="true">!</span><p>Gian lận có thể bị khóa tài khoản và từ chối thanh toán theo quy định.</p></div>
  </div>
  <label class="overview-notice-option"><input type="checkbox" id="overview-notice-snooze"><span>Không hiển thị lại trong 12 giờ</span></label>
  <button type="button" class="btn overview-notice-action" data-action="ack-overview-notice">Đã hiểu, bắt đầu kiếm Lúa →</button>
 </section></div>`;
 const cover=root.querySelector('.overview-notice-cover');
 cover?.addEventListener('click',event=>{if(event.target===cover)closeOverviewNotice();});
 root.querySelector('[data-action="ack-overview-notice"]')?.focus({preventScroll:true});
}
function closeOverviewNotice(){
 const root=document.getElementById('modal-root'),user=state.me?.user;
 if(!root?.querySelector('.overview-notice-cover')||user?.role!=='member')return;
 if(root.querySelector('#overview-notice-snooze')?.checked){
  try{localStorage.setItem(overviewNoticeKey(user),String(Date.now()+12*60*60*1000));}catch{}
 }
 root.innerHTML='';
}
let raceAutoRefreshStop=null;
function stopRaceAutoRefresh(){
 raceAutoRefreshStop?.();
 raceAutoRefreshStop=null;
}
function startRaceAutoRefresh(root,initialHtml,current){
 stopRaceAutoRefresh();
 let active=true,busy=false,lastHtml=initialHtml;
 const live=()=>active&&current()&&root.isConnected;
 const stop=()=>{
  active=false;clearInterval(timer);
  document.removeEventListener('visibilitychange',onVisible);
 };
 async function refresh(){
  if(!live()){stop();return;}
  if(document.hidden||busy)return;
  busy=true;
  try{
   const html=await raceLinkPage();
   if(!live()||document.hidden)return;
   // Compare original markup, not live DOM modified by the clock or translation.
   if(html!==lastHtml){
    const known=new Map(Array.from(root.querySelectorAll('details[data-race-history]'),el=>[el.dataset.raceHistory,el.open]));
    root.innerHTML=html;lastHtml=html;
    for(const el of root.querySelectorAll('details[data-race-history]'))if(known.has(el.dataset.raceHistory))el.open=known.get(el.dataset.raceHistory);
    startRaceClock(root);
   }
  }catch(e){
   // Route authentication failures through the existing account checks.
   // A transient network failure keeps the last confirmed ranking.
   if(live()&&(e.status===401||e.status===403)){stopRaceAutoRefresh();await navigate('race-link');}
  }finally{busy=false;}
 }
 function onVisible(){if(!document.hidden)refresh().catch(()=>{});}
 const timer=setInterval(()=>refresh().catch(()=>{}),60000);
 document.addEventListener('visibilitychange',onVisible);
 raceAutoRefreshStop=stop;
}
let navigationSequence=0;
async function navigate(view,{checkedMe=false}={}){
 stopRaceAutoRefresh();
 clearGmailTaskContext();
 const user=state.me?.user;if(!user)return;
 // Existing card actions and old menu links keep opening the correct method.
 if(user.role==='member'&&view==='cards')state.payoutMethod='card';
 view=validMenu(user,view);
 const sequence=++navigationSequence;
 tlActiveDialog?.cancel();
 closeHeaderNotifications();
 const modal=document.getElementById('modal-root');
 if(modal?.querySelector('.overview-notice-cover'))modal.innerHTML='';
 overviewNoticePending=false;
 state.view=view;
 rememberMenu(view);
 const nav=state.me?.user.role==='admin'?ADMIN_NAV:NAV;
 const found=nav.find(n=>n[0]===view);
 syncSidebarSelection(view);
 const top=document.getElementById('topTitle');
 const nextTitle=found?.[2]||({'race-link':'Đua Top Link','race-app':'Đua Top App','race-shopping':'Đua Top Mua Sắm','admin-operations':'Chi tiết vận hành'}[view]||'Tổng quan');
 const root=document.getElementById('viewContent');if(!root)return;
 const status=document.getElementById('viewLoadStatus');
 const previousView=root.dataset.renderedView,hasPrevious=Boolean(previousView);
 const sameView=previousView===view;
 const filterSearch=sameView?root.querySelector('.admin-local-search')?.value:null;
 const filterType=sameView?root.querySelector('.payout-type-filter')?.value:null;
 const bellFilter=state.adminBellPayoutFilter;
 // Keep the previous content visible while loading; inert prevents actions on stale data.
 root.inert=true;root.setAttribute('aria-busy','true');
 if(status){status.hidden=false;status.className='note';status.textContent='Đang cập nhật…';}
 if(!hasPrevious&&!root.children.length)root.innerHTML='<div class="app-loading" style="min-height:180px"><span class="spinner"></span></div>';
 const current=()=>sequence===navigationSequence&&root.isConnected&&state.me?.user?.id===user.id;
 try{
  const fresh=checkedMe?state.me:await api('/api/me');
  if(!current())return;
  state.me=fresh;
  const balance=document.getElementById('topBalance'),balanceText='🌾 '+fmt(fresh.balance)+' Lúa';if(balance&&balance.textContent!==balanceText)balance.textContent=balanceText;
  const html=await page(view);if(!current())return;
  const notices=sameView?[...root.querySelectorAll('.tl-inline-notice:not(.bad):not([data-nav-carried])')].slice(-1):[];
  root.innerHTML=html;root.dataset.renderedView=view;if(top&&top.textContent!==nextTitle)top.textContent=nextTitle;if(view==='race-link'){startRaceClock(root);startRaceAutoRefresh(root,html,current);}if(view==='tasks'){startTaskResetTimer();startPartnerCooldownTimer(root,current);}
  if(user.role==='admin'){
   prepareAdminPage(root,view);
   if(sameView){
    const search=root.querySelector('.admin-local-search'),type=root.querySelector('.payout-type-filter');
    if(search&&filterSearch!==null){search.value=filterSearch;search.dispatchEvent(new Event('input',{bubbles:true}));}
    if(type&&filterType!==null&&!bellFilter){type.value=filterType;type.dispatchEvent(new Event('change',{bubbles:true}));}
   }
   refreshHeaderNotifications(false).catch(()=>{});
  }
  for(const notice of notices){notice.dataset.navCarried='1';(root.querySelector('.admin-local-filter')||root).prepend(notice);}
  root.inert=false;root.removeAttribute('aria-busy');
  if(status){status.hidden=true;status.textContent='';}
  if(view==='overview'&&user.role==='member'){overviewNoticePending=true;if(!readPartnerReturn(user.id))showOverviewNotice();}
  if(user.role==='member')resumePartnerReturn();
 }catch(e){
  if(!current())return;
  if(e.status===401){state.me=null;state.accountHold=null;rememberStartupRole(null);renderHome();return;}
  if(e.status===403){
   const hold=await api('/api/account-status').catch(()=>null);
   if(!current())return;
   if(hold?.account_status==='suspended'){state.me=null;state.accountHold=hold;renderLocked();return;}
  }
  // Never expose old financial controls after a failed refresh; the retry stays outside inert content.
  root.inert=true;root.removeAttribute('aria-busy');
  if(!hasPrevious){root.innerHTML='';}
  if(status){status.hidden=false;status.className='callout';status.textContent='Không tải được dữ liệu: '+e.message+' ';
   const retry=document.createElement('button');retry.type='button';retry.className='btn alt sm';retry.dataset.go=view;retry.textContent='↻ Thử lại';status.append(retry);}
  return;
 }
 if(view==='withdrawals'){const withdrawForm=root.querySelector('form[data-form="withdraw"]');updateWithdrawalFields(withdrawForm);updateWithdrawalPreview(withdrawForm);}
 if(view==='withdrawals')updatePayoutAccountFields(root.querySelector('form[data-form="payout-account"]'));
 if(state.me?.user.role==='member'&&view!=='overview'){
  sharedNoticeRead('/api/shop/orders/alerts').then(r=>{if(current())syncShopNavBadge('shop-orders',r);}).catch(()=>{});
  sharedNoticeRead('/api/shop/alerts').then(r=>{if(current())syncShopNavBadge('shop',r);}).catch(()=>{});
 }
}
function syncShopNavBadge(view,r){
 if(!r)return;
 document.querySelectorAll('[data-go="'+view+'"]').forEach(btn=>{
  const old=btn.querySelector('.shop-nav-badge'),value=r.unread?String(r.unread):'';
  if(old&&old.textContent===value)return;
  if(!value){old?.remove();return;}
  const span=old||document.createElement('span');span.className='shop-nav-badge';span.textContent=value;
  if(!old)btn.appendChild(span);
 });
}
async function page(view){
 switch(view){
 case 'overview':return overview();case 'tasks':return tasks();case 'race':return racePage();case 'race-link':return raceLinkPage();case 'race-app':return raceComingSoon('app');case 'race-shopping':return raceComingSoon('shopping');case 'shop':return shopPage({api,esc,dt,heading,state});case 'shop-orders':return shopOrdersPage({api,esc,heading,fmt,dt,state});case 'referrals':return referrals();
 case 'benefits':return benefits();case 'withdrawals':return memberPayoutPage();case 'history':return history();case 'member-rules':return memberRulesPage();case 'profile':return profile();
 case 'admin-overview':return adminOverview();case 'admin-tasks':return adminTasks();case 'admin-sources':return adminSources();case 'admin-shop':return adminShopPage({api,esc,dt,field,select,heading,state});case 'admin-shop-orders':return adminShopOrdersPage({api,esc,heading,fmt,dt});case 'admin-users':return adminUsers();
 case 'admin-reviews':return adminReviews();case 'admin-reward-audit':return adminRewardAudit();case 'admin-withdrawals':case 'admin-cards':return adminPayoutPage();
 case 'admin-security':return adminSecurity();case 'admin-operations':return adminOperations();case 'admin-rules':return adminRulesPage();case 'admin-settings':return adminSettings();
 default:return empty('Trang chưa được cấu hình');
 }
}
function memberOverviewMarkup(m,stats,meta){
 const balance=Math.max(0,Number(m.balance)||0),min=Number(stats.min_withdraw_lua??meta.min_withdraw_lua)||0;
 const missing=Math.max(0,min-balance),progress=min>0?Math.min(100,Math.floor(balance/min*100)):0;
 const days=stats.days||[],total=days.reduce((n,d)=>n+Number(d.lua||0),0),peak=Math.max(1,...days.map(d=>Number(d.lua)||0));
 const first=Number(days[0]?.lua||0),last=Number(days[days.length-1]?.lua||0);
 const change=first>0?((last-first)/first*100):last===0?0:null;
 const growth=change===null?'—':(change>0?'+':'')+change.toFixed(1)+'%';
 const statusLabels={approved:'Đã hoàn thành',pending:'Đang chờ duyệt',rejected:'Bị từ chối',in_progress:'Đang thực hiện'};
 const stat=(label,value,caption,symbol,tone='')=>`<article class="member-overview-stat ${tone}"><i aria-hidden="true">${symbol}</i><div><span>${esc(label)}</span><strong>${fmt(value)}</strong><small class="tl-stat-detail">${esc(caption)}</small></div></article>`;
 return `<section class="member-overview">
 <article class="member-overview-wallet"><span>▣ Số dư khả dụng</span><h2>${fmt(balance)} <span class="tl-lua-unit">🌾 Lúa</span></h2><p>Sẵn sàng cho nhiệm vụ tiếp theo</p><div class="member-overview-buttons"><button type="button" class="btn" data-go="withdrawals">Rút tiền ↗</button><button type="button" class="btn alt" data-go="tasks">Xem nhiệm vụ →</button></div></article>
 <article class="member-overview-panel member-overview-goal"><span>◎ Còn thiếu để rút</span><h2>${min?fmt(missing)+' <span class="tl-lua-unit">Lúa</span>':'—'}</h2>${min?`<div class="member-overview-progress" role="progressbar" aria-label="Tiến độ rút tiền" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><i style="width:${progress}%"></i></div><small>${fmt(balance)} Lúa / ${fmt(min)} Lúa (${progress}%)</small>`:'<small>Chưa thiết lập tỷ giá</small>'}</article>
 <div class="member-overview-stats">
 ${stat('Tổng đã thực hiện',stats.total,'Tổng số lượt đã gửi và đang thực hiện','◎')}
 ${stat('Đã hoàn thành',stats.approved,'Nhiệm vụ đã được duyệt','✓','success')}
 ${stat('Đang chờ duyệt',stats.pending,'Chờ Admin xác minh','◷','pending')}
 ${stat('Đang thực hiện',stats.in_progress,'Phiên chưa hoàn tất còn hiệu lực','◷','active')}
 </div>
 <article class="member-overview-panel member-overview-income"><header><i aria-hidden="true">▣</i><div><h3>Thu nhập 7 ngày gần nhất</h3><p>Theo dõi số Lúa kiếm được mỗi ngày</p></div></header><span class="member-overview-period">7 ngày</span>
 <div class="member-overview-income-stats"><div><span>Tổng thu nhập</span><strong>${fmt(total)} <span class="tl-lua-unit">Lúa</span></strong><small>Trong 7 ngày</small></div><div><span>Trung bình / ngày</span><strong class="active">${fmt(Math.round(total/7))} <span class="tl-lua-unit">Lúa</span></strong><small>Mức trung bình</small></div><div><span>Tăng trưởng</span><strong class="${change===null?'':change<0?'negative':'success'}">${growth}</strong><small>${change===null?'Không có thu nhập ngày đầu kỳ':'So với đầu kỳ'}</small></div></div>
 <div class="member-overview-chart" aria-label="Thu nhập theo ngày, giờ Việt Nam">${days.map(d=>{const day=new Date(d.day+'T00:00:00Z');const labels=['CN','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];return `<div class="member-overview-day"><strong>${fmt(d.lua)} Lúa</strong><div class="member-overview-bar-track"><i style="height:${Math.max(0,Math.min(100,Number(d.lua||0)/peak*100))}%"></i></div><b>${labels[day.getUTCDay()]}</b><small>${esc(d.day.slice(8,10)+'-'+d.day.slice(5,7))}</small></div>`;}).join('')}</div></article>
 <article class="member-overview-panel member-overview-recent"><h3>Nhiệm vụ gần đây</h3><p>5 nhiệm vụ gần nhất của bạn</p><button class="member-overview-link" type="button" data-go="history">Xem lịch sử ↗</button>
 ${(stats.recent||[]).length?(stats.recent||[]).map(r=>`<div class="member-overview-recent-row"><i aria-hidden="true">${r.category==='link'?'🔗':'▤'}</i><div><strong>${esc(r.title)}</strong><small>${esc(statusLabels[r.status]||r.status)} · ${esc(dt(r.created_at))}</small><span class="member-overview-status ${esc(r.status)}">◷ ${esc(statusLabels[r.status]||r.status)}</span></div></div>`).join(''):'<p>Chưa có nhiệm vụ gần đây.</p>'}</article>
 </section>`;
}
async function overview(){
 const m=state.me,sequence=navigationSequence;
 const [stats,shoppingAlerts,orderAlerts]=await Promise.all([api('/api/member-overview'),sharedNoticeRead('/api/shop/alerts').catch(()=>null),sharedNoticeRead('/api/shop/orders/alerts').catch(()=>null)]);
 if(state.me?.user?.id===m.user.id&&state.view==='overview'&&sequence===navigationSequence){
  syncShopNavBadge('shop',shoppingAlerts);syncShopNavBadge('shop-orders',orderAlerts);
  state.communityNotice=stats.announcement_popup||null;
  if(typeof stats.announcement==='string')state.meta.announcement=stats.announcement;
 }
 return `
 ${orderAlerts?.unread?`<div class="shop-notice shop-notice-ready" role="status"><span class="shop-notice-emoji">📦</span><div><strong>${orderAlerts.unread} đơn mua sắm vừa cập nhật!</strong><p>Kiểm tra trạng thái và lịch sử nhận Lúa trong Đơn hàng & Lúa.</p></div><button type="button" class="btn sm" data-go="shop-orders">Xem đơn →</button></div>`:''}
 ${shoppingAlerts?.unread?`<div class="shop-notice shop-notice-ready" role="status"><span class="shop-notice-emoji">🎉</span><div><strong>Bạn có ${shoppingAlerts.unread} yêu cầu mua sắm đã cập nhật!</strong><p>Xem lịch sử yêu cầu và vào trang trưng bày TikTok.</p></div><button type="button" class="btn sm" data-go="shop">Xem yêu cầu →</button></div>`:''}

 ${stats.telegram_group_url&&/^https:\/\/t\.me\/(?:\+[A-Za-z0-9_-]{5,200}|joinchat\/[A-Za-z0-9_-]{5,200}|[A-Za-z][A-Za-z0-9_]{3,31})$/.test(stats.telegram_group_url)?`<section class="card section" style="margin:0 0 8px;padding:8px 10px;display:flex;align-items:center;gap:8px"><div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0"><span aria-hidden="true" style="display:grid;place-items:center;flex:0 0 32px;height:32px;border-radius:50%;background:#229ED9;color:#fff"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M21.5 3.4 18.3 20c-.2 1.1-.8 1.3-1.7.8l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.3L5.8 13.3.9 11.8c-1.1-.3-1.1-1.1.2-1.6L20.2 2.8c.9-.3 1.6.2 1.3.6Z"/></svg></span><div style="min-width:0;border-left:1px solid #dce6dc;padding-left:8px"><strong style="display:block;font-size:12px;line-height:1.3">Cộng đồng Trạm Có Lúa</strong><p class="small muted" style="margin:2px 0 0;font-size:10px;line-height:1.3">Thông báo • Hỗ trợ • Trao đổi</p></div></div><a class="btn" style="display:flex;align-items:center;justify-content:center;flex:0 0 auto;width:auto;background:#fff;color:#176c50;border:1px solid #176c50;border-radius:999px;margin:0;min-height:36px;padding:5px 10px;font-size:12px;white-space:nowrap;text-decoration:none" href="${esc(stats.telegram_group_url)}" target="_blank" rel="noopener noreferrer" aria-label="Tham gia nhóm Telegram">Tham gia →</a></section>`:''}
 ${memberOverviewMarkup(m,stats,state.meta)}`;
}

const isIPv4 = ip => {
 const parts=String(ip||'').split('.');
 return parts.length===4&&parts.every(p=>/^\d{1,3}$/.test(p)&&Number(p)<=255);
};
const compactIP = ip => {
 const value=String(ip||'');
 if(!value)return 'Chưa xác định';
 if(!value.includes(':')||value.length<26)return value;
 const parts=value.split(':').filter(Boolean);
 return parts.slice(0,3).join(':')+'…'+(parts[parts.length-1]||'');
};
// Chỉ lấy IPv4 khi người dùng tự dán; tuyệt đối không thay đổi IP tin cậy trên máy chủ.
function parsePastedIPv4(raw){
 const text=String(raw||'').trim();
 let value=text;
 if(text.startsWith('{')){
  try{value=String(JSON.parse(text)?.ip||'').trim();}catch{value='';}
 }
 return isIPv4(value)?value:'';
}
function showPastedIPv4(){
 const input=document.getElementById('taskIPv4ManualInput');
 const ipv4=parsePastedIPv4(input?.value);
 if(!ipv4){toast('IPv4 không hợp lệ. Vui lòng kiểm tra lại.',true);return;}
 const el=document.getElementById('taskDisplayIP');
 const label=document.getElementById('taskIPLabel');
 if(!el||!label)return;
 el.textContent=ipv4;
 label.textContent='IPv4 tự nhập • chưa được website xác minh';
 const note=document.getElementById('taskIPv4Help');
 if(note)note.textContent='';
 const existing=document.getElementById('taskCopyIPv4');
 const copy=existing||document.createElement('button');
 if(!existing){
  copy.id='taskCopyIPv4';copy.type='button';copy.className='task-ip-btn';
  copy.dataset.action='copy-ip';
  document.querySelector('.task-ip-tools')?.append(copy);
 }
 copy.dataset.value=ipv4;copy.textContent='Sao chép IPv4';
 toast('Đã hiển thị IPv4 bạn cung cấp. Chưa được hệ thống xác minh.');
}
// Chỉ hiển thị IP thật, không sinh IPv4 ảo từ IPv6.
// observed là kết quả do trình duyệt tự gửi về từ dịch vụ IPv4 bên ngoài;
// có thể bị sửa nên không được dùng riêng nó để kết luận gian lận.
const adminIP = (ip,observed=null) => {
 const value=String(ip||'').trim();
 const raw=`<div><code class="risk-ip-full">${esc(value||'—')}</code>${value?` <button type="button" class="risk-ip-copy" data-action="copy-ip" data-value="${esc(value)}">Sao chép</button>`:''}</div>`;
 if(!observed?.observed_ipv4||!isIPv4(observed.observed_ipv4))return raw;
 const label=observed.observed_ipv4===value?'IPv4 được Cloudflare xác nhận':'IPv4 do trình duyệt báo qua dịch vụ kiểm tra (chưa xác minh)';
 return `<div class="risk-ip-short">
  <div class="risk-ip-identity"><span class="risk-ip-label">${esc(label)}</span><code class="risk-ip-code">${esc(observed.observed_ipv4)}</code></div>
  <div class="risk-ip-network">IP Cloudflare ghi nhận: ${raw}</div>
 </div>`;
};

function taskPaymentCard(d){
 const payments=d.recent_payments|| (d.latest_payment?[d.latest_payment]:[]);
 const signature=paidAnnouncementSignature(payments);
 const payment=payments.length?paymentSlides(payments)
  :'<strong>↗ THÔNG BÁO THANH TOÁN</strong><p>Chưa có khoản rút nào được Admin xác nhận đã chuyển.</p><small>Không sử dụng giao dịch minh họa.</small>';
 return `<section class="card task-payment ${payments.length>1?'has-paid-rotation':''}" id="paid-rotation" data-active="0" data-signature="${esc(signature)}" aria-label="Các giao dịch đã thanh toán">
    <div class="paid-rotation-slides">${payment}</div>
  </section>`;
}
function taskSecurityNotice(d,language){
 const vi=d.task_security_notice_vi||'Quota chặn theo mã thiết bị và địa chỉ IP - đổi IP/VPN/4G không giúp vượt giới hạn.';
 const hmn=d.task_security_notice_hmn||'Qhov txwv raug xyuas raws tus lej cim browser thiab IP - hloov IP/VPN/4G tsis pab hla qhov txwv.';
 return `<span data-task-notice-language="vi" lang="vi" ${language==='hmn'?'hidden':''}>${esc(vi)}</span><span data-task-notice-language="hmn" lang="hmn" ${language==='hmn'?'':'hidden'}>${esc(hmn)}</span>`;
}
function taskWeekLabel(day){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||''));
 return m?'Từ '+Number(m[3])+'/'+Number(m[2])+'/'+m[1]:'—';
}
function taskResetText(at,resetAt){
 if(!Number.isFinite(at)||!Number.isFinite(resetAt))return '--:--:--';
 const seconds=Math.max(0,Math.ceil((resetAt-at)/1000));
 const h=String(Math.floor(seconds/3600)).padStart(2,'0'),m=String(Math.floor(seconds%3600/60)).padStart(2,'0'),s=String(seconds%60).padStart(2,'0');
 return h+':'+m+':'+s;
}
function taskDashboardCard(d,quotas={}){
 return `<div class="task-dashboard">
  <div class="task-stats">
    <div class="card task-stat"><span>🌾 LÚA HÔM NAY</span><strong id="taskTodayLua">+${fmt(d.today_lua)} Lúa</strong></div>
    <div class="card task-stat"><span>☑ TỔNG LÚA VƯỢT LINK</span><strong id="taskLinkLua">${fmt(d.link_lua)} Lúa</strong></div>
    <div class="card task-stat task-stat-week"><span>✓ NHIỆM VỤ ĐÃ GỬI</span><strong id="taskSubmittedWeek">${d.submitted_week==null?'—':fmt(d.submitted_week)+' lượt'}</strong><small id="taskWeekStart">${esc(taskWeekLabel(d.week_start))}</small></div>
    <div class="card task-stat"><span>↻ ĐỔI NGÀY SAU</span><strong id="taskResetCountdown" data-server-now="${Number(d.server_now)||Date.now()}" data-reset-at="${Number(d.next_reset_at)}">${taskResetText(Number(d.server_now)||Date.now(),Number(d.next_reset_at))}</strong></div>
  </div>
  <section class="card task-device-card task-security-compact" aria-label="Bảo vệ chống gian lận">
   <h3 class="task-security-title">🛡️ Bảo vệ chống gian lận</h3>
   <div class="task-security-ip"><span>IP hiện tại:</span> <strong id="taskDisplayIP">${esc(compactIP(d.ip))}</strong></div>
   <p class="task-security-policy" role="note" data-rules-content>🛡️ ${taskSecurityNotice(d,window.TramI18n?.getLanguage())}</p>
   <div class="task-security-id"><span>${d.device_registered===false?'📱 Chưa xác minh thiết bị:':'📱 Đã định danh thiết bị:'}</span> <code>${esc(d.device_registered===false?'Chưa có mã ổn định':maskDeviceCode(d.device_code))}</code></div>
   <div class="task-security-quotas"><span>Hạn mức nhiệm vụ được đặt lại lúc 00:00 (giờ Việt Nam).</span></div>
   <details class="task-security-details"><summary>Thông tin IP</summary>
    <span class="task-ip-type" id="taskIPLabel">${isIPv4(d.ip)?'IPv4 công khai':String(d.ip||'').includes(':')?'IPv6 công khai':'Chưa xác định IP'}</span>
    <div class="task-ip-tools">
     ${String(d.ip||'').includes(':')?'<button class="task-ip-btn" type="button" data-action="check-ipv4">Kiểm tra IPv4</button>':''}
     <button class="task-ip-btn" type="button" data-action="copy-ip" data-value="${esc(d.ip)}">Sao chép IP kết nối</button>
    </div>
    <div class="task-security-full-ip">IP kết nối: <code>${esc(d.ip)}</code></div>
   </details>
  </section>
 </div>`;
}


// Dữ liệu IPv4 dùng để HIỂN THỊ, không dùng để xét thưởng hoặc chống gian lận.
// Trình duyệt có thể chặn request từ website dù URL mở trực tiếp vẫn hoạt động.
const PUBLIC_IPV4_PROVIDERS=[
 {label:'ipify',json:'https://api.ipify.org?format=json',jsonp:'https://api.ipify.org?format=jsonp&callback=tramLuaIPv4'},
 {label:'SeeIP',json:'https://ipv4.seeip.org/jsonip',jsonp:'https://ipv4.seeip.org/jsonip?callback=tramLuaIPv4'}
];
async function ipv4FromFetch(provider){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6500);
 try{
  const response=await fetch(provider.json,{
   mode:'cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
   signal:controller.signal
  });
  if(!response.ok)throw new Error('HTTP '+response.status);
  const obj=await response.json(),ip=String(obj?.ip||'');
  if(!isIPv4(ip))throw new Error('Phản hồi không phải IPv4');
  return ip;
 }catch(error){
  throw new Error(provider.label+' (fetch): '+(error?.name||'Error')+': '+String(error?.message||'Không rõ lỗi').slice(0,130));
 }finally{clearTimeout(timeout);}
}
// JSONP chạy trong iframe sandbox với opaque origin, không truy cập phiên đăng nhập.
function ipv4FromJSONP(provider){
 return new Promise((resolve,reject)=>{
  const token=secureBrowserUUID(),frame=document.createElement('iframe');
  frame.setAttribute('sandbox','allow-scripts');
  frame.setAttribute('title','Kiểm tra IPv4');
  frame.style.cssText='position:absolute;width:0;height:0;border:0;opacity:0;pointer-events:none';
  let settled=false;
  const complete=(ip,reason)=>{
   if(settled)return;
   settled=true;window.removeEventListener('message',receive);
   clearTimeout(timer);frame.remove();
   if(isIPv4(ip))resolve(ip);
   else reject(new Error(provider.label+' (JSONP): '+(reason||'Không nhận được IPv4')));
  };
  const receive=e=>{
   if(e.source!==frame.contentWindow||e.data?.kind!=='tram-lua-v4'||e.data?.token!==token)return;
   complete(String(e.data.ip||''),String(e.data.reason||'').slice(0,130));
  };
  const timer=setTimeout(()=>complete('','Hết thời gian nhận callback (7,5 giây)'),7500);
  window.addEventListener('message',receive);
  // Tạo script bằng DOM bên trong iframe: tránh lỗi escape dấu nháy trong HTML onerror.
  const scriptSource='function tramLuaIPv4(d){parent.postMessage({kind:"tram-lua-v4",token:'+JSON.stringify(token)+',ip:d&&d.ip},"*");}'
   +'var ext=document.createElement("script");'
   +'ext.src='+JSON.stringify(provider.jsonp)+';'
   +'ext.onerror=function(){parent.postMessage({kind:"tram-lua-v4",token:'+JSON.stringify(token)+',reason:"Không tải được script JSONP"},"*");};'
   +'document.head.appendChild(ext);';
  frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><script>'+scriptSource+'</scr'+'ipt></head><body></body></html>';
  document.body.appendChild(frame);
 });
}
// First successful provider, including browsers without Promise.any.
function firstSuccessfulIPv4(promises){
 return new Promise((resolve,reject)=>{
  const errors=[];let remaining=promises.length;
  const fail=()=>{const error=new Error('Không có phản hồi IPv4 hợp lệ.');error.errors=errors;reject(error);};
  if(!remaining){fail();return;}
  promises.forEach(p=>Promise.resolve(p).then(resolve,error=>{errors.push(error);if(--remaining===0)fail();}));
 });
}
async function resolvePublicIPv4(){
 const reasons=[];
 try{return await firstSuccessfulIPv4(PUBLIC_IPV4_PROVIDERS.map(p=>ipv4FromFetch(p)));}
 catch(error){reasons.push(...(error?.errors||[error]).map(e=>String(e?.message||e).slice(0,200)));}
 try{return await firstSuccessfulIPv4(PUBLIC_IPV4_PROVIDERS.map(p=>ipv4FromJSONP(p)));}
 catch(error){reasons.push(...(error?.errors||[error]).map(e=>String(e?.message||e).slice(0,200)));}
 const failure=new Error('Không tìm được IPv4 trong trình duyệt.');
 failure.details=reasons;
 throw failure;
}

// Ghi nhận IPv4 tự động cho thành viên có kết nối IPv6, không yêu cầu
// khách phải mở riêng trang Nhiệm vụ. Không áp dụng cho Admin.
// Dữ liệu do trình duyệt báo chỉ dùng để tham khảo, không làm căn cứ khóa.
const IPV4_AUTO_STORAGE_KEY='tram-lua-ipv4-autocheck-v1';
let ipv4ProbePromise=null, ipv4AutoPromise=null;
function sharedPublicIPv4Probe(){
 if(!ipv4ProbePromise){
  ipv4ProbePromise=resolvePublicIPv4().finally(()=>{ipv4ProbePromise=null;});
 }
 return ipv4ProbePromise;
}
async function captureMemberIPv4(){
 const me=state.me;
 if(me?.user?.role!=='member'||!String(me.ip||'').includes(':'))return;
 if(ipv4AutoPromise)return ipv4AutoPromise;
 const key=String(me.user.id)+'|'+String(me.ip);
 let cached=null;
 try{cached=JSON.parse(sessionStorage.getItem(IPV4_AUTO_STORAGE_KEY)||'null');}catch{}
 if(cached?.key===key&&Number.isFinite(cached.at)){
  const age=Date.now()-cached.at;
  if(age>=0&&age<(cached.ok?6*60*60*1000:5*60*1000))return;
 }
 ipv4AutoPromise=(async()=>{
  let success=false;
  try{
   const ipv4=await sharedPublicIPv4Probe();
   await api('/api/me/ipv4-report','POST',{ip:ipv4});
   success=true;
  }catch{
   // IPv4 không khả dụng trên mọi mạng. Cloudflare vẫn ghi IP kết nối thật.
  }finally{
   try{sessionStorage.setItem(IPV4_AUTO_STORAGE_KEY,JSON.stringify({
    key,at:Date.now(),ok:success
   }));}catch{}
  }
 })().finally(()=>{ipv4AutoPromise=null;});
 return ipv4AutoPromise;
}

function updateIPv4Diagnostics(details){
 const container=document.getElementById('taskIPv4Diagnostics');
 const output=document.getElementById('taskIPv4DebugInfo');
 if(!container||!output)return;
 const lines=Array.isArray(details)?details:[];
 container.hidden=lines.length===0;
 output.textContent=lines.join('\n');
}

async function detectPublicIPv4(button,silent=false){
 if(!button?.isConnected||button.disabled)return;
 if(!document.getElementById('taskDisplayIP'))return;
 button.disabled=true;
 button.textContent='Đang tìm IPv4…';
 try{
  const ip=await sharedPublicIPv4Probe();
  const currentIP=document.getElementById('taskDisplayIP');
  const label=document.getElementById('taskIPLabel');
  if(!button.isConnected||!currentIP||!label||state.view!=='tasks')return;
  currentIP.textContent=ip;
  label.textContent='IPv4 công khai';
  updateIPv4Diagnostics([]);
  const note=document.getElementById('taskIPv4Help');
  if(note)note.textContent='';
  button.textContent='Kiểm tra lại IPv4';
  let copy=document.getElementById('taskCopyIPv4');
  if(!copy){
   copy=document.createElement('button');
   copy.id='taskCopyIPv4';copy.type='button';copy.className='task-ip-btn';
   copy.dataset.action='copy-ip';
   button.parentNode?.insertBefore(copy,button.nextSibling);
  }
  copy.dataset.value=ip;
  copy.textContent='Sao chép IPv4';
  // Ghi lại kết quả dịch vụ IPv4 trong khu vực Admin, nhưng không coi
  // đây là IP đã được Cloudflare xác minh khi kết nối chính dùng IPv6.
  api('/api/me/ipv4-report','POST',{ip}).catch(()=>{});
  if(!silent)toast('Đã nhận diện IPv4 công khai.');
 }catch(error){
  if(button.isConnected&&state.view==='tasks'){
   updateIPv4Diagnostics(error?.details||[String(error?.message||'Không rõ lỗi')]);
   const label=document.getElementById('taskIPLabel');
   if(label)label.textContent='IPv6 • chưa đọc được IPv4 trong trang web';
   const note=document.getElementById('taskIPv4Help');
   if(note)note.textContent='';
   if(!silent)toast('Không tìm được IPv4. IP kết nối vẫn được ghi nhận.',true);
  }
 }finally{
  if(button.isConnected){
   button.disabled=false;
   if(button.textContent==='Đang tìm IPv4…')button.textContent='Thử lại IPv4';
  }
 }
}

function startTaskResetTimer(){
 const el=document.getElementById('taskResetCountdown');
 if(!el||el.dataset.running==='1')return;
 el.dataset.running='1';
 const root=el.closest('.task-stats'),userId=state.me?.user?.id;
 let offset=Number(el.dataset.serverNow)-Date.now(),nextReset=Number(el.dataset.resetAt),pending=false,retryAt=0;
 const active=()=>el.isConnected&&state.me?.user?.id===userId&&state.view==='tasks';
 const update=()=>{
  if(!active()||document.hidden)return;
  const at=Date.now()+offset;
  const text=taskResetText(at,nextReset);if(el.textContent!==text)el.textContent=text;
  if(at<nextReset||!Number.isFinite(nextReset)||pending||Date.now()<retryAt||document.hidden)return;
  pending=true;retryAt=Date.now()+60000;
  // Never reset wallet/quotas or navigate away from an active task.
  api('/api/task-dashboard').then(d=>{
   if(!active())return;
   offset=Number(d.server_now)-Date.now();nextReset=Number(d.next_reset_at);
   el.textContent=taskResetText(Date.now()+offset,nextReset);
   const set=(id,value)=>{const node=root.querySelector('#'+id);if(node)node.textContent=value;};
   set('taskTodayLua','+'+fmt(d.today_lua)+' Lúa');
   set('taskLinkLua',fmt(d.link_lua)+' Lúa');
   set('taskSubmittedWeek',fmt(d.submitted_week)+' lượt');
   set('taskWeekStart',taskWeekLabel(d.week_start));
  }).catch(()=>{}).finally(()=>{pending=false;});
 };
 update();
 const timer=setInterval(()=>{if(el.isConnected)update();else clearInterval(timer);},1000);
}
// Cooldown seconds are painted locally. Only an expired, provider-reported
// cooldown triggers a fresh catalog read; zero seconds never grants a task.
let stopPartnerCooldown=null;
function stopPartnerCooldownTimer(){stopPartnerCooldown?.();stopPartnerCooldown=null;}
function startPartnerCooldownTimer(root,current){
 stopPartnerCooldownTimer();
 if(state.taskFilter!=='link'||!root.querySelector('[data-partner-cooldown]'))return;
 let stopped=false,busy=false,lastRequest=-Infinity,failures=0;
 const active=()=>!stopped&&current()&&state.view==='tasks'&&state.taskFilter==='link'&&state.me?.user?.role==='member';
 const stop=()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
 async function tick(){
  if(!active()){stop();return;}
  if(document.hidden)return;
  const nodes=[...root.querySelectorAll('[data-partner-cooldown]')];
  if(!nodes.length){stop();return;}
  const at=Date.now();
  let expired=false;
  for(const node of nodes){
   const seconds=Math.max(0,Math.ceil((Number(node.dataset.partnerCooldown)-at)/1000));
   const text=seconds?'Vui lòng đợi '+fmt(seconds)+' giây':'Đang kiểm tra lượt…';
   if(node.textContent!==text)node.textContent=text;
   if(!seconds)expired=true;
  }
  if(!expired||busy||at-lastRequest<Math.min(60000,10000*2**failures))return;
  busy=true;lastRequest=at;
  try{
   const result=await api('/api/pubcrypto/list');
   if(!active())return;
   if(!result||typeof result.enabled!=='boolean'||result.enabled&&!Array.isArray(result.tasks))throw Error('Invalid catalog');
   failures=0;
   const fresh=new Map((result.enabled?result.tasks:[]).map(t=>{const card=partnerLinkCard(t);return [card.id,card];}));
   const replacements=new Map();
   for(const el of root.querySelectorAll('[data-partner-task]')){
    const id=el.dataset.partnerTask,old=state.memberTasks.find(t=>t.partner_link&&t.id===id);
    if(!old)continue;
    // If disabled or absent, keep the existing card locked, never grant access.
    const next=fresh.get(id)||{...old,partner_remaining:null,partner_cooldown:0,partner_cooldown_until:0,link_blocked:'partner_unavailable'};
    replacements.set(id,next);
    el.outerHTML=renderMemberTaskCard(next);
   }
   state.memberTasks=state.memberTasks.map(t=>t.partner_link&&replacements.has(t.id)?replacements.get(t.id):t);
   const countNode=root.querySelector('#linkAvailableTaskCount');
   if(countNode)countNode.textContent=availableLinkTaskLabel(state.memberTasks);
   if(!root.querySelector('[data-partner-cooldown]'))stop();
  }catch{
   if(active()){
    failures++;
    for(const node of root.querySelectorAll('[data-partner-cooldown]')){
     node.textContent=failures<3?'Đang kiểm tra lượt…':'Chưa cập nhật được lượt. Vui lòng thử tải lại.';
    }
    if(failures>=3)stop(); // Bounded retry; never unlock without a fresh provider result.
   }
  }finally{busy=false;}
 }
 const timer=setInterval(tick,1000);
 stopPartnerCooldown=stop;
 document.addEventListener('visibilitychange',tick);
 tick();
}
function renderMemberTaskCard(t){
 const isLink=t.category==='link';
 const partner=isLink&&t.partner_link===true;
 const knownQuota=!partner||(Number.isSafeInteger(t.link_24h_limit)&&t.link_24h_limit>0&&Number.isSafeInteger(t.link_24h_count)&&t.link_24h_count>=0&&Number.isSafeInteger(t.partner_remaining)&&t.partner_remaining>=0&&t.link_24h_count+t.partner_remaining===t.link_24h_limit);
 const partnerExhausted=partner&&t.partner_remaining===0;
 const cooldownUntil=partner&&!partnerExhausted&&t.partner_cooldown>0&&Number.isFinite(t.partner_cooldown_until)?t.partner_cooldown_until:0;
 const exhausted=partnerExhausted||!partner&&t.link_blocked==='link_task_limit'&&!t.link_needs_confirmation&&!(t.coming_soon&&!t.is_active);
 const comingSoon=isLink&&Boolean(t.coming_soon)&&!t.is_active;
 const maxUses=partner&&knownQuota?t.link_24h_limit:isLink?Math.max(1,Math.min(20,Math.floor(Number(t.link_24h_limit)||1))):1;
 const count=isLink?Math.max(0,Math.floor(Number(t.link_24h_count)||0)):(t.my_status?1:0);
 const used=Math.min(maxUses,count);
 const left=Math.max(0,maxUses-used);
 const daily=(isLink&&maxUses>1)||t.repeat_policy==='daily';
 const name=t.category==='link'?'Link rút gọn':t.category==='video'?'Xem video':t.category==='app'?'Nhiệm vụ App':t.category==='gmail'?'Nhiệm vụ Gmail':'Nhiệm vụ';
 const symbol=t.category==='link'?'🔗':t.category==='video'?'🎬':t.category==='app'?'📱':t.category==='gmail'?'✉':'✨';
 const timing=t.category==='video'?Math.max(5,Number(t.min_seconds)||5)+' giây tối thiểu':
   t.category==='link'?'Thực hiện qua liên kết':'Theo hướng dẫn';
 // Move only a standalone duration supplied by Admin, never invent a timer
 // or discard a longer description containing other instructions.
 const description=t.description||'Làm theo hướng dẫn của quản trị viên.';
 const duration=isLink&&typeof description==='string'&&/^\s*\d{1,5}\s*(?:s|giây)\s*$/i.test(description)?description.trim():'';
 const linkIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4l-2.3 2.3M14 11a4.5 4.5 0 0 0-6.4 0l-4 4a4.5 4.5 0 0 0 6.4 6.4l2.3-2.3"/></svg>';
 const clockIcon='<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M8 4v4l2.5 1.5"/></svg>';
 const chips=`<div class="task-card-modern-chips">
     <span class="task-card-modern-timing">${isLink?'':'◷ '}${esc(timing)}</span>
     ${duration?`<span class="task-card-modern-clock">${clockIcon} ${esc(duration)}</span>`:''}
     <span class="task-card-modern-reward">🌾 +${fmt(t.reward)} Lúa${comingSoon?' · Dự kiến':''}</span>
    </div>`;
 const usedLabel=isLink&&maxUses>1?`${used}/${maxUses}`:null;
 const badge=knownQuota?(usedLabel||`${used}/${maxUses}`):String(t.partner_remaining??'—');
 const countText=exhausted?(knownQuota?`Đã sử dụng ${used}/${maxUses} lượt`:'Đã hết lượt'):partner?(t.partner_cooldown?'Vui lòng đợi '+fmt(t.partner_cooldown)+' giây':t.link_blocked?'Nhiệm vụ hiện không khả dụng':`Còn ${t.partner_remaining}${knownQuota?'/'+maxUses:''} lượt`):comingSoon?'Chưa mở – chờ xác nhận nguồn':t.link_needs_confirmation?'Đang chờ xác minh phép tính':
   t.link_blocked?'Nhiệm vụ hiện không khả dụng':
   t.my_status==='pending'?'Đã gửi, đang chờ Admin đối soát':
   t.my_status==='approved'?'Nhiệm vụ đã được duyệt':
   t.my_status==='rejected'?'Nhiệm vụ đã bị từ chối':
   daily?`Còn ${left}/${maxUses} lượt hôm nay`:
   `Còn ${left}/${maxUses} lượt cho nhiệm vụ này`;
 const progress=Number((used/maxUses*100).toFixed(2));
 const progressLocked=partner?partnerExhausted:!comingSoon&&Boolean(t.link_blocked&&!t.link_needs_confirmation);
 const progressWidth=progressLocked?100:progress;
 const gradientScale=progressWidth>0?Number((10000/progressWidth).toFixed(4)):100;
 const blockNote=exhausted?'Đã hết lượt.':partner?(t.partner_cooldown?'Chưa đến thời gian làm lượt tiếp theo.':''):comingSoon?'':t.link_needs_confirmation?'Hoàn tất xác minh lượt cũ trước khi làm lượt mới.':'';
 const button=comingSoon?
  `<button class="btn task-card-modern-action is-disabled is-coming-soon" type="button" disabled><span aria-hidden="true">◷</span> <span>Sắp mở</span></button>`:
  t.link_needs_confirmation?
  `<button class="btn task-card-modern-action" type="button" data-action="resume-link-confirmation" data-id="${esc(t.id)}">Tiếp tục xác minh</button>`:
  t.link_blocked?
  `<button class="btn task-card-modern-action is-disabled" type="button" disabled><span aria-hidden="true">🔒</span> Không khả dụng</button>`:
  partner&&!t.link_blocked?`<button class="btn task-card-modern-action" type="button" data-action="start-task" data-id="${esc(t.id)}"><span aria-hidden="true" class="task-card-modern-play">▶</span> Làm nhiệm vụ <span aria-hidden="true">›</span></button>`:
  t.my_status?
   `<div class="task-card-modern-completed">${chip(t.my_status)}<span>Trạng thái được cập nhật từ hệ thống.</span></div>`:
   `<button class="btn task-card-modern-action" type="button" data-action="start-task" data-id="${esc(t.id)}"><span aria-hidden="true" class="task-card-modern-play">▶</span> ${t.category==='app'?'Bắt đầu / Tiếp tục xác nhận':'Làm nhiệm vụ'} <span aria-hidden="true">›</span></button>`;
 return `<article class="card task-card task-card-modern${isLink?' task-card-link-premium':t.category==='gmail'?' task-card-gmail':''}"${partner?' data-partner-task="'+esc(t.id)+'"':''}>
  <div class="task-card-modern-head">
   <span class="task-card-modern-icon" aria-hidden="true">${t.category==='app'&&/^data:image\/(?:webp|jpeg|png);base64,/.test(t.app_logo||'')?`<img src="${esc(t.app_logo)}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:14px">`:isLink?linkIcon:symbol}</span>
   <div class="task-card-modern-identity">
    <span class="task-card-modern-type${partner?' task-card-offerwall-label':''}">${partner?'OFFERWALL':name}</span>
    <h3>${esc(t.title)}</h3>
    ${isLink?'':chips}
   </div>
   <div class="task-card-modern-count" aria-label="${knownQuota?`Đã làm ${used} trong ${maxUses} lượt`:t.partner_remaining===null?'Chưa xác định số lượt':`Còn ${t.partner_remaining} lượt`}"><strong>${badge}</strong><small>${knownQuota?'lượt':'lượt còn'}</small></div>
  </div>
  ${isLink?chips:''}
  ${duration||partner?'':`<p class="task-card-modern-description">${esc(description)}</p>`}
  ${t.category==='app'?`<div class="app-ref-code">Mã giới thiệu: <strong>${esc(t.app_referral_code||'—')}</strong> <button class="btn alt sm" data-action="copy" data-value="${esc(t.app_referral_code||'')}">Sao chép mã</button></div><p class="note">Đăng ký và nhập mã theo hướng dẫn, sau đó gửi xác nhận. Chỉ nhận Lúa khi Admin duyệt.</p>`:''}
  <div class="task-card-modern-bottom">
   <div class="task-card-modern-quota"><span class="task-card-modern-quota-icon" aria-hidden="true">◉</span><span${cooldownUntil?' data-partner-cooldown="'+cooldownUntil+'"':''}>${esc(countText)}</span></div>
   ${knownQuota?`<div class="task-card-modern-track${progressLocked?' is-unavailable':''}" role="progressbar" aria-label="Lượt đã thực hiện" aria-valuemin="0" aria-valuemax="${maxUses}" aria-valuenow="${used}"${progressLocked?` aria-valuetext="${used}/${maxUses} · Không khả dụng"`:''}><span style="width:${progressWidth}%;background-size:${gradientScale}% 100%"></span></div>`:''}
   ${blockNote?`<p class="task-link-blocked">⛔ ${esc(blockNote)}</p>`:''}
   ${button}
  </div>
 </article>`;
}
function partnerLinkCard(t){
 return {id:'pubcrypto:'+t.id,partner_id:t.id,partner_link:true,category:'link',title:t.name,reward:t.reward,
  description:'',review_mode:'manual',is_active:true,link_24h_limit:t.total,link_24h_count:t.used,
  partner_remaining:t.remaining,partner_cooldown:t.cooldown,partner_cooldown_until:Number.isSafeInteger(t.cooldown)&&t.cooldown>0?Date.now()+t.cooldown*1000:0,link_blocked:t.remaining===0?'partner_exhausted':t.cooldown>0?'partner_cooldown':t.available?'':'partner_unavailable'};
}
function compareMemberTasks(a,b){
 return Number(a.partner_link===true)-Number(b.partner_link===true)||(Number(b.reward)||0)-(Number(a.reward)||0);
}
// Count task types, not remaining attempts; only cards offering a new start.
function availableLinkTaskLabel(tasks){
 const count=tasks.filter(t=>t.category==='link'&&!(t.coming_soon&&!t.is_active)&&!t.link_needs_confirmation&&!t.link_blocked&&(t.partner_link===true||!t.my_status)).length;
 return fmt(count)+' nhiệm vụ có sẵn';
}
async function tasks(){
 if(state.taskFilter==='gmail')return gmailTasksPage();
 const isLinkView=state.taskFilter==='link';
 const [data,stats,partner]=await Promise.all([api('/api/tasks'),isLinkView?api('/api/task-dashboard'):Promise.resolve(null),isLinkView?api('/api/pubcrypto/list').catch(()=>null):Promise.resolve(null)]);
 const partnerTasks=isLinkView&&partner?.enabled?partner.tasks.map(partnerLinkCard):[];
 state.memberTasks=[...data.tasks,...partnerTasks];
 const shownTasks=data.tasks.filter(t=>['app','link','gmail'].includes(t.category)&&t.category===state.taskFilter)
  .concat(partnerTasks)
  .sort(compareMemberTasks);

 if(String(stats?.ip||'').includes(':'))setTimeout(()=>{const button=document.querySelector('.task-ip-btn[data-action="check-ipv4"]');if(button&&state.view==='tasks')detectPublicIPv4(button,true);},0);
 return `${heading('Nhiệm vụ','Thông tin thanh toán, Lúa và an toàn lấy trực tiếp từ hệ thống.')}
 ${isLinkView?taskDashboardCard(stats,data):''}
 ${isLinkView&&!partner&&state.meta?.pubcrypto_enabled?'<p class="note">Một số nhiệm vụ từ đối tác chưa tải được. Hãy thử lại sau.</p>':''}
 <div class="task-card-modern-section-head"><h3>Khám phá nhiệm vụ</h3><span>🌾 Tích Lúa mỗi ngày</span></div>
 ${isLinkView?`<div class="task-available-count"><span class="task-available-dot" aria-hidden="true"></span><span id="linkAvailableTaskCount" role="status">${esc(availableLinkTaskLabel(shownTasks))}</span></div>`:''}
 ${shownTasks.length?`<div class="grid task-card-modern-grid">${shownTasks.map(renderMemberTaskCard).join('')}</div>`:empty('Hiện chưa có nhiệm vụ','Admin cần tạo và bật nhiệm vụ thật. Website không tự thêm nhiệm vụ hoặc số Lúa giả.')}
 `;
}
// Legacy saved race menu opens the Link ranking directly.
async function racePage(){return raceLinkPage();}
async function raceLinkPage(){
 const race=await api('/api/link-race');
 return race.enabled?memberRaceCard(race,{esc,fmt}):'<p class="note">Đua Top Link chưa mở.</p>';
}
async function raceComingSoon(key){
 const catalog=await api('/api/link-race?catalog=1');
 return catalog[key]?'<section class="card"><h3>'+esc(key==='app'?'Đua Top App':'Đua Top Mua Sắm')+'</h3><p class="note">Chưa mở</p></section>':'<p class="note">Chưa có sự kiện Đua Top.</p>';
}
async function referrals(){
 const r=await api('/api/referrals'),link=location.origin+'/?ref='+encodeURIComponent(r.referral_code);
 return `${heading('Tuyển Ref','Mời người khác đăng ký. Thưởng giới thiệu được tính sau khi họ hoàn thành nhiệm vụ hợp lệ.')}
 <div class="grid two"><section class="card"><h3>Mã giới thiệu riêng</h3><div class="metric">${esc(r.referral_code)}</div><p>Dùng liên kết này để giới thiệu thành viên mới:</p><div class="field-output">${esc(link)}</div><div class="section"><button class="btn" data-action="copy" data-value="${esc(link)}">Sao chép liên kết</button></div>
 <p class="note">Mức thưởng Ref hiện tại: ${fmt(state.meta.referral_reward)} Lúa/người đủ điều kiện. Một người chỉ tạo một khoản thưởng Ref.</p></section>
 <section class="card"><h3>Thành viên đã giới thiệu</h3><div class="metric">${r.referrals.length}</div><div class="separator"></div>${r.referrals.length?r.referrals.slice(0,12).map(x=>`<p>☘ ${esc(x.name)} <span class="muted small">• ${dt(x.created_at)}</span></p>`).join(''):'<p>Chưa có ai đăng ký qua liên kết của bạn.</p>'}</section></div>`;
}
async function benefits(){
 const c=await api('/api/checkin');
 return `${heading('Phúc lợi thành viên','Điểm danh mỗi ngày, tích thêm Lúa.')}
 <section class="card daily-checkin-card"><span class="eyebrow">QUÀ MỖI NGÀY</span><h3>☀️ Điểm danh hôm nay</h3><div class="metric">+${fmt(state.meta.checkin_reward)} Lúa</div>
 <p class="daily-checkin-rule"><span aria-hidden="true">📅</span> Nhận quà mỗi ngày một lần.</p>
 ${c.checked_today?'<span class="chip approved daily-checkin-received" role="status">✓ Đã nhận quà hôm nay</span><p class="daily-checkin-next">🌾 Quay lại vào 00:00 ngày mai nhé!</p>':`<button class="btn daily-checkin-action" data-action="checkin">Điểm danh ngay</button>`}</section>`;
}
function withdrawalHistoryRows(items){return items.map(w=>`<article class="withdraw-history-item payout-record" data-payout-status="${esc(w.status)}" data-payout-type="bank" data-created-at="${esc(w.created_at)}">
  <div class="withdraw-history-head"><strong>🏦 Rút tiền ngân hàng</strong><span class="payout-state">${esc(({pending:"Chờ duyệt",approved:"Đã duyệt",held:"Tạm giữ",rejected:"Từ chối",invalid_account:"Sai số tài khoản",paid:"Đã thanh toán"})[w.status]||w.status)}</span></div>
  <div class="withdraw-history-value">${fmt(w.amount)} Lúa <span>→ ${fmt(w.vnd_amount)}đ</span></div>
  <div class="withdraw-history-meta">Mã lệnh: ${esc((w.public_code||withdrawalCode(w.id)))} · ${esc(w.payment_method==='zalopay'?'Ví ZaloPay (giao dịch cũ)':w.bank_name)} · ${dt(w.created_at)}</div>
  <div class="withdraw-history-meta">Phí: ${fmt(w.fee_lua)} Lúa · Tổng giữ: ${fmt(Number(w.amount)+Number(w.fee_lua||0))} Lúa</div>
  <p>${esc(w.admin_note|| (w.status==='paid'?'Tiền đã được Admin xác nhận chuyển.':w.status==='approved'?'Yêu cầu đã duyệt, đang chờ chuyển tiền.':w.status==='pending'?'Yêu cầu đang chờ Admin duyệt.':'—'))}</p>
 </article>`);}
function sortPayoutRows(rows){const template=document.createElement('template');template.innerHTML=rows.join('');return Array.from(template.content.children).sort((a,b)=>String(b.dataset.createdAt||'').localeCompare(String(a.dataset.createdAt||''))).map(row=>row.outerHTML).join('');}
async function memberPayoutPage(){
 const method=state.payoutMethod==='card'?'card':'bank';
 const options=[['bank','🏦 Chuyển khoản ngân hàng'],['card','🎁 Đổi thẻ cào']];
 const tabs=`<div role="group" aria-label="Rút tiền" class="section" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:0">${options.map(([key,label])=>`<button type="button" class="btn ${method===key?'':'alt'}" style="min-height:48px;white-space:normal;line-height:1.3;padding:10px 6px" data-action="payout-method" data-method="${key}" aria-pressed="${method===key}">${esc(label)}</button>`).join('')}</div>`;
 const [bank,card,telegram]=await Promise.all([api('/api/history').catch(()=>null),api('/api/card-redemptions').catch(()=>null),api('/api/telegram/cards').catch(()=>null)]);
 const content=method==='card'?await cardRedemptionsPage({api,esc,heading,dt},{includeHistory:false,initialData:card,showTelegram:false}):await withdrawals({includeHistory:false,initialData:bank});
 const rows=[...withdrawalHistoryRows(bank?.withdrawals||[]),...cardHistoryRows(card?.redemptions||[],{esc,dt})];
 return tabs+`<div id="telegram-payout-slot">${telegramPayoutCard(telegram||card?.telegram,esc)}</div>`+content+`<section class="section payout-history"><h3>🕘 Lịch sử giao dịch</h3>${!bank||!card?'<p class="note">Chưa tải đủ lịch sử giao dịch. Hãy tải lại trang.</p>':''}<div class="withdraw-history-list payout-list">${sortPayoutRows(rows)}</div>${!rows.length&&bank&&card?empty('Chưa có giao dịch'):''}</section>`;
}
async function withdrawals({includeHistory=true,initialData=null}={}){
 const [data,accountsData,meta]=await Promise.all([initialData||api('/api/history').catch(()=>({withdrawals:[]})),api('/api/payout-accounts').catch(()=>({accounts:[],unavailable:true})),api('/api/meta')]);
 state.savedPayoutAccounts=accountsData.accounts||[];
 const savedAccounts=state.savedPayoutAccounts.filter(x=>x.payment_method==='bank');
 const defaultBank=savedAccounts.find(x=>x.is_default);
 const preferred=defaultBank||savedAccounts[0];
 const savedSelection=preferred?.id||'';
 const policy=meta.withdrawal_rules||'✅ Yêu cầu hợp lệ và không vi phạm quy định sẽ được thanh toán.\n⚠️ Nếu xác minh có gian lận hoặc vi phạm quy định, yêu cầu sẽ bị từ chối thanh toán.';
 const paymentTime=meta.withdrawal_payment_time||'1–3 ngày làm việc';
 const t=`${heading('Yêu cầu rút tiền','Đang chờ → Đã duyệt → Đã thanh toán. Admin kiểm tra trước khi chuyển khoản ngân hàng.')}`;
 const info=!meta.withdrawals_enabled?`<div class="callout">⚠ Admin chưa mở chi trả hoặc chưa thiết lập tỷ giá Lúa/VNĐ. Bạn chưa thể tạo yêu cầu rút tiền.</div>`:'';
 const form=`<form class="card" data-form="withdraw" data-balance="${Number(state.me.balance)||0}" data-fee-vnd="${Number(meta.withdrawal_fee_vnd??2000)}" data-free-from-vnd="${Number(meta.withdrawal_free_from_vnd)||25000}" data-min-vnd="${Number(meta.withdrawal_min_vnd)||5000}" data-rate="${Number(meta.lua_per_vnd)||0}"><h3>Tạo yêu cầu rút</h3><input type="hidden" name="expected_fee_lua" value="0">
 <div class="withdraw-amount-wrap">
   ${field('amount','Số Lúa muốn rút','',`type="number" min="${meta.min_withdraw_lua}" step="1" required ${!meta.withdrawals_enabled?'disabled':''}`)}
   <button type="button" class="btn alt withdraw-max-btn" data-action="withdraw-max" ${!meta.withdrawals_enabled?'disabled':''}>Tối đa số dư</button>
 </div>
 <div class="note">Rút tối thiểu ${fmt(meta.withdrawal_min_vnd||5000)}đ • ${meta.lua_per_vnd?fmt(meta.lua_per_vnd)+' Lúa = 1 VNĐ':'Chưa có tỷ giá'} • Số dư: ${fmt(state.me.balance)} Lúa</div>
 <div class="withdraw-fee-preview" role="status">
   <strong>Phí rút tiền theo mệnh giá</strong>
   <p class="note">Dưới ${fmt(meta.withdrawal_free_from_vnd??25000)}đ: phí ${fmt(meta.withdrawal_fee_vnd??2000)}đ • Từ ${fmt(meta.withdrawal_free_from_vnd??25000)}đ: miễn phí.</p>
   <div><span>Lúa dùng để rút:</span><b id="withdraw-base">—</b></div>
   <div><span>Phí rút:</span><b id="withdraw-fee">—</b></div>
   <div class="withdraw-fee-total"><span>Tổng Lúa sẽ giữ:</span><b id="withdraw-total">—</b></div>
   <div><span>Tiền nhận dự kiến:</span><b id="withdraw-payout">—</b></div>
   <p class="note" id="withdraw-fee-help">Khách nhận đủ tiền rút; phí được giữ thêm bằng Lúa. Nếu Admin từ chối hoặc thông tin nhận tiền sai, toàn bộ Lúa và phí được hoàn.</p>
 </div>
 ${savedAccounts.length?`<div class="withdraw-saved-picker">
  <label for="withdraw-saved-account">🏦 Tài khoản ngân hàng đã lưu</label>
  <select id="withdraw-saved-account" name="saved_account_id" ${!meta.withdrawals_enabled?'disabled':''}>
   <option value="">＋ Nhập tài khoản mới</option>
   ${savedAccounts.map(a=>`<option value="${esc(a.id)}" ${a.id===savedSelection?'selected':''}>${esc(a.nickname||a.bank_name)} – ${esc(a.account_number)}${a.is_default?' ✓':''}</option>`).join('')}
  </select>
  <div id="saved-payout-preview" class="withdraw-saved-description">${preferred?'Đã chọn: '+esc(preferred.bank_name)+' · '+esc(preferred.account_number)+' · '+esc(preferred.account_owner):'Chưa có tài khoản đã lưu. Bạn có thể thêm một lần để những lần sau chỉ cần chọn.'}</div>
 </div>`:''}
 <input type="hidden" name="payment_method" value="bank">
 <div id="withdraw-bank-fields">
 <div class="field"><label for="bank_name">Ngân hàng nhận</label><select id="bank_name" name="bank_name" required ${!meta.withdrawals_enabled?'disabled':''}>${BANK_LIST.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></div>
 <div id="withdraw-bank-other" hidden>${field('bank_other','Nhập tên ngân hàng khác','',`disabled`)}</div>
 ${field('bank_account','Số tài khoản ngân hàng (BVBank có thể có chữ)','',`required inputmode="numeric" pattern="[0-9]{5,30}" ${!meta.withdrawals_enabled?'disabled':''}`)}
 ${field('bank_owner','Tên chủ tài khoản ngân hàng','',`required ${!meta.withdrawals_enabled?'disabled':''}`)}
 </div>
 <label id="withdraw-save-account-line" class="saved-payout-check"><input type="checkbox" name="save_account_default" value="1" ${!meta.withdrawals_enabled?'disabled':''}> ✓ Lưu thông tin nhận tiền này làm mặc định cho lần rút sau</label>
 <button class="btn" type="submit" ${!meta.withdrawals_enabled?'disabled':''}>Gửi yêu cầu</button>
 <p class="note">Lúa sẽ được giữ ngay khi gửi để không bị rút trùng. Nếu Admin từ chối hoặc đánh dấu số tài khoản không đúng, hệ thống tự hoàn Lúa.</p></form>`;
 const withdrawalCards=includeHistory?withdrawalHistoryRows(data.withdrawals||[]).join(''):'';
 const manager=await payoutAccountsPage({api,esc,heading,bankList:BANK_LIST,embedded:true,initialData:accountsData});
 return t+info+`<section class="card section"><h3>📋 Quy định rút tiền</h3>${String(policy).split(/\r?\n/).filter(line=>line.trim()).map(line=>`<p style="overflow-wrap:anywhere">${esc(line)}</p>`).join('')}<p>🕒 Thời gian thanh toán: <strong style="overflow-wrap:anywhere">${esc(paymentTime)}</strong> kể từ khi gửi yêu cầu hợp lệ.</p></section><section class="grid two section">${form}<div class="card"><h3>Thông tin minh bạch</h3><p>Hệ thống không tự chuyển tiền. Admin duyệt yêu cầu trước, sau đó chuyển khoản ngân hàng ngoài website và đối chiếu giao dịch thực tế mới xác nhận <strong>Đã thanh toán</strong>.</p><p>Được duyệt không có nghĩa đã nhận tiền. Khách có thể theo dõi từng trạng thái trong lịch sử.</p></div></section><details class="card section withdraw-account-manager" ${state.savedManagerOpen?'open':''}><summary>⚙ Quản lý tài khoản nhận tiền đã lưu (nếu cần)</summary>${manager}</details>${includeHistory?`<section class="section"><h3>🕘 Lịch sử yêu cầu rút</h3>${withdrawalCards?'<div class="withdraw-history-list">'+withdrawalCards+'</div>':empty('Chưa có yêu cầu rút','Yêu cầu rút mới sẽ hiển thị tại đây kèm mã lệnh.')}</section>`:''}`;
}
function memberHistoryDate(value){
 const raw=String(value||'').trim().replace(' ','T');
 const date=new Date(raw&& !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw+'Z':raw);
 if(!Number.isFinite(date.getTime()))return {day:'—',time:'—'};
 const options={timeZone:'Asia/Ho_Chi_Minh'};
 return {day:date.toLocaleDateString('en-GB',options),time:date.toLocaleTimeString('en-GB',{...options,hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})};
}
function memberHistoryIcon(entry){
 const type=String(entry.reference_type||''),reason=String(entry.reason||'');
 if(type==='checkin')return '📅';
 if(type==='link_race')return '🏆';
 if(/refund/.test(type)||/^Hoàn/.test(reason))return '↩';
 if(/withdraw/.test(type))return '💳';
 if(/card/.test(type))return '🎫';
 if(/shop/.test(type))return '🛍';
 if(type==='task'||type==='pubcrypto_task')return '✓';
 if(type==='pubcrypto_chargeback')return '↩';
 return Number(entry.amount)>0?'↙':'↗';
}
function memberHistoryRows(rows,kind){
 const groups=new Map();
 for(const item of rows||[]){
  const stamp=memberHistoryDate(item.created_at);
  if(!groups.has(stamp.day))groups.set(stamp.day,[]);
  groups.get(stamp.day).push({item,stamp});
 }
 const today=memberHistoryDate(new Date().toISOString()).day;
 return [...groups].map(([day,items])=>'<section class="mh-day" data-mh-day><h3 class="mh-date">'+(day===today?'<span>Hôm nay</span> · ':'')+esc(day)+'</h3>'+items.map(({item,stamp})=>{
  if(kind==='lua'){
   const amount=Number(item.amount)||0,filter=amount>0?'in':amount<0?'out':'zero';
   return '<div class="mh-row" data-mh-row="'+filter+'"><span class="mh-icon '+filter+'" aria-hidden="true">'+memberHistoryIcon(item)+'</span><div class="mh-info"><strong>'+esc(item.reason)+'</strong><small>'+esc(stamp.time)+'</small></div><b class="mh-amount '+filter+'">'+(amount>0?'+':'')+fmt(amount)+'</b></div>';
  }
  const status=['pending','approved','rejected'].includes(item.status)?item.status:'other';
  return '<div class="mh-row" data-mh-row="'+status+'"><span class="mh-icon task" aria-hidden="true">🔗</span><div class="mh-info"><strong>'+esc(item.title)+'</strong><small>'+esc(stamp.time)+'</small></div><div class="mh-task-value"><b class="mh-amount">'+fmt(item.reward)+' Lúa</b>'+chip(item.status)+'</div></div>';
 }).join('')+'</section>').join('');
}
function renderMemberHistory(d){
 const button=(value,label,active)=>'<button type="button" data-action="member-history-filter" data-filter="'+value+'" aria-pressed="'+active+'">'+label+'</button>';
 const filters=(items)=>'<div class="mh-filters" role="group" aria-label="Bộ lọc">'+items.map(([v,l],i)=>button(v,l,i===0)).join('')+'</div>';
 const panel=(kind,rows,items)=>'<section class="card mh-panel" data-mh-panel="'+kind+'" '+(kind==='tasks'?'hidden':'')+'>'+filters(items)+'<div class="mh-list">'+memberHistoryRows(rows,kind)+'</div><p class="mh-empty" data-mh-empty '+(rows?.length?'hidden':'')+'>Chưa có dữ liệu phù hợp</p></section>';
 return heading('Lịch sử','Theo dõi hoạt động của bạn.')+'<div class="member-history"><div class="mh-tabs" role="group" aria-label="Lịch sử"><button type="button" data-action="member-history-tab" data-tab="lua" aria-pressed="true"><span aria-hidden="true">🌾</span>Lịch sử Lúa</button><button type="button" data-action="member-history-tab" data-tab="tasks" aria-pressed="false"><span aria-hidden="true">📋</span>Lịch sử nhiệm vụ</button></div>'+
 panel('lua',d.wallet_entries,[['all','Tất cả'],['in','Nhận Lúa'],['out','Trừ Lúa']])+
 panel('tasks',d.completions,[['all','Tất cả'],['pending','Đang chờ'],['approved','Đã duyệt'],['rejected','Từ chối']])+'</div>';
}
function applyMemberHistoryFilter(panel,filter){
 let count=0;
 for(const button of panel.querySelectorAll('[data-filter]'))button.setAttribute('aria-pressed',String(button.dataset.filter===filter));
 for(const day of panel.querySelectorAll('[data-mh-day]')){
  let visible=0;
  for(const row of day.querySelectorAll('[data-mh-row]')){
   row.hidden=filter!=='all'&&row.dataset.mhRow!==filter;
   if(!row.hidden)visible++;
  }
  day.hidden=visible===0;count+=visible;
 }
 panel.querySelector('[data-mh-empty]').hidden=count!==0;
}
function handleMemberHistoryAction(el){
 const root=el.closest('.member-history');if(!root)return;
 if(el.dataset.action==='member-history-tab'){
  const tab=el.dataset.tab;if(!['lua','tasks'].includes(tab))return;
  for(const button of root.querySelectorAll('[data-tab]'))button.setAttribute('aria-pressed',String(button.dataset.tab===tab));
  for(const panel of root.querySelectorAll('[data-mh-panel]')){panel.hidden=panel.dataset.mhPanel!==tab;if(!panel.hidden)applyMemberHistoryFilter(panel,'all');}
 }else{
  const panel=el.closest('[data-mh-panel]');if(!panel)return;
  const allowed=panel.dataset.mhPanel==='lua'?['all','in','out']:['all','pending','approved','rejected'];
  if(allowed.includes(el.dataset.filter))applyMemberHistoryFilter(panel,el.dataset.filter);
 }
}
async function history(){
 return renderMemberHistory(await api('/api/history'));
}
async function profile(){
 const u=state.me.user;
 return `${heading('Hồ sơ cá nhân','Thông tin đăng nhập và bảo mật tài khoản.')}
 <div class="grid two"><section class="card"><h3>Thông tin tài khoản</h3><p><strong>Tên:</strong> ${esc(u.name)}</p><p><strong>Email:</strong> ${esc(u.email)}</p><p><strong>Vai trò:</strong> ${esc(u.role)}</p><p><strong>Tham gia:</strong> ${dt(u.created_at)}</p><p><strong>IP truy cập:</strong> <code>${esc(state.me.ip)}</code></p><p><strong>📱 Đã định danh thiết bị:</strong> <code>${esc(maskDeviceCode(state.me.device_code))}</code></p><div class="callout">Không chia sẻ mật khẩu hoặc mã cài đặt quản trị với bất kỳ ai.</div></section>
 <form class="card" data-form="password"><h3>Đổi mật khẩu</h3>
 ${field('old_password','Mật khẩu hiện tại','', 'required type="password" autocomplete="current-password"')}
 ${field('new_password','Mật khẩu mới (≥10 ký tự)','', 'required type="password" minlength="8" autocomplete="new-password"')}
 <button class="btn" type="submit">Lưu mật khẩu mới</button><p class="note">Đổi xong, tất cả phiên đăng nhập sẽ bị đăng xuất.</p></form>${googleProfilePanel()}</div>`;
}
function prepareAdminPage(root,view){
 root.dataset.adminView=view;
 // Move existing nodes, never rebuild or clone forms. Editing still opens the original form.
 const fold=(node,title,open=false)=>{
  if(!node)return;
  const details=document.createElement('details');details.className='card admin-fold admin-panel-fold';details.open=open;
  const summary=document.createElement('summary');summary.textContent=title;
  node.before(details);details.append(summary,node);
 };
 if(view==='admin-shop'){
  fold(root.querySelector('#shop-product-form'),state.shopEdit?'✎ Chỉnh sửa sản phẩm':'+ Thêm sản phẩm mới',!!state.shopEdit);
  fold(root.querySelector('form[data-form="shop-contact"]'),'Kênh liên hệ Admin');
  fold(root.querySelector('form[data-form="shop-showcase"]'),'Trang trưng bày TikTok Shop');
 }
 if(view==='admin-cards'||view==='admin-withdrawals'){
  fold(root.querySelector('.cards-admin-settings'),'Cấu hình dịch vụ đổi thẻ');
  root.querySelectorAll('.cards-admin-item .cards-deliver-form').forEach(form=>fold(form,'🎁 Nhập seri và mã thẻ'));
 }
 if(view==='admin-shop-orders'){
  fold(root.querySelector('.sorder-admin-warning'),'⚠ Quy trình đối soát đơn hàng');
  root.querySelectorAll('.sorder-admin-card').forEach(card=>{
   fold(card.querySelector('[data-form="shop-order-provisional"]'),'✓ Tạm duyệt đơn');
   fold(card.querySelector('[data-form="shop-order-estimate"]'),'✎ Cập nhật Lúa dự kiến');
   fold(card.querySelector('[data-form="shop-order-resolve"]'),'🌾 Đối soát & cộng Lúa');
   fold(card.querySelector('[data-form="shop-order-reject"]'),'Từ chối đơn');
  });
 }
 if(view==='admin-security'){
  for(const section of root.querySelectorAll(':scope > section.card')){
   const title=section.querySelector(':scope > h3')?.textContent||'';
   if(title.startsWith('🛡️ Chống VPN')||title.includes('Nghi vấn giả lập')||title.includes('Nhận diện trình duyệt nâng cao'))fold(section,title);
  }
  const priority=root.querySelector('#fraud-priority-review');
  if(priority&&!priority.querySelector('.fraud-connection'))fold(priority,'Ưu tiên đối soát trước khi khóa');
 }
 // Decorate only existing Admin tables. Preserve every form, button and data attribute.
 root.querySelectorAll('.table-wrap table').forEach(table=>{
  const heads=Array.from(table.tHead?.rows[0]?.cells||[],cell=>cell.textContent.trim());
  if(!heads.length||table.querySelector('td[colspan],td[rowspan]'))return;
  table.classList.add('admin-responsive-table');
  for(const row of Array.from(table.tBodies).flatMap(body=>Array.from(body.rows))){
   Array.from(row.cells).forEach((cell,i)=>cell.dataset.adminLabel=heads[i]||'');
  }
 });
 // Add filters without recreating rows or losing typed form values.
 const configs={
  'admin-users':{selector:'.admin-users-panel .admin-record',labels:[['all','Tất cả'],['active','Hoạt động'],['suspended','Đã khóa']]},
  'admin-withdrawals':{selector:'.admin-withdrawals-panel .admin-record',labels:[['work','Cần xử lý'],['pending','Chờ duyệt'],['approved','Đã duyệt'],['held','Tạm giữ'],['paid','Đã thanh toán / phát thẻ'],['rejected','Từ chối'],['invalid_account','Sai số tài khoản'],['all','Tất cả']]},
  'admin-shop-orders':{selector:'.sorder-admin-card',labels:[['work','Cần xử lý'],['pending','Chờ xác minh'],['provisional','Chờ giải quyết'],['resolved','Đã giải quyết'],['rejected','Từ chối'],['all','Tất cả']]},
  'admin-cards':{selector:'.cards-admin-item',labels:[['work','Cần xử lý'],['pending','Chờ duyệt'],['approved','Chờ phát thẻ'],['delivered','Đã phát'],['rejected','Từ chối'],['all','Tất cả']]},
  'admin-tasks':{selector:'.admin-tasks-panel .admin-task-item',labels:state.adminTaskFilter==='link'?[['all','Tất cả']]:[['all','Tất cả'],['active','Đang mở'],['suspended','Tạm ẩn']]}
 };
 const config=configs[view];if(!config)return;
 const rows=Array.from(root.querySelectorAll(config.selector));
 const container=rows[0]?.closest('.table-wrap,.sorder-admin-list,.cards-history,.admin-task-list,.admin-record-list')||null;
 if(!container)return;
 const statusOf=row=>view==='admin-withdrawals'&&row.dataset.adminStatus==='delivered'?'paid':row.dataset.adminStatus||'';
 const work=['pending','approved','provisional','held'];
 const matches=(row,value)=>value==='all'||(value==='work'?work.includes(statusOf(row)):statusOf(row)===value);
 const filters=document.createElement('section');
 filters.className='admin-local-filter';
 const savedStatus=state.adminLocalFilters?.[view];
 const selected=config.labels.some(([value])=>value===savedStatus)?savedStatus:config.labels[0][0];
 filters.innerHTML=`${config.labels.length>1?`<div class="admin-filter-tabs" role="group" aria-label="Lọc trạng thái">${config.labels.map(([value,label])=>`<button type="button" class="btn alt" data-admin-local-status="${value}" aria-pressed="${value===selected}">${esc(label)} <span>${rows.filter(row=>matches(row,value)).length}</span></button>`).join('')}</div>`:''}<label class="admin-search-label">Tìm trong danh sách đã tải<input type="search" class="admin-local-search" placeholder="${view==='admin-tasks'?'Tìm tên nhiệm vụ hoặc nguồn...':'Nhập tên, email, mã hoặc nội dung...'}" autocomplete="off"></label><p class="small muted admin-local-count" role="status"></p>`;
 if(view==='admin-withdrawals')filters.insertAdjacentHTML('afterbegin','<label class="admin-search-label">Loại giao dịch<select class="payout-type-filter"><option value="all">Tất cả</option><option value="bank">Ngân hàng</option><option value="card">Thẻ cào</option></select></label>');
 container.before(filters);
 let active=selected;
 if(view==='admin-withdrawals'){
  const select=filters.querySelector('.payout-type-filter');
  if(select&&['bank','card'].includes(state.adminBellPayoutFilter))select.value=state.adminBellPayoutFilter;
  state.adminBellPayoutFilter=null;
 }
 function apply(){
  const needle=filters.querySelector('input').value.trim().toLocaleLowerCase('vi');
  const type=filters.querySelector('.payout-type-filter')?.value||'all';
  let count=0;for(const row of rows){row.hidden=!(matches(row,active)&&(type==='all'||row.dataset.payoutType===type)&&row.textContent.toLocaleLowerCase('vi').includes(needle));if(!row.hidden)count++;}
  filters.querySelector('.admin-local-count').textContent=count+'/'+rows.length+(view==='admin-tasks'?' nhiệm vụ':' hồ sơ trong danh sách đã tải');
  filters.querySelectorAll('[data-admin-local-status]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.adminLocalStatus===active)));
 }
 filters.addEventListener('click',event=>{const button=event.target.closest('[data-admin-local-status]');if(!button)return;active=button.dataset.adminLocalStatus;state.adminLocalFilters??={};state.adminLocalFilters[view]=active;apply();});
 filters.addEventListener('input',event=>{if(event.target.matches('input'))apply();});
 filters.addEventListener('change',event=>{if(event.target.matches('.payout-type-filter'))apply();});
 apply();
}
async function adminOperations(){return adminOperationsPage({api,fmt,esc,heading});}
async function adminOverview(){return adminOverviewPage({api,fmt});}
async function shrinkAppLogo(file){
 if(!file || !file.type.startsWith('image/'))throw new Error('Vui lòng chọn ảnh logo.');
 if(file.size>12*1024*1024)throw new Error('Ảnh logo gốc tối đa 12 MB.');
 const image=await createImageBitmap(file);
 try{
  for(const size of [128,112,96,80,64]){
   const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
   const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Không thể xử lý ảnh.');
   const scale=Math.min(size/image.width,size/image.height);
   ctx.fillStyle='#ffffff';ctx.fillRect(0,0,size,size);
   ctx.drawImage(image,(size-image.width*scale)/2,(size-image.height*scale)/2,image.width*scale,image.height*scale);
   for(const quality of [0.72,0.55,0.38,0.24]){
    const logo=canvas.toDataURL('image/jpeg',quality);
    if(logo.length<=24000)return logo;
   }
  }
  throw new Error('Không thể nén ảnh logo. Hãy thử ảnh khác.');
 }finally{image.close();}
}
function sourceCreationLabel(source){
 const method=source?.create_method;
 if(method==='quick')return 'Quick Link — cấp link riêng';
 if(method==='developer')return 'Developer API — cấp link riêng';
 if(method==='other')return 'API khác — cấp link riêng';
 return source?.create_format==='redirect'?'API chuyển hướng HTTP — cấp link riêng':source?.create_format==='text'?'API trả link dạng chữ — cấp link riêng':source?.create_format==='json'?'API trả JSON — cấp link riêng':'Tự động cấp link riêng qua API';
}
const sourceMethods=[['developer','Developer API'],['quick','Quick Link'],['other','API khác']];
function sourceForMethod(source,method){if(!source||method==='manual')return null;if(method==='api')return source;return source.profiles?.[method]||(source.create_method===method?source:null);}
function sourceCreationChoices(source){
 return [['manual','Nhập link thủ công'],...(source?[['api','API hiện tại — '+sourceCreationLabel(source)],...sourceMethods.map(([method,label])=>[method,label+' — cấp link riêng'+(sourceForMethod(source,method)?.create_ready?'':' (chưa cấu hình)')])]:[])];
}
function sourceVerificationChoices(source,creation,current='manual'){
 const hasView=creation==='api'&&Boolean(source?.create_ready&&source?.view_url&&source?.view_path&&source.view_ready!==false);
 const viewSuffix=creation!=='api'?' (cần link riêng)':hasView?'':' (chưa đủ cấu hình)';
 const autoSuffix=creation!=='api'?' (cần link riêng)':!hasView?' (chưa đủ cấu hình)':source.auto_reward_ready?'':' (chưa xác nhận nguồn)';
 return [['manual','Admin đối soát'],['api_view','Tự động tra cứu view — Admin duyệt thưởng'+viewSuffix],['api_auto','Tự động Check View và cộng Lúa'+autoSuffix]];
}
function sourceVerificationHint(source,creation,verification='manual'){
 if(creation!=='api')return verification==='manual'?'Link thủ công: Admin đối soát và duyệt thưởng.':'Cần chọn hình thức cấp link riêng qua API để dùng cách xác minh này.';
 if(!source||!source.create_ready)return 'Chưa đủ cấu hình tạo link hoặc Secret. Mở Quản lý nguồn rút gọn để bổ sung hoặc lưu nhiệm vụ nháp.';
 if(verification==='manual')return 'Admin đối soát và duyệt thưởng. Không bắt buộc API View. Link riêng và mã Alias vẫn được lưu.';
 if(!source.view_url||!source.view_path||source.view_ready===false)return 'Chưa đủ API View. Có thể lưu nháp; bổ sung cấu hình trước khi bật công khai hoặc chọn Admin đối soát.';
 if(verification==='api_auto'&&!source.auto_reward_ready)return 'Chưa xác nhận điều kiện tính tiền của nguồn. Có thể lưu nháp; chưa được tự cộng Lúa.';
 if(verification==='api_view')return 'Tự động tra cứu view, Admin đối soát và duyệt thưởng.';
 return 'Chỉ tự cộng Lúa khi đủ điều kiện, đúng 1 View; các trường hợp khác chờ Admin.';
}

function clearGmailTaskInputs(root=document){
 for(const input of root.querySelectorAll('[data-gmail-private]')){input.value='';input.defaultValue='';input.removeAttribute('value');}
}
function gmailTaskForm(task={}){
 return `<form class="card gmail-task-editor" data-form="admin-task" id="task-form"><h3>${task.id?'Sửa':'Tạo'} nhiệm vụ Gmail</h3>
 <input type="hidden" name="id" value="${esc(task.id||'')}"><input type="hidden" name="category" value="gmail"><input type="hidden" name="review_mode" value="manual"><input type="hidden" name="min_seconds" value="5"><input type="hidden" name="link_24h_limit" value="1">
 ${field('title','Tên nhiệm vụ',task.title||'','required minlength="3"')}
 <div class="field"><label for="description">Hướng dẫn</label><textarea id="description" name="description">${esc(task.description||'')}</textarea></div>
 ${field('reward','Thưởng (Lúa)',task.reward??'','type="number" min="1" max="10000000" required')}
 <input type="hidden" name="repeat_policy" value="once">
 ${select('gmail_limit_mode','Lượt gửi của mỗi thành viên',[['unlimited','Không giới hạn'],['daily','Đặt số lượt mỗi ngày']],Number(task.gmail_daily_limit)>0?'daily':'unlimited')}
 ${field('gmail_daily_limit','Số lượt mỗi thành viên/ngày',Number(task.gmail_daily_limit)>0?task.gmail_daily_limit:1,'type="number" min="1" step="1" '+(Number(task.gmail_daily_limit)>0?'required':'disabled')+' placeholder="Ví dụ: 1 hoặc 1000"')}
 <p class="note">Chọn Không giới hạn để gửi liên tục, hoặc đặt số lượt mỗi ngày như 1 hay 1000. Lượt được đặt lại lúc 00:00 theo giờ Việt Nam. Mỗi hồ sơ gửi thành công tính một lượt, kể cả đang chờ duyệt hoặc bị từ chối.</p>
 ${adminToggle('is_active','Trạng thái',Number(task.is_active||0).toString(),esc,'Bật công khai','Tắt / nháp')}
 <p class="note">Thành viên gửi tài khoản và mật khẩu Gmail. Admin duyệt thì Lúa được cộng vào ví.</p>
 <div class="btn-row"><button class="btn" type="submit">${task.id?'Lưu chỉnh sửa':'Tạo nhiệm vụ'}</button>${task.id?'<button class="btn alt" type="button" data-action="reset-task">Tạo mới</button>':''}</div></form>`;
}
function gmailReviewCredentials(c){
 if(c.gmail_credentials_unavailable)return '<p class="callout">Chưa đọc được thông tin Gmail của hồ sơ này. Vui lòng kiểm tra lại trước khi duyệt.</p>';
 if(!c.gmail_credentials)return '';
 const key=esc(c.id||'gmail');
 return `<section class="gmail-review-credentials"><h4>✉ Thông tin Gmail đã gửi</h4>
 <div class="field"><label for="gmail-review-email-${key}">Địa chỉ Gmail</label><div class="gmail-copy-row"><input id="gmail-review-email-${key}" type="text" readonly autocomplete="off" data-gmail-private value="${esc(c.gmail_credentials.email)}"><button type="button" class="btn alt sm gmail-copy-button" data-action="copy-gmail" data-gmail-copy="email" aria-label="Sao chép địa chỉ Gmail">Sao chép</button></div></div>
 <div class="field"><label for="gmail-review-password-${key}">Mật khẩu Gmail</label><div class="gmail-copy-row"><input id="gmail-review-password-${key}" type="text" readonly autocomplete="off" spellcheck="false" data-gmail-private value="${esc(c.gmail_credentials.temporary_password)}"><button type="button" class="btn alt sm gmail-copy-button" data-action="copy-gmail" data-gmail-copy="password" aria-label="Sao chép mật khẩu Gmail">Sao chép</button></div></div></section>`;
}

async function copyGmailCredential(input){
 let value='';
 try{
  if(!input?.isConnected)return false;
  value=input.value;if(value==='')return false;
  try{if(typeof navigator.clipboard?.writeText==='function'){await navigator.clipboard.writeText(value);return true;}}catch{}
  // Older mobile browsers: select the same readonly field; no duplicate secret node.
  if(!input.isConnected||input.value!==value)return false;
  input.focus({preventScroll:true});input.select();input.setSelectionRange(0,value.length);
  return typeof document.execCommand==='function'&&document.execCommand('copy')===true;
 }catch{return false;}
 finally{value='';}
}

function taskForm(task={},sources=[]){
 if(state.adminTaskFilter==='gmail')return gmailTaskForm(task);
 const category=state.adminTaskFilter==='app'?'app':'link';
 const link=category==='link';
 const sourceId=sources.some(s=>s.id===task.link_source_id)?task.link_source_id:'';
 const provider=sources.find(s=>s.id===sourceId),creation=sourceId&&task.link_source_creation==='api'?(task.link_source_method||'api'):'manual';
 const source=sourceForMethod(provider,creation),apiCreation=creation==='manual'?'manual':'api';
 const verification=sourceId&&['api_view','api_auto'].includes(task.link_source_verification)?task.link_source_verification:'manual';
 const cap=({id,create_method,create_format,create_ready,view_ready,view_url,view_path,auto_reward_ready})=>({id,create_method,create_format,create_ready,view_ready,view_url:Boolean(view_url),view_path:Boolean(view_path),auto_reward_ready});
 const capabilities=sources.map(s=>({...cap(s),profiles:Object.fromEntries(Object.entries(s.profiles||{}).map(([method,p])=>[method,cap(p)]))}));
 return `<form class="card" data-form="admin-task" id="task-form" data-source-capabilities="${esc(JSON.stringify(capabilities))}"><h3>${task.id?'Sửa':'Tạo'} nhiệm vụ ${link?'Link rút gọn':'App'}</h3>
 <input type="hidden" name="id" value="${esc(task.id||'')}">
 <input type="hidden" name="category" value="${category}">
 <input type="hidden" name="review_mode" value="manual"><input type="hidden" name="min_seconds" value="5">
 ${field('title',link?'Tên nhiệm vụ':'Tên ứng dụng',task.title||'', 'required minlength="3"')}
 <div class="field"><label for="description">Hướng dẫn</label><textarea id="description" name="description">${esc(task.description||'')}</textarea></div>
 ${link?`<div class="admin-link-task-hint" id="admin-link-task-hint">
 <h4>Nguồn rút gọn</h4>
 ${select('link_source_id','Nhà cung cấp',[['','Link thủ công (không cần nguồn)'],...sources.map(s=>[s.id,s.name])],sourceId)}
 <button type="button" class="btn alt sm" data-action="add-link-source">＋ Thêm nguồn rút gọn</button>
 <div id="task-source-api-options" ${sourceId?'':'hidden'}>
 ${select('link_source_creation','Cách tạo link',sourceCreationChoices(provider),creation)}
 ${select('link_source_verification','Cách xác minh',sourceVerificationChoices(source,apiCreation,verification),verification)}
 <p class="note" data-source-verification-hint>${esc(sourceVerificationHint(source,apiCreation,verification))}</p></div>
 <input type="hidden" name="bbmkts_creation" value="manual"><input type="hidden" name="bbmkts_verification" value="manual">

 <div data-manual-link-field ${creation!=='manual'?'hidden':''}>${field('url','URL link rút gọn (nếu nhập thủ công)',task.url||'', 'type="url" placeholder="https://..."')}</div>
 ${field('link_24h_limit','Số lượt / tài khoản / IP / thiết bị / ngày',task.link_24h_limit||1,'type="number" min="1" max="20" required')}
 ${select('repeat_policy','Lặp lại',[['once','Mỗi người một lần'],['daily','Mỗi ngày một lần']],task.repeat_policy||'daily')}
 <details><summary>Hướng dẫn link thủ công</summary><p>Tạo nhiệm vụ nháp, sao chép trang đích ở danh sách, rút gọn rồi dán URL và bật nhiệm vụ. Admin kiểm tra bằng chứng và đối soát nguồn thu trước khi duyệt.</p></details>
 </div>`:`
 ${field('url','Link tải ứng dụng',task.url||'', 'type="url" required placeholder="https://..."')}
 ${field('app_referral_code','Mã giới thiệu của bạn (chỉ dùng cho App)',task.app_referral_code||'', 'maxlength="80" placeholder="Nhập mã giới thiệu trong ứng dụng"')}
 <div class="field"><label for="app-logo-file">🖼️ Logo nhiệm vụ App (chọn từ iPhone)</label><input id="app-logo-file" type="file" accept="image/*"><p class="note">Logo được thu nhỏ trước khi lưu. Chọn ảnh mới để thay logo.</p><label><input type="checkbox" id="app-logo-remove"> Xóa logo hiện tại</label>${task.app_logo?`<img src="${esc(task.app_logo)}" alt="Logo hiện tại" style="display:block;width:64px;height:64px;object-fit:contain;border-radius:12px">`:''}</div>
 ${select('app_confirmation_mode','Cách thành viên gửi',[['simple','Chỉ bấm xác nhận'],['photo','Gửi ảnh bằng chứng']],task.app_confirmation_mode||(task.id?'photo':'simple'))}
 <input type="hidden" name="repeat_policy" value="once"><input type="hidden" name="link_24h_limit" value="1">
 <p class="note">Mỗi thành viên làm một lần, Admin duyệt thưởng. Không cần CAPTCHA.</p>`}
 ${field('reward','Thưởng (Lúa)',task.reward||100,'type="number" min="1" max="10000000" required')}
 ${link?select('is_active','Trạng thái',[['1','Bật công khai'],['soon','Sắp mở'],['0','Tắt / nháp']],task.coming_soon?'soon':Number(task.is_active||0).toString()):adminToggle('is_active','Trạng thái',Number(task.is_active||0).toString(),esc,'Bật công khai','Tắt / nháp')}
 <div class="btn-row"><button class="btn" type="submit">${task.id?'Lưu chỉnh sửa':'Tạo nhiệm vụ'}</button>${task.id?`<button class="btn alt" type="button" data-action="reset-task">Tạo mới</button><button class="btn danger" type="button" data-action="delete-task" data-id="${esc(task.id)}" data-title="${esc(task.title)}">🗑 Xóa nhiệm vụ</button>`:''}</div></form>`;
}
function sharedSecretChoices(sources,current,host,ownId=''){
 const choices=[['','Dùng Secret riêng']];
 for(const item of sources)if(item.id!==ownId&&!item.shared_secret_id&&(!host||item.host===host))choices.push([item.id,'Dùng chung: '+item.name+' ('+item.host+')']);
 if(current&&!choices.some(([id])=>id===current))choices.push([current,'Nguồn đã chọn – kiểm tra lại: '+current]);
 return choices;
}
function refreshSharedSecretChoices(form){
 const input=form.elements.shared_secret_id;if(!input)return;
 const owners=JSON.parse(form.dataset.secretOwners||'[]');
 const id=form.elements.id.value.trim().toLowerCase(),host=form.elements.host.value.trim().toLowerCase();
 const selected=input.value;
 const eligible=owners.filter(x=>x.id!==id&&x.host===host);
 input.replaceChildren(new Option('Dùng Secret riêng',''),...eligible.map(x=>new Option('Dùng chung: '+x.name+' ('+x.host+')',x.id)));
 if(eligible.some(x=>x.id===selected))input.value=selected;
 const owner=eligible.find(x=>x.id===input.value),preview=form.querySelector('[data-secret-preview]');
 if(preview)preview.textContent=owner?'Dùng chung '+owner.name+' · '+(owner.secret_name||'LINK_PROVIDER_TOKEN_'+owner.id.toUpperCase())+' · '+(owner.token_configured?'Đã có Secret.':'Chưa có Secret trên Cloudflare.'):'Dùng Secret riêng'+(id?' · LINK_PROVIDER_TOKEN_'+id.toUpperCase():'')+'. Chọn đúng tên miền API để hiện các nguồn dùng chung.';
}
function sourceApiLabel(config,label){
 try{const u=new URL(config?.create_url);if(u.hostname==='api.phienchoso.com'){if(u.pathname==='/tukhoa.php')return label+' · Từ Khóa Quick (.tk)';if(u.pathname==='/tukhoa-dev.php')return label+' · Từ Khóa (.tk)';if(u.pathname==='/review.php')return label+' · Review JSON (.rv)';if(u.pathname==='/review-dev.php')return label+' · Review (.rv)';}}catch{}
 return label;
}
function sourceTestChoices(source){
 return [['',sourceApiLabel(source,'API chính'),source],...sourceMethods.filter(([method])=>source.profiles?.[method]).map(([method,label])=>[method,sourceApiLabel(source.profiles[method],label+' riêng'),source.profiles[method]])];
}
function sourceProfileForm(source,method,label,sources=[]){
 const p=source.profiles?.[method];if(!p)return '';
 const config=p;
 const code='profile-'+source.id+'-'+method;
 const unique=(html,key)=>html.replace('for="'+esc(key)+'"','for="'+esc(code)+'-'+esc(key)+'"').replace('id="'+esc(key)+'"','id="'+esc(code)+'-'+esc(key)+'"');
 const f=(key,...args)=>unique(field(key,...args),key),s=(key,...args)=>unique(select(key,...args),key);
 const auth=[['query','Không cần key / {token} trong URL'],['header','Header X-API-Key'],['bearer','Authorization: Bearer']];
 const ownSecret='LINK_PROVIDER_TOKEN_'+source.id.toUpperCase()+'_'+method.toUpperCase(),secret=p?.secret_name||ownSecret;
 return `<form hidden data-source-edit-panel="${esc(method)}" data-form="link-source-save" data-source-name="${esc(source.name)}"><input type="hidden" name="id" value="${esc(source.id)}"><input type="hidden" name="name" value="${esc(p?.name||source.config_name||source.name)}"><input type="hidden" name="profile_method" value="${esc(method)}">
 <p class="note">Chỉnh cấu hình đã lưu mà nhiệm vụ cũ có thể đang sử dụng.</p>
 ${f('host','Tên miền API',config.host||source.host,'required')}${f('short_host','Tên miền link rút gọn',config.short_host||source.short_host,'required')}
 ${f('create_url','API GET tạo link',config.create_url||'','placeholder="https://.../?api={token}&url={destination}"')}
 <p class="note">Nguồn hỗ trợ nhãn riêng: thêm <code>&amp;label={label}</code> để tự tạo nhãn đối soát mỗi phiên.</p>
 ${s('create_format','Kiểu phản hồi',[['json','JSON'],['text','Link dạng chữ'],['redirect','Chuyển hướng HTTP — Từ khóa PCS']],config.create_format||(method==='quick'?'text':'json'))}
 ${s('create_auth','Xác thực API',auth,config.create_auth||'query')}${f('create_header','Tên header',config.create_header||'','placeholder="X-API-Key"')}
 <div data-source-json-fields ${(config.create_format||(method==='quick'?'text':'json'))!=='json'?'hidden':''}>${f('short_path','Trường JSON chứa link',config.short_path||'')}${f('alias_path','Trường JSON chứa alias (tùy chọn)',config.alias_path||'')}</div>
 ${s('shared_secret_id','Secret tạo link',sharedSecretChoices(sources,config.shared_secret_id,config.host||source.host),config.shared_secret_id||'')}
 <p class="note">Secret đang lưu: <code>${esc(secret)}</code>. Lưu cấu hình để cập nhật lựa chọn. Không dán key thật vào URL.</p>
 <details><summary>API kiểm tra lượt (tùy chọn)</summary>${f('view_url','API GET kiểm tra lượt',config.view_url||'')}${f('view_path','Trường JSON chứa lượt',config.view_path||'')}${s('view_auth','Xác thực API',auth,config.view_auth||'query')}${f('view_header','Tên header',config.view_header||'')}<p class="note">Header/Bearer: Secret <code>${esc(p?.view_secret_name||ownSecret+'_VIEW')}</code>. Không có thì để trống, Admin đối soát.</p></details>
 <button class="btn sm" type="submit">Lưu cấu hình API</button></form>`;
}
function sourceSettingsForm(source={},sources=[]){
 const name=source.name||'Nguồn mới',label=esc(name),code=source.id?'saved-'+source.id:'draft';
 const unique=(html,key)=>html.replace('for="'+esc(key)+'"','for="source-'+esc(code)+'-'+esc(key)+'"').replace('id="'+esc(key)+'"','id="source-'+esc(code)+'-'+esc(key)+'"');
 const f=(key,...args)=>unique(field(key,...args),key),s=(key,...args)=>unique(select(key,...args),key);
 const authChoices=[['query','Không cần key / {token} trong URL'],['header','Header X-API-Key (hoặc X-…)'],['bearer','Authorization: Bearer']];
 const secret=source.secret_name||'LINK_PROVIDER_TOKEN_MÃ_NGUỒN_VIẾT_HOA',viewSecret=source.id?'LINK_PROVIDER_TOKEN_'+source.id.toUpperCase()+'_VIEW':'LINK_PROVIDER_TOKEN_MÃ_NGUỒN_VIEW';
 return `<details class="source-entry" name="admin-link-source" data-source-entry data-source-id="${esc(source.id||'')}" ${source.id?'':'id="new-link-source" hidden'}><summary><strong>${source.id?label:'＋ Thêm nguồn mới'}</strong>${source.id?`<span class="source-state">${source.create_ready?'Đủ cấu hình tạo link':'Chưa đủ cấu hình'}</span>` : ''}</summary>
 <div class="source-body">
 ${source.id?`<p class="source-identity">Đang quản lý: <strong>${label}</strong> · <code>${esc(source.code||source.id)}</code></p>`:''}
 ${source.id?`<details class="source-part"><summary>${label} · Đổi mã / tên nguồn</summary><div class="source-part-body"><form data-form="link-source-identity"><input type="hidden" name="id" value="${esc(source.id)}">${f('code','Mã nguồn',source.code||source.id,'required maxlength="32"')}${f('name','Tên nhà cung cấp',source.name,'required maxlength="80"')}<p class="note">Đổi mã và tên hiển thị không đổi khóa nội bộ, Secret Cloudflare, lịch sử hoặc hạn mức.</p><button class="btn sm" type="submit">Lưu mã và tên</button></form></div></details>`:''}
 <details class="source-part" data-source-api-group data-base-api ${source.id?'':'open'}><summary>${esc(sourceApiLabel(source,'Cấu hình API và Secret'))}</summary><div class="source-part-body">
 ${Object.keys(source.profiles||{}).length?s('edit_saved_api','Cấu hình đang sửa',sourceTestChoices(source).map(([method,title])=>[method,title]),''):''}
 <form data-source-edit-panel="" data-form="link-source-save" data-source-name="${label}" data-secret-owners="${esc(JSON.stringify(sources.filter(x=>!x.shared_secret_id).map(x=>({id:x.id,name:x.name,host:x.host,secret_name:x.secret_name,token_configured:x.token_configured}))))}">
 ${source.id?'':'<input type="hidden" name="create_only" value="1">'}
 ${source.id?`<input type="hidden" name="id" value="${esc(source.id)}"><input type="hidden" name="name" value="${esc(source.config_name||source.name)}">`:`${f('id','Mã nguồn','','required maxlength="32"')}${f('name','Tên nhà cung cấp','','required maxlength="80"')}`}
 ${f('host','Tên miền API',source.host||'','required placeholder="example.com"')}
 ${f('short_host','Tên miền link rút gọn',source.short_host||'','placeholder="example.com"')}
 <p class="note">Đổi loại API và URL ngay tại đây rồi lưu. Không cần tạo nguồn mới. Nhiệm vụ dùng API chính sẽ dùng cấu hình mới; kiểm tra lại nhiệm vụ đã chọn loại API riêng.</p>
 ${s('create_method','Loại API (có thể đổi trực tiếp)',[['auto','Tự mô tả theo phản hồi'],['developer','Developer API'],['quick','Quick Link'],['other','API khác']],source.create_method||'auto')}
 ${f('create_url','API GET tạo link',source.create_url||'','placeholder="https://.../?api={token}&url={destination}"')}
 <p class="note">Nguồn hỗ trợ nhãn riêng: thêm <code>&amp;label={label}</code> để tự tạo nhãn đối soát mỗi phiên.</p>
 ${s('create_format','Kiểu phản hồi tạo link',[['json','JSON — thường là Developer API'],['text','Link dạng chữ — thường là Quick Link'],['redirect','Chuyển hướng HTTP — Từ khóa PCS']],source.create_format||'json')}
 ${s('create_auth','Xác thực API',authChoices,source.create_auth||'query')}
 ${f('create_header','Tên header (nếu chọn Header)',source.create_header||'','placeholder="X-API-Key"')}
 <div data-source-json-fields ${['text','redirect'].includes(source.create_format)?'hidden':''}>${f('short_path','Trường JSON chứa link',source.short_path||'','placeholder="shortenedUrl hoặc data.short_url"')}
 ${f('alias_path','Trường JSON chứa alias (tùy chọn)',source.alias_path||'','placeholder="data.alias"')}</div>
 ${s('shared_secret_id','Secret tạo link',sharedSecretChoices(sources,source.shared_secret_id,source.host,source.id),source.shared_secret_id||'')}
 <p class="note" data-secret-preview>Secret: <code>${esc(secret)}</code><br>${source.token_configured?'Đã có Secret.':'Chưa xác nhận Secret.'} Một nguồn có thể dùng chung Secret cho nhiều nguồn cùng tên miền API.</p>
 <details class="source-part"><summary>API kiểm tra lượt (tùy chọn)</summary><div class="source-part-body">
 <p class="note">Không có API kiểm tra lượt: để trống mục này và chọn Admin đối soát khi tạo nhiệm vụ.</p>
 ${f('view_url','API GET kiểm tra lượt (JSON)',source.view_url||'','placeholder="https://.../api/view/{alias}"')}
 ${f('view_path','Trường JSON chứa lượt hợp lệ',source.view_path||'','placeholder="views, data.views hoặc data.chart.*.views"')}
 ${s('view_auth','Xác thực API',authChoices,source.view_auth||'query')}
 ${f('view_header','Tên header (nếu chọn Header)',source.view_header||'','placeholder="X-API-Key"')}
 <details class="source-help"><summary>Hướng dẫn Secret và trường dữ liệu</summary><p class="note">Header/Bearer dùng Secret riêng <code>${esc(viewSecret)}</code>. ${source.view_auth?(source.view_token_configured?'Đã có key kiểm tra lượt.':'Chưa có key kiểm tra lượt.'):''} Với {token} trong URL, dùng Secret tạo link. data.chart.*.views cộng các dòng của kỳ thống kê API trả về; không mặc định là lượt được tính tiền.</p></details>
 </div></details>
 <button class="btn sm source-save" type="submit">Lưu cấu hình API</button></form>
 ${sourceMethods.filter(([method])=>source.profiles?.[method]).map(([method,title])=>sourceProfileForm(source,method,title,sources)).join('')}
 </div></details>
 ${source.id?`<details class="source-part"><summary>Kiểm tra kết nối</summary><div class="source-part-body">
 <form data-form="link-source-test" data-source-name="${label}" data-test-apis="${esc(JSON.stringify(sourceTestChoices(source).map(([method,title,config])=>({method,title,view:Boolean(config.view_url&&config.view_path)}))))}"><input type="hidden" name="id" value="${esc(source.id)}">
 ${s('profile_method','API cần kiểm tra',sourceTestChoices(source).map(([method,title])=>[method,title]),'')}
 ${s('kind','Loại kiểm tra',[['create','Tạo link kiểm thử (không thưởng)'],...(source.view_url&&source.view_path?[['view','Kiểm tra view']]:[])],'create')}
 <p class="note">Kiểm tra đúng API đã chọn và đã lưu. Tạo link thật, không thưởng.</p>
 <div data-test-alias hidden>${f('alias','Alias (khi kiểm tra view)','','placeholder="Alias thật đã có"')}</div>
 <button class="btn alt sm" type="submit">Kiểm tra API đã chọn</button><pre data-source-result role="status" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></form></div></details>
 <details class="source-part source-danger"><summary>${label} · Xóa nguồn</summary><div class="source-part-body"><button type="button" class="btn danger sm" data-action="delete-link-source" data-id="${esc(source.id)}" data-name="${label}">Xóa ${label}</button></div></details>`:''}
 </div></details>`;
}
async function adminSources(){
 const d=await api('/api/admin/link-sources'),sources=d.sources||[];
 return `${heading('Nguồn API','Quản lý từng đối tác, độc lập với danh sách nhiệm vụ.')}
 <div class="btn-row"><button type="button" class="btn" data-action="add-link-source">＋ Thêm nguồn</button><button type="button" class="btn alt" data-go="admin-tasks">Nhiệm vụ</button></div>
 <section class="card section" id="link-source-manager"><div class="ops-metrics"><div><small>Tổng nguồn</small><b>${sources.length}</b></div><div><small>Đủ cấu hình tạo link</small><b>${sources.filter(s=>s.create_ready||Object.values(s.profiles||{}).some(p=>p.create_ready)).length}</b></div></div>
 <label class="admin-search-label">Tìm nguồn<input type="search" id="source-search" placeholder="Tên hoặc mã nguồn" autocomplete="off"></label>
 ${sources.length?sources.map(source=>sourceSettingsForm(source,sources)).join(''):'<p class="note">Chưa thêm nguồn nào.</p>'}${sourceSettingsForm({},sources)}</section>`;
}
function showSavedSourceEditor(entry,profile=''){
 const group=entry.querySelector('[data-source-api-group]');if(!group)return;
 const choice=group.querySelector('[name="edit_saved_api"]');
 if(choice)choice.value=profile;
 for(const panel of group.querySelectorAll('[data-source-edit-panel]'))panel.hidden=panel.dataset.sourceEditPanel!==profile;
}
function reopenSource(id,profile=''){
 const entry=[...app.querySelectorAll('[data-source-entry]')].find(e=>e.dataset.sourceId===id);
 if(!entry)return;
 entry.open=true;
 if(entry.querySelector('[data-source-api-group]'))entry.querySelector('[data-source-api-group]').open=true;
 showSavedSourceEditor(entry,profile||'');
 entry.scrollIntoView({block:'start'});
}
async function adminTasks(){
 const [d,s]=await Promise.all([api('/api/admin/tasks'),api('/api/admin/link-sources')]);state.adminTasks=d.tasks;
 const sources=s.sources||[];
 const category=state.adminTaskFilter;
 const selected=d.tasks.filter(t=>t.category===category);
 const retired=d.tasks.filter(t=>!['app','link','gmail'].includes(t.category));
 const edit=state.taskEdit?selected.find(x=>x.id===state.taskEdit):null;
 const rows=selected.map(t=>{
  const max=Math.max(1,Math.min(20,Number(t.link_24h_limit)||1));
  const quota=t.category==='gmail'?(Number(t.gmail_daily_limit)>0?fmt(t.gmail_daily_limit)+' lượt/thành viên/ngày':'Không giới hạn lượt gửi'):t.category==='link'?(max>1||t.repeat_policy==='daily'?max+' lượt/ngày':'1 lượt/tài khoản'):(t.repeat_policy==='daily'?'1 lượt/ngày':'1 lượt/tài khoản');
  const provider=t.category==='link'&&t.link_source_id?(sources.find(s=>s.id===t.link_source_id)?.name||t.link_source_id):'';
  const mode=t.category==='link'?(t.link_source_creation==='api'?(sourceMethods.find(([method])=>method===t.link_source_method)?.[1]||sourceCreationLabel(sources.find(s=>s.id===t.link_source_id))):'Link thủ công'):t.category==='gmail'?'Gmail':'App';
  return `<article class="admin-task-item" data-admin-status="${t.coming_soon?'soon':t.is_active?'active':'suspended'}">
   <div class="admin-task-top"><strong class="admin-task-name">${esc(t.title)}</strong><span class="chip ${t.coming_soon?'pending':t.is_active?'active':'suspended'}">${t.coming_soon?'Sắp mở':t.is_active?'Hoạt động':'Tắt / nháp'}</span></div>
   <div class="admin-task-metrics"><strong>${fmt(t.reward)} Lúa</strong><span>${esc(quota)}</span></div>
   <div class="admin-task-today">Hôm nay: ${fmt(t.submitted_today)} gửi · ${fmt(t.pending_today)} chờ duyệt</div>
   <details class="admin-task-info"><summary>Chi tiết · ${esc(provider?provider+' · '+mode:mode)}</summary><div class="small muted">${t.category==='gmail'?quota:t.repeat_policy==='daily'?'Lặp hằng ngày':'Mỗi tài khoản một lần'} · ${t.review_mode==='manual'?'Admin xét duyệt':'Tự động'}
   ${t.category==='link'&&t.link_source_id?`<div>Kiểm tra: ${esc(({manual:'Admin đối soát',api_view:'API kiểm tra lượt',api_auto:'API tự động xét thưởng'})[t.link_source_verification]||'Admin đối soát')}</div>`:''}
   ${t.category==='link'&&t.review_mode!=='manual'?'<div class="red">⚠ Link tự quay về cần duyệt tay; không cộng Lúa chỉ bằng CAPTCHA.</div>':''}</div></details>
   <div class="admin-task-actions"><button type="button" class="btn alt sm" data-action="edit-task" data-id="${esc(t.id)}">Sửa</button>
   ${t.category==='link'?`<button type="button" class="btn alt sm" data-action="copy" data-value="${esc(location.origin+'/verify-link?link_return='+encodeURIComponent(t.id))}">Sao chép đích</button>`:''}
   <button type="button" class="btn danger sm" data-action="delete-task" data-id="${esc(t.id)}" data-title="${esc(t.title)}">Xóa</button></div>
  </article>`;
 });
 return `${heading('Quản lý nhiệm vụ','Cấu hình phần thưởng, số lượt và trạng thái hiển thị đúng trên thẻ nhiệm vụ thành viên.')}
 <div class="task-filter-row">${[['link','🔗 Link rút gọn'],['app','📱 App'],['gmail','✉ Gmail']].map(([value,label])=>`<button type="button" class="btn ${category===value?'':'alt'}" data-action="admin-task-filter" data-filter="${value}">${label}</button>`).join('')}</div>
 <div class="btn-row section"><button type="button" class="btn alt" data-action="admin-open-reviews">Duyệt nhiệm vụ ${{link:'Link',app:'App',gmail:'Gmail'}[category]}</button></div>
 <details class="card admin-fold" ${edit?'open':''}><summary>${edit?'✎ Chỉnh sửa nhiệm vụ':'+ Tạo nhiệm vụ mới'}</summary>${taskForm(edit||{},sources)}</details>
 ${category==='link'?'<button type="button" class="btn alt sm section" data-go="admin-sources">↗ Quản lý nguồn API</button>':''}
 <section class="section admin-tasks-panel"><h3>Nhiệm vụ đã tạo (${selected.length})</h3><div class="admin-task-list">${rows.length?rows.join(''):empty('Chưa có nhiệm vụ','Tạo nhiệm vụ mới ở phía trên.')}</div></section>
 ${retired.length?`<details class="card section"><summary>Lưu trữ nhiệm vụ cũ (${retired.length})</summary><p class="note">Không hiển thị cho thành viên. Giữ lịch sử và dữ liệu cũ.</p>${retired.map(t=>`<p>${esc(t.title)} · ${esc(t.category)}</p>`).join('')}</details>`:''}`;
}
async function adminUsers(){
 const d=await api('/api/admin/users');
 return `${heading('Quản lý thành viên','Tra cứu tài khoản, số Lúa và tình trạng sử dụng.')}<section class="card admin-users-panel"><div class="admin-record-list">${d.users.length?d.users.map(u=>`<article class="admin-record" data-admin-status="${esc(u.status)}">
 <div class="admin-record-head"><div class="admin-record-person"><strong>${esc(u.name)}</strong><small>${esc(u.email)}</small></div><div class="admin-record-value"><strong>${fmt(u.balance)} Lúa</strong>${chip(u.status)}</div></div>
 <div class="admin-record-meta">${u.status==='suspended'?(u.suspension_type==='confirmed'?'🚫 Khóa vĩnh viễn':'⚠ Tạm khóa – Đang xác minh'):esc(dt(u.created_at))}</div>
 <details class="admin-record-detail"><summary>Chi tiết IP & quản lý tài khoản</summary><div class="admin-record-extra"><small>Ngày đăng ký: ${dt(u.created_at)}</small><div>IP đăng ký: ${adminIP(u.joined_ip,u.ipv4_observation)}</div>${u.role==='admin'?'Admin':`<div class="btn-row">
  ${u.status==='active'?`
   <button class="btn alt sm" data-action="view-fraud-account" data-id="${esc(u.id)}">🔎 Xem rủi ro</button>
   <button class="btn alt sm" data-action="change-user" data-id="${esc(u.id)}" data-status="suspended" data-lock-type="review">⚠ Tạm khóa</button>
   <button class="btn danger sm" data-action="change-user" data-id="${esc(u.id)}" data-status="suspended" data-lock-type="confirmed">⛔ Khóa vĩnh viễn</button>`:`
   ${u.suspension_type!=='confirmed'?`<button class="btn danger sm" data-action="change-user" data-id="${esc(u.id)}" data-status="suspended" data-lock-type="confirmed">⛔ Khóa vĩnh viễn</button>`:''}
   <button class="btn alt sm" data-action="view-fraud-account" data-id="${esc(u.id)}">🔎 Xem rủi ro</button>
   <button class="btn alt sm" data-action="change-user" data-id="${esc(u.id)}" data-status="active" data-lock-type="${esc(u.suspension_type||'review')}">Mở khóa</button>`}
  </div>`}
  ${u.status==='suspended'?`<div class="small muted">${u.suspension_type==='confirmed'?'<strong class="red">🚫 Khóa vĩnh viễn – Đã xác minh vi phạm</strong>':'⚠ Tạm khóa – Đang xác minh'}<div>Lý do: ${esc(u.suspension_reason||'Đang xác minh')}</div>${u.suspension_type==='confirmed'&&u.suspension_evidence?`<div>Bằng chứng Admin lưu: ${esc(u.suspension_evidence)}</div>`:''}</div>`:''}</div></details>
 </article>`).join(''):empty('Chưa có thành viên')}</div></section>`;
}
function renderLinkReviewStatus(c){
 if(c.category!=='link'||c.status!=='pending')return '';
 const evidence=String(c.evidence||'');
 if(!evidence.startsWith('[LINK_RETURN_V1]'))return '';
 let label='';
 if(evidence.includes('[LINK_RISK_HOLD_V1]'))label='Cần Admin đối soát · có dấu hiệu rủi ro';
 else if(evidence.includes('[LINK_RETURN_FAST_V1]'))label='Cần Admin đối soát · phiên đặc biệt';
 else if(evidence.includes('[LINK_RETURN_RECOVERED_V1]')&&(c.link_verification_mode!=='api_auto'||c.auto_recovery_window_ok!==1))label='Cần Admin đối soát · phiên ngoài điều kiện tự duyệt';
 else if(c.auto_retry_stopped===1||c.auto_retry_stopped===true)label='Cần Admin đối soát · máy đã dừng kiểm tra lại';
 else if(c.link_verification_mode==='api_auto'&&c.auto_retry_window_open===0)label='Cần Admin đối soát · đã quá 72 giờ';
 else if(c.link_verification_mode==='api_auto')label=evidence.includes('[LINK_RETURN_RECOVERED_V1]')?'Phiên khôi phục · máy tự đối soát lại':'Nguồn tự đối soát · chưa xác nhận duyệt';
 else if(c.link_verification_mode==='api_view')label='Cần Admin duyệt · có Check View';
 else if(c.link_verification_mode==='manual'||c.link_verification_mode===null)label='Cần Admin đối soát thủ công';
 else label='Chưa tải được chế độ đối soát';
 const stamp=Number(c.auto_retry_last);
 const validStamp=Number.isFinite(stamp)&&stamp>0&&stamp<=8640000000000000;
 const last=validStamp?new Date(stamp).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'';
 const view=Number.isInteger(c.auto_retry_views)&&c.auto_retry_views>=0?' · View gần nhất: '+fmt(c.auto_retry_views):' · Chưa có kết quả view';
 const detail=last?'Máy ghi nhận xử lý lúc '+last+view:c.link_verification_mode==='api_auto'?'Chưa có bản ghi kiểm tra lại; điều kiện tự duyệt vẫn cần được xác minh.':'';
 return '<p class="small muted"><strong>'+esc(label)+'</strong>'+(detail?' · '+esc(detail):'')+'</p>';
}
function renderReviewCheckView(c){
 // Read only the server-recorded provider audit, never infer alias from member input.
 const evidence=String(c.evidence||'');
 if(c.category!=='link'||!evidence.startsWith('[LINK_RETURN_V1]'))return '';
 const match=evidence.match(/; Nguồn: ([a-z0-9_]{1,32}); Alias: ([A-Za-z0-9_-]{1,128}); View API: ([0-9]+|Chưa xác nhận) \(chờ đối soát doanh thu\)/);
 if(!match)return '<p class="small muted">Mã Check View: Chưa ghi nhận</p>';
 const [,source,alias,views]=match;
 const label=/^(?:[A-HJ-NP-Z2-9]{6}|LUA[a-f0-9]{32})$/.test(c.link_reconcile_label||'')?c.link_reconcile_label:'';
 const labelRow=label?`<div class="review-view-code"><strong>Nhãn đối soát:</strong> <code style="overflow-wrap:anywhere;word-break:break-all">${esc(label)}</code><button type="button" class="btn alt sm" data-action="copy-reconcile-label" data-value="${esc(label)}" aria-label="Sao chép nhãn đối soát">📋 Sao chép</button></div><small class="muted">Đối chiếu lượt và thu nhập theo nhãn bên nhà cung cấp.</small>`:'';
 return `<div class="review-view-compact"><div class="review-view-label"><strong>Mã Check View</strong><small>${esc(source.toUpperCase())} · View API lúc xác minh: ${esc(views)}</small></div><div class="review-view-code"><code>${esc(alias)}</code><button type="button" class="btn alt sm" data-action="copy-check-view" data-value="${esc(alias)}" aria-label="Sao chép mã Check View">📋 Sao chép</button>${c.id?`<button type="button" class="btn sm" data-action="review-check-view" data-id="${esc(c.id)}">Check View</button>`:""}</div>${labelRow}<div class="review-view-result" data-review-view-result role="status" aria-live="polite"></div></div>`;
}
function reviewIPType(ip){return String(ip||'').includes(':')?'IPv6':/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip||'')?'IPv4':'IP';}
function renderReviewIPv4(observation,stage,rawIP){
 const label='IPv4 '+stage;
 if(!observation?.ip)return String(rawIP||'').includes(':')?`<div class="small muted">${label}: Chưa ghi nhận</div>`:'';
 if(observation.source==='cloudflare')return ''; // Already displayed as the direct IP.
 return `<div class="admin-task-ip"><strong>${label}:</strong> <code>${esc(observation.ip)}</code> <button type="button" class="btn alt sm" data-action="copy-ip" data-value="${esc(observation.ip)}" aria-label="Sao chép ${label}">📋</button><div class="small muted">Trình duyệt báo · ${dt(observation.at)} · Tham khảo</div></div>`;
}
async function adminReviews(){
 const category=state.adminReviewFilter;
 const status=state.adminReviewStatus;
 const retryOnly=category==='app'&&status==='rejected'&&state.adminReviewRetryOnly;
 const taskId=state.adminReviewTask||'';
 const d=await api('/api/admin/reviews?category='+encodeURIComponent(category)+'&status='+encodeURIComponent(status)+'&page='+state.adminReviewPage+(retryOnly?'&retry_only=1':'')+(taskId?'&task_id='+encodeURIComponent(taskId):''));
 const scopeLabel=({link:'Link',app:'App',gmail:'Gmail',archive:'Lưu trữ'})[category];
 const filtered=d.reviews.filter(c=>c.status===status&&(category==='archive'?!['link','app','gmail'].includes(c.category):c.category===category));
 const page=Number(d.page)||1,pageSize=Number(d.page_size)||150,total=Number(d.total)||0,pages=Math.max(1,Math.ceil(total/pageSize));
 const statusLabels={pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Từ chối'};
 const pendingReturns=d.reviews.filter(c=>c.status==='pending'&&String(c.evidence||'').startsWith('[LINK_RETURN_V1]')).length;
 const fastReturns=d.reviews.filter(c=>c.status==='pending'&&String(c.evidence||'').includes('[LINK_RETURN_FAST_V1]')).length;
 return `${heading('Duyệt bằng chứng','Chọn loại nhiệm vụ cần xử lý.')}
 <div class="task-filter-row">${[['link','🔗 Link'],['app','📱 App'],['gmail','✉ Gmail'],['archive','Lưu trữ']].map(([value,label])=>`<button class="btn ${category===value?'':'alt'}" data-action="admin-review-filter" data-filter="${value}">${label}</button>`).join('')}</div>
 <div class="task-filter-row section" role="group" aria-label="Trạng thái duyệt nhiệm vụ">${Object.entries(statusLabels).map(([value,label])=>`<button type="button" class="btn ${status===value?'':'alt'}" aria-pressed="${status===value}" data-action="admin-review-status" data-status="${value}">${label} (${fmt(d.status_counts?.[value]||0)})</button>`).join('')}</div>
 ${category==='link'&&status==='pending'?`
 <details class="card section review-guidance"><summary>⚠️ Hướng dẫn đối soát · ${fmt(fastReturns)} lượt quay về nhanh</summary><div class="callout section">🔗 <strong>${fmt(pendingReturns)} lượt quay về đang chờ đối soát</strong> trong danh sách đang tải. <strong>${fmt(fastReturns)} lượt bị đánh dấu quay về quá nhanh.</strong> Đây là tín hiệu cần kiểm tra, không phải bằng chứng gian lận. Khách chưa được cộng Lúa; chỉ duyệt khi có đối soát nguồn thu hợp lệ.</div>
 <div class="callout section"><strong>Đối chiếu với Lentopone / nhà cung cấp khác:</strong> so cùng nhiệm vụ, IP và mốc giờ Việt Nam; tham khảo loại máy và trình duyệt. Có thể sao chép từng IP. Loại thiết bị lấy từ User-Agent (có thể giả), còn IP chung mạng không chứng minh cùng một người. <strong>Không tự duyệt</strong> chỉ dựa trên các dấu hiệu này hoặc việc quay về trang đích.</div>
 <div class="callout section"><strong>Link tự quay về:</strong> “Đã truy cập trang đích” chỉ là tín hiệu kỹ thuật. Không đọc được mã đã nhập trên dịch vụ rút gọn và không có xác nhận doanh thu. Phải kiểm tra nguồn tiền hợp lệ trước khi duyệt Lúa.</div></details>`:''}${status==='pending'?'<div class="callout section">🔒 Hồ sơ chờ duyệt được bảo vệ, không thể xóa.</div>':retryOnly?'<div class="callout section">Chỉ hiển thị bản ghi tối thiểu để cho phép làm lại App. Ảnh và nội dung bằng chứng đã bị xóa vĩnh viễn.</div>':`<div class="callout section"><strong>Dọn hồ sơ ${statusLabels[status]} · ${scopeLabel}</strong><p class="small">Xóa vĩnh viễn ảnh và nội dung bằng chứng, bỏ hồ sơ khỏi danh sách này. Giữ dữ liệu tối thiểu phục vụ số Lúa, lịch sử và chống trùng lượt. Không xóa mục khác.</p>
 ${taskId?'<p class="note">Bỏ lọc nhiệm vụ để sử dụng chức năng dọn toàn bộ loại hồ sơ.</p>':Number(d.processed_evidence_count)>0?`<button type="button" class="btn danger sm proof-delete-all" data-action="erase-all-processed-evidence" data-status="${status}" data-category="${category}" data-count="${Number(d.processed_evidence_count)}">🗑 Dọn bằng chứng trực tiếp (${fmt(d.processed_evidence_count)})</button>`:'<p class="note">Không có hồ sơ cần dọn trong mục này.</p>'}</div>`}
 ${category==='app'&&status==='rejected'?`<div class="section"><button class="btn alt sm" data-action="admin-review-retry-only">${retryOnly?'‹ Trở lại danh sách Từ chối':'Quản lý lượt App đã khóa sau khi dọn'}</button></div>`:''}
 <section class="card section admin-reviews-panel"><form data-form="review-task-filter" class="review-task-filter"><label for="review-task-id">Lọc theo nhiệm vụ (toàn bộ dữ liệu)</label><select id="review-task-id" name="task_id"><option value="">Tất cả nhiệm vụ</option>${(d.task_options||[]).map(t=>`<option value="${esc(t.id)}" ${taskId===t.id?'selected':''}>${esc(t.title)} (${fmt(t.n)})</option>`).join('')}</select><button type="submit" class="btn alt sm">Lọc</button></form><div class="admin-review-search-wrap"><label for="admin-review-search">🔎 Tìm nhanh trong danh sách đã tải</label><input id="admin-review-search" type="search" placeholder="Tên, email, nhiệm vụ, IP, loại thiết bị…" autocomplete="off"><p class="small muted">${statusLabels[status]}: ${fmt(total)} hồ sơ • Trang ${fmt(page)}/${fmt(pages)} • Tìm trong trang hiện tại.</p></div>
 ${filtered.length?`<div class="review-compact-list">${filtered.map(c=>`<article class="review-compact-item">
 <div class="review-compact-top"><div class="review-person"><strong>${esc(c.name)}</strong><small>${esc(c.email)}</small></div><div class="review-reward"><strong>${fmt(c.reward)} Lúa</strong>${chip(c.status)}</div></div>
 <div class="review-compact-meta"><strong>${esc(c.title)}</strong><span>${dt(c.created_at)}</span></div>
 ${c.category==='gmail'?gmailReviewCredentials(c):''}
 ${c.partner_link?`<div class="review-return-line"><strong>PubCrypto · ${esc(['Chờ xác nhận','Đối tác xác nhận','Đối tác từ chối'][c.reported_status]||'Chưa rõ')}</strong><small>Giao dịch: ${esc(c.trans_id)} · Sub ID: ${esc(c.sub)}</small></div>`:''}
 ${c.evidence_removed?'<span class="small muted">🗑 Bằng chứng đã được xóa</span>':c.has_photo?`<div class="review-photo-line"><span>📷 Đã gửi ảnh</span><button class="btn alt sm" data-action="view-photo" data-id="${esc(c.id)}" data-note="${esc(c.evidence||'')}">Xem ảnh</button></div>`:String(c.evidence||'').startsWith('[LINK_RETURN_V1]')?`<div class="review-return-line"><strong class="green">🔗 Đã quay về và giải phép tính</strong>${c.status==='pending'?'<small>Chưa xác nhận doanh thu</small>':''}</div>${renderLinkReviewStatus(c)}${renderReviewCheckView(c)}`:''}
 ${String(c.evidence||'').includes('[LINK_RETURN_FAST_V1]')?`<p class="review-fast-warning admin-link-risk-warning">⚠️ Quay về quá nhanh · cần đối soát riêng</p>`:''}
 ${String(c.evidence||'').includes('[LINK_RISK_HOLD_V1]')?'<p class="review-fast-warning">⚠️ Ưu tiên đối soát · tạm giữ tự động cộng Lúa</p>':''}
 <details class="review-more"><summary>Chi tiết IP, thiết bị & bằng chứng</summary>
 ${c.category==='link'&&!c.partner_link?`<div class="admin-task-audit">
  <div><strong>📱 Mở:</strong> ${esc(c.started_device)}</div>
  <div><strong>📱 Gửi:</strong> ${esc(c.submitted_device)}</div>
  <div><strong>🕒 Bắt đầu:</strong> ${dt(c.started_at)}</div>
  <div><strong>🕒 Gửi xác minh:</strong> ${dt(c.submitted_at)}</div>
  <div class="admin-task-ip"><strong>${reviewIPType(c.started_ip)} bắt đầu:</strong> <code>${esc(c.started_ip||'Chưa ghi nhận')}</code> ${c.started_ip?`<button type="button" class="btn alt sm" data-action="copy-ip" data-value="${esc(c.started_ip)}" aria-label="Sao chép IP lúc bắt đầu">📋</button>`:''}</div>
  ${renderReviewIPv4(c.started_ipv4,'bắt đầu',c.started_ip)}
  <div class="admin-task-ip"><strong>${reviewIPType(c.submitted_ip)} gửi:</strong> <code>${esc(c.submitted_ip||'Chưa ghi nhận')}</code> ${c.submitted_ip?`<button type="button" class="btn alt sm" data-action="copy-ip" data-value="${esc(c.submitted_ip)}" aria-label="Sao chép IP lúc gửi">📋</button>`:''}</div>
  ${renderReviewIPv4(c.submitted_ipv4,'gửi',c.submitted_ip)}
  <details class="admin-task-audit-detail"><summary>Chi tiết phiên / mã trình duyệt</summary>
    <div class="small"><strong>Mã phiên:</strong> <code>${esc(c.attempt_id||'Chưa ghi nhận')}</code></div>
    <div class="small"><strong>Mã lúc mở:</strong> <code>${esc(c.started_device_code||'Chưa ghi nhận')}</code></div>
    <div class="small"><strong>Mã lúc gửi:</strong> <code>${esc(c.device_code||'Chưa ghi nhận')}</code></div>
    <p class="small muted">Mã trình duyệt không phải IMEI hay bằng chứng thiết bị vật lý.</p>
  </details>
 </div>`:''}
 <div class="review-proof-full"><strong>Bằng chứng / ghi nhận phiên</strong><p>${esc(c.evidence_removed?'Đã xóa bằng chứng':c.evidence||'(không có)')}</p></div>
 </details>
 <div class="review-compact-actions">${c.partner_link?((c.status==='pending'&&c.reported_status===0)?`<div class="btn-row section"><button type="button" class="btn sm" data-action="pubcrypto-reconcile" data-id="${esc(c.trans_id)}" data-status="1" data-amount="${esc(c.reward)}" data-manual-pending="1">Duyệt thủ công</button><button type="button" class="btn danger sm" data-action="pubcrypto-reconcile" data-id="${esc(c.trans_id)}" data-status="2" data-amount="${esc(c.reward)}" data-manual-pending="1">Từ chối</button></div>`:(c.status==='pending'&&[1,2].includes(c.reported_status))||(c.status==='approved'&&c.reported_status===2)?`<button class="btn sm ${c.reported_status===2?'danger':''}" data-action="pubcrypto-reconcile" data-id="${esc(c.trans_id)}" data-status="${c.reported_status}" data-amount="${esc(c.reward)}">${c.reported_status===1?'Duyệt sau đối soát':'Xác nhận từ chối / thu hồi'}</button>`:'<p class="note">Hồ sơ đối tác được lưu để đối soát.</p>'):c.status==='pending'?`<div class="btn-row section"><button class="btn sm" data-action="review" data-colorsort="${c.evidence==='COLOR_SORT_NO_PHOTO_V1'?'1':'0'}" data-id="${esc(c.id)}" data-status="approved" data-return-signal="${String(c.evidence||'').startsWith('[LINK_RETURN_V1]')?'1':'0'}" data-fast-return="${String(c.evidence||'').includes('[LINK_RETURN_FAST_V1]')?'1':'0'}" data-risk-hold="${String(c.evidence||'').includes('[LINK_RISK_HOLD_V1]')?'1':'0'}">${String(c.evidence||'').startsWith('[LINK_RETURN_V1]')?'Duyệt sau đối soát':'Duyệt'}</button><button class="btn danger sm" data-action="review" data-id="${esc(c.id)}" data-status="rejected" data-return-signal="${String(c.evidence||'').startsWith('[LINK_RETURN_V1]')?'1':'0'}" data-app="${c.category==='app'?'1':'0'}">${c.category==='app'?'Từ chối · Khóa lượt':'Từ chối'}</button>${c.category==='app'?`<button class="btn alt sm" data-action="review" data-id="${esc(c.id)}" data-status="rejected" data-app="1" data-retry="1">Từ chối · Cho làm lại</button>`:''}</div>`:`<div class="btn-row section">${c.status==='rejected'&&c.category==='app'&&!String(c.period_key||'').startsWith('app_retry_rejected:')?`<button class="btn alt sm" data-action="allow-app-retry" data-id="${esc(c.id)}">↻ Cho làm lại</button>`:''}${!retryOnly?`<button class="btn danger sm" data-action="erase-review-record" data-id="${esc(c.id)}" data-status="${status}" data-category="${category}">🗑 Xóa hồ sơ</button>`:''}</div>`}</div>
 </article>`).join('')}</div>`:empty('Không có nhiệm vụ '+statusLabels[status].toLowerCase(),'Chọn trạng thái khác hoặc tải lại danh sách.')}
 <div class="btn-row section"><button type="button" class="btn alt" data-action="admin-review-page" data-page="${page-1}" ${page<=1?'disabled':''}>‹ Trang trước</button><button type="button" class="btn alt" data-action="admin-review-page" data-page="${page+1}" ${page>=pages?'disabled':''}>Trang sau ›</button><button type="button" class="btn alt" data-action="admin-review-page" data-page="${page}">↻ Tải lại</button></div></section>`;
}
async function adminRewardAudit(){
 const source=state.rewardAuditSource||'',query=state.rewardAuditQuery||'',page=Number(state.rewardAuditPage)||1;
 const params=new URLSearchParams({page:String(page)});
 if(source)params.set('source_id',source);
 if(query)params.set('q',query);
 const d=await api('/api/admin/reward-audit?'+params.toString());
 const t=d.totals||{},pages=Number(d.pages)||1;
 const stat=(label,value,sub)=>'<article class="card" style="padding:12px;min-width:0"><small class="muted">'+esc(label)+'</small><strong style="display:block;font-size:1.25rem;margin-top:5px">'+fmt(value)+'</strong><small class="muted">'+esc(sub)+'</small></article>';
 const rows=(d.records||[]).map(x=>{
  const remaining=Number(x.unadjusted_lua)||0,balance=Number(x.wallet_balance)||0,max=Number(x.max_adjustable_now)||0;
  const action=max>0?'<button type="button" class="btn danger sm" data-action="reward-audit-adjust" data-kind="'+esc(x.kind)+'" data-record-id="'+esc(x.record_id)+'" data-remaining="'+remaining+'" data-balance="'+balance+'" data-max="'+max+'">Điều chỉnh / thu hồi</button>':remaining>0?'<span class="small muted">Chưa thể điều chỉnh · số dư ví không đủ</span>':'<span class="chip approved">Đã điều chỉnh đủ</span>';
  return '<article class="review-compact-item">'+
   '<div class="review-compact-top"><div class="review-person"><strong>'+esc(x.member_name||'Thành viên')+'</strong><small>'+esc(x.email||'')+'</small></div><div class="review-reward"><strong>'+fmt(x.credited_lua)+' Lúa</strong><span class="chip approved">Đã cộng vào ví</span></div></div>'+
   '<div class="review-compact-meta"><strong>'+esc(x.source_name||'Nguồn chưa rõ')+' · '+esc(x.task_title||'Nhiệm vụ')+'</strong><span>'+esc(dt(x.credited_at))+'</span></div>'+
   '<div class="small">Đã điều chỉnh: <strong>'+fmt(x.recovered_lua)+' Lúa</strong> · Còn chưa điều chỉnh theo khoản gốc: <strong>'+fmt(remaining)+' Lúa</strong></div>'+
   '<div class="small muted">Số dư ví chung hiện tại: '+fmt(balance)+' Lúa · Mức tối đa theo số dư hiện tại cho khoản này: '+fmt(max)+' Lúa</div>'+
   '<div class="review-compact-actions">'+action+'</div></article>';
 }).join('');
 return heading('Đối soát thưởng đối tác','Xem tài khoản nào đã được duyệt và số Lúa thực tế đã cộng, áp dụng cho nhiệm vụ thường và PubCrypto.')+
  '<div class="callout section"><strong>Lưu ý trước khi điều chỉnh:</strong> Chỉ điều chỉnh khi thành viên đã được thông báo và có căn cứ hoặc thỏa thuận phù hợp. Ví Lúa hiện là số dư chung, không tách riêng Lúa còn lại theo từng nguồn; số dư hiển thị không chứng minh khoản Lúa nào còn nguyên từ nguồn đó. Hệ thống chỉ cho điều chỉnh từng khoản đã thực cộng, giới hạn theo khoản gốc chưa điều chỉnh và số dư hiện tại, không tạo số dư âm.</div>'+
  '<div class="grid section" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px">'+
   stat('Hồ sơ đã cộng',t.records||0,'Số giao dịch thưởng thực tế')+
   stat('Thành viên',t.members||0,'Có nhận ít nhất một khoản')+
   stat('Tổng Lúa đã cộng',t.credited_lua||0,'Theo sổ ví gốc')+
   stat('Đã điều chỉnh',t.recovered_lua||0,'Theo sổ điều chỉnh riêng')+
   stat('Còn chưa điều chỉnh',t.unadjusted_lua||0,'Không đồng nghĩa còn trong ví')+
  '</div>'+
  '<section class="card section admin-reviews-panel"><form data-form="reward-audit-filter" class="review-task-filter">'+
   '<div class="field"><label for="reward-audit-source">Lọc theo nguồn</label><select id="reward-audit-source" name="source_id"><option value="">Tất cả nguồn</option>'+((d.sources||[]).map(x=>'<option value="'+esc(x.source_id)+'" '+(source===x.source_id?'selected':'')+'>'+esc(x.source_name)+' ('+fmt(x.records)+')</option>').join(''))+'</select></div>'+
   '<div class="field"><label for="reward-audit-query">Tìm thành viên hoặc nhiệm vụ</label><input id="reward-audit-query" name="q" value="'+esc(query)+'" placeholder="Tên, email hoặc tên nhiệm vụ"></div>'+
   '<button type="submit" class="btn alt sm">Lọc đối soát</button></form>'+
   '<div class="section"><button type="button" class="btn danger" data-action="reward-audit-bulk">Đối soát và thu hồi hàng loạt '+(source?'nguồn đang chọn':'tất cả nguồn')+'</button><p class="small muted">Thao tác hàng loạt áp dụng theo bộ lọc nguồn, không theo ô tìm kiếm. Hệ thống sẽ tính trước số Lúa thực tế có thể điều chỉnh theo số dư ví chung của từng thành viên và cho bạn xem lại trước khi xác nhận.</p></div>'+
   '<p class="small muted">Đang hiển thị '+fmt(d.records?.length||0)+' / '+fmt(d.total||0)+' hồ sơ · Trang '+fmt(d.page||1)+'/'+fmt(pages)+'. Mỗi dòng là một khoản thưởng đã ghi vào ví.</p>'+
   (rows?'<div class="review-compact-list">'+rows+'</div>':empty('Chưa có khoản thưởng phù hợp','Chọn nguồn khác hoặc xóa bộ lọc tìm kiếm.'))+
   '<div class="btn-row section"><button type="button" class="btn alt" data-action="reward-audit-page" data-page="'+(page-1)+'" '+(page<=1?'disabled':'')+'>‹ Trang trước</button><button type="button" class="btn alt" data-action="reward-audit-page" data-page="'+(page+1)+'" '+(page>=pages?'disabled':'')+'>Trang sau ›</button><button type="button" class="btn alt" data-action="reward-audit-page" data-page="'+page+'">↻ Tải lại</button></div></section>';
}
async function adminPayoutPage(){
 const [bank,card]=await Promise.all([adminWithdrawals(),adminCardRedemptionsPage({api,esc,heading,dt})]);
 const template=document.createElement('template');template.innerHTML=bank+card;
 const content=template.content,list=content.querySelector('.admin-withdrawals-panel .admin-record-list');
 if(!list)return bank+card;
 const cardPage=content.querySelector('.cards-admin');
 if(cardPage){
  for(const row of cardPage.querySelectorAll('.cards-admin-item')){row.classList.add('admin-record','payout-record');list.append(row);}
  const settings=cardPage.querySelector('.cards-admin-settings');if(settings)list.parentElement.before(settings);
  const warning=cardPage.querySelector('.cards-warning[role="note"]');if(warning)list.parentElement.before(warning);
  cardPage.remove();
 }
 const rows=Array.from(list.querySelectorAll('.admin-record'));rows.sort((a,b)=>String(b.dataset.createdAt||'').localeCompare(String(a.dataset.createdAt||'')));for(const row of rows)list.append(row);
 if(rows.length)for(const child of Array.from(list.children))if(!child.classList.contains('admin-record'))child.remove();
 return template.innerHTML;
}
async function adminWithdrawals(){
 const [d,riskData]=await Promise.all([api('/api/admin/withdrawals'),api('/api/admin/fraud-scores')]);
 const risks=new Map((riskData.profiles||[]).map(x=>[x.user_id,x]));
 return `${heading('Quản lý giao dịch','Rút tiền và đổi thẻ cào · duyệt trước khi thanh toán.')}
 <details class="card admin-record-detail"><summary>Quy trình thanh toán an toàn</summary><p class="note">Website chỉ ghi nhận yêu cầu và trạng thái. Chuyển tiền đúng thông tin, đối chiếu giao dịch thực tế rồi mới xác nhận đã thanh toán.</p></details>
 <section class="card section admin-withdrawals-panel"><div class="admin-record-list">${d.withdrawals.length?d.withdrawals.map(w=>`<article class="admin-record" data-admin-status="${esc(w.status)}" data-payout-status="${esc(w.status)}" data-payout-type="bank" data-created-at="${esc(w.created_at)}">
 <div class="admin-record-head"><div class="admin-record-person"><strong>${esc(w.name)}</strong><small>${esc(w.email)}</small></div><div class="admin-record-value"><strong>${fmt(w.vnd_amount)} ₫</strong><span class="payout-state">${esc(({pending:"Chờ duyệt",approved:"Đã duyệt",held:"Tạm giữ",rejected:"Từ chối",invalid_account:"Sai số tài khoản",paid:"Đã thanh toán"})[w.status]||w.status)}</span></div></div>
 <div class="admin-record-meta">${dt(w.created_at)} · ${esc((w.public_code||withdrawalCode(w.id)))}</div>
 <div class="admin-bank-line"><div><strong>${esc(w.payment_method==='zalopay'?'Ví ZaloPay':w.bank_name)}</strong><code>${esc(w.bank_account)}</code><small>${esc(w.bank_owner)}</small></div><button type="button" class="btn alt sm" data-action="copy" data-value="${esc(w.bank_account)}">📋 Sao chép</button></div>
 ${risks.get(w.user_id)?.level==='serious'?`<div class="admin-record-alert">⚠ Cần đối chiếu trước khi thanh toán • ${fmt(risks.get(w.user_id).score)}/100</div>`:''}
 ${w.account_status==='suspended'&&['pending','approved'].includes(w.status)?'<div class="admin-record-alert">🔒 Tạm dừng chi trả để xác minh tài khoản</div>':''}
 <details class="admin-record-detail"><summary>Chi tiết Lúa, phí & ghi chú</summary><div class="admin-record-extra"><div>Số Lúa rút: ${fmt(w.amount)} · Phí: ${fmt(w.fee_lua)}</div><div>Tổng giữ: ${fmt(Number(w.amount)+Number(w.fee_lua||0))} Lúa</div><div>${esc(w.admin_note||'Không có ghi chú')}</div></div></details>
 <div class="admin-record-actions">${['pending','approved','held'].includes(w.status)?`<div class="btn-row">${w.status==='held'?`<button class="btn alt sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="resume">Bỏ tạm giữ</button>`:w.status==='pending'?`<button class="btn sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="approved" data-risk-level="${esc(risks.get(w.user_id)?.level||'low')}" ${w.account_status==='suspended'?'disabled title="Tài khoản tạm khóa"':''}>Đã duyệt</button>`:`<button class="btn sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="paid" data-risk-level="${esc(risks.get(w.user_id)?.level||'low')}" ${w.account_status==='suspended'?'disabled title="Tài khoản tạm khóa"':''}>Đã thanh toán</button>`}${w.status!=='held'?`<button class="btn alt sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="held">Tạm giữ</button>`:''}<button class="btn danger sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="invalid_account">Sai số tài khoản</button><button class="btn danger sm" data-action="withdraw-admin" data-id="${esc(w.id)}" data-status="rejected">Từ chối</button></div>`:'—'}</div></article>`).join(''):empty('Chưa có yêu cầu rút tiền')}</div></section>`;
}
// Chỉ Admin mới gọi được API chi tiết; các tài khoản thành viên khác
// không thể đọc quan hệ mạng hay tài khoản của nhau.
async function showFraudAccount(userId){
 const {profile:p,window_days:days}=await api('/api/admin/fraud-account/'+encodeURIComponent(userId));
 const root=document.getElementById('modal-root');
 if(!root)return;
 const related=(list)=>(list||[]).length?
  list.map(a=>`<div class="small muted">• ${esc(a.email||a.name||a.user_id)}</div>`).join(''):
  '<div class="small muted">Không có tài khoản liên quan được ghi nhận.</div>';
 root.innerHTML=`<div class="modal-cover"><section class="modal fraud-account-modal" role="dialog"
  aria-modal="true" aria-label="Chi tiết chống gian lận theo tài khoản">
  <button class="close" type="button" data-action="close-modal" aria-label="Đóng">×</button>
  <h3>🔎 Báo cáo chống gian lận</h3>
  <p><strong>${esc(p.name)}</strong><div class="small muted">${esc(p.email)}</div></p>
  <div class="fraud-detail-score"><strong>${fmt(p.score)} / 100</strong> ${chip(p.level)} ${chip(p.status)}</div>
  <p class="note">Điểm rủi ro là cảnh báo để xác minh, không phải kết luận gian lận. Cảnh báo hết hạn mức Link chỉ dùng đối chiếu, không cộng điểm rủi ro. Thống kê kết nối trong ${fmt(days||30)} ngày qua.</p>
  <div class="fraud-detail-stats">
   <div><strong>${fmt(p.ip_count||0)}</strong><span>IP / dải mạng</span></div>
   <div><strong>${fmt(p.device_count||0)}</strong><span>Mã trình duyệt</span></div>
   <div><strong>${fmt(p.shared_device_accounts||0)}</strong><span>TK chung mã</span></div>
   <div><strong>${fmt(p.shared_ip_accounts||0)}</strong><span>TK chung mạng</span></div>
  </div>
  <h4>⚠️ Dấu hiệu rủi ro</h4>
  ${(p.reasons||[]).length?(p.reasons||[]).map(x=>`<p class="fraud-reason">• ${esc(x)}</p>`).join(''):
   '<p class="small muted">Chưa có tín hiệu vượt ngưỡng cảnh báo từ dữ liệu hiện có.</p>'}
  <h4>📱 Mã trình duyệt đã ghi nhận</h4>
  ${(p.browsers||[]).length?p.browsers.map(g=>`<div class="fraud-connection">
   <code>${esc(g.device_code)}</code>
   <p class="small">${fmt(g.account_count)} tài khoản dùng chung mã • ${fmt(g.network_count)} IP/dải mạng</p>
   ${related(g.other_accounts)}</div>`).join(''):
   '<p class="small muted">Chưa ghi nhận mã trình duyệt ổn định.</p>'}
  <h4>🌐 IPv4 / IPv6 và thiết bị cùng mạng</h4>
  ${(p.networks||[]).length?p.networks.map(g=>`<div class="fraud-connection">
   <strong>${esc(g.ip_type)}</strong> <code>${esc(g.address)}</code>
   <p class="small">${fmt(g.account_count)} tài khoản • ${fmt(g.device_count)} mã trình duyệt khác nhau</p>
   ${related(g.other_accounts)}</div>`).join(''):
   '<p class="small muted">Chưa ghi nhận địa chỉ IP công khai trong các phiên gần đây.</p>'}
  <h4>👥 Tài khoản có dấu hiệu liên quan</h4>
  ${(p.related_accounts||[]).length?p.related_accounts.map(a=>`<div class="fraud-connection">
   <strong>${esc(a.email||a.name||a.user_id)}</strong>
   <p class="small muted">${esc((a.reasons||[]).join(' + '))}</p>
   </div>`).join(''):
   '<p class="small muted">Chưa có tài khoản liên quan trong dữ liệu ghi nhận.</p>'}
  <p class="note">Một IP có thể được nhiều người dùng chung. Một mã trình duyệt có thể bị sao chép, đổi hoặc xóa. Không tự động khóa hoặc từ chối thanh toán dựa trên những liên kết này.</p>
  ${p.status==='active'?`<div class="btn-row"><button type="button" class="btn alt" data-action="change-user" data-id="${esc(p.user_id)}" data-status="suspended" data-lock-type="review">Tạm khóa xác minh</button><button type="button" class="btn danger" data-action="change-user" data-id="${esc(p.user_id)}" data-status="suspended" data-lock-type="confirmed">Khóa khi đã xác minh vi phạm</button></div>`:''}
  <button type="button" class="btn alt" data-action="close-modal">Đóng báo cáo</button>
 </section></div>`;
}

// Anti-Fraud 3.0: coarse signals. Only Link preflight sends three flags, never raw renderer or a fingerprint.
function classifyBrowserSignals(signals={}){
 const automation=signals.automation===true?true:signals.automation===false?false:null;
 const emulator=signals.emulator===true?true:signals.emulator===false?false:null;
 const virtualGraphics=signals.virtualGraphics===true?true:signals.virtualGraphics===false?false:null;
 const reasons=[];
 if(automation===true)reasons.push('Trình duyệt báo đang được điều khiển tự động');
 if(emulator===true)reasons.push('Chuỗi nhận diện trình duyệt có dấu hiệu môi trường giả lập');
 if(virtualGraphics===true)reasons.push('Đồ họa ảo hoặc kết xuất phần mềm — có thể xuất hiện trên máy thật');
 const status=automation===true||emulator===true?'review':virtualGraphics===true?'weak':([automation,emulator,virtualGraphics].some(v=>v===null)?'unknown':'no_signal');
 return {status,reasons,automation,emulator,virtualGraphics};
}
function inspectBrowserSignals(){
 const signals={automation:null,emulator:null,virtualGraphics:null};
 try{if(typeof navigator.webdriver==='boolean')signals.automation=navigator.webdriver;}catch{}
 try{
  const ua=navigator.userAgent;
  if(typeof ua==='string'&&ua.trim())signals.emulator=/\b(?:bluestacks|noxplayer|ldplayer|mumuplayer|genymotion|android sdk built for x86|sdk_gphone|goldfish|ranchu)\b/i.test(ua);
 }catch{}
 // Read only a coarse flag. Never save or transmit raw GPU/UA; no fingerprint.
 let gl;
 try{
  const canvas=document.createElement('canvas');
  gl=canvas.getContext('webgl');
  const ext=gl?.getExtension('WEBGL_debug_renderer_info');
  const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
  if(typeof renderer==='string'&&renderer.trim())signals.virtualGraphics=/swiftshader|llvmpipe|softpipe|virtualbox|vmware|virgl|gfxstream/i.test(renderer);
 }catch{}finally{try{gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}}
 return classifyBrowserSignals(signals);
}
function browserDiagnosticMarkup(result){
 const label={review:'Có dấu hiệu cần đối chiếu',weak:'Tín hiệu yếu — không kết luận giả lập',unknown:'Chưa đủ dữ liệu',no_signal:'Chưa phát hiện dấu hiệu'}[result.status];
 const flag=v=>v===true?'Có dấu hiệu':v===false?'Chưa phát hiện':'Không có dữ liệu';
 return '<div class="fraud-alert-card"><strong>'+esc(label)+'</strong><p>Điều khiển tự động: '+esc(flag(result.automation))+'</p><p>Chuỗi nhận diện giả lập: '+esc(flag(result.emulator))+'</p><p>Đồ họa ảo/phần mềm: '+esc(flag(result.virtualGraphics))+'</p>'+result.reasons.map(r=>'<p class="small">'+esc(r)+'</p>').join('')+'<p class="note">Không xác minh được phần cứng thật; không tự chặn, chấm điểm hay khóa tài khoản.</p></div>';
}
function browserDiagnosticFixtures(){
 return [
  ['Mẫu không có tín hiệu', {automation:false,emulator:false,virtualGraphics:false},'no_signal'],
  ['Mẫu điều khiển tự động', {automation:true,emulator:false,virtualGraphics:false},'review'],
  ['Mẫu chuỗi nhận diện giả lập', {automation:false,emulator:true,virtualGraphics:null},'review'],
  ['Mẫu máy thật dùng đồ họa phần mềm', {automation:false,emulator:false,virtualGraphics:true},'weak'],
  ['Mẫu trình duyệt hạn chế dữ liệu', {automation:false,emulator:false,virtualGraphics:null},'unknown'],
  ['Mẫu thiếu toàn bộ dữ liệu', {},'unknown'],
  ['Mẫu dữ liệu không hợp lệ', {automation:'true',emulator:1,virtualGraphics:'false'},'unknown']
 ];
}
// Group by exact related submission/reservation ID, never by name or IP alone.
function groupLinkAlerts(rows){
 const groups=new Map();
 for(const r of rows){
  const key=r.related_completion_id?'completion:'+r.related_completion_id:r.related_attempt_id?'attempt:'+r.related_attempt_id:'unmatched:'+JSON.stringify([r.user_id||r.id,r.alert_task_id||'',r.reason||'']);
  if(!groups.has(key))groups.set(key,{key,reference:r,members:new Map(),count:0});
  const group=groups.get(key);group.count++;
  const memberKey=r.user_id||r.id||key;
  if(!group.members.has(memberKey))group.members.set(memberKey,{reference:r,events:[]});
  group.members.get(memberKey).events.push(r);
 }
 return [...groups.values()].map(g=>({...g,members:[...g.members.values()]}));
}
function linkAlertStage(r){
 const stage=r.stage||(r.detail==='link_browser_owner:list'?'list':'unknown');
 return {list:'Chỉ phát hiện khi xem danh sách',start:'Đã chặn yêu cầu cấp Link',return:'Đã chặn khi quay về',submit:'Đã chặn yêu cầu xác minh',unknown:'Bản ghi cũ – chưa rõ bước'}[stage]||'Chưa rõ bước';
}
function linkAlertReason(r){
 const reason=r.reason||String(r.detail||'').split(':')[0];
 return {link_owner:'Trùng IP / dải IPv6',link_browser_owner:'Trùng mã trình duyệt',link_reserved_ip:'Trùng mạng với phiên đang giữ chỗ',link_reserved_browser:'Trùng mã trình duyệt với phiên đang giữ chỗ',link_task_limit:'Hết lượt nhiệm vụ riêng',link_limit:'Hết hạn mức IP',link_browser_limit:'Hết hạn mức trình duyệt'}[reason]||'Cảnh báo hạn mức';
}
function renderGroupedLinkAlerts(d){
 const rows=d.link_alerts||[],groups=groupLinkAlerts(rows);
 const pending=groups.filter(g=>g.reference.related_completion_id&&g.reference.owner_completion_status==='pending').length;
 const accountButton=(uid,label)=>uid?'<button type="button" class="btn alt sm" data-action="view-fraud-account" data-id="'+esc(uid)+'">'+esc(label)+'</button>':'';
 const total=Number(d.link_alert_count||0);
 return `<p class="note">Đây là nhật ký cảnh báo, không phải danh sách chờ duyệt. Chỉ hồ sơ ở mục Duyệt nhiệm vụ mới cần xử lý thưởng.</p>
 <div class="fraud-link-summary"><strong>${fmt(total)} bản ghi</strong> · ${fmt(d.link_alert_accounts||0)} tài khoản · ${fmt(pending)} hồ sơ chờ duyệt liên quan (trong dữ liệu hiển thị)</div>
 ${total>rows.length?'<p class="small muted">Hiển thị '+fmt(rows.length)+' bản ghi gần nhất; số hồ sơ liên quan chỉ tính trong phần này.</p>':''}
 <div class="fraud-alert-list">${groups.length?groups.map(g=>{
  const r=g.reference;
  const header=r.related_completion_id?`<div class="fraud-alert-proof"><strong>Hồ sơ đã gửi nhiệm vụ (chỉ hiển thị một lần)</strong><div>${esc(r.owner_name||r.owner_email||'Thành viên')}</div><div class="small muted">${esc(r.owner_email||'')}</div><div class="small">${esc(r.owner_task_title||'Link')} · ${dt(r.owner_submitted_at)} · ${chip(r.owner_completion_status)}</div><p class="small muted">Trạng thái hồ sơ liên quan, không phải xác nhận doanh thu.</p>${accountButton(r.owner_user_id,'Xem tài khoản đã gửi')}</div>`:r.related_attempt_id?`<div class="fraud-alert-proof"><strong>Phiên đang giữ chỗ hoặc đã từng giữ chỗ</strong><div>${esc(r.reserved_name||r.reserved_email||'Thành viên')} · ${esc(r.reserved_task_title||'Link')}</div><div class="small">${dt(r.reserved_at)}</div><p class="small muted">Chưa chứng minh đã gửi nhiệm vụ.</p>${accountButton(r.reserved_user_id,'Xem tài khoản giữ chỗ')}</div>`:'<div class="fraud-alert-proof"><strong>Chưa tìm thấy hồ sơ hoặc phiên liên quan</strong><p class="small muted">Không suy đoán tài khoản đã hoàn thành nhiệm vụ.</p></div>';
  return `<article class="fraud-alert-card">${header}<h4>${fmt(g.members.length)} tài khoản có cảnh báo · ${fmt(g.count)} bản ghi</h4>${g.members.map(m=>{
   const a=m.reference,stages=[...new Set(m.events.map(linkAlertStage))],reasons=[...new Set(m.events.map(linkAlertReason))];
   const blocked=m.events.some(e=>['start','return','submit'].includes(e.stage));
   const unknown=m.events.some(e=>!e.stage||!['list','start','return','submit'].includes(e.stage));
   const status=blocked?'Đã chặn yêu cầu (theo nhật ký)':unknown?'Chưa rõ có bị chặn hay không':'Chỉ cảnh báo khi xem danh sách';
   return `<div class="fraud-alert-card"><div class="fraud-alert-head"><strong>${esc(a.name||a.email||'Thành viên')}</strong><small>${dt(a.created_at)}</small></div><div class="small muted">${esc(a.email||'')}</div><div class="fraud-alert-stage ${blocked?'action':'passive'}">${esc(status)}</div><p class="small">${esc(reasons.join(' · '))} · ${fmt(m.events.length)} bản ghi</p><details class="fraud-alert-technical"><summary>Chi tiết từng cảnh báo</summary>${m.events.map(e=>`<div><strong>${esc(linkAlertStage(e))}</strong><div class="small">${dt(e.created_at)} · ${esc(e.task_title||'Chưa xác định nhiệm vụ')}</div><div class="small">${esc(linkAlertReason(e))}</div><div class="fraud-alert-ip">${adminIP(e.ip)}</div><div class="small">Mã: <code>${esc(e.device_code||'—')}</code></div></div>`).join('')}</details>${accountButton(a.user_id,'Xem tài khoản có cảnh báo')}</div>`;
  }).join('')}</article>`;
 }).join(''):empty('Chưa có cảnh báo Link hôm nay','Các sự kiện sẽ xuất hiện khi hệ thống phát hiện hạn mức.')}</div>`;
}
async function adminSecurity(){
 const [d,anti,priority]=await Promise.all([api('/api/admin/risk-events'),api('/api/admin/fraud-scores'),api('/api/admin/fraud-priority').catch(()=>null)]);
 const proxy=d.proxy_guard||{},proxyCounts=proxy.counts||[],proxyEvents=proxy.events||[];
 const live=d.link_observations||null,liveEvents=live?.events||[];
 const observationLabels={automation_reported:'Trình duyệt tự báo điều khiển tự động',emulator_reported:'Trình duyệt tự báo dấu hiệu giả lập',graphics_reported:'Đồ họa ảo/phần mềm (tín hiệu yếu)',emulator_ua:'User-Agent có dấu hiệu giả lập (có thể bị sửa)',hosting:'IP thuộc Hosting/VPS (không chứng minh giả lập)'};
 const describeObservation=detail=>String(detail||'').split(':')[0].split(',').map(k=>observationLabels[k]||'Tín hiệu chưa xác định').join(' · ');
 const proxyN=(reason)=>proxyCounts.filter(x=>x.event_type==='link_proxy_blocked'&&x.reason===reason).reduce((sum,x)=>sum+Number(x.n||0),0);
 const unavailableN=proxyCounts.filter(x=>x.event_type==='link_proxy_unavailable').reduce((sum,x)=>sum+Number(x.n||0),0);
 const proxyReason={vpn:'VPN',proxy:'Proxy',tor:'Tor',missing_key:'Thiếu API key',missing_ip:'Không xác định IP',service_error:'Dịch vụ trả lỗi',network_error:'Lỗi kết nối máy chủ',timeout:'API quá thời hạn',auth_error:'API từ chối xác thực',rate_limit:'Vượt hạn mức API',unexpected_redirect:'API chuyển hướng bất thường',invalid_response:'Phản hồi API không hợp lệ',busy:'Dịch vụ đang bận'};
 const members=(anti.profiles||[]);
 const matching=members.filter(p=>
  (state.fraudFilter==='all'||state.fraudFilter===p.level)&&
  (p.name+' '+p.email).toLowerCase().includes(state.fraudSearch.trim().toLowerCase())
 );
 const groups=(title,summary,content)=>`<details class="card section fraud-group"><summary><span><strong>${title}</strong><small>${summary}</small></span><span aria-hidden="true" class="fraud-chevron">⌄</span></summary><div class="fraud-group-body">${content}</div></details>`;
 const eventLabels={af4_attempt_observation:'Dấu hiệu cần đối chiếu tại phiên Link',af4_challenge_verified:'Đã xác minh bảo mật',link_request_limited:'Giới hạn yêu cầu bất thường',link_risk_hold_approved:'Admin đã đối soát hồ sơ rủi ro',link_return_missing_session:'Link thiếu mã phiên – cần đối soát',captcha_wrong:'Sai phép tính',login_failed:'Đăng nhập thất bại',device_seen:'Ghi nhận trình duyệt',browser_ipv4_report:'Báo cáo IPv4',task_quota_denied:'Chặn giới hạn nhiệm vụ App',link_ip_quota_denied:'Chặn Link theo IP',link_browser_quota_denied:'Chặn Link theo trình duyệt',link_browser_missing:'Chưa nhận diện trình duyệt',link_return_too_fast:'Quay về Link quá nhanh',link_return_network_changed:'Thay đổi mạng khi quay về Link',link_confirmation_network_changed:'Đổi mạng khi xác minh Link (đã giữ lượt cũ)',link_restart_network_changed:'Bắt đầu lại Link trên mạng mới (chưa xác minh)',link_restart_unreturned:'Bắt đầu lại Link (chưa xác minh)',link_source_create_failed:'Lỗi cấp link từ nguồn',link_preflight_observation:'Dấu hiệu tham khảo trước cấp Link',link_source_quota_denied:'Chặn theo hạn mức riêng nguồn Link',link_proxy_blocked:'Chặn VPN / Proxy / Tor trước cấp Link',link_proxy_unavailable:'Tạm dừng cấp Link do chưa kiểm tra được IP',signup_completed:'Đăng ký thành công',signup_device_limit:'Chặn đăng ký theo trình duyệt',signup_rate_limited:'Giới hạn tốc độ đăng ký',too_many_task_starts:'Bắt đầu nhiệm vụ quá nhiều',fraud_payout_override:'Admin xác minh rủi ro thanh toán',link_fast_return_approved:'Admin đối chiếu lượt quay về nhanh',task_device_start:'Bắt đầu nhiệm vụ',task_device_submit:'Gửi nhiệm vụ',admin_settings:'Admin lưu cài đặt',admin_user_status:'Admin đổi trạng thái tài khoản',admin_withdrawal_action:'Admin xử lý rút tiền'};
 return `${heading('Chống gian lận','Ưu tiên hồ sơ cần đối soát; chi tiết kỹ thuật mở khi cần.')}
 <section class="card section" id="fraud-priority-review"><h3>⚠️ Ưu tiên đối soát trước khi khóa</h3>
 <p class="note">Chỉ báo nhóm có cùng mã trình duyệt và cùng tài khoản nhận tiền trong dữ liệu đối chiếu. Chung IP hoặc bị chặn Link đơn lẻ không tạo thông báo ưu tiên. Đây chưa phải kết luận gian lận.</p>
 ${priority?`<p><strong>${fmt(priority.count)} nhóm · ${fmt(priority.active_accounts)} tài khoản đang hoạt động</strong></p>
 ${priority.limited?'<p class="small muted">Dữ liệu có giới hạn; không phải toàn bộ lịch sử.</p>':''}
 ${(priority.groups||[]).map(g=>`<article class="fraud-alert-card"><strong>Trùng cả mã trình duyệt và nơi nhận tiền</strong><p class="small">${fmt(g.accounts.length)} tài khoản · ${fmt(g.browser_count)} mã chung · ${fmt(g.payout_count)} nơi nhận tiền chung</p>${g.accounts.map(a=>`<div class="fraud-connection"><strong>${esc(a.name||a.email)}</strong><div class="small muted">${esc(a.email)}</div><div class="btn-row">${chip(a.status)}<button type="button" class="btn alt sm" data-action="view-fraud-account" data-id="${esc(a.user_id)}">Đối soát hồ sơ</button></div></div>`).join('')}</article>`).join('')||'<p class="small muted">Chưa phát hiện nhóm đủ hai dấu hiệu trong dữ liệu hiện có.</p>'}`:'<p class="note">Chưa tải được dữ liệu đối soát. Hãy thử tải lại.</p>'}</section>
 <div class="fraud-kpis">${[['all','Tài khoản',anti.summary?.checked_accounts],['serious','Ưu tiên kiểm tra',anti.summary?.serious],['review','Theo dõi thêm',anti.summary?.review],['low','Rủi ro thấp',anti.summary?.low]].map(([v,label,n])=>`<button type="button" class="fraud-kpi fraud-kpi-${v}" aria-pressed="${state.fraudFilter===v}" data-action="fraud-filter" data-level="${v}"><strong>${fmt(n||0)}</strong><span>${label}</span></button>`).join('')}</div>
 <section class="card section fraud-account-list"><h3>Hồ sơ theo mức rủi ro</h3>
 <p class="note">Mặc định hiện hồ sơ ưu tiên. Chọn nhóm phía trên để xem thêm; điểm rủi ro không phải kết luận gian lận.</p>
 <form class="fraud-search-form" data-form="fraud-search">
  <input type="search" name="keyword" value="${esc(state.fraudSearch)}" placeholder="Tìm tên hoặc email thành viên" aria-label="Tìm tài khoản" maxlength="120">
  <button class="btn sm" type="submit">Tìm</button>
 </form>
 <p class="small muted">Tìm thấy ${fmt(matching.length)} tài khoản; hiển thị ${fmt(Math.min(100,matching.length))} tài khoản đầu tiên. Bạn có thể tìm bằng email để xem tài khoản khác.</p>
 <div class="fraud-member-grid">${matching.length?matching.slice(0,100).map(p=>`<article class="fraud-member fraud-member-${esc(p.level)}">
 <div class="fraud-member-head"><div><strong>${esc(p.name)}</strong><div class="small muted">${esc(p.email)}</div></div><div class="fraud-member-score"><strong>${fmt(p.score)}<small>/100</small></strong>${chip(p.level)}</div></div>
 <div class="fraud-member-stats"><div><strong>${fmt(p.ip_count||0)}</strong><span>IP/dải mạng</span></div><div><strong>${fmt(p.device_count||0)}</strong><span>Mã trình duyệt</span></div><div><strong>${fmt(p.shared_device_accounts||0)}</strong><span>TK chung mã</span></div><div><strong>${fmt(p.shared_ip_accounts||0)}</strong><span>TK chung mạng</span></div></div>
 ${(p.reasons||[]).length?`<p class="fraud-member-reason">${esc(p.reasons[0])}${p.reasons.length>1?' · +'+fmt(p.reasons.length-1)+' dấu hiệu':''}</p>`:'<p class="small muted">Chưa có dấu hiệu vượt ngưỡng.</p>'}
 <div class="fraud-member-footer">${chip(p.status)}<button type="button" class="btn alt sm" data-action="view-fraud-account" data-id="${esc(p.user_id)}">Xem chi tiết</button></div></article>`).join(''):empty('Không có tài khoản trong nhóm đã chọn','Chọn nhóm khác hoặc đổi từ khóa.')}</div></section>
 <div class="fraud-today"><strong>⚠ Link hôm nay: ${fmt(d.link_alert_count||0)} cảnh báo</strong><span>${fmt(d.link_alert_accounts||0)} tài khoản • Đặt lại 00:00</span><button type="button" class="btn alt sm" data-action="fraud-open-link-alerts">Xem cảnh báo Link</button></div>
 <details class="card section fraud-group"><summary><span><strong>🛡️ Chống VPN / Proxy / Tor</strong><small>Kiểm tra kết nối và nhật ký chặn</small></span><span aria-hidden="true" class="fraud-chevron">⌄</span></summary><div class="fraud-group-body">
 <p><strong>${proxy.enabled?(proxy.key_configured?'Đã bật — kiểm tra trước khi cấp Link':'Đã bật nhưng thiếu API key — tạm dừng cấp Link mới'):(proxy.key_configured?'Chưa bật — đã có API key':'Chưa cấu hình API key — chưa bảo vệ bằng ipapi.is')}</strong></p>
 <div class="btn-row"><button class="btn alt" type="button" data-action="fraud-proxy-test">🔎 Kiểm tra kết nối API</button></div>
 <p class="small muted">Kiểm tra IP kết nối Admin bằng API thật, không sử dụng kết quả lưu tạm. Mỗi lần có thể tốn một lượt API; không tạo nhiệm vụ hay thay đổi Lúa.</p>
 <div id="proxy-test-result" role="status" aria-live="polite"></div>
 <div class="callout"><strong>Anti-Fraud 3.0 · Kiểm tra IP VPS / Hosting</strong><p class="note">Khi kiểm tra VPN/Proxy/Tor đang bật, hệ thống đồng thời ghi nhận dấu hiệu Hosting trước cấp Link. Chưa tự động chặn hoặc chấm điểm theo VPS; IP hosting không chứng minh thiết bị giả lập.</p><details class="fraud-alert-technical"><summary>Công cụ kiểm thử Hosting</summary><button class="btn alt" type="button" data-action="fraud-hosting-demo">Thử bằng dữ liệu mô phỏng</button><div id="hosting-demo-result" role="status" aria-live="polite"></div></details></div>
 <div class="fraud-member-stats"><div><strong>${fmt(proxyN('vpn'))}</strong><span>VPN bị chặn</span></div><div><strong>${fmt(proxyN('proxy'))}</strong><span>Proxy bị chặn</span></div><div><strong>${fmt(proxyN('tor'))}</strong><span>Tor bị chặn</span></div><div><strong>${fmt(unavailableN)}</strong><span>Không kiểm tra được</span></div></div>
 <p class="note">Số yêu cầu hôm nay, không phải số người gian lận. Khi bật, không đạt kiểm tra hoặc API lỗi đều không cấp Link mới. Không tự khóa tài khoản.</p>
 ${proxyEvents.length?`<details class="fraud-alert-technical"><summary>Xem nhật ký kiểm tra hôm nay (tối đa 100)</summary><div class="fraud-alert-list">${proxyEvents.map(r=>`<article class="fraud-alert-card"><div class="fraud-alert-head"><strong>${esc(r.name||r.email||'Thành viên')}</strong><small>${dt(r.created_at)}</small></div><div class="small muted">${esc(r.email||'')}</div><div class="fraud-alert-stage action">${r.event_type==='link_proxy_blocked'?'Bị chặn trước khi cấp Link':'Tạm dừng vì không kiểm tra được'}</div><p class="fraud-alert-reason">${esc(proxyReason[String(r.detail||'').split(':')[0]]||'Chưa rõ')} · ${esc(r.task_title||'Link')}</p><details class="fraud-alert-technical"><summary>IP kết nối</summary><div class="fraud-alert-ip">${adminIP(r.ip)}</div></details><button class="btn alt sm" type="button" data-action="view-fraud-account" data-id="${esc(r.user_id)}">Xem tài khoản</button></article>`).join('')}</div></details>`:''}
 </div></details>
 <details class="card section fraud-group"><summary><span><strong>🛡️ Anti-Fraud 3.0 · Nghi vấn giả lập / tự động hóa</strong><small>Tín hiệu tham khảo và công cụ kiểm thử</small></span><span aria-hidden="true" class="fraud-chevron">⌄</span></summary><div class="fraud-group-body">
 <p class="note">Giám sát thực tế trước cấp Link: trình duyệt thành viên gửi tối đa ba cờ tín hiệu; máy chủ đối chiếu User-Agent và kết quả Hosting nếu có. Không gửi chuỗi đồ họa thô, không tự khóa tài khoản hoặc thay đổi quyết định cấp Link. Công cụ mô phỏng chạy trên máy Admin; kiểm tra kết nối thật gọi máy chủ nhưng không tính vào thống kê thành viên.</p>
 <details class="fraud-alert-technical"><summary>Công cụ kiểm thử trình duyệt</summary><div class="btn-row"><button class="btn alt" type="button" data-action="fraud-browser-test">Kiểm tra trình duyệt hiện tại</button><button class="btn alt" type="button" data-action="fraud-browser-demo">Chạy kiểm thử mô phỏng</button></div>
 <div class="btn-row"><button class="btn alt" type="button" data-action="fraud-browser-live">Kiểm tra kết nối máy chủ thật</button></div><div id="browser-diagnostic-result" role="status" aria-live="polite"></div></details>
 <div class="separator"></div><h4>Giám sát thực tế hôm nay</h4>
 ${live?.checks?`<div class="fraud-member-stats"><div><strong>${fmt(live.checks.total)}</strong><span>Lượt kiểm tra đã ghi</span></div><div><strong>${fmt(live.checks.no_signal)}</strong><span>Chưa phát hiện dấu hiệu</span></div><div><strong>${fmt(live.checks.signal)}</strong><span>Có dấu hiệu</span></div><div><strong>${fmt(live.checks.unknown)}</strong><span>Thiếu dữ liệu</span></div></div><p class="note">${live.checks.last_at?`🟢 Máy chủ đã ghi nhận kiểm tra thực tế. Gần nhất: ${esc(new Date(live.checks.last_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}))}`:'Chưa có lượt kiểm tra được ghi hôm nay.'} </p><p class="small muted">Tính từ khi bản nâng cấp hoạt động, đặt lại 00:00 giờ Việt Nam. Đếm mỗi lần đi qua bước giám sát trước cấp Link, kể cả kiểm tra lặp lại; không phải số người hay lượt vượt thành công. Không tính thử nghiệm Admin. Không có dấu hiệu không chứng minh thiết bị an toàn.</p>`:'<p class="note">Chưa đọc được bộ đếm từ máy chủ. Không thể xác nhận giám sát đang ghi nhận.</p>'}
 <h4>Nhật ký dấu hiệu cần đối chiếu</h4>
 ${live? `<div class="fraud-member-stats"><div><strong>${fmt(live.count||0)}</strong><span>Ghi nhận cần đối chiếu</span></div><div><strong>${fmt(live.accounts||0)}</strong><span>Tài khoản có ghi nhận</span></div></div>
 <p class="note">Chỉ đếm dấu hiệu đã lưu, gộp các bản ghi trùng trong ngày Việt Nam. Không có ghi nhận không chứng minh an toàn; dữ liệu trình duyệt có thể bị sửa hoặc thiếu.</p>
 ${liveEvents.length?'<div class="fraud-alert-list">'+liveEvents.map(r=>`<article class="fraud-alert-card"><div class="fraud-alert-head"><strong>${esc(r.name||r.email||'Thành viên')}</strong><small>${dt(r.created_at)}</small></div><div class="small muted">${esc(r.email||'')}</div><p><strong>${esc(r.task_title||'Nhiệm vụ Link')}</strong></p><p>${esc(describeObservation(r.detail))}</p><details class="fraud-alert-technical"><summary>IP và mã trình duyệt</summary><div class="fraud-alert-ip">${adminIP(r.ip)}</div><div class="small">${esc(r.device_code||'—')}</div></details><button class="btn alt sm" type="button" data-action="view-fraud-account" data-id="${esc(r.user_id)}">Xem tài khoản</button></article>`).join('')+'</div>':'<p class="small muted">Chưa ghi nhận dấu hiệu cần đối chiếu hôm nay.</p>'}`:'<p class="note">Máy chủ chưa trả dữ liệu giám sát; không thể xác nhận trạng thái.</p>'}
 </div></details>
 <details class="card section fraud-group"><summary><span><strong>📱 Anti-Fraud 3.0 · Nhận diện trình duyệt nâng cao</strong><small>Lịch sử mã trình duyệt và nhóm liên quan</small></span><span aria-hidden="true" class="fraud-chevron">⌄</span></summary><div class="fraud-group-body">
 <p class="note">Đối chiếu các phiên Link đã ghi nhận trong 24 giờ gần nhất. Không phải mã phần cứng; đổi trình duyệt hoặc thiết bị thật cũng có thể tạo mã mới. Chỉ cảnh báo để Admin kiểm tra, không tự chặn hay chấm điểm.</p>
 ${d.browser_history?`<div class="fraud-member-stats"><div><strong>${fmt(d.browser_history.sampled_attempts)}</strong><span>Phiên Link đã đọc</span></div><div><strong>${fmt(d.browser_history.observed_accounts)}</strong><span>Tài khoản có mã</span></div><div><strong>${fmt(d.browser_history.changed_accounts)}</strong><span>Tài khoản có ≥3 mã</span></div><div><strong>${fmt(d.browser_history.shared_codes)}</strong><span>Mã dùng chung</span></div></div>
 <p class="small muted">${d.browser_history.truncated?'Đã đạt giới hạn 5.000 phiên gần nhất; thống kê chỉ phản ánh mẫu này.':'Thống kê từ các phiên Link còn lưu, không phải số lượt vượt thành công.'} Mỗi nhóm hiển thị tối đa 50 kết quả.</p>
 <details class="fraud-alert-technical"><summary>🔎 Một tài khoản có nhiều mã (${fmt(d.browser_history.changed_accounts)})</summary>
 ${(d.browser_history.changes||[]).length?d.browser_history.changes.map(r=>`<article class="fraud-alert-card"><strong>${esc(r.name||r.email||'Thành viên')}</strong><div class="small muted">${esc(r.email||'')}</div><p>${fmt(r.code_count)} mã trình duyệt trong 24 giờ</p><div class="small">Gần nhất: ${dt(r.last_seen)}</div><details class="fraud-alert-technical"><summary>Xem mã (tối đa 10)</summary><div class="small">${(r.codes||[]).map(c=>'<div><code>'+esc(c)+'</code></div>').join('')}</div></details><button class="btn alt sm" type="button" data-action="view-fraud-account" data-id="${esc(r.user_id)}">Xem tài khoản</button></article>`).join(''):'<p class="note">Chưa có tài khoản đạt ngưỡng cảnh báo trong dữ liệu đã đọc.</p>'}</details>
 <details class="fraud-alert-technical"><summary>🔎 Nhiều tài khoản chung mã (${fmt(d.browser_history.shared_codes)})</summary>
 ${(d.browser_history.shared||[]).length?d.browser_history.shared.map(r=>`<article class="fraud-alert-card"><strong>${fmt(r.account_count)} tài khoản chung mã</strong><div class="small"><code>${esc(r.device_code)}</code></div><div class="small">Gần nhất: ${dt(r.last_seen)}</div>${(r.accounts||[]).map(a=>`<div class="btn-row"><button class="btn alt sm" type="button" data-action="view-fraud-account" data-id="${esc(a.user_id)}">${esc(a.name||a.email||'Thành viên')}</button><span class="small muted">${esc(a.email||'')}</span></div>`).join('')}</article>`).join(''):'<p class="note">Chưa có mã dùng chung trong dữ liệu đã đọc.</p>'}</details>`:'<p class="note">Chưa lấy được dữ liệu nhận diện từ máy chủ; tải lại để thử lại.</p>'}
 </div></details>
 <h3 class="fraud-more-title">Đối chiếu và nhật ký</h3>
 ${groups('📱 Trùng mã trình duyệt',`${fmt((anti.shared_browsers||[]).length)} nhóm tài khoản`,`
 <p class="note">Đây là mã trình duyệt được ghi nhận, không phải IMEI. Có thể bị đổi hoặc giả mạo; cần kết hợp nhiều chứng cứ khi đối chiếu.</p>
 ${table(['Mã trình duyệt','Số tài khoản / Mạng','Tài khoản liên quan'],(anti.shared_browsers||[]).slice(0,35).map(g=>`<tr>
  <td><code>${esc(g.device_code)}</code></td>
  <td><strong>${fmt(g.account_count)}</strong> tài khoản<div class="small muted">${fmt(g.network_count)} IP/dải mạng</div></td>
  <td>${(g.accounts||[]).slice(0,10).map(a=>`<div class="small"><button class="button-plain" type="button" data-action="view-fraud-account" data-id="${esc(a.user_id)}">${esc(a.email||a.name||'Thành viên')}</button></div>`).join('')}</td>
 </tr>`))}`)}
 ${groups('🌐 Chung IP / dải IPv6',`${fmt((anti.shared_networks||[]).filter(g=>g.device_count>=2||g.account_count>=2).length)} nhóm mạng`,`
 <p class="note">Một IP có thể phục vụ nhiều thiết bị độc lập (Wi-Fi gia đình, quán cà phê hoặc nhà mạng). IPv6 được nhóm theo /64 và không đồng nghĩa cùng điện thoại.</p>
 ${table(['IP / Dải mạng','Mã trình duyệt / Tài khoản','Thành viên đã ghi nhận'],(anti.shared_networks||[]).filter(g=>g.device_count>=2||g.account_count>=2).slice(0,35).map(g=>`<tr>
  <td><strong>${esc(g.ip_type)}</strong><div>${adminIP(g.address)}</div></td>
  <td><strong>${fmt(g.device_count)}</strong> mã trình duyệt<div class="small muted">${fmt(g.account_count)} tài khoản</div></td>
  <td>${(g.accounts||[]).slice(0,10).map(a=>`<div class="small"><button class="button-plain" type="button" data-action="view-fraud-account" data-id="${esc(a.user_id)}">${esc(a.email||a.name||'Thành viên')}</button></div>`).join('')}</td>
 </tr>`))}`)}
 ${groups('📍 Danh sách IPv4',`${fmt((d.ipv4_inventory||[]).length)} IP ghi nhận trong 30 ngày`,`
 <p><strong>${fmt((d.ipv4_inventory||[]).length)}</strong> địa chỉ IPv4 trong 30 ngày qua.</p>
 <p class="note">Hiển thị cả IPv4 của một tài khoản, không chỉ IP bị trùng. IPv4 máy chủ ghi nhận và IPv4 do trình duyệt báo được tách nguồn rõ ràng; không tự chuyển IPv6 thành IPv4.</p>
 ${table(['Địa chỉ IPv4','Nguồn ghi nhận','Tài khoản','Gần nhất'],(d.ipv4_inventory||[]).map(r=>`<tr>
  <td><code>${esc(r.ip)}</code></td>
  <td>${r.source==='cloudflare'?'Kết nối máy chủ (xác thực)':'Trình duyệt báo (chưa xác minh)'}</td>
  <td>${fmt(r.account_count)}</td>
  <td>${dt(r.last_seen)}</td>
 </tr>`))}`)}
 ${groups('🚨 Cảnh báo mạng',`${fmt((d.network_alerts||[]).length)} cảnh báo IPv4/IPv6`,`
 <p class="note">Mức nghiêm trọng là ưu tiên kiểm tra, không phải kết luận gian lận. Cảnh báo nghiêm trọng khi ít nhất 5 tài khoản xuất hiện trên cùng IPv4 hoặc dải IPv6 /64 cùng với từ 2 mã trình duyệt trở lên. IPv4 do trình duyệt tự báo luôn là thông tin tham khảo.</p>
 <div class="risk-network-layout">${table(['Địa chỉ / Nguồn','Tài khoản / Thiết bị','Mức độ'],(d.network_alerts||[]).map(r=>`<tr>
 <td><strong>${esc(r.ip_type)}</strong><div>${adminIP(r.address)}</div><div class="small muted">${r.source==='cloudflare'?'IP kết nối do Cloudflare ghi nhận':'IPv4 trình duyệt báo (chưa xác minh)'}</div>
 ${r.ip_type==='IPv6 /64'?'<div class="risk-related-v4"><strong>IPv4 liên quan:</strong> '+((r.related_ipv4||[]).length
  ?r.related_ipv4.map(x=>'<div><code>'+esc(x.ip)+'</code> • '+fmt(x.account_count)+' tài khoản (trình duyệt báo, chưa xác minh)</div>').join('')
  :'Chưa có báo cáo IPv4 từ nhóm này. Sẽ bổ sung khi thành viên truy cập lại và mạng hỗ trợ IPv4.')+'</div>':''}</td>
 <td><strong>${fmt(r.account_count)} tài khoản</strong><div class="small muted">${fmt(r.device_count)} mã trình duyệt khác nhau</div></td>
 <td>${chip(r.severity)}<div class="small muted">${r.severity==='serious'?'Ưu tiên đối chiếu bằng chứng':'Chưa đủ bằng chứng để kết luận'}</div></td></tr>`))}</div>`)}
 ${groups('IPv4 trình duyệt báo',`${fmt((d.ipv4_observations||[]).length)} báo cáo trong 7 ngày`,`
 <p class="note">Các địa chỉ này là phản hồi dịch vụ kiểm tra trên mạng của khách. IP kết nối do Cloudflare ghi nhận được hiển thị bên cạnh để đối chiếu.</p>
 ${table(['Thời gian / Thành viên','IPv4 trình duyệt báo','IP Cloudflare ghi nhận'],(d.ipv4_observations||[]).map(r=>`<tr><td>${dt(r.created_at)}<div class="small">${esc(r.name||r.email||'—')}</div></td><td><code>${esc(r.observed_ipv4)}</code></td><td>${adminIP(r.cloudflare_ip)}</td></tr>`))}`)}
 <div id="fraud-link-alerts">${groups('⚠ Cảnh báo Link hôm nay',`${fmt(d.link_alert_count||0)} bản ghi cảnh báo`,renderGroupedLinkAlerts(d))}</div>
 ${groups('📋 Nhật ký và dữ liệu đối chiếu','Sự kiện gần đây • dữ liệu IP và trình duyệt 30 ngày',`<h4>IP dùng bởi nhiều tài khoản trong 30 ngày</h4>
 ${table(['IP','Tài khoản'],d.repeated_ips.map(r=>`<tr><td>${adminIP(r.ip)}</td><td>${r.n}</td></tr>`))}
 <h4>Mã trình duyệt dùng bởi nhiều tài khoản (30 ngày)</h4>
  ${table(['Mã nhận diện','Tài khoản'],(d.repeated_devices||[]).map(r=>`<tr><td><code>${esc(r.device_code)}</code></td><td>${r.n}</td></tr>`))}
  <p class="note">Mã nhận diện có thể bị thay đổi; chỉ dùng để đánh giá rủi ro, không tự khóa tài khoản.</p>
  <h4>Nhật ký sự kiện gần đây</h4>${table(['Thời gian','Sự kiện','IP / Mã'],d.events.map(r=>`<tr><td>${dt(r.created_at)}</td><td>${esc(eventLabels[r.event_type]||r.event_type)}<div>${esc(r.email||r.user_id||'—')}</div><div class="small muted">${esc(r.detail)}</div></td><td>${adminIP(r.ip)}<div class="small muted">${esc(r.device_code)}</div></td></tr>`))}`)}
 ${groups('ℹ️ Cách đọc cảnh báo','Nguồn IP, điểm rủi ro và giới hạn dữ liệu',`<p class="note">Điểm dựa trên tín hiệu 14 ngày, lịch sử rút tiền 90 ngày. Quan hệ mạng/trình duyệt trong 30 ngày. Tối đa ${fmt(anti.limits?.member_rows||1000)} tài khoản và ${fmt(anti.limits?.event_rows||5000)} sự kiện theo phạm vi truy vấn hiện có.</p><p class="note">IP kết nối do Cloudflare ghi nhận. IPv4 do trình duyệt tự báo chỉ để tham khảo, có thể bị giả mạo. Không chuyển IPv6 thành IPv4 ảo. Mã trình duyệt không phải IMEI; chung IP không chứng minh gian lận. Không tự khóa hoặc tịch thu Lúa.</p>`)} `;
}
// Render only escaped text; no raw HTML or executable Markdown from Admin.
function rulesMarkup(content){
 const lines=String(content||'').split(/\r?\n/);
 const sections=[{title:'',lines:[]}];let title='';
 for(const raw of lines){const line=raw.trim();if(line.startsWith('# ')){title=line.slice(2);continue;}
  if(line.startsWith('## ')){sections.push({title:line.slice(3),lines:[]});continue;}
  sections[sections.length-1].lines.push(line);}
 const inline=line=>esc(line).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
 const body=lines=>{let html='',list=false;for(const line of lines){
  if(line.startsWith('- ')){if(!list){html+='<ul>';list=true;}html+='<li>'+inline(line.slice(2))+'</li>';}
  else{if(list){html+='</ul>';list=false;}if(line&&line!=='---')html+='<p>'+inline(line)+'</p>';}}
  return html+(list?'</ul>':'');};
 return '<h2>'+esc(title||'Nội quy & Chính sách')+'</h2>'+body(sections[0].lines)+sections.slice(1).map(s=>'<details class="member-rule-item"><summary>'+esc(s.title)+'</summary><div class="member-rule-body">'+body(s.lines)+'</div></details>').join('');
}
async function memberRulesPage(){
 const d=await api('/api/member-rules');
 const language=window.TramI18n?.getLanguage()==='hmn'?'hmn':'vi',r=d.rules[language];
 return `<section class="card member-rules-card" lang="${language}" data-rules-content>
 ${rulesMarkup(r.content)}
 <p class="note">${language==='hmn'?'Hloov kho zaum kawg':'Cập nhật gần nhất'}: ${esc(dt(r.updated_at))}</p>
 ${language==='hmn'?'<p class="note">Yog muaj lus tsis meej, thov saib daim ntawv Nyab Laj ua qhov tseem ceeb.</p>':''}
 <div class="member-rule-links"><a href="/terms.html" target="_blank" rel="noopener">${language==='hmn'?'Cov nqe lus siv':'Điều khoản sử dụng'}</a><a href="/privacy.html" target="_blank" rel="noopener">${language==='hmn'?'Txoj cai ceev ntiag tug':'Chính sách quyền riêng tư'}</a></div>
 </section>`;
}
document.addEventListener('tramco:language-changed',e=>{
 document.querySelectorAll('[data-task-notice-language]').forEach(el=>{el.hidden=el.dataset.taskNoticeLanguage!==e.detail.language;});
 if(state.view==='member-rules'&&state.me?.user?.role==='member')navigate('member-rules');
});
async function adminRulesPage(){
 const d=await api('/api/admin/member-rules');
 return `${heading('Nội quy & Chính sách','Chỉnh sửa nội dung hiển thị cho thành viên.')}
 <section class="card section"><p class="note">Mỗi ngôn ngữ lưu riêng. Dùng # cho tiêu đề, ## cho từng điều, - cho dòng liệt kê và **chữ** để in đậm. Cập nhật nội dung phí và thời hạn tại đây khi thay đổi chính sách rút tiền. Bản Hmoob cần được đối chiếu khi sửa bản tiếng Việt.</p></section>
 ${[['vi','Tiếng Việt'],['hmn','Hmoob']].map(([lang,label])=>`<details class="card admin-setting-group" ${lang==='vi'?'open':''}><summary><strong>${label}</strong><small>${esc(dt(d.rules[lang].updated_at))}</small></summary>
 <form data-form="member-rules" class="admin-setting-fields"><input type="hidden" name="language" value="${lang}">
 <div class="field"><label for="rules-${lang}">Nội dung ${label}</label><textarea id="rules-${lang}" name="content" rows="20" maxlength="20000" required>${esc(d.rules[lang].content)}</textarea></div>
 <button type="submit" class="btn">Lưu nội quy ${label}</button></form>
 <details class="rule-preview"><summary>Xem nội dung đã lưu</summary><div class="member-rules-card" lang="${lang}" data-rules-content>${rulesMarkup(d.rules[lang].content)}</div></details></details>`).join('')}`;
}
async function adminSettings(){
 const [d,race,pc]=await Promise.all([api('/api/admin/settings'),api('/api/admin/link-race').catch(()=>null),api('/api/admin/pubcrypto/config').catch(()=>null)]),s=d.settings;
 const group=(title,subtitle,fields)=>`<details class="card admin-setting-group"><summary><span><strong>${title}</strong><small>${subtitle}</small></span><span class="admin-setting-chevron" aria-hidden="true">⌄</span></summary><form data-form="settings" class="admin-setting-fields">${fields}<button class="btn" type="submit">Lưu cài đặt</button></form></details>`;
 return `${heading('Cài đặt hệ thống','Chọn mục muốn chỉnh sửa. Mỗi mục được lưu riêng.')}
 <div class="admin-setting-groups">
 <details class="card admin-setting-group"><summary><span><strong>🌾 PubCrypto</strong><small>${pc?.enabled?(pc.auto_connected?'Đang mở · Tự động duyệt':'Đang mở · Chưa nhận Postback mới'):'Chưa mở nhiệm vụ'}</small></span><span class="admin-setting-chevron" aria-hidden="true">⌄</span></summary><div class="admin-setting-fields">${pc?`<p class="note">Sao chép địa chỉ Postback tự động mới và thay địa chỉ cũ trong cấu hình PubCrypto. Giữ nguyên các khóa. Không gửi ảnh hoặc chia sẻ địa chỉ này.</p><button type="button" class="btn alt" data-action="copy" data-value="${esc(pc.auto_postback_url)}">Sao chép Postback tự động</button><p class="note">${pc.auto_connected?'✓ Đã nhận Postback tự động hợp lệ':'Chưa nhận Postback tự động mới'}</p><button type="button" class="btn alt" data-action="pubcrypto-test">Bắt đầu Test (0 Lúa)</button><form data-form="pubcrypto-config">${adminToggle('enabled','Mở nhiệm vụ PubCrypto',pc.enabled?'1':'0',esc,'Bật','Tắt')}<p class="note">Postback mới: đã duyệt tự cộng Lúa, chờ duyệt giữ nguyên, từ chối cập nhật đúng trạng thái. Hồ sơ cũ chưa được xác nhận qua địa chỉ mới vẫn đối soát tay.</p><button type="submit" class="btn">Lưu trạng thái</button></form><button type="button" class="btn alt" data-action="pubcrypto-reconcile-list">Đối soát giao dịch PubCrypto</button><div data-pubcrypto-transactions aria-live="polite"></div>`:'<p class="note">Chưa tải được cấu hình PubCrypto.</p>'}</div><form data-form="pubcrypto-preview" class="admin-setting-fields"><p class="note">Chọn nhiệm vụ muốn mở. Nếu công tắc đang tắt, danh sách chỉ lưu nháp.</p><button type="submit" class="btn">Kiểm tra kết nối PubCrypto</button><div data-pubcrypto-result aria-live="polite"></div></form><form data-form="pubcrypto-draft" class="admin-setting-fields" hidden><div data-pubcrypto-tasks></div><button type="submit" class="btn">Lưu danh sách nhiệm vụ</button></form></details>
 ${race?adminRaceCard(race,{esc,fmt})+adminRaceCatalog(race.catalog,{esc}):'<p class="note">Không tải được cấu hình Đua Top. Tải lại trang để thử lại.</p>'}
 ${group('⚙️ Thiết lập chung','Tên website, đăng ký',`
 ${field('site_name','Tên website',s.site_name,'required')}
 ${adminToggle('signup_enabled','Cho phép đăng ký',s.signup_enabled,esc)}`)}
 ${group('📢 Thông báo thành viên','Gửi chung qua chuông và popup Tổng quan',`
 ${adminToggle('announcement_popup_enabled','Hiện popup tại Tổng quan',s.announcement_popup_enabled,esc)}
 ${field('announcement_popup_title','Tiêu đề',s.announcement_popup_title,'maxlength="100" required')}
 <div class="field"><label for="announcement">Nội dung thông báo</label><textarea name="announcement" id="announcement" rows="6" maxlength="1000">${esc(s.announcement||"Hiện tại Admin đang rất cần 100 thành viên làm nhiệm vụ đều đặn mỗi ngày để duy trì và phát triển cộng đồng Trạm Có Lúa.\n\nAdmin rất mong mọi người giới thiệu thêm bạn bè, người thân cùng tham gia. Khi cộng đồng hoạt động ổn định, Admin sẽ có thêm điều kiện mở rộng nguồn nhiệm vụ, duy trì rate hấp dẫn và tổ chức chương trình đua top.\n\nKhông nạp tiền – Tham gia hoàn toàn miễn phí.\n💚 Cảm ơn mọi người đã đồng hành!")}</textarea></div>
 ${select('announcement_popup_tone','Màu chủ đạo',[['green','Xanh lúa'],['gold','Vàng lúa'],['blue','Xanh dương']],s.announcement_popup_tone)}
 ${select('announcement_popup_frequency','Tần suất',[['daily','Tối đa một lần/ngày'],['once','Một lần mỗi thông báo']],s.announcement_popup_frequency)}
 ${field('announcement_popup_start','Ngày bắt đầu (giờ Việt Nam)',s.announcement_popup_start,'type="date"')}
 ${field('announcement_popup_end','Ngày kết thúc (bao gồm ngày này)',s.announcement_popup_end,'type="date"')}
 ${adminToggle('announcement_popup_share','Hiện nút sao chép website',s.announcement_popup_share,esc)}
 ${field('announcement_popup_share_label','Tên nút chia sẻ',s.announcement_popup_share_label,'maxlength="60"')}
 ${field('announcement_popup_ack','Tên nút đóng',s.announcement_popup_ack,'maxlength="60" required')}
 <p class="note">Để trống ngày nếu không giới hạn. Nội dung được lưu vào thông báo chung của chuông; công tắc và lịch chỉ điều khiển popup. Xóa nội dung nếu muốn ẩn cả chuông. Mỗi trình duyệt ghi nhớ theo tài khoản; thông báo mới được hiện lại.</p>
 <button type="button" class="btn alt" data-action="preview-community-notice">Xem trước thông báo</button>`)}
 ${group('💬 Cộng đồng Telegram','Bật/tắt và quản lý liên kết mời nhóm',`
 ${adminToggle('telegram_group_enabled','Hiển thị nút tham gia Telegram',s.telegram_group_enabled,esc)}
 ${field('telegram_group_url','Liên kết mời nhóm Telegram',s.telegram_group_url||'','type="url" maxlength="300" placeholder="https://t.me/+..."')}
 <p class="note">Sao chép liên kết mời trong Telegram rồi dán vào đây. Khi bật và lưu, nút tham gia xuất hiện trên Tổng quan thành viên đã đăng nhập. Tắt sẽ ẩn nút nhưng vẫn giữ link.</p>`)}
 ${group('🎁 Phần thưởng và tỷ giá','Điểm danh, giới thiệu, quy đổi Lúa',`
 ${field('checkin_reward','Lúa thưởng điểm danh',s.checkin_reward,'type="number" min="0" max="10000000" required')}
 ${field('referral_reward','Lúa thưởng giới thiệu',s.referral_reward,'type="number" min="0" max="10000000" required')}
 ${field('lua_per_vnd','Bao nhiêu Lúa = 1 VNĐ',s.lua_per_vnd,'type="number" min="0" max="10000000" required')}`)}
 ${group('💸 Rút tiền và đổi thẻ cào','Mức rút tối thiểu, phí xử lý, ngưỡng miễn phí',`
 ${adminToggle('withdrawals_enabled','Cho phép yêu cầu rút',s.withdrawals_enabled,esc)}
 ${field('withdrawal_min_vnd','Mức rút tối thiểu (VNĐ)',s.withdrawal_min_vnd||'5000','type="number" min="1" max="10000000" step="1" required')}
 <p class="note">Mức tối thiểu chỉ áp dụng cho yêu cầu chuyển khoản mới. Cả hai phương thức dùng chung ngưỡng miễn phí; đổi thẻ tính theo từng thẻ. Nhập phí 0 để miễn phí phương thức đó.</p>
 ${field('payout_free_from_vnd','Miễn phí từ (VNĐ) – áp dụng cả hai',s.payout_free_from_vnd,'type="number" min="5000" max="10000000" step="1" required')}
 ${field('withdrawal_fee_vnd','Phí rút tiền dưới ngưỡng (VNĐ)',s.withdrawal_fee_vnd,'type="number" min="0" max="10000000" step="1" required')}
 ${field('card_fee_lua','Phí mỗi thẻ dưới ngưỡng (Lúa)',s.card_fee_lua,'type="number" min="0" max="10000000" step="1" required')}
 <p class="note">Yêu cầu cũ giữ nguyên phí. Từ chối sẽ hoàn đủ Lúa và phí đã giữ. Cần đặt tỷ giá và chuẩn bị nguồn chi trả trước khi bật rút.</p>`)}
 ${group('📋 Quy định rút tiền','Nội dung và thời gian thanh toán hiển thị cho thành viên',`
 <div class="field"><label for="withdrawal_rules">Nội dung quy định rút tiền</label><textarea id="withdrawal_rules" name="withdrawal_rules" rows="6" maxlength="2000" required>${esc(s.withdrawal_rules||'')}</textarea></div>
 ${field('withdrawal_payment_time','Thời gian thanh toán',s.withdrawal_payment_time||'1–3 ngày làm việc','required maxlength="120" placeholder="Ví dụ: 1–3 ngày làm việc"')}
 <p class="note">Nội dung hiển thị ngay trên trang rút tiền ngân hàng. Cài đặt này chỉ thay đổi thông báo, không tự duyệt hay chuyển tiền.</p>`)}
 ${group('📝 Cảnh báo trên trang nhiệm vụ','Dòng chữ dưới IP hiện tại, chỉ thay đổi nội dung hiển thị',`
 <div class="field"><label for="task_security_notice_vi">Cảnh báo — Tiếng Việt</label><textarea id="task_security_notice_vi" name="task_security_notice_vi" rows="3" maxlength="500" required>${esc(s.task_security_notice_vi)}</textarea></div>
 <div class="field"><label for="task_security_notice_hmn">Cảnh báo — Hmoob</label><textarea id="task_security_notice_hmn" name="task_security_notice_hmn" rows="3" maxlength="500" required>${esc(s.task_security_notice_hmn)}</textarea></div>
 <p class="note">Biểu tượng khiên được giữ nguyên. Lưu từng nội dung theo ngôn ngữ. Không thay đổi cách kiểm tra IP, thiết bị hoặc hạn mức.</p>`)}
 ${group('🛡️ Chống gian lận nhiệm vụ App','Kiểm soát tài khoản theo IP và trình duyệt',`
 <p class="note">Mỗi App chỉ làm một lần/tài khoản. Không giới hạn tổng số App được làm. Hai mục dưới chỉ kiểm soát số tài khoản, không phải số lượt nhiệm vụ.</p>
 ${adminToggle('quota_device_accounts_daily','Một tài khoản trên mỗi mã trình duyệt/ngày',s.quota_device_accounts_daily,esc)}
 ${field('quota_ip_accounts_daily','Số tài khoản được làm App trên cùng IP/ngày',s.quota_ip_accounts_daily,'type="number" min="0" max="100" required')}
 <p class="note">Nhập 0 để tắt giới hạn số tài khoản theo IP. Đặt lại lúc 00:00 giờ Việt Nam. Quy tắc này cũng áp dụng cho nhiệm vụ Video và Khác cũ.</p>`)}
 ${group('🔗 Chống gian lận nhiệm vụ Link','Chặn trùng IP và đổi tài khoản',`
 <p class="note"><strong>Không chỉnh số lượt Link tại đây.</strong> Số lượt của từng Link được chỉnh riêng trong Quản lý nhiệm vụ → Link rút gọn → Sửa.</p>
 ${adminToggle('quota_link_ip_exclusive','Chặn tài khoản khác làm cùng một Link trên cùng IP',s.quota_link_ip_exclusive,esc)}
 <p class="note">Ví dụ: A đã gửi Link X trên IP này, B không làm được Link X trên cùng IP, nhưng có thể làm Link Y nếu đủ điều kiện.</p>
 <h4>Chặn Fake IP trước khi cấp Link</h4>
 <p class="note">${d.proxy_key_configured?'Đã có Secret IPAPI_API_KEY.':'Chưa có Secret IPAPI_API_KEY trên Cloudflare; chưa thể bật.'} Khi bật, phát hiện VPN, Proxy hoặc Tor sẽ chặn cấp Link mới. Lỗi API cũng tạm dừng cấp Link mới; không khóa tài khoản.</p>
 ${adminToggle('link_proxy_enabled','Kiểm tra VPN / Proxy / Tor',s.link_proxy_enabled,esc,'Bật','Tắt',d.proxy_key_configured)}
 ${adminToggle('quota_link_device_exclusive','Một tài khoản làm Link trên mỗi mã trình duyệt/ngày',s.quota_link_device_exclusive,esc)}
 <p class="note">Khi bật, tài khoản khác không thể tiếp tục làm Link trên mã trình duyệt đã được sử dụng. Tài khoản ban đầu vẫn làm các Link theo hạn mức riêng. Đặt lại lúc 00:00 giờ Việt Nam.</p>
 <p class="note">Mã trình duyệt không phải IMEI. Dùng chung IP không tự khóa tài khoản hay xóa Lúa. Xem cảnh báo tại Chống gian lận.</p>`)}
 </div>`;
}
// Màn hình đọc quy tắc trước khi tạo phiên nhiệm vụ / chuyển sang link.
// Hủy chỉ đóng thông báo, không tiêu hao lượt và không gọi API start.
function showTaskRules(taskId){
 const task=state.memberTasks.find(t=>t.id===taskId);
 if(!task)throw new Error('Nhiệm vụ không còn trong danh sách. Hãy tải lại trang Nhiệm vụ.');
 if(task.coming_soon)throw new Error('Nhiệm vụ chưa mở.');
 const root=document.getElementById('modal-root');
 if(!root)throw new Error('Không tìm thấy cửa sổ thông báo.');
 state.pendingTaskRules=taskId;
 root.innerHTML=`<div class="modal-cover task-rules-cover"><section class="modal task-rules-modal" role="dialog" aria-modal="true" aria-labelledby="task-rules-title" aria-describedby="task-rules-subtitle">
  <div class="task-rules-scroll" tabindex="0" aria-label="Quy tắc bắt buộc">
  <div class="task-rules-header">
   <span class="task-rules-icon" aria-hidden="true">🛡️</span>
   <div><h3 id="task-rules-title">Xác nhận nhiệm vụ</h3>
    <p id="task-rules-subtitle">Đọc kỹ trước khi bắt đầu</p></div>
  </div>
  <dl class="task-rules-meta">
   <div><dt>Nhiệm vụ</dt><dd>${esc(task.title)}</dd></div>
   <div><dt>Thưởng dự kiến</dt><dd class="task-rules-reward">+${fmt(task.reward)} Lúa</dd></div>
  </dl>
  <h4 class="task-rules-heading">QUY TẮC BẮT BUỘC</h4>
  <ul class="task-rules-list">
   <li><span class="task-rules-rule-icon" aria-hidden="true">⊘</span><span>Không dùng tool, script, auto hay bất kỳ hành vi gian lận nào.</span></li>
   <li><span class="task-rules-rule-icon" aria-hidden="true">◎</span><span>Không dùng VPN, proxy hay trình duyệt ẩn danh khi làm nhiệm vụ.</span></li>
   <li><span class="task-rules-rule-icon" aria-hidden="true">♧</span><span>Không tạo nhiều tài khoản trên cùng một thiết bị để nhận thưởng.</span></li>
   <li><span class="task-rules-rule-icon" aria-hidden="true">≋</span><span>Không hoàn thành cùng một nhiệm vụ trên website kiếm thưởng khác rồi quay lại Trạm Có Lúa để làm lại hoặc nhận Lúa. Muốn nhận Lúa, phải bắt đầu nhiệm vụ tại Trạm Có Lúa.</span></li>
  </ul>
  <p class="task-rules-note">${task.partner_link?'Thưởng được ghi nhận sau khi nhiệm vụ hoàn thành và được xác nhận hợp lệ.':task.review_mode==='manual'?'Lượt quay về và phép tính không xác nhận doanh thu. Chỉ cộng Lúa sau khi Admin kiểm tra và duyệt nhiệm vụ hợp lệ theo điều kiện đối tác.':'Thưởng chỉ được ghi nhận khi nhiệm vụ vượt qua các bước xác minh của hệ thống và đáp ứng điều kiện áp dụng.'}</p>
  </div>
  <div class="task-rules-actions">
   <button type="button" class="btn task-rules-cancel" data-action="cancel-task-rules">Hủy</button>
   <button type="button" class="btn task-rules-accept" data-action="confirm-task-rules">▷ Bắt đầu</button>
  </div>
 </section></div>`;
}

// Tiến trình bắt đầu nhiệm vụ: hiển thị trạng thái thật của API, không giả xác minh.
function renderTaskStartProgress(taskId){
 const root=document.getElementById('modal-root');
 if(!root)return;
 const task=state.memberTasks.find(t=>t.id===taskId);
 root.innerHTML=`<div class="modal-cover task-start-cover">
  <section class="modal task-start-modal is-checking" role="dialog" aria-modal="true" aria-labelledby="task-start-title" aria-describedby="task-start-subtitle" aria-busy="true" tabindex="-1">
   <span class="task-start-kicker">🌾 TRẠM CÓ LÚA</span>
   <div class="task-start-heading">
    <span class="task-start-heading-icon"><span class="task-start-spinner" aria-hidden="true"></span></span>
    <div class="task-start-heading-text">
     <h3 id="task-start-title">${esc(task?.title||'Nhiệm vụ')}</h3>
     <p id="task-start-subtitle">Đang kiểm tra phiên nhiệm vụ...</p>
    </div>
   </div>
   <div class="task-start-status" role="status" aria-live="polite">
    <span class="task-start-status-icon">◌</span>
    <span>Hệ thống đang kiểm tra tài khoản và giới hạn của nhiệm vụ.</span>
   </div>
   <div class="task-start-accent" aria-hidden="true"></div>
  </section>
 </div>`;
 root.querySelector('.task-start-modal')?.focus({preventScroll:true});
}

let af4TurnstileLoad=null;
function loadAf4Turnstile(){
 if(window.turnstile?.render)return Promise.resolve(window.turnstile);
 if(af4TurnstileLoad)return af4TurnstileLoad;
 af4TurnstileLoad=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;
  const timer=setTimeout(()=>{script.remove();reject(new Error('Chưa tải được xác minh bảo mật.'));},12000);
  script.onload=()=>{clearTimeout(timer);if(window.turnstile?.render)resolve(window.turnstile);else reject(new Error('Chưa tải được xác minh bảo mật.'));};
  script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('Chưa tải được xác minh bảo mật.'));};
  document.head.append(script);
 }).catch(err=>{af4TurnstileLoad=null;throw err;});
 return af4TurnstileLoad;
}
async function solveAf4Challenge(error){
 const turnstile=await loadAf4Turnstile(),root=document.getElementById('modal-root');
 if(!root)throw new Error('Không mở được xác minh bảo mật.');
 root.innerHTML='<div class="modal-cover task-start-cover"><section class="modal" role="dialog" aria-modal="true"><h3>Xác minh bảo mật</h3><p class="note">Hoàn thành bước kiểm tra để tiếp tục nhiệm vụ. Chưa tính lượt.</p><div id="af4-challenge-widget"></div><button type="button" class="btn alt" id="af4-challenge-cancel">Hủy</button></section></div>';
 return new Promise((resolve,reject)=>{
  let widget=null,done=false,timer=null;
  const finish=(err,token)=>{
   if(done)return;done=true;clearTimeout(timer);
   if(widget!==null)try{turnstile.remove(widget);}catch{}
   if(err)reject(err);else resolve(token);
  };
  timer=setTimeout(()=>finish(new Error('Xác minh quá thời hạn. Vui lòng thử lại.')),180000);
  root.querySelector('#af4-challenge-cancel').onclick=()=>finish(new Error('Đã hủy xác minh. Chưa tính lượt.'));
  try{widget=turnstile.render('#af4-challenge-widget',{sitekey:error.challenge_site_key,action:'link_start',cData:error.challenge_context,size:'flexible',callback:token=>finish(null,token),'error-callback':()=>finish(new Error('Không hoàn thành được xác minh. Vui lòng thử lại.')),'expired-callback':()=>finish(new Error('Xác minh đã hết hạn. Vui lòng thử lại.'))});}
  catch(err){finish(err);}
 });
}
async function startTask(taskId,restartUnreturned=false){
 // Ignore duplicate taps while the same start request is being processed.
 if(state.taskStartInFlight)return;
 state.taskStartInFlight=true;
 // Không báo đã khởi tạo trước khi server xác nhận phiên nhiệm vụ thành công.
 renderTaskStartProgress(taskId);
 try{
  // A diagnostic failure must never stop a real member from continuing a task.
  let linkSignals='';
  if(state.memberTasks.find(t=>t.id===taskId)?.category==='link'){
   try{
    const signals=inspectBrowserSignals();
    linkSignals=[signals.automation,signals.emulator,signals.virtualGraphics].map(v=>v===true?'1':v===false?'0':'?').join('');
   }catch{}
  }
  const partner=state.memberTasks.find(t=>t.id===taskId&&t.partner_link);
  if(partner){
   const account=state.me?.user?.id;
   const result=await api('/api/pubcrypto/start','POST',{id:partner.partner_id,expected_reward:partner.reward},linkSignals);
   if(state.me?.user?.id!==account||state.pendingTaskRules!==taskId)return;
   let url;try{url=new URL(result?.url);}catch{}
   if(!result?.ok||!url||url.origin!=='https://pub.cryptolinkforearn.com'||url.pathname!=='/link-task/direct/'||!url.hash.startsWith('#token=owd_'))throw Error('Chưa nhận được liên kết nhiệm vụ hợp lệ.');
   rememberPartnerReturn(account,partner,result.issued_at);
   state.attempt=null;location.assign(url.href);return;
  }
  const path=`/api/tasks/${encodeURIComponent(taskId)}/start`,body=restartUnreturned?{restart_unreturned:true}:{};
  let data;
  try{data=await api(path,'POST',body,linkSignals);}
  catch(error){
   if(!error.challenge_required||!error.challenge_site_key||!error.challenge_context)throw error;
   const token=await solveAf4Challenge(error);
   renderTaskStartProgress(taskId);
   data=await api(path,'POST',{...body,turnstile_token:token},linkSignals);
  }
  if(!data?.attempt_id)throw new Error('Máy chủ chưa xác nhận tạo phiên nhiệm vụ. Hãy thử lại.');
  const autoOpenLink=data.category==='link'&&data.review_mode==='manual';
  const url=autoOpenLink?String(data.task_url||''):'';
  if(autoOpenLink){
   // URL constructor works on older Android browsers without URL.canParse.
   let parsed=null;
   try{if(/^https:\/\//i.test(url))parsed=new URL(url);}catch{}
   if(!parsed||parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)
    throw new Error('Admin chưa cài liên kết HTTPS hợp lệ cho nhiệm vụ này.');
  }
  if(autoOpenLink){
   // Link rút gọn mở trong CÙNG tab, không tạo trang mới hoặc nộp bằng chứng sớm.
   state.attempt=null;
   location.assign(url);
   return;
  }
  state.attempt={...data,taskId};renderAttemptModal();if(data.resumed)toast('Đã khôi phục phiên App đang làm. Bạn có thể gửi xác nhận.');
 }catch(error){
  // Khi lỗi, trở lại bảng quy tắc để thử lại, không để người dùng mắc kẹt trong spinner.
  const root=document.getElementById('modal-root');
  if(root?.querySelector('.task-start-cover'))root.innerHTML='';
  if(state.pendingTaskRules===taskId)showTaskRules(taskId);
  throw error;
 }finally{
  state.taskStartInFlight=false;
 }
}

let gmailHistoryRequest=0,gmailContextGeneration=0;
function clearGmailTaskContext(){
 gmailContextGeneration++;
 clearGmailTaskInputs();
 if(state.attempt?.category==='gmail')state.attempt=null;
}
function gmailDailyLimitText(data){
 const limit=Number(data?.gmail_daily_limit)||0;
 return limit>0?'Mỗi thành viên được gửi tối đa '+fmt(limit)+' hồ sơ/ngày. Đặt lại lúc 00:00 (giờ Việt Nam).':'';
}
function updateGmailDailyLimit(form,data){
 if(data?.gmail_daily_limit===undefined)return;
 const note=form.closest?.('.gmail-task-form')?.querySelector('[data-gmail-daily-quota]');
 if(note){note.textContent=gmailDailyLimitText(data);note.hidden=Number(data.gmail_daily_limit)<=0;}
}
function renderGmailSubmissionForm(task){
 const suffix=esc(task.id);
 return `<section class="card gmail-task-form"><div class="gmail-task-heading"><span aria-hidden="true">✉</span><div><span class="eyebrow">NHIỆM VỤ GMAIL</span><h3>${esc(task.title)}</h3></div></div>
 ${task.description?`<p class="gmail-task-description">${esc(task.description)}</p>`:''}
 <div class="gmail-task-reward"><span>Thưởng khi được duyệt</span><strong>🌾 ${fmt(task.reward)} Lúa</strong></div>
 <p class="gmail-task-pending">Gửi nhiệm vụ để Admin kiểm tra. Bạn có thể gửi tiếp khi còn lượt theo cài đặt nhiệm vụ.</p>
 <p class="note" data-gmail-daily-quota ${Number(task.gmail_daily_limit)>0?'':'hidden'}>${esc(gmailDailyLimitText(task))}</p>
 <form data-form="gmail-task-submit" data-task-id="${suffix}" autocomplete="off">
 <div class="field"><label for="gmail-email-${suffix}">Tài khoản Gmail</label><input id="gmail-email-${suffix}" name="gmail_email" type="email" inputmode="email" required maxlength="254" autocomplete="off" autocapitalize="none" spellcheck="false" data-gmail-private></div>
 <div class="field"><label for="gmail-password-${suffix}">Mật khẩu Gmail</label><input id="gmail-password-${suffix}" name="gmail_password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" autocapitalize="none" spellcheck="false" data-gmail-private></div>
 <aside class="gmail-task-warning" role="note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 4.7 4.1 7.7 8 9 3.9-1.3 8-4.3 8-9V6l-8-3Z"/><path d="M12 8v5m0 3h.01"/></svg><div><strong>Gửi đúng mật khẩu và đăng xuất ngay sau khi gửi.</strong><p>Không thay đổi mật khẩu cho đến khi nhiệm vụ được duyệt.</p></div></aside>
 <button class="btn gmail-task-submit" type="submit">Gửi nhiệm vụ →</button></form></section>`;
}
function renderGmailTaskHistory(data){
 if(data?.load_error)return `<div class="gmail-history-empty"><p>Chưa tải được lịch sử gửi.</p><button class="btn alt" data-action="gmail-history-page" data-page="1">Thử lại</button></div>`;
 const rows=data?.submissions||[],page=Number(data?.page)||1;
 return `${rows.length?`<div class="gmail-history-list">${rows.map(c=>`<article class="gmail-history-item"><div class="gmail-history-top"><strong>${esc(c.gmail_email||'Chưa đọc được địa chỉ Gmail')}</strong>${chip(c.status)}</div><div class="gmail-history-meta"><span>${esc(c.title)}</span><time>${dt(c.created_at)}</time></div><div class="gmail-history-reward">🌾 ${fmt(c.reward)} Lúa${c.status==='pending'?' · Thưởng khi được duyệt':c.status==='rejected'?' · Không cộng thưởng':' · Đã cộng thưởng'}</div></article>`).join('')}</div>`:'<p class="gmail-history-empty">Bạn chưa gửi hồ sơ Gmail nào.</p>'}
 <div class="gmail-history-pagination"><button class="btn alt sm" data-action="gmail-history-page" data-page="${page-1}" ${page<=1?'disabled':''}>‹ Trước</button><span>Trang ${fmt(page)}</span><button class="btn alt sm" data-action="gmail-history-page" data-page="${page+1}" ${data?.has_more?'':'disabled'}>Sau ›</button></div>`;
}
async function gmailTasksPage(){
 const [data,history]=await Promise.all([api('/api/tasks'),api('/api/tasks/gmail/history?page=1').catch(()=>({load_error:true}))]);
 state.memberTasks=data.tasks;
 const tasks=data.tasks.filter(t=>t.category==='gmail');
 return `${heading('Nhiệm vụ Gmail','Gửi thông tin trực tiếp. Mỗi hồ sơ được Admin xét duyệt riêng.')}
 <div class="gmail-task-forms">${tasks.length?tasks.map(renderGmailSubmissionForm).join(''):empty('Hiện chưa có nhiệm vụ Gmail','Admin cần tạo và bật nhiệm vụ để nhận hồ sơ.')}</div>
 <section class="card gmail-task-history"><div class="gmail-history-heading"><span aria-hidden="true">◷</span><div><h3>Lịch sử Gmail đã gửi</h3><p>Theo dõi kết quả xét duyệt từng hồ sơ.</p></div></div><div id="gmail-task-history-content">${renderGmailTaskHistory(history)}</div></section>`;
}
async function refreshGmailTaskHistory(page=1){
 const root=document.getElementById('gmail-task-history-content');if(!root)return;
 const sequence=navigationSequence,userId=state.me?.user?.id,generation=gmailContextGeneration,request=++gmailHistoryRequest;
 const current=()=>generation===gmailContextGeneration&&request===gmailHistoryRequest&&sequence===navigationSequence&&state.view==='tasks'&&state.taskFilter==='gmail'&&state.me?.user?.id===userId&&document.getElementById('gmail-task-history-content')===root;
 try{const result=await api('/api/tasks/gmail/history?page='+encodeURIComponent(page));if(current())root.innerHTML=renderGmailTaskHistory(result);}
 catch{if(current())root.innerHTML=renderGmailTaskHistory({load_error:true});}
}
async function submitGmailTaskForm(form,b){
 const taskId=form.dataset.taskId,sequence=navigationSequence,userId=state.me?.user?.id,generation=gmailContextGeneration;
 const inputs=[...form.querySelectorAll('[data-gmail-private]')];
 const current=()=>generation===gmailContextGeneration&&sequence===navigationSequence&&state.view==='tasks'&&state.taskFilter==='gmail'&&state.me?.user?.id===userId&&form.isConnected;
 let body;
 try{
  const email=String(b.gmail_email||'').trim();
  if(!/^[^\s@]+@gmail\.com$/i.test(email))throw new Error('Nhập địa chỉ @gmail.com hợp lệ.');
  if(typeof b.gmail_password!=='string'||b.gmail_password.length<8||b.gmail_password.length>128)throw new Error('Mật khẩu Gmail cần từ 8 đến 128 ký tự.');
  body={gmail_email:email,gmail_password:b.gmail_password,gmail_consent:true};
  for(const input of inputs)input.disabled=true;
  const pending=api('/api/tasks/'+encodeURIComponent(taskId)+'/submit','POST',body);
  clearGmailTaskInputs(form);body.gmail_password='';body.gmail_email='';b.gmail_password='';b.gmail_email='';
  const result=await pending;if(!current())return;
  if(result.status!=='pending'||!result.id)throw new Error('Chưa nhận được xác nhận gửi hồ sơ. Vui lòng kiểm tra lịch sử.');
  updateGmailDailyLimit(form,result);
  form.reset();inlineToast(form,result.gmail_daily_limit>0&&result.gmail_daily_remaining===0?'Đã gửi nhiệm vụ, đang chờ Admin duyệt. Bạn đã dùng hết lượt hôm nay; lượt mới mở lúc 00:00 (giờ Việt Nam).':'Đã gửi nhiệm vụ, đang chờ Admin duyệt. Bạn có thể tiếp tục gửi.');
  void refreshGmailTaskHistory(1);
 }catch(error){if(current()){updateGmailDailyLimit(form,error);throw error;}}
 finally{
  clearGmailTaskInputs(form);for(const input of inputs)input.disabled=false;b.gmail_password='';b.gmail_email='';
  if(body){body.gmail_password='';body.gmail_email='';}
 }
}

function renderAttemptModal(){
 const a=state.attempt;if(!a)return;
 const remain=a.category==='video'?Math.max(0,Math.ceil((a.available_at-Date.now())/1000)):0;
 const root=document.getElementById('modal-root');
 root.innerHTML=`<div class="modal-cover"><section class="modal"><button class="close" type="button" data-action="close-modal" aria-label="Đóng">×</button>
 <span class="eyebrow">KIỂM TRA THỰC HIỆN</span><h3>Hoàn thành nhiệm vụ</h3>
 ${a.task_url?`<p><a class="btn alt" href="${safeUrl(a.task_url)}" target="_blank" rel="noopener noreferrer">Mở liên kết nhiệm vụ ↗</a></p>`:''}
 ${a.category==='link'?'<p class="note">Nếu link được cấu hình quay về Trạm Có Lúa, hệ thống tự ghi nhận Chờ đối soát khi đến trang đích. Không cần nhập lại mã trên website. Chỉ Admin xác minh nguồn thu hợp lệ mới duyệt thưởng.</p>':''}
 ${a.category==='app'?'<p class="note">Bạn có thể rời website để cài ứng dụng rồi quay lại. Bấm Bắt đầu / Tiếp tục xác nhận để mở lại nhiệm vụ. Báo hoàn thành chỉ gửi yêu cầu chờ Admin xác minh, chưa cộng Lúa.</p>':`<p class="note">Hãy thực hiện đúng yêu cầu trước khi xác nhận. Hệ thống kiểm tra ${a.category==='video'?'thời gian và ':''}CAPTCHA; ${a.review_mode==='manual'?'Admin sẽ duyệt bằng chứng bạn gửi.':'với chế độ tự động, hệ thống không thể xác minh hoạt động bên ngoài trang web.'}</p>`}
 ${a.app_simple_confirmation&&!a.app_no_photo?'<div class="callout">Đã thực hiện theo hướng dẫn? Bấm xác nhận để gửi Admin duyệt.</div>':a.app_no_photo?'<div class="callout">🎮 Nhập mã giới thiệu Color Sort thành công, sau đó xác nhận. Không cần gửi ảnh. Admin sẽ đối chiếu với ứng dụng và quyết định thưởng 30 hoặc 40 Lúa.</div>':a.category==='app'?'<div class="callout">📱 Hãy cài app, đăng ký tài khoản mới, nhập mã giới thiệu được hiển thị ở danh sách nhiệm vụ và chụp màn hình xác nhận thành công.</div>':''}
 <form data-form="task-claim">${a.category==='app'?'':`<div class="captcha">${a.a} + ${a.b} = ?</div>
 ${field('answer','Kết quả phép cộng','', 'required type="number" min="0" max="30" inputmode="numeric"')}`}
 ${a.app_no_photo||a.app_simple_confirmation?'':a.category==='app'?`<div class="field"><label for="photo">Ảnh chụp màn hình bằng chứng (bắt buộc)</label><input id="photo" name="photo" type="file" accept="image/*" required><p class="note">Ảnh sẽ được tự nén trước khi gửi. Hãy che mật khẩu, OTP, số điện thoại và thông tin nhạy cảm.</p></div><div class="field"><label for="evidence">Ghi chú cho Admin (không bắt buộc)</label><textarea id="evidence" name="evidence" maxlength="200" placeholder="Ví dụ: Đã đăng ký và nhập mã thành công"></textarea></div>`:a.review_mode==='manual'?`<div class="field"><label for="evidence">Bằng chứng / URL xác nhận / mô tả (≥12 ký tự)</label><textarea id="evidence" name="evidence" minlength="12" required placeholder="Dán URL bằng chứng hoặc trình bày chi tiết kết quả..."></textarea></div>`:''}
 <button class="btn" type="submit">${a.category==='app'?'Đã hoàn thành – Báo Admin':remain>0?'Gửi khi đủ thời gian':'Xác nhận hoàn thành'} →</button>
 ${a.category==='video'?`<p class="note" id="wait-hint">${remain>0?`Bạn còn cần chờ ít nhất ${remain} giây để xác nhận.`:'Đã đủ thời gian tối thiểu.'}</p>`:''}</form></section></div>`;
}

// Chrome Android / Safari iPhone: vuốt quay lại từ website nhiệm vụ có thể
// khôi phục trang cũ từ back-forward cache (BFCache), giữ cả popup "Đang chuyển".
// Chỉ tải lại khi tài liệu THỰC SỰ đã rời khỏi trang Nhiệm vụ rồi quay về.
// Không gửi /start hay /return, không tiêu tốn thêm lượt và không tự cộng Lúa.
let taskPageWasLeft=false;
let taskPageReturnReloading=false;
function reloadTaskPageOnHistoryReturn(){
 if(!taskPageWasLeft||taskPageReturnReloading||document.hidden)return;
 taskPageWasLeft=false;
 taskPageReturnReloading=true;
 window.location.reload();
}
window.addEventListener('pagehide',()=>{
 const modalRoot=document.getElementById('modal-root');
 const taskDialog=modalRoot?.querySelector('.task-start-cover, form[data-form="task-claim"]');
 if(state.me?.user?.role==='member'&&(state.view==='tasks'||taskDialog))
  taskPageWasLeft=true;
});
window.addEventListener('pageshow',event=>{
 if(event.persisted)reloadTaskPageOnHistoryReturn();
});
document.addEventListener('visibilitychange',()=>{
 // Trình duyệt trên điện thoại có thể kích hoạt visibilitychange trước pageshow.
 if(!document.hidden)reloadTaskPageOnHistoryReturn();
});
// Refresh only a pending Telegram link on return; do not interrupt other menus.
// Normal reloads retain the tab menu; a long background absence starts at overview.
function resumeMemberMenu(){
 const user=state.me?.user;
 if(document.hidden||user?.role!=='member'||taskPageReturnReloading||state.returnChallenge||new URLSearchParams(location.search).has('link_return')||!document.getElementById('viewContent'))return;
 try{
  const key=menuKey(user),saved=JSON.parse(sessionStorage.getItem(key)||'null');
  if(menuAwayTooLong(saved)){
   sessionStorage.removeItem(key);taskPageReturnReloading=true;window.location.reload();return;
  }
  if(saved?.leftAt)rememberMenu(state.view);
 }catch{}
}
window.addEventListener('pagehide',noteMenuDeparture);
window.addEventListener('pageshow',resumeMemberMenu);
document.addEventListener('visibilitychange',()=>{if(document.hidden)noteMenuDeparture();else resumeMemberMenu();});
async function refreshTelegramPayoutCard(status){
 const slot=document.getElementById('telegram-payout-slot'),userId=state.me?.user?.id;
 if(!slot||state.view!=='withdrawals')return;
 const r=status?.enabled===true?status:await api('/api/telegram/cards');
 if(slot.isConnected&&state.me?.user?.id===userId&&state.view==='withdrawals'){
  slot.innerHTML=telegramPayoutCard(r,esc);window.TramI18n?.translateTree?.(slot);
 }
}
let telegramRefreshBusy=false;
async function refreshTelegramCardLink(){
 const section=document.querySelector('#telegram-card-link[data-pending="1"]'),user=state.me?.user;
 if(document.hidden||telegramRefreshBusy||!section||user?.role!=='member'||state.view!=='withdrawals')return;
 telegramRefreshBusy=true;
 try{
  const r=await api('/api/telegram/cards');
  if(section.isConnected&&state.me?.user?.id===user.id&&state.view==='withdrawals'&&(!r.pending||r.linked))await refreshTelegramPayoutCard(r);
 }catch{}finally{telegramRefreshBusy=false;}
}
window.addEventListener('pageshow',refreshTelegramCardLink);
window.addEventListener('focus',refreshTelegramCardLink);
document.addEventListener('visibilitychange',refreshTelegramCardLink);
async function shrinkAppProof(file) {
 if (!file || !file.size) throw new Error('Bạn cần chọn ảnh chụp màn hình trước khi gửi.');
 if (file.size > 20*1024*1024) throw new Error('Ảnh gốc vượt 20 MB. Hãy chọn ảnh chụp màn hình nhỏ hơn.');
 // Read the selected file as data: because the site's CSP permits data: images,
 // but intentionally does not permit blob: image sources.
 const imageData=await new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(String(reader.result));
   reader.onerror=()=>reject(new Error('Không đọc được tệp ảnh. Hãy chọn lại ảnh rồi thử gửi.'));
   reader.onabort=()=>reject(new Error('Đọc ảnh đã bị hủy. Hãy chọn lại ảnh.'));
   reader.readAsDataURL(file);
 });
 const img=await new Promise((resolve,reject)=>{
   const element=new Image();
   element.onload=()=>resolve(element);
   element.onerror=()=>reject(new Error('Không thể mở ảnh này. Hãy thử chụp màn hình mới hoặc chọn ảnh JPG/PNG khác.'));
   element.src=imageData;
 });
 if (!img.naturalWidth || !img.naturalHeight) throw new Error('Ảnh không hợp lệ.');
 const dimensions=[1400,1100,900,720,600];
 for (const maxSide of dimensions) {
   const scale=Math.min(1,maxSide/Math.max(img.naturalWidth,img.naturalHeight));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
   canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const context=canvas.getContext('2d');
   if(!context)throw new Error('Không thể xử lý ảnh trên trình duyệt này.');
   context.fillStyle='#fff';
   context.fillRect(0,0,canvas.width,canvas.height);
   context.drawImage(img,0,0,canvas.width,canvas.height);
   for (const quality of [0.79,0.65,0.5]) {
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
     if (blob && blob.size>=1000 && blob.size<=175000) {
       return await new Promise((resolve,reject)=>{
         const reader=new FileReader();
         reader.onload=()=>resolve(String(reader.result));
         reader.onerror=()=>reject(new Error('Không đọc được ảnh đã nén.'));
         reader.readAsDataURL(blob);
       });
     }
   }
 }
 throw new Error('Ảnh quá phức tạp để nén dưới 180 KB. Hãy cắt ảnh rồi thử lại.');
}

async function afterAction(view=state.view){if(state.me)await navigate(view);}

function updateWithdrawalFields(form){
 if(!form)return;
 const savedId=form.querySelector('[name="saved_account_id"]')?.value||'';
 const saved=state.savedPayoutAccounts.find(a=>a.id===savedId);
 const isOther=form.querySelector('[name="bank_name"]')?.value==='other';
 const enabled=!form.querySelector('button[type="submit"]')?.disabled;
 const bank=form.querySelector('#withdraw-bank-fields');
 const other=form.querySelector('#withdraw-bank-other'),preview=form.querySelector('#saved-payout-preview');
 const saveLine=form.querySelector('#withdraw-save-account-line');
 if(saveLine){saveLine.hidden=!!saved;saveLine.querySelector('input').disabled=!!saved||!enabled;}
 if(!bank||!other)return;
 bank.hidden=!!saved;other.hidden=!!saved||!isOther;
 for(const input of bank.querySelectorAll('input,select')){
   const active=!saved&&(input.name!=='bank_other'||isOther)&&enabled;
   input.disabled=!active;input.required=active;
 }
 const account=form.querySelector('[name="bank_account"]');
 if(account){
   const bvbank=form.querySelector('[name="bank_name"]')?.value==='BVBank';
   account.setAttribute('inputmode',bvbank?'text':'numeric');
   account.setAttribute('pattern',bvbank?'[A-Za-z0-9]{5,30}':'[0-9]{5,30}');
   account.placeholder=bvbank?'Ví dụ: 99ZP... hoặc số tài khoản':'Nhập số tài khoản ngân hàng';
 }
 if(preview){
   preview.textContent=saved?
     'Đã chọn: '+saved.bank_name+' · '+saved.account_number+' · '+saved.account_owner:
     'Muốn dùng lại lần sau, tích ô lưu mặc định.';
 }
}
function updatePayoutAccountFields(form){
 if(!form)return;
 const bankFields=form.querySelector('#saved-bank-fields'),bank=form.querySelector('[name="bank_name"]');
 const other=form.querySelector('#saved-bank-other'),otherInput=form.querySelector('[name="bank_other"]');
 const number=form.querySelector('[name="account_number"]');
 const isOther=bank?.value==='other';
 if(bankFields)bankFields.hidden=false;
 if(bank){bank.disabled=false;bank.required=true;}
 if(other)other.hidden=!isOther;
 if(otherInput){otherInput.disabled=!isOther;otherInput.required=isOther;}
 if(number){
   const bvbank=bank?.value==='BVBank';
   number.setAttribute('inputmode',bvbank?'text':'numeric');
   number.setAttribute('pattern',bvbank?'[A-Za-z0-9]{5,30}':'[0-9]{5,30}');
   number.placeholder=bvbank?'Ví dụ: 99ZP...':'Nhập số tài khoản';
 }
}
// Chỉ chọn mức rút lớn nhất mà ví đủ cả số tiền lẫn phí.
function maximumWithdrawLua(balance,rate,minVnd=5000,freeFromVnd=25000,feeVnd=2000){
 if(!Number.isSafeInteger(balance)||balance<=0||!Number.isSafeInteger(rate)||rate<=0)return 0;
 const freeMax=Math.floor(Math.min(balance,1000000000)/rate);
 if(freeMax>=Math.max(freeFromVnd,minVnd))return freeMax*rate;
 const paidMax=Math.min(freeFromVnd-1,Math.floor(balance/rate)-feeVnd,Math.floor(1000000000/rate)-feeVnd);
 return paidMax>=minVnd?paidMax*rate:0;
}
function updateWithdrawalPreview(form){
 if(!form)return;
 const rate=Number(form.dataset.rate||0),fixedFeeVnd=Number(form.dataset.feeVnd||2000);
 const freeFromVnd=Number(form.dataset.freeFromVnd||25000),minVnd=Number(form.dataset.minVnd||5000);
 const input=form.querySelector('[name="amount"]');
 const raw=String(input?.value||'').trim(),amount=Number(raw);
 const valid=raw!==''&&Number.isSafeInteger(amount)&&amount>0&&rate>0&&amount%rate===0;
 const vnd=valid?amount/rate:0,eligible=valid&&vnd>=minVnd;
 const fee=eligible&&vnd<freeFromVnd?fixedFeeVnd*rate:0;
 const values=[
  ['withdraw-base',valid?fmt(amount)+' Lúa':'—'],
  ['withdraw-fee',eligible?(fee?fmt(fee)+' Lúa ('+fmt(fixedFeeVnd)+'đ)':'Miễn phí'):'—'],
  ['withdraw-total',eligible?fmt(amount+fee)+' Lúa':'—'],
  ['withdraw-payout',valid?fmt(vnd)+' ₫':'—']
 ];
 for(const [id,value] of values){const el=form.querySelector('#'+id);if(el)el.textContent=value;}
 const expected=form.querySelector('[name="expected_fee_lua"]');if(expected)expected.value=String(fee);
 const help=form.querySelector('#withdraw-fee-help');if(help)help.textContent=valid&&!eligible
  ?'Mức rút tối thiểu là '+fmt(minVnd)+'đ. Vui lòng nhập số tiền lớn hơn.'
  :'Khách nhận đủ tiền rút; phí được giữ thêm bằng Lúa. Nếu Admin từ chối hoặc thông tin nhận tiền sai, toàn bộ Lúa và phí được hoàn.';
}
function updateCardPreview(form){
 if(!form)return;
 const value=Number(form.querySelector('[name="denomination_vnd"]:checked')?.value||0);
 const quantity=Math.max(1,Math.min(5,Number(form.querySelector('[name="quantity"]')?.value)||1));
 const rate=Number(form.dataset.rate||0),fee=value>=Number(form.dataset.freeFrom||Infinity)?0:Number(form.dataset.fee||0);
 const expected=form.querySelector('[name="expected_fee_lua"]');if(expected)expected.value=String(fee);
 const base=value*rate*quantity,total=base+fee*quantity;
 for(const [id,text] of [
  ['card-face',fmt(value*quantity)+'đ'],
  ['card-base',fmt(base)+' Lúa'],
  ['card-fee',fee?fmt(fee*quantity)+' Lúa':'Miễn phí'],
  ['card-total',fmt(total)+' Lúa']
 ]){
  const el=form.querySelector('#'+id);
  if(el)el.textContent=text;
 }
}
app.addEventListener('input',e=>{
 if(e.target.matches('form[data-form="withdraw"] [name="amount"]'))updateWithdrawalPreview(e.target.closest('form'));
 if(e.target.matches('#admin-review-search')){
  const needle=e.target.value.trim().toLocaleLowerCase('vi');
  app.querySelectorAll('.admin-reviews-panel .review-compact-item').forEach(row=>{
   row.hidden=!row.textContent.toLocaleLowerCase('vi').includes(needle);
  });
 }
});
app.addEventListener('input',e=>{
 if(e.target.matches('form[data-secret-owners] [name="id"],form[data-secret-owners] [name="host"]'))refreshSharedSecretChoices(e.target.form);
});
app.addEventListener('change',e=>{
 if(e.target.matches('[data-shop-order-filter]')){filterShopHistory(e.target);return;}
 if(e.target.matches('[name="gmail_limit_mode"]')){
  const input=e.target.closest('form[data-form="admin-task"]')?.querySelector('[name="gmail_daily_limit"]');
  if(input){input.disabled=e.target.value!=='daily';input.required=!input.disabled;}return;
 }
 if(e.target.matches('form[data-secret-owners] [name="shared_secret_id"]'))refreshSharedSecretChoices(e.target.form);
 if(e.target.matches('[data-source-api-group] [name="edit_saved_api"]')){
  const entry=e.target.closest('[data-source-entry]');if(entry)showSavedSourceEditor(entry,e.target.value);
 }
 if(e.target.matches('form[data-form="link-source-test"] [name="profile_method"],form[data-form="link-source-test"] [name="kind"]')){
  const form=e.target.closest('form'),selected=JSON.parse(form.dataset.testApis||'[]').find(x=>x.method===form.elements.profile_method.value);
  if(e.target.name==='profile_method'){form.elements.kind.replaceChildren(new Option('Tạo link kiểm thử (không thưởng)','create'),...(selected?.view?[new Option('Kiểm tra view','view')]:[]));form.querySelector('[data-source-result]').textContent='';}
  form.querySelector('[data-test-alias]').hidden=form.elements.kind.value!=='view';
 }
 if(e.target.matches('form[data-form="link-source-save"] [name="create_format"]')){
  const form=e.target.closest('form'),fields=form.querySelector('[data-source-json-fields]');
  if(fields)fields.hidden=e.target.value!=='json';
  if(e.target.value==='redirect'&&form.elements.short_path){form.elements.short_path.value='';form.elements.alias_path.value='';}
 }
 if(e.target.matches('#task-form [name="link_source_id"]')){
  const form=e.target.closest('form'),options=form.querySelector('#task-source-api-options');
  if(options)options.hidden=!e.target.value;
  const selectedSource=JSON.parse(form.dataset.sourceCapabilities||'[]').find(s=>s.id===e.target.value);
  const createSelect=form.elements.link_source_creation;
  createSelect.replaceChildren(...sourceCreationChoices(selectedSource).map(([value,label])=>new Option(label,value)));
  createSelect.value=selectedSource?.create_ready?'api':'manual';if(!selectedSource)form.elements.link_source_verification.value='manual';
 }
 if(e.target.matches('#task-form [name="link_source_id"],#task-form [name="link_source_creation"],#task-form [name="link_source_verification"]')){
  const form=e.target.closest('form'),source=JSON.parse(form.dataset.sourceCapabilities||'[]').find(s=>s.id===form.elements.link_source_id.value);
  const method=form.elements.link_source_creation.value,creation=method==='manual'?'manual':'api',selected=sourceForMethod(source,method),verification=form.elements.link_source_verification;
  const manualField=form.querySelector('[data-manual-link-field]');if(manualField)manualField.hidden=creation==='api';
  const choices=sourceVerificationChoices(selected,creation),previous=verification.value;
  verification.replaceChildren(...choices.map(([value,label])=>new Option(label,value)));
  verification.value=choices.some(([v])=>v===previous)?previous:'manual';
  form.querySelector('[data-source-verification-hint]').textContent=sourceVerificationHint(selected,creation,verification.value);
 }
 if(e.target.matches('input[data-shop-image-input]')){
  previewShopPhoto(e.target).catch(err=>toast(err.message,true));
 }
 if(e.target.matches('form[data-form="card-redeem"] [name="denomination_vnd"]'))updateCardPreview(e.target.closest('form'));
 if(e.target.matches('form[data-form="withdraw"] [name="amount"]'))updateWithdrawalPreview(e.target.closest('form'));
 if(e.target.matches('form[data-form="payout-account"] [name="payment_method"],form[data-form="payout-account"] [name="bank_name"]')){
  updatePayoutAccountFields(e.target.closest('form'));
 }
 if(e.target.matches('form[data-form="withdraw"] [name="bank_name"],form[data-form="withdraw"] [name="saved_account_id"]')){
  updateWithdrawalFields(e.target.closest('form'));
 }

});

window.addEventListener('resize',()=>{
 if(app.querySelector('.layout'))setMenuOpen(false);
});
app.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&document.querySelector('#modal-root .task-result-cover')){
  e.preventDefault();closeTaskResultModal(()=>checkApprovedTaskPopups().catch(()=>{}));return;
 }
 if(!app.querySelector('.layout.menu-open'))return;
 if(e.key==='Escape'){e.preventDefault();setMenuOpen(false,true);return;}
 if(e.key!=='Tab')return;
 const buttons=[...app.querySelectorAll('#site-menu button:not([disabled])')];
 if(!buttons.length)return;
 const first=buttons[0],last=buttons[buttons.length-1];
 if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
});
app.addEventListener('input',e=>{if(e.target.id!=='source-search')return;const q=e.target.value.trim().toLocaleLowerCase('vi');for(const entry of app.querySelectorAll('[data-source-entry]'))entry.hidden=Boolean(entry.dataset.sourceId)&&!((entry.querySelector('summary')?.textContent||'')+' '+entry.dataset.sourceId).toLocaleLowerCase('vi').includes(q);});
// Keep only one provider expanded, including browsers without details name grouping.
app.addEventListener('click',e=>{const summary=e.target.closest('[data-source-entry] > summary');if(summary&&!summary.parentElement.open){for(const other of app.querySelectorAll('[data-source-entry]'))if(other!==summary.parentElement)other.open=false;}});
// Reveal required inputs in collapsed sections when native validation rejects a save.
app.addEventListener('invalid',e=>{if(e.target.closest('[data-source-entry],.admin-panel-fold,.admin-record-detail'))for(let p=e.target.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;},true);
app.addEventListener('click',async e=>{
 if(e.target.classList?.contains('task-result-cover')){closeTaskResultModal(()=>checkApprovedTaskPopups().catch(()=>{}));return;}
 const el=e.target.closest('button[data-go],button[data-auth],button[data-action]');if(!el)return;
 if(el.dataset.auth){state.authMode=el.dataset.auth;renderAuth();return;}
 if(el.dataset.go){if(!state.me)return;if(state.me.user.role==='member'&&el.dataset.go==='tasks'&&['app','link','gmail'].includes(el.dataset.filter))state.taskFilter=el.dataset.filter;if(el.dataset.shopHistory==='requests'&&state.me.user.role==='member')state.shopHistoryTab='requests';const wasOpen=!!app.querySelector('.layout.menu-open');setMenuOpen(false);await navigate(el.dataset.go);if(el.dataset.requestId){const target=document.getElementById('shop-request-'+el.dataset.requestId);target?.scrollIntoView({block:'nearest'});}if(['shop-orders','admin-shop'].includes(el.dataset.go))refreshHeaderNotifications(false).catch(()=>{});if(wasOpen){const title=document.getElementById('topTitle');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}}return;}
 const act=el.dataset.action;
 if(el.disabled)return;
 // Do not run another command behind an unanswered confirmation. Closing/navigating remains possible.
 if(tlActiveDialog?.panel.isConnected&&!['close-modal','close-menu','close-notifications','toggle-menu'].includes(act))return;
 const releaseInteraction=beginInteraction(interactionKey('click',act,el.dataset.id||''));
 if(!releaseInteraction)return;
 const toast=(msg,bad=false)=>inlineToast(el,msg,bad);
 try{
  if(act==='member-history-tab'||act==='member-history-filter'){if(state.me?.user?.role==='member'&&state.view==='history')handleMemberHistoryAction(el);return;}
  if(act==='payout-method'){
   if(state.me?.user?.role!=='member'||state.view!=='withdrawals'||!['bank','card'].includes(el.dataset.method))return;
   if(state.payoutMethod===el.dataset.method)return;
   state.payoutMethod=el.dataset.method;await navigate('withdrawals');return;
  }
  if(act.startsWith('payout-account-')){
   if(await handlePayoutAccountAction(act,el,{api,toast,navigate:async()=>{state.savedManagerOpen=true;await navigate('withdrawals');}}))return;
  }
  if(act==='card-quantity'){
   const form=el.closest('form[data-form="card-redeem"]'),input=form?.elements.quantity;
   if(!input||input.disabled||el.disabled)return;
   const delta=Number(el.dataset.delta);if(![-1,1].includes(delta))return;
   const quantity=Math.max(1,Math.min(5,Number(input.value)+delta));
   input.value=String(quantity);
   form.querySelector('[data-delta="-1"]').disabled=quantity<=1;
   form.querySelector('[data-delta="1"]').disabled=quantity>=5;
   updateCardPreview(form);return;
  }
  if(act.startsWith('card-')){
   const decision=['card-admin-approve','card-admin-reject','card-admin-hold','card-admin-resume'].includes(act);
   if(decision&&adminCardDecisionPending)return;
   if(decision)adminCardDecisionPending=true;
   try{
    if(await handleCardAction(act,el,{api,toast,navigate,refreshTelegram:refreshTelegramPayoutCard}))return;
   }finally{
    if(decision)adminCardDecisionPending=false;
   }
  }
  if(act.startsWith('shop-')){
   if(await handleShopAction(act,el,{api,toast,navigate,state,esc})){if(['shop-history-requests','shop-history-orders','shop-showcase-ready','shop-request-reject'].includes(act))refreshHeaderNotifications(false).catch(()=>{});return;}
   if(await handleShopOrderAction(act,el,{api,toast,navigate,state,esc}))return;
  }
  if(act==='withdraw-max'){
   const form=el.closest('form[data-form="withdraw"]');
   if(!form)return;
   const max=maximumWithdrawLua(Number(form.dataset.balance),Number(form.dataset.rate),
     Number(form.dataset.minVnd||5000),Number(form.dataset.freeFromVnd||25000),
     Number(form.dataset.feeVnd||2000));
   if(!max){toast('Số dư chưa đủ rút tối thiểu '+fmt(Number(form.dataset.minVnd||5000))+'đ và phí tương ứng.',true);return;}
   const amountInput=form.querySelector('[name="amount"]');
   if(amountInput){amountInput.value=String(max);updateWithdrawalPreview(form);}
   return;
  }
  if(act==='toggle-notifications'){
   await refreshHeaderNotifications(true);return;
  }
  if(act==='close-notifications'){closeHeaderNotifications();return;}
  if(act==='open-auth'){
   state.authMode=el.dataset.authMode==='register'?'register':'login';
   renderAuth();window.scrollTo(0,0);return;
  }
  if(act==='toggle-password'){
   const input=el.closest('.auth-input-wrap')?.querySelector('input');
   if(input){const visible=input.type==='text';input.type=visible?'password':'text';
    el.setAttribute('aria-pressed',String(!visible));
    el.setAttribute('aria-label',visible?'Hiện mật khẩu':'Ẩn mật khẩu');}
   return;
  }
  if(act==='back-home'){
   if(state.meta.setup_required){state.authMode='setup';renderAuth();return;}
   renderHome();window.scrollTo(0,0);return;
  }
  if(act==='google-cancel'){
   await api('/api/auth/google/cancel','POST',{});
   state.googlePending=null;renderAuth();return;
 }
 if(act.startsWith('google-')){
 const intent=act.slice(7);
 if(!['login','register','link'].includes(intent))throw new Error('Thao tác Google không hợp lệ.');
 const body={intent};
 if(intent==='register'){
  // Google là một cách đăng ký độc lập: không dùng checkbox của biểu mẫu email.
  const f=app.querySelector('form[data-form="register"]');
  body.referral_code=f?.querySelector('[name="referral_code"]')?.value||'';
 }
 const response=await api('/api/auth/google/start','POST',body);
 if(intent!=='link')clearMenuMemory();
 location.assign(response.url);return;
}
if(act==='toggle-menu'){setMenuOpen(!app.querySelector('.layout.menu-open'));return;}
  if(act==='close-menu'){setMenuOpen(false,true);return;}
  if(act==='retry-startup'){el.disabled=true;await boot();return;}
  if(act==='logout'){clearGmailTaskContext();setMenuOpen(false);await api('/api/auth/logout','POST',{});clearMenuMemory();rememberStartupRole(null);state.me=null;state.accountHold=null;state.authMode='login';renderHome();return;}
  if(act==='toggle-task-nav'){if(state.me?.user?.role==='member')setTaskNavOpen(el.getAttribute('aria-expanded')!=='true');return;}
  if(act==='toggle-race-nav'){if(state.me?.user?.role==='member')setRaceNavOpen(el.getAttribute('aria-expanded')!=='true',true);return;}
  if(act==='refresh-race-nav'){await refreshRaceNav();return;}
  if(act==='pubcrypto-reconcile-list'){
   const root=el.parentElement.querySelector('[data-pubcrypto-transactions]');
   const r=await api('/api/admin/pubcrypto/transactions');
   if(!root?.isConnected)return;
   root.innerHTML=r.transactions.length?r.transactions.map(x=>{
    const decision=x.reported_status===1&&x.status===0?1:x.reported_status===2&&[0,1].includes(x.status)?2:0;
    return '<section class="card" style="margin-top:8px"><strong>'+esc(x.name)+' · '+fmt(x.amount)+' Lúa</strong><p class="note">Giao dịch: '+esc(x.id)+'<br>Sub ID: '+esc(x.sub)+'<br>Tài khoản: '+esc(x.user)+'<br>Đối tác báo: '+['Chờ','Xác nhận','Từ chối'][x.reported_status]+' · Ví: '+['Chờ đối soát','Đã duyệt','Từ chối / Thu hồi'][x.status]+'</p>'+(decision?'<button type="button" class="btn" data-action="pubcrypto-reconcile" data-id="'+esc(x.id)+'" data-status="'+decision+'" data-amount="'+esc(x.amount)+'">'+(decision===1?'Duyệt sau đối soát':'Xác nhận từ chối / thu hồi')+'</button>':'')+'</section>';
   }).join(''):'<p class="note">Chưa nhận được giao dịch PubCrypto.</p>';
   return;
  }
  if(act==='pubcrypto-reconcile'){
   const status=Number(el.dataset.status);
   const manualPending=el.dataset.manualPending==='1';
   if(![1,2].includes(status)||!await localizedConfirm('Bạn đã trực tiếp kiểm tra bên PubCrypto đúng mã giao dịch '+el.dataset.id+', đúng Sub ID, số Lúa và trạng thái? '+(manualPending?(status===1?'Đối tác còn báo chờ. Xác nhận duyệt thủ công và cộng '+fmt(el.dataset.amount)+' Lúa.':'Đối tác còn báo chờ. Xác nhận từ chối; Postback duyệt đến muộn sẽ không tự cộng Lúa.'):(status===1?'Xác nhận cộng '+fmt(el.dataset.amount)+' Lúa.':'Xác nhận từ chối hoặc thu hồi số thưởng đã cộng.'))))return;
   await api('/api/admin/pubcrypto/reconcile','POST',{id:el.dataset.id,status,confirm:'PROVIDER_DASHBOARD_VERIFIED',manual_pending:manualPending});
   toast('Đã đối soát giao dịch.');if(state.view==='admin-reviews'){await navigate('admin-reviews');}else{el.disabled=true;el.textContent='Đã xử lý';}return;
  }
  if(act==='pubcrypto-test'){
   if(!await localizedConfirm('Mở nhiệm vụ Test 0 Lúa của PubCrypto để kiểm tra Postback?'))return;
   const account=state.me?.user?.id;
   const result=await api('/api/admin/pubcrypto/test','POST',{});
   if(!el.isConnected||state.me?.user?.id!==account)return;
   location.assign(result.url);return;
  }
  if(act==='resume-link-confirmation'){await startTask(el.dataset.id);return;}
  if(act==='gmail-history-page'){await refreshGmailTaskHistory(Number(el.dataset.page)||1);return;}
  if(act==='start-task'){const t=state.memberTasks.find(x=>x.id===el.dataset.id);if(t?.category==='app'){await startTask(el.dataset.id);return;}showTaskRules(el.dataset.id);return;}
  if(act==='cancel-task-rules'){
   state.pendingTaskRules=null;document.getElementById('modal-root').innerHTML='';return;
  }
  if(act==='confirm-task-rules'){
   const taskId=state.pendingTaskRules;
   if(!taskId)throw new Error('Phiên xác nhận đã đóng. Hãy chọn lại nhiệm vụ.');
   el.disabled=true;
   try{
    await startTask(taskId,true);
    state.pendingTaskRules=null;
   }finally{if(el.isConnected)el.disabled=false;}
   return;
  }
  if(act==='view-photo'){
   const root=document.getElementById('modal-root');
   root.innerHTML=`<div class="modal-cover"><section class="modal"><button class="close" type="button" data-action="close-modal" aria-label="Đóng">×</button><h3>Ảnh bằng chứng nhiệm vụ App</h3><p class="note">Ghi chú: ${esc(el.dataset.note||'Không có')}</p><img class="app-proof-image" src="/api/admin/reviews/${encodeURIComponent(el.dataset.id)}/photo" alt="Ảnh chụp màn hình thành viên gửi" loading="lazy"><p class="note">Chỉ Admin đã đăng nhập mới xem được ảnh. Hãy đối chiếu kết quả trong hệ thống giới thiệu của ứng dụng trước khi duyệt.</p></section></div>`;
   return;
  }
  if(act==='retry-link-return'){await processLinkReturn();return;}
  if(act==='exit-retired-link-return'){el.disabled=true;await exitRetiredLinkReturn();return;}
  if(act==='leave-link-return'){await leaveLinkReturn();return;}
  if(act==='ack-community-notice'){closeCommunityNotice();if(state.me?.user.role==='member')checkApprovedTaskPopups().catch(()=>{});return;}
  if(act==='community-share'){
   const status=el.parentElement.querySelector('.community-copy-status');
   try{await navigator.clipboard.writeText(location.origin+'/');if(status)status.textContent='Đã sao chép liên kết.';}
   catch{if(status)status.textContent='Sao chép liên kết: '+location.origin+'/';}return;
  }
  if(act==='preview-community-notice'){
   if(state.me?.user.role!=='admin')return;
   const form=el.closest('form'),b=Object.fromEntries(new FormData(form));
   openCommunityNotice({title:b.announcement_popup_title,body:b.announcement,tone:b.announcement_popup_tone,share:b.announcement_popup_share==='1',shareLabel:b.announcement_popup_share_label,ack:b.announcement_popup_ack});return;
  }
  if(act==='ack-overview-notice'){closeOverviewNotice();checkApprovedTaskPopups().catch(()=>{});return;}
  if(act==='close-task-result'){closeTaskResultModal(()=>checkApprovedTaskPopups().catch(()=>{}));return;}
  if(act==='close-modal'){clearGmailTaskContext();state.attempt=null;document.getElementById('modal-root').innerHTML='';return;}
  if(act==='copy-gmail'){
   if(state.me?.user?.role!=='admin'||state.view!=='admin-reviews'||el.disabled)return;
   const input=el.closest('.gmail-copy-row')?.querySelector('input[data-gmail-private]');
   if(!input?.isConnected||input.value==='')return;
   const sequence=navigationSequence,userId=state.me.user.id,generation=gmailContextGeneration;
   el.disabled=true;
   try{
    const copied=await copyGmailCredential(input);
    if(!el.isConnected||generation!==gmailContextGeneration||sequence!==navigationSequence||state.me?.user?.id!==userId||state.me?.user?.role!=='admin'||state.view!=='admin-reviews')return;
    toast(copied?(el.dataset.gmailCopy==='password'?'Đã sao chép mật khẩu.':'Đã sao chép địa chỉ Gmail.'):'Không thể sao chép tự động. Hãy chạm giữ ô và chọn Sao chép.',!copied);
   }finally{if(el.isConnected)el.disabled=false;}
   return;
  }
  if(act==='copy'){await navigator.clipboard.writeText(el.dataset.value);toast(el.closest('.admin-bank-line')?'Đã sao chép số tài khoản.':'Đã sao chép liên kết.');return;}
  if(act==='review-check-view'){
    if(el.disabled)return;const output=el.closest('.review-view-compact')?.querySelector('[data-review-view-result]');if(!output)return;
    el.disabled=true;output.textContent='Đang kiểm tra View…';
    try{const r=await api('/api/admin/reviews/check-view','POST',{id:el.dataset.id});output.textContent='View hiện tại: '+fmt(r.views)+' · '+dt(r.checked_at)+' · Chưa xác nhận doanh thu.';}
    catch(err){output.textContent=err.message||'Không kiểm tra được View.';}finally{el.disabled=false;}return;
   }
   if(act==='copy-check-view'){await navigator.clipboard.writeText(el.dataset.value||'');toast('Đã sao chép mã Check View.');return;}
   if(act==='copy-reconcile-label'){await navigator.clipboard.writeText(el.dataset.value||'');toast('Đã sao chép nhãn đối soát.');return;}
  if(act==='copy-ip'){await navigator.clipboard.writeText(el.dataset.value||'');toast('Đã sao chép địa chỉ IP.');return;}
  if(act==='check-ipv4'){await detectPublicIPv4(el,false);return;}
  if(act==='use-manual-ipv4'){showPastedIPv4();return;}
  if(act==='fraud-browser-live'){
   if(state.me?.user?.role!=='admin'||el.disabled)return;
   const target=document.getElementById('browser-diagnostic-result');if(!target)return;
   el.disabled=true;target.textContent='Đang kiểm tra kết nối máy chủ thật…';
   try{
    const signals=inspectBrowserSignals();const flags=[signals.automation,signals.emulator,signals.virtualGraphics].map(v=>v===true?'1':v===false?'0':'?').join('');
    const r=await api('/api/admin/preflight-test','POST',{},flags);
    if(!r.ok||!r.test_only)throw Error('Phản hồi không hợp lệ');
    const label={signal:'Có dấu hiệu cần đối chiếu',no_signal:'Chưa phát hiện dấu hiệu',unknown:'Thiếu dữ liệu'}[r.observation?.result]||'Chưa xác định';
    target.innerHTML=`<div class="fraud-alert-card"><strong>✅ Máy chủ thật đã phản hồi</strong><p>${esc(label)}</p><p class="small">${esc(new Date(r.server_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}))}</p><p class="note">Đã gửi tín hiệu trình duyệt hiện tại đến hàm nhận diện phía máy chủ. Không kiểm tra Hosting trong phép thử này; không ghi bộ đếm, không tạo nhiệm vụ hoặc cộng Lúa. Chưa chứng minh khả năng phát hiện mọi giả lập.</p></div>`;
   }catch(e){target.textContent='Chưa xác nhận được kết nối: '+e.message;}finally{el.disabled=false;}return;
  }
  if(act==='fraud-browser-test'||act==='fraud-browser-demo'){
   if(state.me?.user?.role!=='admin')return;
   const target=document.getElementById('browser-diagnostic-result');
   if(!target)return;
   if(act==='fraud-browser-test'){
    target.innerHTML='<p class="small muted">Kết quả trên trình duyệt Admin hiện tại (chỉ tại máy này).</p>'+browserDiagnosticMarkup(inspectBrowserSignals());
   }else{
    const results=browserDiagnosticFixtures().map(([name,signals,expected])=>({name,expected,actual:classifyBrowserSignals(signals).status}));
    target.innerHTML='<div class="fraud-alert-card"><strong>Kiểm thử mô phỏng: '+results.filter(r=>r.actual===r.expected).length+'/'+results.length+' đạt</strong>'+results.map(r=>'<p>'+esc(r.name)+' — '+(r.actual===r.expected?'Đạt':'Không đạt')+'</p>').join('')+'<p class="note">Không gọi API, không ghi dữ liệu hoặc nhật ký thành viên.</p></div>';
   }
   return;
  }
  if(act==='fraud-hosting-demo'){
   const target=document.getElementById('hosting-demo-result');
   if(target)target.innerHTML='<div class="fraud-alert-card"><strong>Dữ liệu minh họa — không gọi API, không ghi nhật ký thành viên</strong><p>203.0.113.10 · Mẫu IP thường: chưa phát hiện hosting.</p><p>203.0.113.20 · Mẫu IP hosting: cần kiểm tra, không tự chặn.</p><p>203.0.113.30 · Thiếu dữ liệu: chưa xác minh.</p></div>';
   return;
  }
  if(act==='fraud-proxy-test'){
   if(el.disabled)return;
   const result=document.getElementById('proxy-test-result');
   if(!result)return;
   const original=el.textContent;
   el.disabled=true;el.textContent='Đang gọi ipapi.is…';
   result.textContent='Máy chủ đang kiểm tra kết nối hiện tại.';
   try{
    const d=await api('/api/admin/proxy-test','POST',{});
    const good=d.status==='clear'||d.status==='blocked';
    const reason={vpn:'VPN',proxy:'Proxy',tor:'Tor',missing_key:'Chưa có Secret IPAPI_API_KEY',missing_ip:'Chưa xác định được IP kết nối',service_error:'Máy chủ ipapi.is trả lỗi',network_error:'Không kết nối được từ Cloudflare tới ipapi.is',timeout:'API phản hồi quá thời hạn',auth_error:'API từ chối xác thực hoặc quyền truy cập',rate_limit:'API báo vượt giới hạn yêu cầu',unexpected_redirect:'API trả chuyển hướng ngoài dự kiến',invalid_response:'API không trả đủ dữ liệu bảo vệ',busy:'Dịch vụ đang bận'}[d.reason]||'Không xác định';
    const advice=d.status==='clear'?'Không phát hiện VPN/Proxy/Tor trên IP này.':d.status==='blocked'?'Phát hiện '+reason+' — kết nối này sẽ bị chặn khi bắt đầu Link nếu bảo vệ đang bật.':reason+'. Chưa xác minh được API hoạt động.';
    result.innerHTML=`<div class="fraud-alert-card"><strong class="${good?'':'red'}">${good?'✓ API phản hồi hợp lệ':'⚠ Kiểm tra API chưa thành công'}</strong><p>${esc(advice)}</p><div class="small">Bảo vệ nhiệm vụ: <strong>${d.enabled?'Đang bật':'Chưa bật'}</strong></div><div class="small">IP kết nối: ${adminIP(d.ip)}</div><div class="small">VPS / Hosting: <strong>${d.hosting==='hosting'?'Phát hiện IP hosting — cần đối chiếu':d.hosting==='not_detected'?'Chưa phát hiện IP hosting':'Chưa có dữ liệu xác minh'}</strong></div><div class="small">Thời gian: ${dt(d.checked_at)} · ${fmt(d.duration_ms)} ms${d.http_status?' · HTTP '+esc(d.http_status):''}</div><p class="small muted">Chỉ là phép thử của Admin, không tính là lượt nhiệm vụ hoặc cảnh báo gian lận.</p></div>`;
   }catch(err){result.textContent=err.message||'Không kiểm tra được API.';}
   finally{el.disabled=false;el.textContent=original;}
   return;
  }
  if(act==='fraud-open-link-alerts'){const group=document.querySelector('#fraud-link-alerts details');if(group){group.open=true;group.scrollIntoView({block:'start',behavior:'smooth'});}return;}
  if(act==='fraud-filter'){
   state.fraudFilter=['all','serious','review','low'].includes(el.dataset.level)?el.dataset.level:'all';
   await navigate('admin-security');return;
  }
  if(act==='view-fraud-account'){await showFraudAccount(el.dataset.id);return;}

  if(act==='checkin'){await api('/api/checkin','POST',{});toast('Điểm danh thành công.');await afterAction('benefits');return;}
  if(act==='delete-link-source'){
   const purgeIds=['2ktraffic','lentop','link4m','link999','traffictop'];
   const purgeGroup=purgeIds.includes(String(el.dataset.id||'').toLowerCase());
   const prompt=purgeGroup
    ?'Xóa hẳn 5 nguồn 2ktraffic, Lentop, Link4m, Link999 và TrafficTop? Nhiệm vụ đang dùng các nguồn này sẽ bị ngừng. Cấu hình và dữ liệu phiên riêng của 5 nguồn sẽ bị xóa; lịch sử hoàn thành, số dư Lúa và giao dịch thành viên vẫn giữ nguyên.'
    :'Xóa nguồn '+el.dataset.name+'? Chỉ xóa được nguồn chưa gắn với nhiệm vụ hoặc phiên đã tạo.';
   if(!await localizedConfirm(prompt))return;
   await api('/api/admin/link-sources/remove','POST',{id:el.dataset.id});
   toast(purgeGroup?'Đã xóa nhóm 5 nguồn không còn sử dụng.':'Đã xóa nguồn.');
   await navigate('admin-sources');return;
  }
  if(act==='add-link-source'){
   if(state.view!=='admin-sources'){if(!await localizedConfirm('Mở trang Nguồn API? Nội dung nhiệm vụ chưa lưu sẽ không được giữ.'))return;await navigate('admin-sources');}
   const panel=document.getElementById('new-link-source');if(panel){panel.hidden=false;for(const other of app.querySelectorAll('[data-source-entry]'))if(other!==panel)other.open=false;panel.open=true;panel.scrollIntoView({block:'start'});}return;
  }
  if(act==='admin-task-filter'){state.adminTaskFilter=['app','link','gmail'].includes(el.dataset.filter)?el.dataset.filter:'link';state.taskEdit=null;await navigate('admin-tasks');return;}
  if(['admin-bell-queue','admin-queue'].includes(act)&&state.me?.user?.role==='admin'){
   const oldCard=el.dataset.view==='admin-cards';
   const view=oldCard?'admin-withdrawals':el.dataset.view;
   const filter=oldCard?'card':el.dataset.filter;
   if(!['admin-reviews','admin-withdrawals','admin-shop-orders','admin-shop'].includes(view))return;
   state.adminLocalFilters??={};state.adminLocalFilters[view]='work';
   if(view==='admin-reviews'){
    if(act==='admin-bell-queue')state.adminReviewFilter=['link','app','gmail','archive'].includes(filter)?filter:'link';
    state.adminReviewTask='';state.adminReviewStatus='pending';state.adminReviewPage=1;state.adminReviewRetryOnly=false;
   }
   if(view==='admin-withdrawals')state.adminBellPayoutFilter=['bank','card'].includes(filter)?filter:(act==='admin-queue'?'bank':null);
   await navigate(view);return;
  }
  if(act==='admin-open-sources'&&state.me?.user?.role==='admin'){
   await navigate('admin-sources');return;
  }
  if(act==='admin-open-reviews'){state.adminReviewFilter=state.adminTaskFilter;state.adminReviewTask='';state.adminReviewStatus='pending';state.adminReviewPage=1;state.adminReviewRetryOnly=false;await navigate('admin-reviews');return;}
  if(act==='reward-audit-bulk'){
   const source=state.rewardAuditSource||'';
   const preview=await api('/api/admin/reward-audit/bulk-preview'+(source?'?source_id='+encodeURIComponent(source):''));
   const scope=source?'nguồn đang chọn':'TẤT CẢ nguồn';
   const summary='Phạm vi: '+scope+'\nHồ sơ thưởng: '+fmt(preview.records)+'\nThành viên: '+fmt(preview.members)+'\nTổng Lúa đã cộng: '+fmt(preview.credited_lua)+'\nĐã điều chỉnh trước đó: '+fmt(preview.recovered_lua)+'\nCòn chưa điều chỉnh theo khoản gốc: '+fmt(preview.unadjusted_lua)+'\n\nTối đa có thể điều chỉnh theo số dư ví chung hiện tại: '+fmt(preview.recoverable_lua)+' Lúa\nSố hồ sơ có thể điều chỉnh: '+fmt(preview.eligible_records)+'\nHồ sơ sẽ còn thiếu/không đủ số dư: '+fmt(preview.skipped_records);
   if(Number(preview.recoverable_lua)<=0){toast('Không có khoản nào đủ điều kiện điều chỉnh trong phạm vi này.',true);return;}
   if(!await localizedConfirm(summary+'\n\nĐây chỉ là bản xem trước. Tiếp tục nhập căn cứ để xác nhận bước cuối?'))return;
   const reason=await localizedPrompt('Nhập căn cứ hoặc thỏa thuận đã thông báo cho các thành viên (tối thiểu 20 ký tự):','');
   if(reason===null)return;
   if(reason.trim().length<20){toast('Cần ghi căn cứ hoặc thỏa thuận ít nhất 20 ký tự.',true);return;}
   if(!await localizedConfirm('XÁC NHẬN THU HỒI HÀNG LOẠT\n'+summary+'\n\nBạn xác nhận đã thông báo cho các thành viên bị ảnh hưởng và có căn cứ hoặc thỏa thuận phù hợp. Các khoản gốc sẽ được giữ nguyên; hệ thống ghi từng dòng điều chỉnh riêng. Tiếp tục?'))return;
   const result=await api('/api/admin/reward-audit/recover-bulk','POST',{source_id:source,reason:reason.trim(),member_confirmed:true});
   toast('Đã điều chỉnh '+fmt(result.adjusted_lua)+' Lúa ở '+fmt(result.adjusted_records)+' khoản. '+fmt(result.skipped_records)+' khoản chưa thể điều chỉnh.');
   await navigate('admin-reward-audit');return;
  }
  if(act==='reward-audit-page'){state.rewardAuditPage=Math.max(1,Math.min(1000000,Number(el.dataset.page)||1));await navigate('admin-reward-audit');return;}
  if(act==='reward-audit-adjust'){
   const remaining=Number(el.dataset.remaining)||0,balance=Number(el.dataset.balance)||0,max=Math.min(remaining,balance);
   if(max<=0){toast('Khoản này hiện không đủ điều kiện điều chỉnh.',true);return;}
   const amountText=await localizedPrompt('Nhập số Lúa muốn điều chỉnh. Tối đa '+fmt(max)+' Lúa cho khoản này: ',String(max));
   if(amountText===null)return;
   const amount=Number(String(amountText).trim());
   if(!Number.isSafeInteger(amount)||amount<1||amount>max){toast('Số Lúa phải là số nguyên từ 1 đến '+fmt(max)+'.',true);return;}
   const reason=await localizedPrompt('Ghi căn cứ hoặc thỏa thuận cụ thể với thành viên (tối thiểu 20 ký tự):','');
   if(reason===null)return;
   if(reason.trim().length<20){toast('Cần ghi căn cứ hoặc thỏa thuận ít nhất 20 ký tự.',true);return;}
   if(!await localizedConfirm('Xác nhận rằng thành viên đã được thông báo và đồng ý với việc điều chỉnh này, hoặc có căn cứ/điều khoản phù hợp. '+fmt(amount)+' Lúa sẽ bị trừ từ SỐ DƯ VÍ CHUNG của thành viên, không riêng Lúa từ nguồn này. Tiếp tục?'))return;
   const result=await api('/api/admin/reward-audit/recover','POST',{kind:el.dataset.kind,id:el.dataset.recordId,amount,reason:reason.trim(),member_confirmed:true});
   toast('Đã điều chỉnh '+fmt(result.amount)+' Lúa và lưu lịch sử đối soát.');
   await navigate('admin-reward-audit');return;
  }
  if(act==='admin-review-filter'){state.adminReviewFilter=['app','link','gmail','archive'].includes(el.dataset.filter)?el.dataset.filter:'link';state.adminReviewTask='';state.adminReviewPage=1;state.adminReviewRetryOnly=false;await navigate('admin-reviews');return;}
  if(act==='admin-review-status'){state.adminReviewStatus=['pending','approved','rejected'].includes(el.dataset.status)?el.dataset.status:'pending';state.adminReviewPage=1;state.adminReviewRetryOnly=false;await navigate('admin-reviews');return;}
  if(act==='admin-review-retry-only'){state.adminReviewRetryOnly=!state.adminReviewRetryOnly;state.adminReviewPage=1;await navigate('admin-reviews');return;}
  if(act==='admin-review-page'){if(el.disabled)return;state.adminReviewPage=Math.max(1,Math.min(1000000,Number(el.dataset.page)||1));await navigate('admin-reviews');return;}
  if(act==='edit-task'){state.taskEdit=el.dataset.id;await navigate('admin-tasks');document.querySelector('#task-form')?.scrollIntoView({behavior:'smooth'});return;}
  if(act==='reset-task'){state.taskEdit=null;await navigate('admin-tasks');return;}
  if(act==='delete-task'){
   if(!await localizedConfirm('Xóa nhiệm vụ "'+el.dataset.title+'"? Nhiệm vụ sẽ biến mất khỏi danh sách Admin và thành viên. Lịch sử và số Lúa đã phát sinh vẫn được giữ; yêu cầu đã gửi vẫn có thể duyệt. Không thể bật lại nhiệm vụ đã xóa.'))return;
   await api('/api/admin/tasks/'+encodeURIComponent(el.dataset.id),'DELETE',{});
   if(state.taskEdit===el.dataset.id)state.taskEdit=null;
   toast('Đã xóa nhiệm vụ khỏi danh sách.');await navigate('admin-tasks');return;
  }
  if(act==='change-user'){
   let reason='',evidence='';
   const type=el.dataset.lockType==='confirmed'?'confirmed':'review';
   if(el.dataset.status==='suspended'){
    if(type==='confirmed'){
     reason=await localizedPrompt('Ghi lý do xác định vi phạm nghiêm trọng (chỉ Admin xem; tối thiểu 10 ký tự):','Vi phạm nghiêm trọng quy định chống gian lận của Trạm Có Lúa.')||'';
     if(reason.trim().length<10)return;
     evidence=await localizedPrompt('Nhập bằng chứng cụ thể đã đối chiếu (bắt buộc ít nhất 20 ký tự; không chỉ dựa vào IP trùng):','')||'';
     if(evidence.trim().length<20){toast('Cần mô tả bằng chứng cụ thể trước khi khóa vĩnh viễn.',true);return;}
     if(!await localizedConfirm('XÁC NHẬN KHÓA VĨNH VIỄN? Khách sẽ thấy mẫu thông báo vi phạm nghiêm trọng. Chưa tự xóa Lúa hay tự từ chối mọi giao dịch.'))return;
    }else{
     reason=await localizedPrompt('Nhập lý do tạm khóa để xác minh (tối thiểu 10 ký tự):','Hoạt động tài khoản cần được xác minh thêm.')||'';
     if(reason.trim().length<10)return;
     if(!await localizedConfirm('Tạm khóa để xác minh và dừng duyệt/thanh toán khoản rút chưa hoàn tất?'))return;
    }
   }else if(!await localizedConfirm(type==='confirmed'?'Đây là tài khoản đã bị khóa vĩnh viễn. Bạn chắc chắn muốn khôi phục tài khoản?':'Mở lại tài khoản và tiếp tục xử lý yêu cầu rút tiền?'))return;
   await api('/api/admin/users/'+encodeURIComponent(el.dataset.id),'PATCH',{
    status:el.dataset.status,suspension_type:type,suspension_reason:reason,suspension_evidence:evidence
   });
   const lockModal=document.getElementById('modal-root');if(lockModal)lockModal.innerHTML='';
   toast('Đã cập nhật loại khóa tài khoản.');await navigate(state.view==='admin-security'?'admin-security':'admin-users');refreshHeaderNotifications(false).catch(()=>{});return;
  }
  if(act==='review'){
   // Lock the evidence record across both Approve and Reject, until the API finishes.
   const reviewId=el.dataset.id;
   if(!reviewId||reviewDecisionsPending.has(reviewId)||tlActiveDialog)return;
   reviewDecisionsPending.add(reviewId);
   const decisionButtons=[...app.querySelectorAll('button[data-action="review"]')].filter(b=>b.dataset.id===reviewId&&!b.disabled);
   for(const b of decisionButtons)b.disabled=true;
   try{
   const isReturnApproval=el.dataset.status==='approved'&&el.dataset.returnSignal==='1';
   let riskReason='';
   if(isReturnApproval&&(el.dataset.fastReturn==='1'||el.dataset.riskHold==='1')){
    riskReason=String(await localizedPrompt(el.dataset.riskHold==='1'?'⚠️ Hồ sơ cần đối soát rủi ro. Nhập căn cứ đối soát độc lập (ít nhất 20 ký tự):':'⚠️ Lượt quay về dưới 20 giây. Chỉ duyệt sau khi tự đối soát độc lập. Hãy nhập bằng chứng/lý do đối soát cụ thể (ít nhất 20 ký tự):','')||'').trim();
    if(riskReason.length<20){toast('Cần ít nhất 20 ký tự ghi rõ căn cứ đối soát; chưa cộng Lúa.',true);return;}
   }
   let selectedReward;
   if(el.dataset.status==='approved'&&el.dataset.colorsort==='1'){
     const rewardChoice=await new Promise(resolve=>{
       const modal=document.getElementById('modal-root');
       modal.innerHTML=`<div class="modal-cover"><section class="modal" role="dialog" aria-modal="true" aria-label="Chọn thưởng Color Sort">
         <h3>🎮 Duyệt Color Sort</h3><p class="note">Đối chiếu kết quả trong Color Sort trước khi chọn mức thưởng.</p>
         <div class="btn-row"><button type="button" class="btn" data-color-sort-reward="30">30 Lúa · Nhập mã</button>
         <button type="button" class="btn alt" data-color-sort-reward="40">40 Lúa · Nhập mã + Facebook</button></div>
         <button type="button" class="btn alt section" data-color-sort-cancel>Hủy</button></section></div>`;
       const chooser=modal.firstElementChild;
       let finished=false;
       const finish=value=>{if(finished)return;finished=true;observer.disconnect();modal.removeEventListener('click',onClick);if(chooser?.isConnected)chooser.remove();resolve(value);};
       const observer=new MutationObserver(()=>{if(!chooser?.isConnected)finish(null);});
       const onClick=event=>{
         const button=event.target.closest('[data-color-sort-reward],[data-color-sort-cancel]');
         if(!button||!modal.contains(button))return;
         finish(button.hasAttribute('data-color-sort-cancel')?null:Number(button.dataset.colorSortReward));
       };
       modal.addEventListener('click',onClick);
       observer.observe(document.body,{childList:true,subtree:true});
     });
     if(rewardChoice===null||!el.isConnected)return;
     selectedReward=rewardChoice;
   }
   if(!el.isConnected)return;
   tlDialogAnchor=el;
   const retryAllowed=el.dataset.status==='rejected'&&el.dataset.app==='1'&&el.dataset.retry==='1';
   if(!await localizedConfirm(isReturnApproval?
    'Bạn ĐÃ đối soát nguồn thu hợp lệ? Chỉ quay về trang đích KHÔNG chứng minh bên rút gọn đã tính tiền.':
    el.dataset.status==='approved'?'Duyệt và cộng Lúa cho nhiệm vụ?':retryAllowed?'Từ chối yêu cầu này và CHO PHÉP thành viên làm lại?':el.dataset.returnSignal==='1'?'Bạn đã đối soát kỹ và chắc chắn nhiệm vụ không hợp lệ? Không từ chối chỉ vì kết quả đối tác chưa cập nhật.':'Từ chối yêu cầu này và KHÓA lượt làm lại?'))return;
   if(!el.isConnected)return;
   await api('/api/admin/reviews/'+encodeURIComponent(el.dataset.id),'POST',{
    status:el.dataset.status,...(el.dataset.app==='1'&&el.dataset.status==='rejected'?{retry_allowed:retryAllowed}:{}),...(selectedReward?{reward:selectedReward}:{}),...(isReturnApproval?{revenue_confirmed:true}:{}),
    ...(riskReason?{risk_override_reason:riskReason}:{})
   });toast('Đã xử lý bằng chứng.');await afterAction('admin-reviews');return;
   }finally{reviewDecisionsPending.delete(reviewId);for(const b of decisionButtons)if(b.isConnected)b.disabled=false;}
  }
  if(act==='allow-app-retry'){
    if(!await localizedConfirm('Cho phép thành viên gửi lại nhiệm vụ App đã từ chối? Lịch sử từ chối được giữ nguyên, chưa cộng Lúa.'))return;
    await api('/api/admin/reviews/'+encodeURIComponent(el.dataset.id)+'/allow-retry','POST',{});
    toast('Đã cho phép làm lại nhiệm vụ App.');await afterAction('admin-reviews');return;
  }
  if(act==='erase-review-record'||act==='erase-all-processed-evidence'){
    const status=el.dataset.status,category=el.dataset.category,single=act==='erase-review-record';
    const count=single?1:Number(el.dataset.count);
    if(!['approved','rejected'].includes(status)||!['link','app','gmail','archive'].includes(category)||!Number.isSafeInteger(count)||count<1){toast('Mục xóa không hợp lệ. Hãy tải lại danh sách.',true);return;}
    const label=(status==='approved'?'Đã duyệt':'Từ chối')+' · '+({link:'Link',app:'App',gmail:'Gmail',archive:'Lưu trữ'})[category];
    if(!await localizedConfirm('XÓA VĨNH VIỄN ảnh/nội dung bằng chứng và dọn '+count+' hồ sơ trong mục '+label+'? Không thể khôi phục bằng chứng. Không ảnh hưởng mục khác, số Lúa hoặc giới hạn lượt.'))return;
    if(!single){
      const required='XOA '+count;
      const answer=await localizedPrompt('Để xác nhận xóa đúng '+count+' hồ sơ trong mục '+label+', nhập '+required+':','');
      if(answer!==required){toast('Đã hủy thao tác xóa.',true);return;}
    }
    const result=await api('/api/admin/reviews/erase-scoped','POST',{confirm:'DELETE_REVIEWED_EVIDENCE',expected_count:count,status,category,...(single?{id:el.dataset.id}:{})});
    toast(result.message);await afterAction('admin-reviews');return;
  }
  if(act==='withdraw-admin'){
   let note='',riskOverride='';
   if(['approved','paid'].includes(el.dataset.status)&&el.dataset.riskLevel==='serious'){
    riskOverride=await localizedPrompt('⚠️ Tài khoản có nhiều tín hiệu rủi ro. Sau khi đối chiếu bằng chứng, nhập lý do cho phép duyệt/chi trả (ít nhất 20 ký tự):','')||'';
    if(riskOverride.trim().length<20)return;
   }
   if(el.dataset.status==='approved'){
     if(!await localizedConfirm('Duyệt yêu cầu rút tiền này? Yêu cầu sẽ chuyển sang Đã duyệt, chưa phải đã thanh toán.'))return;
   }else if(el.dataset.status==='paid'){
     if(!await localizedConfirm('Bạn đã CHUYỂN TIỀN THẬT đúng theo thông tin nhận và kiểm tra giao dịch thành công?'))return;
     note='Admin xác nhận đã chuyển tiền.';
   }else if(el.dataset.status==='invalid_account'){
     if(!await localizedConfirm('Xác nhận số tài khoản không đúng? Khách sẽ được thông báo và hoàn Lúa để gửi yêu cầu mới.'))return;
   }else if(el.dataset.status==='held'){note=await localizedPrompt('Nhập lý do tạm giữ (bắt buộc):','')||'';if(!note.trim())return;}
   else if(el.dataset.status==='resume'){if(!await localizedConfirm('Bỏ tạm giữ và tiếp tục xử lý yêu cầu?'))return;}
   else if(el.dataset.status==='rejected'){
     if(!await localizedConfirm('Từ chối yêu cầu rút tiền này? Toàn bộ Lúa và phí sẽ được hoàn lại cho thành viên.'))return;
     note='Admin đã từ chối yêu cầu rút tiền.';
   }else{return;}
   if(!el.isConnected)return;
   await api('/api/admin/withdrawals/'+encodeURIComponent(el.dataset.id),'POST',{status:el.dataset.status,admin_note:note,risk_override_note:riskOverride});toast('Đã xử lý yêu cầu rút tiền.');await afterAction('admin-withdrawals');return;
  }
 }catch(err){toast(err.message,true);}
 finally{releaseInteraction();}
});
app.addEventListener('submit',async e=>{
 const form=e.target.closest('form[data-form]');if(!form)return;
 e.preventDefault();const kind=form.dataset.form,button=form.querySelector('button[type="submit"]');
 if(button?.disabled||tlActiveDialog?.panel.isConnected)return;
 const b=formData(form);
 const toast=(msg,bad=false)=>inlineToast(form,msg,bad);
 const releaseInteraction=beginInteraction(interactionKey('submit',kind,b.id||b.request_id||''));
 if(!releaseInteraction)return;
 if(button)button.disabled=true;
 try{
  if(kind==='gmail-task-submit'){await submitGmailTaskForm(form,b);return;}
  if(kind==='link-return-captcha'){
   const c=state.returnChallenge;
   if(!c)throw new Error('Phiên xác minh không còn. Hãy mở lại nhiệm vụ.');
   try{
    const result=await api('/api/tasks/'+encodeURIComponent(c.taskId)+'/return','POST',{answer:b.answer,attempt_id:c.attemptId,...(c.linkSession?{link_session:c.linkSession}:{})});
    if(!result.ok||!['approved','pending','rejected'].includes(result.status))throw new Error('Máy chủ chưa xác nhận kết quả.');
    await finishLinkReturn({...result,reward:result.reward??state.memberTasks.find(t=>t.id===c.taskId)?.reward});
   }catch(err){
    if(err.confirmation_expired){
     await processLinkReturn();return;
    }
    if(err.status===422 && Number.isInteger(err.a) && Number.isInteger(err.b)){
     c.a=err.a;c.b=err.b;renderLinkReturnModal();
    }
    throw err;
   }
   return;
  }
  if(kind==='payout-account'){
   if(await handlePayoutAccountSubmit(kind,b,{api,toast,navigate:async()=>{state.savedManagerOpen=true;await navigate('withdrawals');}}))return;
  }
  if(kind.startsWith('card-')){
   if(await handleCardSubmit(kind,b,{api,toast,navigate}))return;
  }
  if(kind.startsWith('shop-')){
   if(await handleShopSubmit(kind,b,{api,toast,navigate,state,form}))return;
   if(await handleShopOrderSubmit(kind,b,{api,toast,navigate,state}))return;
  }
  if(kind==='fraud-search'){
   state.fraudSearch=String(b.keyword||'').trim().slice(0,120);
   await navigate('admin-security');return;
  }
  if(kind==='google-complete'){
     await api('/api/auth/google/complete','POST',b);clearMenuMemory();
     state.googlePending=null;await loadMe();renderShell();await navigate('overview');
     toast('Đăng ký Google thành công. Chào mừng thành viên mới!');
   }
   if(kind==='setup'){await api('/api/setup','POST',b);state.meta=await api('/api/meta');await loadMe();renderShell();await navigate('admin-overview');toast('Admin đã được tạo. Hãy xóa khóa thiết lập SETUP_KEY sau khi hoàn tất.');}
  if(kind==='login'||kind==='register'){
    const authResult=await api('/api/auth/'+kind,'POST',b);
    clearMenuMemory();await loadMe();
    if(state.accountHold){renderLocked();return;}
    if(await processLinkReturn())return;
    if(state.me?.user?.role==='member'&&resumeStoredReturn())return;
    renderShell();await navigate(state.me.user.role==='admin'?'admin-overview':'overview');toast(kind==='login'?'Đăng nhập thành công.':'Đăng ký thành công.');

  }
  if(kind==='password'){const r=await api('/api/me/password','POST',b);state.me=null;renderAuth();toast(r.message);}
  if(kind==='withdraw'){
    if(!b.saved_account_id&&b.bank_name==='other'&&!b.bank_other?.trim())throw new Error('Nhập tên ngân hàng nhận tiền.');
    const r=await api('/api/withdrawals','POST',{...b,amount:Number(b.amount)});
    let savedOk=false,saveError='';
    if(b.save_account_default==='1'&&!b.saved_account_id){
      const bank=b.bank_name==='other'?String(b.bank_other||'').trim():b.bank_name;
      const number=String(b.bank_account||'').trim();
      const owner=String(b.bank_owner||'').trim();
      try{
        const existing=state.savedPayoutAccounts.find(a=>a.payment_method===b.payment_method&&a.bank_name===bank&&a.account_number===number);
        if(existing)await api('/api/payout-accounts/'+encodeURIComponent(existing.id)+'/default','POST',{});
        else await api('/api/payout-accounts','POST',{payment_method:'bank',bank_name:bank,account_number:number,account_owner:owner,nickname:'',is_default:true});
        savedOk=true;
      }catch(e){saveError=e.message||'Không thể lưu tài khoản.';}
    }
    await afterAction('withdrawals');
    toast(saveError?'Yêu cầu rút đã gửi, nhưng chưa lưu được tài khoản: '+saveError:savedOk?'Đã gửi yêu cầu rút và lưu tài khoản nhận tiền mặc định.':r.message,!!saveError);
  }
  if(kind==='reward-audit-filter'){
   state.rewardAuditSource=String(b.source_id||'').slice(0,80);
   state.rewardAuditQuery=String(b.q||'').trim().slice(0,100);
   state.rewardAuditPage=1;
   await navigate('admin-reward-audit');return;
  }
  if(kind==='review-task-filter'){state.adminReviewTask=String(b.task_id||'');state.adminReviewPage=1;await navigate('admin-reviews');return;}
  if(kind==='member-rules'){await api('/api/admin/member-rules','PUT',b);toast('Đã lưu nội quy.');await navigate('admin-rules');return;}
  if(kind==='race-catalog-save'){await api('/api/admin/link-race?catalog=1','PUT',b);toast('Đã lưu danh sách Đua Top.');await navigate('admin-settings');return;}
  if(kind==='link-race-save'){await api('/api/admin/link-race','PUT',b);toast('Đã lưu cấu hình Đua Top.');await navigate('admin-settings');return;}
  if(kind==='link-race-pause'){await api('/api/admin/link-race','PUT',b);toast(b.pause_action==='pause'?'Đã tạm dừng Đua Top.':'Đã tiếp tục Đua Top.');await navigate('admin-settings');return;}
  if(kind==='link-race-cancel'){if(!await localizedConfirm('Xóa kỳ Đua Top đã công bố nhầm? Chỉ thực hiện nếu chưa cam kết giải thưởng với thành viên. Kỳ này sẽ không trao thưởng. Lịch sử nhiệm vụ và ví Lúa không thay đổi.'))return;await api('/api/admin/link-race','PUT',{version:b.version,cancel_event:'1',confirm_cancel:'1'});toast('Đã xóa kỳ Đua Top.');await navigate('admin-settings');return;}
  if(kind==='link-race-settle'){if(!await localizedConfirm('Chốt kết quả và cộng thưởng Đua Top Link đúng theo danh sách đang hiển thị? Không thể trao lại lần thứ hai.'))return;const result=await api('/api/admin/link-race/settle','POST',b);toast('Đã trao thưởng cho '+result.awarded+' thành viên.');await navigate('admin-settings');return;}
  if(kind==='settings'){await api('/api/admin/settings','PUT',b);state.meta=await api('/api/meta');toast(Object.hasOwn(b,'announcement')?'Đã lưu thông báo thành viên.':'Đã lưu cài đặt.');await navigate('admin-settings');}
  if(kind==='link-source-identity'){
    await api('/api/admin/link-sources/identity','POST',b);toast('Đã lưu mã và tên nguồn.');await navigate('admin-sources');reopenSource(b.id);return;
  }
  if(kind==='link-source-save'){
    await api('/api/admin/link-sources','POST',b);toast('Đã lưu cấu hình '+b.name+'.');await navigate('admin-sources');reopenSource(String(b.id||'').trim().toLowerCase(),b.profile_method);return;
  }
   if(kind==='pubcrypto-preview'){
    const output=form.querySelector('[data-pubcrypto-result]');
    output.textContent='Đang kiểm tra...';
    form.parentElement.querySelector('form[data-form="pubcrypto-draft"]').hidden=true;
    try{
     const r=await api('/api/admin/pubcrypto/preview','POST',{});
     const draft=form.parentElement.querySelector('form[data-form="pubcrypto-draft"]');
    const selected=new Set(r.selected||[]);
    output.innerHTML='<p class="chip approved">✓ Kết nối thành công</p><p class="note">'+fmt(r.task_count)+' nhiệm vụ Link · '+fmt(r.provider_count)+' nguồn Offerwall · '+esc(String(r.lua_per_vnd??'—'))+' Lúa/VNĐ</p>';
    draft.querySelector('[data-pubcrypto-tasks]').innerHTML='<p class="note">Chọn nhiệm vụ dự kiến mở. Giá thưởng từ đối tác. Chọn nguồn không trùng nhiệm vụ trực tiếp. Test 0 Lúa cũng có thể chọn. Nếu đang mở, danh sách lưu sẽ áp dụng cho thành viên.</p>'+[...r.tasks].sort((a,b)=>Number(b.member_reward||0)-Number(a.member_reward||0)).map(t=>`<label style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line,#ddd)"><input type="checkbox" name="task_id" value="${esc(t.id)}" ${t.selectable&&selected.has(t.id)?'checked':''} ${t.selectable?'':'disabled'} style="width:20px;flex-shrink:0"><span style="flex:1;min-width:0;overflow-wrap:anywhere"><strong>${esc(t.name||'Nhiệm vụ chưa rõ tên')}</strong><small class="muted" style="display:block">${t.selectable?'Lưu nháp':'Chưa đủ điều kiện chọn'} · USD: ${esc(String(t.publisher_reward_usd??'—'))}</small></span><strong style="white-space:nowrap">${t.member_reward==null?'—':esc(String(Number(t.member_reward)))} Lúa</strong></label>`).join('');
    draft.hidden=false;
    }catch(e){output.textContent=e.message||'Kiểm tra thất bại';}return;
   }
   if(kind==='pubcrypto-config'){
    if(b.enabled==='1'&&!await localizedConfirm('Mở nhiệm vụ PubCrypto cho thành viên? Đã đối chiếu tỷ giá, nguồn và cấu hình Postback tự động?'))return;
    await api('/api/admin/pubcrypto/config','POST',{enabled:b.enabled,confirm:b.enabled==='1'?'OPEN_PILOT':''});
    toast('Đã lưu trạng thái PubCrypto.');await navigate('admin-settings');return;
   }
   if(kind==='pubcrypto-draft'){
    const ids=Array.from(form.querySelectorAll('input[name="task_id"]:checked:not(:disabled)'),el=>el.value);
    const result=await api('/api/admin/pubcrypto/draft','POST',{ids});
    toast('Đã lưu '+result.selected.length+' nhiệm vụ PubCrypto. Trạng thái mở do công tắc quản lý.');return;
   }
   if(kind==='link-source-test'){
    const output=form.querySelector('[data-source-result]');
    const chosen=JSON.parse(form.dataset.testApis||'[]').find(x=>x.method===(b.profile_method||''));
    if(!chosen)throw new Error('Chọn API đã lưu để kiểm tra.');
    if(b.kind==='create'&&!await localizedConfirm('Tạo một link kiểm thử thật cho '+form.dataset.sourceName+' / '+chosen.title+'? Không cộng thưởng.'))return;
    if(output)output.textContent='Đang kiểm tra...';
    try{const r=await api('/api/admin/link-sources/check','POST',b);if(output)output.textContent=chosen.title+'\n'+JSON.stringify(r,null,2);}
    catch(error){if(output)output.textContent=chosen.title+'\n'+(error.message||'Kiểm tra thất bại');}return;
  }
  if(kind==='admin-task'){
    if(b.category==='gmail'){if(b.gmail_limit_mode==='unlimited')b.gmail_daily_limit=0;else if(b.gmail_limit_mode!=='daily')throw new Error('Chọn cách đặt lượt gửi Gmail.');}
    if(b.category==='link'&&!b.link_source_id){b.link_source_creation='manual';b.link_source_verification='manual';}
    if(b.category==='link'){const method=b.link_source_creation;b.link_source_method=sourceMethods.some(([v])=>v===method)?method:'';if(b.link_source_method)b.link_source_creation='api';}

    if(b.category==='link'&&b.review_mode!=='manual')
      throw new Error('Link tự quay về phải chọn Admin kiểm tra bằng chứng; không tự cộng Lúa chỉ bằng phép tính.');
    const data={...b,reward:Number(b.reward),min_seconds:Number(b.min_seconds),is_active:b.is_active==='1',coming_soon:b.category==='link'&&b.is_active==='soon'};
    const logoFile=document.getElementById('app-logo-file')?.files?.[0];
    const removeLogo=document.getElementById('app-logo-remove')?.checked;
    if(data.id)await api('/api/admin/tasks/'+encodeURIComponent(data.id),'PATCH',data);
    else {const created=await api('/api/admin/tasks','POST',data);data.id=created.id;}
    if(data.category==='app'&&(logoFile||removeLogo)){
      const logo=logoFile?await shrinkAppLogo(logoFile):'';
      await api('/api/admin/tasks/'+encodeURIComponent(data.id)+'/logo','PUT',{logo});
    }
    state.taskEdit=null;toast('Đã lưu nhiệm vụ vào cơ sở dữ liệu.');await navigate('admin-tasks');
  }
  if(kind==='task-claim'){
    const a=state.attempt,receiptUser=state.me?.user?.id;
    if(!a)throw new Error('Phiên nhiệm vụ không còn.');
    const photo=a.category==='app'&&!a.app_no_photo&&!a.app_simple_confirmation?await shrinkAppProof(b.photo):'';
    const r=await api('/api/tasks/'+encodeURIComponent(a.taskId)+'/submit','POST',{
      attempt_id:a.attempt_id,answer:b.answer,evidence:b.evidence||'',...(a.category==='app'?{photo}:{}) });
    if(!receiptUser||state.me?.user?.id!==receiptUser)return;
    const owner={user:receiptUser};taskReceiptDisplayOwner=owner;
    try{
     state.attempt=null;const root=document.getElementById('modal-root');if(root)root.innerHTML='';
     const receiptKey=r.id?(r.status==='pending'?'pending:'+r.id:String(r.id)):null;
     await afterAction('tasks');
     if(state.me?.user?.id!==receiptUser||state.me?.user?.role!=='member'||!document.getElementById('modal-root'))return;
     if(!receiptKey||!approvalPopupSeen().has(receiptKey)){
      renderTaskResultModal(r);
      if(receiptKey&&document.getElementById('modal-root')?.querySelector('.task-result-cover'))markApprovalPopupSeen(receiptKey);
     }
    }finally{if(taskReceiptDisplayOwner===owner)taskReceiptDisplayOwner=null;}
  }
 }catch(err){
   if(err.account_status==='suspended'){
     state.accountHold=err;state.me=null;renderLocked();return;
   }
   if(kind==='task-claim'&&err.status===422&&state.attempt){
     state.attempt.a=err.a;state.attempt.b=err.b;
     if(state.attempt.category==='app'){
       const quiz=document.querySelector('#modal-root .captcha');if(quiz)quiz.textContent=err.a+' + '+err.b+' = ?';
       const ans=document.querySelector('#modal-root #answer');if(ans)ans.value='';
     }else{
       const evidence=b.evidence;renderAttemptModal();
       if(evidence){const area=document.querySelector('#evidence');if(area)area.value=evidence;}
     }
   }
   toast(err.message,true);
 }finally{releaseInteraction();if(button&&button.isConnected)button.disabled=false;}
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resumePartnerReturn();});
window.addEventListener('pageshow',resumePartnerReturn);
window.addEventListener('focus',()=>{resumePartnerReturn();if(state.me&&!document.hidden&&(state.me.user.role==='admin'||document.getElementById('header-notification-panel')?.hidden))refreshHeaderNotifications(false).catch(()=>{});});
boot();
