import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const js=read('theme.js'),css=read('theme.css'),html=read('index.html'),app=read('app.js');
function boot(initial,blocked=false){
 const attrs={},events={},windowEvents={},data=new Map(initial?[['tram-lua.theme.v1',initial]]:[]);
 const root={dataset:{}},meta={content:''},button={setAttribute:(k,v)=>attrs[k]=v};
 const document={documentElement:root,querySelectorAll:()=>[button],querySelector:()=>meta,addEventListener:(n,fn)=>events[n]=fn};
 const window={addEventListener:(n,fn)=>windowEvents[n]=fn};
 const localStorage={getItem:k=>{if(blocked)throw Error('blocked');return data.get(k);},setItem:(k,v)=>{if(blocked)throw Error('blocked');data.set(k,v);}};
 runInNewContext(js,{document,window,localStorage});
 events.DOMContentLoaded();
 return {root,attrs,meta,data,window,windowEvents,click:()=>events.click({target:{closest:()=>button},preventDefault(){}})};
}
let t=boot();
assert.equal(t.root.dataset.theme,'light');assert.equal(t.attrs['aria-pressed'],'false');
t.click();assert.equal(t.root.dataset.theme,'dark');assert.equal(t.attrs['aria-pressed'],'true');assert.equal(t.data.get('tram-lua.theme.v1'),'dark');assert.equal(t.meta.content,'#102820');
const reload=boot(t.data.get('tram-lua.theme.v1'));assert.equal(reload.window.TramTheme.current,'dark');reload.click();assert.equal(reload.root.dataset.theme,'light');
t.windowEvents.storage({key:'tram-lua.theme.v1',newValue:'light'});assert.equal(t.root.dataset.theme,'light');
t.windowEvents.storage({key:'tram-lua.theme.v1',newValue:'invalid'});assert.equal(t.root.dataset.theme,'light');
const denied=boot(undefined,true);denied.click();assert.equal(denied.root.dataset.theme,'dark');
assert.match(html,/data-theme-toggle/);assert.match(html,/\/theme\.js\?v=/);assert.match(html,/\/theme\.css\?v=/);
assert.ok(html.indexOf('/theme.js?')<html.indexOf('/style.css?'));
assert.ok(html.indexOf('/theme.css?')>html.indexOf('/member-sample-a.css?'));
assert.match(app,/\$\{themeToggle\(\)\}\s*<button type="button" class="header-icon-button"/);
assert.match(app,/window\.TramTheme\?\.sync\(\)/);
assert.match(css,/html\[data-theme="dark"\]\{color-scheme:dark/);
assert.match(css,/html\[data-theme="dark"\] \.layout \.content \.task-card-modern\{/);
assert.match(css,/html\[data-theme="dark"\] \.theme-toggle \.theme-sun\{display:block\}/);
assert.match(css,/html\[data-theme="dark"\] \.theme-toggle \.theme-moon\{display:none\}/);
assert.doesNotMatch(css,/filter:\s*invert\(/);
assert.doesNotMatch(js,/fetch\(|location\.reload\(|innerHTML/);
console.log('PASS: light/dark persistence, storage denial, cross-tab sync, accessible controls and no page reload or API changes.');

const palette=css.slice(css.indexOf('/* Approved 2026-12-02 palette:'));
assert.ok(palette.startsWith('/* Approved 2026-12-02 palette:'));
for(const [token,value] of Object.entries({'night-bg':'#111827','night-card':'#1d2939','night-ink':'#f0f5fa','night-muted':'#b4c0cd','night-gold':'#f7d88b','night-gold-bg':'#3c3426','night-paid':'#173b33'}))assert.ok(palette.includes('--'+token+':'+value),token);
assert.match(palette,/\.task-stat:last-child,[\s\S]*?\.task-security-compact\.card\{background:var\(--night-card\)/);
assert.match(palette,/\.task-card-link-premium\{background:var\(--night-card\)/);
assert.doesNotMatch(palette,/(?:^|[;{])\s*(?:width|height|min-height|max-height|padding|margin|display|gap|font-size|position|transform|flex|grid-template-columns)\s*:/m);
assert.doesNotMatch(palette,/\.task-card-modern-track[^{}]*>\s*span\s*\{/);
function luminance(hex){
 const rgb=hex.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
for(const [fg,bg] of [['#f0f5fa','#111827'],['#f0f5fa','#1d2939'],['#b4c0cd','#1d2939'],['#f7d88b','#3c3426'],['#8ee5bb','#173b33'],['#ff7995','#1d2939']]){
 const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,fg+' / '+bg);
}
console.log('PASS: approved navy palette, contrast and color-only changes.');
