// Opt-in Telegram card delivery. Never log tokens, codes or API URLs.
const cardCode=id=>'#'+String(id||'').replace(/-/g,'').slice(0,12).toUpperCase();
const BOT='TramCoLuaBot', WEBHOOK='https://nhiemvu.click/api/telegram/card-webhook';
const rnd=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const ready=e=>/^\d+:[A-Za-z0-9_-]{20,}$/.test(String(e.TELEGRAM_BOT_TOKEN||''));
async function secret(e){
 const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('tram-lua-webhook:'+e.TELEGRAM_BOT_TOKEN));
 return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
}
async function bot(e,method,body={}){
 try{
  if(!ready(e))throw Error();
  const r=await fetch('https://api.telegram.org/bot'+e.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
  const data=await r.json();if(!r.ok||!data.ok)throw Error();return data.result;
 }catch{throw Error('Không kết nối được Telegram.');}
}
async function enabled(e){
 if(!ready(e))return false;
 try{
  await e.DB.prepare('SELECT user_id FROM telegram_card_links LIMIT 1').first();
  const r=await e.DB.prepare("SELECT value FROM settings WHERE key='telegram_card_enabled'").first();
  return r?.value==='1';
 }catch{return false;}
}
export async function telegramMemberStatus(e,id){
 if(!await enabled(e))return {enabled:false};
 const r=await e.DB.prepare('SELECT chat_id,challenge,expires_at FROM telegram_card_links WHERE user_id=?').bind(id).first();
 return {enabled:true,linked:Boolean(r?.chat_id),account_hint:r?.chat_id?'…'+String(r.chat_id).slice(-4):null,pending:!r?.chat_id&&r?.expires_at>Date.now()&&/^[a-f0-9]{48}$/.test(r.challenge||'')?'https://t.me/'+BOT+'?start='+r.challenge:null};
}
export async function telegramAdminStatus(e){return {token_ready:ready(e),enabled:await enabled(e)};}
export async function telegramCardsAPI(req,e,H){
 const {auth,readBody,fail,json}=H,db=e.DB,p=new URL(req.url).pathname,m=req.method;
 if(p==='/api/telegram/card-webhook'){
  if(m!=='POST'||!ready(e)||req.headers.get('X-Telegram-Bot-Api-Secret-Token')!==await secret(e))return json({ok:false},403);
  if(!await enabled(e))return json({ok:true});
  const u=await readBody(req,65536),msg=u.message;
  if(msg?.chat?.type!=='private'||!Number.isSafeInteger(msg.chat.id)||msg.chat.id!==msg.from?.id)return json({ok:true});
  const chat=String(msg.chat.id),match=String(msg.text||'').match(/^\/start(?:@TramCoLuaBot)?(?: ([a-f0-9]{48}))?$/i);
  if(!match)return json({ok:true});
  let text='🌾 Trạm Có Lúa\nHãy mở mục Rút tiền trên website và bấm Liên kết Telegram để tạo liên kết mới.';
  if(match[1]){
   const now=Date.now(),challenge=match[1].toLowerCase();
   // Single conditional write; consume the bearer challenge and refuse existing chat ownership.
   const result=await db.prepare("UPDATE telegram_card_links SET chat_id=?,challenge=NULL,pending_chat_id=NULL,confirmation=NULL,expires_at=0,attempts=0 WHERE challenge=? AND chat_id IS NULL AND expires_at>? AND NOT EXISTS(SELECT 1 FROM telegram_card_links t WHERE t.chat_id=?)").bind(chat,challenge,now,chat).run();
   if(result.meta?.changes)text='🌾 Trạm Có Lúa\n✅ Liên kết Telegram thành công!\nBạn sẽ nhận thông báo rút tiền và mã thẻ cào tại đây. Hãy quay lại website để kiểm tra. Nếu liên kết nhầm, hãy hủy ngay trên website.';
   else text='🌾 Trạm Có Lúa\nLiên kết đã hết hạn, đã được sử dụng hoặc Telegram này đã liên kết tài khoản khác. Hãy quay lại website để kiểm tra.';
  }
  // A failed acknowledgement must not undo a successfully saved link.
  await bot(e,'sendMessage',{chat_id:chat,text,protect_content:true}).catch(()=>{});
  return json({ok:true});
 }
 if(p==='/api/admin/telegram/cards'){
  await auth(req,e,'admin');
  if(m==='GET')return json(await telegramAdminStatus(e));
  if(m!=='POST')fail(405,'Phương thức không hỗ trợ.');
  if(!ready(e))fail(409,'Chưa có TELEGRAM_BOT_TOKEN.');
  try{await db.prepare('SELECT user_id FROM telegram_card_links LIMIT 1').first();}catch{fail(409,'Cần chạy migration 0009_telegram_cards.sql trước.');}
  const info=await bot(e,'getMe');
  if(String(info?.username||'').toLowerCase()!==BOT.toLowerCase())fail(409,'Token không thuộc Bot Trạm Có Lúa.');
  await bot(e,'setWebhook',{url:WEBHOOK,secret_token:await secret(e),allowed_updates:['message']});
  await db.prepare("INSERT INTO settings(key,value) VALUES('telegram_card_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  return json({ok:true,message:'Đã kích hoạt Bot Telegram.'});
 }
 const me=await auth(req,e,'member');
 if(m==='GET')return json(await telegramMemberStatus(e,me.id));
 if(m!=='POST')fail(405,'Phương thức không hỗ trợ.');
 if(!await enabled(e))fail(409,'Telegram chưa được kích hoạt.');
 const b=await readBody(req);
 if(b.action==='start'){
  const r=await db.prepare("INSERT INTO telegram_card_links(user_id,challenge,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET challenge=excluded.challenge,expires_at=excluded.expires_at,pending_chat_id=NULL,confirmation=NULL,attempts=0 WHERE telegram_card_links.chat_id IS NULL").bind(me.id,rnd(24),Date.now()+600000).run();
  if(!r.meta?.changes)fail(409,'Tài khoản đã liên kết.');
  return json({ok:true,message:'Mở Bot và bấm Start để liên kết.',...(await telegramMemberStatus(e,me.id))});
 }
 if(b.action==='unlink'){
  await db.prepare('DELETE FROM telegram_card_links WHERE user_id=?').bind(me.id).run();
  return json({ok:true,message:'Đã hủy liên kết Telegram.'});
 }
 if(b.action==='confirm')fail(409,'Vui lòng tạo liên kết Telegram mới, không cần nhập mã.');
 fail(400,'Thao tác không hợp lệ.');
}
export async function sendCardTelegram(e,row,serial,pin){
 if(!await enabled(e))return 'not_linked';
 const link=await e.DB.prepare('SELECT chat_id FROM telegram_card_links WHERE user_id=? AND chat_id IS NOT NULL').bind(row.user_id).first();
 if(!link)return 'not_linked';
 let status='failed';
 try{
  await bot(e,'sendMessage',{chat_id:link.chat_id,text:'🌾 TRẠM CÓ LÚA\n✅ Đổi thẻ cào thành công!\nMã lệnh: '+cardCode(row.id)+'\nNhà mạng: '+row.carrier+'\nMệnh giá: '+Number(row.denomination_vnd).toLocaleString('vi-VN')+'đ\nMã thẻ: '+pin+'\nSerial: '+serial+'\nGiữ bí mật mã thẻ.',protect_content:true});status='sent';
 }catch{}
 try{await e.DB.prepare('INSERT INTO telegram_card_deliveries(redemption_id,status) VALUES(?,?) ON CONFLICT(redemption_id) DO NOTHING').bind(row.id,status).run();}catch{}
 return status;
}

// Send a single receipt after the request batch is committed; no financial side effects.
export async function sendCardRequestTelegram(e,userId,{ids,carrier,denomination,quantity,totalLua}){
 if(!await enabled(e))return 'not_linked';
 const link=await e.DB.prepare('SELECT chat_id FROM telegram_card_links WHERE user_id=? AND chat_id IS NOT NULL').bind(userId).first();
 if(!link)return 'not_linked';
 const money=n=>Number(n).toLocaleString('vi-VN');
 const codes=ids.map(cardCode).join('\n');
 try{
  await bot(e,'sendMessage',{chat_id:link.chat_id,text:'🌾 TRẠM CÓ LÚA\n📝 Đã tạo yêu cầu đổi thẻ cào\n\n'+(ids.length===1?'Mã lệnh: ':'Mã lệnh từng thẻ:\n')+codes+'\nNhà mạng: '+carrier+'\nMệnh giá: '+money(denomination)+'đ/thẻ\nSố lượng: '+quantity+' thẻ\nTổng Lúa đã giữ: '+money(totalLua)+' Lúa\n\n⏳ Trạng thái: Đang chờ duyệt',protect_content:true});
  return 'sent';
 }catch{return 'failed';}
}


// Only called after a successful financial state transition. No bank account,
// owner name, internal Admin notes, or secrets are sent to Telegram.
export async function sendWithdrawalTelegram(e,row,status){
 const labels={pending:'⏳ Đã tiếp nhận yêu cầu rút tiền – Chờ duyệt',approved:'✅ Đã duyệt – Chờ chuyển khoản',paid:'✅ Đã thanh toán',rejected:'❌ Yêu cầu bị từ chối – Đã hoàn Lúa và phí',invalid_account:'⚠️ Thông tin nhận tiền không đúng – Đã hoàn Lúa và phí',held:'⏸ Yêu cầu đang tạm giữ để đối soát',resume:'▶️ Đã bỏ tạm giữ – Tiếp tục xử lý'};
 if(!Object.hasOwn(labels,status))return 'failed';
 try{
  if(!await enabled(e))return 'not_linked';
  const link=await e.DB.prepare('SELECT chat_id FROM telegram_card_links WHERE user_id=? AND chat_id IS NOT NULL').bind(row.user_id).first();
  if(!link)return 'not_linked';
  await bot(e,'sendMessage',{chat_id:link.chat_id,text:'🌾 TRẠM CÓ LÚA\n🏦 Rút tiền ngân hàng\n\nMã lệnh: '+cardCode(row.id)+'\nSố tiền: '+Number(row.vnd_amount).toLocaleString('vi-VN')+'đ\n'+labels[status]+'\n\nXem chi tiết tại mục Rút tiền trên https://nhiemvu.click',protect_content:true,disable_web_page_preview:true});
  return 'sent';
 }catch{return 'failed';}
}
