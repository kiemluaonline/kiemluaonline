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
 closest(selector){return selector==='form,.card,.modal,.auth-card'?this.parent:null;}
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
