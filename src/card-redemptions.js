import {attachPayoutReferences,payoutReferences} from './payout-references.js';
import {telegramMemberStatus,telegramAdminStatus,sendCardTelegram,sendCardRequestTelegram,sendCardStatusTelegram} from './telegram-cards.js';
// Đổi Lúa lấy thẻ cào: chỉ Admin phát thẻ thực tế. Mã thẻ được mã hóa AES-GCM trong D1.
export const CARD_CARRIERS=Object.freeze(['Viettel','VinaPhone','MobiFone','Vietnamobile','Garena']);
export const CARD_DENOMINATIONS=Object.freeze([10000,20000,50000,100000,200000,500000]);
export const CARD_FREE_FROM_VND=25000;
const CARD_HOLD_PREFIX='[TL_CARD_HOLD] ';
const cardHeld=row=>['pending','approved'].includes(row.status)&&String(row.admin_note||'').startsWith(CARD_HOLD_PREFIX);
const presentCard=row=>cardHeld(row)?{...row,status:'held',admin_note:row.admin_note.slice(CARD_HOLD_PREFIX.length)}:row;
const validSecret=value=>/^[0-9a-f]{64}$/i.test(String(value||''));
const intValue=v=>String(v??'').trim()!==''&&/^\d+$/.test(String(v))?Number(v):NaN;
const bytesToHex=v=>[...v].map(n=>n.toString(16).padStart(2,'0')).join('');
const hexToBytes=s=>new Uint8Array(String(s).match(/.{2}/g).map(x=>parseInt(x,16)));
async function codeKey(secret){
 if(!validSecret(secret))throw Error('Chưa có khóa bảo mật mã thẻ.');
 return crypto.subtle.importKey('raw',hexToBytes(secret),'AES-GCM',false,['encrypt','decrypt']);
}
async function serialFingerprint(secret,carrier,serial){
 const key=await crypto.subtle.importKey('raw',hexToBytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const value=new TextEncoder().encode(carrier+':'+serial.toUpperCase());
 return bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC',key,value)));
}
async function encryptCard(secret,carrier,serial,pin){
 const key=await codeKey(secret),iv=crypto.getRandomValues(new Uint8Array(12));
 const payload=JSON.stringify({carrier,serial,pin});
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(payload));
 return bytesToHex(iv)+':'+bytesToHex(new Uint8Array(encrypted));
}
async function decryptCard(secret,encrypted){
 const [a,b]=String(encrypted).split(':');
 if(!a||!b||!/^[0-9a-f]{24}$/i.test(a)||!/^[0-9a-f]+$/i.test(b))throw Error('Dữ liệu mã thẻ không hợp lệ.');
 const key=await codeKey(secret);
 const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:hexToBytes(a)},key,hexToBytes(b));
 return JSON.parse(new TextDecoder().decode(decoded));
}
async function setting(db,key,fallback='0'){
 const row=await db.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
 return String(row?.value??fallback);
}
export async function cardRedemptionsAPI(req,env,H){
 const {auth,readBody,fail,json,id,str}=H;
 const p=new URL(req.url).pathname,m=req.method,db=env.DB;
 if(!(p==='/api/card-redemptions'||p==='/api/admin/card-redemptions'
   ||p==='/api/admin/card-redemptions/settings'
   ||/^\/api\/admin\/card-redemptions\/[0-9a-f-]{36}$/i.test(p)))return null;
 const isAdmin=p.startsWith('/api/admin/');
 const me=await auth(req,env,isAdmin?'admin':undefined);
 const [switchValue,rateValue,feeValue,freeValue]=await Promise.all([
   setting(db,'card_redemption_enabled'),setting(db,'lua_per_vnd'),setting(db,'card_fee_lua'),setting(db,'payout_free_from_vnd',String(CARD_FREE_FROM_VND))
 ]);
 const rate=intValue(rateValue),configuredFee=intValue(feeValue),secretReady=validSecret(env.CARD_VOUCHER_SECRET);
 const freeFrom=intValue(freeValue);
 const safeFee=Number.isSafeInteger(configuredFee)&&configuredFee>=0&&configuredFee<=10000000;
 const enabled=switchValue==='1'&&secretReady&&Number.isSafeInteger(rate)&&rate>0;
 // A code deploy may precede migration. Keep the old catalog usable until the D1 constraints are ready.
 const schema=await db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='card_redemptions'").first();
 const expanded=Boolean(schema?.sql?.includes("'Vietnamobile'")&&schema.sql.includes("'Garena'")&&/\b500000\b/.test(schema.sql));
 const carriers=expanded?CARD_CARRIERS:CARD_CARRIERS.slice(0,3);
 const denominations=expanded?CARD_DENOMINATIONS:CARD_DENOMINATIONS.slice(0,5);
 if(!isAdmin&&m==='GET'){
   const [rows,balance]=await Promise.all([
     db.prepare(`SELECT r.id,r.carrier,r.denomination_vnd,r.amount_lua,r.rate_snapshot,r.status,
       r.card_payload_encrypted,r.admin_note,r.created_at,r.reviewed_at,r.delivered_at,
       COALESCE((SELECT -e.amount-r.amount_lua FROM wallet_entries e
         WHERE e.user_id=r.user_id AND e.reference_type='card_redemption_hold'
         AND e.reference_id=r.id LIMIT 1),0) AS fee_lua
       FROM card_redemptions r WHERE r.user_id=? AND (r.status IN ('pending','approved') OR COALESCE(r.delivered_at,r.reviewed_at,r.created_at)>=datetime('now','-7 days')) ORDER BY r.created_at DESC LIMIT 100`).bind(me.id).all(),
     db.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM wallet_entries WHERE user_id=?').bind(me.id).first()
   ]);
   const telegram=await telegramMemberStatus(env,me.id).catch(()=>({enabled:false}));
   let sentCards=new Set();
   if(telegram.linked){
     try{
       const logs=await db.prepare(`SELECT d.redemption_id FROM telegram_card_deliveries d
         JOIN card_redemptions r ON r.id=d.redemption_id
         WHERE r.user_id=? AND d.status='sent'`).bind(me.id).all();
       sentCards=new Set(logs.results.map(r=>r.redemption_id));
     }catch{} // If delivery status cannot be verified, retain website access.
   }
   const items=[];
   for(const row of rows.results){
     const {card_payload_encrypted,rate_snapshot,...safe}=row;
     if(row.status==='delivered'&&card_payload_encrypted&&sentCards.has(row.id)){
       safe.telegram_delivered=true;
     }else if(row.status==='delivered'&&card_payload_encrypted){
       try{
         const details=await decryptCard(env.CARD_VOUCHER_SECRET,card_payload_encrypted);
         // Chỉ thành viên sở hữu đơn mới được nhận mã thẻ rõ ràng.
         safe.card_details={serial:details.serial,pin:details.pin};
       }catch{safe.delivery_error='Không mở được mã thẻ. Vui lòng liên hệ Admin.';}
     }
     // Only the explicit member-facing hold reason is newly disclosed; retain privacy of old Admin notes.
     const item=presentCard(safe);
     if(item.status!=='held')delete item.admin_note;
     items.push(item);
   }
   return json({enabled,rate:Number.isSafeInteger(rate)&&rate>0?rate:0,fee_lua:safeFee?configuredFee:0,free_from_vnd:freeFrom,
     denominations,carriers,catalog_expanded:expanded,
     balance:Number(balance?.balance||0),redemptions:await attachPayoutReferences(env,'card',items),telegram});
 }
 if(!isAdmin&&m==='POST'){
   if(!enabled)fail(403,'Admin chưa mở tính năng đổi thẻ cào hoặc chưa hoàn tất cấu hình.');
   const b=await readBody(req);
   const carrier=str(b.carrier,30),denomination=intValue(b.denomination_vnd);
   if(!carriers.includes(carrier)||!denominations.includes(denomination))
     fail(400,'Nhà mạng hoặc mệnh giá thẻ cào không hợp lệ.');
   const fee=denomination>=freeFrom?0:configuredFee;
   // Khách phải nhìn thấy đúng số phí trước khi máy chủ giữ Lúa.
   if((fee>0 || b.expected_fee_lua!==undefined) && Number(b.expected_fee_lua)!==fee)
     fail(409,'Phí đổi thẻ đã thay đổi. Vui lòng tải lại để xem phí mới trước khi xác nhận.');
   const cost=denomination*rate;
   if(!safeFee||!Number.isSafeInteger(cost)||cost<=0||!Number.isSafeInteger(cost+fee)||cost+fee>1000000000)
     fail(409,'Tỷ giá chưa phù hợp để đổi mệnh giá thẻ này.');
   const quantity=b.quantity===undefined?1:intValue(b.quantity);
   if(!Number.isSafeInteger(quantity)||quantity<1||quantity>5)fail(400,'Chỉ chọn từ 1 đến 5 thẻ mỗi lần.');
   const total=cost+fee,grandTotal=total*quantity;
   if(!Number.isSafeInteger(grandTotal)||grandTotal>1000000000)fail(400,'Tổng giá trị yêu cầu quá lớn.');
   const ids=Array.from({length:quantity},()=>id()),rid=ids[0];
   // The first insert checks the entire order balance. Every other insert depends on it.
   // One D1 transactional batch; each card keeps its own existing approval/refund/code.
   const inserts=ids.map((cardId,i)=>i===0?
     db.prepare(`INSERT INTO card_redemptions(id,user_id,carrier,denomination_vnd,amount_lua,rate_snapshot)
       SELECT ?,?,?,?,?,? WHERE
       (SELECT COALESCE(SUM(amount),0) FROM wallet_entries WHERE user_id=?)>=?`)
       .bind(cardId,me.id,carrier,denomination,cost,rate,me.id,grandTotal):
     db.prepare(`INSERT INTO card_redemptions(id,user_id,carrier,denomination_vnd,amount_lua,rate_snapshot)
       SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM card_redemptions WHERE id=? AND user_id=?)`)
       .bind(cardId,me.id,carrier,denomination,cost,rate,rid,me.id));
   const holds=ids.map(cardId=>db.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
       SELECT ?,?,-?,'Giữ Lúa đổi thẻ (bao gồm phí)','card_redemption_hold',?
       WHERE EXISTS(SELECT 1 FROM card_redemptions WHERE id=? AND user_id=?)`)
       .bind(id(),me.id,total,cardId,cardId,me.id));
   const results=await db.batch([...inserts,...holds]);
   if(results.some(r=>!r.meta?.changes))
     fail(400,'Số dư Lúa không đủ cho thẻ cào và phí xử lý hoặc yêu cầu chưa được lưu.');
   // Best effort, after the request and wallet hold have both been saved.
   const refs=await payoutReferences(env,'card',ids);
   const public_codes=ids.map(id=>refs.get(id));
   const telegram=await sendCardRequestTelegram(env,me.id,{ids,carrier,denomination,quantity,totalLua:grandTotal,public_codes}).catch(()=> 'failed');
   return json({ok:true,telegram,id:rid,ids,public_code:public_codes[0],public_codes,quantity,amount_lua:cost*quantity,fee_lua:fee*quantity,total_lua:grandTotal,
     message:'Đã gửi yêu cầu đổi thẻ. Tổng Lúa gồm giá thẻ và phí đã được giữ tạm, chờ Admin duyệt.'},201);
 }
 if(!isAdmin)fail(405,'Phương thức không hỗ trợ.');
 if(p==='/api/admin/card-redemptions'&&m==='GET'){
   const rows=await db.prepare(`SELECT r.id,r.user_id,r.carrier,r.denomination_vnd,
      r.amount_lua,r.status,r.admin_note,r.created_at,r.reviewed_at,r.delivered_at,
      COALESCE((SELECT -e.amount-r.amount_lua FROM wallet_entries e
        WHERE e.user_id=r.user_id AND e.reference_type='card_redemption_hold'
        AND e.reference_id=r.id LIMIT 1),0) AS fee_lua,
      u.name,u.email,u.status AS account_status,
      CASE WHEN length(r.card_payload_encrypted)>0 THEN 1 ELSE 0 END AS has_code
      FROM card_redemptions r JOIN users u ON u.id=r.user_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
      r.created_at DESC LIMIT 200`).all();
   let telegram_deliveries={};if(env.TELEGRAM_BOT_TOKEN){try{const logs=await db.prepare('SELECT redemption_id,status FROM telegram_card_deliveries ORDER BY created_at DESC LIMIT 500').all();telegram_deliveries=Object.fromEntries(logs.results.map(r=>[r.redemption_id,r.status]));}catch{}}
   return json({telegram:await telegramAdminStatus(env),telegram_deliveries,enabled:switchValue==='1',secret_ready:secretReady,
     rate:Number.isSafeInteger(rate)&&rate>0?rate:0,fee_lua:safeFee?configuredFee:0,free_from_vnd:freeFrom,redemptions:await attachPayoutReferences(env,'card',rows.results.map(presentCard)),
     denominations,carriers,catalog_expanded:expanded});
 }
 if(p==='/api/admin/card-redemptions/settings'&&m==='POST'){
   const b=await readBody(req),target=str(b.enabled,5);
   if(!['0','1'].includes(target))fail(400,'Chọn bật hoặc tắt tính năng đổi thẻ.');
   if(target==='1'&&(!secretReady||!Number.isSafeInteger(rate)||rate<=0))
     fail(409,'Cần đặt CARD_VOUCHER_SECRET (64 ký tự hex) và tỷ giá Lúa/VNĐ hợp lệ trước khi bật.');
   await db.prepare(`INSERT INTO settings(key,value) VALUES('card_redemption_enabled',?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(target).run();
   return json({ok:true,message:target==='1'?'Đã bật chức năng đổi thẻ cào.':'Đã tạm tắt nhận yêu cầu đổi thẻ mới.'});
 }
 const match=p.match(/^\/api\/admin\/card-redemptions\/([0-9a-f-]{36})$/i);
 if(match&&m==='POST'){
   const b=await readBody(req),action=str(b.action,20),rid=match[1];
   if(!['approved','delivered','rejected','held','resume'].includes(action))fail(400,'Trạng thái đổi thẻ không hợp lệ.');
   const row=await db.prepare(`SELECT r.*,u.status AS account_status FROM card_redemptions r
       JOIN users u ON u.id=r.user_id WHERE r.id=?`).bind(rid).first();
   if(!row)fail(404,'Không tìm thấy yêu cầu đổi thẻ.');
   if(!['pending','approved'].includes(row.status))fail(409,'Yêu cầu đã xử lý xong.');
   const previousNote=String(row.admin_note||''),held=cardHeld(row);
   if(action==='held'||action==='resume'){
     const note=str(b.note,240);
     if(action==='held'&&(held||!note))fail(409,'Cần lý do tạm giữ và yêu cầu chưa bị tạm giữ.');
     if(action==='resume'&&!held)fail(409,'Yêu cầu không ở trạng thái tạm giữ.');
     const nextNote=action==='held'?CARD_HOLD_PREFIX+note:'';
     const changed=await db.prepare("UPDATE card_redemptions SET admin_note=?,reviewed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=? AND COALESCE(admin_note,'')=?").bind(nextNote,rid,row.status,previousNote).run();
     if(!changed.meta?.changes)fail(409,'Yêu cầu đã thay đổi. Hãy tải lại.');
     return json({ok:true,telegram:await sendCardStatusTelegram(env,row,action),message:action==='held'?'Đã tạm giữ yêu cầu.':'Đã bỏ tạm giữ.'});
   }
   if(held&&['approved','delivered'].includes(action))fail(409,'Yêu cầu đang tạm giữ. Hãy bỏ tạm giữ trước.');
   if(action==='approved'){
     if(row.status!=='pending')fail(409,'Yêu cầu đã được duyệt.');
     if(row.account_status!=='active')fail(409,'Tài khoản đang tạm khóa, chưa thể duyệt.');
     const changed=await db.prepare(`UPDATE card_redemptions SET status='approved',
       reviewed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
       WHERE id=? AND status='pending' AND COALESCE(admin_note,'')=?`).bind(rid,previousNote).run();
     if(!changed.meta?.changes)fail(409,'Yêu cầu đã thay đổi. Hãy tải lại.');
     return json({ok:true,telegram:await sendCardStatusTelegram(env,row,'approved'),message:'Đã duyệt yêu cầu. Chỉ đánh dấu đã phát khi có mã thẻ thật.'});
   }
   if(action==='rejected'){
     const note=str(b.note,240);
     if(note.length<6)fail(400,'Cần nhập lý do từ chối (ít nhất 6 ký tự).');
     const results=await db.batch([
       db.prepare(`UPDATE card_redemptions SET status='rejected',admin_note=?,
         reviewed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND status IN ('pending','approved') AND COALESCE(admin_note,'')=?`).bind(note,rid,previousNote),
       db.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
         SELECT ?,?,(SELECT -held.amount FROM wallet_entries held WHERE held.user_id=? AND held.reference_type='card_redemption_hold' AND held.reference_id=? LIMIT 1),'Hoàn toàn bộ Lúa đổi thẻ và phí','card_redemption_refund',?
         WHERE EXISTS(SELECT 1 FROM card_redemptions WHERE id=? AND status='rejected')
         ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING`)
         .bind(id(),row.user_id,row.user_id,rid,rid,rid)
     ]);
     if(!results[0].meta?.changes||!results[1].meta?.changes)fail(409,'Yêu cầu đã thay đổi, vui lòng tải lại.');
     return json({ok:true,telegram:await sendCardStatusTelegram(env,row,'rejected'),message:'Đã từ chối đổi thẻ và hoàn Lúa đúng một lần.'});
   }
   if(row.status!=='approved')fail(409,'Cần duyệt trước khi phát thẻ.');
   if(row.account_status!=='active')fail(409,'Tài khoản tạm khóa, chưa thể phát thẻ.');
   if(!secretReady)fail(503,'Thiếu CARD_VOUCHER_SECRET, không thể phát mã thẻ an toàn.');
   const serial=str(b.serial,45).replace(/\s/g,''),pin=str(b.pin,45).replace(/\s/g,'');
   if(!/^[A-Za-z0-9]{6,40}$/.test(serial)||!/^[A-Za-z0-9]{8,40}$/.test(pin))
     fail(400,'Nhập đúng số seri (6–40 ký tự) và mã thẻ (8–40 ký tự), chỉ chữ hoặc số.');
   const fingerprint=await serialFingerprint(env.CARD_VOUCHER_SECRET,row.carrier,serial);
   const duplicate=await db.prepare('SELECT id FROM card_redemptions WHERE card_serial_fingerprint=?').bind(fingerprint).first();
   if(duplicate)fail(409,'Seri thẻ này đã được phát cho một yêu cầu khác. Không phát trùng thẻ.');
   const encrypted=await encryptCard(env.CARD_VOUCHER_SECRET,row.carrier,serial,pin);
   const result=await db.prepare(`UPDATE card_redemptions SET status='delivered',
     card_payload_encrypted=?,card_serial_fingerprint=?,delivered_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
     WHERE id=? AND status='approved' AND card_payload_encrypted='' AND COALESCE(admin_note,'')=?`).bind(encrypted,fingerprint,rid,previousNote).run();
   if(!result.meta?.changes)fail(409,'Yêu cầu đã thay đổi; mã thẻ chưa được ghi. Hãy tải lại.');
   const telegram=await sendCardTelegram(env,row,serial,pin).catch(()=> 'failed');
   return json({ok:true,telegram,message:'Đã phát thẻ! '+(telegram==='sent'?'Đã gửi Telegram.':telegram==='failed'?'Chưa xác nhận gửi Telegram; mã thẻ vẫn có trên website.':'Mã thẻ có trên website.')});
 }
 fail(405,'Phương thức không hỗ trợ.');
}
