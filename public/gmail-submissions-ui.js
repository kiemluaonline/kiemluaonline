let memberPage=1,adminPage=1,lifecycle=0,revealTimer=null,submitting=null,actionPending=null;
const tr=v=>window.TramI18n?.translateLabel?.(v)??v;
const ask=m=>window.tlConfirm(tr(m));
const viewFor=admin=>admin?'admin-gmail-submissions':'gmail-submissions';
const base=admin=>admin?'/api/admin/gmail-submissions':'/api/gmail-submissions';
function clearInputs(root){for(const el of root?.querySelectorAll?.('[data-gmail-private-input]')||[])el.value='';}
export function clearGmailSecrets(){
 lifecycle++;
 if(revealTimer!==null){clearTimeout(revealTimer);revealTimer=null;}
 if(typeof document==='undefined')return;
 clearInputs(document);
 for(const panel of document.querySelectorAll('[data-gmail-reveal-panel]')){
  for(const code of panel.querySelectorAll('code'))code.textContent='';
  panel.replaceChildren();panel.hidden=true;
 }
}
const sameView=(ctx,view,userId)=>ctx.state?.view===view&&ctx.state?.me?.user?.id===userId;
const current=(ctx,token,view,userId)=>token===lifecycle&&sameView(ctx,view,userId);
function stamp(value,ctx){
 if(!value)return '—';
 if(typeof value==='number'||/^\d{13}$/.test(String(value)))return ctx.esc(new Date(Number(value)).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}));
 return ctx.esc(ctx.dt(value));
}
function record(row,admin,ctx){
 const {esc}=ctx;
 const note=row.credentials_deleted_at?'Thông tin đăng nhập đã xóa':!row.credentials_available?'Thông tin đăng nhập đã hết hạn':'';
 return `<article class="card gmail-record" data-gmail-record>
 <div class="gmail-record-top"><strong class="gmail-address">${esc(row.email_masked)}</strong><span class="chip ${row.status==='received'?'received':'pending'}">${row.status==='received'?'Đã tiếp nhận':'Chờ kiểm tra'}</span></div>
 ${admin?`<p class="gmail-submitter"><strong>${esc(row.submitter_username||'Thành viên')}</strong><span>${esc(row.submitter_email||'')}</span></p>`:''}
 <dl class="gmail-dates"><div><dt>Ngày gửi</dt><dd>${stamp(row.created_at,ctx)}</dd></div>${row.received_at?`<div><dt>Ngày tiếp nhận</dt><dd>${stamp(row.received_at,ctx)}</dd></div>`:''}<div><dt>Hạn lưu thông tin</dt><dd>${stamp(row.credentials_expires_at,ctx)}</dd></div></dl>
 ${note?`<p class="gmail-muted">${note}</p>`:''}
 ${row.credentials_available?`<div class="btn-row gmail-record-actions">${admin?`<button type="button" class="btn alt" data-action="gmail-reveal" data-id="${esc(row.id)}">Xem thông tin</button>`:''}<button type="button" class="btn danger" data-action="gmail-delete" data-id="${esc(row.id)}">Xóa thông tin đăng nhập</button></div>`:''}
 ${admin?'<div class="gmail-reveal" data-gmail-reveal-panel hidden></div>':''}</article>`;
}
function pagination(data,admin){
 const page=admin?adminPage:memberPage;
 if(page===1&&!data.has_more)return '';
 return `<div class="gmail-pagination" role="group" aria-label="Phân trang"><button type="button" class="btn alt" data-action="gmail-page" data-page="${page-1}" ${page<=1?'disabled':''}>Trước</button><span>Trang ${page}</span><button type="button" class="btn alt" data-action="gmail-page" data-page="${page+1}" ${data.has_more?'':'disabled'}>Tiếp</button></div>`;
}
async function renderPage(ctx,admin){
 const data=await ctx.api(base(admin)+'?page='+(admin?adminPage:memberPage));
 const rows=data.submissions||[],disabled=data.configured?'':'disabled';
 const notice=data.configured?'':'<div class="gmail-warning" role="note"><span>Chức năng gửi Gmail chưa sẵn sàng. Vui lòng quay lại sau.</span><button type="button" data-action="gmail-dismiss" aria-label="Đóng thông báo">×</button></div>';
 const form=admin?'':`<form class="card gmail-form" data-form="gmail-submit" autocomplete="off"><h3>Gửi Gmail</h3>
 <p>Chỉ gửi tài khoản Gmail mới do bạn tạo và tự nguyện bàn giao để hỗ trợ người nhận.</p>
 <div class="field"><label for="gmail-email">Địa chỉ Gmail</label><input id="gmail-email" name="email" type="email" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="254" data-gmail-private-input ${disabled}></div>
 <div class="field"><label for="gmail-temporary-password">Mật khẩu tạm thời</label><input id="gmail-temporary-password" name="temporary_password" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" required minlength="8" maxlength="128" data-gmail-private-input ${disabled}></div>
 <p class="gmail-muted">Dùng mật khẩu tạm thời riêng cho tài khoản gửi. Không gửi mật khẩu đăng nhập Trạm Có Lúa hoặc mật khẩu dùng chung với tài khoản khác.</p>
 <label class="gmail-consent"><input name="consent" type="checkbox" value="1" required ${disabled}><span>Tôi tạo tài khoản mới này, có quyền bàn giao và tự nguyện cho phép Admin xem thông tin đăng nhập để tiếp nhận.</span></label>
 <p class="gmail-muted">Email đầy đủ và mật khẩu tạm thời được lưu mã hóa tối đa 7 ngày. Bạn có thể xóa sớm; lịch sử gửi vẫn giữ email đã che, trạng thái và ngày gửi. Các trường thông tin sẽ được xóa khỏi biểu mẫu khi gửi hoặc chuyển trang.</p>
 <button type="submit" class="btn" ${disabled}>Gửi thông tin</button></form>`;
 return `<div class="gmail-page${admin?' gmail-admin-page':''}">${ctx.heading(admin?'Tiếp nhận Gmail':'Gửi Gmail',admin?'Tiếp nhận thông tin do thành viên tự nguyện gửi.':'Thông tin gửi sẽ chờ Admin kiểm tra.')}<p class="gmail-policy">Việc gửi hoặc tiếp nhận không tự cộng Lúa và không xác nhận tài khoản Google.</p>${notice}<div class="gmail-layout">${form}<section class="gmail-history"><h3>${admin?'Danh sách tiếp nhận':'Lịch sử gửi Gmail'}</h3>${admin?'<p class="gmail-muted">Chỉ hiện email đã che trong danh sách. Mỗi lần xem thông tin đăng nhập đều cần xác nhận và được ghi nhật ký. Thông tin tự ẩn sau 30 giây.</p>':''}<div class="gmail-record-list">${rows.length?rows.map(row=>record(row,admin,ctx)).join(''):`<div class="card gmail-empty">${admin?'Chưa có thông tin tiếp nhận':'Chưa có lượt gửi Gmail'}</div>`}</div>${pagination(data,admin)}</section></div></div>`;
}
export function gmailSubmissionsPage(ctx){return renderPage(ctx,false);}
export function adminGmailSubmissionsPage(ctx){return renderPage(ctx,true);}
export async function handleGmailAction(action,el,ctx){
 if(!action.startsWith('gmail-'))return false;
 if(action==='gmail-dismiss'){el.closest('.gmail-warning')?.remove();return true;}
 if(action==='gmail-hide'){clearGmailSecrets();return true;}
 const admin=ctx.state?.me?.user?.role==='admin',view=viewFor(admin);
 if(ctx.state?.view!==view)return true;
 if(action==='gmail-page'){
  if(el.disabled)return true;
  const page=Number(el.dataset.page);
  if(!Number.isInteger(page)||page<1||page>100000)return true;
  clearGmailSecrets();if(admin)adminPage=page;else memberPage=page;
  await ctx.navigate(view);return true;
 }
 if(!['gmail-reveal','gmail-delete'].includes(action)||!el.dataset.id||actionPending===lifecycle)return true;
 if(action==='gmail-reveal'&&!admin)return true;
 el.disabled=true;clearGmailSecrets();
 const token=lifecycle,userId=ctx.state?.me?.user?.id;actionPending=token;
 let revealed=null;
 try{
  const message=action==='gmail-reveal'?'Xem email đầy đủ và mật khẩu tạm thời? Thao tác này được ghi nhật ký và thông tin tự ẩn sau 30 giây.':'Xóa email đầy đủ và mật khẩu tạm thời đã lưu? Lịch sử gửi với email đã che, trạng thái và ngày gửi vẫn được giữ.';
  if(!await ask(message)||!current(ctx,token,view,userId)||!el.isConnected)return true;
  const path=base(admin)+'/'+encodeURIComponent(el.dataset.id);
  if(action==='gmail-delete'){
   const response=await ctx.api(path+'/credentials','DELETE',{confirm:true});
   if(!current(ctx,token,view,userId))return true;
   await ctx.navigate(view);if(sameView(ctx,view,userId))ctx.toast(response.message||'Đã xóa thông tin đăng nhập. Lịch sử gửi vẫn được giữ.');return true;
  }
  revealed=await ctx.api(path+'/reveal','POST',{confirm:true});
  if(!current(ctx,token,view,userId)||!el.isConnected||document.hidden)return true;
  const row=el.closest('[data-gmail-record]'),panel=row?.querySelector('[data-gmail-reveal-panel]');
  if(!panel)return true;
  for(const [label,value] of [['Địa chỉ Gmail',revealed.email],['Mật khẩu tạm thời',revealed.temporary_password]]){
   const field=document.createElement('div'),title=document.createElement('strong'),code=document.createElement('code');
   title.textContent=tr(label);code.textContent=String(value??'');field.append(title,code);panel.append(field);
  }
  const hide=document.createElement('button');hide.type='button';hide.className='btn alt';hide.dataset.action='gmail-hide';hide.textContent=tr('Ẩn thông tin');panel.append(hide);panel.hidden=false;
  const chip=row.querySelector('.chip');if(chip){chip.className='chip received';chip.textContent=tr('Đã tiếp nhận');}
  revealTimer=setTimeout(clearGmailSecrets,30000);
 }catch(error){
  if(!current(ctx,token,view,userId))return true;
  throw error;
 }finally{
  if(revealed){revealed.email='';revealed.temporary_password='';revealed=null;}
  if(actionPending===token){actionPending=null;if(el.isConnected)el.disabled=false;}
 }
 return true;
}
export async function handleGmailSubmit(kind,b,ctx){
 if(kind!=='gmail-submit')return false;
 const form=ctx.form;
 if(submitting===lifecycle){clearInputs(form);b.temporary_password='';b.email='';return true;}
 if(ctx.state?.me?.user?.role!=='member'||ctx.state.view!=='gmail-submissions'){clearInputs(form);b.temporary_password='';b.email='';return true;}
 let body=null;
 const token=lifecycle,userId=ctx.state.me.user.id;submitting=token;
 try{
  const email=String(b.email||'').trim();
  if(!/^[^\s@]+@gmail\.com$/i.test(email))throw new Error('Chỉ nhận địa chỉ @gmail.com hợp lệ.');
  if(typeof b.temporary_password!=='string'||b.temporary_password.length<8||b.temporary_password.length>128)throw new Error('Mật khẩu tạm thời cần từ 8 đến 128 ký tự.');
  if(b.consent!=='1')throw new Error('Bạn cần xác nhận quyền sở hữu và đồng ý trước khi gửi.');
  body={email,temporary_password:b.temporary_password,consent:true};
  // api serializes JSON before its first await. Remove references after dispatch.
  const pending=ctx.api('/api/gmail-submissions','POST',body);
  clearInputs(form);body.temporary_password='';body.email='';b.temporary_password='';b.email='';
  const response=await pending;
  if(!current(ctx,token,'gmail-submissions',userId))return true;
  memberPage=1;await ctx.navigate('gmail-submissions');
  if(sameView(ctx,'gmail-submissions',userId))ctx.toast(response.message||'Đã gửi thông tin và đang chờ kiểm tra.');
 }catch(error){
  if(!current(ctx,token,'gmail-submissions',userId))return true;
  throw error;
 }finally{
  clearInputs(form);b.temporary_password='';b.email='';
  if(body){body.temporary_password='';body.email='';}
  if(submitting===token)submitting=null;
 }
 return true;
}
