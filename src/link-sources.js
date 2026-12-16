// Configurable GET/JSON link providers. Credentials stay in Cloudflare secrets.
const slugPattern=/^[a-z0-9][a-z0-9_]{1,31}$/;
const aliasPattern=/^[A-Za-z0-9_-]{1,128}$/;
const pathPattern=/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const forbidden=new Set(['__proto__','prototype','constructor']);
const readText=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
export const SOURCE_PREFIX='link_source_config:';
export const SOURCE_IDENTITY_PREFIX='link_source_identity:';
export function normalizeSourceIdentity(body){
 const code=typeof body.code==='string'?body.code.trim().toLowerCase():'';
 const name=typeof body.name==='string'?body.name.trim():'';
 if(!slugPattern.test(code))throw Error('Mã nguồn: 2–32 ký tự, bắt đầu bằng chữ thường hoặc số; chỉ dùng chữ thường, số và gạch dưới');
 if(name.length<2||name.length>80)throw Error('Tên nhà cung cấp cần 2–80 ký tự');
 return {code,name};
}
export const SOURCE_METHOD_PREFIX='link_source_method:';
export const SOURCE_PROFILE_PREFIX='link_source_profile:';
export const SOURCE_PROFILES=['developer','quick','other'];
export function profileSource(source,method){if(!SOURCE_PROFILES.includes(method))throw Error('Hình thức tạo link không hợp lệ.');return Object.defineProperty(source,'profile_method',{value:method});}
export function sourceConfigKey(source){return source.profile_method?SOURCE_PROFILE_PREFIX+source.id+':'+source.profile_method:SOURCE_PREFIX+source.id;}
function ownCreationSecret(source){return secretName(source.id)+(source.profile_method?'_'+source.profile_method.toUpperCase():'');}
function creationSecret(source){return source.shared_secret_id?secretName(source.shared_secret_id):ownCreationSecret(source);}
export function normalizeCreationMethod(value){
 const method=value||'auto';
 if(!['auto','developer','quick','other'].includes(method))throw Error('Hình thức tạo link không hợp lệ.');
 return method;
}
// Documented Quick Link text response; no live credentials or guessed stats endpoint.
export const AZLINK_DRAFT={id:'azlink',name:'Azlink',host:'azlink.io',short_host:'azlink.io',create_url:'https://azlink.io/st?apikey={token}&url={destination}&format=text',short_path:'',alias_path:'',view_url:'',view_path:''};
export const TASK_SOURCE_PREFIX='link_source_task:';
export const ATTEMPT_SOURCE_PREFIX='link_source_attempt:';
export function secretName(id){if(!slugPattern.test(id))throw Error('Mã nguồn không hợp lệ');return 'LINK_PROVIDER_TOKEN_'+id.toUpperCase();}
function domain(v){
  if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(v)||/\.(?:local|internal|localhost|test|invalid|example|onion|home|lan)$/i.test(v))
    throw Error('Tên miền API phải là tên miền HTTPS công khai');
  return v.toLowerCase();
}
function template(value,host,required){
  if(!value)return '';
  if(!value.includes('{'+required+'}'))throw Error('API cần biến {'+required+'}');
  const sample=value.replace(/\{(?:destination|alias|token|label)\}/g,'placeholder');
  if(/[{}]/.test(sample))throw Error('Biến API không được hỗ trợ');
  const u=new URL(sample);
  const authority=/^https:\/\/([^/?#]+)/i.exec(value)?.[1]||'';
  if(/[{}]/.test(authority)||u.protocol!=='https:'||u.hostname!==host||u.port||u.username||u.password||u.hash)
    throw Error('API phải dùng HTTPS đúng tên miền đã cấu hình');
  for(const [key,val] of u.searchParams)if(/^(api|token|api_key|apikey|key|access_token|secret)$/i.test(key)&&val!=='placeholder')
    throw Error('Không dán token thật vào URL; dùng {token}');
  return value;
}
function jsonPath(v){
  if(v&&(!pathPattern.test(v)||v.split('.').some(k=>forbidden.has(k))))throw Error('Đường dẫn JSON không hợp lệ');
  return v;
}
// A single wildcard in the view path sums an array of numeric values.
function viewPath(v){
  if(!v.includes('*'))return jsonPath(v);
  const parts=v.split('.*.');
  if(parts.length!==2||!parts[0]||!parts[1])throw Error('Đường dẫn tổng view cần dạng danh_sach.*.views');
  jsonPath(parts[0]);jsonPath(parts[1]);return v;
}
// Optional header credentials are server-side only. Preserve the old normalized
// shape for existing GET/JSON sources so saved attempt snapshots remain valid.
function authOptions(b,kind,url){
 const mode=readText(b[kind+'_auth'],16)||'query';
 if(!['query','header','bearer'].includes(mode))throw Error('Kiểu xác thực API không hợp lệ');
 if(mode==='query')return {};
 if(url.includes('{token}'))throw Error('Xác thực bằng header không dùng {token} trong URL.');
 if(mode==='bearer')return {[kind+'_auth']:mode};
 const header=readText(b[kind+'_header'],64);
 if(!/^x-[a-z0-9-]{1,60}$/i.test(header)||/^(?:x-forwarded-|x-real-ip|x-tram-|x-tl-)/i.test(header))throw Error('Tên header API phải có dạng X-API-Key hoặc header X-… hợp lệ.');
 return {[kind+'_auth']:mode,[kind+'_header']:header};
}
const phienChoSoType=source=>{try{const u=new URL(source?.create_url);if(u.hostname!=='api.phienchoso.com')return '';return ['/tukhoa-dev.php','/tukhoa.php'].includes(u.pathname)?'tk':['/review-dev.php','/review.php'].includes(u.pathname)?'rv':'';}catch{return '';}};
const isPcsQuickRedirect=source=>{try{const u=new URL(source?.create_url);return u.hostname==='api.phienchoso.com'&&u.pathname==='/tukhoa.php';}catch{return false;}};
const isPcsReviewJson=source=>{try{const u=new URL(source?.create_url);return u.hostname==='api.phienchoso.com'&&u.pathname==='/review.php';}catch{return false;}};
const isAzlinkQuick=source=>source.host==='azlink.io'&&source.create_url===AZLINK_DRAFT.create_url;
function isTextCreate(source){return source.create_format==='text'||isAzlinkQuick(source);}
export function normalizeSource(b){
  const id=readText(b.id,32).toLowerCase();
  if(!slugPattern.test(id))throw Error('Mã nguồn: 2–32 ký tự, bắt đầu bằng chữ thường hoặc số; chỉ dùng chữ thường, số và gạch dưới');
  const name=readText(b.name,80);
  if(name.length<2)throw Error('Nhập tên nhà cung cấp');
  const host=domain(readText(b.host,253)),short_host=domain(readText(b.short_host,253)||host);
  const create_url=template(readText(b.create_url,1500),host,'destination');
  const view_url=template(readText(b.view_url,1500),host,'alias');
  // A generated reconciliation label is opt-in and must be exactly one query value.
  if(view_url.includes('{label}'))throw Error('Biến {label} chỉ dùng trong API tạo link.');
  if(create_url.includes('{label}')){
    const labels=new URL(create_url).searchParams.getAll('label');
    if(labels.length!==1||labels[0]!=='{label}'||create_url.split('{label}').length!==2)throw Error('Dùng đúng một tham số label={label} trong API tạo link.');
  }
  // Correct previously saved Review Quick redirect configs without changing their shared secret or source id.
  const reviewJson=isPcsReviewJson({create_url});
  const legacyReview=reviewJson&&b.create_format==='redirect'&&!b.short_path&&!b.alias_path;
  const redirectFormat=isPcsQuickRedirect({create_url})&&(!b.create_format||b.create_format==='redirect');
  // JSON fields are irrelevant for a redirect, including stale hidden fields from older clients.
  const short_path=redirectFormat?'':reviewJson&&!b.short_path?'url':jsonPath(readText(b.short_path,180)),alias_path=redirectFormat?'':jsonPath(readText(b.alias_path,180)),view_path=viewPath(readText(b.view_path,180));
  const legacyText=isAzlinkQuick({host,create_url});
  const pcsRedirect=isPcsQuickRedirect({create_url});
  const format=(legacyReview?'json':readText(b.create_format,12))||(legacyText?'text':pcsRedirect?'redirect':'json');
  if(!['json','text','redirect'].includes(format)||(format==='redirect')!==pcsRedirect)throw Error('Định dạng tạo link không hợp lệ.');
  const textCreate=format==='text'||legacyText;
  if(legacyText&&format!=='text')throw Error('Mẫu Quick Link Azlink này phải dùng định dạng text.');
  const createAuth=authOptions(b,'create',create_url),viewAuth=authOptions(b,'view',view_url);
  const shared=typeof b.shared_secret_id==='string'?b.shared_secret_id.trim().toLowerCase():'';
  if(shared&&!slugPattern.test(shared))throw Error('Nguồn dùng chung Secret không hợp lệ.');
  const pcsType=phienChoSoType({create_url});
  if(pcsRedirect){
    const u=new URL(create_url);
    if(host!=='api.phienchoso.com'||short_host!=='phienchoso.com')throw Error('Phiên Chợ Số Quick: tên miền API là api.phienchoso.com, tên miền link là phienchoso.com.');
    if(view_url||view_path||Object.keys(viewAuth).length)throw Error('Phiên Chợ Số Quick chưa hỗ trợ API View. Xóa cấu hình API kiểm tra lượt hoặc giữ API cũ; dùng Admin đối soát.');
    if(Object.keys(createAuth).length)throw Error('Phiên Chợ Số Quick dùng xác thực Query và biến {token}.');
    if(u.searchParams.size!==2||u.searchParams.get('token')!=='{token}'||u.searchParams.get('url')!=='{destination}')throw Error('URL Phiên Chợ Số Quick cần đúng hai tham số token={token} và url={destination}.');
  }else if(reviewJson){
    if(host!=='api.phienchoso.com'||short_host!=='phienchoso.com'||format!=='json'||short_path!=='url'||alias_path||view_url||view_path||Object.keys(createAuth).length||Object.keys(viewAuth).length)throw Error('Review thường dùng JSON, trường url, Token Query và Admin đối soát.');
    const u=new URL(create_url);
    if(u.searchParams.size!==2||u.searchParams.get('token')!=='{token}'||u.searchParams.get('url')!=='{destination}')throw Error('URL Review thường cần đúng hai tham số token={token} và url={destination}.');
  }else if(pcsType){
    if(host!=='api.phienchoso.com'||short_host!=='phienchoso.com'||format!=='json'||short_path!=='url'||alias_path||view_url||view_path)throw Error('Nguồn Phiên Chợ Số cần API JSON đúng tên miền, trường url và Admin đối soát.');
    const u=new URL(create_url.replace(/\{(?:destination|token)\}/g,'placeholder'));
    if(create_url.split('?')[1]?.split('&').length!==3||!create_url.includes('token={token}')||!create_url.includes('url={destination}')||u.searchParams.get('url_duphong')!=='https://nhiemvu.click/'||u.searchParams.getAll('url_duphong').length!==1)throw Error('Dùng đúng API Developer với URL dự phòng về trang chủ không có phiên xác minh.');
  }
  if(create_url&&!short_path&&!textCreate&&!pcsRedirect)throw Error('Nhập trường JSON chứa link rút gọn');
  if(view_url.includes('{destination}')||create_url.includes('{alias}'))throw Error('Biến API không đúng loại');
  // The diagnostic never approves rewards. Paid semantics still need independent reconciliation.
  return {id,name,host,short_host,create_url,short_path,alias_path,view_url,view_path,paid_confirmed:false,...(pcsRedirect?{create_format:'redirect'}:textCreate&&!legacyText?{create_format:'text'}:{}),...createAuth,...viewAuth,...(shared?{shared_secret_id:shared}:{})};
}
export function valueAt(data,path){
  if(!path)return undefined;
  for(const k of path.split('.')){
    if(forbidden.has(k)||data===null||typeof data!=='object'||!Object.hasOwn(data,k))return undefined;
    data=data[k];
  }
  return data;
}
// Only fixed, locally authored messages may be displayed to admins.
export class SourceDiagnosticError extends Error {}
const diagnostic=(message)=>new SourceDiagnosticError(message);
function requestUrl(source,kind,values,token){
  const tpl=kind==='create'?source.create_url:source.view_url;
  if(!tpl)throw diagnostic(kind==='create'?'Chưa cấu hình API tạo link.':'Chưa cấu hình API kiểm tra view.');
  if(tpl.includes('{token}')&&!token)throw diagnostic('Chưa cài Secret cho nguồn này.');
  return tpl.replace(/\{(destination|alias|token|label)\}/g,(_,k)=>encodeURIComponent(k==='token'?token:values[k]||''));
}
async function getJson(source,kind,values,token,fetcher){
  const url=requestUrl(source,kind,values,token);
  const plain=kind==='create'&&isTextCreate(source);
  const redirect=kind==='create'&&isPcsQuickRedirect(source)&&source.create_format==='redirect';
  const mode=source[kind+'_auth']||'query';
  const headers={Accept:redirect?'*/*':plain?'text/plain':'application/json'};
  if(mode!=='query'){
   if(!token)throw diagnostic('Chưa cài Secret cho API này.');
   if(mode==='bearer')headers.Authorization='Bearer '+token;
   else headers[source[kind+'_header']]=token;
  }
  let response;
  try{response=await fetcher(url,{method:'GET',redirect:'manual',headers,signal:AbortSignal.timeout(8000)});}
  catch(error){throw diagnostic(error?.name==='TimeoutError'||error?.name==='AbortError'?'API không phản hồi trong 8 giây.':'Không kết nối được API; kiểm tra đường dẫn và hỏi nhà cung cấp.');}
  if(redirect){
    // Only accept an explicit HTTP Location; do not follow, execute HTML, or retry.
    const target=response.headers.get('location');
    await response.body?.cancel().catch(()=>{});
    if(![301,302,303,307,308].includes(response.status)||!target)
      throw diagnostic('API Từ khóa thường chưa trả chuyển hướng HTTP có Location. Không tạo lại tự động; hãy đối chiếu với nhà cung cấp.');
    return target;
  }
  if(response.status>=300&&response.status<400)throw diagnostic('API trả chuyển hướng HTTP '+Number(response.status)+'. Cần URL API trực tiếp; không chuyển tiếp Token.');
  if(!response.ok)throw diagnostic('API trả HTTP '+Number(response.status)+'. '+([401,403].includes(response.status)?'Kiểm tra Token hoặc quyền truy cập API.':'Kiểm tra đường dẫn và trạng thái nhà cung cấp.'));
  const ct=response.headers.get('content-type')||'';
  // Review ordinary may mislabel a JSON response. Parse strictly, never execute HTML,
  // and keep all other providers and the existing URL/size/status checks unchanged.
  const jsonContent=/\bapplication\/(?:[\w.+-]+\+)?json\b/i.test(ct);
  const reviewFallback=kind==='create'&&isPcsReviewJson(source)&&(!ct||/^text\/(?:plain|html)(?:\s*;|$)/i.test(ct));
  if(plain?!/^text\/plain(?:\s*;|$)/i.test(ct):!jsonContent&&!reviewFallback)throw diagnostic(plain?'API chưa trả phản hồi text/plain đúng định dạng.':'API không khai báo Content-Type JSON. Kiểm tra có chọn Developer API JSON hay không.');
  const reader=response.body?.getReader();
  if(!reader)throw diagnostic('API không trả dữ liệu.');
  let size=0,raw='';const decoder=new TextDecoder();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw diagnostic('JSON vượt giới hạn 64 KB.');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  if(plain){const link=raw.trim();if(!/^https?:\/\/[^\s]+$/i.test(link))throw diagnostic('API không trả một link HTTP/HTTPS hợp lệ.');return link;}
  let data;try{data=JSON.parse(raw);}catch{throw diagnostic(reviewFallback&&!jsonContent?'Review trả HTTP thành công nhưng nội dung không phải JSON hợp lệ. Kiểm tra API và quyền Review với nhà cung cấp. Không tạo lại tự động.':'API trả nội dung không phải JSON hợp lệ.');}
  if(data?.status==='error'||data?.success===false)throw diagnostic('Nhà cung cấp báo lỗi trong JSON. Kiểm tra Token, URL đích và quyền tạo link.');
  return data;
}
const labelAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const shortLabelPattern=/^[A-HJ-NP-Z2-9]{6}$/;
export function generateSourceLabel(){
  return Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>labelAlphabet[b&31]).join('');
}
// Reserve before contacting the provider, including test calls. Never recycle a
// reservation even on timeout: the remote link may already have been created.
export async function reserveSourceLabel(env,source,owner,generate=generateSourceLabel){
  if(!source.create_url.includes('{label}'))return '';
  for(let n=0;n<24;n++){
    const label=generate();
    if(!shortLabelPattern.test(label))throw diagnostic('Nhãn đối soát không hợp lệ.');
    const inserted=await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind('link_source_label:'+label,owner).run();
    if(inserted.meta?.changes===1)return label;
  }
  throw diagnostic('Chưa cấp được nhãn đối soát riêng. Vui lòng thử lại.');
}
export async function createSourceLink(source,destination,token,fetcher=fetch,reservedLabel=''){
  const label=source.create_url.includes('{label}')?reservedLabel:'';
  if(source.create_url.includes('{label}')&&!shortLabelPattern.test(label))throw diagnostic('Chưa cấp nhãn đối soát riêng.');
  const data=await getJson(source,'create',{destination,...(label?{label}:{})},token,fetcher);
  const plain=isTextCreate(source);
  const pcsType=phienChoSoType(source);
  const redirect=isPcsQuickRedirect(source)&&source.create_format==='redirect';
  if(pcsType&&!redirect&&data?.status!=='success')throw diagnostic('Phiên Chợ Số chưa xác nhận tạo link thành công.');
  const link=plain||redirect?data:valueAt(data,source.short_path);
  if(typeof link!=='string')throw diagnostic('Không tìm thấy link trong trường JSON đã cấu hình. Kiểm tra tên trường chứa link, phân biệt chữ hoa và chữ thường.');
  if(link.length>700||(token&&link.includes(token)))throw diagnostic('Link trả về không hợp lệ.');
  let u;try{u=new URL(link);}catch{throw diagnostic('Trường JSON chứa link không phải URL hợp lệ.');}
  // All configured providers may serialize a short URL with HTTP even when
  // the public short-link service supports HTTPS. Never fetch or issue HTTP.
  // Only upgrade a clean URL at the exact configured short hostname; keep
  // provider-specific route/query restrictions and reject ambiguous URLs.
  if(u.protocol==='http:'){
    const rawAuthority=/^http:\/\/([^/?#]+)/i.exec(link)?.[1]||'';
    const safePath=pcsType?/^\/[A-Za-z0-9_-]{1,128}\.(?:tk|rv)$/.test(u.pathname):/^\/(?:[A-Za-z0-9_-]{1,128}\/)*[A-Za-z0-9_-]{1,128}\/?$/.test(u.pathname);
    const safeQuery=!u.search||(pcsType==='tk'&&u.search==='?site=');
    const trafficRoute=u.hostname!=='trafficvn.com'||(source.host==='trafficvn.com'&&/^\/(?:get|links)\/[A-Za-z0-9_-]{1,128}\/?$/.test(u.pathname));
    if(!rawAuthority||rawAuthority.toLowerCase()!==source.short_host||u.hostname!==source.short_host||u.username||u.password||u.port||u.hash||/[\\\s]/.test(link)||!safePath||!safeQuery||!trafficRoute)
      throw diagnostic('API trả link HTTP không đủ điều kiện chuyển an toàn sang HTTPS.');
    u.protocol='https:';
  }
  if(u.protocol!=='https:')throw diagnostic('API trả link không dùng giao thức HTTPS.');
  if(u.username||u.password||u.port||u.hash)throw diagnostic('API trả URL có thông tin đăng nhập, cổng riêng hoặc fragment; không được phép.');
  if(u.hostname!==source.short_host){
    if(u.hostname==='www.'+source.short_host)throw diagnostic('API trả tên miền có www. ở đầu; kiểm tra tên miền link rút gọn thực tế.');
    if(source.short_host==='www.'+u.hostname)throw diagnostic('API trả tên miền không có www.; kiểm tra tên miền link rút gọn thực tế.');
    throw diagnostic('API trả tên miền khác tên miền link rút gọn đã cấu hình.');
  }
  if(plain&&(u.search||!u.pathname.split('/').filter(Boolean).length||u.pathname==='/st'))throw diagnostic('API trả URL không phải link rút gọn trực tiếp.');
  // Keyword Developer can return an empty site parameter; preserve the original URL.
  // Do not accept arbitrary query parameters or relax Review/other providers.
  const pcsQueryAllowed=!u.search||(pcsType==='tk'&&u.search==='?site=');
  const pcsAlias=pcsType&&pcsQueryAllowed&&/^\/([A-Za-z0-9_-]{1,128})\.(tk|rv)$/.exec(u.pathname);
  if(pcsType&&(!pcsAlias||pcsAlias[2]!==pcsType)){
    if(pcsAlias)throw diagnostic('Phiên Chợ Số trả link .'+pcsAlias[2]+' nhưng API đã chọn yêu cầu .'+pcsType+'. Kiểm tra loại nhiệm vụ với nhà cung cấp.');
    const shape=u.search?'link có tham số query':u.pathname.endsWith('/')?'link có dấu / cuối':u.pathname.split('/').filter(Boolean).length!==1?'đường dẫn không có một bí danh duy nhất':/\.(tk|rv)$/i.test(u.pathname)?'bí danh hoặc chữ hoa/thường không đúng định dạng':'link không có đuôi .tk hoặc .rv hợp lệ';
    throw diagnostic('Phiên Chợ Số trả '+shape+'. API đã chọn yêu cầu .'+pcsType+'. Kiểm tra link thực tế bên đối tác.');
  }
  const alias=pcsAlias?pcsAlias[1]:!plain&&source.alias_path?valueAt(data,source.alias_path):u.pathname.split('/').filter(Boolean).pop();
  if(typeof alias!=='string'||!aliasPattern.test(alias)||(token&&alias.includes(token)))throw diagnostic('Alias trả về không hợp lệ.');
  return {alias,shortUrl:u.href,...(label?{label}:{})};
}
export async function checkSourceView(source,alias,token,fetcher=fetch){
  if(typeof alias!=='string'||!aliasPattern.test(alias))throw diagnostic('Alias không hợp lệ.');
  if(!source.view_path)throw diagnostic('Chưa cấu hình trường JSON chứa view.');
  const data=await getJson(source,'view',{alias},token,fetcher);
  return readViewCount(data,source.view_path);
}
// Sums only the rows returned by the API, not a lifetime total.
export function readViewCount(data,path){
  const count=n=>{
    const v=typeof n==='string'&&/^\d+$/.test(n)?Number(n):n;
    if(!Number.isSafeInteger(v)||v<0)throw diagnostic('API không trả số lượt hợp lệ theo trường đã chọn.');
    return v;
  };
  if(!path.includes('*'))return count(valueAt(data,path));
  viewPath(path);
  const [listPath,itemPath]=path.split('.*.');
  const rows=valueAt(data,listPath);
  if(!Array.isArray(rows)||!rows.length)throw diagnostic('API không trả danh sách view có dữ liệu.');
  let total=0;
  for(const row of rows){total+=count(valueAt(row,itemPath));if(!Number.isSafeInteger(total))throw diagnostic('Tổng view vượt giới hạn.');}
  return total;
}
export async function settingValue(env,key){
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  return row?JSON.parse(row.value):null;
}
// A shared credential may only come from a direct base source at the same API host.
// Resolve on each read; fail closed if the owner was removed or changed host.
export async function resolveSharedSecret(env,source,owners){
 if(!source?.shared_secret_id)return source;
 const id=source.shared_secret_id;
 let owner=null;
 if(id!==source.id||source.profile_method){
  if(owners)owner=owners.get(id)||null;
  else {const stored=await settingValue(env,SOURCE_PREFIX+id);owner=stored?normalizeSource(stored):id==='azlink'?normalizeSource(AZLINK_DRAFT):null;}
  // Provider deletion must not invalidate another provider that still uses
  // this credential. The anchor stores only the original owner ID and API host,
  // never the Secret value; the actual Worker Secret remains in Cloudflare.
  if(!owner){
   const anchor=await settingValue(env,'link_secret_owner:'+id);
   if(anchor&&anchor.id===id&&typeof anchor.host==='string')
    owner={id:anchor.id,host:anchor.host,shared_secret_id:''};
  }
 }
 const error=id===source.id&&!source.profile_method?'Mã nguồn mới phải khác mã nguồn đang giữ Secret.':!owner||owner.id!==id?'Không tìm thấy nguồn giữ Secret đã lưu.':owner.host!==source.host?'Tên miền API phải trùng với nguồn giữ Secret: '+owner.host+'.':owner.shared_secret_id?'Nguồn được chọn đang dùng chung Secret. Hãy chọn trực tiếp nguồn giữ Secret gốc.':'';
 Object.defineProperty(source,'shared_secret_error',{value:error,configurable:true});
 return Object.defineProperty(source,'shared_secret_valid',{value:!error,configurable:true});
}
export async function getSource(env,id,method=''){
  if(!slugPattern.test(id)||method&&!SOURCE_PROFILES.includes(method))return null;
  const stored=await settingValue(env,SOURCE_PREFIX+id);
  const base=stored?normalizeSource(stored):id==='azlink'?normalizeSource(AZLINK_DRAFT):null;
  if(!base||!method)return resolveSharedSecret(env,base);
  const profile=await settingValue(env,SOURCE_PROFILE_PREFIX+id+':'+method);
  if(profile)return resolveSharedSecret(env,profileSource(normalizeSource(profile),method));
  const label=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(SOURCE_METHOD_PREFIX+id).first();
  return (label?.value||(id==='azlink'?'quick':'auto'))===method?resolveSharedSecret(env,base):null;
}
export function viewSecretName(source){return source.view_auth?ownCreationSecret(source)+'_VIEW':creationSecret(source);}
export function sourceToken(env,source,kind='create'){
 if(source.shared_secret_id&&!(kind==='view'&&source.view_auth)&&source.shared_secret_valid!==true)return '';
 const key=kind==='view'?viewSecretName(source):creationSecret(source);return typeof env[key]==='string'?env[key].trim():'';
}
export function viewReady(env,source){return Boolean(source?.view_url&&source.view_path&&(!(source.view_auth||source.view_url.includes('{token}'))||sourceToken(env,source,'view')));}
export function sourceReady(env,source){
  const ready=Boolean(source?.create_url&&(isTextCreate(source)||source.create_format==='redirect'||source.short_path)&&(!(source.create_auth||source.create_url.includes('{token}'))||sourceToken(env,source)));
  return ready;
}
// Separate deployment gate. Never enabled merely by saving a provider or task.
export function autoRewardEnabled(env,source){
  return Boolean(source&&!phienChoSoType(source)&&env['LINK_PROVIDER_PAID_VIEW_CONFIRMED_'+source.id.toUpperCase()+(source.profile_method?'_'+source.profile_method.toUpperCase():'')]==='confirmed');
}
export function autoRewardEligible({views,baseline,fastReturn,confirmed,unchanged}){
  return confirmed===true&&unchanged===true&&fastReturn===false&&baseline===0&&views===1;
}
export function presentSource(env,source,method='auto'){return {...source,create_method:method,create_format:isPcsQuickRedirect(source)?'redirect':isTextCreate(source)?'text':'json',secret_name:creationSecret(source),view_secret_name:viewSecretName(source),token_configured:Boolean(sourceToken(env,source)),view_token_configured:Boolean(sourceToken(env,source,'view')),view_ready:viewReady(env,source),create_ready:sourceReady(env,source),auto_reward_ready:autoRewardEnabled(env,source)};}
export function taskSourceConfig(body,category){
  if(category!=='link')return {id:'',creation:'manual',verification:'manual'};
  const id=readText(body.link_source_id,32),creation=body.link_source_creation||'manual',verification=body.link_source_verification||'manual';
  if(id&&!slugPattern.test(id)||!['manual','api'].includes(creation)||!['manual','api_view','api_auto'].includes(verification)||(!id&&creation==='api'))throw Error('Cấu hình nguồn rút gọn không hợp lệ');
  if(verification!=='manual'&&creation!=='api')throw Error('Cách xác minh bằng API cần cấp link riêng qua API; hãy chọn cách tạo link phù hợp.');
  const method=body.link_source_method||'';
  if(method&&!SOURCE_PROFILES.includes(method))throw Error('Hình thức tạo link không hợp lệ.');
  return {id,creation,verification,...(creation==='api'&&method?{method}:{})};
}
export async function validateTaskSource(env,body,category){
  const config=taskSourceConfig(body,category);
  if(!config.id)return config;
  const base=await getSource(env,config.id);
  if(!base)throw Error('Không tìm thấy nguồn rút gọn');
  const source=config.method?await getSource(env,config.id,config.method):base;
  if((phienChoSoType(base)||phienChoSoType(source))&&(config.creation!=='api'||config.verification!=='manual'||body.review_mode!=='manual'))throw Error('Phiên Chợ Số chỉ dùng cấp link riêng và Admin đối soát.');
  if(config.creation==='api'&&body.is_active){
    if(body.review_mode!=='manual'||!sourceReady(env,source))throw Error('Chưa kết nối API tạo link; chọn Tắt / nháp');
    if(config.verification!=='manual'&&!viewReady(env,source))throw Error('Chưa cấu hình API kiểm tra view. Có thể lưu Tắt / nháp hoặc chọn Admin đối soát.');
    if(config.verification==='api_auto'&&!autoRewardEnabled(env,source))throw Error('Nguồn chưa được xác nhận điều kiện tính tiền. Chỉ lưu tự động ở trạng thái nháp hoặc chọn Admin duyệt.');
  }
  return config;
}
export async function getTaskSource(env,taskId){return await settingValue(env,TASK_SOURCE_PREFIX+taskId)||{id:'',creation:'manual',verification:'manual'};}
export async function getAttemptSource(env,attemptId){return settingValue(env,ATTEMPT_SOURCE_PREFIX+attemptId);}
