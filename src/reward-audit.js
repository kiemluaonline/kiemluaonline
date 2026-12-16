// Admin-only audit and carefully gated adjustment of partner-funded task rewards.
// Original task records and original wallet credits are never edited or deleted.
const AUDIT_CTE = String.raw`
WITH native AS (
 SELECT
  'task' AS kind,
  c.id AS record_id,
  c.user_id,
  u.name AS member_name,
  u.email,
  t.title AS task_title,
  CASE
   WHEN json_valid(snap.value) AND COALESCE(json_extract(snap.value,'$.id'),'')<>'' THEN json_extract(snap.value,'$.id')
   WHEN json_valid(st.value) AND COALESCE(json_extract(st.value,'$.id'),'')<>'' THEN json_extract(st.value,'$.id')
   WHEN bm.value IN ('quicklink','developer') THEN 'bbmkts'
   ELSE 'task:'||t.id
  END AS source_id,
  CASE
   WHEN json_valid(snap.value) AND COALESCE(json_extract(snap.value,'$.id'),'')<>'' THEN
    COALESCE(
     (SELECT CASE WHEN json_valid(si.value) THEN json_extract(si.value,'$.name') END FROM settings si WHERE si.key='link_source_identity:'||json_extract(snap.value,'$.id')),
     (SELECT CASE WHEN json_valid(sc.value) THEN json_extract(sc.value,'$.name') END FROM settings sc WHERE sc.key='link_source_config:'||json_extract(snap.value,'$.id')),
     json_extract(snap.value,'$.id')
    )
   WHEN json_valid(st.value) AND COALESCE(json_extract(st.value,'$.id'),'')<>'' THEN
    COALESCE(
     (SELECT CASE WHEN json_valid(si.value) THEN json_extract(si.value,'$.name') END FROM settings si WHERE si.key='link_source_identity:'||json_extract(st.value,'$.id')),
     (SELECT CASE WHEN json_valid(sc.value) THEN json_extract(sc.value,'$.name') END FROM settings sc WHERE sc.key='link_source_config:'||json_extract(st.value,'$.id')),
     json_extract(st.value,'$.id')
    )
   WHEN bm.value IN ('quicklink','developer') THEN 'BBMKTS'
   ELSE t.title
  END AS source_name,
  w.amount AS credited_lua,
  COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r
   WHERE r.user_id=c.user_id AND r.reference_type='partner_reward_recovery'
    AND substr(r.reference_id,1,length('task/'||c.id||'/'))='task/'||c.id||'/'),0) AS recovered_lua,
  COALESCE((SELECT SUM(b.amount) FROM wallet_entries b WHERE b.user_id=c.user_id),0) AS wallet_balance,
  c.created_at AS credited_at
 FROM task_completions c
 JOIN tasks t ON t.id=c.task_id
 JOIN users u ON u.id=c.user_id
 JOIN wallet_entries w ON w.user_id=c.user_id AND w.reference_type='task' AND w.reference_id=c.id AND w.amount>0
 LEFT JOIN task_attempts a ON a.consumed_by=c.id AND a.user_id=c.user_id AND a.task_id=c.task_id
 LEFT JOIN settings snap ON snap.key='link_source_attempt:'||a.id
 LEFT JOIN settings st ON st.key='link_source_task:'||t.id
 LEFT JOIN settings bm ON bm.key='bbmkts_task_creation:'||t.id
 WHERE c.status='approved'
),
partner AS (
 SELECT
  'pubcrypto' AS kind,
  substr(s.key,14) AS record_id,
  u.id AS user_id,
  u.name AS member_name,
  u.email,
  COALESCE(json_extract(s.value,'$.name'),'Nhiệm vụ PubCrypto') AS task_title,
  'pubcrypto' AS source_id,
  'PubCrypto' AS source_name,
  w.amount AS credited_lua,
  COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r
   WHERE r.user_id=u.id AND r.reference_type='partner_reward_recovery'
    AND substr(r.reference_id,1,length('pubcrypto/'||substr(s.key,14)||'/'))='pubcrypto/'||substr(s.key,14)||'/'),0) AS recovered_lua,
  COALESCE((SELECT SUM(b.amount) FROM wallet_entries b WHERE b.user_id=u.id),0) AS wallet_balance,
  datetime(COALESCE(json_extract(s.value,'$.reconciled_at'),json_extract(s.value,'$.at'))/1000,'unixepoch') AS credited_at
 FROM settings s
 JOIN users u ON u.id=CASE WHEN json_valid(s.value) THEN json_extract(s.value,'$.user') END
 JOIN wallet_entries w ON w.user_id=u.id AND w.reference_type='pubcrypto_task'
  AND w.reference_id=substr(s.key,14) AND w.amount>0
 WHERE s.key>='pubcrypto_tx:' AND s.key<'pubcrypto_tx;'
  AND json_valid(s.value)
  AND COALESCE(json_extract(s.value,'$.test'),1)=0
  AND json_extract(s.value,'$.status')=1
),
all_rows AS (
 SELECT kind,record_id,user_id,member_name,email,task_title,source_id,source_name,
  credited_lua,recovered_lua,wallet_balance,credited_at,
  MAX(0,credited_lua-recovered_lua) AS unadjusted_lua,
  MAX(0,MIN(credited_lua-recovered_lua,wallet_balance)) AS max_adjustable_now
 FROM native
 UNION ALL
 SELECT kind,record_id,user_id,member_name,email,task_title,source_id,source_name,
  credited_lua,recovered_lua,wallet_balance,credited_at,
  MAX(0,credited_lua-recovered_lua) AS unadjusted_lua,
  MAX(0,MIN(credited_lua-recovered_lua,wallet_balance)) AS max_adjustable_now
 FROM partner
)
`;
const recordPattern=/^[A-Za-z0-9_.:-]{1,128}$/;
const text=(v,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
const positiveInt=v=>Number.isSafeInteger(Number(v))&&Number(v)>0&&Number(v)<=10000000?Number(v):0;

export async function rewardAuditAPI(req,env,{auth,readBody,fail,json,id}){
 const admin=await auth(req,env,'admin');
 const path=new URL(req.url).pathname;
 if(req.method==='GET'&&path==='/api/admin/reward-audit'){
  const u=new URL(req.url),pageRaw=u.searchParams.get('page')||'1',page=Number(pageRaw),pageSize=100;
  if(!/^\d+$/.test(pageRaw)||!Number.isSafeInteger(page)||page<1||page>1000000)fail(400,'Trang đối soát không hợp lệ.');
  const sourceId=text(u.searchParams.get('source_id'),80),query=text(u.searchParams.get('q'),100).toLocaleLowerCase('vi');
  const where=[],args=[];
  if(sourceId){where.push('source_id=?');args.push(sourceId);}
  if(query){where.push('(lower(member_name) LIKE ? OR lower(email) LIKE ? OR lower(task_title) LIKE ?)');const like='%'+query+'%';args.push(like,like,like);}
  const filter=where.length?' WHERE '+where.join(' AND '):'';
  const [totals,sources,count,rows]=await Promise.all([
   env.DB.prepare(AUDIT_CTE + ' SELECT COUNT(*) AS records,COUNT(DISTINCT user_id) AS members,COALESCE(SUM(credited_lua),0) AS credited_lua,COALESCE(SUM(recovered_lua),0) AS recovered_lua,COALESCE(SUM(unadjusted_lua),0) AS unadjusted_lua FROM all_rows' + filter).bind(...args).first(),
   env.DB.prepare(AUDIT_CTE + ' SELECT source_id,source_name,COUNT(*) AS records,COALESCE(SUM(credited_lua),0) AS credited_lua,COALESCE(SUM(recovered_lua),0) AS recovered_lua FROM all_rows GROUP BY source_id,source_name ORDER BY source_name,source_id').bind().all(),
   env.DB.prepare(AUDIT_CTE + ' SELECT COUNT(*) AS n FROM all_rows' + filter).bind(...args).first(),
   env.DB.prepare(AUDIT_CTE + ' SELECT kind,record_id,user_id,member_name,email,task_title,source_id,source_name,credited_lua,recovered_lua,unadjusted_lua,wallet_balance,max_adjustable_now,credited_at FROM all_rows' + filter + ' ORDER BY credited_at DESC,record_id DESC LIMIT ? OFFSET ?').bind(...args,pageSize,(page-1)*pageSize).all()
  ]);
  const total=Number(count?.n||0),pages=Math.max(1,Math.ceil(total/pageSize));
  return json({totals:{records:Number(totals?.records||0),members:Number(totals?.members||0),
    credited_lua:Number(totals?.credited_lua||0),recovered_lua:Number(totals?.recovered_lua||0),
    unadjusted_lua:Number(totals?.unadjusted_lua||0)},
   sources:sources.results.map(x=>({...x,records:Number(x.records||0),credited_lua:Number(x.credited_lua||0),recovered_lua:Number(x.recovered_lua||0)})),
   records:rows.results,page:Math.min(page,pages),page_size:pageSize,total,pages});
 }
 if((req.method==='GET'&&path==='/api/admin/reward-audit/bulk-preview')||
    (req.method==='POST'&&path==='/api/admin/reward-audit/recover-bulk')){
  const u=new URL(req.url),body=req.method==='POST'?await readBody(req):{};
  const sourceId=text(req.method==='POST'?body.source_id:u.searchParams.get('source_id'),80);
  if(req.method==='POST'){
   if(body.member_confirmed!==true)fail(409,'Chỉ thu hồi hàng loạt sau khi đã thông báo và có căn cứ hoặc thỏa thuận phù hợp với các thành viên bị ảnh hưởng.');
   if(text(body.reason,500).length<20)fail(400,'Cần ghi căn cứ hoặc thỏa thuận cụ thể, tối thiểu 20 ký tự.');
  }
  const filter=sourceId?' WHERE source_id=?':'';
  const found=await env.DB.prepare(AUDIT_CTE+
   ' SELECT kind,record_id,user_id,member_name,email,task_title,source_id,source_name,credited_lua,recovered_lua,unadjusted_lua,wallet_balance,credited_at FROM all_rows'+filter+
   ' ORDER BY user_id,credited_at ASC,record_id ASC LIMIT 5001').bind(...(sourceId?[sourceId]:[])).all();
  const rows=found.results||[];
  if(rows.length>5000)fail(413,'Có hơn 5.000 khoản trong phạm vi này. Hãy lọc theo từng nguồn để xử lý an toàn.');
  const groups=new Map();
  for(const row of rows){
   if(!groups.has(row.user_id))groups.set(row.user_id,{balance:Math.max(0,Number(row.wallet_balance)||0),rows:[]});
   groups.get(row.user_id).rows.push(row);
  }
  let recoverable=0,unadjusted=0,credited=0,recovered=0,eligibleRecords=0,eligibleMembers=0,skipped=0;
  const allocations=[];
  for(const [userId,group] of groups){
   let available=group.balance,memberRecoverable=0;
   for(const row of group.rows){
    const remaining=Math.max(0,Number(row.unadjusted_lua)||0);
    credited+=Number(row.credited_lua)||0;
    recovered+=Number(row.recovered_lua)||0;
    unadjusted+=remaining;
    const amount=Math.min(remaining,available);
    if(amount>0){allocations.push({...row,amount});available-=amount;memberRecoverable+=amount;eligibleRecords++;}
    if(remaining>amount)skipped+=1;
   }
   if(memberRecoverable>0)eligibleMembers++;
   recoverable+=memberRecoverable;
  }
  if(req.method==='GET')return json({
   source_id:sourceId||'',records:rows.length,members:groups.size,credited_lua:credited,
   recovered_lua:recovered,unadjusted_lua:unadjusted,recoverable_lua:recoverable,
   eligible_records:eligibleRecords,eligible_members:eligibleMembers,skipped_records:skipped,
   capped:rows.length===5000
  });
  if(!allocations.length)fail(409,'Không có khoản nào còn đủ điều kiện điều chỉnh theo số dư ví hiện tại.');
  let adjusted=0,adjustedRecords=0;
  for(let offset=0;offset<allocations.length;offset+=40){
   const chunk=allocations.slice(offset,offset+40),statements=[];
   for(const row of chunk){
    const ledgerId=id(),prefix=row.kind+'/'+row.record_id+'/',referenceId=prefix+ledgerId;
    const reason=text(body.reason,500);
    let insert;
    if(row.kind==='task'){
     const note='Điều chỉnh thưởng đối tác hàng loạt · '+row.source_name+' / '+row.task_title+': '+reason;
     insert=env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,c.user_id,-?,?,'partner_reward_recovery',? FROM task_completions c JOIN wallet_entries w ON w.user_id=c.user_id AND w.reference_type='task' AND w.reference_id=c.id AND w.amount>0 WHERE c.id=? AND c.status='approved' AND w.amount-COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r WHERE r.user_id=c.user_id AND r.reference_type='partner_reward_recovery' AND substr(r.reference_id,1,length(?))=?),0)>=? AND (SELECT COALESCE(SUM(z.amount),0) FROM wallet_entries z WHERE z.user_id=c.user_id)>=? ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(ledgerId,row.amount,note,referenceId,row.record_id,prefix,prefix,row.amount,row.amount);
    }else{
     const note='Điều chỉnh thưởng PubCrypto hàng loạt · '+row.task_title+': '+reason;
     insert=env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,u.id,-?,?,'partner_reward_recovery',? FROM settings s JOIN users u ON u.id=json_extract(s.value,'$.user') JOIN wallet_entries w ON w.user_id=u.id AND w.reference_type='pubcrypto_task' AND w.reference_id=substr(s.key,14) AND w.amount>0 WHERE s.key=? AND json_valid(s.value) AND COALESCE(json_extract(s.value,'$.test'),1)=0 AND json_extract(s.value,'$.status')=1 AND w.amount-COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r WHERE r.user_id=u.id AND r.reference_type='partner_reward_recovery' AND substr(r.reference_id,1,length(?))=?),0)>=? AND (SELECT COALESCE(SUM(z.amount),0) FROM wallet_entries z WHERE z.user_id=u.id)>=? ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(ledgerId,row.amount,note,referenceId,'pubcrypto_tx:'+row.record_id,prefix,prefix,row.amount,row.amount);
    }
    statements.push(insert);
    const detail=JSON.stringify({kind:row.kind,record_id:row.record_id,source:row.source_name,task:row.task_title,member:row.member_name,amount:row.amount,reason:text(body.reason,500),member_confirmed:true,bulk:true});
    statements.push(env.DB.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) SELECT ?,?,'admin_reward_recovery',?,'','' WHERE EXISTS(SELECT 1 FROM wallet_entries WHERE id=?)").bind(id(),admin.id,detail,ledgerId));
   }
   const results=await env.DB.batch(statements);
   for(let i=0;i<results.length;i+=2){
    const changes=Number(results[i]?.meta?.changes||0);
    if(changes){adjusted+=allocations[offset+i/2].amount;adjustedRecords++;}
   }
  }
  return json({ok:true,source_id:sourceId||'',adjusted_lua:adjusted,adjusted_records:adjustedRecords,
   preview_recoverable_lua:recoverable,preview_eligible_records:eligibleRecords,
   skipped_records:skipped+Math.max(0,eligibleRecords-adjustedRecords)});
 }
 if(req.method==='POST'&&path==='/api/admin/reward-audit/recover'){
  const b=await readBody(req),kind=b.kind,recordId=text(b.id,128),amount=positiveInt(b.amount),reason=text(b.reason,500);
  if(!['task','pubcrypto'].includes(kind)||!recordPattern.test(recordId))fail(400,'Giao dịch đối soát không hợp lệ.');
  if(!amount)fail(400,'Số Lúa điều chỉnh phải là số nguyên dương.');
  if(b.member_confirmed!==true)fail(409,'Chỉ điều chỉnh sau khi đã thông báo và có căn cứ hoặc thỏa thuận phù hợp với thành viên.');
  if(reason.length<20)fail(400,'Cần ghi căn cứ hoặc thỏa thuận cụ thể, tối thiểu 20 ký tự.');
  const prefix=kind+'/'+recordId+'/',ledgerId=id(),referenceId=prefix+ledgerId;
  let insert,detail;
  if(kind==='task'){
   detail=await env.DB.prepare("SELECT t.title,u.name,w.amount AS original_lua FROM task_completions c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=c.user_id JOIN wallet_entries w ON w.user_id=c.user_id AND w.reference_type='task' AND w.reference_id=c.id AND w.amount>0 WHERE c.id=? AND c.status='approved'").bind(recordId).first();
   if(!detail)fail(404,'Không tìm thấy khoản thưởng nhiệm vụ đã thực sự cộng vào ví.');
   const remaining=Number(detail.original_lua)-Number((await env.DB.prepare("SELECT COALESCE(SUM(-amount),0) n FROM wallet_entries WHERE user_id=(SELECT user_id FROM task_completions WHERE id=?) AND reference_type='partner_reward_recovery' AND substr(reference_id,1,length(?))=?").bind(recordId,prefix,prefix).first())?.n||0);
   const balance=Number((await env.DB.prepare("SELECT COALESCE(SUM(amount),0) n FROM wallet_entries WHERE user_id=(SELECT user_id FROM task_completions WHERE id=?)").bind(recordId).first())?.n||0);
   if(amount>remaining)fail(409,'Số Lúa điều chỉnh vượt phần thưởng nhiệm vụ còn chưa điều chỉnh.');
   if(amount>balance)fail(409,'Số dư khả dụng hiện tại không đủ. Không thể tạo số dư âm.');
   const note='Điều chỉnh thưởng đối tác · '+detail.title+': '+reason;
   insert=env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,c.user_id,-?,?,'partner_reward_recovery',? FROM task_completions c JOIN wallet_entries w ON w.user_id=c.user_id AND w.reference_type='task' AND w.reference_id=c.id AND w.amount>0 WHERE c.id=? AND c.status='approved' AND w.amount-COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r WHERE r.user_id=c.user_id AND r.reference_type='partner_reward_recovery' AND substr(r.reference_id,1,length(?))=?),0)>=? AND (SELECT COALESCE(SUM(z.amount),0) FROM wallet_entries z WHERE z.user_id=c.user_id)>=? ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(ledgerId,amount,note,referenceId,recordId,prefix,prefix,amount,amount);
  }else{
   detail=await env.DB.prepare("SELECT COALESCE(json_extract(s.value,'$.name'),'Nhiệm vụ PubCrypto') AS title,u.name,w.amount AS original_lua FROM settings s JOIN users u ON u.id=json_extract(s.value,'$.user') JOIN wallet_entries w ON w.user_id=u.id AND w.reference_type='pubcrypto_task' AND w.reference_id=substr(s.key,14) AND w.amount>0 WHERE s.key=? AND json_valid(s.value) AND COALESCE(json_extract(s.value,'$.test'),1)=0 AND json_extract(s.value,'$.status')=1").bind('pubcrypto_tx:'+recordId).first();
   if(!detail)fail(404,'Không tìm thấy giao dịch PubCrypto đã được xác nhận và cộng Lúa.');
   const remaining=Number(detail.original_lua)-Number((await env.DB.prepare("SELECT COALESCE(SUM(-amount),0) n FROM wallet_entries WHERE user_id=(SELECT json_extract(value,'$.user') FROM settings WHERE key=?) AND reference_type='partner_reward_recovery' AND substr(reference_id,1,length(?))=?").bind('pubcrypto_tx:'+recordId,prefix,prefix).first())?.n||0);
   const balance=Number((await env.DB.prepare("SELECT COALESCE(SUM(amount),0) n FROM wallet_entries WHERE user_id=(SELECT json_extract(value,'$.user') FROM settings WHERE key=?)").bind('pubcrypto_tx:'+recordId).first())?.n||0);
   if(amount>remaining)fail(409,'Số Lúa điều chỉnh vượt phần thưởng PubCrypto còn chưa điều chỉnh.');
   if(amount>balance)fail(409,'Số dư khả dụng hiện tại không đủ. Không thể tạo số dư âm.');
   const note='Điều chỉnh thưởng đối tác · '+detail.title+': '+reason;
   insert=env.DB.prepare("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) SELECT ?,u.id,-?,?,'partner_reward_recovery',? FROM settings s JOIN users u ON u.id=json_extract(s.value,'$.user') JOIN wallet_entries w ON w.user_id=u.id AND w.reference_type='pubcrypto_task' AND w.reference_id=substr(s.key,14) AND w.amount>0 WHERE s.key=? AND json_valid(s.value) AND COALESCE(json_extract(s.value,'$.test'),1)=0 AND json_extract(s.value,'$.status')=1 AND w.amount-COALESCE((SELECT SUM(-r.amount) FROM wallet_entries r WHERE r.user_id=u.id AND r.reference_type='partner_reward_recovery' AND substr(r.reference_id,1,length(?))=?),0)>=? AND (SELECT COALESCE(SUM(z.amount),0) FROM wallet_entries z WHERE z.user_id=u.id)>=? ON CONFLICT(user_id,reference_type,reference_id) DO NOTHING").bind(ledgerId,amount,note,referenceId,'pubcrypto_tx:'+recordId,prefix,prefix,amount,amount);
  }
  const auditDetail=JSON.stringify({kind,record_id:recordId,task:detail.title,member:detail.name,amount,reason,member_confirmed:true});
  const logId=id();
  const writes=await env.DB.batch([insert,env.DB.prepare("INSERT INTO risk_events(id,user_id,event_type,detail,ip,device_code) SELECT ?,?,'admin_reward_recovery',?,'','' WHERE EXISTS(SELECT 1 FROM wallet_entries WHERE id=?)").bind(logId,admin.id,auditDetail,ledgerId)]);
  if(!writes[0].meta?.changes)fail(409,'Khoản thưởng hoặc số dư đã thay đổi. Tải lại đối soát trước khi thử lại.');
  return json({ok:true,kind,record_id:recordId,amount,recovery_reference:referenceId});
 }
 fail(404,'Không tìm thấy chức năng đối soát thưởng.');
}
