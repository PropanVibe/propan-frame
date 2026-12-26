'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {environment, page, Element} = require('./helpers/dom.cjs');
const config = require('../extension/core/config.js');

function setup(path, subtype) {
  const e = environment('https://www.youtube.com'+path);
  const {pm,root} = page(e, subtype ? 'ytd-browse' : 'ytd-search', subtype ? {'page-subtype':subtype} : {});
  pm.rect.width = 1848;
  const grid = new Element('ytd-rich-grid-renderer');
  root.append(grid);
  for (const f of ['config','page-state','geometry','lifecycle']) e.load('core/'+f+'.js');
  const {lifecycle,geometry,pageState} = e.win.PropanYouTube;
  const c = lifecycle.createLifecycle({...e,geometry,pageState});
  c.start();
  const html = e.doc.documentElement;
  function nav(url, type='yt-navigate-start') {
    e.doc.location.href = 'https://www.youtube.com'+url;
    e.win.dispatchEvent({type});
    e.clock.frames();
  }
  function check(kind, width) {
    assert.equal(c.getDiagnostics().errorCount,0,c.getDiagnostics().lastError);
    assert.equal(html.getAttribute('data-propan-page'),kind);
    assert.equal(html.getAttribute('data-propan-profile'),config.profileForPage(kind));
    assert.equal(html.style.getPropertyValue('--propan-content-width'),width+'px');
  }
  function observer(el, key) {
    return e.observers.find(o=>o.targets.some(t=>t.target===el && (key ? t.options?.[key] : !t.options)));
  }
  return {...e,c,pm,root,grid,nav,check,observer};
}

test('Home fills the track through every desktop threshold and beyond eight columns',()=>{
  for(let width=1092;width<7800;width+=3) {
    const g=config.computeGeometry(width,config.GEOMETRY,'home');
    assert.equal(g.gridTrackWidth,g.contentWidth);
    assert.ok(g.gridCardWidth>=220 && g.gridCardWidth<=304);
    assert.ok(Math.abs(g.gridCardWidth*g.gridColumns+(g.gridColumns-1)*16-width*.85)<.15);
  }
  for(let n=4;n<=12;n++) {
    const threshold=(n*320-16)/.85;
    assert.equal(config.computeGeometry(threshold-.05,config.GEOMETRY,'home').gridColumns,n);
    assert.equal(config.computeGeometry(threshold+.05,config.GEOMETRY,'home').gridColumns,n+1);
  }
  const measure=k=>config.computeGeometry(1834,config.GEOMETRY,config.profileForPage(k));
  assert.equal(measure('home').gridColumns,5);
  assert.equal(measure('home').gridTrackWidth,1558.9);
  assert.equal(measure('subscriptions').gridTrackWidth,1264);
  for(const k of ['channel','you','playlists']) assert.equal(measure(k).contentWidth,1264);
  for(const k of ['playlist','history']) assert.equal(measure(k).contentWidth,1360);
  for(const k of ['search','channels']) assert.equal(measure(k).contentWidth,1120);
});

test('reused Browse waits for its visible item, including early subtype, resize and late finish',()=>{
  const {c,root,grid,pm,check,nav,clock,observer}=setup('/','home');
  nav('/feed/you');check('home',1570.8);
  root.setAttribute('page-subtype','you');
  nav('/feed/you','yt-page-data-updated');nav('/feed/you','yt-navigate-finish');
  check('home',1570.8);
  pm.rect.width=1600;
  observer(pm).fire([{contentRect:{width:1600}}]);
  clock.frames();check('home',1360);
  const handoff=observer(root,'childList');
  assert.ok(handoff);
  grid.isConnected=false;root.children=[];root.append(new Element('ytd-section-list-renderer'));
  handoff.fire([{type:'childList',target:root}]);check('you',1264);
  const count=c.getDiagnostics().syncCount;
  handoff.fire();clock.frames();clock.tick(12000);
  assert.equal(c.getDiagnostics().syncCount,count);
  assert.equal(handoff.targets.length,0);
  c.dispose({cleanDom:true});
  assert.equal(root.hasAttribute('data-propan-owner'),false);
});

test('overlapping roots have independent frames, including hidden cache, Back and Forward',()=>{
  const {c,root,pm,check,nav,win,clock,observer}=setup('/results?search_query=a');
  const incoming=new Element('ytd-browse',{'page-subtype':'history',hidden:''});
  pm.append(incoming);
  nav('/feed/history');check('search',1120);
  incoming.removeAttribute('hidden');
  const swap=el=>observer(el,'attributes').fire([{target:el,attributeName:'hidden'}]);
  swap(incoming);
  check('search',1120);
  assert.equal(incoming.style.getPropertyValue('--propan-content-width'),'1360px');
  assert.equal(root.style.getPropertyValue('--propan-search-thumb-width'),'256px');
  root.setAttribute('hidden','');swap(root);check('history',1360);
  assert.equal(root.style.getPropertyValue('--propan-search-thumb-width'),'');
  assert.equal(incoming.style.getPropertyValue('--propan-content-width'),'');
  const listeners=win.listenerCount;
  for(let i=0;i<10;i++){
    nav('/results?search_query=a','popstate');check('history',1360);
    root.removeAttribute('hidden');incoming.setAttribute('hidden','');swap(incoming);check('search',1120);
    nav('/feed/history','popstate');check('search',1120);
    root.setAttribute('hidden','');incoming.removeAttribute('hidden');swap(root);check('history',1360);
  }
  clock.frames();clock.tick(12000);
  assert.equal(win.listenerCount,listeners);
  assert.equal(clock.jobs.size,0);
  assert.equal(c.getDiagnostics().discoveryActive,false);
  c.dispose({cleanDom:true});
});

test('Channel to You cancellation and rapid A → B → C cannot commit stale requests',()=>{
  const {root,pm,c,nav,check,clock,observers}=setup('/@a','channels');
  nav('/feed/you');check('channel',1264);
  nav('/@a','popstate');check('channel',1264);
  nav('/feed/you');nav('/feed/history');check('channel',1264);
  const middle=new Element('ytd-browse',{'page-subtype':'you'});
  pm.append(middle);root.setAttribute('hidden','');
  nav('/feed/history','yt-navigate-finish');check('you',1264);
  const final=new Element('ytd-browse',{'page-subtype':'history'});
  middle.setAttribute('hidden','');pm.append(final);
  nav('/feed/history','yt-page-data-updated');check('history',1360);
  nav('/@a','popstate');check('history',1360);
  root.removeAttribute('hidden');final.setAttribute('hidden','');
  c.runSync();check('channel',1264);
  c.dispose({cleanDom:true});clock.tick(12000);
  assert.ok(observers.every(o=>!o.targets.length));
  assert.equal(clock.jobs.size,0);
});

test('untyped playlist index waits for actual replacement and releases the observer on cancellation',()=>{
  const {c,root,grid,check,nav,observer,clock}=setup('/feed/playlists','browse');
  root.removeAttribute('page-subtype');
  c.runSync();
  nav('/feed/history');check('playlists',1264);
  const first=observer(root,'childList');
  assert.ok(first);
  nav('/feed/playlists','popstate');check('playlists',1264);
  assert.equal(c.getDiagnostics().hasContentObserver,false);
  nav('/feed/history');
  const second=observer(root,'childList');
  assert.notEqual(first,second);
  const count=c.getDiagnostics().syncCount;
  first.fire();clock.frames();
  assert.equal(c.getDiagnostics().syncCount,count);
  grid.isConnected=false;root.children=[];root.append(new Element('yt-section-list-renderer'));
  second.fire([{type:'childList',target:root}]);check('history',1360);
  assert.equal(c.getDiagnostics().hasContentObserver,false);
  c.dispose({cleanDom:true});
});

test('simultaneously visible Browse roots keep separate widths until handoff and cleanup',()=>{
  const {c,root,pm,check,nav}=setup('/','home');
  const directory=new Element('ytd-browse',{'page-subtype':'subscriptions-channels'});
  pm.append(directory);
  nav('/feed/channels');check('home',1570.8);
  assert.equal(directory.getAttribute('data-propan-owner'),'channels');
  assert.equal(root.getAttribute('data-propan-owner'),'home');
  assert.equal(directory.style.getPropertyValue('--propan-content-width'),'1120px');
  pm.rect.width=1200;c.runSync();check('home',1020);
  assert.equal(directory.style.getPropertyValue('--propan-content-width'),'840px');
  root.setAttribute('hidden','');c.runSync();check('channels',840);
  assert.equal(root.hasAttribute('data-propan-owner'),false);
  assert.equal(directory.style.getPropertyValue('--propan-content-width'),'');
  c.dispose({cleanDom:true});
  assert.equal(directory.hasAttribute('data-propan-owner'),false);
});

function nestedPage() {
  const e=setup('/@a','channels');
  const outer=new Element('section'),left=new Element(),right=new Element();
  e.pm.children=[];e.pm.append(outer);outer.append(left,right);left.append(e.root);
  e.c.runSync();
  function move(node,dest) {
    const parent=node.parentNode;
    const observer=e.observer(parent,'childList');
    parent.children=parent.children.filter(child=>child!==node);
    node.parentNode=null;
    if(dest)dest.append(node);
    for(const el of [node,e.root])el.isConnected=e.doc.contains(el);
    observer?.fire([{type:'childList',target:parent,removedNodes:[node],addedNodes:[]}]);
    e.clock.frames();
    return observer;
  }
  return {...e,outer,left,right,move};
}

test('removal of a nested Browse or its wrapper releases the waiting owner and scoped writes',()=>{
  for(const mode of ['root','wrapper','outside','background']) {
    const {c,root,nav,doc,move,left,observer,clock}=nestedPage();
    root.style.setProperty('color','blue','important');
    root.setAttribute('page-subtype','you');nav('/feed/you');
    assert.ok(c.getDiagnostics().hasContentObserver);
    if(mode==='background'){doc.hidden=true;doc.dispatchEvent({type:'visibilitychange'});}
    const before=c.getDiagnostics().syncCount;
    move(mode==='wrapper'?left:root,mode==='outside'?doc.documentElement:null);
    assert.equal(root.hasAttribute('data-propan-owner'),false,mode);
    assert.equal(root.style.getPropertyValue('--propan-available-width'),'',mode);
    assert.equal(root.style.getPropertyPriority('color'),'important');
    assert.equal(observer(root,'attributes'),undefined);
    assert.equal(c.getDiagnostics().hasContentObserver,false);
    if(doc.hidden) {
      assert.equal(c.getDiagnostics().syncCount,before);
      doc.hidden=false;doc.dispatchEvent({type:'visibilitychange'});clock.frames();
    }
    assert.equal(c.getDiagnostics().errorCount,0);
    c.dispose({cleanDom:true});
  }
});

test('shallow observation follows unchanged roots, deduplicates wrappers and ignores unrelated changes',()=>{
  const {root,outer,left,right,move,observer,observers,c,clock}=nestedPage();
  const cached=new Element('ytd-browse',{'page-subtype':'you',hidden:''});
  left.append(cached);c.runSync();
  for(const parent of [outer,left]) {
    const targets=observers.flatMap(o=>o.targets).filter(t=>t.target===parent);
    assert.equal(targets.length,1);
    assert.ok(targets[0].options.childList && !targets[0].options.subtree);
  }
  const count=c.getDiagnostics().syncCount;
  observer(left,'childList').fire([{type:'childList',target:left,removedNodes:[new Element()],addedNodes:[]}]);
  clock.frames();assert.equal(c.getDiagnostics().syncCount,count);
  move(root,left);
  const stale=move(root,right);
  assert.equal(root.getAttribute('data-propan-owner'),'channel');
  assert.ok(observer(right,'childList'));
  move(cached,null);assert.equal(observer(cached,'attributes'),undefined);
  assert.equal(observer(left,'childList'),undefined);
  const settled=c.getDiagnostics().syncCount;
  stale.fire([{type:'childList',target:left,removedNodes:[root],addedNodes:[]}]);
  clock.frames();assert.equal(c.getDiagnostics().syncCount,settled);
  move(root,null);assert.equal(root.hasAttribute('data-propan-owner'),false);
  assert.equal(observer(right,'childList'),undefined);
  c.dispose({cleanDom:true});
  assert.ok(observers.every(o=>!o.targets.length));
});

test('a nested overlap first found on resize is released without a navigation signal',()=>{
  const {root,pm,right,move,observer,c,clock}=nestedPage();
  const incoming=new Element('ytd-browse',{'page-subtype':'history'});
  right.append(incoming);
  observer(pm).fire([{contentRect:{width:1200}}]);clock.frames();
  assert.equal(incoming.getAttribute('data-propan-owner'),'history');
  move(incoming,null);
  assert.equal(incoming.hasAttribute('data-propan-owner'),false);
  assert.equal(observer(incoming,'attributes'),undefined);
  assert.equal(root.getAttribute('data-propan-owner'),'channel');
  c.dispose({cleanDom:true});
});

test('overlapping Channel uses the current manager rect once, including a replacement before the frame',()=>{
  const {pm,nav,observer,c,clock}=setup('/results?q=a');
  const channel=new Element('ytd-browse',{'page-subtype':'channels'});
  pm.append(channel);nav('/@a');
  const ro=observer(pm);
  const inset=()=>channel.style.getPropertyValue('--propan-available-left');
  let reads=0;const rect=pm.getBoundingClientRect.bind(pm);
  pm.getBoundingClientRect=()=>{reads++;return rect();};
  for(const width of [1080,1020])ro.fire([{contentRect:{width}}]);
  Object.assign(pm.rect,{left:122.25,width:1050});
  clock.frames();
  assert.equal(inset(),'122.25px');
  assert.equal(channel.style.getPropertyValue('--propan-available-width'),'1050px');
  assert.equal(reads,1);
  ro.fire([{contentRect:{width:900}}]);
  const app=pm.parentNode,next=new Element('div',{id:'page-manager'},{left:33,width:880});
  pm.children=[];pm.isConnected=false;app.children=[];app.append(next);next.append(channel);
  observer(app,'childList').fire([{target:app,removedNodes:[pm],addedNodes:[next]}]);
  clock.frames();ro.fire([{contentRect:{width:750}}]);clock.frames();
  assert.equal(inset(),'33px');assert.equal(reads,1);
  c.dispose({cleanDom:true});
});

test('same-URL finish repairs only managed Browse owners, including a visible overlap',()=>{
  const {c,root,pm,nav,clock,win,observer}=setup('/@a','channels');
  const other=new Element('ytd-browse',{'page-subtype':'history'});
  const hidden=new Element('ytd-browse',{'page-subtype':'channels',hidden:''});
  pm.append(other,hidden);nav('/@a');
  const finish=()=>nav('/@a','yt-navigate-finish');
  const before=c.getDiagnostics().syncCount;
  root.removeAttribute('data-propan-owner');
  other.setAttribute('data-propan-owner','home');
  for(let i=0;i<5;i++)clock.frames();
  assert.equal(win.PropanYouTube.geometry.matchesAppliedScoped(root),false);
  finish();
  assert.equal(root.getAttribute('data-propan-owner'),'channel');
  assert.equal(other.getAttribute('data-propan-owner'),'history');
  assert.equal(hidden.hasAttribute('data-propan-owner'),false);
  finish();clock.frames();assert.equal(c.getDiagnostics().syncCount,before+1);
  other.setAttribute('hidden','');
  observer(other,'attributes').fire([{target:other,attributeName:'hidden'}]);
  finish();assert.equal(other.hasAttribute('data-propan-owner'),false);
  c.dispose({cleanDom:true});
  finish();assert.equal(root.hasAttribute('data-propan-owner'),false);
});

test('repair follows the retained Browse item until real handoff',()=>{
  const {c,root,grid,nav,observer}=setup('/@a','channels');
  root.setAttribute('page-subtype','you');nav('/feed/you');
  root.setAttribute('data-propan-owner','you');
  nav('/feed/you','yt-navigate-finish');
  assert.equal(root.getAttribute('data-propan-owner'),'channel');
  grid.isConnected=false;root.children=[];root.append(new Element('ytd-section-list-renderer'));
  observer(root,'childList').fire([{target:root,type:'childList'}]);
  assert.equal(root.getAttribute('data-propan-owner'),'you');
  root.removeAttribute('data-propan-owner');
  nav('/feed/you','yt-navigate-finish');
  assert.equal(root.getAttribute('data-propan-owner'),'you');
  c.dispose({cleanDom:true});
});

test('cleanDom releases only successful scoped writes after a failed first channel apply',()=>{
  for(const fail of ['--propan-available-left','--propan-available-width']) {
    const {c,pm,root,observer}=setup('/@a','channels');
    const next=new Element('ytd-browse',{'page-subtype':'channels',native:'yes'});
    next.style.setProperty('color','red','important');
    next.style.setProperty(fail,'native');
    const write=next.style.setProperty.bind(next.style);
    next.style.setProperty=(key,...args)=>{
      if(key===fail){next.style.setProperty=write;throw Error('injected '+key);}
      write(key,...args);
    };
    root.isConnected=false;pm.children=[];pm.append(next);
    observer(pm,'childList').fire([{target:pm,removedNodes:[root],addedNodes:[next]}]);
    assert.equal(c.getDiagnostics().errorCount,1);
    assert.equal(c.getDiagnostics().lastError,'injected '+fail);
    assert.equal(next.getAttribute('data-propan-owner'),'channel');
    assert.ok(next.style.getPropertyValue('--propan-search-thumb-width'));
    c.stop();c.dispose();
    assert.equal(next.getAttribute('data-propan-owner'),'channel');
    c.dispose({cleanDom:true});
    assert.equal(next.hasAttribute('data-propan-owner'),false);
    assert.equal(next.style.getPropertyValue('--propan-search-thumb-width'),'');
    assert.equal(next.style.getPropertyValue(fail),'native');
    if(fail==='--propan-available-width')assert.equal(next.style.getPropertyValue('--propan-available-left'),'');
    assert.equal(next.getAttribute('native'),'yes');
    assert.equal(next.style.getPropertyPriority('color'),'important');
  }
});

test('public catalogues require the exact route and a matching visible subtype',()=>{
  const {win,doc,root,nav,check}=setup('/','home');
  const state=win.PropanYouTube.pageState;
  for(const path of ['/paid_memberships','/paid_memberships/a','/channel_memberships/a','/playables/game','/gaming','/unknown']) {
    assert.equal(state.detectPageKind(path,doc),'unsupported');
  }
  for(const [path,subtype,kind,width] of [
    ['/playables','playables','playables',1570.8],
    ['/channel_memberships','channel-memberships-shopfront','memberships',1264]
  ]) {
    assert.equal(state.detectPageKind(path,doc),kind);
    const old=root.getAttribute('data-propan-owner');
    nav(path);
    assert.equal(root.getAttribute('data-propan-owner'),old);
    root.setAttribute('page-subtype',subtype);
    nav(path,'yt-page-data-updated');
    assert.equal(root.getAttribute('data-propan-owner'),old);
    root.children[0].isConnected=false;
    root.children=[];
    root.append(new Element('ytd-section-list-renderer'));
    nav(path,'yt-navigate-finish');check(kind,width);
  }
  root.removeAttribute('page-subtype');
  assert.equal(state.resolvePageOwners('playables',[],doc).length,0);
  root.setAttribute('page-subtype','playables');
  root.setAttribute('hidden','');
  assert.equal(state.resolvePageOwners('playables',[],doc).length,0);
});

test('Gaming Back retains only the displayed shopfront until its item changes, even before subtype',()=>{
  for(const mode of ['content','subtype','hidden','detached']) {
    const {root,grid,pm,c,nav,check,observer,clock,doc,observers}=setup('/channel_memberships','channel-memberships-shopfront');
    const header=new Element('yt-sponsorships-destination-hub-header-view-model');
    grid.append(header);c.runSync();
    nav('/gaming','popstate');check('memberships',1264);
    const handoff=observer(header,'childList');
    assert.ok(handoff);
    if(mode==='subtype') {
      root.setAttribute('page-subtype','channels');
      observer(root,'attributes').fire([{target:root,attributeName:'page-subtype'}]);
    }
    nav('/gaming','yt-page-data-updated');nav('/gaming','yt-navigate-finish');
    check('memberships',1264);
    assert.equal(observers.filter(o=>o.targets.some(t=>t.target===header)).length,1);
    assert.equal(c.getDiagnostics().discoveryActive,false);
    if(mode==='hidden') {
      root.setAttribute('hidden','');
      observer(root,'attributes').fire([{target:root,attributeName:'hidden'}]);
    } else if(mode==='detached') {
      root.isConnected=false;pm.children=[];
      observer(pm,'childList').fire([{target:pm,removedNodes:[root],addedNodes:[]}]);
      assert.equal(observer(root,'attributes'),undefined);
    } else {
      header.isConnected=false;grid.children=[];grid.append(new Element('ytd-carousel-item-renderer'));
      handoff.fire([{type:'childList',target:grid}]);
    }
    assert.equal(doc.documentElement.getAttribute('data-propan-active'),'false');
    assert.equal(doc.documentElement.getAttribute('data-propan-page'),'unsupported');
    assert.equal(root.hasAttribute('data-propan-owner'),false);
    assert.equal(c.getDiagnostics().hasContentObserver,false);
    const count=c.getDiagnostics().syncCount;
    handoff.fire();clock.frames();clock.tick(12000);
    assert.equal(c.getDiagnostics().syncCount,count);
    assert.equal(clock.jobs.size,0);
    c.dispose({cleanDom:true});
  }
});

test('Gaming handoff cancels on rapid Forward and cannot retain other routes or a normal channel',()=>{
  const {root,nav,c,check,observer,doc}=setup('/channel_memberships','channel-memberships-shopfront');
  for(const path of ['/account','/embed/x','/live_chat','/paid_memberships','/gaming/games','/other']) {
    nav('/gaming?test=1','popstate');check('memberships',1264);
    const stale=observer(root,'childList');
    nav('/channel_memberships','popstate');check('memberships',1264);
    assert.equal(c.getDiagnostics().hasContentObserver,false);
    nav('/gaming','popstate');check('memberships',1264);
    stale.fire();check('memberships',1264);
    nav(path);
    assert.equal(root.hasAttribute('data-propan-owner'),false);
    assert.equal(c.getDiagnostics().hasContentObserver,false);
    nav('/channel_memberships');check('memberships',1264);
  }
  root.children[0].isConnected=false;root.children=[];root.append(new Element('ytd-rich-grid-renderer'));
  root.setAttribute('page-subtype','music');nav('/channel/topic');
  nav('/gaming');check('channel',1264);
  nav('/channel/topic','popstate');check('channel',1264);
  root.setAttribute('page-subtype','channels');nav('/@normal');
  nav('/gaming');
  assert.equal(doc.documentElement.getAttribute('data-propan-active'),'false');
  assert.equal(root.hasAttribute('data-propan-owner'),false);
  c.dispose({cleanDom:true});
});

test('Gaming shelves are not a channel when Back requests Music before the native root hides',()=>{
  const {root,pm,doc,nav,check,observer,c}=setup('/gaming','channels');
  root.queries.set('ytd-rich-list-header-renderer a[href="/gaming/games"]',[new Element('a')]);
  nav('/channel/topic','popstate');
  assert.equal(root.hasAttribute('data-propan-owner'),false);
  assert.equal(doc.documentElement.getAttribute('data-propan-active'),'false');
  const music=new Element('ytd-browse',{'page-subtype':'music'});
  music.append(new Element('ytd-rich-grid-renderer'));
  pm.append(music);
  observer(pm,'childList').fire([{target:pm,addedNodes:[music],removedNodes:[]}]);
  nav('/channel/topic','yt-navigate-finish');check('channel',1264);
  assert.equal(root.hasAttribute('data-propan-owner'),false);
  assert.equal(music.getAttribute('data-propan-owner'),'channel');
  root.setAttribute('hidden','');
  observer(root,'attributes').fire([{target:root,attributeName:'hidden'}]);
  check('channel',1264);
  c.dispose({cleanDom:true});
});

const gamingLink='ytd-rich-list-header-renderer a[href="/gaming/games"]';

test('Gaming keeps its shelf through a missing link, cancellation and either Music overlap order',()=>{
  for(const before of [true,false]) {
    const {root,pm,doc,nav,check,observer,c,clock,observers}=setup('/gaming','channels');
    const link=new Element('a');
    root.queries.set(gamingLink,[link]);
    c.runSync();
    const native=()=>{
      assert.equal(root.hasAttribute('data-propan-owner'),false);
      assert.equal(c.getDiagnostics().errorCount,0);
    };
    root.queries.delete(gamingLink);
    for(let i=0;i<3;i++) {
      nav('/channel/topic','popstate');native();
      assert.equal(doc.documentElement.getAttribute('data-propan-active'),'false');
      nav('/gaming','popstate');native();
    }
    nav('/channel/topic','popstate');native();
    if(before)root.queries.set(gamingLink,[link]);
    nav('/channel/topic','yt-navigate-finish');native();
    root.queries.set(gamingLink,[link]);c.runSync();native();
    root.queries.delete(gamingLink);c.runSync();native();
    const music=new Element('ytd-browse',{'page-subtype':'music'});
    music.append(new Element('ytd-rich-grid-renderer'));
    pm.append(music);
    if(before)pm.children.reverse();
    observer(pm,'childList').fire([{target:pm,addedNodes:[music],removedNodes:[]}]);
    clock.frames();native();check('channel',1264);
    assert.equal(music.getAttribute('data-propan-owner'),'channel');
    root.setAttribute('hidden','');
    observer(root,'attributes').fire([{target:root,attributeName:'hidden'}]);
    native();check('channel',1264);
    root.removeAttribute('hidden');c.runSync();
    assert.equal(root.getAttribute('data-propan-owner'),'channel');
    c.dispose({cleanDom:true});
    assert.ok(observers.every(o=>!o.targets.length));
    assert.equal(clock.jobs.size,0);
  }
});

test('Gaming evidence expires with the item, route or lifecycle and never excludes a fresh channel',()=>{
  for(const mode of ['replace','unknown','restart','fresh','direct','music']) {
    const {root,pm,grid,c,nav,check}=setup(mode==='direct'?'/@a':'/gaming',mode==='music'?'music':'channels');
    if(!['fresh','direct','music'].includes(mode)) {
      root.queries.set(gamingLink,[new Element('a')]);c.runSync();
      root.queries.delete(gamingLink);
    }
    if(mode==='replace') {
      nav('/channel/topic','popstate');
      assert.equal(root.hasAttribute('data-propan-owner'),false);
      grid.isConnected=false;root.children=[];
      root.append(new Element('ytd-rich-grid-renderer'));
    }
    if(mode==='unknown'||mode==='fresh')nav('/other');
    if(mode==='restart'){c.dispose({cleanDom:true});c.start();}
    if(mode==='direct')check('channel',1264);
    nav(mode==='music'?'/channel/topic':'/@a','popstate');check('channel',1264);
    assert.equal(pm.children[0].getAttribute('data-propan-owner'),'channel');
    c.dispose({cleanDom:true});
  }
});

test('background cleanup of a different root preserves the displayed Gaming item until resume',()=>{
  const {root,pm,nav,doc,observer,clock,c}=setup('/gaming','channels');
  const cached=new Element('ytd-browse',{hidden:'','page-subtype':'music'});
  pm.append(cached);
  root.queries.set(gamingLink,[new Element('a')]);c.runSync();
  doc.hidden=true;doc.dispatchEvent({type:'visibilitychange'});
  const count=c.getDiagnostics().syncCount;
  root.queries.delete(gamingLink);
  nav('/channel/topic','popstate');
  pm.children.pop();cached.isConnected=false;
  observer(pm,'childList').fire([{target:pm,addedNodes:[],removedNodes:[cached]}]);
  assert.equal(observer(cached,'attributes'),undefined);
  assert.equal(c.getDiagnostics().syncCount,count);
  doc.hidden=false;doc.dispatchEvent({type:'visibilitychange'});clock.frames();
  assert.equal(root.hasAttribute('data-propan-owner'),false);
  c.dispose({cleanDom:true});
});
