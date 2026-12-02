import assert from 'node:assert/strict';
import {normalizeSource,createSourceLink,reserveSourceLabel,generateSourceLabel,checkSourceView,taskSourceConfig,secretName,valueAt,SourceDiagnosticError,sourceToken,sourceReady,viewReady,validateTaskSource,autoRewardEnabled,autoRewardEligible} from '../src/link-sources.js';
const source=normalizeSource({id:'trafficvn',name:'TrafficVN',host:'trafficvn.com',short_host:'trafficvn.com',create_url:'https://trafficvn.com/apidevelop?api={token}&url={destination}',short_path:'shortenedUrl',view_url:'https://trafficvn.com/api/views/{alias}',view_path:'data.views'});
assert.equal(secretName(source.id),'LINK_PROVIDER_TOKEN_TRAFFICVN');
const response=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
assert.deepEqual(await createSourceLink(source,'https://nhiemvu.click/?link_return=test','fake-secret',async(url,options)=>{
 assert.equal(new URL(url).searchParams.get('url'),'https://nhiemvu.click/?link_return=test');assert.equal(new URL(url).searchParams.get('api'),'fake-secret');assert.equal(options.redirect,'manual');
 return response({shortenedUrl:'https://trafficvn.com/links/test123'});
}),{alias:'test123',shortUrl:'https://trafficvn.com/links/test123'});
assert.equal(await checkSourceView(source,'test123','',async()=>response({data:{views:'1'}})),1);
await assert.rejects(checkSourceView(source,'test123','',async()=>response({data:{views:null}})));
await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async()=>response({shortenedUrl:'https://evil.com/test123'})));
assert.throws(()=>normalizeSource({...source,create_url:'https://127.0.0.1/?url={destination}'}));
assert.throws(()=>normalizeSource({...source,create_url:'https://trafficvn.com/?api=secret&url={destination}'}));
assert.throws(()=>taskSourceConfig({link_source_verification:'api_view'},'link'));
assert.equal(valueAt({},'constructor'),undefined);
console.log('PASS: configurable source GET JSON adapter, token handling, URL validation and mapped view metric.');

await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async()=>new Response('',{status:403})),e=>e instanceof SourceDiagnosticError&&e.message.includes('HTTP 403'));
await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async()=>response({status:'error',message:'fake-secret'})),e=>e instanceof SourceDiagnosticError&&!e.message.includes('fake-secret'));
await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async()=>response({unexpected:'fake-secret'})),e=>e instanceof SourceDiagnosticError&&e.message.includes('trường JSON')&&!e.message.includes('fake-secret'));
await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async()=>{throw Error('fake-secret');}),e=>e instanceof SourceDiagnosticError&&!e.message.includes('fake-secret'));
console.log('PASS: safe admin diagnostics never echo provider payload or credentials.');

// Cloudflare Workers only supports manual/follow. Never forward credentials on redirects.
assert.equal(sourceToken({LINK_PROVIDER_TOKEN_TRAFFICVN:'  fake-secret  '},source),'fake-secret');
let requests=0;
await assert.rejects(createSourceLink(source,'https://nhiemvu.click/','fake-secret',async(url,options)=>{requests++;assert.equal(options.redirect,'manual');assert.equal(new URL(url).searchParams.get('api'),'fake-secret');assert.equal(new URL(url).searchParams.get('url'),'https://nhiemvu.click/');assert.ok(!url.includes('{token}'));return new Response(null,{status:302,headers:{Location:'https://elsewhere.example/'}});}),/chuyển hướng HTTP 302/);
assert.equal(requests,1);
console.log('PASS: Workers-compatible fetch, substituted placeholders and blocked redirects.');

// Generic view arrays: synthetic fixtures, no provider-specific configuration.
const listSource=normalizeSource({...source,view_path:'data.chart.*.views'});
const chart=rows=>response({status:'success',data:{chart:rows}});
assert.equal(await checkSourceView(listSource,'demo1','',async()=>chart([{date:'2026-01-01',views:0},{date:'2026-01-02',views:2},{date:'2026-01-03',views:'3'}])),5);
assert.equal(await checkSourceView(listSource,'demo1','',async()=>chart([{views:0},{views:0}])),0);
for(const rows of [[],[{views:1},{}],[{views:-1}],[{views:1.5}],[{views:Number.MAX_SAFE_INTEGER},{views:1}]])await assert.rejects(checkSourceView(listSource,'demo1','',async()=>chart(rows)));
assert.throws(()=>normalizeSource({...source,view_path:'data.chart.*.__proto__'}));
assert.throws(()=>normalizeSource({...source,view_path:'data.*.chart.*.views'}));
assert.throws(()=>normalizeSource({...source,short_path:'data.chart.*.views'}));
console.log('PASS: generic view array aggregation, zero, missing values and overflow fail closed.');

assert.equal(autoRewardEnabled({},source),false);
assert.equal(autoRewardEnabled({LINK_PROVIDER_PAID_VIEW_CONFIRMED_TRAFFICVN:'confirmed'},source),true);
const valid={views:1,baseline:0,fastReturn:false,confirmed:true,unchanged:true};
assert.equal(autoRewardEligible(valid),true);
for(const x of [{views:0},{views:2},{views:null},{baseline:null},{baseline:1},{fastReturn:true},{confirmed:false},{unchanged:false}])assert.equal(autoRewardEligible({...valid,...x}),false);


{
 const az=normalizeSource({id:'azlink',name:'Azlink',host:'azlink.io',short_host:'azlink.io',create_url:'https://azlink.io/st?apikey={token}&url={destination}&format=text'});
 const env={LINK_PROVIDER_TOKEN_AZLINK:'fixture-secret',DB:{prepare:()=>({bind:()=>({first:async()=>null})})}};
 assert.equal(sourceReady(env,az),true,'Azlink creation is independent of view API');
 assert.equal(viewReady(env,az),false);
 assert.equal(sourceReady({},az),false,'Creation still requires the key');
 const cfg={link_source_id:'azlink',link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true};
 assert.equal((await validateTaskSource(env,cfg,'link')).verification,'manual');
 for(const verification of ['api_view','api_auto'])await assert.rejects(validateTaskSource(env,{...cfg,link_source_verification:verification},'link'),/API kiểm tra view/);
 await assert.rejects(validateTaskSource({...env,LINK_PROVIDER_TOKEN_AZLINK:''},cfg,'link'),/API tạo link/);
 const destination='https://nhiemvu.click/verify-link?a=1&b=2';
 assert.deepEqual(await createSourceLink(az,destination,'fixture-secret',async(url,options)=>{
  assert.equal(new URL(url).searchParams.get('url'),destination);
  assert.equal(new URL(url).searchParams.get('format'),'text');
  assert.equal(options.redirect,'manual');
  return new Response('https://azlink.io/demo123',{headers:{'Content-Type':'text/plain'}});
 }),{alias:'demo123',shortUrl:'https://azlink.io/demo123'});
 for(const bad of ['https://evil.test/demo123','https://azlink.io/st?apikey=fixture-secret','invalid']){
  await assert.rejects(createSourceLink(az,destination,'fixture-secret',async()=>new Response(bad,{headers:{'Content-Type':'text/plain'}})));
 }
}


{
 const base=normalizeSource({id:'fixture',name:'Fixture',host:'fixture.org',create_url:'https://fixture.org/create?url={destination}',create_format:'text',create_auth:'bearer',view_url:'https://fixture.org/view/{alias}',view_path:'data.views',view_auth:'header',view_header:'X-API-Key'});
 const env={LINK_PROVIDER_TOKEN_FIXTURE:'fixture-create',LINK_PROVIDER_TOKEN_FIXTURE_VIEW:'fixture-view'};
 assert.equal(sourceToken(env,base,'view'),'fixture-view');
 assert.equal(sourceToken(env,base),'fixture-create');
 assert.deepEqual(await createSourceLink(base,'https://nhiemvu.click/','fixture-create',async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer fixture-create');
  assert.equal(options.headers.Accept,'text/plain');
  assert.equal(options.redirect,'manual');
  return new Response('https://fixture.org/demo1',{headers:{'Content-Type':'text/plain'}});
 }),{alias:'demo1',shortUrl:'https://fixture.org/demo1'});
 assert.equal(await checkSourceView(base,'demo1',sourceToken(env,base,'view'),async(url,options)=>{
  assert.equal(options.headers['X-API-Key'],'fixture-view');
  assert.ok(!url.includes('fixture-view'));
  return response({data:{views:1}});
 }),1);
 await assert.rejects(checkSourceView(base,'demo1','',async()=>{throw Error('unexpected fetch');}),/Secret/);
 assert.throws(()=>normalizeSource({...base,view_header:'Host'}));
 assert.throws(()=>normalizeSource({...base,view_auth:'bearer',view_url:'https://fixture.org/view/{alias}?api={token}'}));
 assert.deepEqual(normalizeSource({...source,create_format:'json',create_auth:'query',view_auth:'query'}),source);
}

// A new provider with only a Quick Link endpoint needs no special-case code.
{
 const quick=normalizeSource({id:'new_quick',name:'New Quick fixture',host:'quick.example.org',create_url:'https://quick.example.org/st?apikey={token}&url={destination}&format=text',create_format:'text'});
 const env={LINK_PROVIDER_TOKEN_NEW_QUICK:'fixture-only',DB:{prepare:()=>({bind:()=>({first:async()=>({value:JSON.stringify(quick)})})})}};
 assert.equal(sourceReady(env,quick),true);assert.equal(viewReady(env,quick),false);
 assert.equal((await validateTaskSource(env,{link_source_id:quick.id,link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true},'link')).verification,'manual');
 const link=await createSourceLink(quick,'https://nhiemvu.click/verify-link?link_session=fixture','fixture-only',async()=>new Response('https://quick.example.org/newalias',{headers:{'Content-Type':'text/plain'}}));
 assert.equal(link.alias,'newalias');
 console.log('PASS: generic new Quick Link source works without View API or provider-specific code.');
}


 // Numeric-leading provider codes are valid across configuration, lookup and secrets.
{
 const numeric=normalizeSource({id:'2ktraffic',name:'2KTraffic',host:'2ktraffic.com',short_host:'2ktraffic.com',create_url:'https://2ktraffic.com/api/quicklink/api?api={token}&url={destination}',short_path:'shortenedUrl',alias_path:'slug'});
 assert.equal(numeric.id,'2ktraffic');
 assert.equal(secretName(numeric.id),'LINK_PROVIDER_TOKEN_2KTRAFFIC');
 const env={LINK_PROVIDER_TOKEN_2KTRAFFIC:'fixture-secret',DB:{prepare:()=>({bind:key=>({first:async()=>key==='link_source_config:2ktraffic'?{value:JSON.stringify(numeric)}:null})})}};
 assert.equal(sourceToken(env,numeric),'fixture-secret');
 assert.equal(sourceReady(env,numeric),true);
 assert.equal(viewReady(env,numeric),false);
 const cfg={link_source_id:numeric.id,link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true};
 assert.equal((await validateTaskSource(env,cfg,'link')).id,numeric.id);
 assert.deepEqual(await createSourceLink(numeric,'https://nhiemvu.click/','fixture-secret',async(url)=>{
  assert.equal(new URL(url).searchParams.get('api'),'fixture-secret');
  assert.equal(new URL(url).searchParams.get('url'),'https://nhiemvu.click/');
  return response({status:'success',shortenedUrl:'https://2ktraffic.com/vuot-link/abc1234',slug:'abc1234'});
 }),{alias:'abc1234',shortUrl:'https://2ktraffic.com/vuot-link/abc1234'});
 for(const id of ['2','_2traffic','2k-traffic','2k traffic','2k/traffic','__proto__']){
  assert.throws(()=>normalizeSource({...numeric,id}));
  assert.throws(()=>secretName(id));
 }
 console.log('PASS: digit-leading source code, secret, lookup, mock JSON link, manual review and invalid codes.');
}

{
 const keyword=normalizeSource({id:'pcs',name:'Pcs',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/tukhoa-dev.php?token={token}&url={destination}&url_duphong=https%3A%2F%2Fnhiemvu.click%2F',short_path:'url'});
 const destination='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 assert.deepEqual(await createSourceLink(keyword,destination,'fixture-secret',async(url,options)=>{
  const u=new URL(url);assert.equal(u.searchParams.get('url'),destination);assert.equal(u.searchParams.get('url_duphong'),'https://nhiemvu.click/');assert.equal(u.searchParams.get('token'),'fixture-secret');assert.equal(options.redirect,'manual');
  return response({status:'success',url:'https://phienchoso.com/abc123.tk'});
 }),{alias:'abc123',shortUrl:'https://phienchoso.com/abc123.tk'});
 for(const url of ['https://phienchoso.com/abc123.rv','https://phienchoso.com/abc123.tk?x=1','https://phienchoso.com/nested/abc123.tk','https://evil.org/abc123.tk'])await assert.rejects(createSourceLink(keyword,destination,'fixture-secret',async()=>response({status:'success',url})));
 await assert.rejects(createSourceLink(keyword,destination,'fixture-secret',async()=>response({status:'pending',url:'https://phienchoso.com/abc123.tk'})));
 assert.throws(()=>normalizeSource({...keyword,create_url:keyword.create_url.replace('https%3A%2F%2Fnhiemvu.click%2F','{destination}')}));
 assert.equal(autoRewardEnabled({LINK_PROVIDER_PAID_VIEW_CONFIRMED_PCS:'confirmed'},keyword),false);
 assert.equal(viewReady({},keyword),false);
 const env={LINK_PROVIDER_TOKEN_PCS:'fixture-secret',DB:{prepare:()=>({bind:key=>({first:async()=>key==='link_source_config:pcs'?{value:JSON.stringify(keyword)}:null})})}};
 const cfg={link_source_id:keyword.id,link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true};
 assert.deepEqual(await validateTaskSource(env,cfg,'link'),{id:keyword.id,creation:'api',verification:'manual'});
 await assert.rejects(validateTaskSource(env,{...cfg,link_source_verification:'api_auto'},'link'),/Admin đối soát/);
 console.log('PASS: Phiên Chợ Số keyword JSON, scoped .tk alias, safe fallback, manual review only; mock requests.');
}

{
 const renamed=normalizeSource({id:'my_az',name:'AZ tùy chọn',host:'azlink.io',short_host:'azlink.io',create_url:'https://azlink.io/st?apikey={token}&url={destination}&format=text'});
 assert.equal((await createSourceLink(renamed,'https://nhiemvu.click/','fixture',async()=>new Response('https://azlink.io/demo123',{headers:{'Content-Type':'text/plain'}}))).alias,'demo123');
 const independent=normalizeSource({...source,id:'phienchoso_tukhoa'});assert.equal(independent.host,'trafficvn.com');
 console.log('PASS: adapters use API configuration, not Admin-chosen source code.');
}

{
 const review=normalizeSource({id:'pcs_review_custom',name:'PCS loại RV',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/review-dev.php?token={token}&url={destination}&url_duphong=https%3A%2F%2Fnhiemvu.click%2F',short_path:'url'});
 const dest='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 assert.deepEqual(await createSourceLink(review,dest,'fixture-secret',async(url,options)=>{const u=new URL(url);assert.equal(u.pathname,'/review-dev.php');assert.equal(u.searchParams.get('url'),dest);assert.equal(u.searchParams.get('url_duphong'),'https://nhiemvu.click/');assert.equal(options.redirect,'manual');return response({status:'success',url:'https://phienchoso.com/fixture123.rv'});}),{alias:'fixture123',shortUrl:'https://phienchoso.com/fixture123.rv'});
 await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>response({status:'success',url:'https://phienchoso.com/fixture123.tk'})),/trả link \.tk nhưng API đã chọn yêu cầu \.rv/);
 for(const url of ['https://phienchoso.com/nested/abc.rv','https://phienchoso.com/abc.rv?x=1','https://evil.org/abc.rv'])await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>response({status:'success',url})));
 assert.equal(autoRewardEnabled({LINK_PROVIDER_PAID_VIEW_CONFIRMED_PCS_REVIEW_CUSTOM:'confirmed'},review),false);
 assert.throws(()=>normalizeSource({...review,view_url:'https://api.phienchoso.com/check?alias={alias}',view_path:'views'}));
 const env={LINK_PROVIDER_TOKEN_PCS_REVIEW_CUSTOM:'fixture-secret',DB:{prepare:()=>({bind:key=>({first:async()=>key==='link_source_config:'+review.id?{value:JSON.stringify(review)}:null})})}};
 const cfg={link_source_id:review.id,link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true};
 assert.deepEqual(await validateTaskSource(env,cfg,'link'),{id:review.id,creation:'api',verification:'manual'});
 await assert.rejects(validateTaskSource(env,{...cfg,link_source_verification:'api_auto'},'link'),/Admin đối soát/);
 console.log('PASS: separate PCS .rv Developer format, strict endpoint matching, manual review only.');
}

{
 const {getSource,profileSource,resolveSharedSecret,presentSource}=await import('../src/link-sources.js');
 const owner=normalizeSource({...source,id:'secret_owner'}),consumer=normalizeSource({...source,id:'secret_user',shared_secret_id:'secret_owner'});
 const rows=new Map([['link_source_config:secret_owner',owner],['link_source_config:secret_user',consumer]]);
 const env={LINK_PROVIDER_TOKEN_SECRET_OWNER:'fixture-shared',LINK_PROVIDER_TOKEN_SECRET_USER:'fixture-own',LINK_PROVIDER_TOKEN_SECRET_USER_VIEW:'fixture-view',DB:{prepare:()=>({bind:key=>({first:async()=>rows.has(key)?{value:JSON.stringify(rows.get(key))}:null})})}};
 assert.equal(sourceToken(env,consumer),'','unresolved sharing fails closed');
 const resolved=await getSource(env,'secret_user');assert.equal(sourceToken(env,resolved),'fixture-shared');
 assert.equal(presentSource(env,resolved).secret_name,'LINK_PROVIDER_TOKEN_SECRET_OWNER');
 assert.equal(sourceToken(env,resolved,'view'),'fixture-shared');
 const header=await resolveSharedSecret(env,normalizeSource({...consumer,view_auth:'header',view_header:'X-API-Key'}));assert.equal(sourceToken(env,header,'view'),'fixture-view');
 assert.equal(sourceToken(env,await resolveSharedSecret(env,profileSource(normalizeSource({...owner,shared_secret_id:owner.id}),'developer'))),'fixture-shared');
 assert.equal(sourceToken(env,await resolveSharedSecret(env,normalizeSource({...owner,shared_secret_id:owner.id}))), '');
 assert.equal(JSON.stringify(resolved),JSON.stringify(consumer),'runtime validation not serialized into attempt snapshots');
 rows.set('link_source_config:secret_owner',{...owner,host:'other.example.org',short_host:'other.example.org',create_url:'https://other.example.org/create?url={destination}',view_url:''});
 assert.equal(sourceToken(env,await getSource(env,'secret_user')),'');
 rows.set('link_source_config:secret_owner',{...owner,shared_secret_id:'third'});
 assert.equal(sourceToken(env,await getSource(env,'secret_user')),'');
 rows.delete('link_source_config:secret_owner');
 assert.equal(sourceToken(env,await getSource(env,'secret_user')),'');
 assert.equal(sourceToken(env,normalizeSource({...consumer,shared_secret_id:''})),'fixture-own');
 console.log('PASS: explicit shared base credentials, same-host only, no chains, separate view headers, fail closed.');
}

{
 const pcs=normalizeSource({id:'pcs_diag',name:'PCS test',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/tukhoa-dev.php?token={token}&url={destination}&url_duphong=https%3A%2F%2Fnhiemvu.click%2F',short_path:'url'});
 await assert.rejects(createSourceLink(pcs,'https://nhiemvu.click/','fixture-secret',async()=>response({status:'success',url:'https://phienchoso.com/abc.rv'})),/trả link \.rv nhưng API đã chọn yêu cầu \.tk/);
 await assert.rejects(createSourceLink(pcs,'https://nhiemvu.click/','fixture-secret',async()=>response({status:'success',url:'https://phienchoso.com/abc.tk?foo=private-value'})),e=>e.message.includes('query')&&!e.message.includes('private-value'));
 console.log('PASS: specific safe PCS format diagnostic; mismatches still rejected.');
}

{
 const keyword=normalizeSource({id:'pcs_site_fixture',name:'PCS keyword fixture',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/tukhoa-dev.php?token={token}&url={destination}&url_duphong=https%3A%2F%2Fnhiemvu.click%2F',short_path:'url'});
 const destination='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 const shortUrl='https://phienchoso.com/fixture123.tk?site=';
 assert.deepEqual(await createSourceLink(keyword,destination,'fixture-secret',async(url,options)=>{
   const u=new URL(url);assert.equal(u.searchParams.get('url'),destination);assert.equal(u.searchParams.get('url_duphong'),'https://nhiemvu.click/');assert.equal(options.redirect,'manual');
   return response({status:'success',url:shortUrl});
 }),{alias:'fixture123',shortUrl});
 for(const url of ['https://phienchoso.com/fixture123.tk?site=evil','https://phienchoso.com/fixture123.tk?site=&site=','https://phienchoso.com/fixture123.tk?site=&x=1','https://phienchoso.com/fixture123.rv?site=','https://evil.org/fixture123.tk?site=','https://phienchoso.com/fixture123.tk?site=#x'])await assert.rejects(createSourceLink(keyword,destination,'fixture-secret',async()=>response({status:'success',url})));
 const review=normalizeSource({...keyword,create_url:keyword.create_url.replace('tukhoa-dev.php','review-dev.php')});
 await assert.rejects(createSourceLink(review,destination,'fixture-secret',async()=>response({status:'success',url:'https://phienchoso.com/fixture123.rv?site='})));
 console.log('PASS: observed empty keyword site parameter preserved; alias and provider restrictions unchanged.');
}

{
 const template='https://api.phienchoso.com/tukhoa.php?token={token}&url={destination}';
 const quick=normalizeSource({id:'pcs_quick_fixture',name:'PCS Quick fixture',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:template,create_format:'redirect'});
 const dest='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 let calls=0;
 const url='https://phienchoso.com/fixture123.tk?site=';
 assert.deepEqual(await createSourceLink(quick,dest,'fixture-secret',async(raw,options)=>{calls++;const u=new URL(raw);assert.equal(u.pathname,'/tukhoa.php');assert.equal(u.searchParams.get('url'),dest);assert.equal(u.searchParams.get('token'),'fixture-secret');assert.equal(options.redirect,'manual');return new Response(null,{status:302,headers:{Location:url}});}),{alias:'fixture123',shortUrl:url});
 assert.equal(calls,1);
 for(const location of ['https://evil.org/fixture123.tk','https://phienchoso.com/fixture123.rv','https://phienchoso.com/fixture123.tk?site=fixture-secret','https://phienchoso.com/fixture-secret.tk','https://phienchoso.com/fixture123.tk?site=&x=1','https://nhiemvu.click/'])await assert.rejects(createSourceLink(quick,dest,'fixture-secret',async()=>new Response(null,{status:302,headers:{Location:location}})));
 await assert.rejects(createSourceLink(quick,dest,'fixture-secret',async()=>new Response('<script>location.href="test"</script>',{headers:{'Content-Type':'text/html'}})),/chuyển hướng HTTP/);
 await assert.rejects(createSourceLink(quick,dest,'fixture-secret',async()=>new Response(null,{status:302})),/chuyển hướng HTTP/);
 assert.deepEqual(normalizeSource({...quick,short_path:'url',alias_path:'data.alias'}),quick);
 assert.equal(normalizeSource({...quick,create_url:'https://api.phienchoso.com/tukhoa.php?url={destination}&token={token}'}).create_format,'redirect');
 assert.throws(()=>normalizeSource({...quick,view_url:'https://api.phienchoso.com/check?alias={alias}',view_path:'views'}),/API View/);
 assert.throws(()=>normalizeSource({...quick,create_format:'json',short_path:'url'}));
 assert.throws(()=>normalizeSource({...quick,create_url:template+'&url_duphong=https://evil.org'}));
 assert.throws(()=>normalizeSource({...quick,create_url:'https://api.phienchoso.com/review-dev.php?token={token}&url={destination}'}));
 console.log('PASS: PCS Keyword Quick accepts only one safe HTTP redirect and rejects unsupported or mismatched responses.');
}


// Label-only reconciliation, no real provider calls or paid views.
{
 const labeled=normalizeSource({id:'traffichub_fixture',name:'TrafficHub fixture',host:'system.traffichub.vn',create_url:'https://system.traffichub.vn/api/api?api_key={token}&type=url&url={destination}&label={label}',short_path:'shortenedUrl'});
 const seen=[];
 const mock=async raw=>{const u=new URL(raw);assert.equal(u.searchParams.get('api_key'),'fixture-secret');assert.equal(u.searchParams.get('url'),'https://nhiemvu.click/');const label=u.searchParams.get('label');assert.match(label,/^[A-HJ-NP-Z2-9]{6}$/);seen.push(label);return response({shortenedUrl:'https://system.traffichub.vn/s/fixture'+seen.length});};
 const reserved=new Map([['link_source_label:ABC234','old']]);
 const env={DB:{prepare:sql=>{assert.match(sql,/ON CONFLICT\(key\) DO NOTHING/);return {bind:(key,owner)=>({run:async()=>{if(reserved.has(key))return {meta:{changes:0}};reserved.set(key,owner);return {meta:{changes:1}};}})};}}};
 const candidates=['ABC234','DEF567','DEF567','XYZ789'];
 const a=await reserveSourceLabel(env,labeled,'first',()=>candidates.shift());
 const b=await reserveSourceLabel(env,labeled,'second',()=>candidates.shift());
 assert.equal(a,'DEF567');assert.equal(b,'XYZ789');assert.equal(reserved.get('link_source_label:ABC234'),'old');
 await assert.rejects(reserveSourceLabel(env,labeled,'third',()=>a),/Chưa cấp được nhãn/);
 for(let n=0;n<32;n++)assert.match(generateSourceLabel(),/^[A-HJ-NP-Z2-9]{6}$/);
 await assert.rejects(createSourceLink(labeled,'https://nhiemvu.click/','fixture-secret',mock),/Chưa cấp nhãn/);
 const first=await createSourceLink(labeled,'https://nhiemvu.click/','fixture-secret',mock,a);
 const second=await createSourceLink(labeled,'https://nhiemvu.click/','fixture-secret',mock,b);
 assert.equal(first.label,seen[0]);assert.equal(second.label,seen[1]);assert.notEqual(first.label,second.label);
 assert.throws(()=>normalizeSource({...labeled,view_url:'https://system.traffichub.vn/view/{alias}?label={label}',view_path:'views'}));
 for(const invalid of ['&label={label}&label=x','&name={label}','&label=prefix{label}','&label={label}&x={label}']){
  assert.throws(()=>normalizeSource({...labeled,create_url:labeled.create_url.replace('&label={label}',invalid)}));
 }
 const fixed=normalizeSource({...labeled,create_url:labeled.create_url.replace('{label}','test001')});
 const old=await createSourceLink(fixed,'https://nhiemvu.click/','fixture-secret',async raw=>{assert.equal(new URL(raw).searchParams.get('label'),'test001');return response({shortenedUrl:'https://system.traffichub.vn/s/fixed'});});
 assert.equal(old.label,undefined);
 console.log('PASS: independent unique reconciliation labels, strict placeholder placement, unchanged fixed labels.');
}

// Review Quick uses the existing keyword source's base token, never a second secret.
{
 const {resolveSharedSecret,presentSource}=await import('../src/link-sources.js');
 const owner=normalizeSource({id:'pcs_shared_owner',name:'PCS Keyword',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/tukhoa.php?token={token}&url={destination}',create_format:'redirect'});
 const review=normalizeSource({...owner,id:'pcs_review_quick',name:'PCS Review Quick',shared_secret_id:owner.id,create_url:owner.create_url.replace('tukhoa.php','review.php')});
 const env={LINK_PROVIDER_TOKEN_PCS_SHARED_OWNER:'fixture-secret',DB:{prepare:()=>({bind:key=>({first:async()=>key==='link_source_config:'+owner.id?{value:JSON.stringify(owner)}:key==='link_source_config:'+review.id?{value:JSON.stringify(review)}:null})})}};
 await resolveSharedSecret(env,review);
 assert.equal(sourceToken(env,review),'fixture-secret');
 assert.equal(presentSource(env,review).secret_name,'LINK_PROVIDER_TOKEN_PCS_SHARED_OWNER');
 assert.equal(presentSource(env,review).create_format,'json');
 assert.equal(review.short_path,'url');
 assert.deepEqual(normalizeSource({...review,create_format:'json'}),review);
 assert.equal(presentSource(env,review).create_ready,true);
 assert.equal(autoRewardEnabled({LINK_PROVIDER_PAID_VIEW_CONFIRMED_PCS_REVIEW_QUICK:'confirmed'},review),false);
 const dest='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 let calls=0;
 assert.deepEqual(await createSourceLink(review,dest,sourceToken(env,review),async(raw,opts)=>{
  calls++;const u=new URL(raw);assert.equal(u.pathname,'/review.php');assert.equal(u.searchParams.get('token'),'fixture-secret');assert.equal(u.searchParams.get('url'),dest);assert.equal(opts.redirect,'manual');
  return response({status:'success',url:'https://phienchoso.com/fixture123.rv'});
 }),{alias:'fixture123',shortUrl:'https://phienchoso.com/fixture123.rv'});
 assert.equal(calls,1);
 for(const url of ['https://phienchoso.com/fixture123.tk','https://evil.org/fixture123.rv','https://phienchoso.com/fixture123.rv?site=','https://phienchoso.com/fixture-secret.rv','https://nhiemvu.click/'])await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>response({status:'success',url})));
 await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>new Response(null,{status:302,headers:{Location:'https://phienchoso.com/fixture123.rv'}})));
 await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>response({status:'error',url:'https://phienchoso.com/fixture123.rv'})));
 assert.throws(()=>normalizeSource({...review,create_format:'text',short_path:'url'}));
 assert.throws(()=>normalizeSource({...review,view_url:'https://api.phienchoso.com/check?alias={alias}',view_path:'views'}));
 assert.throws(()=>normalizeSource({...review,create_url:review.create_url+'&url_duphong=https://nhiemvu.click/'}));
 const cfg={link_source_id:review.id,link_source_creation:'api',link_source_verification:'manual',review_mode:'manual',is_active:true};
 assert.deepEqual(await validateTaskSource(env,cfg,'link'),{id:review.id,creation:'api',verification:'manual'});
 await assert.rejects(validateTaskSource(env,{...cfg,link_source_verification:'api_auto'},'link'),/Admin đối soát/);
 console.log('PASS: PCS Review Quick strict JSON, legacy redirect correction, shared base credential, manual review only.');
}

// Only ordinary Review can read strictly valid JSON with a missing or text Content-Type.
{
 const review=normalizeSource({id:'pcs_review_mime',name:'PCS Review',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/review.php?token={token}&url={destination}',short_path:'url'});
 const dest='https://nhiemvu.click/verify-link?link_return=fixture&link_session=fixture';
 const payload=JSON.stringify({status:'success',url:'https://phienchoso.com/fixture123.rv'});
 for(const mime of ['text/html; charset=UTF-8','text/plain','']){
  let calls=0;
  const make=body=>{const r=new Response(body,{headers:mime?{'Content-Type':mime}:{}});if(!mime)r.headers.delete('content-type');return r;};
  assert.deepEqual(await createSourceLink(review,dest,'fixture-secret',async()=>{calls++;return make(payload);}),{alias:'fixture123',shortUrl:'https://phienchoso.com/fixture123.rv'});
  assert.equal(calls,1);
  await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>make('<html><script>alert(1)</script></html>')),/không phải JSON hợp lệ/);
  await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>make(JSON.stringify({status:'success',url:'https://phienchoso.com/fixture123.tk'}))));
  await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>make(JSON.stringify({status:'success',url:'https://evil.org/fixture123.rv'}))));
  await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>make(JSON.stringify({status:'error',url:'https://phienchoso.com/fixture123.rv'}))));
 }
 const developer=normalizeSource({...review,create_url:review.create_url.replace('review.php','review-dev.php')+'&url_duphong=https%3A%2F%2Fnhiemvu.click%2F'});
 await assert.rejects(createSourceLink(developer,dest,'fixture-secret',async()=>new Response(payload,{headers:{'Content-Type':'text/html'}})),/Content-Type JSON/);
 await assert.rejects(createSourceLink(review,dest,'fixture-secret',async()=>new Response(payload,{status:403,headers:{'Content-Type':'text/html'}})),/403/);
 console.log('PASS: Review ordinary JSON MIME compatibility, strict body and unchanged provider checks.');
}

{
 const dest='https://nhiemvu.click/verify-link?link_session=fixture';
 const fixture=normalizeSource({id:'link999',name:'Link999 fixture',host:'link999.app',short_host:'link999.app',create_url:'https://link999.app/api?api={token}&url={destination}&type=5',short_path:'shortenedUrl'});
 for(const format of ['json','text']){
  const config=normalizeSource({...fixture,create_format:format,...(format==='text'?{short_path:'',create_url:fixture.create_url+'&format=text'}:{})});
  const payload=url=>format==='text'?new Response(url,{headers:{'Content-Type':'text/plain'}}):response({status:'success',shortenedUrl:url});
  for(const scheme of ['http','https']){
   let calls=0;
   const result=await createSourceLink(config,dest,'fixture-secret',async(raw,opts)=>{
    calls++;const u=new URL(raw);assert.equal(u.protocol,'https:');assert.equal(u.hostname,'link999.app');assert.equal(u.searchParams.get('type'),'5');assert.equal(u.searchParams.get('url'),dest);assert.equal(opts.redirect,'manual');
    return payload(scheme+'://link999.app/test123');
   });
   assert.equal(calls,1);assert.deepEqual(result,{alias:'test123',shortUrl:'https://link999.app/test123'});
  }
  for(const bad of ['http://evil.org/test123','http://www.link999.app/test123','http://user@link999.app/test123','http://link999.app:80/test123','http://link999.app:8443/test123','http://link999.app/test123?x=1','http://link999.app/test123#frag','http://link999.app/','http://link999.app/fixture-secret','http://link999.app/%2f123','http://link999.app.evil.org/test123','ftp://link999.app/test123']){
   await assert.rejects(createSourceLink(config,dest,'fixture-secret',async()=>payload(bad)),e=>e instanceof SourceDiagnosticError&&!e.message.includes('fixture-secret'));
  }
 }
 assert.throws(()=>normalizeSource({...fixture,create_url:fixture.create_url.replace('https:','http:')}));
 assert.throws(()=>normalizeSource({...fixture,view_url:'http://link999.app/view/{alias}',view_path:'views'}));
 const future=normalizeSource({...fixture,id:'future',name:'Future provider',host:'api.future.org',short_host:'short.future.org',create_url:'https://api.future.org/create?api={token}&url={destination}'});
 assert.deepEqual(await createSourceLink(future,dest,'fixture-secret',async()=>response({shortenedUrl:'http://short.future.org/s/new123'})),{alias:'new123',shortUrl:'https://short.future.org/s/new123'});
 const keyword=normalizeSource({id:'fixture_pcs',name:'PCS fixture',host:'api.phienchoso.com',short_host:'phienchoso.com',create_url:'https://api.phienchoso.com/tukhoa.php?token={token}&url={destination}',create_format:'redirect'});
 assert.deepEqual(await createSourceLink(keyword,dest,'fixture-secret',async()=>new Response(null,{status:302,headers:{Location:'http://phienchoso.com/abc123.tk?site='}})),{alias:'abc123',shortUrl:'https://phienchoso.com/abc123.tk?site='});
 await assert.rejects(createSourceLink(keyword,dest,'fixture-secret',async()=>new Response(null,{status:302,headers:{Location:'http://phienchoso.com/abc123.rv'}})));
 console.log('PASS: Link999 type=5 and future sources normalize safe HTTP responses in JSON/TEXT/redirect, no HTTP requests or credential exposure.');
}
