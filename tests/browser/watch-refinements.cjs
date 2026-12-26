'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {browser}=require('../helpers/cdp.cjs');
const fixture=require('../helpers/watch-refinements.cjs');
let chrome;
before(async()=>{chrome=await browser();});
after(async()=>{await chrome?.close();});
async function setup(width=1920,height=1080) {
  await chrome.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await chrome.evaluate(`document.open();document.write(${JSON.stringify(fixture.html)});document.close();${fixture.fixture}`);
}
const measure=()=>chrome.evaluate(fixture.measure);
test('all six related adapters grow 5% together; metadata, overlays and Watch columns fit',async()=>{
  for(const width of [1920,1280,1024,960,640]) {
    await setup(width);
    const after=await measure();
    await chrome.evaluate(`document.querySelector('#related').style.setProperty('--propan-related-thumb-w','var(--propan-related-thumb-base)')`);
    const before=await measure();
    assert.deepEqual(after.player,before.player);
    assert.ok(after.overflow<=1);
    for(let i=0;i<after.cards.length;i++) {
      const a=after.cards[i],b=before.cards[i],scale=width>=1016?1.05:1;
      assert.ok(Math.abs(a.image.w-b.image.w*scale)<.06,`${width}, adapter ${i}`);
      assert.ok(Math.abs(a.image.w/a.image.h-16/9)<.01);
      assert.ok(a.meta.w>60);assert.ok(a.meta.right<=a.card.right+.1);
      assert.ok(a.overlay.right<=a.image.right+.1);
    }
    if(width>=1016)assert.ok(Math.max(...after.cards.map(c=>c.image.w))-Math.min(...after.cards.map(c=>c.image.w))<.06);
  }
  // Exercise both clamp ends as component widths, without changing Watch's ratios.
  await setup();
  for(const [width,expected] of [[200,88.2],[400,176.4],[800,210]]) {
    await chrome.evaluate(`document.querySelector('#secondary').style.setProperty('width','${width}px','important')`);
    const r=await measure();
    for(const c of r.cards)assert.ok(Math.abs(c.image.w-expected)<.06,`${width}: ${c.image.w}`);
  }
});
test('Watch Next ad overrides the inline 62.5% thumbnail only in two columns',async()=>{
  for(const width of [1920,1520,1024,960]) {
    await setup(width);
    const [ad,video,native]=await chrome.evaluate(`(()=>{
      const related=document.querySelector('#related');
      related.insertAdjacentHTML('afterbegin',
        '<compact-landscape-no-button-layout-view-model style="display:flex">'+
          '<div class="ytwCompactLandscapeNoButtonLayoutViewModelHostImageHoverOverlayContainer" '+
            'style="display:grid;flex:1;width:62.5%;min-width:62.5%;max-width:62.5%"></div>'+
          '<div style="flex:1">Ad</div>'+
        '</compact-landscape-no-button-layout-view-model>');
      return [rect(related.querySelector('.ytwCompactLandscapeNoButtonLayoutViewModelHostImageHoverOverlayContainer')).w,
        rect(related.querySelector('.thumb')).w,rect(related).w*.625];
    })()`);
    assert.ok(Math.abs(ad-(width>=1016?video:native))<.06,`${width}: ${ad} vs ${video}, native ${native}`);
  }
});
test('native top actions share one row; long titles, subtitles, toolbars and low-height scroll fit',async()=>{
  for(const [width,height] of [[1920,1080],[1280,800],[1024,360],[960,800]]) {
    for(const toolbar of [false,true]) for(const nativeTop of [true,false]) {
      await setup(width,height);
      if(nativeTop)await chrome.evaluate(`document.querySelector('ytd-playlist-panel-renderer').setAttribute('move-three-dot-menu-to-top-row','')`);
      if(width<1016)await chrome.evaluate(`document.querySelector('#primary').append(document.querySelector('ytd-playlist-panel-renderer'))`);
      if(toolbar)await chrome.evaluate(`document.querySelector('#start-actions').innerHTML='<button id="loop">Loop</button><button id="shuffle">Shuffle</button>'`);
      for(const title of ['Mix','A very long playlist title '.repeat(15),'Unbroken'.repeat(50)]) {
        await chrome.evaluate(`document.querySelector('h3').textContent=${JSON.stringify(title)}`);
        const a=await measure();
        const more=nativeTop?a.more:a.bottom,other=nativeTop?a.bottom:a.more;
        assert.equal(more.w,40);assert.equal(more.y,a.close.y);assert.equal(more.right,a.close.x);
        assert.ok(a.header.h<=(toolbar?102:62));
        assert.equal(await chrome.evaluate(`document.elementFromPoint(${more.x+20},${more.y+20}).id`),nativeTop?'top-more':'bottom-more');
        assert.ok(a.description.right<=more.x);assert.ok(a.subtitle.h>0);assert.equal(other.w,0);
        assert.ok(a.overflow<=1);
        const scroll=await chrome.evaluate(`(()=>{const e=document.querySelector('#items');e.scrollTop=100;return e.scrollTop})()`);
        assert.equal(scroll,100);
      }
      // Tab follows the native DOM order in both variants.
      const ids=nativeTop?['top-more','close']:['close',...(toolbar?['loop','shuffle']:[]),'bottom-more'];
      await chrome.evaluate(`document.getElementById('${ids[0]}').focus()`);
      assert.equal(await chrome.evaluate('document.activeElement.id'),ids[0]);
      for(const id of ids.slice(1)) {
        await chrome.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await chrome.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        assert.equal(await chrome.evaluate('document.activeElement.id'),id);
      }
    }
  }
});
test('collapsed, hidden-text, unknown, inactive and fullscreen headers keep native fallback',async()=>{
  for(const mode of ['collapsed','hide-header-text','unknown','inactive','fullscreen']) {
    await setup();
    await chrome.evaluate(`(()=>{const p=document.querySelector('ytd-playlist-panel-renderer');const mode=${JSON.stringify(mode)};
      if(mode==='unknown')document.querySelector('#overflow-menu-top-row').remove();
      else if(mode==='inactive')document.documentElement.dataset.propanActive='false';
      else if(mode==='fullscreen')document.querySelector('ytd-watch-flexy').setAttribute('fullscreen','');
      else p.setAttribute(mode,'');})()`);
    assert.equal(await chrome.evaluate('document.querySelector("#bottom-more").getBoundingClientRect().width'),mode==='collapsed'?0:40);
  }
});

test('playlist More stays reachable when the upper button is missing or unavailable',async()=>{
  await setup();
  const rows=await chrome.evaluate(`(()=>{
    document.head.appendChild(document.createElement('style')).textContent='.unavailable{display:none}';
    const top=document.querySelector('#top-more'),host=top.parentElement,slot=host.parentElement;
    const bottom=document.querySelector('#bottom-more'),rows=[];
    function sample(name){
      bottom.focus();
      rows.push([name,top.offsetWidth,bottom.offsetWidth,document.activeElement===bottom]);
    }
    top.remove();sample('empty');host.remove();sample('missing');
    slot.append(host);host.append(top);sample('restored');
    for(const node of [top,host,slot,slot.parentElement]) {
      for(const [attr,value] of [['hidden',''],['inert',''],['aria-disabled','true'],['style','display:none'],
          ['style','visibility:hidden'],['class','unavailable']]){
        node.setAttribute(attr,value);sample(attr);node.removeAttribute(attr);
      }
    }
    top.disabled=true;sample('disabled');
    const next=host.cloneNode(true);
    host.replaceWith(next);next.querySelector('button').disabled=false;sample('replacement');
    return rows;
  })()`);
  for(const [name,...row] of rows)assert.deepEqual(row,[0,40,true],name);
});
