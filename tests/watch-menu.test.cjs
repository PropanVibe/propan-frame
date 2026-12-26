'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const manifest=require('../extension/manifest.json');
const {environment,page,Element}=require('./helpers/dom.cjs');

test('Watch popup placement, native focus and subsequent native writes survive extension lifecycle events',()=>{
  const e=environment('https://www.youtube.com/watch?v=a');
  page(e,'ytd-watch-flexy',{'video-id':'a','is-two-columns_':''});
  const owner=new Element('ytd-menu-renderer'),anchor=new Element('button',{}, {width:40,height:40,top:400});
  const popup=new Element('ytd-popup-container'),dropdown=new Element('tp-yt-iron-dropdown',{}, {width:240,height:120});
  const menu=new Element('ytd-menu-popup-renderer',{role:'menu'});
  e.doc.documentElement.append(owner,popup);owner.append(anchor);popup.append(dropdown);dropdown.append(menu);
  anchor.closestMap.set('ytd-watch-metadata #actions ytd-menu-renderer > #button-shape button',anchor);
  anchor.closestMap.set('ytd-menu-renderer',owner);
  dropdown.queries.set('ytd-menu-popup-renderer[role="menu"]',[menu]);
  for(const script of manifest.content_scripts[0].js)e.load(script);
  const controller=e.win.__propanYoutubeController;
  for(const [top,priority] of [['448px',''],['272px','important']]) {
    dropdown.style.setProperty('top',top,priority);e.doc.activeElement=menu;
    e.doc.dispatchEvent({type:'click',target:anchor});
    e.doc.dispatchEvent({type:'yt-popup-opened',target:menu});e.doc.dispatchEvent({type:'yt-popup-opened',target:owner});
    for(const type of ['scroll','resize','yt-navigate-start','yt-navigate-finish','pagehide'])e.win.dispatchEvent({type});
    e.clock.frames();
    assert.equal(dropdown.style.getPropertyValue('top'),top);assert.equal(dropdown.style.getPropertyPriority('top'),priority);
    assert.equal(e.doc.activeElement,menu);
  }
  dropdown.style.setProperty('top','555px');
  e.doc.dispatchEvent({type:'keydown',key:'Escape',target:menu});
  e.doc.dispatchEvent({type:'iron-overlay-closed',target:dropdown});
  controller.stop();controller.start();controller.dispose({cleanDom:true});
  assert.equal(dropdown.style.getPropertyValue('top'),'555px');
  assert.equal(e.doc.listenerCount,0);assert.equal(e.win.listenerCount,0);
  assert.ok(e.observers.every(o=>!o.targets.length));assert.equal(e.clock.jobs.size,0);
});

function ownedMenu(confirm=true) {
  const e=environment('https://www.youtube.com/watch?v=a');
  const metadata=new Element('ytd-watch-metadata'),owner=new Element('ytd-menu-renderer');
  const anchor=new Element('button',{}, {width:40,height:40,top:400});
  const root=new Element('ytd-popup-container'),dropdown=new Element('tp-yt-iron-dropdown',{}, {width:240,height:120});
  const menu=new Element('ytd-menu-popup-renderer',{role:'menu'});
  e.doc.documentElement.append(metadata,root);metadata.append(owner);owner.append(anchor);dropdown.append(menu);
  anchor.closestMap.set('ytd-watch-metadata #actions ytd-menu-renderer > #button-shape button',anchor);
  anchor.closestMap.set('ytd-menu-renderer',owner);anchor.closestMap.set('ytd-watch-metadata',metadata);
  dropdown.queries.set('ytd-menu-popup-renderer[role="menu"]',[menu]);dropdown.style.setProperty('top','448px');
  e.load('layout/watch-menu.js');let refits=0;dropdown.addEventListener('iron-resize',()=>refits++);
  e.doc.dispatchEvent({type:'click',target:anchor});root.append(dropdown);e.doc.activeElement=menu;
  if(confirm) {
    e.doc.dispatchEvent({type:'yt-popup-opened',target:menu});e.doc.dispatchEvent({type:'yt-popup-opened',target:owner});
  }
  const mutate=()=>e.observers.filter(o=>o.targets.some(t=>t.target===root)).forEach(o=>o.fire());
  const resize=()=>e.observers.filter(o=>o.targets.some(t=>t.target===metadata)).forEach(o=>o.fire());
  return {...e,metadata,owner,anchor,root,dropdown,menu,mutate,resize,refits:()=>refits};
}

test('confirmed metadata reflow requests native fitting only after its trigger moves, without an opening override',()=>{
  const e=ownedMenu();e.resize();assert.equal(e.refits(),0,'first ResizeObserver delivery must not jump the opening');
  const writes=e.dropdown.style.writes;
  e.anchor.rect.left=200;e.anchor.rect.top=220;e.resize();assert.equal(e.refits(),1);
  e.resize();assert.equal(e.refits(),1,'unchanged geometry does not retrigger native fitting');
  e.anchor.rect.top=240;e.win.dispatchEvent({type:'resize'});e.win.dispatchEvent({type:'resize'});e.clock.frames();
  assert.equal(e.refits(),2);assert.equal(e.dropdown.style.writes,writes);assert.equal(e.doc.activeElement,e.menu);
  e.dropdown.style.setProperty('top','555px','important');e.win.PropanYouTube.watchMenu.stop();
  assert.equal(e.dropdown.style.getPropertyValue('top'),'555px');assert.equal(e.dropdown.style.getPropertyPriority('top'),'important');
  assert.equal(e.doc.listenerCount,0);assert.equal(e.win.listenerCount,0);assert.equal(e.clock.jobs.size,0);
  assert.ok(e.observers.every(o=>!o.targets.length));
});

test('a generic or competing owner cannot acquire a metadata resize observer',()=>{
  for(const foreign of [false,true]) {
    const e=ownedMenu(false);
    if(foreign) {
      e.doc.dispatchEvent({type:'yt-popup-opened',target:e.menu});
      e.doc.dispatchEvent({type:'yt-popup-opened',target:new Element('ytd-menu-renderer')});
    }
    e.anchor.rect.left=250;e.resize();e.clock.tick(1600);
    assert.equal(e.refits(),0);assert.ok(e.observers.every(o=>!o.targets.length));
    e.win.PropanYouTube.watchMenu.stop();
  }
});

test('replacement popup content and competing panels release the owned metadata observer',()=>{
  for(const replacement of ['content','panel','anchor']) {
    const e=ownedMenu();
    if(replacement==='content')e.dropdown.queries.set('ytd-menu-popup-renderer[role="menu"]',[new Element('ytd-menu-popup-renderer',{role:'menu'})]);
    if(replacement==='panel') {
      const d=new Element('tp-yt-iron-dropdown',{}, {height:80});
      d.queries.set('ytd-menu-popup-renderer[role="menu"]',[new Element('ytd-menu-popup-renderer',{role:'menu'})]);e.root.append(d);
    }
    if(replacement==='anchor')e.anchor.isConnected=false;
    e.mutate();e.anchor.rect.left=250;e.resize();assert.equal(e.refits(),0);
    assert.ok(e.observers.every(o=>!o.targets.length));assert.equal(e.clock.jobs.size,0);
    e.win.PropanYouTube.watchMenu.stop();
  }
});

test('native closure, navigation, hidden page and focus departure cancel pending native refits',()=>{
  for(const signal of ['close','escape','navigation','hidden','focus','pagehide']) {
    const e=ownedMenu();e.anchor.rect.top=250;e.win.dispatchEvent({type:'resize'});
    if(signal==='close')e.doc.dispatchEvent({type:'iron-overlay-closed',target:e.dropdown});
    if(signal==='escape')e.doc.dispatchEvent({type:'keydown',key:'Escape'});
    if(signal==='navigation')e.win.dispatchEvent({type:'yt-navigate-start'});
    if(signal==='pagehide')e.win.dispatchEvent({type:'pagehide'});
    if(signal==='hidden'){e.doc.hidden=true;e.doc.dispatchEvent({type:'visibilitychange'});}
    if(signal==='focus')e.doc.dispatchEvent({type:'focusin',target:e.doc.documentElement});
    e.clock.frames();e.resize();assert.equal(e.refits(),0,signal);
    assert.ok(e.observers.every(o=>!o.targets.length),signal);assert.equal(e.clock.jobs.size,0,signal);
    e.win.PropanYouTube.watchMenu.stop();
  }
});

test('ownership confirmation in either event order preserves the first native up/down placement and natural size',()=>{
  for(const order of ['menu-first','owner-first'])for(const [height,top] of [[120,'448px'],[360,'32px']]) {
    const e=ownedMenu(false);e.dropdown.rect.height=height;e.dropdown.style.setProperty('top',top);
    const writes=e.dropdown.style.writes;
    const targets=order==='menu-first'?[e.menu,e.owner]:[e.owner,e.menu];
    for(const target of targets)e.doc.dispatchEvent({type:'yt-popup-opened',target});
    e.mutate();e.resize();e.clock.frames();
    assert.equal(e.refits(),0,'confirmation must not visibly correct the opening');
    assert.equal(e.dropdown.style.getPropertyValue('top'),top);
    assert.equal(e.dropdown.rect.height,height);assert.equal(e.dropdown.style.writes,writes);
    assert.equal(e.doc.activeElement,e.menu);
    e.win.PropanYouTube.watchMenu.stop();
  }
});

test('scroll coalesces native refits and releases ownership when the trigger leaves the viewport',()=>{
  const e=ownedMenu();
  e.anchor.rect.top=220;
  for(let i=0;i<5;i++)e.win.dispatchEvent({type:'scroll'});
  assert.equal(e.refits(),0);e.clock.frames();assert.equal(e.refits(),1);
  e.win.dispatchEvent({type:'scroll'});e.clock.frames();assert.equal(e.refits(),1);
  e.anchor.rect.top=-41;e.win.dispatchEvent({type:'scroll'});e.clock.frames();
  assert.ok(e.observers.every(o=>!o.targets.length));assert.equal(e.clock.jobs.size,0);
  e.win.PropanYouTube.watchMenu.stop();
});

test('changed trigger height at a smaller CSS viewport requests native fitting without reading Save or playlist content',()=>{
  const e=ownedMenu();
  const query=e.doc.querySelector.bind(e.doc);
  e.doc.querySelector=s=>{assert.ok(!/playlist|save/i.test(s),'Save must not be queried as a hidden measuring probe');return query(s);};
  e.win.innerHeight=450;e.anchor.rect.top=200;e.anchor.rect.height=60;
  const writes=e.dropdown.style.writes;
  e.win.dispatchEvent({type:'resize'});e.clock.frames();
  assert.equal(e.refits(),1);assert.equal(e.dropdown.style.writes,writes);
  assert.equal(e.dropdown.rect.height,120);assert.equal(e.doc.activeElement,e.menu);
  e.win.PropanYouTube.watchMenu.stop();
});

test('reinjection keeps the current More session and leaves stop and restart in control',()=>{
  for(const bootstrap of [false,true])for(const repeats of [1,2,20]) {
    const e=ownedMenu();
    for(const script of manifest.content_scripts[0].js)if(script!=='layout/watch-menu.js')e.load(script);
    const controller=e.win.__propanYoutubeController, adapter=e.win.PropanYouTube.watchMenu;
    e.doc.dispatchEvent({type:'DOMContentLoaded'});
    function inject() {
      if(bootstrap)e.load('core/bootstrap.js');
      e.load('layout/watch-menu.js');
    }
    const listening=()=>e.doc.listenerCount+e.win.listenerCount;
    const before=listening();
    for(let i=0;i<repeats;i++)inject();
    e.anchor.rect.top+=20;e.resize();assert.equal(e.refits(),1);
    const after=listening();
    controller.stop();controller.stop();
    assert.equal(listening(),0);
    assert.equal(after,before);
    assert.equal(e.win.PropanYouTube.watchMenu,adapter);
    inject();assert.equal(listening(),0);
    e.anchor.rect.top+=20;e.resize();e.win.dispatchEvent({type:'scroll'});e.clock.frames();
    assert.equal(e.refits(),1);
    controller.start();
    e.root.children=[];
    e.doc.dispatchEvent({type:'click',target:e.anchor});e.root.append(e.dropdown);
    for(const target of [e.owner,e.menu])e.doc.dispatchEvent({type:'yt-popup-opened',target});
    e.anchor.rect.top+=20;e.resize();assert.equal(e.refits(),2);
    controller.stop();assert.equal(listening(),0);
    assert.ok(e.observers.every(o=>!o.targets.length));
  }
});

function movePopup(e,parent) {
  const old=e.root.parentNode;
  const observers=e.observers.filter(o=>o.targets.some(t=>t.target===old && t.options?.childList));
  old.children=old.children.filter(el=>el!==e.root);
  e.root.parentNode=null;e.root.isConnected=!!parent;
  if(parent)parent.append(e.root);
  for(const o of observers)o.fire([{type:'childList',target:old,removedNodes:[e.root]}]);
  return observers;
}

test('removing the popup container releases pending and confirmed sessions before any other signal',()=>{
  for(const confirmed of [true,false]) {
    const e=ownedMenu(confirmed);
    e.win.dispatchEvent({type:'scroll'});e.win.dispatchEvent({type:'resize'});
    movePopup(e,null);
    assert.equal(e.clock.jobs.size,0);
    assert.ok(e.observers.every(o=>!o.targets.length));
    assert.equal(e.win.listenerCount,2);
    e.win.PropanYouTube.watchMenu.stop();
  }
});

test('a long-lived More follows its container and stale removal cannot end a later session',()=>{
  const e=ownedMenu(),parent=new Element('section');e.doc.documentElement.append(parent);
  e.clock.tick(2000);
  const old=movePopup(e,parent);
  e.anchor.rect.left+=40;e.resize();assert.equal(e.refits(),1);
  movePopup(e,null);
  assert.ok(e.observers.every(o=>!o.targets.length));
  e.root.children=[];e.root.isConnected=true;parent.append(e.root);
  e.doc.dispatchEvent({type:'click',target:e.anchor});e.root.append(e.dropdown);
  for(const target of [e.menu,e.owner])e.doc.dispatchEvent({type:'yt-popup-opened',target});
  for(const o of old)o.fire([{type:'childList',target:parent,removedNodes:[e.root]}]);
  e.anchor.rect.left+=40;e.resize();assert.equal(e.refits(),2);
  e.win.PropanYouTube.watchMenu.stop();
});

test('moving a popup cannot transfer the original trigger to a different menu owner',()=>{
  const e=ownedMenu(),parent=new Element('section');
  e.doc.documentElement.append(parent);
  e.anchor.closestMap.set('ytd-menu-renderer',new Element('ytd-menu-renderer'));
  e.anchor.rect.left+=40;
  movePopup(e,parent);
  assert.equal(e.refits(),0);
  assert.ok(e.observers.every(o=>!o.targets.length));
  e.win.PropanYouTube.watchMenu.stop();
});

test('loss of a popup ancestor releases confirmed and pending sessions without another event',()=>{
  for(const confirmed of [true,false]) {
    const e=ownedMenu(confirmed),app=new Element('ytd-app'),section=new Element('section');
    const html=e.doc.documentElement;
    html.append(app);app.append(section);movePopup(e,section);
    assert.equal(e.win.listenerCount,4);
    assert.equal(e.clock.jobs.size,confirmed?0:1);
    e.win.dispatchEvent({type:'scroll'});
    html.children=html.children.filter(el=>el!==app);
    e.root.isConnected=false;
    for(const o of e.observers)if(o.targets.some(t=>t.target===html))
      o.fire([{type:'childList',target:html,removedNodes:[app]}]);
    assert.equal(e.win.listenerCount,2);
    assert.equal(e.clock.jobs.size,0);
    assert.ok(e.observers.every(o=>!o.targets.length));
    assert.ok(e.anchor.isConnected);
  }
});

for(const lost of ['ytd-menu-renderer','ytd-watch-metadata','button shape']) {
  test('More stops before fitting when only the trigger changes its '+lost,()=>{
    const e=ownedMenu();
    if(lost==='button shape')e.anchor.closestMap.delete('ytd-watch-metadata #actions ytd-menu-renderer > #button-shape button');
    else e.anchor.closestMap.set(lost,new Element(lost));
    e.anchor.rect.left+=31;e.win.dispatchEvent({type:'scroll'});e.clock.frames();
    assert.equal(e.refits(),0);
    assert.equal(e.win.listenerCount,2);
    assert.ok(e.observers.every(o=>!o.targets.length));
    assert.equal(e.doc.activeElement,e.menu);
  });
}
