import {getSource,sourceReady,viewReady,autoRewardEnabled} from './link-sources.js';
const HEARTBEAT='ops:last_link_reconciliation';
export async function recordLinkRun(env,run){
 await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(HEARTBEAT,JSON.stringify(run)).run();
}
export async function operationsStatus(env,settings){
 const [tasks,heartbeat,activity,queues]=await Promise.all([
  env.DB.prepare(`SELECT t.id,t.title,s.value AS config FROM tasks t LEFT JOIN settings s ON s.key='link_source_task:'||t.id WHERE t.category='link' AND t.is_active=1 ORDER BY t.title,t.id`).all(),
  env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(HEARTBEAT).first(),
  env.DB.prepare(`SELECT COUNT(*) AS n,COALESCE(SUM(amount),0) AS lua FROM wallet_entries WHERE reference_type='task' AND reason='Tự động xác minh nguồn link' AND date(created_at,'+7 hours')=date('now','+7 hours')`).first(),
  Promise.all([
   env.DB.prepare("SELECT COUNT(*) AS n FROM task_completions WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM withdrawals WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM shop_orders WHERE status IN ('pending','provisional')").first().catch(()=>null),
   env.DB.prepare("SELECT COUNT(*) AS n FROM card_redemptions WHERE status IN ('pending','approved')").first().catch(()=>null)
  ])
 ]);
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
 const last=heartbeat?JSON.parse(heartbeat.value):null;
 return {checked_at:new Date().toISOString(),last_run:last,auto_today:{count:Number(activity.n),lua:Number(activity.lua)},tasks:rows,queues:{reviews:queues[0].n,withdrawals:queues[1].n,shop:queues[2]?.n??null,cards:queues[3]?.n??null},
 configuration:{google:Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET),device_salt:Boolean(env.DEVICE_SALT),proxy_enabled:settings.link_proxy_enabled==='1',proxy_key:Boolean(String(env.IPAPI_API_KEY||'').trim())}};
}
