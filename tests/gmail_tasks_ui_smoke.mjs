// Actual inline frontend helpers, fake DOM/API only. No production data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {adminToggle} from '../public/link-race-ui.js';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const privateInput={value:'secret',defaultValue:'secret',removeAttribute(k){this.removed=k;}};
const root={innerHTML:'',querySelectorAll:()=>[privateInput],querySelector:()=>null};
const state={view:'tasks',taskFilter:'gmail',me:{user:{id:'member'}},memberTasks:[],attempt:null};
let resolveApi,rejectApi,posted,feedback;
const ctx=vm.createContext({state,navigationSequence:1,document:{getElementById:()=>null,querySelectorAll:()=>[privateInput]},esc,adminToggle,fmt:String,dt:String,chip:s=>'<span>'+s+'</span',
 field:(name,label,value,attrs)=>`<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`,select:()=>'<select></select>',
 inlineToast:(_form,msg)=>{feedback=msg;},
 api:(path,method,body)=>{posted=JSON.parse(JSON.stringify({path,method,body}));return new Promise((res,rej)=>{resolveApi=res;rejectApi=rej;});}});
vm.runInContext(source.slice(source.indexOf('function clearGmailTaskInputs('),source.indexOf('function taskForm('))+source.slice(source.indexOf('let gmailHistoryRequest='),source.indexOf('function renderAttemptModal(')),ctx);
const credentials={gmail_credentials:{email:'fixture@gmail.com',temporary_password:'TEST <img onerror="bad"> & password'}};
const html=ctx.gmailReviewCredentials(credentials);assert.match(html,/type="text" readonly/);assert.ok(html.includes(esc(credentials.gmail_credentials.temporary_password)));assert.ok(!html.includes('<img'));assert.doesNotMatch(html,/reveal|gmail-hide|type="password"/);
ctx.clearGmailTaskInputs();assert.equal(privateInput.value,'');assert.equal(privateInput.defaultValue,'');assert.equal(privateInput.removed,'value');
const admin=ctx.gmailTaskForm();assert.match(admin,/name="gmail_daily_limit"/);assert.match(admin,/Chọn Không giới hạn/);assert.doesNotMatch(admin,/Mỗi ngày một lần|Mỗi người một lần/);assert.match(admin,/name="review_mode" value="manual"/);assert.match(admin,/role="switch" name="is_active"/);
const task={id:'gmail-task',title:'Gmail <test>',description:'Admin instructions <literal>',reward:731,my_status:'pending'};
const formHtml=ctx.renderGmailSubmissionForm(task);assert.match(formHtml,/data-form="gmail-task-submit"/);assert.match(formHtml,/731 Lúa/);assert.match(formHtml,/Admin instructions &lt;literal&gt;/);assert.match(formHtml,/type="password"/);assert.match(formHtml,/Gửi đúng mật khẩu và đăng xuất ngay sau khi gửi/);assert.match(formHtml,/Không thay đổi mật khẩu cho đến khi nhiệm vụ được duyệt/);assert.doesNotMatch(formHtml,/type="checkbox"|Tôi tạo tài khoản này/);assert.doesNotMatch(formHtml,/modal|start-task|1\/1|progressbar|task-card-modern-track/);
const hist=ctx.renderGmailTaskHistory({submissions:[{id:'one',title:'Test',gmail_email:'fixture@gmail.com',status:'pending',reward:731,created_at:'now'}],page:1,has_more:false});assert.match(hist,/fixture@gmail.com/);assert.match(hist,/pending/);assert.doesNotMatch(hist,/password|GMAIL_PROOF/);
const form={dataset:{taskId:'gmail-task'},isConnected:true,reset(){this.resetDone=true;},querySelectorAll:()=>[privateInput]},body={gmail_email:'fixture@gmail.com',gmail_password:'test-only-password'};
const pending=ctx.submitGmailTaskForm(form,body);assert.equal(posted.path,'/api/tasks/gmail-task/submit');assert.equal(posted.body.gmail_password,'test-only-password');assert.equal(posted.body.gmail_consent,true);assert.ok(!('attempt_id' in posted.body));assert.equal(body.gmail_password,'');assert.equal(privateInput.value,'');
resolveApi({id:'proof',status:'pending',reward:731});await pending;assert.ok(form.resetDone);assert.match(feedback,/có thể tiếp tục gửi/);
const late=ctx.submitGmailTaskForm(form,{gmail_email:'fixture@gmail.com',gmail_password:'test-only-password'});ctx.navigationSequence++;state.view='profile';rejectApi(new Error('OLD_ERROR'));await late;assert.equal(state.view,'profile');
state.view='tasks';const failed=ctx.submitGmailTaskForm(form,{gmail_email:'fixture@gmail.com',gmail_password:'test-only-password'});rejectApi(new Error('NETWORK_TEST'));await assert.rejects(failed,/NETWORK_TEST/);assert.equal(privateInput.value,'');
assert.match(source,/if\(state.taskFilter==='gmail'\)return gmailTasksPage\(\)/);assert.doesNotMatch(source,/renderGmailTaskModal|submitGmailTaskClaim|gmailStartPending/);
// Clipboard behavior uses the exact existing field, without duplicating credentials.
assert.equal((html.match(/data-action="copy-gmail"/g)||[]).length,2);assert.doesNotMatch(html,/data-value=/);
let copiedValue,selected=false;
const copyInput={isConnected:true,value:'  TEST-only <>& password  ',focus(){},select(){selected=true;},setSelectionRange(a,b){assert.equal(a,0);assert.equal(b,this.value.length);}};
ctx.navigator={clipboard:{writeText:async value=>{copiedValue=value;}}};
assert.equal(await ctx.copyGmailCredential(copyInput),true);assert.equal(copiedValue,copyInput.value);assert.equal(selected,false);
ctx.navigator={};ctx.document.execCommand=command=>{assert.equal(command,'copy');return true;};
assert.equal(await ctx.copyGmailCredential(copyInput),true);assert.equal(selected,true);
ctx.navigator={clipboard:{writeText:async()=>{throw new Error('TEST_DENIED');}}};ctx.document.execCommand=()=>false;
assert.equal(await ctx.copyGmailCredential(copyInput),false);
copyInput.isConnected=false;copiedValue=undefined;ctx.navigator={clipboard:{writeText:async value=>{copiedValue=value;}}};assert.equal(await ctx.copyGmailCredential(copyInput),false);assert.equal(copiedValue,undefined);
copyInput.isConnected=true;copyInput.value='';assert.equal(await ctx.copyGmailCredential(copyInput),false);
console.log('PASS: Gmail inline form without start/quota/progress gate, own history, direct escaped Admin values, isolated submit cleanup, pending feedback and stale/error guards.');
