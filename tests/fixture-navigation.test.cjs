'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {navigateFixture}=require('./helpers/fixture-navigation.cjs');
const url='http://127.0.0.1:1234/watch?fixture=fresh',marker='fresh';
function host({navigation={},frame={},state={}}={}) {
  const calls=[];
  return {calls,async send(method,params){
    calls.push({method,params});
    if(method==='Page.navigate')return {frameId:'main',...navigation};
    assert.equal(method,'Page.getFrameTree');
    return {frameTree:{frame:{id:'main',url,...frame}}};
  },async evaluate(){calls.push({method:'evaluate'});return {url,uri:url,ready:'complete',marker,...state};}};
}
test('fixture navigation accepts only the expected marked main document',async()=>{
  const chrome=host();await navigateFixture(chrome,url,marker);
  assert.deepEqual(chrome.calls[0],{method:'Page.navigate',params:{url}});
  assert.equal(chrome.calls.filter(c=>c.method==='evaluate').length,1);
});
test('CDP navigation failure and download fail before document access',async()=>{
  for(const navigation of [{errorText:'net::ERR_CONNECTION_REFUSED'},{isDownload:true}]) {
    const chrome=host({navigation});
    await assert.rejects(navigateFixture(chrome,url,marker),/Fixture navigation failed:/);
    assert.equal(chrome.calls.length,1);
  }
});
test('Chromium error frame fails even when location could resemble the requested URL',async()=>{
  for(const frame of [{url:'chrome-error://chromewebdata/'},{unreachableUrl:url}]) {
    const chrome=host({frame});
    await assert.rejects(navigateFixture(chrome,url,marker),/error document/);
    assert.equal(chrome.calls.some(c=>c.method==='evaluate'),false);
  }
});
test('documentURI detects an error document behind a nominally correct location',async()=>{
  await assert.rejects(navigateFixture(host({state:{uri:'chrome-error://chromewebdata/'}}),url,marker),/error document/);
});
test('redirects, wrong origins, frames and stale Watch documents fail closed',async()=>{
  for(const options of [
    {frame:{url:url+'/redirected'}},{frame:{id:'other'}},
    {state:{url:'http://localhost:1234/watch?fixture=fresh'}},
    {state:{uri:'about:blank'}},{state:{marker:'previous'}},{state:{marker:undefined}}
  ])await assert.rejects(navigateFixture(host(options),url,marker),/Fixture navigation failed:/);
});
test('unfinished fixture loading cannot silently continue after the deadline',async()=>{
  await assert.rejects(navigateFixture(host({state:{ready:'loading'}}),url,marker,{timeout:0}),/did not finish loading/);
});
