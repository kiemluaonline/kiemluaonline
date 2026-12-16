// Isolated PubCrypto Link pilot. Private callback capability + provider signature.
// Old callback URL remains manual-only; fresh private capability authenticates automatic settlement.
// Provider MD5 does not bind status. Never expose the new URL to members or logs.
import {catalog,draftSelection,taskSummary} from './pubcrypto.js';
const ROOT='https://nhiemvu.click', ORIGIN='https://pub.cryptolinkforearn.com';
const ENABLED='pubcrypto_live_enabled', VERIFIED='pubcrypto_test_verified', AUTO_CONNECTED='pubcrypto_auto_connected';
const encoder=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
const read=async(env,k)=>(await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(k).first())?.value;
const put=(env,k,v)=>env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k,v);
const insert=(env,k,v)=>env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind(k,v);
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
const secrets=env=>['PUBCRYPTO_API_KEY','PUBCRYPTO_SITE_KEY','PUBCRYPTO_FORWARD_SECRET'].map(k=>String(env[k]||'').trim());
const validSecrets=ks=>ks[0].startsWith('pub_')&&ks[1].startsWith('site_')&&ks[2].length>0;
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;};
async function privateToken(ks,version='v1'){
 const k=await crypto.subtle.importKey('raw',encoder.encode(ks[0]),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',k,encoder.encode('tram-lua/pubcrypto/postback/'+version+'/'+ks[1])));
}
const unit=v=>typeof v==='string'&&v.normalize('NFC').trim().toLowerCase()==='lúa';
function amount(v){
 const s=String(v??'');
 if(!/^\d{1,8}(?:\.\d{1,8})?$/.test(s))return null;
 const n=Number(s);return Number.isSafeInteger(n)&&n>=0&&n<=10000000?n:null;
}
async function subject(env,user,test){
 const key='pubcrypto_user:'+(test?'test:':'live:')+user.id;
 let s=await read(env,key);
 if(!s){await insert(env,key,'pc_'+crypto.randomUUID().replace(/-/g,'')).run();s=await read(env,key);}
 if(!/^pc_[a-f0-9]{32}$/.test(s||''))throw Error('Invalid PubCrypto subject');
 return s;
}
async function budget(env,user,fail,at){
 const key='pubcrypto_budget:'+user.id;
 const r=await env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,json_object('n',1,'until',?)) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN CAST(json_extract(settings.value,'$.until') AS INTEGER)<=? THEN excluded.value ELSE json_set(settings.value,'$.n',CAST(json_extract(settings.value,'$.n') AS INTEGER)+1) END WHERE CAST(json_extract(settings.value,'$.until') AS INTEGER)<=? OR CAST(json_extract(settings.value,'$.n') AS INTEGER)<10").bind(key,at+60000,at,at).run();
 if(!r.meta?.changes)fail(429,'Bạn thao tác quá nhanh. Vui lòng thử lại sau.');
}
const isAvailable=t=>t?.available===true&&Number.isInteger(t.remaining_in_cycle)&&t.remaining_in_cycle>0&&Number(t.cooldown_remaining||0)===0;
function safeLink(raw){
 try{const u=new URL(raw);return u.origin===ORIGIN&&!u.username&&!u.password&&u.pathname==='/link-task/direct/'&&!u.search&&/^#token=owd_[A-Za-z0-9._~-]{8,4096}$/.test(u.hash)?u.href:'';}catch{return '';}
}
async function getLinks(env,ks,sub,fail,fetcher){
 let data;
 try{data=await catalog('/api/publisher/pubcrypto-links',{site_key:ks[1],sub_id:sub},ks[0],fetcher);}
 catch(e){fail(502,e.message);}
 if(data?.site?.site_key!==ks[1]||!Array.isArray(data.tasks)||!unit(data.currency_name))fail(502,'PubCrypto: ứng dụng, đơn vị Lúa hoặc dữ liệu nhiệm vụ không hợp lệ.');
 return data.tasks.slice(0,100);
}
const publicTask=(t,ks)=>{const s=taskSummary(t,ks);return {id:s.id,name:s.name,reward:amount(s.member_reward),available:isAvailable(t)&&Boolean(safeLink(t.link_dotask)),remaining:Number.isSafeInteger(t.remaining_in_cycle)&&t.remaining_in_cycle>=0?t.remaining_in_cycle:null,total:Number.isSafeInteger(t.total_max)&&t.total_max>0?t.total_max:null,used:Number.isSafeInteger(t.used_in_cycle)&&t.used_in_cycle>=0?t.used_in_cycle:null,cooldown:Number.isSafeInteger(t.cooldown_remaining)&&t.cooldown_remaining>=0?t.cooldown_remaining:0};};
// Shared read-only projection for statistics and Admin reviews.
export const PUBCRYPTO_REVIEW_SQL=`SELECT 'pubcrypto:'||substr(key,14) AS id,substr(key,14) AS trans_id,
 json_extract(value,'$.user') AS user_id,COALESCE(json_extract(value,'$.name'),'Link rút gọn') AS title,
 'pc-title:'||COALESCE(json_extract(value,'$.name'),'Link rút gọn') AS task_id,
 json_extract(value,'$.sub') AS sub, json_extract(value,'$.amount') AS reward,
 CASE json_extract(value,'$.status') WHEN 0 THEN 'pending' WHEN 1 THEN 'approved' WHEN 2 THEN 'rejected' END AS status,
 COALESCE(json_extract(value,'$.reported_status'),json_extract(value,'$.status')) AS reported_status,
 datetime(json_extract(value,'$.at')/1000,'unixepoch') AS created_at,
 CASE WHEN json_extract(value,'$.status')<>0 THEN datetime(COALESCE(json_extract(value,'$.reconciled_at'),json_extract(value,'$.updated_at'))/1000,'unixepoch') END AS reviewed_at
 FROM settings WHERE key>='pubcrypto_tx:' AND key<'pubcrypto_tx;' AND json_extract(value,'$.test')=0 AND json_extract(value,'$.status') IN (0,1,2)`;
// Read-only projection into the existing member history. No provider API or secrets
// needed, including when the integration is disabled. Never create completion/ledger rows.
export async function pubcryptoMemberHistory(env,userId){
 const {results}=await env.DB.prepare("SELECT key,value FROM settings WHERE key>='pubcrypto_tx:' AND key<'pubcrypto_tx;' AND json_extract(value,'$.test')=0 AND json_extract(value,'$.user')=? AND (json_extract(value,'$.status')=0 OR CAST(json_extract(value,'$.at') AS INTEGER)>=CAST(strftime('%s','now','-7 days') AS INTEGER)*1000) ORDER BY CAST(json_extract(value,'$.at') AS INTEGER) DESC,key DESC LIMIT 80").bind(userId).all();
 const stamp=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000?new Date(n).toISOString():null;
 return results.flatMap(r=>{
  const x=parse(r.value),created=stamp(x?.at);
  if(!x||x.user!==userId||x.test!==0||!created||amount(x.amount)!==x.amount||![0,1,2].includes(x.status))return [];
  return [{id:'pubcrypto:'+r.key.slice('pubcrypto_tx:'.length),title:String(x.name||'Link rút gọn').slice(0,160),category:'link',reward:x.amount,status:['pending','approved','rejected'][x.status],created_at:created,reviewed_at:x.status===0?null:stamp(x.reconciled_at??x.updated_at),evidence:'Đã gửi xác minh nhiệm vụ'}];
 });
}
export function mergeMemberTaskHistory(native,partner){
 const time=v=>Date.parse(String(v||'').replace(' ','T').replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/,'$1Z'))||0;
 return [...native,...partner].sort((a,b)=>time(b.created_at)-time(a.created_at)).slice(0,80);
}
export async function pubcryptoEnabled(env){
 const ks=secrets(env);
 if(!validSecrets(ks)||await read(env,ENABLED)!=='1')return false;
 return true;
}
export async function pubcryptoLive(req,env,{auth,readBody,fail,json,now=Date.now,fetcher=fetch,checkStart=async()=>{}}){
 const path=new URL(req.url).pathname,admin=path.startsWith('/api/admin/');
 const user=await auth(req,env,admin?'admin':'member'),ks=secrets(env);
 if(!validSecrets(ks))fail(409,'Chưa cấu hình đủ PubCrypto.');
 if(path==='/api/admin/pubcrypto/config'){
  const token=await privateToken(ks),autoToken=await privateToken(ks,'v2'),verified=await read(env,VERIFIED)===await hash(token);
  if(req.method==='GET')return json({enabled:await read(env,ENABLED)==='1',verified,auto_connected:await read(env,AUTO_CONNECTED)===await hash(autoToken),mode:'auto_postback',postback_url:ROOT+'/api/postback/pubcrypto/'+token,auto_postback_url:ROOT+'/api/postback/pubcrypto/v2/'+autoToken});
  if(req.method!=='POST')fail(405,'Phương thức không hỗ trợ.');
  const b=await readBody(req);
  if(!['0','1'].includes(b.enabled))fail(400,'Chọn bật hoặc tắt.');
  if(b.enabled==='1'&&(!(await draftSelection(env)).length||b.confirm!=='OPEN_PILOT'))fail(409,'Cần chọn nhiệm vụ và xác nhận mở thử nghiệm trước.');
  await put(env,ENABLED,b.enabled).run();
  return json({ok:true,enabled:b.enabled==='1'});
 }
 if(path==='/api/admin/pubcrypto/transactions'){
  if(req.method!=='GET')fail(405,'Phương thức không hỗ trợ.');
  const {results}=await env.DB.prepare("SELECT key,value FROM settings WHERE key>='pubcrypto_tx:' AND key<'pubcrypto_tx;' AND json_extract(value,'$.test')=0 ORDER BY CASE WHEN COALESCE(json_extract(value,'$.reported_status'),json_extract(value,'$.status'))<>json_extract(value,'$.status') THEN 0 ELSE 1 END,CAST(json_extract(value,'$.at') AS INTEGER) DESC LIMIT 100").bind().all();
  return json({transactions:results.map(r=>{const x=parse(r.value);return x?{id:r.key.slice('pubcrypto_tx:'.length),sub:x.sub,user:x.user,name:x.name,amount:x.amount,status:x.status,reported_status:x.reported_status??x.status,at:x.at}:null;}).filter(Boolean)});
 }
 if(path==='/api/admin/pubcrypto/reconcile'){
  if(req.method!=='POST')fail(405,'Phương thức không hỗ trợ.');
  const b=await readBody(req);
  if(typeof b.id!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(b.id)||![1,2].includes(b.status)||b.confirm!=='PROVIDER_DASHBOARD_VERIFIED')fail(400,'Cần xác nhận giao dịch trực tiếp bên PubCrypto.');
  const key='pubcrypto_tx:'+b.id,x=parse(await read(env,key));
  if(!x||x.test!==0||typeof x.user!=='string'||typeof x.sub!=='string'||amount(x.amount)!==x.amount)fail(404,'Không tìm thấy giao dịch.');
  if(x.status===b.status)return json({ok:true,status:x.status,duplicate:true});
  const reported=x.reported_status??x.status;
  const manualPending=b.manual_pending===true&&x.status===0&&reported===0;
  if(!manualPending&&(reported!==b.status||!(x.status===0||(x.status===1&&b.status===2))))fail(409,'Trạng thái đã thay đổi hoặc chưa đủ điều kiện đối soát.');
  const same="key=? AND json_extract(value,'$.sub')=? AND json_extract(value,'$.user')=? AND json_extract(value,'$.amount')=? AND json_extract(value,'$.test')=0 AND json_extract(value,'$.status')=? AND COALESCE(json_extract(value,'$.reported_status'),json_extract(value,'$.status'))=?";
  const args=[key,x.sub,x.user,x.amount,x.status,reported],writes=[];
  if(b.status===1&&x.amount>0)writes.push(env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,?,?,'Admin đối soát PubCrypto','pubcrypto_task',? FROM settings WHERE "+same+" ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind('pubcrypto-credit:'+b.id,x.user,x.amount,b.id,...args));
  if(b.status===2&&x.status===1&&x.amount>0)writes.push(env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,w.user_id,-w.amount,'Thu hồi thưởng PubCrypto đã đối soát','pubcrypto_chargeback',? FROM wallet_entries w WHERE w.id=? AND w.user_id=? AND w.amount=? AND EXISTS(SELECT 1 FROM settings WHERE "+same+") ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind('pubcrypto-chargeback:'+b.id,b.id,'pubcrypto-credit:'+b.id,x.user,x.amount,...args));
  const ledgerRequired=x.amount>0&&(b.status===1||x.status===1);
  const ledgerId=(b.status===1?'pubcrypto-credit:':'pubcrypto-chargeback:')+b.id;
  writes.push(env.DB.prepare("UPDATE settings SET value=json_set(value,'$.status',?,'$.reconciled_by',?,'$.reconciled_at',?) WHERE "+same+(ledgerRequired?" AND EXISTS(SELECT 1 FROM wallet_entries WHERE id=? AND user_id=? AND amount=?)":"")).bind(b.status,user.id,now(),...args,...(ledgerRequired?[ledgerId,x.user,b.status===1?x.amount:-x.amount]:[])));
  await env.DB.batch(writes);
  const final=parse(await read(env,key));
  if(final?.status!==b.status)fail(409,'Giao dịch đã thay đổi hoặc không thể ghi sổ; kiểm tra lại.');
  return json({ok:true,status:final.status});
 }
 const test=path==='/api/admin/pubcrypto/test';
 const start=test||path==='/api/pubcrypto/start';
 const enabled=test?false:await pubcryptoEnabled(env);
 if(start&&!test&&!enabled)fail(409,'PubCrypto chưa mở.');
 if(req.method!==(start?'POST':'GET'))fail(405,'Phương thức không hỗ trợ.');
 if(start&&!test)await checkStart(req,env,user);
 const selected=new Set(await draftSelection(env));
 const sub=await subject(env,user,test);
 await budget(env,user,fail,now());
 const tasks=enabled||test?await getLinks(env,ks,sub,fail,fetcher):[];
 if(!start){
  const visible=tasks.map(t=>publicTask(t,ks)).filter(t=>selected.has(t.id)&&t.name&&t.reward!==null);
  const {results}=await env.DB.prepare("SELECT value FROM settings WHERE key>='pubcrypto_tx:' AND key<'pubcrypto_tx;' AND json_extract(value,'$.sub')=? AND (json_extract(value,'$.status')=0 OR CAST(json_extract(value,'$.at') AS INTEGER)>=CAST(strftime('%s','now','-7 days') AS INTEGER)*1000) ORDER BY CAST(json_extract(value,'$.at') AS INTEGER) DESC LIMIT 30").bind(sub).all();
  return json({enabled,tasks:visible,history:results.map(r=>parse(r.value)).filter(Boolean).map(x=>({name:x.name,amount:x.amount,status:x.status,reported_status:x.reported_status??x.status,at:x.at}))});
 }
 const b=test?{}:await readBody(req),t=test?tasks.find(x=>amount(x?.member_reward)===0&&/\btest\b/i.test(x?.task_name||'')&&isAvailable(x)&&safeLink(x.link_dotask)):tasks.find(x=>String(x?.id)===b.id&&selected.has(b.id));
 const summary=t?publicTask(t,ks):null;
 if(!test&&summary?.remaining===0)fail(429,'Đã hết lượt.',{quota_scope:'partner_exhausted'});
 if(!test&&summary?.cooldown>0)fail(429,'Chưa đến thời gian làm lượt tiếp theo. Vui lòng đợi '+summary.cooldown+' giây.',{quota_scope:'partner_cooldown'});
 if(!summary||!summary.available||!summary.name||summary.reward===null)fail(409,test?'Chưa có nhiệm vụ Test 0 Lúa khả dụng.':'Nhiệm vụ không còn lượt hoặc chưa được mở.');
 if(!test&&b.expected_reward!==undefined&&b.expected_reward!==summary.reward)fail(409,'Mức thưởng đã thay đổi. Hãy hủy và tải lại danh sách nhiệm vụ trước khi bắt đầu.');
 if(!test&&!await pubcryptoEnabled(env))fail(409,'PubCrypto vừa được tắt.');
 // Record a subject only when a real person explicitly launches a validated provider link.
 const mapping=JSON.stringify({user:user.id,test});
 const ref='pubcrypto_subject:'+sub;
 await env.DB.batch([insert(env,ref,mapping),put(env,'pubcrypto_issued:'+sub+':'+summary.reward,JSON.stringify({at:now(),task:summary.id}))]);
 if(await read(env,ref)!==mapping)fail(409,'Mã thành viên không hợp lệ.');
 return json({ok:true,url:safeLink(t.link_dotask),test,reward:summary.reward,issued_at:now()});
}
async function boundedForm(req,fail){
 if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')fail(415,'Form required');
 const reader=req.body?.getReader();if(!reader)fail(400,'Missing form');
 let n=0,s='';const d=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>8192)fail(413,'Form too large');s+=d.decode(value,{stream:true});}s+=d.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const q=new URLSearchParams(s),out={};
 for(const k of ['subId','transId','reward_pb','reward_name','status','signature','offer_name']){
  if(q.getAll(k).length>1)fail(400,'Duplicate field');
  out[k]=q.get(k)||'';
 }
 return out;
}
export async function pubcryptoPostback(req,env,{fail,now=Date.now,md5=async s=>hex(await crypto.subtle.digest('MD5',encoder.encode(s)))}){
 const ks=secrets(env),u=new URL(req.url),automatic=u.pathname.startsWith('/api/postback/pubcrypto/v2/'),token=validSecrets(ks)?await privateToken(ks,automatic?'v2':'v1'):'';
 if(req.method!=='POST'||!token||u.search||!equal(u.pathname,'/api/postback/pubcrypto/'+(automatic?'v2/':'')+token))fail(403,'Invalid callback');
 const b=await boundedForm(req,fail),n=amount(b.reward_pb),status=Number(b.status);
 // PubCrypto's dashboard connectivity probe uses a synthetic test_member_1 ID
 // and TEST-<16 hex> transaction. A valid signed probe may be acknowledged on
 // the new v2 URL only; it is never mapped to a user, stored, or credited.
 const providerProbe=automatic&&b.subId==='test_member_1'&&/^TEST-[a-f0-9]{16}$/i.test(b.transId);
 if((!/^pc_[a-f0-9]{32}$/.test(b.subId)&&!providerProbe)||!/^[A-Za-z0-9_.:-]{1,128}$/.test(b.transId)||!['0','1','2'].includes(b.status)||n===null||!unit(b.reward_name)||!/^[a-f0-9]{32}$/i.test(b.signature))fail(400,'Invalid fields');
 if(!equal(await md5(b.subId+b.transId+b.reward_pb+ks[2]),b.signature.toLowerCase()))fail(403,'Invalid signature');
 // A signed provider connectivity probe proves reachability/signature only. Keep
 // it isolated from transaction storage, auto-connected state and the wallet.
 if(providerProbe)return new Response('ok',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
 const owner=parse(await read(env,'pubcrypto_subject:'+b.subId));
 if(!owner||typeof owner.user!=='string'||typeof owner.test!=='boolean'||(owner.test&&n!==0))fail(409,'Unknown subject');
 const key='pubcrypto_tx:'+b.transId,old=parse(await read(env,key));
 if(!old&&!await read(env,'pubcrypto_issued:'+b.subId+':'+n))fail(409,'Reward not issued');
 const who=owner.user,test=owner.test?1:0,at=now(),name=String(b.offer_name||'PubCrypto').slice(0,160);
 const record=JSON.stringify({sub:b.subId,user:who,amount:n,test,status:0,reported_status:0,name,at,updated_at:at});
 const same="key=? AND json_extract(value,'$.sub')=? AND json_extract(value,'$.user')=? AND json_extract(value,'$.amount')=? AND json_extract(value,'$.test')=?";
 const args=[key,b.subId,who,n,test],state="CAST(COALESCE(json_extract(value,'$.reported_status'),json_extract(value,'$.status')) AS INTEGER)";
 // The old capability may have been exposed. It is never authorized to mutate wallets.
 // New URL is a separate bearer capability derived from the server-only API key.
 // Test callbacks remain non-financial. No replay/backfill of old reported statuses.
 const writes=[insert(env,key,record)];
 if(!automatic||test){
  writes.push(env.DB.prepare("UPDATE settings SET value=json_set(value,'$.reported_status',?,'$.updated_at',?) WHERE "+same+" AND COALESCE(json_extract(value,'$.auto_verified'),0)=0 AND (("+state+"=0 AND ? IN (1,2)) OR ("+state+"=1 AND ?=2))").bind(status,at,...args,status,status));
 }else{
  const actual="CAST(json_extract(value,'$.status') AS INTEGER)";
  const eligible=same+" AND "+actual+"<=?";
  // A fresh authenticated callback supersedes any untrusted report from the old URL.
  // A delayed lower status cannot undo a final decision.
  writes.push(env.DB.prepare("UPDATE settings SET value=json_set(value,'$.reported_status',?,'$.updated_at',?,'$.auto_verified',1) WHERE "+eligible).bind(status,at,...args,status));
  const id=b.transId,credit='pubcrypto-credit:'+id,debit='pubcrypto-chargeback:'+id;
  const pending=same+" AND "+actual+"=0";
  const approved=same+" AND "+actual+"=1";
  if(status===1){
   if(n>0)writes.push(env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,?,?,'Thưởng nhiệm vụ PubCrypto','pubcrypto_task',? FROM settings WHERE "+pending+" ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(credit,who,n,id,...args));
   writes.push(env.DB.prepare("UPDATE settings SET value=json_set(value,'$.status',1,'$.reconciled_by','postback','$.reconciled_at',?) WHERE "+pending+(n>0?" AND EXISTS(SELECT 1 FROM wallet_entries WHERE id=? AND user_id=? AND amount=? AND reference_type='pubcrypto_task' AND reference_id=?)":"")).bind(at,...args,...(n>0?[credit,who,n,id]:[])));
  }
  if(status===2){
   if(n>0)writes.push(env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,w.user_id,-w.amount,'Thu hồi thưởng PubCrypto','pubcrypto_chargeback',? FROM wallet_entries w WHERE w.id=? AND w.user_id=? AND w.amount=? AND w.reference_type='pubcrypto_task' AND w.reference_id=? AND EXISTS(SELECT 1 FROM settings WHERE "+approved+") ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(debit,id,credit,who,n,id,...args));
   writes.push(env.DB.prepare("UPDATE settings SET value=json_set(value,'$.status',2,'$.reconciled_by','postback','$.reconciled_at',?) WHERE "+same+" AND ("+actual+"=0 OR ("+actual+"=1"+(n>0?" AND EXISTS(SELECT 1 FROM wallet_entries WHERE id=? AND user_id=? AND amount=? AND reference_type='pubcrypto_chargeback' AND reference_id=?)":"")+"))").bind(at,...args,...(n>0?[debit,who,-n,id]:[])));
  }
 }
 await env.DB.batch(writes);
 const final=parse(await read(env,key));
 if(!final||final.sub!==b.subId||final.user!==who||final.amount!==n||final.test!==test)fail(409,'Conflicting transaction');
 if(automatic&&!test&&final.status<status)fail(409,'Settlement incomplete');
 if(automatic)await put(env,AUTO_CONNECTED,await hash(token)).run();
 if(test&&!automatic&&status===1&&(final.reported_status??final.status)===1)await put(env,VERIFIED,await hash(token)).run();
 return new Response('ok',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
}
