'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {environment, page, Element} = require('./helpers/dom.cjs');
function core(e) { for (const f of ['config','page-state','geometry','lifecycle']) e.load('core/'+f+'.js'); return e.win.PropanYouTube; }
function state(root, pageKind = 'search') { return {pageKind, pageRoot:root,watchMode:'none',sidebarState:'none',availableWidth:1200,availableHeight:900}; }
function controller(e, ns, playerSync) { return ns.lifecycle.createLifecycle({win:e.win,doc:e.doc,pageState:ns.pageState,geometry:ns.geometry,playerSync}); }
test('AUD-01 dispose without cleanup preserves ownership through replacement and final cleanup', () => {
  const e=environment(), {root}=page(e), ns=core(e), c=controller(e,ns);
  root.style.setProperty('color','red','important'); root.setAttribute('native','kept');
  ns.geometry.applyGeometry(e.doc,state(root)); c.dispose();
  const next=new Element('ytd-search'); ns.geometry.applyGeometry(e.doc,state(next)); ns.geometry.cleanup(e.doc);
  for (const el of [root,next]) for (const k of ['--propan-search-thumb-width','--propan-shorts-columns']) assert.equal(el.style.getPropertyValue(k),'');
  assert.equal(root.style.getPropertyValue('color'),'red'); assert.equal(root.style.getPropertyPriority('color'),'important'); assert.equal(root.getAttribute('native'),'kept');
});
test('cache invalidation verifies DOM and retains cleanup ledger', () => {
  const e=environment(), {root}=page(e), ns=core(e); ns.geometry.applyGeometry(e.doc,state(root));
  ns.geometry.resetCache(); root.style.removeProperty('--propan-shorts-columns');
  ns.geometry.applyGeometry(e.doc,state(root),{verify:false}); assert.notEqual(root.style.getPropertyValue('--propan-shorts-columns'),'');
  ns.geometry.resetCache(); ns.geometry.cleanup(e.doc); assert.equal(root.style.getPropertyValue('--propan-search-thumb-width'),'');
});
test('lifecycle start is idempotent; stop cancels work, restart attaches once, dispose cleans DOM', () => {
  const e=environment(); page(e); const ns=core(e), c=controller(e,ns); c.start(); const before=c.getDiagnostics();
  c.start(); assert.equal(c.getDiagnostics().syncCount,before.syncCount); c.scheduleSync('viewport'); c.stop();
  e.clock.frames(); e.clock.tick(12000); const stopped=c.getDiagnostics(); assert.equal(stopped.syncCount,before.syncCount); assert.equal(stopped.listenerCount,0); assert.ok(e.observers.every(o=>!o.targets.length));
  c.start(); assert.equal(c.getDiagnostics().listenerCount,before.listenerCount); assert.equal(c.getDiagnostics().syncCount,before.syncCount+1); c.dispose({cleanDom:true});
  assert.equal(e.doc.documentElement.hasAttribute('data-propan-active'),false); assert.equal(e.clock.jobs.size,0);
});
test('stopped scheduleSync does not write; explicit runSync remains a one-shot diagnostic without observers or timers', () => {
  const e=environment(); page(e); const ns=core(e), c=controller(e,ns); c.start(); c.stop(); const before=c.getDiagnostics().syncCount;
  c.scheduleSync('viewport'); e.clock.frames(); e.clock.tick(12000); assert.equal(c.getDiagnostics().syncCount,before);
  c.runSync(); assert.equal(c.getDiagnostics().syncCount,before+1); assert.ok(e.observers.every(o=>!o.targets.length)); assert.equal(e.clock.jobs.size,0);
});
test('stopped fallback player callback cannot write, including a callback already queued by the host', () => {
  const e=environment('https://www.youtube.com/watch?v=a'); page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''}); const ns=core(e); let writes=0;
  const c=controller(e,ns,()=>writes++); c.start(); const callback=[...e.clock.jobs.values()].find(j=>j.frame).fn; c.stop(); callback(); assert.equal(writes,0);
});
test('hidden lifecycle cancels work and rechecks Watch on return even without another mutation', () => {
  const e=environment('https://www.youtube.com/watch?v=a'); page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''}); const ns=core(e); let checks=0;
  const p=()=>{}; p.scheduleCheck=()=>checks++; p.cancel=()=>{}; const c=controller(e,ns,p); c.start(); const before=checks;
  e.doc.hidden=true; e.doc.dispatchEvent({type:'visibilitychange'}); e.clock.frames(); e.clock.tick(1000); assert.equal(checks,before);
  e.doc.hidden=false; e.doc.dispatchEvent({type:'visibilitychange'}); e.clock.frames(); assert.equal(checks,before+1); c.dispose({cleanDom:true});
});
test('unknown routes and manifest-excluded prefix variants keep native behavior despite stale browse DOM', () => {
  const e=environment(), {root}=page(e,'ytd-browse',{'page-subtype':'home'}), ns=core(e);
  for (const path of ['/unknown-new-page','/live_chat_replay?v=a','/tvmusic','/embed/a','/account']) assert.equal(ns.pageState.detectPageKind('https://www.youtube.com'+path,e.doc),'unsupported',path);
  assert.equal(ns.pageState.detectPageKind('http://www.youtube.com/',e.doc),'unsupported');
  const applied=ns.geometry.applyGeometry(e.doc,state(root,'unsupported')); assert.equal(applied.active,false);
});
test('missing recognized root does not apply main or Shorts geometry to unrelated structures', () => {
  const e=environment(), ns=core(e); for(const kind of ['search','home','browse','shorts']) { ns.geometry.applyGeometry(e.doc,state(null,kind)); assert.equal(e.doc.documentElement.getAttribute('data-propan-active'),'false'); assert.equal(e.doc.documentElement.getAttribute('data-propan-shorts-layout'),'false'); }
});
test('dedicated Shorts gate and masthead-independent geometry are preserved', () => {
  const e=environment(), {root}=page(e,'ytd-shorts'), ns=core(e); ns.geometry.applyGeometry(e.doc,state(root,'shorts'));
  assert.equal(e.doc.documentElement.getAttribute('data-propan-active'),'false'); assert.equal(e.doc.documentElement.getAttribute('data-propan-shorts-layout'),'true');
});
test('nested root collection includes a nested incoming family alongside an existing direct root', () => {
  const e=environment(), {pm}=page(e,'ytd-browse'); const wrapper=new Element(), nested=new Element('ytd-search'); wrapper.append(nested); pm.append(wrapper);
  const ns=core(e), c=controller(e,ns); c.start(); assert.ok(e.observers.some(o=>o.targets.some(t=>t.target===nested && t.options.attributes))); c.dispose({cleanDom:true});
});
test('discovery notices a nested root becoming visible through a hidden attribute', () => {
  const e=environment(), {root}=page(e,'div'); const nested=new Element('ytd-search',{hidden:''}); root.append(nested); const ns=core(e), c=controller(e,ns); c.start();
  const discovery=e.observers.find(o=>o.targets.some(t=>t.options?.subtree)); assert.ok(discovery); assert.ok(discovery.targets[0].options.attributes); nested.removeAttribute('hidden'); discovery.fire([{type:'attributes',target:nested,attributeName:'hidden'}]);
  e.clock.frames(); assert.equal(e.doc.documentElement.getAttribute('data-propan-active'),'true'); c.dispose({cleanDom:true});
});
test('a fallback callback from a previous start cannot execute after restart', () => {
  const e=environment('https://www.youtube.com/watch?v=a'); page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''}); const ns=core(e); let calls=0;
  const c=controller(e,ns,()=>calls++); c.start(); const callback=[...e.clock.jobs.values()].find(j=>j.frame).fn; c.stop(); c.start(); callback(); assert.equal(calls,0); e.clock.frames(); assert.equal(calls,1); c.dispose({cleanDom:true});
});
test('known-route hydration and root replacement remove outgoing scoped state', () => {
  const e=environment(), {pm,root}=page(e), ns=core(e), c=controller(e,ns); c.start();
  const next=new Element('ytd-search'); pm.children=[next]; next.parentNode=pm; root.isConnected=false;
  const observer=e.observers.find(o=>o.targets.some(t=>t.target===pm && t.options?.childList)); observer.fire([{type:'childList',target:pm}]); e.clock.frames();
  assert.equal(root.style.getPropertyValue('--propan-shorts-columns'),''); assert.notEqual(next.style.getPropertyValue('--propan-shorts-columns'),''); c.dispose({cleanDom:true});
});
test('browser fullscreen blocks ordinary geometry even when the scheduled Watch state is stale', () => {
  const e=environment('https://www.youtube.com/watch?v=a'), {root}=page(e,'ytd-watch-flexy',{'is-two-columns_':''}), ns=core(e);
  const s={...state(root,'watch'),watchMode:'standard'};
  ns.geometry.applyGeometry(e.doc,s);assert.equal(e.doc.documentElement.getAttribute('data-propan-active'),'true');
  e.doc.fullscreenElement=e.doc.documentElement;
  assert.equal(ns.geometry.applyGeometry(e.doc,s).active,false);
  assert.equal(e.doc.documentElement.getAttribute('data-propan-active'),'false');
  ns.geometry.applyGeometry(e.doc,state(root,'shorts'));assert.equal(e.doc.documentElement.getAttribute('data-propan-shorts-layout'),'false');
  e.doc.fullscreenElement=null;assert.equal(ns.geometry.applyGeometry(e.doc,s).active,true);
});
test('fullscreen and navigation signals immediately invalidate recovery before the coalesced layout sync', () => {
  for(const signal of ['fullscreenchange','navigation','fullscreen-attribute','theater-attribute']) {
    const e=environment('https://www.youtube.com/watch?v=a'), {root}=page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
    const parts=require('./helpers/dom.cjs').watch(e,true);root.append(parts.outer);
    const ns=core(e);e.load('layout/player.js');const p=ns.playerSync,c=controller(e,ns,p);
    c.start();e.clock.frames();assert.equal(p.getDiagnostics().status,'recovering');
    const stale=[...e.clock.jobs.values()].find(j=>!j.frame&&j.at===180).fn;
    c.scheduleSync('viewport');
    if(signal==='fullscreenchange'){e.doc.fullscreenElement=e.doc.documentElement;e.doc.dispatchEvent({type:'fullscreenchange'});}
    else if(signal==='navigation')e.win.dispatchEvent({type:'yt-navigate-start'});
    else {const attr=signal.split('-')[0];root.setAttribute(attr,'');e.observers.find(o=>o.targets.some(t=>t.target===root&&t.options.attributeFilter?.includes('fullscreen'))).fire([{target:root,attributeName:attr}]);}
    assert.equal(p.getDiagnostics().status,'idle',signal);stale();assert.equal(p.getDiagnostics().syntheticResizeCount,0,signal);
    c.dispose({cleanDom:true});assert.equal(e.clock.jobs.size,0);
  }
});
test('fullscreen cancellation invalidates an already queued legacy callback even with a pending sync', () => {
  const e=environment('https://www.youtube.com/watch?v=a');page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
  const ns=core(e);let calls=0;const c=controller(e,ns,()=>calls++);c.start();
  const stale=[...e.clock.jobs.values()].find(j=>j.frame).fn;
  c.scheduleSync('viewport');e.doc.fullscreenElement=e.doc.documentElement;e.doc.dispatchEvent({type:'fullscreenchange'});
  stale();assert.equal(calls,0);c.dispose({cleanDom:true});
});
test('a stale legacy callback cannot discard the current frame cancellation handle', () => {
  const e=environment('https://www.youtube.com/watch?v=a');page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
  const ns=core(e);let calls=0;const c=controller(e,ns,()=>calls++);c.start();
  const stale=[...e.clock.jobs.values()].find(j=>j.frame).fn;
  c.runSync();stale();assert.equal(calls,0);c.stop();assert.equal(e.clock.jobs.size,0);
});
test('native fullscreen activation cancels due ordinary recovery before fullscreenchange and can resume after rejection', () => {
  for(const type of ['click','dblclick','keydown']) {
    const e=environment('https://www.youtube.com/watch?v=a'), {root}=page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
    const parts=require('./helpers/dom.cjs').watch(e,true);root.append(parts.outer);
    const button=new Element('button');parts.player.append(button);button.closestMap.set('.ytp-fullscreen-button',button);
    const ns=core(e);e.load('layout/player.js');const p=ns.playerSync,c=controller(e,ns,p);
    c.start();e.clock.frames();e.clock.tick(165);assert.equal(p.getDiagnostics().status,'recovering');
    const event={type,target:type==='click'?button:parts.player,key:'f'};e.doc.dispatchEvent(event);
    assert.equal(p.getDiagnostics().status,'idle',type);e.clock.tick(20);assert.equal(p.getDiagnostics().syntheticResizeCount,0,type);
    // No native transition followed: normal recovery must still be available.
    e.clock.frames();e.clock.frames();e.clock.tick(180);assert.equal(p.getDiagnostics().syntheticResizeCount,1,type);
    c.dispose({cleanDom:true});assert.equal(e.clock.jobs.size,0);
  }
});
test('editable, modified and unrelated input leaves ordinary player recovery available', () => {
  for(const kind of ['editable','modified','other-key','other-button','cancelled']) {
    const e=environment('https://www.youtube.com/watch?v=a'), {root}=page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
    const parts=require('./helpers/dom.cjs').watch(e,true);root.append(parts.outer);
    const ns=core(e);e.load('layout/player.js');const p=ns.playerSync,c=controller(e,ns,p);c.start();e.clock.frames();
    const target=kind==='other-button'?new Element('button'):parts.player;parts.player.append(...(target===parts.player?[]:[target]));
    if(kind==='editable')target.isContentEditable=true;
    e.doc.dispatchEvent({type:kind==='other-button'?'click':'keydown',key:kind==='other-key'?'k':'f',ctrlKey:kind==='modified',defaultPrevented:kind==='cancelled',target});
    e.clock.tick(180);assert.equal(p.getDiagnostics().syntheticResizeCount,1,kind);c.dispose({cleanDom:true});
  }
});
