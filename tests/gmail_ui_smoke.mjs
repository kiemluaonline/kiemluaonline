// Dependency-free renderer contracts. Browser behavior is tested separately with Chromium.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=await import('../public/gmail-submissions-ui.js');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fixture={id:'11111111-2222-4333-8444-555555555555',email_masked:'fi***re@gmail.com',status:'pending',created_at:'2026-12-01 01:00:00',received_at:null,credentials_expires_at:Date.now()+86400000,credentials_deleted_at:null,credentials_available:true,submitter_name:'<script>bad()</script>',submitter_email:'member@example.test',member_name:'<script>bad()</script>',user_name:'<script>bad()</script>',temporary_password:'MUST_NOT_RENDER_METADATA_SECRET',password:'MUST_NOT_RENDER_METADATA_SECRET',credential_ciphertext:'MUST_NOT_RENDER_CIPHERTEXT'};
const exports=Object.keys(ui);
const memberKey=exports.find(k=>/gmail.*page/i.test(k)&&!/admin/i.test(k));
const adminKey=exports.find(k=>/gmail.*page/i.test(k)&&/admin/i.test(k));
assert.ok(memberKey,'export a member page renderer');assert.ok(adminKey,'export an Admin page renderer');
const H={api:async()=>({submissions:[fixture],configured:true,retention_days:7,page:1,has_more:false}),esc:escape,heading:(a,b)=>'<h2>'+escape(a)+'</h2><p>'+escape(b)+'</p>',dt:v=>String(v??'—'),fmt:v=>String(v),state:{me:{user:{id:'member-fixture',role:'member'}},view:'gmail-submissions'}};
const member=await ui[memberKey](H),admin=await ui[adminKey](H);
for(const html of [member,admin]){
 assert.equal(typeof html,'string');assert.match(html,/Gmail/);assert.match(html,/fi\*\*\*re@gmail\.com/);
 assert.doesNotMatch(html,/MUST_NOT_RENDER_METADATA_SECRET|MUST_NOT_RENDER_CIPHERTEXT|<script>bad/);
 assert.doesNotMatch(html,/accounts\.google\.com\/signup|4\.200|4,200|tạo 4.?5|Đợi 3 ngày/i,'No task instructions, evasion advice, or invented reward');
}
assert.match(member,/type="password"/);assert.match(member,/type="email"/);assert.match(member,/type="checkbox"/);
assert.doesNotMatch(member,/value="MUST_NOT/);
const closed=await ui[memberKey]({...H,api:async()=>({submissions:[],configured:false,retention_days:7,page:1,has_more:false})});
assert.match(closed,/disabled/,'Cannot send without backend encryption configuration');
const empty=await ui[adminKey]({...H,api:async()=>({submissions:[],configured:true,retention_days:7,page:1,has_more:false})});assert.match(empty,/chưa|Chưa/);
const index=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');assert.match(index,/gmail-submissions\.css/);
console.log('PASS: Gmail member/Admin renderer separation, escaped metadata, no password/ciphertext in lists, unconfigured intake disabled, no invented instructions or reward.');
// Real exported submit handler: immediate clearing and stale-response isolation.
{
 const oldDocument=globalThis.document;
 globalThis.document={querySelectorAll:()=>[]};
 const inputs=[{value:'private@email.test'},{value:'test-private-password'}];
 const form={querySelectorAll:()=>inputs};
 const ctx={form,state:{view:'gmail-submissions',me:{user:{id:'member-A',role:'member'}}},toast:()=>{throw Error('stale response must not show feedback');},navigate:async()=>{throw Error('stale response must not navigate');}};
 let rejectFirst,captured;
 ctx.api=(path,method,body)=>{captured=JSON.parse(JSON.stringify(body));return new Promise((resolve,reject)=>{rejectFirst=reject;});};
 const b={email:'fixturemember@gmail.com',temporary_password:'  fixture-only-password  ',consent:'1'};
 const first=ui.handleGmailSubmit('gmail-submit',b,ctx);
 assert.equal(captured.temporary_password,'  fixture-only-password  ');
 assert.equal(b.temporary_password,'');assert.equal(b.email,'');assert.ok(inputs.every(n=>n.value===''));
 ui.clearGmailSecrets();ctx.state.view='profile';ctx.state.me.user.id='member-B';
 rejectFirst(Object.assign(new Error('old locked response'),{account_status:'suspended'}));
 assert.equal(await first,true,'old request may not propagate a suspension to a newer session');
 // A current request failure must still be visible to its caller and leave no secret input.
 ctx.state.view='gmail-submissions';ctx.api=()=>Promise.reject(new Error('current network failure'));
 await assert.rejects(ui.handleGmailSubmit('gmail-submit',{email:'fixturemember@gmail.com',temporary_password:'test-password',consent:'1'},ctx),/current network failure/);
 // A newer navigation wins even while the successful handler awaits its own page refresh.
 let toasts=0;ctx.toast=()=>{toasts++;};ctx.api=()=>Promise.resolve({message:'saved'});ctx.navigate=async()=>{ui.clearGmailSecrets();ctx.state.view='profile';};
 await ui.handleGmailSubmit('gmail-submit',{email:'fixturemember@gmail.com',temporary_password:'test-password',consent:'1'},ctx);
 assert.equal(toasts,0);
 globalThis.document=oldDocument;
 console.log('PASS: Immediate private-input/body cleanup, current errors retained, late suspension suppressed, newer navigation wins.');
}
