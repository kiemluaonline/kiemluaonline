import {getSource,sourceReady,viewReady,autoRewardEnabled,presentSource} from './link-sources.js';
const HEARTBEAT='ops:last_link_reconciliation';
export async function recordLinkRun(env,run){
 await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(HEARTBEAT,JSON.stringify(run)).run();
}
export async function operationsStatus(env,settings){
 const started=Date.now();
 const dbStarted=Date.now();
 await env.DB.prepare('SELECT 1 AS ok').first();
 const db_ms=Date.now()-dbStarted;
 const queriesStarted=Date.now();
 const [tasks,heartbeat,activity,queues,riskHolds,securityEvents]=await Promise.all([
  env.DB.prepare(`SELECT t.id,t.title,s.value AS config FROM tasks t LEFT JOIN settings s ON s.key='link_source_task:'||t.id WHERE t.category='link' AND t.is_active=1 ORDER BY t.title,t.id`).all(),
  env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(HEARTBEAT).first(),
  env.DB.prepare(`SELECT COUNT(*) AS n,COALESCE(SUM(amount),0) AS lua FROM wallet_entries WHERE reference_type='task' AND reason='Tự động xác minh nguồn link' AND date(created_at,'+7 hours')=date('now','+7 hours')`).first(),
  Promise.all([
   env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM withdrawals WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM shop_orders WHERE status IN ('pending','provisional')").first().catch(()=>null),
   env.DB.prepare("SELECT COUNT(*) AS n FROM card_redemptions WHERE status IN ('pending','approved')").first().catch(()=>null)
  ]),
  env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE status='pending' AND instr(evidence,'[LINK_RISK_HOLD_V1]')>0").first(),
  env.DB.prepare("SELECT event_type,COUNT(*) AS n FROM risk_events WHERE event_type IN ('link_request_limited','af4_challenge_verified') AND date(created_at,'+7 hours')=date('now','+7 hours') GROUP BY event_type").all()
 ]);
 const queries_ms=Date.now()-queriesStarted;
 const cache=new Map(),rows=[];
 for(const task of tasks.results){
  const cfg=JSON.parse(task.config||'{}'),method=cfg.method||'',mode=cfg.verification||'manual';
  let status='manual',sourceName=cfg.id||'Link thủ công';
  if(cfg.creation==='api'){
   const key=JSON.stringify([cfg.id,method]);
   if(!cache.has(key))cache.set(key,await getSource(env,cfg.id,method));
   const source=cache.get(key);
   sourceName=source?.name||sourceName;
   if(!sourceReady(env,source))status='missing_create';
   else if(mode!=='manual'&&!viewReady(env,source))status='missing_view';
   else if(mode==='api_auto'&&!autoRewardEnabled(env,source))status='missing_confirmation';
   else status=mode==='api_auto'?'auto_configured':mode==='api_view'?'view_manual':'manual';
  }
  rows.push({id:task.id,title:task.title,source:sourceName,method,mode,status});
 }
 const health=[];
 const has=k=>typeof env[k]==='string'&&Boolean(env[k].trim());
 const check=(name,label,required=true)=>health.push({name,label,status:has(name)?'configured':required?'missing':'optional'});
 check('DEVICE_SALT','Định danh thiết bị');
 check('GOOGLE_CLIENT_ID','Đăng nhập Google');
 check('GOOGLE_CLIENT_SECRET','Đăng nhập Google');
 check('SETUP_KEY','Thiết lập Admin',false);
 check('IPAPI_API_KEY','Kiểm tra IP / VPN',settings.link_proxy_enabled==='1');
 check('AF4_TURNSTILE_SITE_KEY','Turnstile',env.AF4_TURNSTILE_ENABLED==='1');
 check('AF4_TURNSTILE_SECRET_KEY','Turnstile',env.AF4_TURNSTILE_ENABLED==='1');
 const saved=await env.DB.prepare("SELECT key FROM settings WHERE key LIKE 'link_source_config:%' OR key LIKE 'link_source_profile:%'").all();
 for(const row of saved.results){
  const parts=row.key.split(':');
  try{
   const source=await getSource(env,parts[1],parts[2]||'');
   if(!source)continue;
   const p=presentSource(env,source);
   if(source.create_auth||source.create_url?.includes('{token}'))check(p.secret_name,source.name+' · Tạo link');
   if(source.view_url&&(source.view_auth||source.view_url.includes('{token}')))check(p.view_secret_name,source.name+' · Check View');
  }catch{health.push({name:parts[1],label:'Cấu hình nguồn không đọc được',status:'missing'});}
 }
 const probes=await Promise.all([
 ['Tài khoản và đăng nhập','SELECT id,email,role,status FROM users LIMIT 1'],
 ['Phiên đăng nhập','SELECT token_hash,user_id,expires_at FROM sessions LIMIT 1'],
 ['Nhiệm vụ','SELECT id,category,is_active FROM tasks LIMIT 1'],
 ['Duyệt nhiệm vụ','SELECT id,user_id,status FROM task_completions LIMIT 1'],
 ['Ví Lúa','SELECT id,user_id,amount,reference_type,reference_id FROM wallet_entries LIMIT 1'],
 ['Rút tiền','SELECT id,user_id,amount,status FROM withdrawals LIMIT 1'],
 ['Mua sắm','SELECT status FROM shop_orders LIMIT 1'],
 ['Đổi thẻ cào','SELECT status FROM card_redemptions LIMIT 1'],
 ['Chống gian lận','SELECT event_type,ip,device_code FROM risk_events LIMIT 1'],
 ['Cài đặt','SELECT key FROM settings LIMIT 1']
 ].map(async ([label,sql])=>{const start=Date.now();try{await env.DB.prepare(sql).first();return {label,status:'ok',ms:Date.now()-start};}catch{return {label,status:'error',ms:Date.now()-start};}}));
 const last=heartbeat?JSON.parse(heartbeat.value):null;
 return {probes,timing:{db_ms,queries_ms,total_ms:Date.now()-started},health,checked_at:new Date().toISOString(),last_run:last,auto_today:{count:Number(activity.n),lua:Number(activity.lua)},tasks:rows,queues:{reviews:queues[0].n,withdrawals:queues[1].n,shop:queues[2]?.n??null,cards:queues[3]?.n??null},
 security:{risk_holds:Number(riskHolds?.n||0),throttle_events:Number(securityEvents.results.find(x=>x.event_type==='link_request_limited')?.n||0),challenge_verified:Number(securityEvents.results.find(x=>x.event_type==='af4_challenge_verified')?.n||0),turnstile_enabled:env.AF4_TURNSTILE_ENABLED==='1',turnstile_configured:Boolean(String(env.AF4_TURNSTILE_SITE_KEY||'').trim()&&String(env.AF4_TURNSTILE_SECRET_KEY||'').trim())},
 configuration:{google:Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET),device_salt:Boolean(env.DEVICE_SALT),proxy_enabled:settings.link_proxy_enabled==='1',proxy_key:Boolean(String(env.IPAPI_API_KEY||'').trim())}};
}
