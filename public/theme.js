/* Theme preference is local to this browser. No API calls or account changes. */
(function(){
 const key='tram-lua.theme.v1',root=document.documentElement;
 let saved;
 try{saved=localStorage.getItem(key);}catch{}
 const valid=v=>v==='light'||v==='dark';
 let theme=valid(saved)?saved:'light';
 function sync(){
  root.dataset.theme=theme;
  const dark=theme==='dark';
  document.querySelectorAll('[data-theme-toggle]').forEach(button=>button.setAttribute('aria-pressed',String(dark)));
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta)meta.content=dark?'#102820':'#103f32';
 }
 function set(next){
  if(!valid(next))return;
  theme=next;
  try{localStorage.setItem(key,next);}catch{}
  sync();
 }
 root.dataset.theme=theme;
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-theme-toggle]');
  if(button){event.preventDefault();set(theme==='dark'?'light':'dark');}
 });
 document.addEventListener('DOMContentLoaded',sync);
 window.addEventListener('storage',event=>{
  if(event.key===key&&valid(event.newValue)){theme=event.newValue;sync();}
 });
 window.TramTheme={sync, get current(){return theme;}};
})();