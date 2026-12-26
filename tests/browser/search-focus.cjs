'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {browser} = require('../helpers/cdp.cjs');

const read = file => fs.readFileSync(path.resolve(__dirname, '../../extension', file), 'utf8');
const manifest = JSON.parse(read('manifest.json')).content_scripts[0];

test('Search Shorts keep the first Tab stop visible in both directions', async t => {
  const {send, evaluate, close} = await browser();
  t.after(close);
  const item = '<div class="ytGridShelfViewModelGridShelfItem"><ytm-shorts-lockup-view-model>' +
    '<a href="/shorts/test">Short</a><button>…</button></ytm-shorts-lockup-view-model></div>';
  const html = `<!doctype html><style>
    grid-shelf-view-model,ytd-search{display:block}
    grid-shelf-view-model{width:952px}
    ytm-shorts-lockup-view-model{display:flex}
    a{width:184px;height:44px}button{width:36px}
    </style><style>${manifest.css.map(read).join('\n')}</style>
    <ytd-search><grid-shelf-view-model><div class="ytGridShelfViewModelGridShelfRow">
    ${item.repeat(5)}</div></grid-shelf-view-model></ytd-search><button>After</button>`;
  await evaluate(`document.open();document.write(${JSON.stringify(html)});document.close()`);
  for (const file of manifest.js) {
    if (file === 'core/bootstrap.js') {
      await evaluate(`PropanYouTube.pageState = {...PropanYouTube.pageState, detectPageKind: () => 'search'}`);
    }
    await evaluate(read(file));
  }
  await evaluate('window.row = document.querySelector("div"); void 0');
  async function tab(reverse) {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', {type, key:'Tab', code:'Tab', windowsVirtualKeyCode:9, modifiers:reverse ? 8 : 0});
    }
  }
  for (const reverse of [false,true]) {
    if (reverse) await tab(false);
    for (let i=0; i<10; i++) {
      if (reverse && i===3) await evaluate('row.scrollLeft = 196');
      await tab(reverse);
      const state = await evaluate(`(() => {
        const a = document.activeElement, b = a.getBoundingClientRect(), r = row.getBoundingClientRect();
        return {index:[...row.querySelectorAll('a,button')].indexOf(a),
          hit:a.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),
          visible:b.left>=Math.max(0,r.left)-1 && b.right<=Math.min(innerWidth,r.right)+1,
          ring:a.matches(':focus-visible'), scrollY};
      })()`);
      assert.deepEqual(state, {index:reverse ? 9-i : i, hit:true, visible:true, ring:true, scrollY:0});
    }
  }

  // Re-injection must keep a single controller. Mouse activation of the
  // visible sliver must not apply the keyboard correction.
  await evaluate('window.controller = window.__propanYoutubeController; void 0');
  await evaluate(read('core/bootstrap.js'));
  assert.equal(await evaluate('window.controller === window.__propanYoutubeController'), true);
  await evaluate("row.addEventListener('click', e => e.preventDefault()); row.scrollLeft = 0");
  const point = await evaluate(`(() => {
    const box = row.querySelectorAll('a')[4].getBoundingClientRect();
    return {x:box.x+3, y:box.y+10};
  })()`);
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', {type, ...point, button:'left', clickCount:1});
  }
  assert.equal(await evaluate("document.activeElement === row.querySelectorAll('a')[4]"), true);
  assert.equal(await evaluate('row.scrollLeft'), 0);
  for (const action of ['stop','start','dispose']) {
    await tab(true);
    await evaluate(`controller.${action}(); row.scrollLeft = 0`);
    await tab(false);
    assert.equal(await evaluate("document.activeElement === row.querySelectorAll('a')[4]"), true);
    assert.equal(await evaluate('row.scrollLeft > 0'), action === 'start', action);
  }
});
