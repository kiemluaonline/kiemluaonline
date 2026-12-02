import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const js=read('mobile-viewport.js'),css=read('mobile-viewport.css'),html=read('index.html');
const original='width=device-width, initial-scale=1, viewport-fit=cover';
function boot({type='reload',scale=3,touch=true,focused=false,hidden=false}={}){
 const viewport={content:original},visual={scale},events={},timers=[];
 const window={visualViewport:visual,matchMedia:()=>({matches:touch}),addEventListener:(n,fn)=>events[n]=fn,setTimeout:fn=>timers.push(fn)};
 const document={querySelector:()=>viewport,hidden,activeElement:{matches:()=>focused}};
 runInNewContext(js,{window,document,performance:{getEntriesByType:()=>[{type}]}});
 return {viewport,visual,events,timers,show:persisted=>events.pageshow?.({persisted})};
}
let t=boot();t.show(false);assert.match(t.viewport.content,/maximum-scale=1/);
t.visual.scale=1;t.timers.shift()();assert.equal(t.viewport.content,original);t.timers.shift()();assert.equal(t.viewport.content,original);
t=boot({type:'navigate'});t.show(false);assert.equal(t.viewport.content,original);assert.equal(t.timers.length,0);
t.show(true);assert.match(t.viewport.content,/maximum-scale=1/);t.timers.shift()();assert.equal(t.viewport.content,original);
for(const opts of [{scale:1},{focused:true},{hidden:true},{touch:false}]){
 t=boot(opts);t.show(false);assert.equal(t.viewport.content,original);
}
t=boot();t.events.pointerdown();t.show(false);assert.equal(t.viewport.content,original);
t=boot();t.show(false);t.timers.shift()();t.events.touchstart();t.timers.shift()();assert.equal(t.viewport.content,original);
assert.match(css,/font-size:max\(16px,1em\)/);
assert.match(css,/touch-action:manipulation/);
assert.doesNotMatch(css,/touch-action:\s*none/);
assert.match(html,/viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
assert.ok(html.indexOf('/mobile-viewport.css?')>html.indexOf('/theme.css?'));
assert.doesNotMatch(js,/location\.|fetch\(|innerHTML|localStorage|sessionStorage/);
console.log('PASS: mobile reload zoom recovery, preserved user gestures, no navigation or state changes.');
