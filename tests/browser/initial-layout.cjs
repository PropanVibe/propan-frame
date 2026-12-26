'use strict';
// Controlled native skeleton -> Watch handoff; live YouTube is qualified separately.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {browser}=require('../helpers/cdp.cjs');
const {computeGeometry,GEOMETRY}=require('../../extension/core/config.js');
const css=['base','watch'].map(name=>fs.readFileSync(path.join(__dirname,`../../extension/layout/${name}.css`),'utf8')).join('\n');
const poster='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><path fill="white" d="M0 0h160v90H0z"/><path fill="#602060" d="M36 0h88v90H36z"/><text x="2" y="50" font-size="8">poster</text></svg>');
let chrome;
before(async()=>{chrome=await browser();});
after(async()=>{await chrome?.close();});

// The early player is a body child, outside ytd-app. Native sizing later writes
// inline dimensions, then moves that same player into a newly stamped Watch.
const native=`<style>
html,body{margin:0}body[no-y-overflow]{overflow-y:hidden}
#player.skeleton{position:relative;box-sizing:border-box;width:1754px;padding:24px;margin:56px auto 0;top:0}
#player-wrap{width:calc(100vw - 474px)}
#player-api,#player-placeholder{width:1470px;height:827px;margin:auto}
#player-placeholder{position:absolute;background-image:url("${poster}");background-size:100% 100%}
#movie_player{width:1470px;height:827px;background:black}
ytd-watch-flexy{display:block;margin-top:56px}
ytd-watch-flexy[hidden]{display:none}
#columns.ytd-watch-flexy{display:flex;width:100%;gap:24px}
#primary.ytd-watch-flexy{width:710px;padding-top:12px}
#secondary.ytd-watch-flexy{width:402px}
#player-container-inner.ytd-watch-flexy{position:relative;padding-top:56.25%}
#player-container.ytd-watch-flexy{position:absolute;inset:0}
#below{height:1800px}
</style>`;
const skeleton=`<div id="player" class="skeleton flexy"><div id="player-wrap"><div id="player-placeholder"></div><div id="player-api"><div id="movie_player"></div></div></div></div>`;
const watch=`<ytd-watch-flexy is-two-columns_><div id="columns" class="ytd-watch-flexy"><div id="primary" class="ytd-watch-flexy"><div id="player" class="ytd-watch-flexy"><div id="player-container-outer" class="ytd-watch-flexy"><div id="player-container-inner" class="ytd-watch-flexy"><div id="player-container" class="ytd-watch-flexy"></div></div></div></div><div id="below"></div></div><div id="secondary" class="ytd-watch-flexy"></div></div></ytd-watch-flexy>`;

async function fixture(width=1920,height=1080,{page='watch',classes='skeleton flexy'}={}) {
  await chrome.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await chrome.evaluate(`(async()=>{
    if(document.fullscreenElement)await document.exitFullscreen();
    document.documentElement.setAttribute('data-propan-page',${JSON.stringify(page)});
    document.documentElement.setAttribute('data-propan-active','false');
    document.body.innerHTML=${JSON.stringify(native+skeleton)};
    document.body.setAttribute('no-y-overflow','');
    document.querySelector('#player.skeleton').className=${JSON.stringify(classes)};
    const style=document.createElement('style');style.textContent=${JSON.stringify(css)};document.body.append(style);window.productionStyle=style;
    window.frame=()=>new Promise(requestAnimationFrame);
    window.rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
    window.player=document.querySelector('#movie_player');await frame();
    window.mount=async()=>{
      document.body.insertAdjacentHTML('beforeend',${JSON.stringify(watch)});
      document.querySelector('#player-container').append(player);
      document.querySelector('#player.skeleton').remove();
      document.body.removeAttribute('no-y-overflow');await frame();
      return rect(player);
    };
  })()`);
}
function closeRect(actual,expected,label) {
  for(const key of ['x','y','width','height'])assert.ok(Math.abs(actual[key]-expected[key])<.06,`${label}: ${key} ${actual[key]} != ${expected[key]}`);
}

// Read a painted pixel, rather than treating a black background behind an
// opaque poster as evidence that the image is gone.
async function pixel(x,y) {
  const {data}=await chrome.send('Page.captureScreenshot',{format:'png',clip:{x,y,width:1,height:1,scale:1}});
  return chrome.evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${data}';await img.decode();
    const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    return [...ctx.getImageData(0,0,1,1).data].slice(0,3)})()`);
}

test('bootstrap hqdefault surface is neutral, while native pre-play and white video frames remain visible',async()=>{
  await fixture();
  const sample=()=>chrome.evaluate('(()=>{const r=document.querySelector("#player-placeholder").getBoundingClientRect();return {x:Math.ceil(r.x+r.width*.1),y:Math.ceil(r.y+r.height*.25)}})()');
  await chrome.evaluate('productionStyle.disabled=true');
  let p=await sample();assert.deepEqual(await pixel(p.x,p.y),[255,255,255],'native opaque white poster is actually painted');
  await chrome.evaluate('productionStyle.disabled=false');
  p=await sample();const first=await chrome.evaluate('rect(player)');
  assert.deepEqual(await pixel(p.x,p.y),[0,0,0],'bootstrap image must not paint over the black surface');
  await chrome.evaluate(`(async()=>{
    await mount();player.style.position='relative';player.classList.add('unstarted-mode');
    const overlay=document.createElement('div');overlay.className='ytp-cued-thumbnail-overlay-image';
    Object.assign(overlay.style,{position:'absolute',inset:'0',backgroundImage:'url("${poster}")',backgroundSize:'100% 100%'});
    player.append(overlay);
    const play=document.createElement('button');play.className='ytp-large-play-button';play.textContent='Play';
    Object.assign(play.style,{position:'absolute',left:'45%',top:'45%'});player.append(play);
    window.plays=0;play.onclick=()=>plays++;
    window.nativeOverlay=overlay;window.playButton=play;await frame();
  })()`);
  closeRect(await chrome.evaluate('rect(player)'),first,'poster handoff');
  assert.deepEqual(await pixel(p.x,p.y),[255,255,255],'useful cued image survives');
  const button=await chrome.evaluate('rect(playButton)');
  for(const type of ['mousePressed','mouseReleased'])await chrome.send('Input.dispatchMouseEvent',{type,x:button.x+10,y:button.y+10,button:'left',clickCount:1});
  assert.equal(await chrome.evaluate('plays'),1);
  await chrome.evaluate(`(async()=>{
    nativeOverlay.remove();playButton.remove();player.classList.replace('unstarted-mode','playing-mode');
    const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillStyle='white';c.getContext('2d').fillRect(0,0,64,64);
    window.live=document.createElement('video');Object.assign(live.style,{width:'100%',height:'100%'});live.muted=true;
    live.srcObject=c.captureStream(5);player.append(live);
    const painted=new Promise(r=>live.requestVideoFrameCallback(r));await live.play();await painted;
    await frame();await frame();
  })()`);
  const middle={x:Math.ceil(first.x+first.width/2),y:Math.ceil(first.y+first.height/2)};
  assert.deepEqual(await pixel(middle.x,middle.y),[255,255,255],'legitimate white video is not masked');
  await chrome.evaluate('live.pause();player.classList.replace("playing-mode","paused-mode")');
  assert.deepEqual(await pixel(middle.x,middle.y),[255,255,255],'intentional pause keeps its frame');
  closeRect(await chrome.evaluate('rect(player)'),first,'live handoff');
  await chrome.evaluate('live.srcObject.getTracks().forEach(t=>t.stop())');
});

test('More host hugs its button instead of adding stretch to the native popup gap',async()=>{
  await fixture();
  await chrome.evaluate(`document.body.insertAdjacentHTML('beforeend','<ytd-watch-metadata><div id="actions"><ytd-menu-renderer style="display:flex;align-items:stretch"><div style="height:48px"></div><yt-button-shape id="button-shape" style="display:flex"><button style="height:40px;width:40px;flex:none">More</button></yt-button-shape></ytd-menu-renderer></div></ytd-watch-metadata>')`);
  const measure=()=>chrome.evaluate('(()=>{const host=document.querySelector("#button-shape");return {host:rect(host),button:rect(host.firstElementChild)}})()');
  await chrome.evaluate('productionStyle.disabled=true');
  assert.equal((await measure()).host.height,48,'native stretch reproduces the extra gap');
  await chrome.evaluate('productionStyle.disabled=false');
  let r=await measure();closeRect(r.host,r.button,'native popup anchor');
  await chrome.evaluate('document.querySelector("#button-shape button").style.height="60px"');
  r=await measure();closeRect(r.host,r.button,'enlarged trigger');
  await chrome.evaluate('document.documentElement.setAttribute("data-propan-page","unsupported")');
  await chrome.evaluate('document.querySelector("#button-shape button").style.height="40px"');
  assert.equal((await measure()).host.height,48,'unknown page retains native layout');
});

test('first skeleton, early Watch and activated Watch share the accepted frame, including the height cap',async()=>{
  for(const [width,height] of [[1920,1080],[1920,360],[1024,700],[1280,800]]) {
    await fixture(width,height);
    const result=await chrome.evaluate(`(async()=>{
      const first=rect(player),client=document.body.getBoundingClientRect().width;
      const early=await mount();document.documentElement.setAttribute('data-propan-active','true');await frame();
      return {first,early,final:rect(player),client,gutter:getComputedStyle(document.documentElement).scrollbarGutter,
        secondary:rect(document.querySelector('#secondary')),columns:rect(document.querySelector('#columns'))};
    })()`);
    closeRect(result.first,result.final,'skeleton -> final');closeRect(result.early,result.final,'before activation -> final');
    const expected=computeGeometry(result.client,GEOMETRY,'watch',height);
    assert.ok(Math.abs(result.final.width-expected.playerWidth)<.12,JSON.stringify({width,height,result,expected}));
    assert.ok(Math.abs(result.final.height-expected.playerHeight)<.12);
    assert.equal(result.final.y,68);assert.equal(result.gutter,'auto');
    assert.ok(Math.abs(result.secondary.x-result.final.x-result.final.width-24)<.06);
    assert.ok(Math.abs(result.secondary.width/result.final.width-35/65)<.001);
  }
});

test('native inline player and placeholder sizing cannot re-enlarge the initial frame',async()=>{
  await fixture();
  const result=await chrome.evaluate(`(async()=>{
    const first=rect(player);for(const el of [player,document.querySelector('#player-api'),document.querySelector('#player-placeholder')]){
      el.style.width='1470px';el.style.height='827px';
    }
    await frame();return {first,player:rect(player),placeholder:rect(document.querySelector('#player-placeholder')),
      visible:getComputedStyle(player).visibility,opacity:getComputedStyle(player).opacity};
  })()`);
  closeRect(result.player,result.first,'native inline sizing');closeRect(result.placeholder,result.first,'placeholder');
  assert.equal(result.visible,'visible');assert.equal(result.opacity,'1');
});

test('narrow, theater, full-window, Shorts and unrecognized skeletons retain native sizing',async()=>{
  for(const options of [
    {width:999},{width:1000},{width:1015},{classes:'skeleton flexy theater'},{classes:'skeleton flexy full-window-mode'},
    {classes:'skeleton flexy shorts'},{classes:'skeleton'},{page:'unsupported'},{page:'home'}
  ]) {
    await fixture(options.width||1920,1080,options);
    const r=await chrome.evaluate('({player:rect(player),gutter:getComputedStyle(document.documentElement).scrollbarGutter})');
    assert.equal(r.player.width,1470,JSON.stringify(options));assert.equal(r.gutter,'auto');
  }
});

test('native Watch mode attributes and browser fullscreen release early geometry immediately',async()=>{
  for(const attr of ['theater','fullscreen','hidden','single-column']) {
    await fixture();
    const r=await chrome.evaluate(`(async()=>{
      await mount();const w=document.querySelector('ytd-watch-flexy');
      if(${JSON.stringify(attr)}==='single-column')w.removeAttribute('is-two-columns_');else w.setAttribute(${JSON.stringify(attr)},'');
      return {width:rect(document.querySelector('#primary')).width,hidden:getComputedStyle(w).display};
    })()`);
    if(attr==='hidden')assert.equal(r.hidden,'none');else assert.equal(r.width,710,attr);
  }
  await fixture();
  const r=await chrome.evaluate(`(async()=>{
    await mount();await document.documentElement.requestFullscreen();await frame();
    return {native:rect(document.querySelector('#primary')).width,active:!!document.fullscreenElement};
  })()`);
  assert.ok(r.active);assert.equal(r.native,710);
});
