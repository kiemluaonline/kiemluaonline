/* Mobile viewport recovery. No navigation, form resets, or API requests. */
(function(){
 const viewport=document.querySelector('meta[name="viewport"]');
 const visual=window.visualViewport;
 if(!viewport||!visual||!window.matchMedia('(any-pointer: coarse)').matches)return;
 const original=viewport.content;
 let restoring=false,interacted=false;
 const mark=()=>{interacted=true;};
 // Only attempt a reset on explicit reload/history restoration, never while
 // the user is reading, typing, or intentionally pinching in a live page.
 for(const name of ['pointerdown','touchstart','keydown'])window.addEventListener(name,mark,{capture:true,passive:true});
 function restore(){
  if(restoring||interacted||!(visual.scale>1.05)||document.hidden)return;
  const focused=document.activeElement;
  if(focused?.matches('input,textarea,select,[contenteditable="true"]'))return;
  restoring=true;
  // Some mobile browsers honor this transient constraint; iOS may ignore it.
  // Always restore the accessible original viewport, even if reset fails.
  viewport.content=original+', maximum-scale=1';
  window.setTimeout(()=>{
   viewport.content=original;
   restoring=false;
  },120);
 }
 window.addEventListener('pageshow',event=>{
  const reload=performance.getEntriesByType?.('navigation')?.[0]?.type==='reload';
  if(!reload&&!event.persisted)return;
  if(event.persisted)interacted=false;
  restore();
  // Browser history can restore the scale just after pageshow.
  window.setTimeout(restore,220);
 },{passive:true});
})();