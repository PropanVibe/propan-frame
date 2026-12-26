'use strict';

// Never install a fixture or production code into a failed navigation's document.
// The server supplies a fresh marker for each URL, so a stale /watch is rejected too.
async function navigateFixture(chrome, url, marker, {timeout=5000}={}) {
  const fail=reason=>{throw Error(`Fixture navigation failed: ${reason}; expected ${url}`);};
  const navigation=await chrome.send('Page.navigate',{url});
  if(navigation.errorText)fail(navigation.errorText);
  if(navigation.isDownload)fail('navigation became a download');
  const deadline=Date.now()+timeout;
  do {
    const {frameTree}=await chrome.send('Page.getFrameTree');
    const frame=frameTree.frame;
    if(frame.unreachableUrl || /^(chrome-error|chrome):/.test(frame.url)) {
      fail(`error document ${frame.url} (${frame.unreachableUrl||''})`);
    }
    const state=await chrome.evaluate(`({url:location.href,uri:document.documentURI,
      ready:document.readyState,marker:document.querySelector('meta[name="propan-test-fixture"]')?.content})`);
    if(!state || /^(chrome-error|chrome):/.test(state.uri||''))fail(`error document ${state?.uri}`);
    if(state.ready==='complete') {
      if(frame.id!==navigation.frameId || frame.url!==url || state.url!==url || state.uri!==url) {
        fail(`unexpected document ${JSON.stringify({frame:frame.url,...state})}`);
      }
      if(state.marker!==marker)fail(`missing or stale fixture marker ${JSON.stringify(state.marker)}`);
      return;
    }
    if(Date.now()>=deadline)fail(`document did not finish loading (${state.ready})`);
    await new Promise(resolve=>setTimeout(resolve,25));
  } while(true);
}

module.exports={navigateFixture};
