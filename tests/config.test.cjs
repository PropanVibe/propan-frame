'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const c=require('../extension/core/config.js');
const p=require('../extension/core/page-state.js');
const {environment,page}=require('./helpers/dom.cjs');
test('grid thresholds are exact and tracks preserve gaps and the 304px cap',()=>{
 for(const [n,w] of [[2,456],[3,692],[4,928],[5,1584],[6,1904],[7,2224],[8,2544]]) {assert.equal(c.computeGridColumns(w),n); assert.equal(c.computeGridColumns(w-.01),n-1);}
 for(let w=0;w<6000;w+=7) {const g=c.computeGeometry(w); assert.ok(g.gridCardWidth<=304); assert.ok(g.gridColumns>=1 && g.gridColumns<=8); assert.ok(Math.abs(g.gridCardWidth*g.gridColumns+(g.gridColumns-1)*16-g.gridTrackWidth)<.05);}
});
test('accepted Watch ratio, aspect, height clamp and related thumbnail constants are unchanged',()=>{
 assert.equal(c.GEOMETRY.relatedThumbnailMinWidth,168); assert.equal(c.GEOMETRY.relatedThumbnailMaxWidth,200);
 for(const h of [200,360,600,900,1080,1440]) {
  let previous=0;
  for(let w=400;w<5000;w+=19) {const g=c.computeGeometry(w,c.GEOMETRY,'watch',h);
   assert.ok(Math.abs(g.primaryWidth/(g.contentWidth-24)-.65)<.0001); assert.ok(Math.abs(g.secondaryWidth/(g.contentWidth-24)-.35)<.0001);
   assert.ok(Math.abs(g.playerWidth/g.playerHeight-16/9)<.001); assert.ok(g.playerHeight<=c.computeWatchMaxPlayerHeight(h)+.01); assert.ok(g.playerWidth>=previous); previous=g.playerWidth;
  }
 }
});
test('compact responsive profiles, playlist stacking and invalid input remain bounded',()=>{
 for(const width of [0,240,280,379,380,559,560,1000,1600,3000]) {
  const g=c.computeGeometry(width,c.GEOMETRY,'compact'); assert.ok(g.contentWidth<=1120); assert.ok(g.contentWidth<=width); assert.ok(g.shortsColumns>=1 && g.shortsColumns<=4); assert.ok(g.searchThumbnailWidth<=256);
 }
 assert.equal(c.computeGeometry(1000).playlistStacked,false); assert.equal(c.computeGeometry(999).playlistStacked,true);
 for(const w of [NaN,Infinity,-1,undefined]) assert.equal(c.computeGeometry(w).availableWidth,0);
});
test('route matrix follows URL across reused Browse roots and supports native Watch fallback hydration',()=>{
 const e=environment(),{root}=page(e,'ytd-browse',{'page-subtype':'home'});
 const routes={'/':'home','/feed/subscriptions':'subscriptions','/feed/subscriptions/shorts':'subscriptions','/feed/subscriptions/other':'unsupported','/feed/history':'history','/feed/playlists':'playlists','/feed/you':'you','/feed/library':'you','/feed/channels':'channels','/playlist?list=x':'playlist','/results?search_query=x':'search','/@channel/shorts':'channel','/channel/abc/videos':'channel','/shorts/x':'shorts','/watch?v=x':'watch'};
 for(const [route,kind] of Object.entries(routes)) assert.equal(p.detectPageKind('https://www.youtube.com'+route,e.doc),kind,route);
 assert.equal(p.detectPageKind('https://example.com/',e.doc),'unsupported'); root.setAttribute('hidden',''); assert.equal(p.findActivePageRoot(e.doc,'home'),null);
});
