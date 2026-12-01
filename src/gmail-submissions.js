// Keys are v1 only; changing secrets requires an explicit data/key migration.
const RETENTION_DAYS=7, PAGE_SIZE=20, MAX_ACTIVE=20;
const encoder=new TextEncoder();
const metadataColumns=`g.id,g.user_id,g.email_masked,g.status,g.created_at,g.received_at,
 g.credentials_expires_at,g.credentials_deleted_at,
 CASE WHEN g.credential_ciphertext IS NOT NULL AND g.credentials_expires_at>? THEN 1 ELSE 0 END AS credentials_available`;
const isId=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const toBase64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
function keyBytes(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(value))return null;
 try{
  const raw=atob(value);
  if(raw.length!==32||btoa(raw)!==value)return null;
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
 }catch{return null;}
}
const configured=env=>!!(keyBytes(env.GMAIL_CREDENTIAL_KEY)&&keyBytes(env.GMAIL_EMAIL_KEY)&&env.GMAIL_CREDENTIAL_KEY!==env.GMAIL_EMAIL_KEY);
const aad=row=>encoder.encode(JSON.stringify(['gmail-submission','v1',row.id,row.user_id]));
function emailValue(value,fail){
 if(typeof value!=='string'||value.length>254)fail(400,'Nhập địa chỉ Gmail hợp lệ, không dùng bí danh dấu cộng.');
 const email=value.trim().toLowerCase();
 if(!/^[a-z0-9]+(?:\.[a-z0-9]+)*@gmail\.com$/.test(email))fail(400,'Nhập địa chỉ Gmail hợp lệ, không dùng bí danh dấu cộng.');
 const local=email.slice(0,-10).replace(/\./g,'');
 if(local.length<6||local.length>30)fail(400,'Tên Gmail cần từ 6 đến 30 ký tự chữ hoặc số.');
 return {email,canonical:local+'@gmail.com',masked:local.slice(0,2)+'••••'+local.slice(-1)+'@gmail.com'};
}
function passwordValue(value,fail){
 if(typeof value!=='string'||value.length<8||value.length>128||/[\x00-\x1f\x7f]/.test(value))
  fail(400,'Mật khẩu tạm thời cần từ 8 đến 128 ký tự, không chứa ký tự điều khiển.');
 return value;
}
function bodyObject(value,fail){
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Dữ liệu gửi không hợp lệ.');
 return value;
}
function publicRow(row,admin=false){
 const result={id:row.id,email_masked:row.email_masked,status:row.status,created_at:row.created_at,
  received_at:row.received_at,credentials_expires_at:row.credentials_expires_at,
  credentials_deleted_at:row.credentials_deleted_at,credentials_available:!!row.credentials_available};
 if(admin)Object.assign(result,{submitter_id:row.user_id,submitter_username:row.submitter_username,submitter_email:row.submitter_email});
 return result;
}
async function keys(env,fail){
 const credential=keyBytes(env.GMAIL_CREDENTIAL_KEY),email=keyBytes(env.GMAIL_EMAIL_KEY);
 if(!configured(env))fail(503,'Chức năng Gmail chưa được cấu hình bảo mật.');
 return {
  credential:await crypto.subtle.importKey('raw',credential,{name:'AES-GCM'},false,['encrypt','decrypt']),
  email:await crypto.subtle.importKey('raw',email,{name:'HMAC',hash:'SHA-256'},false,['sign'])
 };
}
async function fingerprint(key,value){
 return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function gmailSubmissionsAPI(req,env,H){
 const {auth,json,id}=H;
 const knownErrors=new WeakSet();
 const fail=(status,message)=>{
  try { H.fail(status,message); }
  catch(error){knownErrors.add(error);throw error;}
  throw new Error('Gmail error adapter did not throw');
 };
 const readBody=async(request,limit)=>{
  try { return await H.readBody(request,limit); }
  catch(error){
   if(error?.status===400)fail(400,'Dữ liệu JSON không hợp lệ.');
   if(error?.status===413)fail(413,'Dữ liệu quá lớn.');
   throw error;
  }
 };
 const url=new URL(req.url),p=url.pathname,m=req.method;
 const admin=p==='/api/admin/gmail-submissions'||p.startsWith('/api/admin/gmail-submissions/');
 const member=p==='/api/gmail-submissions'||p.startsWith('/api/gmail-submissions/');
 if(!admin&&!member)return null;
 const me=await auth(req,env);
 if(me.role!==(admin?'admin':'member'))fail(403,admin?'Chỉ quản trị viên được dùng chức năng này.':'Chỉ thành viên được gửi Gmail.');
 try{
  const db=env.DB,at=new Date().toISOString(),base=admin?'/api/admin/gmail-submissions':'/api/gmail-submissions';
  if(p===base&&m==='GET'){
   const raw=url.searchParams.get('page')||'1',page=Number(raw);
   if(!/^[1-9]\d*$/.test(raw)||!Number.isSafeInteger(page)||page>1000000)fail(400,'Trang không hợp lệ.');
   const rows=await db.prepare(`SELECT ${metadataColumns}${admin?',u.name AS submitter_username,u.email AS submitter_email':''}
    FROM gmail_submissions g ${admin?'JOIN users u ON u.id=g.user_id':'WHERE g.user_id=?'}
    ORDER BY g.created_at DESC,g.id DESC LIMIT ? OFFSET ?`)
    .bind(at,...(admin?[]:[me.id]),PAGE_SIZE+1,(page-1)*PAGE_SIZE).all();
   const count=admin?null:await db.prepare(`SELECT COUNT(*) AS n FROM gmail_submissions
    WHERE user_id=? AND credential_ciphertext IS NOT NULL AND credentials_expires_at>?`).bind(me.id,at).first();
   return json({submissions:rows.results.slice(0,PAGE_SIZE).map(row=>publicRow(row,admin)),configured:configured(env),
    retention_days:RETENTION_DAYS,page,has_more:rows.results.length>PAGE_SIZE,
    ...(!admin?{max_active_submissions:MAX_ACTIVE,active_submissions:Number(count?.n||0)}:{})});
  }
  if(p===base&&m==='POST'&&!admin){
   const b=bodyObject(await readBody(req,4096),fail);
   const email=emailValue(b.email,fail),password=passwordValue(b.temporary_password,fail);
   if(b.consent!==true)fail(400,'Cần xác nhận bạn được phép bàn giao tài khoản mới này.');
   const key=await keys(env,fail),digest=await fingerprint(key.email,email.canonical);
   const existing=await db.prepare('SELECT id,user_id,status FROM gmail_submissions WHERE email_fingerprint=?').bind(digest).first();
   if(existing){
    if(existing.user_id!==me.id)fail(409,'Gmail này đã được gửi trước đó.');
    return json({id:existing.id,status:existing.status,message:'Gmail này đã được ghi nhận trước đó.'});
   }
   const record={id:id(),user_id:me.id},iv=crypto.getRandomValues(new Uint8Array(12));
   const ciphertext=toBase64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(record),tagLength:128},key.credential,
    encoder.encode(JSON.stringify({email:email.email,temporary_password:password}))));
   const expires=new Date(Date.parse(at)+RETENTION_DAYS*86400000).toISOString();
   const results=await db.batch([
    db.prepare(`INSERT INTO gmail_submissions
     (id,user_id,email_masked,email_fingerprint,consent_accepted_at,credential_ciphertext,credential_iv,created_at,credentials_expires_at)
     SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM gmail_submissions WHERE user_id=? AND credential_ciphertext IS NOT NULL AND credentials_expires_at>?)<?
     ON CONFLICT(email_fingerprint) DO NOTHING`)
     .bind(record.id,me.id,email.masked,digest,at,ciphertext,toBase64(iv),at,expires,me.id,at,MAX_ACTIVE),
    db.prepare(`INSERT INTO gmail_submission_events(id,submission_id,actor_user_id,action,created_at)
     SELECT ?,id,?,'submitted',? FROM gmail_submissions WHERE id=?`).bind(id(),me.id,at,record.id)
   ]);
   if(!results[0].meta?.changes){
    const duplicate=await db.prepare('SELECT id,user_id,status FROM gmail_submissions WHERE email_fingerprint=?').bind(digest).first();
    if(duplicate?.user_id===me.id)return json({id:duplicate.id,status:duplicate.status,message:'Gmail này đã được ghi nhận trước đó.'});
    if(duplicate)fail(409,'Gmail này đã được gửi trước đó.');
    fail(429,'Bạn đang giữ tối đa 20 thông tin đăng nhập còn hạn. Hãy xóa thông tin không còn cần thiết trước khi gửi thêm.');
   }
   return json({id:record.id,status:'pending',message:'Đã ghi nhận Gmail. Đang chờ Admin tiếp nhận.'},201);
  }
  const suffix=p.slice(base.length),match=/^\/([^/]+)\/(reveal|credentials)$/.exec(suffix);
  if(!match||!isId(match[1]))fail(404,'Không tìm thấy bản gửi Gmail.');
  const recordId=match[1],action=match[2];
  if(!((m==='DELETE'&&action==='credentials')||(admin&&m==='POST'&&action==='reveal')))fail(405,'Phương thức không hỗ trợ.');
  const row=await db.prepare(`SELECT id,user_id,status,credential_ciphertext,credential_iv,credential_key_version,
   credentials_expires_at,credentials_deleted_at FROM gmail_submissions WHERE id=?${admin?'':' AND user_id=?'}`)
   .bind(recordId,...(admin?[]:[me.id])).first();
  if(!row)fail(404,'Không tìm thấy bản gửi Gmail.');
  const body=bodyObject(await readBody(req,1024),fail);
  if(body.confirm!==true)fail(400,'Cần xác nhận thao tác với thông tin đăng nhập.');
  if(action==='credentials'){
   if(row.credential_ciphertext!==null)await db.batch([
    db.prepare(`INSERT INTO gmail_submission_events(id,submission_id,actor_user_id,action,created_at)
     SELECT ?,id,?,'credentials_deleted',? FROM gmail_submissions WHERE id=? AND credential_ciphertext IS NOT NULL`).bind(id(),me.id,at,recordId),
    db.prepare(`UPDATE gmail_submissions SET credential_ciphertext=NULL,credential_iv=NULL,credentials_deleted_at=?
     WHERE id=? AND credential_ciphertext IS NOT NULL`).bind(at,recordId)
   ]);
   return json({ok:true,message:'Đã xóa thông tin đăng nhập. Lịch sử gửi vẫn được giữ.'});
  }
  if(!row.credential_ciphertext||row.credentials_deleted_at||row.credentials_expires_at<=at)
   fail(410,'Thông tin đăng nhập đã bị xóa hoặc hết hạn lưu giữ.');
  const key=await keys(env,fail);
  let credentials;
  try{
   if(row.credential_key_version!=='v1')throw Error('Version');
   const iv=Uint8Array.from(atob(row.credential_iv),c=>c.charCodeAt(0));
   if(iv.length!==12)throw Error('IV');
   const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(row),tagLength:128},key.credential,
    Uint8Array.from(atob(row.credential_ciphertext),c=>c.charCodeAt(0)));
   const decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear));
   credentials={email:emailValue(decoded.email,fail).email,temporary_password:passwordValue(decoded.temporary_password,fail)};
  }catch{fail(500,'Không thể mở thông tin đăng nhập. Vui lòng kiểm tra cấu hình bảo mật.');}
  const revealedAt=new Date().toISOString();
  const results=await db.batch([
   db.prepare(`UPDATE gmail_submissions SET status='received',received_at=COALESCE(received_at,?),received_by=COALESCE(received_by,?)
    WHERE id=? AND credential_ciphertext=? AND credential_iv=? AND credentials_deleted_at IS NULL AND credentials_expires_at>? AND credentials_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
    .bind(revealedAt,me.id,recordId,row.credential_ciphertext,row.credential_iv,revealedAt),
   db.prepare(`INSERT INTO gmail_submission_events(id,submission_id,actor_user_id,action,created_at)
    SELECT ?,id,?,'revealed',? FROM gmail_submissions WHERE id=? AND credential_ciphertext=? AND credential_iv=?
    AND credentials_deleted_at IS NULL AND credentials_expires_at>? AND credentials_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(id(),me.id,revealedAt,recordId,row.credential_ciphertext,row.credential_iv,revealedAt)
  ]);
  if(!results[0].meta?.changes||!results[1].meta?.changes)fail(410,'Thông tin đăng nhập đã thay đổi. Vui lòng tải lại.');
  return json({...credentials,status:'received'});
 }catch(error){
  // Do not let driver/crypto errors containing request values reach the global logger.
  if(error&&knownErrors.has(error))throw error;
  fail(500,'Không thể xử lý bản gửi Gmail. Vui lòng thử lại sau.');
 }
}
export async function cleanupGmailSubmissions(env){
 const at=new Date().toISOString();
 try{
  const results=await env.DB.batch([
   env.DB.prepare(`INSERT INTO gmail_submission_events(id,submission_id,actor_user_id,action,created_at)
    SELECT lower(hex(randomblob(16))),id,NULL,'credentials_expired',? FROM gmail_submissions
    WHERE credential_ciphertext IS NOT NULL AND credentials_expires_at<=?`).bind(at,at),
   env.DB.prepare(`UPDATE gmail_submissions SET credential_ciphertext=NULL,credential_iv=NULL,credentials_deleted_at=?
    WHERE credential_ciphertext IS NOT NULL AND credentials_expires_at<=?`).bind(at,at)
  ]);
  return {deleted:Number(results[1].meta?.changes||0)};
 }catch{throw new Error('Không thể dọn thông tin đăng nhập Gmail hết hạn.');}
}
