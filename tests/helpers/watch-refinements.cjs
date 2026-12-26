'use strict';
const fs=require('node:fs'),path=require('node:path');
const production=['base','watch','related','panels'].map(n=>fs.readFileSync(path.join(__dirname,`../../extension/layout/${n}.css`),'utf8')).join('\n');
// Controlled layout contracts, not a simulation of YouTube's popup handlers.
const cards=[
  ...['video','playlist','radio','movie'].map(type=>`<ytd-compact-${type}-renderer class="card"><ytd-${type==='playlist'?'playlist-thumbnail':'thumbnail'} class="thumb"><span class="overlay">▶ Play all</span></ytd-${type==='playlist'?'playlist-thumbnail':'thumbnail'}><div class="details">A long recommendation title with metadata<br>Channel · 123K views</div></ytd-compact-${type}-renderer>`),
  ...['ytLockupViewModelContentImage','yt-lockup-view-model__content-image'].map(cls=>`<yt-lockup-view-model class="card"><a class="${cls}"><yt-thumbnail-view-model class="thumb"><span class="overlay">▶ Play all</span></yt-thumbnail-view-model></a><yt-lockup-metadata-view-model>A long Mix / Jam title with metadata<br>Channel · 123K views</yt-lockup-metadata-view-model></yt-lockup-view-model>`)
].join('');
const native=`<style>
html,body{margin:0;font:14px Arial}ytd-watch-flexy{display:block;margin-top:56px}
#columns{display:flex;gap:24px}#primary{width:65%}#secondary{width:35%}
#player{aspect-ratio:16/9;background:#111}#related{width:100%}
.card{display:flex;width:100%;margin-bottom:8px;align-items:start}
.card>a{display:block;width:168px;flex:0 0 168px;padding-inline-end:12px}
.thumb{display:block;position:relative;aspect-ratio:16/9;background:#ddd;width:168px;flex:0 0 168px}
.details,yt-lockup-metadata-view-model{display:block;flex:1;overflow-wrap:anywhere}
.overlay{position:absolute;inset:0;display:flex;justify-content:center;align-items:center;font-size:14px}
ytd-playlist-panel-renderer{display:flex;flex-direction:column;height:min(500px,calc(100vh - 80px));border:1px solid #ccc}
.header{flex:none;padding:12px 6px 0 16px}#header-top-row{display:flex;align-items:center}
#header-description{min-width:0;margin-inline-end:8px;flex:1}
h3{font-size:20px;line-height:28px;margin:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#publisher-container{display:flex;line-height:18px;margin-top:4px;font-size:12px;overflow:hidden;white-space:nowrap}
#end-actions-in-header,#playlist-actions,#start-actions,#end-actions{display:flex}
#start-actions{flex:1}#trailing-button,ytd-menu-renderer{display:flex;width:40px;height:40px;flex:none}
button{width:40px;height:40px;flex:none}#overflow-menu-top-row>ytd-menu-renderer{display:none}
ytd-playlist-panel-renderer[move-three-dot-menu-to-top-row] #overflow-menu-top-row>ytd-menu-renderer{display:flex}
ytd-playlist-panel-renderer[move-three-dot-menu-to-top-row] #overflow-menu>ytd-menu-renderer{display:none}
ytd-playlist-panel-renderer[collapsed] #playlist-actions,ytd-playlist-panel-renderer[collapsed] #items{display:none}
#items{flex:1;min-height:0;overflow:auto}#items>div{height:800px}
[hidden]{display:none!important}
</style>`;
const markup=`<ytd-watch-flexy is-two-columns_><div id="columns" class="ytd-watch-flexy"><div id="primary" class="ytd-watch-flexy"><div id="player"></div></div><div id="secondary" class="ytd-watch-flexy"><ytd-playlist-panel-renderer collapsible><div class="header"><div id="header-contents"><div id="header-top-row"><div id="header-description"><h3>Mix</h3><div id="publisher-container">Channel · 1 / 20</div></div><div id="end-actions-in-header"><div id="overflow-menu-top-row"><ytd-menu-renderer><button id="top-more">⋮</button></ytd-menu-renderer></div></div><div id="trailing-button"><button id="close">×</button></div></div><div id="playlist-actions"><div id="start-actions"></div><div id="end-actions"><div id="overflow-menu"><ytd-menu-renderer><button id="bottom-more">⋮</button></ytd-menu-renderer></div></div></div></div></div><div id="items"><div>Scrollable playlist items</div></div></ytd-playlist-panel-renderer><div id="related">${cards}</div></div></div></ytd-watch-flexy>`;
function fixture() {
  document.documentElement.dataset.propanActive='true';
  document.documentElement.dataset.propanPage='watch';
  document.querySelector('ytd-watch-flexy').toggleAttribute('is-two-columns_',innerWidth>=1016);
  window.rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}};
}
function measure() {
  const q=s=>document.querySelector(s);
  return {panel:rect(q('ytd-playlist-panel-renderer')),header:rect(q('.header')),
    more:rect(q('#top-more')),close:rect(q('#close')),description:rect(q('#header-description')),
    subtitle:rect(q('#publisher-container')),bottom:rect(q('#bottom-more')),
    player:rect(q('#player')),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    cards:[...document.querySelectorAll('.card')].map(e=>({image:rect(e.querySelector('.thumb')),meta:rect(e.querySelector('.details,yt-lockup-metadata-view-model')),card:rect(e),overlay:rect(e.querySelector('.overlay'))}))};
}
module.exports={html:`<!doctype html><meta charset="utf-8">${native}<style id="production">${production}</style>${markup}`,fixture:`(${fixture})()`,measure:`(${measure})()`};
