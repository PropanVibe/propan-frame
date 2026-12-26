'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const ext = path.join(root, 'extension');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const manifest = json(path.join(ext, 'manifest.json'));
const group = manifest.content_scripts[0];
const scripts = ['core/config.js', 'core/page-state.js', 'core/geometry.js', 'core/lifecycle.js',
  'layout/player.js', 'layout/fullscreen.js', 'core/bootstrap.js', 'layout/watch-menu.js'];
const styles = ['base', 'browse', 'grid', 'channel', 'lists', 'watch', 'related', 'fullscreen',
  'panels', 'profiles', 'polish', 'overlays'].map(name => `layout/${name}.css`);
const locales = ['en', 'ru'].map(lang => `_locales/${lang}/messages.json`);
const popup = ['popup/popup.html', 'popup/popup.css', 'popup/popup.js'];

const notices = ['LICENSE', 'BRANDING.md'];
const staticAssets = ['popup/assets/icon-48.png', 'popup/assets/icon-96.png', 'popup/assets/propanvibe-symbol.svg'];

test('Frame artwork matches the verified 004B bytes and Firefox settings match the verified hash', () => {
  const hashes = {
    'popup/assets/icon-128.png': 'afd3371eefc4c19ac6eabb39aa965eecd5cb34b02f273552f6a96d08aa1459c8',
    'popup/assets/icon-16.png': '1ded57b24088dea4492931c1a05f775bcbdb269c18f6f072f21428c183498b22',
    'popup/assets/icon-32.png': '5e958761a3a5ebcbb5511235eb074ad349c13ae6696307b973077265c746748c',
    'popup/assets/icon-48.png': 'f54dbaeac867c943f9bb13a3c7cdb4bff88c9d4c016d3c6853f4fe8fbbe60df7',
    'popup/assets/icon-96.png': 'dcb62a1dd532937abf394a2259a2ae400d651d064c28b4b68a7f85fbca26be97',
    'popup/assets/propanvibe-symbol.svg': 'e7b3695632beba4dc02ae47bb31c7674e553d3b0fb969fd5fc6d53746f2d1521',
    '../browsers/firefox.json': '1e2da33fbac2081583cc9ab3055ec26039b19b320b3ac5472e2d67f6e39430e5'
  };
  for (const [name,hash] of Object.entries(hashes)) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(ext,name))).digest('hex'), hash,name);
  }
  const icons = sizes => Object.fromEntries(sizes.map(n=>[n,`popup/assets/icon-${n}.png`]));
  assert.deepEqual(manifest.icons,icons([16,32,48,96,128]));
  assert.deepEqual(manifest.action.default_icon,icons([16,32]));
  assert.equal(manifest.name,'__MSG_extName__');
  assert.equal(manifest.action.default_title,'__MSG_productName__');
  assert.equal(manifest.description,'__MSG_extDescription__');
  assert.deepEqual(group.exclude_matches,['https://www.youtube.com/embed/*','https://www.youtube.com/live_chat*','https://www.youtube.com/tv*']);
  assert.equal(group.run_at,'document_start');
  assert.equal(group.all_frames,false);
});

function declaredIcons() {
  const paths = [];
  if (Object.hasOwn(manifest, 'icons')) paths.push(...iconMap(manifest.icons));
  if (Object.hasOwn(manifest.action, 'default_icon')) {
    const icon = manifest.action.default_icon;
    paths.push(...(typeof icon === 'string' ? [icon] : iconMap(icon)));
  }
  return [...new Set(paths)];
}

function iconMap(map) {
  assert.ok(map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length);
  return Object.values(map);
}

test('manifest references are local existing resources in dependency order without new permissions', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.0');
  assert.ok(!Object.hasOwn(manifest, 'version_name'));
  for (const key of ['browser_specific_settings', 'permissions', 'host_permissions',
    'optional_permissions', 'optional_host_permissions']) assert.equal(manifest[key], undefined);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(group.matches, ['https://www.youtube.com/*']);
  assert.deepEqual(group.js, scripts);
  assert.deepEqual(group.css, styles);
  assert.equal(manifest.action.default_popup, popup[0]);
  for (const name of [...scripts, ...styles, ...popup, ...declaredIcons()]) {
    assert.equal(typeof name, 'string');
    assert.ok(name.trim() && !/[\\:]/.test(name));
    let file = ext;
    for (const part of name.split('/')) {
      assert.ok(part && part !== '..' && part !== '.');
      file = path.join(file, part);
      assert.ok(!fs.lstatSync(file).isSymbolicLink());
    }
    assert.ok(fs.statSync(file).isFile());
  }
});

test('locale keys match and every manifest and popup localization resolves', () => {
  const [en, ru] = locales.map(name => json(path.join(ext, name)));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ru).sort());
  const html = fs.readFileSync(path.join(ext, popup[0]), 'utf8');
  assert.equal(en.extDescription.message, 'YouTube, with everything in its place. A consistent layout, card sizes and spacing.');
  assert.equal(ru.extDescription.message, 'YouTube, где всё на своём месте. Согласованная компоновка, размеры карточек и отступы.');
  for (const locale of [en,ru]) {
    assert.equal(locale.extName.message,'Propan Frame for YouTube™');
    assert.equal(locale.productName.message,'Propan Frame');
    assert.ok(locale.extDescription.message.length<=132);
  }
  const refs = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g), ...html.matchAll(/data-i18n="(\w+)"/g)];
  for (const key of [...refs.map(match => match[1]), 'versionLabel']) {
    for (const locale of [en, ru]) assert.ok(locale[key]?.message.trim(), key);
  }
});

test('both browser packages are deterministic, include notices, and isolate Firefox settings', () => {
  checkPackages(root, ext, manifest, declaredIcons(), 'base');
});

function checkPackages(root, ext, manifest, extra, label) {
  const expected = [...new Set(['manifest.json', ...scripts, ...styles, ...locales, ...popup, ...staticAssets, ...notices, ...extra])].sort();
  const inspect = [
    'import hashlib, json, sys, zipfile',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    ' print(json.dumps(dict(names=z.namelist(), manifest=json.loads(z.read("manifest.json")),',
    '  hashes={n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}, bad=z.testzip())))',
  ].join('\n');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'propan-package-test-'));
  try {
    for (const browser of ['chrome', 'firefox']) {
      const outputs = [1, 2].map(n => path.join(temp, label + browser + n + '.zip'));
      const build = file => cp.execFileSync('python3', [path.join(root, 'tools/package.py'), browser, file], {stdio: 'pipe'});
      outputs.forEach(build);
      assert.deepEqual(fs.readFileSync(outputs[0]), fs.readFileSync(outputs[1]));
      const result = JSON.parse(cp.execFileSync('python3', ['-c', inspect, outputs[0]]));
      assert.equal(result.bad, null);
      assert.deepEqual(result.names, expected);
      const fragment = browser === 'firefox' ? json(path.join(root, 'browsers/firefox.json')) : {};
      assert.deepEqual(result.manifest, {...manifest, ...fragment});
      if (browser === 'firefox') {
        assert.equal(result.manifest.browser_specific_settings.gecko.strict_min_version, '153.0');
      }
      for (const name of expected) {
        const bytes = name === 'manifest.json' && browser === 'firefox'
          ? Buffer.from(JSON.stringify({...manifest, ...fragment}, null, 2) + '\n')
          : fs.readFileSync(path.join(notices.includes(name) ? root : ext, name));
        assert.equal(result.hashes[name], crypto.createHash('sha256').update(bytes).digest('hex'), name);
      }
      assert.throws(() => build(outputs[0]));
      assert.deepEqual(fs.readFileSync(outputs[0]), fs.readFileSync(outputs[1]));
    }
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
}

function iconFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'propan-icons-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const name of ['extension', 'browsers', 'tools', ...notices]) {
    fs.cpSync(path.join(root, name), path.join(dir, name), {recursive: true});
  }
  const source = path.join(dir, 'extension');
  fs.mkdirSync(path.join(source, 'brand/sub'), {recursive: true});
  const png = cp.execFileSync('python3', ['-c', `
import struct, sys, zlib
def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
sys.stdout.buffer.write(bytes.fromhex('89504e470d0a1a0a')
    + chunk(b'IHDR', struct.pack('>IIBBBBB', 16, 16, 8, 2, 0, 0, 0))
    + chunk(b'IDAT', zlib.compress(bytes(49 * 16))) + chunk(b'IEND', b''))
`]);
  for (const name of ['brand/a.png', 'brand/sub/b.png', 'brand/unused.png']) {
    fs.writeFileSync(path.join(source, name), png);
  }
  return (icons, default_icon) => {
    const value = {...manifest, icons, action: {...manifest.action, default_icon}};
    const file = path.join(source, 'manifest.json');
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
    return {dir, source, value: json(file)};
  };
}

test('browser archives include exactly the declared icons, deduplicated by path', t => {
  const fixture = iconFixture(t);
  const a = 'brand/a.png', b = 'brand/sub/b.png';
  for (const [name, icons, action, extra] of [
    ['sizes', {16: a, 32: b}, undefined, [a, b]],
    ['string', undefined, a, [a]],
    ['map', undefined, {16: a, 32: b}, [a, b]],
    ['shared', {16: a}, a, [a]],
    ['distinct', {16: a}, {16: b}, [a, b]],
    ['unused', undefined, undefined, []],
  ]) {
    const {dir, source, value} = fixture(icons, action);
    checkPackages(dir, source, value, extra, name);
  }
});

test('both packages reject missing, empty or linked distribution notices before writing', t => {
  for (const name of notices) {
    const {dir} = iconFixture(t)();
    const notice = path.join(dir, name);
    fs.unlinkSync(notice);
    for (const state of ['missing', 'empty', 'linked']) {
      if (state === 'empty') fs.writeFileSync(notice, '  ');
      if (state === 'linked') {
        fs.unlinkSync(notice);
        fs.symlinkSync(path.join(root, name), notice);
      }
      for (const browser of ['chrome', 'firefox']) {
        const output = path.join(dir, browser + '.zip');
        const result = cp.spawnSync('python3', [path.join(dir, 'tools/package.py'), browser, output],
          {encoding: 'utf8'});
        assert.ok(result.status > 0 && result.stderr.includes('distribution notice: ' + name));
        assert.equal(fs.existsSync(output), false);
      }
    }
  }
});

test('missing static popup assets fail even without manifest icons and preserve existing output', t=>{
  for(const asset of staticAssets){
    const {dir,source}=iconFixture(t)();
    fs.unlinkSync(path.join(source,asset));
    for(const browser of ['chrome','firefox']){
      const file=path.join(dir,browser+'.zip');
      const run=()=>cp.spawnSync('python3',[path.join(dir,'tools/package.py'),browser,file],{encoding:'utf8'});
      const first=run();
      assert.ok(first.status>0 && first.stderr.includes(asset));
      assert.ok(!fs.existsSync(file));
      fs.writeFileSync(file,'occupied');
      assert.ok(run().status>0);
      assert.equal(fs.readFileSync(file,'utf8'),'occupied');
    }
  }
});

test('invalid icon references fail before creating or modifying either archive', t => {
  const fixture = iconFixture(t);
  const {dir, source} = fixture();
  const outside = path.join(dir, 'outside.png');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(source, 'link.png'));
  fs.symlinkSync(dir, path.join(source, 'linked'));
  for (const [icons, action] of [
    [{16: 'missing.png'}], [undefined, 'missing.png'], [{16: 'link.png'}],
    [undefined, {16: 'link.png'}], [{16: 'brand/a.png'}, 'missing.png'],
    [null], ['brand/a.png'], [[]], [{}], [{16: ''}], [{16: 1}],
    ...[null, [], {}, false, {16: null}, '', ' ', '../outside.png', outside,
      'https://example.invalid/a.png', 'brand\\a.png', 'brand/sub', 'linked/outside.png'
    ].map(value => [undefined, value]),
  ]) {
    fixture(icons, action);
    for (const browser of ['chrome', 'firefox']) {
      const file = path.join(dir, browser + '.zip');
      const run = () => cp.spawnSync('python3', [path.join(dir, 'tools/package.py'), browser, file],
        {encoding: 'utf8'});
      const result = run();
      assert.ok(result.status > 0, JSON.stringify({icons, action, browser}));
      assert.match(result.stderr, /icon|unsafe extension resource/i);
      assert.equal(fs.existsSync(file), false);
      fs.writeFileSync(file, 'occupied');
      assert.ok(run().status > 0);
      assert.equal(fs.readFileSync(file, 'utf8'), 'occupied');
      fs.unlinkSync(file);
    }
  }
});


test('related thumbnail bounds, native overlay fallbacks and scoped Shorts styles stay present', () => {
  const css = fs.readFileSync(path.join(ext, 'layout/related.css'), 'utf8');
  for (const value of ['168px', '200px', '42%']) assert.ok(css.includes(value));
  const overlays = fs.readFileSync(path.join(ext, 'layout/overlays.css'), 'utf8');
  assert.match(overlays, /@supports \(top: anchor/);
  assert.match(overlays, /min\(676px/);
  assert.ok(!overlays.includes('data-propan-active'));
  const polish = fs.readFileSync(path.join(ext, 'layout/polish.css'), 'utf8');
  assert.match(polish, /data-propan-shorts-layout="true"/);
});
