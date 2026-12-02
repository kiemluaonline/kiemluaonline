// Actual inline frontend helpers, fake DOM/API only. No production data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const privateInput={value:'secret',defaultValue:'secret',removeAttribute(k){this.removed=k;}};
const root={innerHTML:'',querySelectorAll:()=>[privateInput],querySelector:()=>null};
const state={view:'tasks',me:{user:{id:'member'}},memberTasks:[{id:'gmail-task',title:'Gmail <test>',description:'Admin instructions <literal>',reward:731}],attempt:null};
let resolveApi,rejectApi,posted,resultShown;
const ctx=vm.createContext({state,navigationSequence:1,document:{getElementById:()=>root,querySelectorAll:()=>[privateInput]},esc,fmt:String,
 field:(name,label,value,attrs)=>`<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`,select:()=>'<select></select>',
 api:(path,method,body)=>{posted=JSON.parse(JSON.stringify({path,method,body}));return new Promise((res,rej)=>{resolveApi=res;rejectApi=rej;});},
 refreshMe:async()=>{},navigate:async()=>{ctx.navigationSequence++;},renderTaskResultModal:r=>{resultShown=r;}});
vm.runInContext(source.slice(source.indexOf('let gmailClaimPending='),source.indexOf('function taskForm('))+source.slice(source.indexOf('let gmailStartPending='),source.indexOf('function renderAttemptModal(')),ctx);
const credentials={gmail_credentials:{email:'fixture@gmail.com',temporary_password:'TEST <img onerror="bad"> & password'}};
const html=ctx.gmailReviewCredentials(credentials);
assert.match(html,/type="text" readonly/);assert.ok(html.includes(esc(credentials.gmail_credentials.temporary_password)));assert.ok(!html.includes('<img'));
assert.doesNotMatch(html,/reveal|gmail-hide|type="password"/);
ctx.clearGmailTaskInputs();assert.equal(privateInput.value,'');assert.equal(privateInput.defaultValue,'');assert.equal(privateInput.removed,'value');
const adminForm=ctx.gmailTaskForm();assert.match(adminForm,/name="category" value="gmail"/);assert.match(adminForm,/name="review_mode" value="manual"/);assert.match(adminForm,/name="reward" value=""/);
const attempt={attempt_id:'attempt',taskId:'gmail-task',category:'gmail'};state.attempt=attempt;
ctx.renderGmailTaskModal(attempt);assert.match(root.innerHTML,/data-gmail-claim/);assert.match(root.innerHTML,/Thưởng khi được duyệt/);assert.match(root.innerHTML,/731 Lúa/);assert.match(root.innerHTML,/type="password"/);assert.match(root.innerHTML,/Admin instructions &lt;literal&gt;/);assert.doesNotMatch(root.innerHTML,/CAPTCHA|turnstile|retention|7 ngày|4200/);
const form={querySelectorAll:()=>[privateInput]},body={gmail_email:'fixture@gmail.com',gmail_password:'test-only-password',gmail_consent:'1'};
const pending=ctx.submitGmailTaskClaim(attempt,body,form);assert.equal(posted.path,'/api/tasks/gmail-task/submit');assert.equal(posted.body.gmail_password,'test-only-password');assert.equal(posted.body.gmail_consent,true);assert.equal(body.gmail_password,'');assert.equal(privateInput.value,'');
resolveApi({status:'pending',reward:731});await pending;assert.equal(resultShown.status,'pending');assert.equal(state.attempt,null);
// A delayed rejection must not render/throw against a newer navigation/session.
state.attempt=attempt;state.view='tasks';const late=ctx.submitGmailTaskClaim(attempt,{gmail_email:'fixture@gmail.com',gmail_password:'test-only-password',gmail_consent:'1'},form);ctx.navigationSequence++;state.view='profile';rejectApi(new Error('OLD_ERROR'));await late;assert.equal(state.view,'profile');
// Same-view error stays at the form and clears both private inputs.
state.attempt=attempt;state.view='tasks';const failed=ctx.submitGmailTaskClaim(attempt,{gmail_email:'fixture@gmail.com',gmail_password:'test-only-password',gmail_consent:'1'},form);rejectApi(new Error('NETWORK_TEST'));await assert.rejects(failed,/NETWORK_TEST/);assert.equal(privateInput.value,'');
assert.match(source,/\['gmail','✉ Gmail'\]/);assert.match(source,/\['app','link','gmail'\]\.includes\(t.category\)/);assert.match(source,/gmail:'Gmail'/);
console.log('PASS: Gmail actual UI helpers, direct escaped Admin values, normal task form, pending result, clearing and stale/error response guards.');
