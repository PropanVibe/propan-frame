'use strict';

const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {browser} = require('../helpers/cdp.cjs');
const html = pathToFileURL(path.resolve(__dirname, '../../extension/popup/popup.html')).href;
let chrome;

before(async () => { chrome = await browser(); });
after(async () => { await chrome?.close(); });

for (const lang of ['en', 'ru']) {
  test(`popup HTML renders readable static information in ${lang} at normal and enlarged text sizes`, async () => {
    const messages = require(`../../extension/_locales/${lang}/messages.json`);
    const product = messages.productName.message;
    const name = 'preview-' + '1234567890'.repeat(8);
    const {identifier} = await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.browser = {
        runtime: {getManifest: () => ({version: '7', version_name: ${JSON.stringify(name)}})},
        i18n: {getUILanguage: () => '${lang}', getMessage: k => k==='productName' && location.search.includes('long=1') ? ${JSON.stringify(product.repeat(12))} : (${JSON.stringify(messages)})[k]?.message}
      };
      requestAnimationFrame(function sample() {
        const main = document.querySelector('main');
        if (main && !main.hidden) window.firstFrame = main.innerText;
        else requestAnimationFrame(sample);
      });`,
    });
    try {
      for (const [size,viewport,theme,forced,long] of [
        [16,344,'light'], [20,344,'dark'], [24,344,'light'], [32,344,'dark'],
        [32,240,'light',true,true], [16,320,'dark',true], [20,300,'dark',false,true],
      ]) {
        const title=long ? product.repeat(12) : product;
        await chrome.send('Emulation.setEmulatedMedia',{features:[
          {name:'prefers-color-scheme',value:theme},{name:'forced-colors',value:forced?'active':'none'},
        ]});
        const url = html + '?lang=' + lang + '&size=' + size + '&long=' + Number(!!long);
        await chrome.send('Emulation.setDeviceMetricsOverride', {
          width: viewport, height: 440, deviceScaleFactor: 1, mobile: false,
          screenWidth: 1024, screenHeight: size === 32 ? 600 : 1080,
        });
        await chrome.send('Page.setFontSizes', {fontSizes: {standard: size}});
        const navigation = await chrome.send('Page.navigate', {url});
        assert.ok(!navigation.errorText, navigation.errorText);
        const result = await chrome.evaluate(`(async () => {
          if (document.readyState !== "complete") await new Promise(resolve => addEventListener("load", resolve, {once: true}));
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const main = document.querySelector('main');
          const range = document.createRange();
          range.selectNodeContents(main);
          const width = document.documentElement.clientWidth;
          const fit = [...range.getClientRects()].every(r =>
            r.left >= 0 && r.right <= main.clientWidth + 1 && r.bottom <= main.scrollHeight + 1);
          main.scrollTop = main.scrollHeight;
          const lastRow = document.getElementById('developer').getBoundingClientRect();
          const reachable = lastRow.top >= 0 && lastRow.bottom <= main.clientHeight + 1;
          main.scrollTop = 0;
          return {
            url: document.documentURI, lang: document.documentElement.lang,
            title: main.querySelector('h1').innerText, text: main.innerText, first: window.firstFrame,
            width: main.offsetWidth, overflow: document.documentElement.scrollWidth - width,
            fit, reachable, height: main.offsetHeight, innerOverflow: main.scrollWidth - main.clientWidth,
            fonts: [...main.querySelectorAll('p')].map(p => parseFloat(getComputedStyle(p).fontSize)),
            focusable: [...main.querySelectorAll('*')].filter(e => e.tabIndex >= 0 && !e.disabled).length,
            actions: [...document.querySelectorAll('#actions button')].map(b=>b.disabled && !b.hasAttribute('onclick') && !b.hasAttribute('href')),
            images: [...document.images].map(img=>[img.complete,img.naturalWidth,img.alt]),
            theme:matchMedia('(prefers-color-scheme:dark)').matches,forced:matchMedia('(forced-colors:active)').matches,
            developer:main.innerText.split('PropanVibe').length-1,
          };
        })()`);
        assert.equal(result.url, url);
        assert.equal(result.lang, lang);
        assert.equal(result.title, title);
        const expected = [title, messages.popupDescription.message,
          messages.versionLabel.message, name, '(7)', messages.developerLabel.message, 'PropanVibe'].join(' ');
        assert.equal(result.text.replace(/\s+/g, ' ').trim(), expected);
        assert.equal(result.first, result.text);
        assert.ok(result.width <= viewport && result.width >= viewport-18);
        assert.deepEqual(result.actions,[true,true]);
        assert.deepEqual(result.images,[[true,48,''],[true,16,'']]);
        assert.equal(result.theme,theme==='dark');
        assert.equal(result.forced,!!forced);
        assert.equal(result.developer,1);
        assert.equal(result.overflow, 0);
        assert.equal(result.innerOverflow, 0);
        assert.ok(result.fit && result.reachable);
        if (size === 32) assert.ok(result.height <= 480);
        assert.ok(result.fonts[0] >= size * .875 && result.fonts[1] >= size * .75);
        assert.equal(result.focusable, 0);
        assert.ok(await chrome.evaluate(`(()=>{
          const section=document.getElementById('actions');
          let clicks=0; section.addEventListener('click',()=>clicks++);
          section.querySelectorAll('button').forEach(b=>{b.focus(); b.click()});
          if(clicks || section.contains(document.activeElement))return false;
          return section.hidden && !section.getClientRects().length && document.getElementById('developer').offsetHeight>0 &&
            document.documentElement.scrollWidth===document.documentElement.clientWidth;
        })()`));
      }
    } finally {
      await chrome.send('Page.removeScriptToEvaluateOnNewDocument', {identifier});
    }
  });
}

test('popup retains English text without an extension API',async()=>{
  const url=html+'?fallback';
  await chrome.send('Page.navigate',{url});
  const data=await chrome.evaluate(`(async()=>{
    if(document.readyState!=='complete')await new Promise(r=>addEventListener('load',r,{once:true}));
    return [document.documentURI,document.documentElement.lang,document.title,document.querySelector('main').hidden,
      document.getElementById('version').hidden,document.querySelector('header p').innerText,
      document.getElementById('actions').getClientRects().length,
      document.getElementById('developer').offsetHeight>0];
  })()`);
  assert.deepEqual(data,[url,'en','Propan Frame',false,true,require('../../extension/_locales/en/messages.json').popupDescription.message,0,true]);
});
