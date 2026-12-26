'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '../extension/popup/popup.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../extension/popup/popup.html'), 'utf8');

function open(api, host = 'chrome', screen) {
  const root = {lang:'en'}, main = {hidden:true,style:{}}, version = {hidden:true}, number = {textContent:''};
  const elements = [...html.matchAll(/data-i18n="(\w+)">([^<]*)</g)].map(([,i18n,textContent]) =>
    ({dataset:{i18n}, textContent}));
  const document = {
    documentElement:root, querySelector:() => main, querySelectorAll:() => elements,
    getElementById:id => ({version,number})[id],
  };
  vm.runInNewContext(script, {document, screen, [host]:api});
  assert.equal(main.hidden, false);
  return {root, main, elements, version, number};
}

test('short displays leave room for the toolbar without fixing the popup height', () => {
  assert.equal(open({}, 'browser', {availHeight:600}).main.style.maxHeight, '480px');
  assert.equal(open({}, 'chrome', {availHeight:1080}).main.style.maxHeight, undefined);
  assert.equal(open({}).main.style.maxHeight, undefined);
});

test('popup displays the release candidate version once without an RC label', () => {
  const manifest = require('../extension/manifest.json');
  const {version, number} = open({runtime: {getManifest: () => manifest}});
  assert.equal(version.hidden, false);
  assert.equal(number.textContent, '1.0');
});

for (const lang of ['ru','en']) {
  test(`popup describes its purpose and reads the manifest in ${lang}`, () => {
    const messages = require(`../extension/_locales/${lang}/messages.json`);
    assert.equal(messages.popupDescription.message,
      lang === 'ru' ? 'YouTube, где всё на своём месте.' : 'YouTube, with everything in its place.');
    const i18n = {getUILanguage: () => lang, getMessage: key => messages[key]?.message};
    for (const version_name of [undefined, '2.0', 'preview', 'long-'.repeat(80)]) {
      const runtime = {getManifest: () => ({version: '2.0', version_name})};
      const {root, elements, version, number} = open({runtime, i18n}, lang==='ru'?'browser':'chrome');
      assert.equal(root.lang, lang);
      for(const e of elements) assert.equal(e.textContent,messages[e.dataset.i18n].message);
      assert.equal(elements[0].textContent,'Propan Frame');
      assert.equal(version.hidden,false);
      assert.equal(number.textContent,!version_name || version_name==='2.0' ? '2.0' : version_name+' (2.0)');
    }
  });
}

test('popup preserves readable fallbacks with partial i18n or unavailable runtime', () => {
  const en=require('../extension/_locales/en/messages.json');
  for (const api of [undefined, {}, {i18n:{getUILanguage:()=>'ru'}}, {runtime:{getManifest:()=>({version_name:'future'})}}]) {
    const {version, elements} = open(api);
    for(const e of elements){
      assert.equal(e.textContent,en[e.dataset.i18n].message);
      assert.equal(e.lang,'en');
    }
    assert.equal(version.hidden,true);
  }
  const api = {runtime:{getManifest:()=>({version:'7'})}, i18n:{getMessage:k=>({'@@ui_locale':'ru_RU',sourceLabel:'Исходный код'})[k]}};
  const {root,number,elements}=open(api);
  assert.equal(root.lang,'ru');
  assert.equal(number.textContent,'7');
  assert.equal(elements.find(e=>e.dataset.i18n==='versionLabel').textContent,'Version');
  assert.equal(elements.find(e=>e.dataset.i18n==='sourceLabel').textContent,'Исходный код');
  for(const value of [null,0,'','alpha',{}])assert.ok(open({runtime:{getManifest:()=>({version:value})}}).version.hidden);
});

test('unavailable actions start hidden and have no handlers, destinations or background behavior',()=>{
  assert.match(html,/<div id="actions" hidden>/);
  assert.equal([...html.matchAll(/<button [^>]* disabled>/g)].length,2);
  assert.doesNotMatch(html,/<(?:a|form)\b|\s(?:on\w+|tabindex)=|https?:/i);
  assert.doesNotMatch(script,/https?:|addEventListener|fetch\(|XMLHttpRequest|WebSocket|storage|sendBeacon|clipboard|\.open\(|location\b|setTimeout|setInterval/i);
});
