'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {environment,watch}=require('./helpers/dom.cjs');
function fixture(bad=false) {
 const e=environment('https://www.youtube.com/watch?v=a'); const first=watch(e,bad); e.doc.documentElement.append(first.w); e.load('core/page-state.js'); e.load('layout/player.js');
 const sync=e.win.PropanYouTube.playerSync; const state={pageKind:'watch',watchMode:'standard',url:e.doc.location.href}; const metrics={playerWidth:800};
 const check=(w=first.w,didWrite=false)=>{sync.scheduleCheck(e.doc,state,metrics,w,{didWrite}); e.clock.frames();};
 return {...e,...first,sync,state,metrics,check};
}
test('AUD-02 successful cache invalidates when Watch owner changes at identical URL and width',()=>{
 const e=fixture(); e.check(); assert.equal(e.sync.getDiagnostics().status,'ok'); const next=watch(e,true); e.w.isConnected=false; e.doc.documentElement.children=[next.w]; e.check(next.w);
 assert.equal(e.sync.getDiagnostics().status,'recovering'); assert.equal(e.sync.getDiagnostics().checkCount,2);
});
test('inner player, outer frame and controls identity changes invalidate successful cache',()=>{
 for (const part of ['player','outer','controls']) {
  const e=fixture(); e.check(); const next=watch(e,true);
  if(part==='player') {e.outer.children=[next.player]; next.player.parentNode=e.outer;}
  if(part==='outer') {e.w.children=[next.outer]; next.outer.parentNode=e.w;}
  if(part==='controls') {e.player.queries.set('.ytp-chrome-bottom',[next.controls]);}
  e.check(); assert.equal(e.sync.getDiagnostics().status,'recovering',part);
 }
});
test('missing or zero-size controls never preserve an ok diagnostic; hydration can recheck',()=>{
 for (const missing of [true,false]) {
  const e=fixture(); e.check(); if(missing) e.player.queries.set('.ytp-chrome-bottom',[]); else e.controls.rect.width=0;
  e.check(); assert.equal(e.sync.getDiagnostics().status,'unmeasurable'); const n=e.sync.getDiagnostics().checkCount;
  e.player.queries.set('.ytp-chrome-bottom',[e.controls]); e.controls.rect.width=776; e.check(); assert.equal(e.sync.getDiagnostics().status,'ok'); assert.equal(e.sync.getDiagnostics().checkCount,n+1);
 }
});
test('successful unchanged owner skips a redundant measurement',()=>{ const e=fixture(); e.check(); e.check(); assert.equal(e.sync.getDiagnostics().checkCount,1); });
test('recovery is bounded to one resize per identity/key, with stable mismatch after retries',()=>{
 const e=fixture(true); e.check(); e.clock.tick(180); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1); e.clock.tick(200); assert.equal(e.sync.getDiagnostics().status,'mismatch');
 for(let i=0;i<20;i++) {e.check(); e.clock.tick(500);} assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1); assert.equal(e.sync.getDiagnostics().status,'mismatch'); assert.equal(e.clock.jobs.size,0);
});
test('pending recovery cannot target a replaced inner player',()=>{
 const e=fixture(true); e.check(); const next=watch(e,true); e.outer.children=[next.player]; next.player.parentNode=e.outer; e.clock.tick(500);
 assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0); assert.notEqual(e.sync.getDiagnostics().status,'ok');
});
test('verification checks current mode, URL and owner before reporting success',()=>{
 for(const transition of ['theater','fullscreen','native-fullscreen','navigation','inner','hidden']) {
  const e=fixture(true); e.check(); e.clock.tick(180); e.player.rect.width=800; e.controls.rect.width=776;
  if(transition==='theater') e.w.setAttribute('theater','');
  if(transition==='fullscreen') e.doc.fullscreenElement=e.w;
  if(transition==='native-fullscreen') e.player.classList={contains:name=>name==='ytp-fullscreen'};
  if(transition==='navigation') e.doc.location=new URL('https://www.youtube.com/watch?v=b');
  if(transition==='inner') {const next=watch(e); e.outer.children=[next.player]; next.player.parentNode=e.outer;}
  if(transition==='hidden') e.doc.hidden=true;
  e.clock.tick(200); assert.notEqual(e.sync.getDiagnostics().status,'ok',transition);
 }
});
test('known stale video fallback is ineligible; missing video-id permits hydration',()=>{
 const e=fixture(true); e.w.setAttribute('video-id','old'); e.check(); e.clock.tick(1000); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0); assert.notEqual(e.sync.getDiagnostics().status,'ok');
 e.w.removeAttribute('video-id'); e.check(); e.clock.tick(180); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1);
});
test('detached prefound Watch does not authorize recovery against another stale instance',()=>{
 const e=fixture(true); e.w.isConnected=false; const stale=watch(e,true); stale.w.setAttribute('video-id','old'); e.doc.documentElement.children=[stale.w]; e.check(); e.clock.tick(1000); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0);
});
test('cancel clears timers and diagnostic, and hidden work can recover after resume',()=>{
 const e=fixture(true); e.check(); e.doc.hidden=true; e.clock.tick(500); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0); e.sync.cancel();
 assert.equal(e.sync.getDiagnostics().status,'idle'); assert.equal(e.clock.jobs.size,0); e.doc.hidden=false; e.check(); e.clock.tick(180); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1);
});
test('stale post-layout callback cannot schedule work after cancellation',()=>{
 const e=fixture(true); e.sync.scheduleCheck(e.doc,e.state,e.metrics,e.w,{didWrite:true}); const callback=[...e.clock.jobs.values()][0].fn; e.sync.cancel(); callback(); e.clock.tick(1000); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0);
});
test('an explicit geometry/player signal schedules a fresh check and stops claiming ok while pending',()=>{
 const e=fixture();e.check();e.player.rect.width=700;e.controls.rect.width=676;
 e.sync.scheduleCheck(e.doc,e.state,e.metrics,e.w,{didWrite:true});assert.equal(e.sync.getDiagnostics().status,'pending');e.clock.frames();assert.equal(e.sync.getDiagnostics().status,'recovering');
});
test('a superseded same-owner post-layout callback cannot measure or start recovery',()=>{
 const e=fixture(true);
 e.sync.scheduleCheck(e.doc,e.state,e.metrics,e.w,{didWrite:true});
 const stale=[...e.clock.jobs.values()].find(j=>j.frame).fn;
 e.sync.scheduleCheck(e.doc,e.state,e.metrics,e.w,{didWrite:true});
 stale(); assert.equal(e.sync.getDiagnostics().checkCount,0);
 e.clock.frames(); assert.equal(e.sync.getDiagnostics().checkCount,1);
 e.clock.tick(180); assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1);
});
test('native fullscreen class blocks exit-side recovery until the ordinary player returns',()=>{
 const e=fixture(true); let fullscreen=true;
 e.player.classList={contains:name=>name==='ytp-fullscreen'&&fullscreen};
 e.check();e.clock.tick(500);assert.equal(e.sync.getDiagnostics().syntheticResizeCount,0);
 fullscreen=false;e.check();e.clock.tick(180);assert.equal(e.sync.getDiagnostics().syntheticResizeCount,1);
});
