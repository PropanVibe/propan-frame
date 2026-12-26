'use strict';
// Run explicitly: node --test tests/browser/fullscreen.cjs (headed Chrome).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {browser}=require('../helpers/cdp.cjs');
const css=fs.readFileSync(path.join(__dirname,'../../extension/layout/fullscreen.css'),'utf8');
const watchCss=fs.readFileSync(path.join(__dirname,'../../extension/layout/watch.css'),'utf8');
const adapter=fs.readFileSync(path.join(__dirname,'../../extension/layout/fullscreen.js'),'utf8');
let chrome;
const card='<a class="ytp-modern-videowall-still ytp-suggestion-set" href="#card"><span>Native card</span></a>';
const markup=`<style>
html,body{margin:0}ytd-watch-flexy{display:block}
#movie_player{position:relative;width:100vw;height:100vh;overflow:hidden;--ytp-grid-scroll-percentage:0;--ytp-grid-peek-height:0px}
.ytp-fullscreen-grid{position:absolute;top:100%;left:0;width:100%;max-height:100%;opacity:1;display:block;transition:opacity .1s}
.ytp-fullscreen-grid-peeking .ytp-fullscreen-grid{top:100%}
.ytp-fullscreen-grid-active .ytp-fullscreen-grid{top:30%;bottom:0}
.ytp-fullscreen-grid-main-content{margin-top:12px}
.ytp-fullscreen-grid-stills-container{display:grid;padding:0 24px;gap:16px;grid-template-columns:repeat(3,1fr)}
.ytp-fullscreen-grid-stills-container>a{display:block;height:240px}
.ytp-fullscreen-grid-buttons-container{position:absolute;top:-48px;left:50%}
.ytp-fullscreen-grid-expand-button{width:40px;height:40px}
</style><ytd-watch-flexy fullscreen is-two-columns_><div id="columns" class="ytd-watch-flexy"></div>
<div id="movie_player" class="ytp-fullscreen ytp-grid-scrollable ytp-fullscreen-grid-peeking">
<div class="ytp-fullscreen-grid"><div class="ytp-fullscreen-grid-buttons-container"><button class="ytp-fullscreen-grid-expand-button ytp-button" data-tooltip-target-id="ytp-fullscreen-grid-expand-button">Toggle</button></div>
<div class="ytp-fullscreen-grid-main-content"><div class="ytp-fullscreen-grid-stills-container">${card.repeat(9)}</div></div></div></div></ytd-watch-flexy>`;
before(async()=>{chrome=await browser();console.log(chrome.version.product);});
after(async()=>{await chrome?.close();});
async function fixture({supported=true,active=false}={}) {
  await chrome.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await chrome.evaluate(`(async()=>{
    document.documentElement.dir='ltr';document.documentElement.setAttribute('data-propan-active','false');document.documentElement.setAttribute('data-propan-page','watch');document.documentElement.setAttribute('data-propan-watch-mode','fullscreen');
    document.body.innerHTML=${JSON.stringify(markup)};
    const style=document.createElement('style');style.textContent=${JSON.stringify(css+'\n'+watchCss)};document.body.append(style);
    window.p=document.querySelector('#movie_player');window.g=p.querySelector('.ytp-fullscreen-grid');window.rail=g.querySelector('.ytp-fullscreen-grid-main-content');
    if(!${supported})rail.querySelector('.ytp-fullscreen-grid-stills-container').replaceChildren();
    if(${active}){p.classList.remove('ytp-fullscreen-grid-peeking');p.classList.add('ytp-fullscreen-grid-active');}
    window.rect=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,width:r.width}};
    window.nextFrame=()=>new Promise(requestAnimationFrame);
    window.sample=async(ms)=>{const a=[],end=performance.now()+ms;do{await nextFrame();const s=getComputedStyle(g);a.push({t:performance.now(),...rect(g),button:rect(g.querySelector('button')).top,offset:+s.getPropertyValue('--propan-rail-offset'),animations:g.getAnimations().map(a=>a.transitionProperty)});}while(performance.now()<end);return a;};
    window.openRail=()=>{p.classList.remove('ytp-fullscreen-grid-peeking');p.classList.add('ytp-fullscreen-grid-active');};
    window.closeRail=()=>{p.classList.remove('ytp-fullscreen-grid-active');p.classList.add('ytp-fullscreen-grid-peeking');};
    if(!document.fullscreenElement)await document.documentElement.requestFullscreen();await nextFrame();await nextFrame();
  })()`);
}
test('attaching to an already rendered native grid establishes the closed geometry without motion',async()=>{
  await fixture();
  const samples=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');return sample(220)})()`);
  const bottom=await chrome.evaluate('p.getBoundingClientRect().bottom');
  assert.ok(samples.length>3);
  for(const s of samples){assert.ok(Math.abs(s.top-bottom)<1);assert.equal(s.offset,1);assert.ok(!s.animations.includes('--propan-rail-offset'));}
});
test('late card hydration initializes closed, and replacing a closed grid cannot expose cards',async()=>{
  await fixture({supported:false});
  const samples=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');await nextFrame();rail.querySelector('.ytp-fullscreen-grid-stills-container').innerHTML=${JSON.stringify(card.repeat(9))};return sample(200)})()`);
  const bottom=await chrome.evaluate('rect(p).bottom');for(const s of samples)assert.ok(Math.abs(s.top-bottom)<1);
  const replaced=await chrome.evaluate(`(async()=>{g.replaceWith(g.cloneNode(true));g=p.querySelector('.ytp-fullscreen-grid');rail=g.querySelector('.ytp-fullscreen-grid-main-content');return sample(200)})()`);
  for(const s of replaced)assert.ok(Math.abs(s.top-bottom)<1);
});
test('intentional native state switches move the panel and arrow together and reverse without overshoot',async()=>{
  await fixture();
  const samples=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');await sample(30);openRail();const a=await sample(70);closeRail();const b=await sample(45);openRail();const c=await sample(240);return {a,b,c,player:rect(p)}})()`);
  const end=samples.c.at(-1).top,start=samples.player.bottom;
  for(const s of [...samples.a,...samples.b,...samples.c]){assert.ok(s.top>=end-1&&s.top<=start+1);assert.ok(Math.abs(s.top-s.button-48)<1);}
  assert.ok(samples.a.at(-1).top<samples.a[0].top);
  assert.ok(samples.b.at(-1).top>samples.b[0].top);
  assert.ok(Math.abs(samples.c.at(-1).bottom-samples.player.bottom)<1);
  const closed=await chrome.evaluate('(async()=>{closeRail();return sample(220)})()');assert.ok(Math.abs(closed.at(-1).top-start)<1);
  assert.equal(closed.at(-1).animations.length,0);
});
test('ad, ended, unsupported and RTL states release the entire adaptation',async()=>{
  for(const condition of ['ad-showing','ended-mode','unsupported','rtl','not-scrollable']) {
    await fixture();
    const result=await chrome.evaluate(`(()=>{p.setAttribute('data-propan-fullscreen-rail','');${condition==='rtl'?"document.documentElement.dir='rtl'":condition==='unsupported'?"rail.append(document.createElement('section'))":condition==='not-scrollable'?"p.classList.remove('ytp-grid-scrollable')":`p.classList.add('${condition}')`};return {rail:getComputedStyle(rail).getPropertyValue('--propan-fullscreen-rail').trim(),translate:getComputedStyle(g).translate}})()`);
    assert.equal(result.rail,'',condition);assert.equal(result.translate,'none',condition);
  }
});
test('ad completion in a closed native state cannot start a closing animation',async()=>{
  await fixture();
  const samples=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');p.classList.add('ad-showing');await nextFrame();p.classList.remove('ad-showing');return sample(220)})()`);
  const bottom=await chrome.evaluate('rect(p).bottom');for(const s of samples)assert.ok(Math.abs(s.top-bottom)<1);
});
test('reduced motion is immediate and keyboard focus remains reachable',async()=>{
  await fixture();await chrome.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const r=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');openRail();await nextFrame();const opened=rect(g);closeRail();await nextFrame();const closed=rect(g);openRail();rail.querySelector('a').focus();return {opened,closed,player:rect(p),focus:document.activeElement===rail.querySelector('a'),animations:g.getAnimations().length}})()`);
  assert.ok(Math.abs(r.opened.bottom-r.player.bottom)<1);assert.ok(Math.abs(r.closed.top-r.player.bottom)<1);assert.ok(r.focus);assert.equal(r.animations,0);
});
test('browser fullscreen releases ordinary Watch CSS before the native Watch attribute follows',async()=>{
  await fixture();
  const result=await chrome.evaluate(`(()=>{document.documentElement.setAttribute('data-propan-active','true');document.querySelector('ytd-watch-flexy').removeAttribute('fullscreen');const columns=document.querySelector('#columns');return {active:document.fullscreenElement===document.documentElement,columns:getComputedStyle(columns).display}})()`);
  assert.ok(result.active);assert.equal(result.columns,'block');
});
test('native active state remains open when the adapter attaches',async()=>{
  await fixture({active:true});
  const result=await chrome.evaluate(`(async()=>{p.setAttribute('data-propan-fullscreen-rail','');await sample(220);return {grid:rect(g),player:rect(p),active:p.classList.contains('ytp-fullscreen-grid-active')}})()`);
  assert.ok(result.active);assert.ok(Math.abs(result.grid.bottom-result.player.bottom)<1);
});
test('wheel closing after keyboard focus cannot leave the closed cards exposed',async()=>{
  await fixture({active:true});await chrome.evaluate(adapter);
  const result=await chrome.evaluate(`(async()=>{
    const button=g.querySelector('button');button.addEventListener('click',closeRail);
    PropanYouTube.fullscreenRail.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},document.querySelector('ytd-watch-flexy'));
    rail.querySelector('a').focus({preventScroll:true});
    p.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-120,clientX:innerWidth/2,clientY:5}));
    const focus=document.activeElement===button;await sample(220);
    const result={focus,active:p.classList.contains('ytp-fullscreen-grid-active'),grid:rect(g),player:rect(p)};
    PropanYouTube.fullscreenRail.clear();return result;
  })()`);
  assert.ok(result.focus);assert.equal(result.active,false);assert.ok(Math.abs(result.grid.top-result.player.bottom)<1);
});

test('hidden fullscreen toggle leaves native wheel alone in both directions, including small deltas',async()=>{
  await fixture();await chrome.evaluate(adapter);
  const result=await chrome.evaluate(`(()=>{
    const b=g.querySelector('button'),card=rail.querySelector('a'),out=[];
    let clicks=0;
    b.onclick=()=>{clicks++;p.classList.contains('ytp-fullscreen-grid-active')?closeRail():openRail()};
    const api=PropanYouTube.fullscreenRail;
    api.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},document.querySelector('ytd-watch-flexy'));
    try {
      for(const sign of [1,-1]){
        if(sign<0){openRail();card.focus({preventScroll:true})}
        for(const node of [b,b.parentElement])for(const [attr,value] of [
          ['style','display:none'],['style','visibility:hidden'],['style','opacity:0'],['style','transform:scale(0)'],
          ['inert',''],['hidden',''],['aria-disabled','true']]){
          node.setAttribute(attr,value);
          for(const n of [3,110]){
            const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:sign*n,clientX:130,clientY:80});
            p.dispatchEvent(e);
            if(e.defaultPrevented||clicks)out.push([sign,n,attr,value,e.defaultPrevented,clicks]);
          }
          node.removeAttribute(attr);
        }
      }
      return out;
    } finally {api.clear()}
  })()`);
  assert.deepEqual(result,[]);
});

test('synchronous focus handlers cannot redirect a fullscreen close or reopen the rail',async()=>{
  for(const action of ['b.replaceWith(b.cloneNode(true))','rail.replaceWith(rail.cloneNode(true))',
    'p.replaceWith(p.cloneNode(true))','closeRail()','rail.querySelectorAll("a")[1].focus()',
    'b.after(b.cloneNode(true))','b.disabled=true','api.clear()']){
    await fixture({active:true});await chrome.evaluate(adapter);
    const result=await chrome.evaluate(`(()=>{
      const api=PropanYouTube.fullscreenRail,b=g.querySelector('button');
      api.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},document.querySelector('ytd-watch-flexy'));
      let clicks=0;
      b.onclick=()=>clicks++;
      p.addEventListener('click',()=>clicks++);
      rail.querySelector('a').focus({preventScroll:true});
      b.onfocus=()=>{${action}};
      const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-110,clientX:130,clientY:80});
      p.dispatchEvent(e);api.clear();
      return [clicks,e.defaultPrevented];
    })()`);
    assert.deepEqual(result,[0,false],action);
  }
});

test('native wheel opens through auto-hide but cannot click a separately hidden toggle',async()=>{
  await fixture();await chrome.evaluate(adapter);
  await chrome.evaluate(`(()=>{
    const b=g.querySelector('button');
    window.clickCount=0;
    b.onclick=()=>{clickCount++;p.classList.contains('ytp-fullscreen-grid-active')?closeRail():openRail()};
    p.classList.add('ytp-autohide');
    PropanYouTube.fullscreenRail.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},document.querySelector('ytd-watch-flexy'));
    window.lastWheel=null;
    window.controller=new AbortController();
    document.addEventListener('wheel',e=>window.lastWheel=e,{capture:true,signal:controller.signal});
  })()`);
  async function wheel(deltaY) {
    await chrome.evaluate('window.lastWheel=null');
    await chrome.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:130,y:80,deltaX:0,deltaY});
    return chrome.evaluate(`(async()=>{
      for(let i=0;i<30&&!lastWheel;i++)await nextFrame();
      if(lastWheel?.defaultPrevented && lastWheel.deltaY>0)await sample(50);
      if(g.querySelector("[data-propan-check-toggle]"))throw Error("auto-hide probe left behind");
      return [lastWheel?.isTrusted,lastWheel?.defaultPrevented,clickCount,
        p.classList.contains('ytp-fullscreen-grid-active'),rail.contains(document.activeElement)];
    })()`);
  }
  try {
    await chrome.evaluate(`sample(220)`);
    assert.equal(await chrome.evaluate("getComputedStyle(g).visibility"),'hidden');
    await chrome.evaluate("g.querySelector('button').style.display='none'");
    assert.deepEqual(await wheel(110),[true,false,0,false,false]);
    await chrome.evaluate("g.querySelector('button').style.display=''");
    await chrome.evaluate(`g.appendChild(document.createElement('style')).textContent='.ytp-fullscreen-grid-buttons-container{visibility:hidden}'`);
    assert.deepEqual(await wheel(110),[true,false,0,false,false]);
    await chrome.evaluate('g.lastElementChild.remove()');
    assert.deepEqual(await wheel(110),[true,true,1,true,false]);
    await chrome.evaluate("p.classList.remove('ytp-autohide');sample(220)");
    await chrome.evaluate("rail.querySelector('a').focus({preventScroll:true});g.querySelector('button').style.display='none'");
    assert.ok(await chrome.evaluate('rail.contains(document.activeElement)'));
    assert.deepEqual(await wheel(-110),[true,false,1,true,true]);
    await chrome.evaluate("g.querySelector('button').style.display=''");
    assert.deepEqual(await wheel(-110),[true,true,2,false,false]);
    assert.ok(await chrome.evaluate("document.activeElement===g.querySelector('button')"));
  } finally {await chrome.evaluate('controller.abort();PropanYouTube.fullscreenRail.clear()')}
});

test('wheel on fullscreen side bars cannot start native grid motion or flash the closed button',async()=>{
  await fixture();await chrome.evaluate(adapter);
  await chrome.evaluate(`(()=>{
    const side=document.createElement('div');
    side.className='ytp-player-content ytp-iv-player-content';
    side.style.cssText='position:absolute;inset:0 auto 0 0;width:200px';
    p.prepend(side);
    window.clicks=0;window.nativeWheels=0;
    p.addEventListener('wheel',()=>nativeWheels++);
    g.querySelector('button').onclick=()=>{clicks++;p.classList.contains('ytp-fullscreen-grid-active')?closeRail():openRail()};
    PropanYouTube.fullscreenRail.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},document.querySelector('ytd-watch-flexy'));
  })()`);
  async function wheel(deltaY, settle = 0) {
    await chrome.evaluate(`window.observed=new Promise(resolve=>{
      document.addEventListener('wheel',()=>requestAnimationFrame(resolve),{capture:true,once:true});
    });void 0`);
    await chrome.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:100,y:100,deltaX:0,deltaY});
    await chrome.evaluate('observed');
    if (settle) await chrome.evaluate(`sample(${settle})`);
    return chrome.evaluate(`[nativeWheels,clicks,p.classList.contains('ytp-fullscreen-grid-active'),rail.scrollLeft]`);
  }
  try {
    assert.deepEqual(await wheel(-120),[0,0,false,0]);
    await chrome.evaluate('sample(140)');
    // A new upward burst can start with a single down tick.
    const clicksAfterBurst=await chrome.evaluate(`(async()=>{
      const side=p.querySelector('.ytp-player-content');
      for(const deltaY of [120,-120])side.dispatchEvent(new WheelEvent('wheel',{
        bubbles:true,cancelable:true,clientX:100,clientY:100,deltaY
      }));
      await sample(140);
      return clicks;
    })()`);
    assert.equal(clicksAfterBurst,0);
    assert.deepEqual(await wheel(120,50),[0,1,true,0]);
    assert.deepEqual(await wheel(-120),[0,2,false,0]);
    assert.deepEqual(await wheel(-120),[0,2,false,0]);
  } finally {await chrome.evaluate('PropanYouTube.fullscreenRail.clear()')}
});

test('closed upward wheel stays out of the native grid during toolbar changes',async()=>{
  await fixture();await chrome.evaluate(adapter);
  const result=await chrome.evaluate(`(()=>{
    const api=PropanYouTube.fullscreenRail;
    const toolbar=document.createElement('div');
    toolbar.className='ytp-chrome-bottom';
    toolbar.style.cssText='position:absolute;inset:0 auto auto 0;width:200px;height:100px';
    toolbar.innerHTML='<div class="ytp-left-controls" style="height:100%"></div>';
    p.append(toolbar);
    const cell=toolbar.firstChild;
    let native=0;
    const onWheel=()=>native++;
    p.addEventListener('wheel',onWheel);
    api.sync({pageKind:'watch',watchMode:'fullscreen',url:location.href},p.closest('ytd-watch-flexy'));
    function up(target) {
      const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-100,clientX:50,clientY:50});
      target.dispatchEvent(e);
      return [native,e.defaultPrevented];
    }
    try {
      const blank=up(cell);
      toolbar.className='ytp-settings-menu';
      const menu=up(cell);
      toolbar.className='ytp-volume-area';
      const volume=up(cell);
      toolbar.remove();
      p.classList.remove('ytp-fullscreen-grid-peeking');
      const changing=up(p);
      api.clear();
      return [blank,menu,volume,changing,up(p)];
    } finally {api.clear();p.removeEventListener('wheel',onWheel)}
  })()`);
  assert.deepEqual(result,[[0,true],[1,false],[2,false],[2,true],[3,false]]);
});
