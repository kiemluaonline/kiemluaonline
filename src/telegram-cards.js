// Opt-in Telegram card delivery. Never log tokens, codes or API URLs.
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
 return {enabled:true,linked:Boolean(r?.chat_id),pending:!r?.chat_id&&r?.expires_at>Date.now()&&r.challenge?'https://t.me/'+BOT+'?start='+r.challenge:null};
}
export async function telegramAdminStatus(e){return {token_ready:ready(e),enabled:await enabled(e)};}
export async function telegramCardsAPI(req,e,H){
 const {auth,readBody,fail,json}=H,db=e.DB,p=new URL(req.url).pathname,m=req.method;
 if(p==='/api/telegram/card-webhook'){
  if(m!=='POST'||!ready(e)||req.headers.get('X-Telegram-Bot-Api-Secret-Token')!==await secret(e))return json({ok:false},403);
  if(!await enabled(e))return json({ok:true});
  const u=await readBody(req,65536),msg=u.message;
  if(msg?.chat?.type!=='private'||!Number.isSafeInteger(msg.chat.id)||msg.chat.id!==msg.from?.id)return json({ok:true});
  const chat=String(msg.chat.id),match=String(msg.text||'').match(/^\/start(?:@TramCoLuaBot)? ([a-f0-9]{32})$/i);
  if(!match)return json({ok:true});
  const challenge=match[1].toLowerCase(),now=Date.now();
  await db.prepare("UPDATE telegram_card_links SET pending_chat_id=?,confirmation=? WHERE challenge=? AND chat_id IS NULL AND pending_chat_id IS NULL AND expires_at>? AND attempts<5 AND NOT EXISTS(SELECT 1 FROM telegram_card_links WHERE chat_id=?)").bind(chat,rnd(6).toUpperCase(),challenge,now,chat).run();
  const r=await db.prepare("SELECT confirmation FROM telegram_card_links WHERE challenge=? AND pending_chat_id=? AND chat_id IS NULL AND expires_at>? AND attempts<5").bind(challenge,chat,now).first();
  if(r?.confirmation)await bot(e,'sendMessage',{chat_id:chat,text:'🌾 Trạm Có Lúa\nMã xác nhận: '+r.confirmation+'\nQuay lại website nhập mã trong 10 phút. Không chia sẻ mã.',protect_content:true});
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
  const r=await db.prepare("INSERT INTO telegram_card_links(user_id,challenge,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET challenge=excluded.challenge,expires_at=excluded.expires_at,pending_chat_id=NULL,confirmation=NULL,attempts=0 WHERE telegram_card_links.chat_id IS NULL").bind(me.id,rnd(16),Date.now()+600000).run();
  if(!r.meta?.changes)fail(409,'Tài khoản đã liên kết.');
  return json({ok:true,message:'Mở Bot và lấy mã xác nhận.'});
 }
 if(b.action==='unlink'){
  await db.prepare('DELETE FROM telegram_card_links WHERE user_id=?').bind(me.id).run();
  return json({ok:true,message:'Đã hủy liên kết Telegram.'});
 }
 if(b.action==='confirm'){
  const code=String(b.code||'').trim().toUpperCase(),now=Date.now();
  if(!/^[A-F0-9]{12}$/.test(code))fail(400,'Nhập mã xác nhận 12 ký tự.');
  const r=await db.prepare("UPDATE telegram_card_links SET chat_id=pending_chat_id,pending_chat_id=NULL,challenge=NULL,confirmation=NULL,expires_at=0,attempts=0 WHERE user_id=? AND chat_id IS NULL AND pending_chat_id IS NOT NULL AND confirmation=? AND expires_at>? AND attempts<5 AND NOT EXISTS(SELECT 1 FROM telegram_card_links t WHERE t.chat_id=telegram_card_links.pending_chat_id)").bind(me.id,code,now).run();
  if(!r.meta?.changes){await db.prepare("UPDATE telegram_card_links SET attempts=attempts+1 WHERE user_id=? AND chat_id IS NULL AND expires_at>? AND attempts<5").bind(me.id,now).run();fail(409,'Mã sai, hết hạn hoặc Telegram đã liên kết tài khoản khác.');}
  return json({ok:true,message:'Đã liên kết Telegram.'});
 }
 fail(400,'Thao tác không hợp lệ.');
}
export async function sendCardTelegram(e,row,serial,pin){
 if(!await enabled(e))return 'not_linked';
 const link=await e.DB.prepare('SELECT chat_id FROM telegram_card_links WHERE user_id=? AND chat_id IS NOT NULL').bind(row.user_id).first();
 if(!link)return 'not_linked';
 let status='failed';
 try{
  await bot(e,'sendMessage',{chat_id:link.chat_id,text:'🌾 TRẠM CÓ LÚA\n✅ Đổi thẻ cào thành công!\nNhà mạng: '+row.carrier+'\nMệnh giá: '+Number(row.denomination_vnd).toLocaleString('vi-VN')+'đ\nMã thẻ: '+pin+'\nSerial: '+serial+'\nGiữ bí mật mã thẻ. Thẻ vẫn có trên website.',protect_content:true});status='sent';
 }catch{}
 try{await e.DB.prepare('INSERT INTO telegram_card_deliveries(redemption_id,status) VALUES(?,?) ON CONFLICT(redemption_id) DO NOTHING').bind(row.id,status).run();}catch{}
 return status;
}
