// Trang đổi thẻ cào: mã thẻ chỉ hiển thị cho thành viên đã được phát thẻ.
const cardStatus={pending:'Chờ duyệt',approved:'Đã duyệt',delivered:'Đã phát thẻ',rejected:'Từ chối',held:'Tạm giữ'};
const cardCode=id=>'#'+String(id||'').replace(/-/g,'').slice(0,12).toUpperCase();
const money=v=>Number(v||0).toLocaleString('vi-VN');
const ask=msg=>window.tlConfirm(window.TramI18n?.translateLabel?.(msg)??msg);
export function cardHistoryRows(items,ctx){const {esc,dt}=ctx;return items.map(i=>`<article class="cards-item payout-record" data-payout-status="${esc(i.status)}" data-payout-type="card" data-created-at="${esc(i.created_at)}"><div class="cards-item-top"><strong>🎁 ${esc(i.carrier)} • ${money(i.denomination_vnd)}đ</strong><span class="cards-status cards-status-${esc(i.status)}">${cardStatus[i.status]||'Đang xử lý'}</span></div>
    <div class="cards-note">Mã lệnh: <b>${esc((i.public_code||cardCode(i.id)))}</b></div><div class="cards-meta"><span>🌾 Giá thẻ: ${money(i.amount_lua)} Lúa</span><span>Phí: ${money(i.fee_lua)} Lúa</span><span>Tổng giữ: ${money(Number(i.amount_lua)+Number(i.fee_lua||0))} Lúa</span><span>${esc(dt(i.created_at))}</span></div>
    ${i.status==='delivered'&&i.card_details?`<details class="cards-secret"><summary>🔐 Xem seri và mã thẻ đã nhận</summary><div class="cards-secret-panel">
      <div><small>Seri thẻ</small><code>${esc(i.card_details.serial)}</code><button type="button" class="btn alt sm" data-action="copy" data-value="${esc(i.card_details.serial)}">Sao chép seri</button></div>
      <div><small>Mã nạp thẻ</small><code>${esc(i.card_details.pin)}</code><button type="button" class="btn alt sm" data-action="copy" data-value="${esc(i.card_details.pin)}">Sao chép mã thẻ</button></div>
      <p class="cards-note">Mã chỉ dành cho tài khoản của bạn. Hãy giữ bí mật mã thẻ.</p></div></details>`:''}
    ${i.telegram_delivered?`<p class="cards-success">✓ Đã gửi mã thẻ qua Telegram. Nếu chưa nhận được, vui lòng liên hệ Admin và cung cấp mã lệnh.</p>`:''}
    ${i.delivery_error?`<div class="cards-warning">${esc(i.delivery_error)}</div>`:''}
    ${i.admin_note?`<p class="cards-note">${esc(i.admin_note)}</p>`:''}
    ${i.status==='rejected'?`<p class="cards-refunded">Đơn bị từ chối; Lúa đã được hoàn vào ví.</p>`:''}
  </article>`);}
export function telegramPayoutCard(telegram,esc){return telegram?.enabled?`<section id="telegram-card-link" data-pending="${telegram.pending?"1":"0"}" class="card cards-telegram"><div class="btn-row cards-telegram-row"><span class="cards-telegram-icon" aria-hidden="true">➤</span><div class="cards-telegram-copy"><strong>🔔 Nhận thông báo giao dịch</strong><div class="cards-note">${telegram.linked?"✓ Đã liên kết "+(telegram.account_hint||""):"Liên kết Telegram để theo dõi rút tiền và nhận thẻ cào."}</div></div><button type="button" class="btn alt sm cards-telegram-action" data-action="${telegram.linked?"card-telegram-unlink":"card-telegram-start"}">${telegram.linked?"Hủy liên kết":telegram.pending?"Tạo link mới":"Liên kết Telegram →"}</button></div>${telegram.pending?`<a class="btn alt cards-telegram-open" href="${esc(telegram.pending)}" rel="noreferrer">Mở Bot · Bấm Start</a><p class="cards-note">Bấm Start trong Bot rồi quay lại đây. Chỉ mở link bằng Telegram của bạn, không chia sẻ link. Hết hạn sau 10 phút.</p>`:""}</section>`:"";}
export async function cardRedemptionsPage(ctx,{includeHistory=true,initialData=null,showTelegram=true}={}){
 const {api,esc,heading,dt}=ctx;
 let data;
 try{data=initialData||await api('/api/card-redemptions');}
 catch(err){
   return `<div class="cards-page">${heading('🎁 Đổi Lúa lấy thẻ cào','Tính năng này đang được chuẩn bị.')}
    <div class="cards-warning" role="status">⚠️ Chưa tải được chức năng đổi thẻ cào. Tính năng có thể đang chờ thiết lập hoặc kết nối máy chủ gặp sự cố. Vui lòng thử lại sau; ví Lúa của bạn không bị thay đổi bởi việc mở trang.</div></div>`;
 }
 const rate=Number(data.rate||0),fee=Number(data.fee_lua||0),items=data.redemptions||[];
 const freeFrom=Number(data.free_from_vnd)||Infinity,initialFee=Number(data.denominations?.[0]||0)>=freeFrom?0:fee;
 const choices=(name,values,label)=>values.map((v,i)=>`<label class="cards-choice"><input type="radio" name="${name}" value="${esc(v)}" required ${i===0?'checked':''} ${data.enabled?'':'disabled'}><span>${esc(label(v))}</span></label>`).join('');
 return `<div class="cards-page">
  ${heading('🎁 Đổi Lúa lấy thẻ cào','Đổi Lúa thành thẻ cào điện thoại. Mã thẻ được gửi qua Telegram hoặc hiển thị trong lịch sử của bạn.')}
  <div class="cards-hero"><div><span class="cards-hero-kicker">TRẠM CÓ LÚA • THẺ ĐIỆN THOẠI</span><h2>Đổi Lúa, nhận thẻ cào 🌾</h2>
    <p>Chọn nhà mạng và mệnh giá. Admin kiểm tra và phát mã thẻ thật; website không tự tạo mã thẻ.</p></div>
    <div class="cards-hero-icon" aria-hidden="true">🎁</div></div>
  ${!data.enabled?`<div class="cards-warning" role="status">⚠️ Chức năng đổi thẻ cào chưa được Admin mở. Bạn vẫn có thể xem lịch sử thẻ đã đổi ở phía dưới.</div>`:''}
  ${showTelegram?telegramPayoutCard(data.telegram,esc):''}
  <div class="cards-columns">
   <form class="card cards-exchange-form" data-form="card-redeem" data-balance="${Number(data.balance)||0}" data-fee="${fee}" data-free-from="${freeFrom}" data-rate="${rate}"><input type="hidden" name="expected_fee_lua" value="${initialFee}">
     <h3>Chọn thẻ cào muốn đổi</h3>
     <fieldset class="cards-picker"><legend>Nhà mạng</legend><div class="cards-choice-grid">${choices('carrier',data.carriers||[],v=>v)}</div></fieldset>
     <fieldset class="cards-picker"><legend>Mệnh giá thẻ cào</legend><div class="cards-choice-grid">${choices('denomination_vnd',data.denominations||[],v=>money(v)+'đ')}</div></fieldset>
     <label for="card-quantity">Số lượng</label><div class="cards-quantity"><button type="button" data-action="card-quantity" data-delta="-1" aria-label="Giảm số lượng" disabled>−</button><input id="card-quantity" name="quantity" type="number" min="1" max="5" step="1" value="1" readonly aria-label="Số lượng" ${data.enabled?'':'disabled'}><button type="button" data-action="card-quantity" data-delta="1" aria-label="Tăng số lượng" ${data.enabled?'':'disabled'}>+</button></div>
     <p class="cards-note cards-quantity-note">Tối đa 5 thẻ mỗi lần. Mỗi thẻ là một yêu cầu riêng.</p>
     <div class="cards-balance"><span>🌾 Số dư Lúa hiện có</span><strong>${money(data.balance)} Lúa</strong></div>
      <div class="cards-fee-preview" role="status">
       <strong>Chi tiết phí đổi thẻ</strong>
       <div><span>Tổng mệnh giá:</span><b id="card-face">${money((data.denominations||[])[0]||0)}đ</b></div>
       <div><span>Lúa đổi theo mệnh giá:</span><b id="card-base">${money(((data.denominations||[])[0]||0)*rate)} Lúa</b></div>
       <div><span>Phí xử lý:</span><b id="card-fee">${initialFee?money(initialFee)+' Lúa':'Miễn phí'}</b></div>
       <div class="cards-fee-total"><span>Tổng Lúa sẽ giữ:</span><b id="card-total">${money(((data.denominations||[])[0]||0)*rate+initialFee)} Lúa</b></div>
       <p class="cards-note">${Number.isFinite(freeFrom)?'Miễn phí cho mỗi thẻ từ '+money(freeFrom)+'đ; thẻ dưới mức này tính '+money(fee)+' Lúa/thẻ.':'Phí tính theo từng thẻ.'} Nếu Admin từ chối, toàn bộ số Lúa gồm cả phí được hoàn về ví.</p>
      </div>
     <p class="cards-note">Tỷ giá đổi hiện tại: ${rate?money(rate)+' Lúa = 1 VNĐ':'Chưa thiết lập'}. Số Lúa cần đổi được tính theo mệnh giá và tỷ giá hiện hành. Khi gửi yêu cầu, Lúa được giữ tạm để tránh đổi trùng.</p>
     <button class="btn cards-primary" type="submit" ${data.enabled?'':'disabled'}>🎁 Gửi yêu cầu đổi thẻ</button>
     <p class="cards-note">Chỉ nhập yêu cầu khi bạn muốn đổi thật. Nếu Admin từ chối, hệ thống hoàn đủ Lúa về ví. Mã thẻ chỉ được cung cấp sau khi phát thành công.</p>
   </form>
   <section class="card cards-howto"><h3>Quy trình nhận thẻ</h3>
     <ol><li><b>Gửi yêu cầu</b><span>Chọn nhà mạng và mệnh giá phù hợp với số Lúa.</span></li>
      <li><b>Admin duyệt</b><span>Yêu cầu được kiểm tra; Lúa đã được giữ tạm.</span></li>
      <li><b>Nhận mã thẻ</b><span>Khi Admin phát thẻ thật, bạn nhận mã qua Telegram nếu đã liên kết; nếu chưa liên kết hoặc gửi không thành công, xem tại lịch sử bên dưới.</span></li></ol>
     <p class="cards-note">Không chia sẻ mã thẻ hoặc seri với người khác. Website không tự nạp tiền vào điện thoại.</p>
   </section>
  </div>
  ${includeHistory?`<div class="cards-section-head"><h3>Lịch sử đổi thẻ cào</h3><span>${items.length} yêu cầu</span></div>${items.length?`<div class="cards-history">${cardHistoryRows(items,ctx).join('')}</div>`:`<div class="card cards-empty">Chưa có yêu cầu đổi thẻ cào nào.</div>`}`:''}
 </div>`;
}
export async function adminCardRedemptionsPage(ctx){
 const {api,esc,heading,dt}=ctx;
 let data;
 try{data=await api('/api/admin/card-redemptions');}
 catch(err){
   return `<div class="cards-page">${heading('🎁 Quản lý đổi thẻ cào','Cài đặt và xét duyệt yêu cầu đổi thẻ.')}
    <div class="cards-warning" role="status">⚠️ Không tải được quản lý thẻ cào. Hãy kiểm tra kết nối máy chủ và bảo đảm đã sao lưu D1, chạy migrations/0005_cards.sql trong Cloudflare D1 Console trước khi bật dịch vụ.</div></div>`;
 }
 const items=data.redemptions||[];
 const ready=data.secret_ready&&data.rate>0;
 return `<div class="cards-page cards-admin">
  ${heading('🎁 Quản lý đổi thẻ cào','Admin bật/tắt nhận yêu cầu, xét duyệt và phát mã thẻ thật cho đúng thành viên.')}
  <div class="card cards-admin-settings">
    <h3>Cấu hình dịch vụ đổi thẻ</h3><div class="cards-note">Telegram: ${data.telegram?.enabled?"Đã kích hoạt":data.telegram?.token_ready?"Đã có Token – chưa kích hoạt":"Chưa thiết lập Token"}</div>${data.telegram?.token_ready?`<button class="btn alt sm" type="button" data-action="card-telegram-setup">${data.telegram.enabled?"Kết nối lại Bot":"Kích hoạt Bot Telegram"}</button>`:""}
    <div class="cards-meta"><span>Khóa bảo mật mã thẻ: <b>${data.secret_ready?'Đã thiết lập':'Chưa thiết lập'}</b></span><span>Tỷ giá: <b>${data.rate?money(data.rate)+' Lúa = 1 VNĐ':'Chưa có tỷ giá'}</b></span><span>Phí đổi thẻ: <b>${money(data.fee_lua)} Lúa / thẻ dưới ${money(data.free_from_vnd||25000)}đ; từ mức này miễn phí</b></span></div>
    <p class="cards-note">Để thay đổi phí đổi thẻ, vào <b>Admin → Cài đặt → Phí xử lý rút tiền và đổi thẻ cào</b>. Phí áp dụng cho các yêu cầu mới, không thay đổi yêu cầu cũ.</p>
    <button type="button" class="btn alt sm" data-go="admin-settings">⚙️ Cài đặt phí đổi thẻ</button>
    ${!ready?`<div class="cards-warning">⚠️ Cần đặt CARD_VOUCHER_SECRET an toàn trong Cloudflare và tỷ giá Lúa/VNĐ trong Cài đặt trước khi bật. Không phát thẻ nếu chưa có mã thật.</div>`:''}
    <form data-form="card-settings" class="cards-settings-row">
      <label for="card-enabled">Trạng thái nhận yêu cầu đổi thẻ</label>
      <select id="card-enabled" name="enabled">
       <option value="0" ${data.enabled?'':'selected'}>Tạm tắt (an toàn)</option>
       <option value="1" ${data.enabled?'selected':''} ${ready?'':'disabled'}>Bật nhận yêu cầu</option>
      </select>
      <button type="submit" class="btn">Lưu cấu hình đổi thẻ</button>
    </form>
    ${data.catalog_expanded===false?`<div class="cards-warning">Cần nâng cấp D1 bằng migration 0008_card_catalog.sql để mở Vietnamobile, Garena và mệnh giá 500.000đ. Các yêu cầu cũ vẫn hoạt động.</div>`:''}
    <p class="cards-note">Các nhà mạng/thẻ: ${(data.carriers||[]).map(v=>esc(v)).join(', ')}. Mệnh giá: ${(data.denominations||[]).map(v=>money(v)+'đ').join(', ')}. Bạn cần chuẩn bị sẵn thẻ thật. Lúa được hoàn khi từ chối.</p>
    <div class="cards-key-setup"><strong>🔐 Thiết lập khóa mã thẻ trên iPhone</strong>
     <p>Nhấn tạo khóa để sao chép một giá trị bí mật ngẫu nhiên. Dán vào Cloudflare Workers → Settings → Variables and Secrets với tên <code>CARD_VOUCHER_SECRET</code>. Không gửi khóa cho ai, không đăng công khai và không đổi khóa sau khi đã phát thẻ.</p>
     <button class="btn alt" type="button" data-action="card-generate-key">🔑 Tạo và sao chép khóa bí mật</button>
    </div>
  </div>
  <div class="cards-warning" role="note">⚠️ Kiểm tra Chống gian lận và đối chiếu tài khoản trước khi phát thẻ, vì mã thẻ sau khi phát không thể thu hồi.</div>
  <div class="cards-section-head"><h3>Yêu cầu đổi thẻ từ thành viên</h3><span>${items.length} yêu cầu</span></div>
  ${items.length?`<div class="cards-history">${items.map(i=>`<article class="card cards-admin-item" data-admin-status="${esc(i.status)}" data-payout-status="${esc(i.status)}" data-payout-type="card" data-created-at="${esc(i.created_at)}">
   <div class="cards-item-top"><strong>${esc(i.carrier)} • ${money(i.denomination_vnd)}đ</strong><span class="cards-status cards-status-${esc(i.status)}">${cardStatus[i.status]||'Đang xử lý'}</span></div>
   <p><strong>${esc(i.name)}</strong> <span class="cards-light">(${esc(i.email)})</span></p>
   <div class="cards-note">Mã lệnh: <b>${esc((i.public_code||cardCode(i.id)))}</b></div><div class="cards-meta"><span>Giá thẻ: ${money(i.amount_lua)} Lúa</span><span>Phí: ${money(i.fee_lua)} Lúa</span><span>Tổng giữ: ${money(Number(i.amount_lua)+Number(i.fee_lua||0))} Lúa</span><span>${esc(dt(i.created_at))}</span></div>
   ${i.account_status!=='active'&&['pending','approved'].includes(i.status)?'<p class="cards-warning">Tài khoản tạm khóa, không thể duyệt hoặc phát thẻ.</p>':''}
   ${i.status==='pending'?`<div class="cards-admin-actions"><button type="button" class="btn" data-action="card-admin-approve" data-id="${esc(i.id)}" ${i.account_status==='active'?'':'disabled'}>✓ Duyệt yêu cầu</button><button type="button" class="btn danger" data-action="card-admin-reject" data-id="${esc(i.id)}">Từ chối, hoàn Lúa</button></div>`:''}
   ${i.status==='approved'?`<form data-form="card-deliver" class="cards-deliver-form">
    <input type="hidden" name="id" value="${esc(i.id)}">
    <label for="serial-${esc(i.id)}">Seri thẻ ${esc(i.carrier)}</label>
    <input id="serial-${esc(i.id)}" name="serial" maxlength="40" minlength="6" autocomplete="off" required placeholder="Nhập seri trên thẻ thật">
    <label for="pin-${esc(i.id)}">Mã nạp thẻ (PIN)</label>
    <input id="pin-${esc(i.id)}" name="pin" maxlength="40" minlength="8" autocomplete="off" required placeholder="Nhập mã nạp của thẻ thật">
    <button type="submit" class="btn" ${i.account_status==='active'&&data.secret_ready?'':'disabled'}>🎁 Đã có thẻ thật – Phát mã cho khách</button>
    <p class="cards-note">Website mã hóa mã thẻ trước khi lưu. Chỉ thành viên này mới xem được sau khi bạn phát.</p>
   </form><div class="cards-admin-actions"><button type="button" class="btn danger" data-action="card-admin-reject" data-id="${esc(i.id)}">Từ chối, hoàn Lúa</button></div>`:''}
   ${i.admin_note?`<p class="cards-note">${esc(i.admin_note)}</p>`:''}
   ${['pending','approved'].includes(i.status)?`<button type="button" class="btn alt sm" data-action="card-admin-hold" data-id="${esc(i.id)}">Tạm giữ</button>`:''}
   ${i.status==='held'?`<div class="cards-admin-actions"><button type="button" class="btn alt" data-action="card-admin-resume" data-id="${esc(i.id)}">Bỏ tạm giữ</button><button type="button" class="btn danger" data-action="card-admin-reject" data-id="${esc(i.id)}">Từ chối, hoàn Lúa</button></div>`:''}
   ${i.status==='delivered'?'<p class="cards-success">✓ Đã phát mã thẻ cho thành viên. Mã không hiển thị lại tại trang Admin.</p>':''}
   ${data.telegram_deliveries?.[i.id]?`<p class="cards-note">Telegram: ${data.telegram_deliveries[i.id]==="sent"?"Đã gửi":"Chưa xác nhận gửi · mã vẫn có trên website"}</p>`:""}
   ${i.status==='rejected'?'<p class="cards-refunded">Đã hoàn Lúa cho thành viên.</p>':''}
  </article>`).join('')}</div>`:`<div class="card cards-empty">Chưa có yêu cầu đổi thẻ nào.</div>`}
 </div>`;
}
export async function handleCardAction(action,el,ctx){
 if(['card-telegram-start','card-telegram-unlink','card-telegram-setup'].includes(action)){
 const admin=action==='card-telegram-setup';if(action==='card-telegram-start'&&!await ask('Chỉ mở liên kết bằng Telegram của chính bạn. Thông báo rút tiền và mã thẻ sẽ được gửi đến Telegram đã kết nối. Tiếp tục?'))return true;if(action==='card-telegram-unlink'&&!await ask('Hủy liên kết Telegram? Bạn vẫn có thể xem giao dịch và mã thẻ trên website.'))return true;
 const r=await ctx.api(admin?'/api/admin/telegram/cards':'/api/telegram/cards','POST',{action:action==='card-telegram-unlink'?'unlink':'start'});ctx.toast(r.message);if(!admin&&ctx.refreshTelegram)await ctx.refreshTelegram(r);else await ctx.navigate(admin?'admin-cards':'cards');if(action==='card-telegram-start'&&/^https:\/\/t\.me\/TramCoLuaBot\?start=[a-f0-9]{48}$/.test(r.pending||'')&&document.querySelector('#telegram-card-link[data-pending="1"]'))location.assign(r.pending);return true;
 }
 if(action==='card-generate-key'){
   if(!window.crypto?.getRandomValues)throw Error('Trình duyệt không hỗ trợ tạo khóa an toàn.');
   const random=window.crypto.getRandomValues(new Uint8Array(32));
   const key=[...random].map(v=>v.toString(16).padStart(2,'0')).join('');
   await navigator.clipboard.writeText(key);
   ctx.toast('Đã sao chép khóa bí mật 64 ký tự. Dán vào CARD_VOUCHER_SECRET trong Cloudflare và giữ bí mật.');
   return true;
 }
 if(!['card-admin-approve','card-admin-reject','card-admin-hold','card-admin-resume'].includes(action))return false;
 const {api,toast,navigate}=ctx;
 const rid=el.dataset.id||'';
 if(!rid)return true;
 let body;
 if(action==='card-admin-approve'){
   if(!await ask('Đã kiểm tra yêu cầu, số dư Lúa và tài khoản hợp lệ? Đây chỉ là duyệt, chưa phát mã thẻ.'))return true;
   body={action:'approved'};
 }else if(action==='card-admin-hold'){
   const note=await window.tlPrompt(window.TramI18n?.translateLabel?.('Nhập lý do tạm giữ (bắt buộc):')??'Nhập lý do tạm giữ (bắt buộc):','')||'';
   if(!note.trim())return true;body={action:'held',note:note.trim()};
 }else if(action==='card-admin-resume'){
   if(!await ask('Bỏ tạm giữ và tiếp tục xử lý yêu cầu?'))return true;body={action:'resume'};
 }else{
   const message='Nhập lý do từ chối đổi thẻ (ít nhất 6 ký tự):';
   const note=await window.tlPrompt(window.TramI18n?.translateLabel?.(message)??message,'');
   if(note===null)return true;
   if(note.trim().length<6){toast('Cần nhập lý do từ chối (ít nhất 6 ký tự).',true);return true;}
   if(!await ask('Từ chối yêu cầu và hoàn đủ Lúa về ví khách?'))return true;
   body={action:'rejected',note:note.trim()};
 }
 if(!el.isConnected)return true;
 const response=await api('/api/admin/card-redemptions/'+encodeURIComponent(rid),'POST',body);
 toast(response.message);await navigate('admin-cards');return true;
}
export async function handleCardSubmit(kind,b,ctx){
 if(!['card-redeem','card-settings','card-deliver'].includes(kind))return false;
 const {api,toast,navigate}=ctx;
 let response;
 if(kind==='card-redeem'){
   const form=document.querySelector('form[data-form="card-redeem"]');
   if(form){const total=Number(b.quantity||1)*(Number(b.denomination_vnd)*Number(form.dataset.rate)+Number(b.expected_fee_lua));if(Number.isFinite(total)&&total>Number(form.dataset.balance)){toast('Số dư Lúa không đủ cho thẻ cào và phí xử lý.',true);return true;}}
   if(!await ask('Xác nhận đổi Lúa lấy thẻ cào? Lúa sẽ được giữ tạm và chờ Admin phát mã thẻ.'))return true;
   response=await api('/api/card-redemptions','POST',{carrier:b.carrier,denomination_vnd:Number(b.denomination_vnd),quantity:Number(b.quantity||1),expected_fee_lua:Number(b.expected_fee_lua)});
   toast(response.message);await navigate('cards');
 }else if(kind==='card-settings'){
   response=await api('/api/admin/card-redemptions/settings','POST',{enabled:b.enabled});
   toast(response.message);await navigate('admin-cards');
 }else{
   if(!await ask('Bạn đã kiểm tra đây là seri và mã nạp THẺ THẬT chưa dùng? Phát mã sẽ không thể thu hồi.'))return true;
   response=await api('/api/admin/card-redemptions/'+encodeURIComponent(b.id),'POST',{
     action:'delivered',serial:String(b.serial||'').trim(),pin:String(b.pin||'').trim()
   });
   toast(response.message);await navigate('admin-cards');
 }
 return true;
}
