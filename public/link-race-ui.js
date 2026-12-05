// Shared Admin binary controls. Hidden fallback preserves 0 on unchecked submit.
export function adminToggle(key,label,value,esc,onText='Bật',offText='Tắt',canEnable=true){
 const on=String(value)==='1';
 return `<label class="tl-admin-switch"><span class="tl-admin-switch-label">${esc(label)}</span><input type="hidden" name="${esc(key)}" value="0"><input type="checkbox" role="switch" name="${esc(key)}" value="1" ${on?'checked':''} ${!canEnable&&!on?'disabled':''}><span class="tl-switch-track" aria-hidden="true"></span><span class="tl-switch-state"><span class="tl-switch-on">${esc(onText)}</span><span class="tl-switch-off">${esc(offText)}</span></span></label>`;
}
const local=ms=>new Date(ms+25200000).toISOString().slice(0,16);
const date=ms=>new Date(ms).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour12:false});
const phases={scheduled:'Sắp bắt đầu',running:'Đang diễn ra',paused:'Đang tạm dừng',ended:'Đã kết thúc · Chờ trao thưởng',settled:'Đã trao thưởng',draft:'Bản nháp',off:'Chưa thiết lập'};
const medal=i=>['🥇','🥈','🥉'][i-1]||String(i).padStart(2,'0');
// Catalog rows are presentation only; future categories never imply an active contest.
export function memberRaceList(d,{esc}){
 const items=[];
 if(d.link?.enabled)items.push(['🔗','Đua Top Link',phases[d.link.phase]||'Chưa mở',true]);
 if(d.app)items.push(['📱','Đua Top App','Chưa mở',false]);
 if(d.shopping)items.push(['🛍️','Đua Top Mua Sắm','Chưa mở',false]);
 return '<section class="tl-race-list" aria-label="Đua Top">'+(items.length?items.map(([icon,name,status,active])=>{
  const body='<span class="tl-race-list-icon" aria-hidden="true">'+icon+'</span><strong>'+esc(name)+'</strong><small>'+esc(status)+'</small>'+(active?'<span aria-hidden="true">›</span>':'');
  return active?'<button type="button" class="card tl-race-list-row" data-go="race-link">'+body+'</button>':'<div class="card tl-race-list-row tl-race-list-closed">'+body+'</div>';
 }).join(''):'<p class="note">Chưa có sự kiện Đua Top.</p>')+'</section>';
}
export function adminRaceCatalog(d,{esc}){
 return '<details class="card admin-setting-group"><summary><span><strong>🏆 Danh sách Đua Top</strong><small>Hiển thị các loại chưa mở</small></span><span class="admin-setting-chevron" aria-hidden="true">⌄</span></summary><form data-form="race-catalog-save" class="admin-setting-fields">'+
 adminToggle('app','Hiển thị Đua Top App',d?.app===false?'0':'1',esc)+
 adminToggle('shopping','Hiển thị Đua Top Mua Sắm',d?.shopping===false?'0':'1',esc)+
 '<p class="note">Hai mục này chỉ hiển thị Chưa mở, không tính lượt hoặc trao thưởng. Đua Top Link quản lý ở mục riêng.</p><button class="btn" type="submit">Lưu danh sách Đua Top</button></form></details>';
}
export function memberRaceCard(d,{esc,fmt}){
 if(!d?.enabled)return '';
 const rows=Array.from({length:Math.max(d.rows.length,d.prizes.length)},(_,i)=>d.rows[i]||{rank:i+1,name:'Chưa có thành viên',n:0,prize:d.prizes[i]||0});
 const target=d.phase==='scheduled'?d.start:d.phase==='running'?d.end:0;
 return `<section class="card tl-race"><header class="tl-race-head"><div class="tl-race-heading"><h3>🏆 Đua Top Link</h3><strong>${esc(phases[d.phase]||'')}</strong></div><p>${esc(date(d.start))} – ${esc(date(d.end))} (giờ Việt Nam)</p>${target?`<div class="tl-race-clock" data-race-target="${target}"><small>${d.phase==='scheduled'?'Bắt đầu sau':'Thời gian còn lại'}</small><b data-race-clock>—</b></div>`:''}</header>
 <div class="tl-race-body">${d.phase==='paused'?'<p class="note">Đua Top đang tạm dừng. Nhiệm vụ gửi trong thời gian này không tính vào Đua Top; Lúa nhiệm vụ vẫn nhận bình thường.</p>':''}<h3 class="tl-race-list-title">Bảng xếp hạng</h3>
 ${rows.map(r=>`<div class="tl-race-row tl-race-place-${Number(r.rank)} ${r.self?'is-self':''}"><b class="tl-race-rank">${medal(r.rank)}</b><div class="tl-race-person"><strong>${esc(r.name)}${r.self?' <small class="tl-race-you">(Bạn)</small>':''}</strong><small>${fmt(r.n)} nhiệm vụ</small></div>${r.prize?`<b class="tl-race-prize">${fmt(r.prize)}đ</b>`:''}</div>`).join('')}
 ${d.mine?`<p class="note">Hạng của bạn: #${fmt(d.mine)}</p>`:''}<p class="note">Chỉ tính Link gửi trong kỳ và đã duyệt trước khi chốt. Đồng lượt: ai đạt số lượt sớm hơn xếp trên; trùng thời điểm dùng mã tài khoản. Tài khoản thử nghiệm đã loại trừ và tài khoản bị khóa không tính.</p>
 <button type="button" class="btn alt sm" data-go="race-link">Cập nhật bảng xếp hạng</button></div></section>`;
}
export function startRaceClock(root){
 const el=root.querySelector('[data-race-target]');if(!el)return;
 const target=Number(el.dataset.raceTarget),label=el.querySelector('[data-race-clock]');
 const tick=()=>{if(!el.isConnected)return false;const sec=Math.max(0,Math.ceil((target-Date.now())/1000));
 const parts=[Math.floor(sec/86400),Math.floor(sec/3600)%24,Math.floor(sec/60)%60,sec%60];
 label.textContent=parts.map(n=>String(n).padStart(2,'0')).join(' : ');return sec>0;};
 if(tick()){const timer=setInterval(()=>{if(!tick())clearInterval(timer);},1000);}
}
export function adminRaceCard(d,{esc,fmt}){
 const c=d.config,started=c?.published&&!c.settled&&d.now>=c.start,ended=started&&d.now>=c.end;
 const tomorrow=new Date(d.now+25200000+86400000).toISOString().slice(0,10)+'T00:00';
 const endDefault=new Date(d.now+25200000+8*86400000).toISOString().slice(0,10)+'T00:00';
 const start=c?local(c.start):tomorrow,end=c?local(c.end):endDefault;
 const field=(name,label,value,type='text')=>`<div class="field"><label for="race-${name}">${esc(label)}</label><input type="${type}" id="race-${name}" name="${name}" value="${esc(value)}" ${(ended||(started&&name==='start'))?'readonly':''} required></div>`;
 return `<details class="card admin-setting-group"><summary><span><strong>🏆 Đua Top Link</strong><small>${esc(phases[d.phase]||'Chưa thiết lập')} · ${c?.enabled?'Đang hiển thị':'Đang ẩn'}</small></span><span class="admin-setting-chevron" aria-hidden="true">⌄</span></summary>
 <form data-form="link-race-save" class="admin-setting-fields"><input type="hidden" name="version" value="${esc(d.version)}">
 ${adminToggle('enabled','Hiển thị Đua Top Link',c?.enabled?'1':'0',esc)}
 ${c?.settled?adminToggle('new_event','Tạo kỳ Đua Top mới','0',esc):''}
 ${field('start','Bắt đầu (giờ Việt Nam)',start,'datetime-local')}${field('end','Kết thúc (giờ Việt Nam)',end,'datetime-local')}
 ${field('prizes','Thưởng từng hạng (VNĐ, cách nhau bằng dấu phẩy)',(c?.prizes||[1500,1000,500]).join(','))}
 <p class="note">Ngân sách tối đa theo cấu hình đã lưu: ${fmt((c?.prizes||[1500,1000,500]).reduce((n,v)=>n+v,0))}đ. Chỉ Admin thấy tổng này.</p>
 <div class="field"><label for="race-excluded">Email tài khoản thử nghiệm (mỗi dòng một email)</label><textarea id="race-excluded" name="excluded" rows="3" ${started?'readonly':''}>${esc((c?.excluded||[]).join('\n'))}</textarea></div>
 <p class="note">${ended?'Kỳ đã kết thúc. Hãy chốt kết quả trước khi tạo kỳ mới.':started?'Kỳ đang diễn ra: chỉ được kéo dài thời gian hoặc tăng giải thưởng. Ngày bắt đầu và tài khoản loại trừ được giữ nguyên.':'Có thể chỉnh ngày, giải thưởng và tài khoản loại trừ trước khi kỳ bắt đầu. Nút tắt chỉ ẩn bảng.'}</p>
 <p class="note">Tỷ giá ${c?.published?'đã chốt':'hiện tại'}: ${fmt(c?.published?c.rate:d.rate)} Lúa / VNĐ. Thưởng cộng vào ví theo tỷ giá chốt khi công bố.</p>
 <p class="note">App, Gmail, mua sắm không tham gia bảng Link. Không thay đổi nhiệm vụ hoặc số dư hiện có.</p>
 <button type="submit" class="btn">Lưu cấu hình Đua Top</button></form>
 ${['running','paused'].includes(d.phase)?`<form data-form="link-race-pause" class="admin-setting-fields"><input type="hidden" name="version" value="${esc(d.version)}"><input type="hidden" name="pause_action" value="${d.phase==='paused'?'resume':'pause'}"><p class="note">Tạm dừng không đổi ngày kết thúc. Hồ sơ gửi trước khi tạm dừng vẫn được tính nếu duyệt hợp lệ.</p><button type="submit" class="btn alt">${d.phase==='paused'?'Tiếp tục Đua Top':'Tạm dừng Đua Top'}</button></form>`:''}
 ${c?.published&&!c.settled?`<form data-form="link-race-cancel" class="admin-setting-fields"><input type="hidden" name="version" value="${esc(d.version)}"><p class="note">Chỉ xóa kỳ thử nghiệm hoặc công bố nhầm chưa cam kết với thành viên. Kỳ bị xóa sẽ không trao thưởng; lịch sử nhiệm vụ và ví Lúa giữ nguyên.</p><button type="submit" class="btn danger">Xóa kỳ Đua Top</button></form>`:''}
 ${c?.published?`<div class="tl-race-admin-results"><h3>Kết quả ${d.phase==='settled'?'đã chốt':'hiện tại'}</h3>${d.rows.length?d.rows.map(r=>`<div class="tl-race-row"><b class="tl-race-rank">${medal(r.rank)}</b><div class="tl-race-person"><strong>${esc(r.name)}</strong><small>${esc(r.email)} · ${fmt(r.n)} nhiệm vụ</small></div>${r.prize?`<b class="tl-race-prize">${fmt(r.prize)}đ · ${fmt(r.prize_lua)} Lúa</b>`:''}</div>`).join(''):'<p class="note">Chưa có lượt đủ điều kiện.</p>'}
 ${d.phase==='ended'?`<form data-form="link-race-settle"><input type="hidden" name="version" value="${esc(d.version)}"><input type="hidden" name="preview" value="${esc(d.preview)}"><p class="note">Còn ${fmt(d.pending)} hồ sơ Link trong kỳ chờ duyệt. Xử lý hết trước khi chốt. Trao đúng một lần, không tự động chạy.</p><button class="btn" type="submit" ${d.pending?'disabled':''}>Chốt và trao thưởng</button></form>`:''}</div>`:''}</details>`;
}
