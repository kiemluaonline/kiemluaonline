// Phase 1: admin-only connection preview. No task launch, wallet writes or callback processing.
const ORIGIN='https://pub.cryptolinkforearn.com';
const PREVIEW_ID='tram-lua-connection-preview';
const secret=(env,k)=>typeof env[k]==='string'?env[k].trim():'';
const cleanText=(v,secrets)=>typeof v==='string'&&!secrets.some(k=>k&&v.includes(k))&&!/(?:https?:\/\/|(?:pub|site|owd|owe)_)/i.test(v)?v.slice(0,160):'';
const decimal=v=>typeof v==='string'&&/^\d{1,12}(?:\.\d{1,8})?$/.test(v)?v:typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e12?v:null;
async function catalog(path,query,key,fetcher){
 const url=new URL(path,ORIGIN);
 for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);
 const stage=path.endsWith('/active-offerwalls')?'Offerwall':'PubCrypto Link';
 let response;
 // The deployed Worker uses compatibility_date 2026-11-12. Manual redirects
 // work on that runtime and prevent bearer credentials from being forwarded.
 try{response=await fetcher(url.href,{method:'GET',redirect:'manual',cache:'no-store',headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(8000)});}
 catch(e){throw Error(stage+': '+(['TimeoutError','AbortError'].includes(e?.name)?'API không phản hồi trong 8 giây.':'Không kết nối được API.'));}
 if(response.status>=300&&response.status<400){await response.body?.cancel().catch(()=>{});throw Error(stage+': API trả chuyển hướng HTTP '+response.status+'. Không chuyển tiếp khóa API.');}
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error(stage+': PubCrypto trả HTTP '+response.status+'.');}
 const reader=response.body?.getReader();
 if(!reader)throw Error('PubCrypto không trả dữ liệu.');
 let raw='',n=0;const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>262144)throw Error('Dữ liệu PubCrypto vượt giới hạn.');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 try{return JSON.parse(raw);}catch{throw Error('PubCrypto trả JSON không hợp lệ.');}
}
const DRAFT_KEY='pubcrypto_draft_selection';
const taskId=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):typeof v==='string'&&/^[1-9]\d{0,14}$/.test(v)?v:'';
function taskSummary(x,secrets){
 const id=taskId(x?.id),name=cleanText(x?.task_name,secrets),reward=decimal(x?.member_reward);
 const selectable=Boolean(id&&name&&reward!==null&&Number(reward)>0&&!/\b(test|review|report|maps?)\b/i.test(name));
 return {id,name,selectable,reward_usd:decimal(x?.reward_usd),member_reward:reward,publisher_reward_usd:decimal(x?.publisher_reward_usd)};
}
async function draftSelection(env){
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(DRAFT_KEY).first();
 try{const ids=JSON.parse(row?.value||'[]');return Array.isArray(ids)?ids.filter(x=>typeof x==='string'&&taskId(x)===x).slice(0,100):[];}catch{return [];}
}
export async function pubcryptoPreview(req,env,{auth,fail,json,readBody,fetcher=fetch}){
 await auth(req,env,'admin');
 if(req.method!=='POST')fail(405,'Phương thức không hỗ trợ.');
 const apiKey=secret(env,'PUBCRYPTO_API_KEY'),siteKey=secret(env,'PUBCRYPTO_SITE_KEY'),forward=secret(env,'PUBCRYPTO_FORWARD_SECRET');
 if(!apiKey.startsWith('pub_')||!siteKey.startsWith('site_')||!forward)fail(409,'Kiểm tra đủ 3 biến PubCrypto trong Cloudflare.');
 const secrets=[apiKey,siteKey,forward];
 const saving=new URL(req.url).pathname==='/api/admin/pubcrypto/draft';
 const body=saving?await readBody(req):null;
 if(saving&&(!Array.isArray(body?.ids)||body.ids.length>100||body.ids.some(x=>typeof x!=='string'||taskId(x)!==x)))fail(400,'Danh sách nhiệm vụ không hợp lệ.');
 let links,offers;
 try{
  offers=saving?{offerwalls:[]}:await catalog('/api/publisher/active-offerwalls',{},apiKey,fetcher);
  links=await catalog('/api/publisher/pubcrypto-links',{site_key:siteKey,sub_id:PREVIEW_ID},apiKey,fetcher);
 }catch(e){fail(502,e.message);}
 if(!Array.isArray(links?.tasks)||!Array.isArray(offers?.offerwalls)||links.site?.site_key!==siteKey)fail(502,'Phản hồi PubCrypto không đúng ứng dụng hoặc cấu trúc tài liệu.');
 const tasks=links.tasks.slice(0,100).map(x=>taskSummary(x,secrets));
 if(saving){
  const allowed=new Set(tasks.filter(t=>t.selectable).map(t=>t.id)),ids=[...new Set(body.ids)];
  if(ids.some(x=>!allowed.has(x)))fail(409,'Danh sách đối tác đã thay đổi hoặc có nhiệm vụ không đủ điều kiện. Hãy kiểm tra lại.');
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(DRAFT_KEY,JSON.stringify(ids)).run();
  return json({ok:true,selected:ids,mode:'draft_only'});
 }
 const selected=await draftSelection(env);
 const rate=await env.DB.prepare("SELECT value FROM settings WHERE key='lua_per_vnd'").first();
 return json({ok:true,mode:'preview_only',lua_per_vnd:decimal(rate?.value),currency_name:cleanText(links.currency_name,secrets),
  provider_count:offers.offerwalls.length,task_count:links.tasks.length,
  providers:offers.offerwalls.slice(0,50).map(x=>cleanText(x?.name,secrets)),
  selected,tasks});
}
