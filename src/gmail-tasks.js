// Gmail proofs use the normal task/review ledger. No expiry or separate reception flow.
export const GMAIL_TASK_PREFIX='gmail_task:';
export const GMAIL_PROOF_PREFIX='GMAIL_PROOF_V1|';
const encoder=new TextEncoder();
const hex=buffer=>[...new Uint8Array(buffer)].map(n=>n.toString(16).padStart(2,'0')).join('');
const unhex=value=>{
 if(typeof value!=='string'||!value.length||value.length%2||!/^[0-9a-f]+$/i.test(value))throw new Error('Invalid proof');
 return Uint8Array.from(value.match(/../g),v=>parseInt(v,16));
};
const contextBytes=record=>encoder.encode(JSON.stringify(['gmail-task-proof','v1',record.id,record.user_id,record.task_id]));
async function taskKeys(env){
 if(typeof env.DEVICE_SALT!=='string'||env.DEVICE_SALT.length<24)throw new Error('Gmail task configuration unavailable');
 const material=await crypto.subtle.importKey('raw',encoder.encode(env.DEVICE_SALT),'HKDF',false,['deriveKey']);
 const derive=(purpose,algorithm,usage)=>crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('TramCoLua/GmailTasks/v1'),info:encoder.encode(purpose)},material,algorithm,false,usage);
 return {
  cipher:await derive('proof',{name:'AES-GCM',length:256},['encrypt','decrypt']),
  fingerprint:await derive('account-deduplication',{name:'HMAC',hash:'SHA-256',length:256},['sign'])
 };
}
function submittedAccount(body,fail){
 if(typeof body.gmail_email!=='string'||body.gmail_email.length>254)fail(400,'Nhập địa chỉ Gmail hợp lệ.');
 const email=body.gmail_email.trim().toLowerCase();
 if(!/^[a-z0-9]+(?:\.[a-z0-9]+)*@gmail\.com$/.test(email))fail(400,'Nhập địa chỉ @gmail.com hợp lệ, không dùng bí danh dấu cộng.');
 const name=email.slice(0,-10).replace(/\./g,'');
 if(name.length<6||name.length>30)fail(400,'Tên Gmail cần từ 6 đến 30 ký tự chữ hoặc số.');
 const password=body.gmail_password;
 if(typeof password!=='string'||password.length<8||password.length>128||/[\x00-\x1f\x7f]/.test(password))fail(400,'Mật khẩu Gmail cần từ 8 đến 128 ký tự.');
 if(body.gmail_consent!==true)fail(400,'Cần xác nhận quyền bàn giao tài khoản Gmail.');
 return {email,temporary_password:password,canonical:name+'@gmail.com'};
}
export async function gmailPairClaimKey(env,email,password){
 const account=submittedAccount({gmail_email:email,gmail_password:password,gmail_consent:true},(_status,message)=>{throw new Error(message);});
 const keys=await taskKeys(env);
 const digest=hex(await crypto.subtle.sign('HMAC',keys.fingerprint,encoder.encode(JSON.stringify(['gmail-pair-v1',account.canonical,account.temporary_password]))));
 return 'gmail_pair_claim:'+digest;
}
export async function prepareGmailProof(env,body,record,fail){
 const account=submittedAccount(body,fail);
 let keys;
 try{keys=await taskKeys(env);}catch{fail(503,'Chưa thể lưu nhiệm vụ Gmail. Vui lòng liên hệ Admin.');}
 const digest=hex(await crypto.subtle.sign('HMAC',keys.fingerprint,encoder.encode(account.canonical)));
 const pairDigest=hex(await crypto.subtle.sign('HMAC',keys.fingerprint,encoder.encode(JSON.stringify(['gmail-pair-v1',account.canonical,account.temporary_password]))));
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const payload=encoder.encode(JSON.stringify({email:account.email,temporary_password:account.temporary_password}));
 try{
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:contextBytes(record),tagLength:128},keys.cipher,payload);
  return {evidence:GMAIL_PROOF_PREFIX+hex(iv)+'|'+hex(sealed),claimKey:'gmail_pair_claim:'+pairDigest,legacyClaimKey:'gmail_account_claim:'+digest};
 }catch{fail(500,'Chưa thể lưu thông tin Gmail. Vui lòng thử lại.');}
}
export async function openGmailProof(env,evidence,record){
 if(typeof evidence!=='string'||!evidence.startsWith(GMAIL_PROOF_PREFIX))return null;
 try{
  const parts=evidence.slice(GMAIL_PROOF_PREFIX.length).split('|');
  if(parts.length!==2||parts[0].length!==24||parts[1].length>6000)throw new Error('Invalid proof');
  const keys=await taskKeys(env);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(parts[0]),additionalData:contextBytes(record),tagLength:128},keys.cipher,unhex(parts[1]));
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear));
  if(typeof value.email!=='string'||typeof value.temporary_password!=='string')throw new Error('Invalid proof');
  return {email:value.email,temporary_password:value.temporary_password};
 }catch{return null;}
}
export const isGmailProof=value=>typeof value==='string'&&value.startsWith(GMAIL_PROOF_PREFIX);
