import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const observers=new Set();
class Node {
 constructor(tag='div'){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.disabled=false;}
 get isConnected(){return this===body||Boolean(this.parent?.isConnected);}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
 contains(n){return this===n||this.children.some(c=>c.contains(n));}
 closest(selector){return selector==='form,.admin-record,.cards-admin-item,.card,.modal,.auth-card'?this.parent:null;}
 matches(){return false;}
 querySelector(){return null;}
 insertAdjacentElement(_,node){this.parent.append(node);}
 setAttribute(){}
 focus(){}
 scrollIntoView(){}
}
const body=new Node('body'),app=new Node(),anchor=new Node('button');body.append(app);app.append(anchor);
const document={body,createElement:tag=>new Node(tag),addEventListener(){}};
class MutationObserver {constructor(fn){this.fn=fn;}observe(){observers.add(this);}disconnect(){observers.delete(this);}}
const context=vm.createContext({document,MutationObserver,app,window:{},Promise,Set});
const start=source.indexOf('let tlDialogAnchor=null;'),end=source.indexOf('// Giao diện dùng dữ liệu thật',start);
vm.runInContext(source.slice(start,end),context);
context.anchor=anchor;vm.runInContext('tlDialogAnchor=anchor',context);
const confirm=msg=>context.window.tlConfirm(msg),prompt=msg=>context.window.tlPrompt(msg);
const panels=()=>app.children.filter(n=>n.className==='tl-inline-dialog');
const first=confirm('Reject task');
for(let i=0;i<10;i++)assert.equal(await confirm('Reject task'),false);
assert.equal(await confirm('Approve other task'),false);assert.equal(await prompt('Other prompt'),null);
assert.equal(panels().length,1);
const ok=panels()[0].children.at(-1).children[1];ok.onclick();ok.onclick();
assert.equal(await first,true);assert.equal(panels().length,0);assert.equal(observers.size,0);
const canceled=confirm('Reject again');panels()[0].children.at(-1).children[0].onclick();assert.equal(await canceled,false);
const input=prompt('Reason');panels()[0].children[2].value='Test reason';panels()[0].children.at(-1).children[1].onclick();assert.equal(await input,'Test reason');
const follow=confirm('Continue');panels()[0].remove();for(const observer of [...observers])observer.fn();assert.equal(await follow,false);
const reopen=confirm('New request');panels()[0].children.at(-1).children[0].onclick();assert.equal(await reopen,false);
// Exercise actual review branch with mocked API and dialogs, no production data.
const reviewStart=source.indexOf("  if(act==='review'){"),reviewEnd=source.indexOf("  if(act==='allow-app-retry')",reviewStart);
const reviewBlock=source.slice(reviewStart,reviewEnd);
const lockSet=new Set();let decisionResolve,apiResolve,requests=0;
const approve={dataset:{id:'test-id',status:'approved'},disabled:false,isConnected:true};
const reject={dataset:{id:'test-id',status:'rejected'},disabled:false,isConnected:true};
const reviewContext=vm.createContext({reviewDecisionsPending:lockSet,tlActiveDialog:null,tlDialogAnchor:null,app:{querySelectorAll:()=>[approve,reject]},localizedConfirm:()=>new Promise(r=>{decisionResolve=r;}),api:()=>{requests++;return new Promise(r=>{apiResolve=r;});},toast(){},afterAction:async()=>{},encodeURIComponent});
const run=vm.runInContext('(async (act,el)=>{'+reviewBlock+'})',reviewContext);
let action=run('review',reject);
assert.equal(approve.disabled,true);assert.equal(reject.disabled,true);
await run('review',reject);await run('review',approve);assert.equal(requests,0);
decisionResolve(false);await action;assert.equal(lockSet.size,0);assert.equal(reject.disabled,false);
action=run('review',reject);decisionResolve(true);await new Promise(resolve=>setImmediate(resolve));assert.equal(requests,1);
await run('review',approve);await run('review',reject);assert.equal(requests,1);
apiResolve({ok:true});await action;assert.equal(lockSet.size,0);assert.equal(approve.disabled,false);
console.log('PASS: single shared confirmation, cancel/reopen, prompt sequence, detached panel, duplicate review decisions and API lock.');

const key=(type,name,id='')=>vm.runInContext('interactionKey('+[type,name,id].map(JSON.stringify).join(',')+')',context);
const acquire=k=>{context.key=k;return vm.runInContext('beginInteraction(key)',context);};
const pairs=[
 [['click','withdraw-admin','A'],['click','withdraw-admin','A']],
 [['submit','shop-order-provisional','A'],['submit','shop-order-reject','A']],
 [['submit','shop-order-estimate','A'],['submit','shop-order-resolve','A']],
 [['click','card-admin-approve','A'],['submit','card-deliver','A']],
 [['click','card-admin-hold','A'],['click','card-admin-reject','A']],
 [['click','shop-showcase-ready','A'],['click','shop-request-reject','A']],
 [['click','shop-request-reject','A'],['submit','shop-fulfill','A']],
 [['click','payout-account-delete','A'],['submit','payout-account','A']],
 [['click','review','A'],['click','allow-app-retry','A']],
 [['click','leave-link-return'],['submit','link-return-captcha']],
 [['submit','withdraw'],['submit','card-redeem']],
 [['submit','login'],['click','google-login']],
 [['click','delete-task','A'],['submit','admin-task','A']],
 [['click','delete-link-source','A'],['submit','link-source-save','A']],
 [['submit','shop-direct-request'],['submit','shop-direct-request']],
 [['submit','task-claim'],['submit','task-claim']],
 [['submit','gmail-task-submit'],['submit','gmail-task-submit']],
 [['click','checkin'],['click','checkin']],
 [['click','card-telegram-start'],['click','card-telegram-unlink']]
];
for(const [a,b] of pairs){
 const ka=key(...a),kb=key(...b);
 assert.equal(ka,kb,a[1]+' must share lock with '+b[1]);
 const release=acquire(ka);assert.equal(typeof release,'function');
 for(let i=0;i<10;i++)assert.equal(acquire(kb),null);
 release();const retry=acquire(kb);assert.equal(typeof retry,'function');release();assert.equal(acquire(ka),null);retry();
}
const firstRecord=acquire(key('submit','shop-order-resolve','A'));
const otherRecord=acquire(key('submit','shop-order-reject','B'));
assert.equal(typeof otherRecord,'function');firstRecord();otherRecord();
assert.match(source,/const releaseInteraction=beginInteraction\(interactionKey\('click',act/);
assert.match(source,/const releaseInteraction=beginInteraction\(interactionKey\('submit',kind/);
assert.match(source,/finally\{releaseInteraction\(\);\}/);
assert.match(source,/finally\{releaseInteraction\(\);if\(button&&button.isConnected\)/);
assert.match(source,/if\(button\?\.disabled\|\|tlActiveDialog\?\.panel.isConnected\)return/);
console.log('PASS: shared action/form locks, conflicting record operations, retry after release, independent records.');


 {
 // Real navigation function: previous content stays visible while a request is in flight.
 const navRoot={dataset:{renderedView:'admin-withdrawals'},innerHTML:'old records',children:[{}],isConnected:true,inert:false,querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){}};
 const status={hidden:true,textContent:'',append(node){this.retry=node;}};
 const user={id:'fixture',role:'admin'},me={user,balance:123};
 let requests=[],renders=0;
 const navCtx=vm.createContext({
  state:{me,view:'admin-withdrawals'},tlActiveDialog:null,clearGmailTaskContext(){},validMenu:(_,v)=>v,closeHeaderNotifications(){},overviewNoticePending:false,rememberMenu(){},
  ADMIN_NAV:[],NAV:[],syncSidebarSelection(){},fmt:String,
  document:{getElementById:id=>id==='viewContent'?navRoot:id==='viewLoadStatus'?status:null,createElement:()=>({dataset:{}})},
  api:async()=>me,page:v=>new Promise((resolve,reject)=>requests.push({v,resolve,reject})),
  prepareAdminPage(){renders++;},refreshHeaderNotifications:async()=>{},rememberStartupRole(){},renderHome(){},renderLocked(){},
 });
 vm.runInContext(source.slice(source.indexOf('let navigationSequence=0;'),source.indexOf('async function page(view)')),navCtx);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const nav1=navCtx.navigate('admin-withdrawals');
 await tick();assert.equal(navRoot.innerHTML,'old records');assert.equal(navRoot.inert,true);
 requests[0].resolve('updated records');await nav1;assert.equal(navRoot.innerHTML,'updated records');assert.equal(navRoot.inert,false);
 const nav2=navCtx.navigate('admin-withdrawals');await tick();requests[1].reject(new Error('network down'));await nav2;
 assert.equal(navRoot.innerHTML,'updated records');assert.equal(navRoot.inert,true);assert.equal(status.retry.dataset.go,'admin-withdrawals');
 const nav3=navCtx.navigate('admin-tasks');await tick();
 const nav4=navCtx.navigate('admin-withdrawals');await tick();
 requests[3].resolve('latest records');await nav4;requests[2].resolve('outdated tasks');await nav3;
 assert.equal(navRoot.innerHTML,'latest records');assert.equal(navRoot.inert,false);assert.equal(renders,2);
 // Card rejection: short reason is explained, cancellation never calls API, valid reason needs confirmation.
 const cardSource=readFileSync(new URL('../public/card-redemptions-ui.js',import.meta.url),'utf8');
 let reason='',confirmed=false,cardCalls=0,cardNotice='';
 const cardCtx=vm.createContext({window:{tlPrompt:async()=>reason,tlConfirm:async()=>confirmed},encodeURIComponent});
 vm.runInContext(cardSource.slice(cardSource.indexOf('const ask='),cardSource.indexOf('const ask=')+cardSource.slice(cardSource.indexOf('const ask=')).indexOf('\n'))+'\n'+cardSource.slice(cardSource.indexOf('export async function handleCardAction'),cardSource.indexOf('export async function handleCardSubmit')).replace('export async function','async function'),cardCtx);
 const cardEl={dataset:{id:'fixture-card'},isConnected:true};
 const cardDeps={api:async(path,method,body)=>{cardCalls++;assert.equal(body.action,'rejected');return {message:'OK'};},toast:msg=>{cardNotice=msg;},navigate:async()=>{}};
 await cardCtx.handleCardAction('card-admin-reject',cardEl,cardDeps);assert.match(cardNotice,/6 ký tự/);assert.equal(cardCalls,0);
 reason='Test reason';await cardCtx.handleCardAction('card-admin-reject',cardEl,cardDeps);assert.equal(cardCalls,0);
 confirmed=true;await cardCtx.handleCardAction('card-admin-reject',cardEl,cardDeps);assert.equal(cardCalls,1);
 console.log('PASS: keep page on refresh, safe retry, navigation race and card rejection validation.');

}
