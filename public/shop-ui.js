// Native browser confirmation uses the currently selected language.
function askShopConfirm(message){
 const label=window.TramI18n?.translateLabel?.(message)??message;
 return window.tlConfirm(label);
}

const shopPhotoCache=new WeakMap();
async function shopPhotoData(file){
 if(!file||!file.size)return '';
 let promise=shopPhotoCache.get(file);
 if(!promise){
  promise=(async()=>{
   if(file.size>20*1024*1024)throw new Error('Ảnh gốc lớn hơn 20 MB. Hãy chọn ảnh nhỏ hơn.');
   if(file.type&&!file.type.startsWith('image/'))throw new Error('Bạn cần chọn tệp hình ảnh.');
   const read=blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(new Error('Không đọc được ảnh trên điện thoại.'));
    reader.readAsDataURL(blob);
   });
   const source=await read(file);
   const img=await new Promise((resolve,reject)=>{
    const el=new Image();
    el.onload=()=>resolve(el);
    el.onerror=()=>reject(new Error('Không mở được ảnh này. Thử chọn ảnh JPG, PNG hoặc ảnh chụp màn hình.'));
    el.src=source;
   });
   if(!img.naturalWidth||!img.naturalHeight)throw new Error('Ảnh không hợp lệ.');
   for(const maxSide of [900,720,600,480,360]){
    const scale=Math.min(1,maxSide/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const context=canvas.getContext('2d');
    if(!context)throw new Error('Trình duyệt không thể nén ảnh này.');
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.82,.70,.58,.46]){
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
     if(blob&&blob.size>=1000&&blob.size<=155000)return read(blob);
    }
   }
   throw new Error('Ảnh quá phức tạp để nén dưới 160 KB. Hãy cắt bớt ảnh rồi thử lại.');
  })();
  shopPhotoCache.set(file,promise);
 }
 return promise;
}
// Xem trước bằng ảnh đã nén; không tải ảnh gốc lên máy chủ và không dùng blob: URL.
export async function previewShopPhoto(input){
 const target=input.closest('.shop-product-photo-field')?.querySelector('[data-shop-photo-preview]');
 if(!target)return;
 const file=input.files?.[0];
 if(!file){target.textContent='Chưa chọn ảnh mới.';return;}
 target.textContent='Đang chuẩn bị ảnh...';
 try{
  const data=await shopPhotoData(file);
  if(input.files?.[0]!==file)return;
  const img=document.createElement('img');
  img.src=data;img.alt='Ảnh sản phẩm vừa chọn';img.width=150;img.height=120;
  target.replaceChildren(img);
 }catch(err){target.textContent=err.message;throw err;}
}

export function shopCategories(){
  return [['all','Tất cả','✨'],['beauty','Làm đẹp','🧴'],['fashion','Thời trang','👟'],['home','Nhà cửa','🏡'],['technology','Công nghệ','🎧'],['other','Khác','🎁']];
}

export function shopCard(product,esc){
  const category=shopCategories().find(x=>x[0]===product.category)||shopCategories().at(-1);
  const cardClass=['beauty','fashion','home','technology','other'].includes(product.category)?product.category:'other';
  return `<article class="shop-product-card">
   <div class="shop-product-art shop-art-${cardClass}${product.image_url?' shop-has-photo':''}">
    ${product.image_url?`<img class="shop-product-photo" src="${esc(product.image_url)}" alt="Ảnh sản phẩm ${esc(product.title)}" loading="lazy" decoding="async">`:`<span class="shop-art-glow" aria-hidden="true"></span><span class="shop-art-icon" aria-hidden="true">${category[2]}</span><span class="shop-art-label">TRẠM CÓ LÚA · TIKTOK SHOP</span>`}
   </div>
   <div class="shop-product-content"><span class="shop-product-category">${esc(category[1])}</span>
   <h3>${esc(product.title)}</h3><p>${esc(product.description||'Khám phá sản phẩm phù hợp trên TikTok Shop.')}</p>
   <div class="shop-product-bottom"><span class="shop-product-caption">🌾 Đơn hợp lệ, đã giải quyết mới nhận Lúa</span>
    <a class="shop-cta-shop" href="${esc(product.link)}" target="_blank" rel="noopener noreferrer sponsored"><span class="shop-cta-label">🛍️ Xem & mua ngay – Tích Lúa 🌾</span><span class="shop-cta-arrow" aria-hidden="true">↗</span></a>
   </div></div></article>`;
}


// Clipboard access is optional. A neutral, dedicated hint never changes the input row.
export async function pasteShopField(el,kind){
 const form=el.closest('form');
 const input=form?.querySelector(kind==='id'?'[name="order_reference"]':'[name="link"]');
 const hint=form?.querySelector('[data-shop-paste-hint]');
 if(!input||!hint)return;
 const original=input.value;
 const message=text=>{
  if(!input.isConnected||input.value!==original)return;
  hint.textContent=text;
  input.addEventListener('input',()=>{hint.textContent='';},{once:true});
 };
 let raw;
 try{raw=await navigator.clipboard.readText();}
 catch{message('Bạn có thể chạm giữ ô nhập để dán thủ công.');return;}
 const value=kind==='id'?String(raw??'').trim().replace(/\s/g,''):String(raw??'').trim();
 if(!value){message(kind==='id'?'Bạn chưa sao chép ID đơn hàng.':'Bạn chưa sao chép link sản phẩm.');return;}
 let valid=value.length<=(kind==='id'?64:900);
 if(kind==='id')valid=valid&&/^[A-Za-z0-9_-]{8,64}$/.test(value);
 else{
  try{const u=new URL(value);valid=valid&&u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.pathname!=='/'&&(u.hostname==='tiktok.com'||u.hostname.endsWith('.tiktok.com')||u.hostname==='tiktokshop.com'||u.hostname.endsWith('.tiktokshop.com'));}
  catch{valid=false;}
 }
 if(!valid){message(kind==='id'?'Hãy sao chép đúng ID đơn hàng trong TikTok Shop.':'Hãy sao chép đúng link sản phẩm TikTok Shop.');return;}
 if(!input.isConnected||input.value!==original)return;
 input.value=value;hint.textContent='';
 input.dispatchEvent(new Event('input',{bubbles:true}));
}
export function shopHistoryTabs(active){
 return `<div class="shop-history-tabs" role="group" aria-label="Lịch sử mua sắm"><button type="button" data-action="shop-history-orders" aria-pressed="${active==='orders'}">Đơn hàng</button><button type="button" data-action="shop-history-requests" aria-pressed="${active==='requests'}">Yêu cầu</button></div>`;
}
function shopShowcaseLink(url,esc,label='Vào trang trưng bày TikTok ↗'){
 return url?`<a class="shop-new-showcase-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer sponsored">${label}</a>`:'<p class="shop-new-muted">Trang trưng bày đang được cập nhật.</p>';
}
export function shopRequestHistory(data,esc,dt=x=>x){
 const url=data.showcase_url||data.contacts?.showcase_url||'';
 const requests=data.requests||[];
 return `<div class="shop-requests">${requests.length?requests.map(r=>`<article class="shop-request-item" id="shop-request-${esc(r.id)}"><div class="shop-request-info"><div class="shop-request-top"><strong>#${esc(r.code)}</strong><span class="shop-state shop-state-${esc(r.status)}">${r.status==='ready'?(r.showcase_confirmed?'✓ Đã thêm':'Đã xử lý trước đây'):r.status==='rejected'?'Không thể thêm':'◷ Chờ xử lý'}</span></div><small>${esc(dt(r.created_at||''))}</small><p class="shop-direct-url">${esc(r.requested_link||r.note||'Yêu cầu sản phẩm')}</p>${r.status==='ready'?`<div class="shop-new-response"><p>${r.showcase_confirmed?'Admin đã thêm sản phẩm bạn yêu cầu. Vào trang trưng bày để tìm và mua sản phẩm.':'Yêu cầu đã được xử lý theo quy trình trước đây. Kiểm tra sản phẩm trong trang trưng bày hiện tại trước khi mua.'}</p>${shopShowcaseLink(url,esc)}<button type="button" class="btn alt sm" data-action="shop-report-order">Đã mua – Báo ID đơn hàng</button></div>`:r.status==='rejected'?'<p>Admin hiện chưa thể thêm sản phẩm này. Bạn có thể gửi yêu cầu sản phẩm khác.</p>':''}</div></article>`).join(''):'<p class="shop-new-muted">Bạn chưa gửi yêu cầu nào.</p>'}</div>`;
}
export const shopOrderIdSteps=["Mở ứng dụng TikTok.","Bấm vào Cửa hàng.","Bấm vào Đơn hàng.","Chọn đơn hàng bạn đã mua.","Tìm ID đơn hàng rồi bấm Sao chép."];
export async function shopPage(ctx){
 const {api,esc}=ctx;
 const data=await api('/api/shop');
 const url=data.showcase_url||data.contacts?.showcase_url||'';
 const fresh=(data.requests||[]).filter(r=>['ready','rejected'].includes(r.status)&&!r.seen_at);
 const image=(type,title)=>data.guide_images?.[type]?`<details class="shop-guide-image-details"><summary>📷 Xem ảnh hướng dẫn</summary><a href="/api/shop/guide-images/${type}" target="_blank" rel="noopener noreferrer"><img src="/api/shop/guide-images/${type}" alt="${title}" loading="lazy" decoding="async"></a><p>Chạm vào ảnh để xem lớn.</p></details>`:'';
 const guide=[
  ["1. Hướng dẫn mua hàng",["Mở trang trưng bày TikTok Shop của Admin từ Trạm Có Lúa.","Chọn sản phẩm, màu sắc, kích thước và số lượng phù hợp.","Đặt hàng trên TikTok Shop, sau đó quay lại website báo đơn."],image('showcase','Cách mua qua trang trưng bày')],
  ["2. Mua theo yêu cầu",["Tìm sản phẩm trên TikTok Shop → Chia sẻ → Sao chép liên kết.","Dán link vào mục Mua theo yêu cầu rồi bấm Gửi.","Chờ Admin thêm sản phẩm vào trang trưng bày và gửi thông báo.","Khi nhận thông báo, vào trang trưng bày để tìm và mua sản phẩm. Không mua từ link gốc đã gửi."],''],
  ["3. Cách báo ID đơn hàng",[...shopOrderIdSteps,"Quay lại Trạm Có Lúa, bấm Đã mua – Báo ID đơn hàng.","Bấm Dán ID rồi Gửi xác minh đơn hàng. Chưa gửi ID thì website chưa ghi nhận báo đơn."],image('order','Cách sao chép ID đơn hàng')],
  ["4. Quy trình xét thưởng",["Chờ xác minh: Admin tiếp nhận ID và kiểm tra nguồn mua.","Tạm duyệt – Chờ giải quyết: Lúa dự kiến chưa được cộng vào ví.","Đã giải quyết: Đơn đủ điều kiện, Lúa chính thức đã vào ví.","Từ chối: Đơn không hợp lệ, bị hủy, hoàn trả hoặc không tìm thấy."],''],
  ["5. Quy định quan trọng để nhận Lúa",["Chỉ mua qua trang trưng bày TikTok Shop của Admin.","Mua ngoài rồi gửi ID không được tính, dù là cùng sản phẩm và có gửi ID đơn hàng.","ID phải chính xác, thuộc đơn hàng của bạn. Mỗi ID chỉ được xét thưởng một lần.","Đơn hàng phải được giao và thanh toán thành công, không bị hủy, hoàn trả hoặc hoàn tiền.","Đơn hàng phải đáp ứng điều kiện ghi nhận và quyết toán của TikTok Shop.","Nghiêm cấm sử dụng ID đơn hàng của người khác hoặc gian lận."],''],
  ["6. Lưu ý khi mua sắm",["Không giới hạn số lượng sản phẩm yêu cầu và đơn hàng hợp lệ.","Sau khi đặt hàng thành công, hãy nhớ gửi ID đơn hàng để Admin xác minh.","Thời gian xét thưởng phụ thuộc vào quá trình giao hàng và quyết toán của TikTok Shop.","Lúa dự kiến có thể thay đổi theo kết quả xác minh thực tế.","Lúa chỉ được cộng vào ví khi đơn hàng đã giải quyết và đủ điều kiện nhận thưởng."],'']
 ];
 return `<div class="shop-page shop-new">
  <section class="shop-new-showcase" id="shop-showcase"><h2>🛍️ Mua hàng – Tích Lúa</h2><p>Tự chọn món bạn thích trên TikTok Shop.</p>${shopShowcaseLink(url,esc)}</section>
  ${fresh.length?`<div class="shop-new-notice shop-request-notice" role="status"><strong>🔔 ${fresh.length===1?(fresh[0].status==='rejected'?'Chưa thể thêm sản phẩm':fresh[0].showcase_confirmed?'Sản phẩm của bạn đã có!':'Yêu cầu mua sắm có cập nhật'):'Yêu cầu mua sắm có cập nhật'}</strong><p>${fresh.length===1?'Mã yêu cầu: #'+esc(fresh[0].code):esc(fresh.length)+' yêu cầu chưa xem.'}</p><button type="button" data-action="shop-history-requests">Xem yêu cầu ›</button>${fresh.length===1&&fresh[0].status==='ready'&&fresh[0].showcase_confirmed?shopShowcaseLink(url,esc):''}</div>`:''}
  <section class="shop-direct-request" id="shop-request"><div class="shop-direct-head"><h2>🛍️ Mua theo yêu cầu</h2><button type="button" class="shop-new-text" data-action="shop-history-requests">◷ Lịch sử</button></div><p>Không thấy sản phẩm bạn muốn? Gửi link để Admin thêm vào trang trưng bày.</p>
   <form data-form="shop-direct-request" class="shop-direct-form"><div class="shop-direct-fields"><label class="shop-direct-sr" for="shop-direct-link">Link sản phẩm TikTok Shop</label><input id="shop-direct-link" aria-describedby="shop-link-hint" name="link" type="url" maxlength="900" required placeholder="Nhập link sản phẩm..." autocomplete="off"><button type="button" class="shop-paste" data-action="shop-paste-link">Dán link</button><button type="submit" class="btn sm">Gửi ↗</button></div><div class="shop-paste-hint" id="shop-link-hint" data-shop-paste-hint role="status" aria-live="polite"></div><div class="shop-submit-notice" data-shop-submit-notice></div></form><small>✓ Không giới hạn số lượng yêu cầu</small></section>
  <button type="button" class="shop-new-report" id="shop-report-order" data-action="shop-report-order"><span aria-hidden="true">📦</span><span><strong>Đã mua – Báo ID đơn hàng</strong><small>Mua hàng xong? Gửi ID để được xét Lúa.</small></span><b aria-hidden="true">›</b></button>
  <div class="shop-new-links"><button type="button" data-action="shop-history-orders">◷ Lịch sử mua sắm <b>›</b></button><details class="shop-new-guide"><summary>📖 Hướng dẫn &amp; quy định <b>›</b></summary>${guide.map(([title,items,img],index)=>`<details><summary>${esc(title)}</summary><${index<3?'ol':'ul'} class="shop-guide-points">${items.map(item=>`<li>${esc(item)}</li>`).join('')}</${index<3?'ol':'ul'}>${img}</details>`).join('')}</details></div>
  <p class="shop-new-policy">⚠️ Chỉ đơn hàng mua qua đúng trang trưng bày TikTok của Admin mới được xét Lúa.</p>
 </div>`;
}
export async function adminShopPage(ctx){
 const {api,esc,heading}=ctx;
 const d=await api('/api/admin/shop');
 const pending=d.requests.filter(r=>r.status==='pending'),done=d.requests.filter(r=>r.status!=='pending');
 const requestCard=r=>`<article class="shop-admin-request" id="shop-request-${esc(r.id)}"><div class="shop-request-top"><strong>#${esc(r.code)}</strong><span class="shop-state shop-state-${esc(r.status)}">${r.status==='pending'?'Chờ xử lý':r.status==='ready'?(r.showcase_confirmed?'Đã thêm':'Đã xử lý trước đây'):'Không thể thêm'}</span></div><p><strong>${esc(r.name)}</strong> · ${esc(r.email)}</p><small>${esc(ctx.dt?ctx.dt(r.created_at||''):r.created_at||'')}</small>${r.requested_link?`<p class="shop-direct-url">${esc(r.requested_link)}</p><div class="shop-admin-buttons"><a class="btn alt sm" href="${esc(r.requested_link)}" target="_blank" rel="noopener noreferrer">Mở link ↗</a><button type="button" class="btn alt sm" data-action="shop-copy-link" data-link="${esc(r.requested_link)}">Sao chép</button></div>`:`<p>${esc(r.note||'Yêu cầu cũ')}</p>`}${r.status==='pending'?`<div class="shop-admin-buttons"><button type="button" class="btn" data-action="shop-showcase-ready" data-id="${esc(r.id)}" ${d.showcase_url?'':'disabled'}>✓ Đã thêm sản phẩm – Báo khách</button><button type="button" class="btn danger sm" data-action="shop-request-reject" data-id="${esc(r.id)}">Không thể thêm sản phẩm</button></div>`:''}</article>`;
 return `${heading('Quản lý mua sắm','Một trang trưng bày TikTok, yêu cầu mua và duyệt đơn.')}<div class="shop-new shop-new-admin">
 <form class="card shop-showcase-admin" data-form="shop-showcase"><h3>Trang trưng bày TikTok</h3><input aria-label="Link trang trưng bày TikTok Shop" name="shop-showcase-url" type="url" maxlength="900" value="${esc(d.showcase_url||'')}" placeholder="https://www.tiktok.com/..."><button type="submit" class="btn">Lưu link trang trưng bày</button></form>
 <section class="shop-admin-section"><div class="shop-direct-head"><h2>Yêu cầu mua sắm</h2><span class="shop-count">${pending.length} đang chờ</span></div><p class="note">Mở link khách gửi, tự thêm sản phẩm trên TikTok rồi mới bấm báo khách.</p><div class="shop-admin-requests">${pending.length?pending.map(requestCard).join(''):'<p>Không có yêu cầu đang chờ.</p>'}</div><details class="shop-new-guide"><summary>Đã xử lý (${done.length})</summary><div class="shop-admin-requests">${done.map(requestCard).join('')}</div></details></section>
 <button type="button" class="btn alt" data-go="admin-shop-orders">📦 Duyệt đơn TikTok ›</button>
 <div class="shop-guide-admin"><h3>Ảnh hướng dẫn</h3>${[['showcase','Mua qua trang trưng bày'],['order','Sao chép ID đơn hàng']].map(([type,title])=>`<form data-form="shop-guide-image" class="shop-guide-upload"><input type="hidden" name="guide_type" value="${type}"><label>${title}</label>${d.guide_images?.[type]?`<a href="/api/shop/guide-images/${type}" target="_blank" rel="noopener noreferrer">Xem ảnh hiện tại ↗</a>`:''}<div class="shop-product-photo-field"><input type="file" name="shop-guide-photo" accept="image/*" data-shop-image-input required><div class="shop-photo-preview" data-shop-photo-preview></div></div><button type="submit" class="btn sm">Lưu ảnh</button>${d.guide_images?.[type]?`<button type="button" class="btn alt sm" data-action="shop-guide-image-remove" data-guide-type="${type}">Xóa ảnh</button>`:''}</form>`).join('')}</div>
 </div>`;
}

export async function handleShopAction(action,el,ctx){
  const {api,toast,navigate,state,esc}=ctx;
  if(action==='shop-paste-link'){await pasteShopField(el,'link');return true;}
  if(action==='shop-history-requests'||action==='shop-history-orders'){state.shopHistoryTab=action==='shop-history-requests'?'requests':'orders';await navigate('shop-orders');return true;}
  if(action==='shop-copy-link'){await navigator.clipboard.writeText(el.dataset.link||'');toast('Đã sao chép link.');return true;}
  if(action==='shop-showcase-ready'){
   if(!await askShopConfirm('Bạn đã thực sự thêm đúng sản phẩm vào trang trưng bày TikTok? Xác nhận để thông báo thành viên.'))return true;
   const result=await api('/api/admin/shop/requests/'+encodeURIComponent(el.dataset.id),'POST',{status:'ready_showcase'});
   await navigate('admin-shop');toast(result.message);return true;
  }
  if(action==='shop-filter'){state.shopCategory=el.dataset.category||'all';await navigate('shop');return true;}
  if(action==='shop-edit-product'){state.shopEdit=el.dataset.id;await navigate('admin-shop');document.getElementById('shop-product-form')?.scrollIntoView({behavior:'smooth'});return true;}
  if(action==='shop-reset-product'){state.shopEdit=null;await navigate('admin-shop');return true;}
  if(action==='shop-guide-image-remove'){
   const type=el.dataset.guideType;
   if(!['showcase','catalog','request','order'].includes(type)||!await askShopConfirm('Xóa ảnh hướng dẫn này? Nội dung hướng dẫn chữ vẫn giữ nguyên.'))return true;
   await api('/api/admin/shop/guide-images/'+type,'PUT',{image_data:''});
   toast('Đã xóa ảnh hướng dẫn.');await navigate('admin-shop');return true;
  }
  if(action==='shop-remove-image'){
   const pid=el.dataset.id;
   if(!pid||!await askShopConfirm('Xóa ảnh sản phẩm hiện tại? Sản phẩm và đơn hàng vẫn được giữ nguyên.'))return true;
   await api('/api/admin/shop/products/'+encodeURIComponent(pid)+'/image','PUT',{image_data:''});
   toast('Đã xóa ảnh sản phẩm.');await navigate('admin-shop');return true;
  }
  if(action==='shop-start-request'){
    el.disabled=true;
    try{
      const channel=el.dataset.channel;
      const note=document.getElementById('shop-note')?.value||'';
      const r=await api('/api/shop/requests','POST',{channel,note});
      const tr=text=>window.TramI18n?.translateLabel?.(text)??text;
       const msg=tr('Mã yêu cầu của tôi:')+' '+r.code+'\n'+tr('Tôi muốn tìm sản phẩm theo ảnh hoặc link gửi kèm.');
      const root=document.getElementById('modal-root');
      root.innerHTML=`<div class="modal-cover"><section class="modal shop-contact-modal" role="dialog" aria-modal="true" aria-label="Gửi yêu cầu sản phẩm">
       <button class="close" type="button" data-action="close-modal" aria-label="Đóng">×</button>
       <div class="shop-modal-icon">✅</div><h3>Đã tạo yêu cầu ${esc(r.code)}</h3>
       <p>Hãy <strong>sao chép mã yêu cầu</strong>, sau đó gửi mã cùng ảnh hoặc link sản phẩm cho Admin qua ${channel==='zalo'?'Zalo':'Telegram'}.</p>
       <div class="shop-modal-code">${esc(r.code)}</div>
       <div class="shop-modal-actions"><button type="button" class="btn alt" data-action="shop-copy-request" data-code="${esc(msg)}">📋 Sao chép mã & lời nhắn</button>
       <a class="btn" href="${esc(r.contact_url)}" target="_blank" rel="noopener noreferrer">Mở ${channel==='zalo'?'Zalo':'Telegram'} ↗</a></div>
       <p class="note">Không gửi ảnh lên website. Bạn sẽ nhận thông báo tại mục Theo dõi yêu cầu khi sản phẩm có sẵn.</p></section></div>`;
      toast('Đã tạo yêu cầu '+r.code);
    }finally{if(el.isConnected)el.disabled=false;}
    return true;
  }
  if(action==='shop-copy-request'){
    await navigator.clipboard.writeText(el.dataset.code||'');
    toast('Đã sao chép. Hãy dán vào tin nhắn cùng ảnh hoặc link sản phẩm.');
    return true;
  }
  if(action==='shop-request-ready'){
    const id=el.dataset.id, sel=document.querySelector('[data-shop-product-for="'+id+'"]');
    if(!sel?.value)throw new Error('Hãy chọn sản phẩm đã bật công khai.');
    if(!await askShopConfirm('Xác nhận đã có đúng sản phẩm khách yêu cầu? Hệ thống sẽ thông báo trên website của khách.'))return true;
    await api('/api/admin/shop/requests/'+encodeURIComponent(id),'POST',{status:'ready',product_id:sel.value});
    toast('Đã có sản phẩm! Website sẽ thông báo cho khách.');await navigate('admin-shop');return true;
  }
  if(action==='shop-request-reject'){
    if(!await askShopConfirm('Đánh dấu không tìm thấy sản phẩm này?'))return true;
    await api('/api/admin/shop/requests/'+encodeURIComponent(el.dataset.id),'POST',{status:'rejected'});
    toast('Đã cập nhật yêu cầu.');await navigate('admin-shop');return true;
  }
  return false;
}

export async function handleShopSubmit(kind,b,ctx){
  const {api,toast,navigate,state,form}=ctx;
  if(kind==='shop-direct-request'){
    await api('/api/shop/requests','POST',{channel:'web',link:b.link});
    // Stay in the current form; do not reload or move the result into the input row.
    if(form?.isConnected){
      const input=form.querySelector('[name="link"]');
      if(input&&input.value===b.link)input.value='';
      const hint=form.querySelector('[data-shop-paste-hint]');if(hint)hint.textContent='';
      toast('Đã gửi thành công. Xem phản hồi ở Lịch sử yêu cầu.');
      input?.addEventListener('input',()=>form.querySelector('[data-shop-submit-notice] .tl-inline-notice')?.remove(),{once:true});
    }
    return true;
  }
  if(kind==='shop-direct-reply'){
    if(!b.request_id)throw new Error('Không xác định được yêu cầu.');
    if(!await askShopConfirm('Gửi link mua hàng này cho đúng thành viên?'))return true;
    const result=await api('/api/admin/shop/requests/'+encodeURIComponent(b.request_id),'POST',{status:'ready_link',link:b.link});
    await navigate('admin-shop');toast(result.message);return true;
  }
  if(kind==='shop-guide-image'){
    const type=b.guide_type;
    if(!['showcase','catalog','request','order'].includes(type))throw new Error('Loại ảnh hướng dẫn không hợp lệ.');
    const file=b['shop-guide-photo'];
    if(!file?.size)throw new Error('Bạn cần chọn một ảnh hướng dẫn trước khi lưu.');
    const imageData=await shopPhotoData(file);
    await api('/api/admin/shop/guide-images/'+type,'PUT',{image_data:imageData});
    toast('Đã lưu ảnh hướng dẫn cho khách.');await navigate('admin-shop');return true;
  }
  if(kind==='shop-product'){
    const raw=document.getElementById('shop-product-form');
    const title=raw?.querySelector('[name="shop-title"]')?.value||'';
    const link=raw?.querySelector('[name="shop-product-link"]')?.value||'';
    const payload={title,link,description:b.description||'',category:b.category,is_active:b.is_active==='1'};
    const photo=raw?.querySelector('[name="shop-product-photo"]')?.files?.[0];
    const imageData=photo?.size?await shopPhotoData(photo):'';
    let productId=b.id;
    if(productId)await api('/api/admin/shop/products/'+encodeURIComponent(productId),'PATCH',payload);
    else{const created=await api('/api/admin/shop/products','POST',payload);productId=created.id;}
    if(imageData){
     try{await api('/api/admin/shop/products/'+encodeURIComponent(productId)+'/image','PUT',{image_data:imageData});}
     catch(err){
      state.shopEdit=productId;await navigate('admin-shop');
      toast('Đã lưu sản phẩm nhưng chưa lưu được ảnh: '+err.message,true);return true;
     }
    }
    state.shopEdit=null;toast('Đã lưu sản phẩm TikTok Shop'+(imageData?' và ảnh.':'.'));await navigate('admin-shop');return true;
  }
  if(kind==='shop-fulfill'){
    if(!b.request_id)throw new Error('Chưa xác định được mã yêu cầu cần xử lý.');
    const imageData=b['shop-quick-photo']?.size?await shopPhotoData(b['shop-quick-photo']):'';
    if(!await askShopConfirm('Đã kiểm tra đúng sản phẩm, đúng link sản phẩm và mã yêu cầu của khách? Website sẽ thông báo tự động.'))return true;
    const result=await api('/api/admin/shop/requests/'+encodeURIComponent(b.request_id),'POST',{
      status:'ready_new',title:b.title,link:b.link,category:b.category||'other',description:''
    });
    if(imageData){
     try{await api('/api/admin/shop/products/'+encodeURIComponent(result.product_id)+'/image','PUT',{image_data:imageData});}
     catch(err){await navigate('admin-shop');toast('Đã thêm sản phẩm, nhưng ảnh chưa lưu được: '+err.message,true);return true;}
    }
    toast(result.message);await navigate('admin-shop');return true;
  }
  if(kind==='shop-showcase'){
    await api('/api/admin/shop/showcase','PUT',{url:b['shop-showcase-url']||''});
    toast('Đã lưu link trang trưng bày TikTok Shop.');await navigate('admin-shop');return true;
  }
  if(kind==='shop-contact'){
    await api('/api/admin/shop/contact','PUT',{zalo:b['shop-zalo']||'',telegram:b['shop-telegram']||''});
    toast('Đã lưu Zalo và Telegram.');await navigate('admin-shop');return true;
  }
  return false;
}
