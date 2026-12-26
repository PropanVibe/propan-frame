'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const {randomUUID} = require('node:crypto');

const extension = path.resolve(__dirname, '../../extension');
const read = file => fs.readFileSync(path.join(extension, file), 'utf8');
const styles = JSON.parse(read('manifest.json')).content_scripts[0].css.map(read).join('\n');
const widths = [1017, 199, 415, 416, 847, 848, 1063, 1064, 1065, 1121, 1264, 1017];

// Run in the browser. Resize only the channel track, keeping the viewport fixed.
function measure(widths) {
  const grid = document.querySelector('ytd-rich-grid-renderer[is-shorts-grid] > #contents');
  const title = document.querySelector('#title-container');
  const links = [...grid.querySelectorAll('a')];
  return widths.map(width => {
    document.documentElement.style.setProperty('--propan-grid-track-width', width + 'px');
    const style = getComputedStyle(grid);
    const cards = links.map(link => {
      link.focus();
      link.scrollIntoView({block: 'center'});
      const box = link.parentElement.getBoundingClientRect(), track = grid.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {x: box.x - track.x, y: box.y - track.y, w: box.width, h: box.height,
        reachable: document.activeElement === link && hit === link};
    });
    return {titleWidth: title.offsetWidth, width: grid.getBoundingClientRect().width, gap: style.columnGap, cards,
      overflow: grid.scrollWidth - grid.clientWidth, columns: style.gridTemplateColumns};
  });
}

// Chrome supports length division, so the regression needs an actual ESR layout engine.
test('Firefox channel Shorts wrap at container thresholds and keep every card reachable', async t => {
  const html = `<!doctype html><html data-propan-active="true" data-propan-page="channel">
    <style>
      ytd-browse,ytd-two-column-browse-results-renderer,ytd-rich-grid-renderer,ytd-rich-item-renderer,a{display:block}
      #title-container{width:99px}
      a{height:120px}
    </style><style>${styles}</style>
    <ytd-browse page-subtype="channels" data-propan-owner="channel">
      <ytd-two-column-browse-results-renderer><div id="primary">
        <ytd-rich-grid-renderer is-shorts-grid><div id="title-container">Shorts</div><div id="contents">
          ${'<ytd-rich-item-renderer><a href="/shorts/test">Short</a></ytd-rich-item-renderer>'.repeat(13)}
        </div></ytd-rich-grid-renderer>
      </div></ytd-two-column-browse-results-renderer>
    </ytd-browse>
    <script>fetch(location.pathname, {method:'POST', body:JSON.stringify((${measure})(${JSON.stringify(widths)}))})</script>`;
  const results = await firefoxMeasurements(t, html);
  if (!results) return; // Firefox unavailable in an optional standalone run.
  assert.equal(results.length, widths.length);
  for (const [i, {titleWidth, width, gap, cards, overflow, columns}] of results.entries()) {
    const n = Math.max(1, Math.floor((width + 16) / 216));
    const size = Math.floor(Math.min(220, (width - 16 * (n - 1)) / n) * 4) / 4;
    const label = `track ${width}px, computed columns ${columns}`;
    assert.equal(width, widths[i]);
    assert.equal(titleWidth, 99, 'subscription title sizing leaked into the channel');
    assert.equal(gap, '16px');
    assert.equal(overflow, 0, label);
    assert.equal(cards.length, 13);
    assert.equal(cards.filter(c => c.y === cards[0].y).length, n, label);
    for (const [j, card] of cards.entries()) {
      assert.deepEqual(card, {x: (j % n) * (size + 16), y: Math.floor(j / n) * 144,
        w: size, h: 120, reachable: true}, label + ' card ' + j);
    }
  }
});

async function firefoxMeasurements(t, html) {
  const route = '/' + randomUUID();
  const server = http.createServer((req, res) => {
    if (req.url !== route) return res.writeHead(404).end();
    if (req.method === 'GET') return res.writeHead(200, {'Content-Type':'text/html'}).end(html);
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => { res.end(); server.emit('measurements', body); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'propan-shorts-'));
  const url = 'http://127.0.0.1:' + server.address().port + route;
  const firefox = spawn(process.env.PROPAN_TEST_FIREFOX || 'firefox-esr',
    ['--headless', '--no-remote', '--profile', profile, '--width', '1600', url], {stdio:'ignore'});
  const closed = new Promise(resolve => firefox.once('close', resolve));
  t.after(async () => {
    if (firefox.pid) firefox.kill();
    await closed;
    fs.rmSync(profile, {recursive:true, force:true});
  });
  try {
    await once(firefox, 'spawn');
  } catch (error) {
    if (error.code === 'ENOENT' && !process.env.PROPAN_TEST_FIREFOX) {
      return t.skip('Set PROPAN_TEST_FIREFOX to the Firefox ESR executable');
    }
    throw error;
  }
  firefox.once('exit', code => {
    if (server.listenerCount('measurements')) server.emit('error', Error('Firefox exited: ' + code));
  });
  const [body] = await once(server, 'measurements', {signal: AbortSignal.timeout(20000)});
  return JSON.parse(body);
}

test('Firefox search Shorts use the track width independently of item count', async t => {
  const html = `<!doctype html><html data-propan-active="true" data-propan-page="search">
    <style>grid-shelf-view-model,ytd-search,ytm-shorts-lockup-view-model,a{display:block}</style>
    <style>${styles}</style>
    <ytd-search><grid-shelf-view-model><div class="ytGridShelfViewModelGridShelfRow"></div></grid-shelf-view-model></ytd-search>
    <script>
      const row = document.querySelector('div'), data = [];
      for (const width of [952,800,510,199,415,416,847,848,1063,1064]) {
        row.parentNode.style.width = width + 'px';
        for (const n of [5,8]) {
          row.innerHTML = '<div class="ytGridShelfViewModelGridShelfItem"><ytm-shorts-lockup-view-model><a href="/shorts/test">Short</a></ytm-shorts-lockup-view-model></div>'.repeat(n);
          const style = getComputedStyle(row);
          const cards = Array.from(row.children, el => el.getBoundingClientRect());
          data.push({width,n,cols:style.gridAutoColumns,gap:style.columnGap,
            widths:cards.map(c => c.width), rows:new Set(cards.map(c => c.y)).size});
        }
      }
      fetch(location.pathname, {method:'POST', body:JSON.stringify(data)});
    </script>`;
  const results = await firefoxMeasurements(t, html);
  if (!results) return; // Firefox unavailable in an optional standalone run.
  assert.equal(results.length, 20);
  for (const {width,n,cols,gap,widths,rows} of results) {
    const count = Math.max(1, Math.floor((width + 16) / 216));
    const size = Math.floor(Math.min(220, (width + 16) / count - 16) * 4) / 4;
    assert.equal(cols, size + 'px', 'track ' + width);
    assert.deepEqual(widths, Array(n).fill(size));
    assert.equal(gap, '16px');
    assert.equal(rows, 1);
  }
});
