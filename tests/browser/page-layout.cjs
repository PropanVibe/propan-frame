'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomUUID}=require('node:crypto');
const {browser}=require('../helpers/cdp.cjs');
const {navigateFixture}=require('../helpers/fixture-navigation.cjs');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../../',file),'utf8');
const styles=JSON.parse(read('extension/manifest.json')).content_scripts[0].css.map(file=>read('extension/'+file)).join('\n');
let chrome,server,origin;
before(async()=>{
  server=http.createServer((req,res)=>{
    const marker=req.url.slice(1);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','text/html;charset=utf-8');
    res.end(`<!doctype html><meta name="propan-test-fixture" content="${/^[a-f0-9-]{36}$/.test(marker)?marker:''}"><body></body>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  chrome=await browser();
});
after(async()=>{await chrome?.close();server?.close();});
async function resize(width,height=1080) {
  await chrome.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
}
async function start(width=1920,height=1080) {
  await resize(width,height);
  const id=randomUUID();
  await navigateFixture(chrome,origin+'/'+id,id);
  for (const file of ['config','page-state','geometry']) await chrome.evaluate(read('extension/core/'+file+'.js'));
  await chrome.evaluate(read('tests/helpers/layout-fixture.js'));
  await chrome.evaluate(`document.head.appendChild(document.createElement('style')).textContent=${JSON.stringify(styles)};void 0`);
}
async function key(key,code){
  for(const type of ['keyDown','keyUp'])await chrome.send('Input.dispatchKeyEvent',
    {type,key,code:key,windowsVirtualKeyCode:code,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})});
}
function near(actual,expected){assert.ok(Math.abs(actual-expected)<.6,`${actual} ≈ ${expected}`);}
test('ordinary Home rows, skeleton, partial row and continuation through breakpoints and 4K',async()=>{
  await start();
  for(const w of [1280,1559,1560,1920,1935,1936,3070,3840]) {
    await resize(w);
    const {row,track,skeleton,last,area,shelf,more,overflow}=await chrome.evaluate('fixture.home()');
    near(track.width,area.width*.85);near(track.x,area.x+(area.width-track.width)/2);
    near(skeleton.width,track.width);near(skeleton.x,track.x);
    near(row.at(-1).x+row.at(-1).width-row[0].x,track.width);
    near(row[1].x-row[0].x-row[0].width,16);
    near(row[0].height,row[0].width*9/16);near(last.width,row[0].width);
    near(more.width,track.width);near(shelf.width,track.width);
    assert.ok(!overflow);assert.ok(row[0].width<=304.01&&row[0].width>=220);
  }
});
test('inner grid gutter, constrained directory and History header line up with list and filters',async()=>{
  await start();
  for(const [kind,width] of [['history',1360],['playlists',1264],['channels',1120]]) {
    const r=await chrome.evaluate(`fixture.heading('${kind}')`);
    near(r.title.width,width);near(r.title.x,r.filter.x);near(r.title.x,r.list.x);
    if(r.secondary){near(r.secondary.width,441);near(r.secondary.x,r.list.x+r.list.width);}
  }
  await resize(900,600);
  const r=await chrome.evaluate("fixture.heading('history')");
  near(r.secondary.width,r.list.width);assert.ok(r.secondary.y+r.secondary.height<=r.list.y);
});
test('Account loading, replaced and reused main, submenu and unrelated system popup',async()=>{
  await start();
  await chrome.evaluate('fixture.masthead()');
  for(let i=0;i<10;i++){
    const loading=await chrome.evaluate("fixture.panel('account')");
    const main=await chrome.evaluate(`fixture.panel('main',${Boolean(i%2)})`);
    assert.deepEqual(loading.box,main.box);assert.deepEqual(main.wrapper,main.box);
    near(main.box.height,676);near(main.box.width,300);near(main.box.y,56);
    near(main.box.x+300,main.avatar.x+main.avatar.width);
  }
  const sub=await chrome.evaluate("fixture.panel('submenu',true)");
  near(sub.box.height,175);
  near((await chrome.evaluate("fixture.panel('main',true)")).box.height,676);
  const other=await chrome.evaluate("fixture.panel('system',true)");
  near(other.box.x,44);near(other.box.y,11);near(other.box.height,108);
  const notifications=await chrome.evaluate("fixture.panel('notifications')");
  near(notifications.box.width,440);near(notifications.box.height,676);
  await resize(800,260);
  const low=await chrome.evaluate("fixture.panel('account')");
  near(low.box.height,240);near(low.box.y,11);
  assert.deepEqual(low.box,(await chrome.evaluate("fixture.panel('main')")).box);
});
test('Create follows its trigger across resize, keyboard close, reuse and collision fallback',async()=>{
  await start();
  await chrome.evaluate("fixture.masthead();document.querySelector('#create').focus()");
  await key('Enter',13);
  for(const w of [1920,1200]) {
    await resize(w);
    const {box,create,focus}=await chrome.evaluate('fixture.measure()');
    near(box.x+box.width,create.x+create.width);near(box.y,56);
    near(box.height,144);near(box.width,204);assert.ok(focus);
  }
  await key('Escape',27);
  assert.ok(await chrome.evaluate("document.activeElement.id==='create'&&!document.querySelector('#contentWrapper>*')"));
  const unrelated=await chrome.evaluate("fixture.panel('system')");
  near(unrelated.box.x,44);near(unrelated.box.y,11);
  await resize(460,320);
  near((await chrome.evaluate("fixture.panel('creation')")).box.x,44);
  await resize(1280);
  near((await chrome.evaluate("document.documentElement.dir='rtl';fixture.panel('creation')")).box.x,44);
});

test('library and channel shelves share four slots, keep short rows and scroll to later items',async()=>{
  await start();
  for(const kind of ['you','channel']) {
    for(const count of [3,6]) {
      const metrics=await chrome.evaluate(`(()=>{
        const item='<yt-lockup-view-model><a href="/watch?v=a">Video</a></yt-lockup-view-model>';
        fixture.mount('${kind}', '<ytd-two-column-browse-results-renderer><div id="primary">'+
          '<yt-horizontal-list-renderer style="display:block"><div id="scroll-container" style="overflow:auto">'+
          '<div id="items" class="yt-horizontal-list-renderer" style="display:flex;width:max-content">'+
          item.repeat(${count})+'</div></div></yt-horizontal-list-renderer></div></ytd-two-column-browse-results-renderer>');
        const port=document.querySelector('#scroll-container'),items=Array.from(port.querySelectorAll('yt-lockup-view-model'));
        const row=items.map(fixture.rect);port.scrollLeft=port.scrollWidth;
        return {port:fixture.rect(port),row,scrolled:port.scrollLeft,last:fixture.rect(items.at(-1))};
      })()`);
      near(metrics.port.width,1264);near(metrics.row[0].width,304);
      near(metrics.row[1].x-metrics.row[0].x,320);
      assert.equal(metrics.scrolled>0,count>4);
      assert.ok(metrics.last.x+metrics.last.width<=metrics.port.x+metrics.port.width);
    }
  }
});

test('playlist keeps index slots and full action targets in desktop and stacked layouts',async()=>{
  await start();
  for(const width of [1920,880]) {
    await resize(width);
    const r=await chrome.evaluate(`(()=>{
      const action=label=>'<div class="ytFlexibleActionsViewModelAction" style="flex-grow:1;min-width:0">'+
        '<button class="ytSpecButtonShapeNextHost" style="width:100%;font-size:21px"><span class="ytSpecButtonShapeNextButtonTextContent">'+label+'</span></button></div>';
      fixture.mount('playlist','<div class="page-header-sidebar" style="position:fixed;height:500px">'+
        '<div class="ytPageHeaderViewModelDisplayAsSidebar"><div class="ytFlexibleActionsViewModelActionRow" style="display:flex">'+
        action('Воспроизвести все')+action('Перемешать')+'</div></div></div>'+
        '<div id="alert-banner"><yt-alert-with-actions-renderer style="display:block">Notice</yt-alert-with-actions-renderer></div><ytd-two-column-browse-results-renderer><div id="primary">'+
        '<yt-section-list-renderer><div class="ytSectionListRendererContents" style="padding:0 48px">'+
        '<div id="slot" style="display:inline-block;width:32px">1</div><span id="thumb">Video</span>'+
        '</div></yt-section-list-renderer></div></ytd-two-column-browse-results-renderer>');
      document.querySelector('ytd-browse').setAttribute('has-page-header-sidebar','');
      const buttons=Array.from(document.querySelectorAll('button'));
      buttons[1].focus();
      return {card:fixture.rect('.page-header-sidebar'),slot:fixture.rect('#slot'),thumb:fixture.rect('#thumb'),
        banner:fixture.rect('yt-alert-with-actions-renderer'),focus:document.activeElement===buttons[1],
        fits:buttons.every(b=>b.scrollWidth<=b.clientWidth+1&&b.clientHeight>=32)};
    })()`);
    assert.ok(r.focus && r.fits);near(r.slot.width,32);near(r.thumb.x-r.slot.x,32);
    near(r.slot.x,r.banner.x);
    if(width===1920)near(r.slot.x-r.card.x-r.card.width,24);
    else {near(r.slot.x,r.card.x);assert.ok(r.slot.y>=r.card.y+r.card.height);}
  }
});

test('Notifications comments keep their own scrollport and Create never styles generic menus',async()=>{
  await start();
  const r=await chrome.evaluate(`(()=>{
    fixture.masthead();fixture.panel('notifications');
    const sub=document.querySelector('#submenu');sub.hidden=false;
    sub.innerHTML='<ytd-multi-page-menu-renderer menu-style="multi-page-menu-style-type-comments">'+
      '<div id="container" class="ytd-multi-page-menu-renderer"><div style="height:1300px">Comments</div></div></ytd-multi-page-menu-renderer>';
    const scroller=sub.querySelector('#container');scroller.scrollTop=100;
    return {comments:fixture.rect(sub.firstElementChild),scrolled:scroller.scrollTop};
  })()`);
  near(r.comments.width,440);assert.equal(r.scrolled,100);
  for(const name of ['ytd-menu-popup-renderer','ytd-add-to-playlist-renderer']) {
    const rect=await chrome.evaluate(`(()=>{
      fixture.panel('creation');
      const wrapper=document.querySelector('#contentWrapper');
      wrapper.innerHTML='<${name} style="display:block;width:225px;height:165px"></${name}>';
      return fixture.rect(wrapper.firstElementChild);
    })()`);
    assert.deepEqual(rect,{x:44,y:11,width:225,height:165});
  }
});

test('Account keyboard opening keeps focus, transparent remainder allows outside clicks',async()=>{
  await start(1280,960);
  await chrome.send('Emulation.setEmulatedMedia',{features:[
    {name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}
  ]});
  try {
    await chrome.evaluate("fixture.masthead();document.querySelector('#avatar-btn').focus()");
    await key('Enter',13);
    const loading=await chrome.evaluate('fixture.measure()');
    const main=await chrome.evaluate("fixture.panel('main',true)");
    assert.ok(loading.focus&&main.focus);assert.deepEqual(loading.box,main.box);
    await key('Escape',27);
    assert.equal(await chrome.evaluate('document.activeElement.id'),'avatar-btn');
    await key('Enter',13);
    const {box}=await chrome.evaluate("fixture.panel('main',true)");
    const x=box.x+12,y=box.y+box.height+16;
    for(const type of ['mousePressed','mouseReleased'])await chrome.send('Input.dispatchMouseEvent',
      {type,x,y,button:'left',clickCount:1});
    assert.equal(await chrome.evaluate("document.querySelector('#contentWrapper').childElementCount"),0);
  } finally {
    await chrome.send('Emulation.setEmulatedMedia',{features:[]});
  }
});

test('History keeps dates close to their own Shorts and videos across the controls breakpoint',async()=>{
  await start();
  const gap=(above,below)=>below.y-above.y-above.height;
  for(const [width,height,guide,scale] of [[1920,1080,72,1],[1536,340,240,1],[1280,720,72,1.5],[960,540,72,1],[550,420,0,1.5]]) {
    await resize(width,height);
    for(const mode of ['mixed','shorts','music','empty','loading']) {
      const r=await chrome.evaluate(`fixture.historyList('${mode}',${guide},${scale})`);
      assert.ok(!r.overflow);
      near(r.title.x,r.filter.x);
      if(width===1920)near(r.area.width,1360);
      if(r.area.width<920) {
        near(r.controls.width,r.area.width);
        assert.ok(gap(r.controls,r.filter)>=12);
      } else {
        near(r.controls.width,441);
        near(r.search.y,r.filter.y);
        near(r.controls.x+r.controls.width,r.area.x+r.area.width);
      }
      if(r.status) {
        assert.ok(r.status.height>0 && gap(r.filter,r.status)>=0);
        continue;
      }
      const [today,yesterday]=r.dates;
      near(today.x,r.filter.x);near(yesterday.x,today.x);
      near(gap(r.filter,today),20);
      near(gap(yesterday,r.videos.at(-2)),16);
      near(gap(r.videos.at(-2),r.videos.at(-1)),16);
      near(r.videos[0].x,today.x);
      if(mode!=='shorts')near(gap(r.videos[0],yesterday),24);
      if(mode==='music')near(gap(today,r.videos[0]),16);
      else {
        near(r.shelf.x,today.x);near(r.card.x,today.x);
        near(gap(today,r.shelf),16);near(gap(r.shelf,r.card),16);
        const count=Math.round((r.shelf.width+16)/(r.card.width+16));
        near(r.shelf.width,count*(r.card.width+16)-16);
        const step=await chrome.evaluate("fixture.rect('#items > :first-child').width");
        near(step,r.card.width+16);
        await chrome.evaluate("document.querySelector('#next').focus()");
        await key('Enter',13);
        assert.ok(await chrome.evaluate(`(()=>{
          const port=document.querySelector('#scroll-container');
          const last=fixture.rect('#items > :last-child');
          return port.scrollLeft>0 && last.x+last.width<=port.getBoundingClientRect().right+1;
        })()`));
        // The arrow carousel moves the track itself when the last card receives focus.
        assert.ok(await chrome.evaluate(`(()=>{
          const port=document.querySelector('#scroll-container'),items=port.querySelector('#items');
          port.scrollLeft=0;
          items.style.transform='translateX(0px)';
          items.lastElementChild.focus();
          items.style.transform='translateX('+(port.clientWidth-items.offsetWidth)+'px)';
          const last=fixture.rect(items.lastElementChild);
          return port.scrollLeft===0 && Math.abs(last.x+last.width-port.getBoundingClientRect().right)<1;
        })()`));
        const compact=await chrome.evaluate(`(()=>{
          const items=document.querySelector('#items');
          items.style.transform='';
          items.replaceChildren(items.firstElementChild);
          return fixture.rect('ytd-reel-shelf-renderer > #header,.grid-subheader');
        })()`);
        near(compact.width,r.card.width);
      }
    }
  }
});

test('History controls remain keyboard reachable in a short viewport and after stacking',async()=>{
  await start(1536,260);
  await chrome.evaluate("fixture.historyList('mixed',72,1.5);document.querySelector('input').focus()");
  assert.ok(await chrome.evaluate("document.activeElement.type==='search'"));
  for(let i=0;i<4;i++)await key('Tab',9);
  assert.ok(await chrome.evaluate(`(()=>{
    const panel=document.querySelector('#secondary'),last=panel.lastElementChild;
    return document.activeElement===last && panel.scrollTop>0 &&
      last.getBoundingClientRect().bottom<=panel.getBoundingClientRect().bottom+1;
  })()`));
  await resize(800,500);
  await chrome.evaluate("fixture.apply('history')");
  assert.ok(await chrome.evaluate(`(()=>{
    const panel=document.querySelector('#secondary');
    return getComputedStyle(panel).position==='static' && document.activeElement===panel.lastElementChild &&
      panel.scrollHeight<=panel.clientHeight && panel.getBoundingClientRect().bottom<=fixture.rect('#filter').y;
  })()`));
});

test('Channel Back centers the first fixed header even with hidden-state native insets',async()=>{
  await start();
  for(const [width,guide] of [[1920,72],[1536,240],[740,0]]) {
    await resize(width);
    const result=await chrome.evaluate(`(()=>{
      fixture.mount('channel', \`<style>
        tp-yt-app-header-layout {display:block}
        tp-yt-app-header[fixed] {position:fixed;top:56px;transform:translateY(-12px)}
        #contentContainer {position:relative}
        #page-header-banner {height:120px}
        #avatar {width:160px;height:160px}
        #tabs {display:flex;height:48px}
        #tabsContainer {overflow:auto}
        #tabs-divider {position:absolute;height:1px}
        ytd-two-column-browse-results-renderer {height:100px}
        [hidden] {display:none!important}
      </style><div id="header"><ytd-tabbed-page-header>
        <tp-yt-app-header-layout><div id="wrapper"><tp-yt-app-header fixed id="header">
          <div id="contentContainer"><div id="page-header-container">
            <div id="page-header-banner"></div><div id="page-header"><div id="avatar"></div></div>
          </div><div id="tabs-divider"></div>
          <tp-yt-paper-tabs scrollable id="tabs"><div id="tabsContainer"><div style="width:800px">Tabs</div></div>
            <button style="width:48px">→</button></tp-yt-paper-tabs></div>
        </tp-yt-app-header></div></tp-yt-app-header-layout>
      </ytd-tabbed-page-header></div><ytd-two-column-browse-results-renderer></ytd-two-column-browse-results-renderer>\`,${guide});
      const q=s=>document.querySelector(s),root=q('ytd-browse'),header=q('tp-yt-app-header');
      const pm=q('#page-manager'),tabs=q('#tabsContainer'),arrow=q('#tabs button');
      const measure=()=>['#page-header-banner','#page-header','#avatar','#tabs','#tabs-divider',
        'ytd-two-column-browse-results-renderer'].map(fixture.rect);
      arrow.hidden=tabs.scrollWidth<=tabs.clientWidth;
      root.hidden=true;
      const watch=pm.appendChild(document.createElement('ytd-watch-flexy'));
      PropanYouTube.geometry.applyGeometry(document,{pageKind:'watch',pageRoot:watch,watchMode:'standard',
        availableWidth:innerWidth,availableHeight:innerHeight,sidebarState:'none'});
      const released=!root.hasAttribute('data-propan-owner') &&
        !root.style.getPropertyValue('--propan-available-width') && !root.style.getPropertyValue('--propan-available-left');
      header.style.left='0px';header.style.right=innerWidth+'px';
      watch.remove();root.hidden=false;
      fixture.apply('channel');
      const first=measure(),frame=fixture.rect('#contentContainer'),area=fixture.rect(pm);
      const native=fixture.rect(header);
      // Native right can be rounded to a whole pixel at fractional zoom.
      header.style.right=(innerWidth-.375)+'px';
      const fractional=measure();
      header.style.left=area.x+'px';header.style.right='0px';
      const settled=measure();
      tabs.scrollLeft=tabs.scrollWidth;
      const scroll=tabs.scrollLeft;
      document.documentElement.dir='rtl';
      header.style.left='0px';header.style.right=innerWidth+'px';
      const fallback=fixture.rect('#contentContainer');
      document.documentElement.dir='ltr';
      return {released,first,fractional,settled,frame,area,native,fallback,arrow:!arrow.hidden,scroll};
    })()`);
    assert.ok(result.released);
    assert.deepEqual(result.first,result.settled);
    assert.deepEqual(result.fractional,result.settled);
    near(result.frame.x,guide);near(result.frame.width,result.area.width);near(result.frame.y,44);
    const grid=result.first.at(-1);
    for(const [i,box] of result.first.entries()) {
      near(box.x,grid.x);near(box.width,i===2?160:grid.width);
    }
    if(width===1920)near(grid.width,1264);
    assert.equal(result.arrow,width===740);assert.equal(result.scroll>0,width===740);
    near(result.native.width,0);near(result.fallback.width,0);
  }
});

test('Channel width and inset follow the same manager box after a real resize without guide signals',async()=>{
  await start(1536,900);
  await chrome.evaluate(read('extension/core/lifecycle.js'));
  const rows=await chrome.evaluate(`(async()=>{
    fixture.mount('channel', '<ytd-tabbed-page-header><tp-yt-app-header-layout><div id="wrapper">'+
      '<tp-yt-app-header fixed id="header"><div id="contentContainer"><div id="page-header-banner"></div></div>'+
      '</tp-yt-app-header></div></tp-yt-app-header-layout></ytd-tabbed-page-header>',48);
    const pm=document.querySelector('#page-manager'),root=pm.firstElementChild;
    pm.style.cssText='margin-left:48px;width:1100px;height:300px';
    root.style.height='200px';root.setAttribute('page-subtype','channels');
    const header=root.querySelector('tp-yt-app-header'),banner=root.querySelector('#page-header-banner');
    header.style.cssText='position:fixed;left:0;width:0.5px;top:56px';
    banner.style.height='80px';
    const {pageState,geometry,lifecycle}=PropanYouTube;
    const c=lifecycle.createLifecycle({win:window,doc:document,geometry,
      pageState:{...pageState,detectPageKind:()=> 'channel'}});
    const frame=()=>new Promise(requestAnimationFrame);
    const rows=[];
    c.start();
    try {
      await frame();await frame();
      for(const collapsed of [true,false])for(const [left,width] of [[122,1050],[48,1100]]) {
        const delivered=new Promise(resolve=>{
          const ro=new ResizeObserver(([entry])=>{
            if(entry.contentRect.width!==width)return;
            ro.disconnect();resolve();
          });
          ro.observe(pm);
        });
        pm.style.marginLeft=left+'px';pm.style.width=width+'px';
        header.style.left=(collapsed?0:left)+'px';header.style.width=(collapsed?0.5:width)+'px';
        await delivered;await frame();
        const measure=()=>[pm.getBoundingClientRect().left,parseFloat(root.style.getPropertyValue('--propan-available-left')),
          banner.getBoundingClientRect().left+banner.getBoundingClientRect().width/2];
        const first=measure();await frame();await frame();
        rows.push({left,width,first,last:measure(),errors:c.getDiagnostics().errorCount});
      }
    } finally {c.dispose({cleanDom:true});}
    return rows;
  })()`);
  for(const {left,width,first,last,errors} of rows) {
    assert.equal(errors,0);
    for(const sample of [first,last]) {
      near(sample[0],left);near(sample[1],left);near(sample[2],left+width/2);
    }
  }
});

test('Music details follow shelf insets and posts without resizing a normal channel',async()=>{
  await start();
  const result=await chrome.evaluate(`(()=>{
    const {mount,rect}=fixture;
    mount('channel','<div id="header"><ytd-carousel-header-renderer style="display:block"><div id="banner"></div>'+
      '<ytd-topic-channel-details-renderer style="display:block;width:calc(100% - 48px);margin:auto" class="grid-disabled">'+
      '<div id="channel-header-container" style="display:flex"><a>Avatar</a><button id="subscribe-button">Action</button></div>'+
      '<div id="tabs">Tabs</div></ytd-topic-channel-details-renderer></ytd-carousel-header-renderer></div>'+
      '<ytd-two-column-browse-results-renderer><div style="margin-inline:8px" id="row"></div></ytd-two-column-browse-results-renderer>');
    const root=document.querySelector('ytd-browse');
    root.setAttribute('page-subtype','music');
    const music=['a','#tabs','#subscribe-button','#row','#banner'].map(rect);
    document.querySelector('ytd-topic-channel-details-renderer').classList.remove('grid-disabled');
    const posts=rect('#tabs');
    root.setAttribute('page-subtype','channels');
    return {music,posts,channel:rect('#tabs')};
  })()`);
  const [avatar,tabs,action,row,banner]=result.music;
  near(avatar.x,row.x);near(tabs.x,row.x);near(action.x+action.width,row.x+row.width);
  near(row.width,1248);near(banner.width,1264);near(result.posts.x,row.x-8);near(result.channel.width,1800);
});

test('Playables keeps portrait covers and native column counts, with a native fallback',async()=>{
  await start();
  const result=await chrome.evaluate(`(()=>{
    const {mount,rect}=fixture;
    const item='<ytd-rich-item-renderer is-mini-game-card-shelf style="width:210px;margin-inline:2px">'+
      '<div id="content"><ytd-mini-game-card-view-model style="display:block;aspect-ratio:5/7"></ytd-mini-game-card-view-model></div></ytd-rich-item-renderer>';
    mount('playables','<ytd-two-column-browse-results-renderer style="max-width:1284px;margin:auto"><div id="primary">'+
      '<ytd-rich-grid-renderer is-compact-grid style="--ytd-rich-grid-mini-game-cards-per-row:6"><div id="contents">'+
      item.repeat(7)+'</div></ytd-rich-grid-renderer></div></ytd-two-column-browse-results-renderer>');
    const root=document.querySelector('ytd-browse'), grid=document.querySelector('ytd-rich-grid-renderer');
    root.setAttribute('page-subtype','playables');
    const cards=()=>Array.from(document.querySelectorAll('ytd-mini-game-card-view-model'),rect);
    const six=cards();
    grid.style.setProperty('--ytd-rich-grid-mini-game-cards-per-row',4);
    const four=cards();
    grid.removeAttribute('is-compact-grid');
    const native=cards()[0];
    grid.setAttribute('is-compact-grid','');
    fixture.apply('unsupported');
    return {six,four,native,other:cards()[0]};
  })()`);
  for(const [n,cards] of [[6,result.six],[4,result.four]]) {
    near(cards[n-1].x+cards[n-1].width-cards[0].x,1848*.85);
    near(cards[1].x-cards[0].x-cards[0].width,16);
    near(cards[n].x,cards[0].x);near(cards[n].width,cards[0].width);
    near(cards[0].height,cards[0].width*7/5);
  }
  near(result.native.width,210);near(result.other.width,210);
});

test('Music outer background and promo follow the grid once, preserving inner edges and narrow controls',async()=>{
  await start();
  for(const [width,guide] of [[1920,72],[1920,240],[1536,72],[1536,240],[1280,72],[1279,72],[960,72],[500,0]]) {
    await resize(width);
    const r=await chrome.evaluate(`(()=>{
      const {mount,rect}=fixture;
      mount('channel','<div id="header"><ytd-carousel-header-renderer style="display:block;background:#ddd">'+
        '<ytd-default-promo-panel-renderer id="promo" style="display:block;height:460px;position:relative">'+
        '<div id="content" style="position:absolute;width:1284px"><a href="#slide" style="display:block;height:140px"></a></div>'+
        '</ytd-default-promo-panel-renderer>'+
        '<ytd-topic-channel-details-renderer class="grid-disabled" style="display:block;height:160px">'+
        '<div id="tabs"></div></ytd-topic-channel-details-renderer></ytd-carousel-header-renderer></div>'+
        '<ytd-two-column-browse-results-renderer><div id="row" style="height:200px;margin-inline:8px"></div>'+
        '</ytd-two-column-browse-results-renderer>',${guide});
      const root=document.querySelector('ytd-browse'),carousel=root.querySelector('ytd-carousel-header-renderer');
      const normal=rect(carousel);
      root.setAttribute('page-subtype','music');
      const area=rect('#page-manager'),outer=rect(carousel),promo=rect('#promo'),tabs=rect('#tabs'),row=rect('#row');
      const intercepted=outer.width<area.width && [outer.x-2,outer.x+outer.width+2].some(x=>carousel.contains(document.elementFromPoint(x,120)));
      carousel.remove();
      return {area,normal,outer,promo,tabs,row,intercepted,empty:rect('#header').height};
    })()`);
    near(r.normal.width,r.area.width);near(r.empty,0);
    near(r.outer.width,width>=1280?r.row.width+16:r.area.width);
    near(r.outer.x,(r.area.width-r.outer.width)/2+guide);
    near(r.promo.x,r.outer.x);near(r.promo.width,r.outer.width);near(r.promo.height,460);
    near(r.outer.height,620);near(r.tabs.x,r.row.x);near(r.tabs.width,r.row.width);
    assert.equal(r.intercepted,false);
  }
});

test('delayed Back keeps the shopfront local through overlap and releases a reused Browse before paint',async()=>{
  await start();
  await chrome.evaluate(read('extension/core/lifecycle.js'));
  const samples=await chrome.evaluate(`(async()=>{
    const {mount,rect}=fixture;
    mount('memberships','<style>[hidden]{display:none!important} .list{max-width:1096px;margin:auto}'+
      'yt-sponsorships-destination-hub-header-view-model{display:block;height:120px}</style>'+
      '<ytd-two-column-browse-results-renderer class="list"><div id="primary">'+
      '<yt-sponsorships-destination-hub-header-view-model></yt-sponsorships-destination-hub-header-view-model>'+
      '</div></ytd-two-column-browse-results-renderer>');
    const pm=document.querySelector('#page-manager'),root=pm.firstElementChild,main=root.querySelector('.list');
    root.setAttribute('page-subtype','channel-memberships-shopfront');
    const {pageState,geometry,lifecycle}=PropanYouTube;
    // Exercise production routing without navigating the fixture off localhost.
    let url='https://www.youtube.com/channel_memberships';
    const c=lifecycle.createLifecycle({win:window,doc:document,geometry,pageState:{
      ...pageState,detectPageKind:()=>pageState.detectPageKind(url,document),
      resolvePageOwners:(kind,previous)=>pageState.resolvePageOwners(kind,previous,document,url)
    }});
    const frame=()=>new Promise(requestAnimationFrame);
    const rows=[];
    c.start();
    try {
      await frame();
      rows.push(rect(main));
      url='https://www.youtube.com/gaming';dispatchEvent(new PopStateEvent('popstate'));
      for(let i=0;i<4;i++){await frame();rows.push(rect(main))}
      root.setAttribute('page-subtype','channels');
      const game=document.createElement('ytd-browse');
      game.setAttribute('page-subtype','channels');
      game.innerHTML='<ytd-two-column-browse-results-renderer style="width:1308px;margin:auto">'+
        '<ytd-rich-grid-renderer style="width:950px;height:140px;--ytd-rich-grid-items-per-row:6"></ytd-rich-grid-renderer>'+
        '</ytd-two-column-browse-results-renderer>';
      pm.append(game);await frame();await frame();rows.push(rect(main));
      const grid=game.querySelector('ytd-rich-grid-renderer');
      const native=[rect(game.firstChild).width,rect(grid).width,getComputedStyle(grid).getPropertyValue('--ytd-rich-grid-items-per-row')];
      main.querySelector('#primary').replaceChildren(document.createElement('div'));
      await Promise.resolve();
      const released=[rect(main).width,root.dataset.propanOwner,game.dataset.propanOwner,document.documentElement.dataset.propanActive];
      const settled=c.getDiagnostics();
      await frame();await frame();
      return {rows,native,released,waiting:settled.hasContentObserver,errors:settled.errorCount,
        idle:c.getDiagnostics().syncCount===settled.syncCount};
    } finally {c.dispose({cleanDom:true})}
  })()`);
  for(const row of samples.rows){near(row.x,364);near(row.width,1264)}
  assert.deepEqual(samples.native,[1308,950,'6']);
  assert.deepEqual(samples.released,[1096,null,null,'false']);
  assert.equal(samples.waiting,false);assert.equal(samples.errors,0);assert.equal(samples.idle,true);
});

test('Gaming releases the same item after separate moves of the item and its wrapper',async()=>{
  await start();
  await chrome.evaluate(read('extension/core/lifecycle.js'));
  const rows=await chrome.evaluate(`(async()=>{
    fixture.mount('memberships','<ytd-two-column-browse-results-renderer style="max-width:1096px">'+
      '<div id="primary"><yt-sponsorships-destination-hub-header-view-model style="display:block;height:80px">'+
      '</yt-sponsorships-destination-hub-header-view-model></div></ytd-two-column-browse-results-renderer>');
    const root=document.querySelector('ytd-browse'),main=root.firstElementChild,item=main.firstElementChild.firstElementChild;
    root.setAttribute('page-subtype','channel-memberships-shopfront');
    const {pageState,geometry,lifecycle}=PropanYouTube;
    let url='https://www.youtube.com/channel_memberships';
    const c=lifecycle.createLifecycle({win:window,doc:document,geometry,pageState:{...pageState,
      detectPageKind:()=>pageState.detectPageKind(url,document),
      resolvePageOwners:(k,p)=>pageState.resolvePageOwners(k,p,document,url)}});
    const sample=()=>[main.offsetWidth,root.dataset.propanOwner,document.documentElement.dataset.propanPage,
      document.documentElement.dataset.propanActive,c.getDiagnostics().hasContentObserver];
    const wrap=node=>{const w=document.createElement('div');node.before(w);w.append(node);return w};
    c.start();
    try {
      await new Promise(requestAnimationFrame);
      url='https://www.youtube.com/gaming';dispatchEvent(new PopStateEvent('popstate'));
      await new Promise(requestAnimationFrame);
      const result=[sample()];
      const inner=wrap(item);await Promise.resolve();result.push(sample());
      wrap(inner);await Promise.resolve();result.push(sample());
      inner.remove();await Promise.resolve();result.push(sample());
      return result;
    } finally {c.dispose({cleanDom:true})}
  })()`);
  for(const row of rows.slice(0,3))assert.deepEqual(row,[1264,'memberships','memberships','true',true]);
  assert.deepEqual(rows[3],[1096,null,'unsupported','false',false]);
});

test('Back cannot narrow a Gaming shelf before Music arrives when only its link disappears',async()=>{
  await start(1630,845);
  await chrome.evaluate(read('extension/core/lifecycle.js'));
  const {samples,overlap,hidden,reused,errors}=await chrome.evaluate(`(async()=>{
    document.body.innerHTML='<style>body{margin:0}#page-manager{margin-left:240px}'+
      '[hidden]{display:none!important}ytd-browse,ytd-two-column-browse-results-renderer,article{display:block;min-height:50px}</style>'+
      '<ytd-app guide-persistent-and-visible><div id="page-manager"><ytd-browse page-subtype="channels">'+
      '<ytd-two-column-browse-results-renderer><div id="primary">'+
      '<ytd-rich-list-header-renderer><a href="/gaming/games">Games</a></ytd-rich-list-header-renderer>'+
      '<article>Shelf</article></div></ytd-two-column-browse-results-renderer></ytd-browse></div></ytd-app>';
    const pm=document.querySelector('#page-manager'),game=pm.firstChild,box=game.firstChild;
    const header=box.querySelector('ytd-rich-list-header-renderer'),link=header.firstChild;
    const {pageState,geometry,lifecycle}=PropanYouTube;
    let url='https://www.youtube.com/gaming';
    const c=lifecycle.createLifecycle({win:window,doc:document,geometry,pageState:{...pageState,
      detectPageKind:()=>pageState.detectPageKind(url,document),
      resolvePageOwners:(k,p)=>pageState.resolvePageOwners(k,p,document,url)}});
    const frame=()=>new Promise(requestAnimationFrame);
    const sample=()=>[box.offsetWidth,game.dataset.propanOwner];
    c.start();
    try {
      await frame();
      const samples=[sample()];
      link.remove();
      url='https://www.youtube.com/channel/topic';dispatchEvent(new PopStateEvent('popstate'));
      for(let i=0;i<3;i++){await frame();samples.push(sample())}
      header.append(link);dispatchEvent(new Event('yt-navigate-finish'));
      await frame();samples.push(sample());c.runSync();samples.push(sample());
      const music=document.createElement('ytd-browse');
      music.setAttribute('page-subtype','music');music.innerHTML='<article>Music</article>';
      pm.prepend(music);await frame();await frame();
      const overlap=[...sample(),music.dataset.propanOwner];
      game.hidden=true;await Promise.resolve();
      const hidden=[...sample(),music.dataset.propanOwner];
      box.firstChild.replaceChildren(document.createElement('article'));
      game.hidden=false;await Promise.resolve();
      return {samples,overlap,hidden,reused:sample(),errors:c.getDiagnostics().errorCount};
    } finally {c.dispose({cleanDom:true})}
  })()`);
  assert.equal(errors,0);
  for(const row of samples)assert.deepEqual(row,[1390,null]);
  assert.deepEqual(overlap,[1390,null,'channel']);
  assert.deepEqual(hidden,[0,null,'channel']);
  assert.deepEqual(reused,[1182,'channel']);
});

test('Browse and Search shelf scope survives owner changes and excludes Watch',async()=>{
  await start(1536);
  const result=await chrome.evaluate(`(()=>{
    // Guard the invalidation boundary directly. A wall-clock budget on a tiny
    // fixture would not catch costly selector work on a populated Watch page.
    const roots=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules]);
    const scoped=roots.some(rule=>rule.constructor.name==='CSSScopeRule' &&
      rule.start.includes('ytd-browse') && rule.start.includes('ytd-search') &&
      [...rule.cssRules].some(child=>child.selectorText?.includes('ytdRichItemRendererIsMiniGameCardShelf')));
    const html=document.documentElement;
    html.dataset.propanActive='true';
    document.body.innerHTML='<ytd-watch-flexy></ytd-watch-flexy><ytd-search><ytd-rich-shelf-renderer is-shorts></ytd-rich-shelf-renderer></ytd-search>'+
      '<ytd-browse data-propan-owner="home"><ytd-rich-section-renderer><div id="content">'+
      '<ytd-rich-shelf-renderer><div id="dismissible"><div id="contents-container"><div id="contents" class="ytd-rich-shelf-renderer">'+
      '<ytd-rich-item-renderer class="ytdRichItemRendererIsMiniGameCardShelf"><ytd-mini-game-card-view-model>'+
      '<div class="ytMiniGameCardViewModelPortraitCardDesktop"></div></ytd-mini-game-card-view-model></ytd-rich-item-renderer>'+
      '</div></div></div></ytd-rich-shelf-renderer></div></ytd-rich-section-renderer></ytd-browse>';
    const browse=document.querySelector('ytd-browse'),search=document.querySelector('ytd-search');
    const section=browse.firstElementChild,game=section.firstElementChild,list=game.querySelector('#contents');
    const active=el=>getComputedStyle(el).containerType==='inline-size' &&
      Boolean(getComputedStyle(el).getPropertyValue('--propan-shorts-card'));
    const states={};
    function sample(key){states[key]=[active(game),active(search.firstElementChild)]}
    sample('initial');
    const other=list.appendChild(document.createElement('div'));
    sample('mixed');
    other.remove();
    sample('restored');
    browse.dataset.propanOwner='playables';
    sample('excluded');
    browse.dataset.propanOwner='home';
    search.hidden=true;
    sample('hidden');
    document.querySelector('ytd-watch-flexy').append(section);
    sample('watch');
    browse.append(section);
    search.hidden=false;
    html.dataset.propanActive='false';
    sample('inactive');
    html.dataset.propanActive='true';
    sample('back');
    return {scoped,states};
  })()`);
  assert.deepEqual(result.states,{
    initial:[true,true],mixed:[false,true],restored:[true,true],excluded:[false,true],
    hidden:[true,false],watch:[false,false],inactive:[false,false],back:[true,true]
  });
  assert.ok(result.scoped,'the game shelf selector must stay scoped away from Watch');
});

test('Home portrait shelves and matching shelves across Browse align headers to the occupied row',async()=>{
  await start(1536);
  const measure=(kind,count,portrait=true)=>chrome.evaluate(`(()=>{
    const game='<ytd-mini-game-card-view-model><mini-game-card-view-model><div class="${portrait?'ytMiniGameCardViewModelPortraitCardDesktop':'ytMiniGameCardViewModelSquareCard'}"></div></mini-game-card-view-model></ytd-mini-game-card-view-model>';
    const shelf=(short)=>'<ytd-rich-section-renderer><div id="content"><ytd-rich-shelf-renderer '+(short?'is-shorts':'')+
      ' style="--ytd-rich-grid-items-per-row:5"><div id="dismissible"><div id="rich-shelf-header"><span>Games</span><span id="menu-container">All ×</span></div><div id="contents-container"><div id="contents" class="ytd-rich-shelf-renderer">'+
      ('<ytd-rich-item-renderer class="'+(short?'':'ytdRichItemRendererIsMiniGameCardShelf')+'">'+(short?'Short':game)+'</ytd-rich-item-renderer>').repeat(${count})+
      '</div></div></div></ytd-rich-shelf-renderer></div></ytd-rich-section-renderer>';
    fixture.mount('${kind}',\`<style>
      ytd-rich-section-renderer{display:flex;width:100%}
      ytd-rich-section-renderer>#content{width:100%;margin-inline:8px;min-width:0}
      ytd-rich-shelf-renderer{display:flex;justify-content:center;width:100%}
      #dismissible{width:100%}
      #rich-shelf-header{display:flex;justify-content:space-between;margin-left:8px}
      .ytd-rich-shelf-renderer{display:flex;flex-wrap:wrap;margin-inline:-8px}
      ytd-rich-item-renderer{width:calc(100%/var(--ytd-rich-grid-items-per-row) - 16px);margin-inline:8px;flex:0 0 auto;height:50px}
    </style><ytd-rich-grid-renderer><div id="contents">\${shelf(true)}</div></ytd-rich-grid-renderer>\`);
    document.querySelector('ytd-browse').setAttribute('page-subtype','${kind}');
    document.querySelector('ytd-rich-grid-renderer > #contents').insertAdjacentHTML('beforeend',shelf(false));
    return Array.from(document.querySelectorAll('ytd-rich-shelf-renderer'),s=>({
      cards:Array.from(s.querySelectorAll('ytd-rich-item-renderer'),fixture.rect),
      header:fixture.rect(s.querySelector('#rich-shelf-header')),
      menu:fixture.rect(s.querySelector('#menu-container')),
      section:fixture.rect(s.closest('ytd-rich-section-renderer'))
    }));
  })()`);
  for (const w of [1536,1360,960]) {
    await resize(w);
    for (const n of [5,1,3,8]) {
      const rows=await measure('home',n);
      const [shorts,games]=rows.map(row=>row.cards);
      const subscriptions=await measure('subscriptions',n);
      const channel=await measure('channel',n);
      for(const {cards,header,menu,section} of [...rows,...subscriptions,...channel]){
        const right=Math.max(...cards.map(c=>c.x+c.width));
        near(cards[0].x,section.x);
        near(header.x,cards[0].x);
        near(menu.x+menu.width,right);
        near(header.x+header.width,right);
      }
      for (const [i,card] of games.entries()) {
        near(card.width,shorts[i].width);near(card.x,shorts[i].x);
        near(card.y-games[0].y,shorts[i].y-shorts[0].y);
      }
      if(w===1536 && n===5){
        near(shorts[0].width,220);
        near(shorts[1].x-shorts[0].x,236);
        near(games.at(-1).y,games[0].y);
      }
    }
  }
  await resize(1536);
  const margin=()=>chrome.evaluate("getComputedStyle(document.querySelector('.ytdRichItemRendererIsMiniGameCardShelf')).marginLeft");
  for(const [kind,portrait] of [['home',false],['channel',false],['playables',true]]){
    const [shorts]=await measure(kind,5,portrait);
    if(kind==='playables')near(shorts.menu.x+shorts.menu.width,shorts.section.x+shorts.section.width);
    assert.equal(await margin(),'8px',kind);
  }
  await measure('home',5);
  await chrome.evaluate("document.querySelector('ytd-rich-shelf-renderer:not([is-shorts])').setAttribute('has-chevron-buttons','')");
  assert.equal(await margin(),'8px');
  await chrome.evaluate("document.querySelector('ytd-rich-shelf-renderer:not([is-shorts])').removeAttribute('has-chevron-buttons')");
  assert.equal(await margin(),'0px');
});

test('Subscriptions use ordinary slots before and after expansion and the same Shorts track on Show all',async()=>{
  await start(1536);
  for(const w of [1536,1920,1360,960,660,480]){
    await resize(w);
    const r=await chrome.evaluate(`(()=>{
      const item='<ytd-rich-item-renderer><yt-lockup-view-model><a href="/watch?v=x">Video</a></yt-lockup-view-model></ytd-rich-item-renderer>';
      const mount=(subtype,grid)=> {
        fixture.mount('subscriptions','<ytd-two-column-browse-results-renderer><div id="primary">'+grid+'</div></ytd-two-column-browse-results-renderer>');
        document.querySelector('ytd-browse').setAttribute('page-subtype',subtype);
      };
      const boxes=s=>Array.from(document.querySelectorAll(s),fixture.rect);
      mount('subscriptions','<style>ytd-rich-section-renderer,ytd-rich-shelf-renderer{display:flex;width:100%;justify-content:center}'+
        '#content,#dismissible{width:100%;min-width:0} #content,#dismissible ytd-rich-item-renderer{margin-inline:8px}'+
        '#dismissible #contents{display:flex;flex-wrap:wrap;margin-inline:-8px;overflow:clip} #dismissible ytd-rich-item-renderer{flex:0 0 auto;width:calc(100%/3 - 16px)}</style>'+
        '<ytd-rich-grid-renderer><div id="contents"><ytd-rich-section-renderer><div id="content"><ytd-rich-shelf-renderer has-expansion-button>'+
        '<div id="dismissible"><div id="contents-container"><div id="contents">'+item.repeat(3)+'</div></div></div>'+
        '</ytd-rich-shelf-renderer></div></ytd-rich-section-renderer>'+item.repeat(10)+'</div></ytd-rich-grid-renderer>');
      const track=fixture.rect('#contents'),ordinary=boxes('ytd-rich-grid-renderer > #contents > ytd-rich-item-renderer');
      const first=boxes('#dismissible ytd-rich-item-renderer'),divider=fixture.rect('#dismissible');
      document.querySelector('#dismissible #contents').insertAdjacentHTML('beforeend',item.repeat(7));
      const expanded=boxes('#dismissible ytd-rich-item-renderer');
      mount('filteredsubscriptions','<style>ytd-rich-grid-renderer{display:flex;flex-direction:column;align-items:center} #title-container{width:1344px}</style>'+
        '<ytd-rich-grid-renderer is-shorts-grid is-sub><div id="title-container">Shorts</div><div id="contents">'+
        '<ytd-rich-item-renderer>Short</ytd-rich-item-renderer>'.repeat(13)+'<ytd-continuation-item-renderer>More</ytd-continuation-item-renderer></div></ytd-rich-grid-renderer>');
      return {track,ordinary,first,divider,expanded,shorts:boxes('ytd-rich-item-renderer'),title:fixture.rect('#title-container'),
        more:fixture.rect('ytd-continuation-item-renderer'),overflow:document.documentElement.scrollWidth-innerWidth};
    })()`);
    for(const cards of [r.first,r.expanded])for(const [i,card] of cards.entries()){
      near(card.x,r.ordinary[i].x);near(card.width,r.ordinary[i].width);
    }
    near(r.divider.x+r.divider.width,Math.max(...r.first.map(c=>c.x+c.width)));
    const row=r.shorts.filter(c=>c.y===r.shorts[0].y);
    near(r.title.x,r.track.x);near(r.title.width,r.more.width);near(row[0].x,r.track.x);
    near(r.more.width,row.at(-1).x+row.at(-1).width-row[0].x);
    assert.equal(r.overflow,0);
    if(w===1536){assert.equal(row.length,5);near(row[0].width,220);near(row[1].x-row[0].x,236);}
  }
});

test('Subscriptions header spans only the occupied columns before the next shelf',async()=>{
  await start(1536);
  for(const w of [1536,3200,1200,960,700,480]){
    await resize(w);
    const rows=await chrome.evaluate(`(()=>{
      const item='<ytd-rich-item-renderer>Video</ytd-rich-item-renderer>';
      fixture.mount('subscriptions','<style>ytd-rich-section-renderer{display:flex;justify-content:center} #content{width:100%;margin-inline:8px}'+
        '#title-container{display:flex;align-items:center;height:20px} #spacer{flex:1} ytd-button-renderer{display:inline-block}'+
        '#subscribe-button a{display:block;width:266px;max-width:100%;height:40px;overflow:hidden} [hidden]{display:none}</style>'+
        '<ytd-rich-grid-renderer><div id="contents"><ytd-rich-section-renderer><div id="content"><div id="title-container">'+
        '<span>Новые</span><div id="spacer"></div><div id="subscribe-button"><ytd-button-renderer><a href="/feed/channels">Каналы</a></ytd-button-renderer></div>'+
        '</div></div></ytd-rich-section-renderer><ytd-rich-section-renderer id="next"></ytd-rich-section-renderer>'+item.repeat(8)+'</div></ytd-rich-grid-renderer>');
      document.querySelector('ytd-browse').setAttribute('page-subtype','subscriptions');
      const next=document.querySelector('#next');
      return [3,4,1,2,5,6,7,8,10].map(n=>{
        while(next.previousElementSibling.matches('ytd-rich-item-renderer'))next.previousElementSibling.remove();
        next.insertAdjacentHTML('beforebegin',item.repeat(n));
        const cards=Array.from(document.querySelectorAll('#contents > ytd-rich-item-renderer'),fixture.rect).slice(0,n);
        return {first:cards[0],edge:Math.max(...cards.map(c=>c.x+c.width)),header:fixture.rect('#title-container'),button:fixture.rect('#subscribe-button a')};
      });
    })()`);
    for(const {first,edge,header,button} of rows){
      near(header.x,first.x);near(header.x+header.width,edge);near(button.x+button.width,edge);
      assert.ok(button.x>=first.x-.5);
    }
  }
});

test('Gaming uses the Music track and fits whole video and portrait cards in native scrollports',async()=>{
  await start(1536);
  for(const w of [1536,1920,960,700]){
    await resize(w);
    const r=await chrome.evaluate(`(()=>{
      const video='<ytd-grid-video-renderer><div id="dismissible"><ytd-thumbnail></ytd-thumbnail></div></ytd-grid-video-renderer>';
      const shelf=(attr,card)=>'<ytd-horizontal-card-list-renderer '+attr+'><div id="dismissible">'+
        (attr==='has-game-card'?'<ytd-rich-list-header-renderer><a href="/gaming/games">Games</a></ytd-rich-list-header-renderer>':'')+
        '<div id="shelf-container"><div id="scroll-container"><div id="items">'+card.repeat(6)+'</div></div></div></div></ytd-horizontal-card-list-renderer>';
      fixture.mount('unsupported','<style>ytd-tabbed-page-header,#page-header,ytd-section-list-renderer,ytd-horizontal-card-list-renderer,'+
        'ytd-game-details-renderer,yt-img-shadow,yt-horizontal-list-renderer,ytd-thumbnail,ytd-carousel-item-renderer{display:block}'+
        'ytd-two-column-browse-results-renderer{max-width:1308px}ytd-default-promo-panel-renderer,#content{display:block;width:1308px;height:150px}'+
        'ytd-reel-shelf-renderer{display:flex;flex-direction:column}#scroll-container{overflow:hidden}'+
        '#scroll-container #items>*{padding-right:4px;width:210px;min-height:100px}ytd-thumbnail{width:210px;height:118px}yt-img-shadow{width:210px;height:290px}</style>'+
        '<ytd-tabbed-page-header><div id="page-header">Gaming</div></ytd-tabbed-page-header>'+
        '<ytd-two-column-browse-results-renderer><div id="primary"><ytd-section-list-renderer><div id="contents">'+
        '<ytd-carousel-item-renderer><ytd-default-promo-panel-renderer><div id="content"></div></ytd-default-promo-panel-renderer></ytd-carousel-item-renderer>'+
        shelf('has-game-card','<ytd-game-card-renderer><div id="game"><ytd-game-details-renderer><yt-img-shadow></yt-img-shadow></ytd-game-details-renderer></div></ytd-game-card-renderer>')+
        '<ytd-grid-renderer><div id="items" class="ytd-grid-renderer">'+video.repeat(12)+'</div></ytd-grid-renderer>'+
        '<ytd-reel-shelf-renderer><div id="contents"><yt-horizontal-list-renderer><div id="scroll-container"><div id="items">'+
        '<ytm-shorts-lockup-view-model-v2></ytm-shorts-lockup-view-model-v2>'.repeat(6)+'</div></div></yt-horizontal-list-renderer></div></ytd-reel-shelf-renderer>'+
        shelf('has-portrait-mini-app','<ytd-mini-game-card-view-model></ytd-mini-game-card-view-model>')+shelf('',video)+
        '</div></ytd-section-list-renderer></div></ytd-two-column-browse-results-renderer>');
      const root=document.querySelector('ytd-browse'),url='https://www.youtube.com/gaming';
      root.setAttribute('page-subtype','channels');
      const {pageState}=PropanYouTube,kind=pageState.detectPageKind(url,document);
      const [owner]=pageState.resolvePageOwners(kind,[],document,url);
      fixture.apply(owner?.kind||'unsupported');
      const {rect}=fixture,rows=Array.from(root.querySelectorAll('#scroll-container'),port=>{
        const cards=Array.from(port.querySelector('#items').children),a=cards[0],b=rect(cards[1]),p=rect(port);
        const first=rect(a),width=first.width-parseFloat(getComputedStyle(a).paddingRight);
        port.scrollLeft=port.scrollWidth;
        const last=rect(cards.at(-1));
        return [width,b.x-first.x-width,p.width,last.x+last.width-p.x-p.width];
      });
      return {kind,area:rect(root).width,header:rect('#page-header'),hero:rect('ytd-default-promo-panel-renderer > #content'),
        video:rect('ytd-grid-renderer ytd-thumbnail'),game:rect('yt-img-shadow'),rows,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
    })()`);
    assert.equal(r.kind,'channel');
    near(r.hero.width,Math.min(r.area*.85,1264));
    near(r.header.x,r.hero.x);near(r.header.width,r.hero.width);
    const [game,shorts,mini,video]=r.rows;
    for(const row of r.rows){near(row[1],16);assert.ok(Math.abs(row[3])<1,JSON.stringify(row))}
    near(game[0],shorts[0]);near(mini[0],shorts[0]);
    near(r.game.width,game[0]);near(r.game.height,game[0]*29/21);
    near(video[0],r.video.width);near(r.video.height,video[0]*9/16);
    if(w===1536){near(video[2],4*video[0]+48);near(shorts[2],5*shorts[0]+64);near(game[2],shorts[2])}
    assert.equal(r.overflow,0);
  }
});
