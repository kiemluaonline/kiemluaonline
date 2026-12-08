// Isolated Link race. No migration, no changes to task approval or quota.
import {PUBCRYPTO_REVIEW_SQL} from './pubcrypto-live.js';
const KEY='link_race_current';
const CATALOG_KEY='race_catalog_visibility';
async function readCatalog(env){
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(CATALOG_KEY).first();
 const saved=row?JSON.parse(row.value):{};
 return {app:saved.app!==false,shopping:saved.shopping!==false};
}
const read=(env)=>env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(KEY).first();
const utc=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
const local=ms=>new Date(ms+25200000).toISOString().slice(0,16);
const publicName=name=>{const v=String(name||'').trim();return !v||v.includes('@')?'Thành viên':v;};
// Mask on the server, never send original winner names in member history.
const maskedName=name=>{
 const v=publicName(name);
 if(v==='Thành viên')return v;
 return v.split(/\s+/u).filter(Boolean).map(word=>Array.from(word)[0]+'***').join(' ');
};
function dateVN(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
 const ms=Date.parse(value+':00+07:00');
 return Number.isFinite(ms)&&local(ms)===value?ms:NaN;
}
const paused=c=>Boolean(c?.pauses?.some(p=>p.end===null));
function phase(c,now){
 if(!c)return 'off';
 if(c.settled)return 'settled';
 if(!c.published)return 'draft';
 return now<c.start?'scheduled':now>=c.end?'ended':paused(c)?'paused':'running';
}
function parseConfig(b,old,now,fail,id,rate){
 if(!['0','1'].includes(String(b.enabled)))fail(400,'Chọn trạng thái bật/tắt.');
 const enabled=String(b.enabled)==='1';
 // Visibility-only updates keep the same event and exchange rate.
 const published=old?.published&&!old.settled;
 const editing=['start','end','prizes','excluded'].some(k=>Object.hasOwn(b,k));
 if(published&&!editing)return {...old,enabled};
 const start=Object.hasOwn(b,'start')?dateVN(b.start):old?.start;
 const end=Object.hasOwn(b,'end')?dateVN(b.end):old?.end;
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>31*86400000)
  fail(400,'Chọn kỳ Đua Top hợp lệ, tối đa 31 ngày (giờ Việt Nam).');
 if((enabled||published)&&(!published||now<old.start)&&start<=now)fail(400,'Thời gian bắt đầu phải ở tương lai khi công bố.');
 const prizes=String(b.prizes??old?.prizes?.join(',')??'').split(',').map(s=>s.trim());
 if(!prizes.length||prizes.length>10||prizes.some(s=>!/^\d+$/.test(s)||Number(s)<1||Number(s)>1000000))
  fail(400,'Nhập 1–10 mức thưởng VNĐ nguyên dương, cách nhau bằng dấu phẩy.');
 const amounts=prizes.map(Number);
 const awardRate=published?old.rate:rate;
 if((enabled||published)&&(!Number.isSafeInteger(awardRate)||awardRate<1||amounts.some(n=>n*awardRate>10000000)))fail(400,'Cần tỷ giá hợp lệ; mỗi giải không vượt 10 triệu Lúa.');
 if(amounts.some((n,i)=>i>0&&n>amounts[i-1]))fail(400,'Mức thưởng phải giảm dần theo thứ hạng.');
 const excluded=[...new Set(String(b.excluded??old?.excluded?.join('\n')??'').split(/[\s,;]+/).filter(Boolean).map(s=>s.toLowerCase()))];
 if(excluded.length>100||excluded.some(s=>s.length>254||!s.includes('@')))fail(400,'Nhập tối đa 100 email tài khoản thử nghiệm.');
 if(published){
  const sameExcluded=JSON.stringify([...excluded].sort())===JSON.stringify([...old.excluded].sort());
  const samePrizes=JSON.stringify(amounts)===JSON.stringify(old.prizes);
  if(now>=old.end){
   if(start!==old.start||end!==old.end||!sameExcluded||!samePrizes)fail(409,'Kỳ đã kết thúc. Hãy chốt kết quả trước khi tạo kỳ mới.');
  }else if(now>=old.start){
   if(start!==old.start||!sameExcluded||end<old.end||old.prizes.some((amount,i)=>(amounts[i]||0)<amount))fail(409,'Kỳ đang diễn ra: chỉ được kéo dài thời gian hoặc tăng giải thưởng.');
  }
  return {...old,enabled,start,end,prizes:amounts,excluded,rate:awardRate};
 }
 return {id:id(),enabled,published:enabled,start,end,prizes:amounts,rate,excluded};
}
// A submission belongs to its Vietnamese-time event even if reconciliation is delayed.
// Both sources are read-only, and reference types keep their transaction IDs separate.
// PubCrypto projection excludes provider test transactions and includes original receipt time.
const eligibleFrom=`FROM (
 SELECT c.id AS reference_id,c.user_id,c.created_at,c.status,c.reward,'task' AS reference_type
 FROM task_completions c JOIN tasks t ON t.id=c.task_id AND t.category='link'
 UNION ALL
 SELECT p.trans_id,p.user_id,p.created_at,p.status,p.reward,'pubcrypto_task'
 FROM (${PUBCRYPTO_REVIEW_SQL}) p
 ) c JOIN users u ON u.id=c.user_id AND u.role='member' AND u.status='active'`;
const eligibleWhere=`c.created_at>=? AND c.created_at<?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE e.value=lower(u.email))
 AND NOT EXISTS(SELECT 1 FROM json_each(?) p
  WHERE c.created_at>=json_extract(p.value,'$.start')
   AND (json_extract(p.value,'$.end') IS NULL OR c.created_at<json_extract(p.value,'$.end')))`;
const args=c=>[utc(c.start),utc(c.end),JSON.stringify(c.excluded),JSON.stringify(c.pauses||[])];
const rankSQL=`WITH scores AS (
 SELECT u.id AS user_id,u.name,u.email,COUNT(*) AS n,MAX(w.created_at) AS last_at
 ${eligibleFrom}
 JOIN wallet_entries w ON w.user_id=c.user_id AND w.reference_type=c.reference_type AND w.reference_id=c.reference_id AND w.amount>0
 WHERE ${eligibleWhere} AND c.status='approved'
 AND (c.reference_type='task' OR (w.amount=c.reward AND NOT EXISTS(
  SELECT 1 FROM wallet_entries reversal WHERE reversal.user_id=c.user_id
  AND reversal.reference_type='pubcrypto_chargeback' AND reversal.reference_id=c.reference_id)))
 GROUP BY u.id,u.name,u.email
 ), ranks AS (
 SELECT *,ROW_NUMBER() OVER(ORDER BY n DESC,last_at ASC,user_id ASC) AS rank FROM scores
 )`;
const pendingSQL=`SELECT COUNT(*) AS n ${eligibleFrom} WHERE ${eligibleWhere} AND c.status='pending'`;
async function pending(env,c){
 if(!c?.published||c.settled)return 0;
 return Number((await env.DB.prepare(pendingSQL).bind(...args(c)).first()).n);
}
async function rankings(env,c,viewer=''){
 if(!c.published)return [];
 if(c.settled)return c.rows||[];
 const result=await env.DB.prepare(rankSQL+' SELECT * FROM ranks WHERE rank<=10 OR user_id=? ORDER BY rank')
 .bind(...args(c),viewer).all();
 return result.results.map(r=>({...r,prize:c.prizes[r.rank-1]||0,prize_lua:(c.prizes[r.rank-1]||0)*c.rate}));
}
const preview=rows=>JSON.stringify(rows.filter(r=>r.prize>0).map(r=>[r.user_id,r.n,r.prize,r.prize_lua]));
const publicRows=(rows,viewer,mask=false)=>rows.filter(r=>r.rank<=10).map(r=>({rank:r.rank,name:mask&&r.prize>0?maskedName(r.name):publicName(r.name),n:r.n,prize:r.prize,self:r.user_id===viewer}));
// Read only the ten most recent finalized snapshots, not live task or wallet data.
async function paidHistory(env,viewer,admin=false){
 const {results}=await env.DB.prepare(`SELECT value FROM settings
  WHERE key>=? AND key<? AND json_extract(value,'$.settled')=1
  ORDER BY CAST(json_extract(value,'$.end') AS INTEGER) DESC,key DESC LIMIT 10`)
  .bind('link_race_paid:','link_race_paid;').all();
 return results.map(({value})=>{
  const c=JSON.parse(value),winners=(c.rows||[]).filter(r=>r.prize>0);
  return {start:c.start,end:c.end,settled_at:c.settled_at??null,rows:admin?winners:publicRows(winners,viewer,true)};
 });
}
function memberView(c,rows,viewer,now,history){
 const show=c?.enabled&&c.published;
 if(!show)return {enabled:false};
 return {enabled:true,phase:phase(c,now),start:c.start,end:c.end,prizes:c.prizes,
  rows:publicRows(rows,viewer,Boolean(c.settled)),history,
  mine:rows.find(r=>r.user_id===viewer)?.rank||null};
}
export async function linkRaceAPI(req,env,{auth,readBody,fail,json,id,now}){
 const url=new URL(req.url),p=url.pathname,m=req.method;
 const isAdmin=p==='/api/admin/link-race'||p==='/api/admin/link-race/settle';
 if(!isAdmin&&p!=='/api/link-race')return null;
 const user=await auth(req,env,isAdmin?'admin':null),at=now();
 const row=await read(env),old=row?JSON.parse(row.value):null;
 if(url.searchParams.get('catalog')==='1'){
  if(!isAdmin&&m==='GET')return json({...(await readCatalog(env)),link:{enabled:!!(old?.enabled&&old.published),phase:old?.enabled?phase(old,at):'off'}});
  if(isAdmin&&p==='/api/admin/link-race'&&m==='PUT'){
   const b=await readBody(req,90000);
   if(!['0','1'].includes(String(b.app))||!['0','1'].includes(String(b.shopping)))fail(400,'Chọn trạng thái hiển thị từng loại Đua Top.');
   const value=JSON.stringify({app:String(b.app)==='1',shopping:String(b.shopping)==='1'});
   await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(CATALOG_KEY,value).run();
   return json({ok:true});
  }
  fail(405,'Phương thức không hỗ trợ.');
 }
 if(!isAdmin){
  if(m!=='GET')fail(405,'Phương thức không hỗ trợ.');
  return json(memberView(old,old?.enabled?await rankings(env,old,user.id):[],user.id,at,old?.enabled&&old.published?await paidHistory(env,user.id):[]));
 }
 const rate=Number((await env.DB.prepare("SELECT value FROM settings WHERE key='lua_per_vnd'").first())?.value||0);
 if(m==='GET'&&p==='/api/admin/link-race'){
  const rows=old?await rankings(env,old):[];
  return json({config:old,catalog:await readCatalog(env),phase:phase(old,at),rows,history:await paidHistory(env,user.id,true),pending:await pending(env,old),preview:preview(rows),version:row?.value||'',now:at,rate});
 }
 if(m==='PUT'&&p==='/api/admin/link-race'){
  const b=await readBody(req,90000);
  if(String(b.version??'')!==(row?.value||''))fail(409,'Cấu hình đã thay đổi. Tải lại trang.');
  // Explicit cancellation of a mistakenly published/unpaid event; never reverse wallets.
  if(b.cancel_event==='1'){
   if(!old?.published||old.settled||b.confirm_cancel!=='1')fail(409,'Chỉ xóa kỳ chưa trao thưởng sau khi xác nhận.');
   const archive=JSON.stringify({...old,enabled:false,cancelled:true,cancelled_at:at,cancelled_by:user.id});
   const result=await env.DB.batch([
    env.DB.prepare('INSERT INTO settings(key,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)').bind('link_race_cancelled:'+old.id,archive,KEY,row.value),
    env.DB.prepare('DELETE FROM settings WHERE key=? AND value=?').bind(KEY,row.value)
   ]);
   if(!result[1].meta?.changes)fail(409,'Cấu hình đã thay đổi. Tải lại trang.');
   return json({ok:true,cancelled:true});
  }
  let c;
  if(Object.hasOwn(b,'pause_action')){
   const action=b.pause_action,current=phase(old,at);
   if(!['pause','resume'].includes(action))fail(400,'Thao tác không hợp lệ.');
   if((action==='pause'&&current!=='running')||(action==='resume'&&current!=='paused'))fail(409,'Trạng thái Đua Top đã thay đổi. Tải lại trang.');
   // Second-precision submission timestamps; preserve submissions before the action.
   const boundary=utc(Math.ceil(at/1000)*1000);
   const pauses=(old.pauses||[]).map(p=>({...p}));
   if(action==='pause')pauses.push({start:boundary,end:null});
   else pauses[pauses.length-1].end=boundary;
   c={...old,pauses};
  }else{
   if(!['0','1'].includes(String(b.enabled)))fail(400,'Chọn trạng thái bật/tắt.');
   c=old?.settled&&b.new_event!=='1'?{...old,enabled:String(b.enabled)==='1'}:parseConfig(b,old,at,fail,id,rate);
  }
  const value=JSON.stringify(c);
  const result=row?await env.DB.prepare('UPDATE settings SET value=? WHERE key=? AND value=?').bind(value,KEY,row.value).run()
   :await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').bind(KEY,value).run();
  if(!result.meta?.changes)fail(409,'Cấu hình đã thay đổi. Tải lại trang.');
  return json({ok:true});
 }
 if(m==='POST'&&p==='/api/admin/link-race/settle'){
  const b=await readBody(req,90000);
  if(!old||phase(old,at)!=='ended')fail(409,'Chỉ trao thưởng một lần sau khi kỳ Đua Top kết thúc.');
  if(b.version!==row.value)fail(409,'Cấu hình đã thay đổi. Tải lại trang.');
  if(await pending(env,old)>0)fail(409,'Còn hồ sơ Link trong kỳ chờ duyệt. Xử lý trước khi chốt.');
  const rows=await rankings(env,old);
  if(b.preview!==preview(rows))fail(409,'Kết quả đã thay đổi. Kiểm tra lại trước khi trao thưởng.');
  const winners=rows.filter(r=>r.prize>0);
  const settled={...old,settled:true,settled_at:at,settlement:id(),rows};
  const value=JSON.stringify(settled),payload=JSON.stringify(winners.map(r=>({user_id:r.user_id,amount:r.prize_lua,id:id()})));
  // One D1 transaction. Only the winning compare-and-swap may insert awards.
  // Unique wallet reference protects the same event from duplicate credits.
  const result=await env.DB.batch([
   env.DB.prepare(rankSQL+` UPDATE settings SET value=? WHERE key=? AND value=?
    AND (${pendingSQL})=0
    AND (SELECT json_group_array(json_array(user_id,n)) FROM
         (SELECT user_id,n FROM ranks WHERE rank<=10 ORDER BY rank))=?
    AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN users u ON u.id=json_extract(j.value,'$.user_id')
     WHERE u.id IS NULL OR u.status<>'active' OR u.role<>'member')`)
     .bind(...args(old),value,KEY,row.value,...args(old),JSON.stringify(rows.map(r=>[r.user_id,r.n])),payload),
   env.DB.prepare(`INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id)
    SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.user_id'),json_extract(j.value,'$.amount'),
     'Thưởng Đua Top Link','link_race',? FROM json_each(?) j
    WHERE EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)`).bind(old.id,payload,KEY,value),
   env.DB.prepare(`INSERT INTO settings(key,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM settings WHERE key=? AND value=?)`)
    .bind('link_race_paid:'+old.id,value,KEY,value)
  ]);
  if(!result[0].meta?.changes)fail(409,'Kết quả đã thay đổi hoặc đã trao thưởng. Tải lại trang.');
  return json({ok:true,awarded:winners.length,total:winners.reduce((n,r)=>n+r.prize_lua,0),total_vnd:winners.reduce((n,r)=>n+r.prize,0)});
 }
 fail(405,'Phương thức không hỗ trợ.');
}
