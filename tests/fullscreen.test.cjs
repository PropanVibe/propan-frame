'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { environment, Element, page } = require('./helpers/dom.cjs');
const { createFullscreenRail } = require('../extension/layout/fullscreen.js');
const controls = 'button,.ytp-chrome-bottom,.ytp-chrome-top,.ytp-fullscreen-quick-actions,input,select,textarea,[role="slider"],[contenteditable="true"],.ytp-volume-area,.ytp-popup,.ytp-settings-menu,[role="menu"],[role="dialog"]';
const wheelStep = 158.4; // 120 CSS pixels × 1.32
const toggleSelector = ':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-buttons-container > button.ytp-fullscreen-grid-expand-button.ytp-button[data-tooltip-target-id="ytp-fullscreen-grid-expand-button"]';

function fixture(smooth = false) {
  const e = environment('https://www.youtube.com/watch?v=a');
  const media = { matches: false };
  if (smooth) {
    e.win.matchMedia = () => media;
    e.win.performance = { now: () => e.clock.now };
    e.win.requestAnimationFrame = fn => e.clock.add(() => fn(e.clock.now), 0, true);
  }
  const { root: watch } = page(e, 'ytd-watch-flexy', { fullscreen: '', 'video-id': 'a' });
  const player = new Element('div', {}, { left: 0, top: 0, width: 1440, height: 900 });
  const rail = new Element('div', {}, { left: 0, top: 220, width: 1440, height: 500 });
  const card = new Element('a');
  watch.append(player); player.append(rail); rail.append(card);
  watch.queries.set('#movie_player', [player]);
  player.queries.set(':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-main-content', [rail]);
  player.active = true;
  player.classList = { contains: name => name === 'ytp-fullscreen-grid-active' ? player.active :
    name === 'ytp-fullscreen-grid-peeking' ? !player.active : ['ytp-fullscreen', 'ytp-grid-scrollable'].includes(name) };
  rail.supported = true; rail.scrollLeft = 0; rail.scrollWidth = 5760; rail.clientWidth = 1440;
  rail.scrollTop = 0; rail.scrollHeight = rail.clientHeight = 500;
  const button = new Element('button'); player.append(button);
  button.checkVisibility = () => true;
  player.queries.set(toggleSelector, [button]);
  let clicks = 0;
  button.click = () => { player.dispatchEvent({ type: 'click', target: button }); clicks++; player.active = !player.active; };
  card.closestMap.set('.ytp-fullscreen-grid-main-content', rail);
  e.doc.fullscreenElement = e.doc.documentElement;
  e.win.getComputedStyle = el => ({ visibility: 'visible', lineHeight: '20px',
    getPropertyValue: () => el.supported ? 'horizontal' : '' });
  const state = { pageKind: 'watch', watchMode: 'fullscreen', url: e.win.location.href };
  const adapter = createFullscreenRail(e.win, e.doc);
  const wheel = (extra = {}) => {
    const ev = { type: 'wheel', target: card, clientX: 500, clientY: 400, cancelable: true,
      deltaX: 0, deltaY: 120, deltaMode: 0, timeStamp: e.clock.now, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra };
    e.doc.elementFromPoint = () => Object.hasOwn(extra, 'hit') ? extra.hit : ev.target;
    player.dispatchEvent(ev); return ev;
  };
  adapter.sync(state, watch);
  return { ...e, watch, player, rail, card, state, adapter, wheel, media, button, get clicks() { return clicks; } };
}

test('fullscreen wheel moves both ways once, contains boundary input and closes on a fresh upward gesture', () => {
  const e = fixture();
  assert.equal(e.wheel().defaultPrevented, true); assert.equal(e.rail.scrollLeft, wheelStep);
  assert.equal(e.wheel({ deltaY: -60 }).stopped, true); assert.equal(e.rail.scrollLeft, 79.2);
  e.wheel({ deltaY: -500 }); assert.equal(e.rail.scrollLeft, 0);
  const first = e.wheel({ deltaY: -120 }); assert.equal(first.defaultPrevented, true); assert.equal(first.stopped, true);
  assert.equal(e.clicks, 0); assert.equal(e.player.active, true);
  e.wheel({ deltaY: 10000 }); assert.equal(e.rail.scrollLeft, 4320);
  const last = e.wheel(); assert.equal(last.defaultPrevented, true); assert.equal(last.stopped, true);
  e.rail.scrollLeft = 0; e.clock.tick(121); e.wheel({ deltaY: -120 });
  assert.equal(e.clicks, 1); assert.equal(e.player.active, false);
});

test('horizontal and diagonal trackpad input keeps browser scrolling without a second movement', () => {
  const e = fixture(); e.rail.scrollLeft = 500;
  for (const deltaX of [-100, 100]) {
    const ev = e.wheel({ deltaX, deltaY: -40 });
    assert.equal(e.rail.scrollLeft, 500); assert.equal(ev.defaultPrevented, false); assert.equal(ev.stopped, true);
  }
  e.rail.scrollLeft = 0; assert.equal(e.wheel({ deltaX: -100 }).stopped, true);
});

test('line and page wheel units use the rail scale and clamp to the available content', () => {
  const e = fixture();
  e.wheel({ deltaMode: 1, deltaY: 3 }); assert.equal(e.rail.scrollLeft, 79.2);
  e.wheel({ deltaMode: 2, deltaY: 1 }); assert.ok(Math.abs(e.rail.scrollLeft - 1980) < 0.001);
  e.wheel({ deltaMode: 2, deltaY: -2 }); assert.equal(e.rail.scrollLeft, 0);
});

test('hidden, stale and unsupported rails leave native input alone', () => {
  const checks = [
    e => { e.doc.hidden = true; },
    e => { e.doc.fullscreenElement = null; }, e => { e.watch.isConnected = false; },
    e => { e.watch.setAttribute('hidden', ''); }, e => { e.watch.removeAttribute('fullscreen'); },
    e => { e.rail.isConnected = false; }, e => { e.rail.supported = false; },
    e => { e.player.isConnected = false; },
    e => { e.win.location.href = 'https://www.youtube.com/watch?v=b'; }
  ];
  for (const change of checks) {
    const e = fixture(); change(e);
    const ev = e.wheel(); assert.equal(ev.defaultPrevented, false); assert.equal(ev.stopped, false);
    assert.equal(e.rail.scrollLeft, 0);
  }
});

test('wheel handling stays inside the visible rail and preserves modifiers and cancelled events', () => {
  for (const extra of [{ clientY: 100 }, { clientY: 900 }, { clientX: 1500 }, { target: new Element() }, { target: null },
    { ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true },
    { defaultPrevented: true }, { cancelable: false }, { deltaY: 0 }]) {
    const e = fixture(), ev = e.wheel(extra);
    assert.equal(e.rail.scrollLeft, 0); assert.equal(ev.stopped, false);
  }
});

test('only the fullscreen player owns a listener; replacement and cleanup need no observers', () => {
  const e = fixture();
  e.adapter.sync(e.state, e.watch); assert.equal(e.player.listenerCount, 5); assert.equal(e.rail.listenerCount, 0);
  assert.equal(e.player.hasAttribute('data-propan-fullscreen-rail'), true);
  assert.equal(e.win.listenerCount, 0); assert.equal(e.doc.listenerCount, 0);
  assert.equal(e.observers.length, 0); assert.equal(e.clock.jobs.size, 0);
  const next = new Element(); e.watch.append(next); e.watch.queries.set('#movie_player', [next]);
  e.adapter.sync(e.state, e.watch); assert.equal(e.player.listenerCount, 0); assert.equal(next.listenerCount, 5);
  assert.equal(e.player.hasAttribute('data-propan-fullscreen-rail'), false);
  e.adapter.sync({ ...e.state, watchMode: 'theater' }, e.watch); assert.equal(next.listenerCount, 0);
  e.adapter.sync(e.state, e.watch); e.adapter.clear(); e.adapter.clear(); assert.equal(next.listenerCount, 0);
  assert.equal(next.hasAttribute('data-propan-fullscreen-rail'), false);
});

test('a late or replaced inner grid works without another sync; unsupported structures and native controls stay native', () => {
  const e = fixture(), next = new Element('div', {}, e.rail.rect), card = new Element('a');
  Object.assign(next, { supported: true, scrollLeft: 0, scrollWidth: 4000, clientWidth: 1440, scrollTop: 0, scrollHeight: 500, clientHeight: 500 });
  e.player.append(next); next.append(card); card.closestMap.set('.ytp-fullscreen-grid-main-content', next);
  e.player.queries.set(':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-main-content', [next]);
  assert.equal(e.wheel().stopped, false); assert.equal(e.rail.scrollLeft, 0);
  assert.equal(e.wheel({ target: card }).stopped, true); assert.equal(next.scrollLeft, wheelStep);
  next.supported = false; assert.equal(e.wheel({ target: card }).stopped, false); assert.equal(next.scrollLeft, wheelStep);
  next.supported = true; assert.equal(e.wheel({ target: card }).stopped, true); assert.equal(next.scrollLeft, 2 * wheelStep);
  card.closestMap.set(controls, card);
  assert.equal(e.wheel({ target: card }).stopped, false); assert.equal(next.scrollLeft, 2 * wheelStep);
});

test('lifecycle clears the fullscreen adapter on navigation, visibility, fullscreen change and stop', () => {
  const e = environment('https://www.youtube.com/watch?v=a');
  page(e, 'ytd-watch-flexy', { 'video-id': 'a', fullscreen: '' }); e.doc.fullscreenElement = e.doc.documentElement;
  for (const file of ['core/config.js', 'core/page-state.js', 'core/geometry.js', 'core/lifecycle.js']) e.load(file);
  const ns = e.win.PropanYouTube; let cleared = 0; const modes = [];
  const c = ns.lifecycle.createLifecycle({ win: e.win, doc: e.doc, pageState: ns.pageState, geometry: ns.geometry,
    fullscreenRail: { sync: state => modes.push(state.watchMode), clear: () => cleared++ } });
  c.start(); assert.deepEqual(modes, ['fullscreen']);
  e.win.dispatchEvent({ type: 'yt-navigate-start' }); assert.equal(cleared, 1); e.clock.frames();
  e.doc.dispatchEvent({ type: 'fullscreenchange' }); assert.equal(cleared, 2);
  e.doc.hidden = true; e.doc.dispatchEvent({ type: 'visibilitychange' }); assert.equal(cleared, 3);
  c.stop(); assert.equal(cleared, 4);
  const calls = modes.length; e.clock.frames(); e.clock.tick(1000); assert.equal(modes.length, calls);
  assert.equal(e.win.listenerCount, 0); assert.equal(e.doc.listenerCount, 0);
});

test('a committed fullscreen Watch rechecks late native hydration on existing page signals only', () => {
  const e = environment('https://www.youtube.com/watch?v=a');
  page(e, 'ytd-watch-flexy', { 'video-id': 'a', fullscreen: '' }); e.doc.fullscreenElement = e.doc.documentElement;
  for (const file of ['core/config.js', 'core/page-state.js', 'core/geometry.js', 'core/lifecycle.js']) e.load(file);
  const ns = e.win.PropanYouTube; let calls = 0;
  const c = ns.lifecycle.createLifecycle({ win: e.win, doc: e.doc, pageState: ns.pageState, geometry: ns.geometry,
    fullscreenRail: { sync: () => calls++, clear() {} } });
  c.start(); assert.equal(calls, 1);
  e.win.dispatchEvent({ type: 'yt-navigate-finish' }); e.clock.frames(); assert.equal(calls, 2);
  e.win.dispatchEvent({ type: 'yt-page-data-updated' }); e.clock.frames(); assert.equal(calls, 3);
  e.doc.fullscreenElement = null;
  e.win.dispatchEvent({ type: 'yt-page-data-updated' }); e.clock.frames(); assert.equal(calls, 3);
  c.dispose({ cleanDom: true });
});

function frame(e) { e.clock.tick(16); e.clock.frames(); }
function settle(e) {
  for (let i = 0; i < 100 && e.clock.jobs.size; i++) frame(e);
  assert.equal(e.clock.jobs.size, 0, 'no work remains after settling');
}

test('smooth wheel accumulates a burst on one frame chain, settles exactly and stays idle', () => {
  const e = fixture(true);
  for (let i = 0; i < 4; i++) assert.equal(e.wheel().defaultPrevented, true);
  assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clock.jobs.size, 1);
  frame(e); assert.ok(e.rail.scrollLeft > 0 && e.rail.scrollLeft < 4 * wheelStep);
  let previous = e.rail.scrollLeft;
  for (let i = 0; i < 100 && e.clock.jobs.size; i++) {
    frame(e); assert.ok(e.rail.scrollLeft >= previous && e.rail.scrollLeft <= 4 * wheelStep);
    previous = e.rail.scrollLeft;
  }
  assert.equal(e.clock.jobs.size, 0);
  assert.equal(e.rail.scrollLeft, 4 * wheelStep);
  frame(e); assert.equal(e.clock.jobs.size, 0); assert.equal(e.observers.length, 0);
});

test('a direction reversal moves back on the next frame without consuming queued forward input', () => {
  const e = fixture(true); e.rail.scrollLeft = 500;
  for (let i = 0; i < 4; i++) e.wheel();
  frame(e); const before = e.rail.scrollLeft;
  e.wheel({ deltaY: -120 }); frame(e);
  assert.ok(e.rail.scrollLeft < before);
  settle(e); assert.ok(Math.abs(e.rail.scrollLeft - (before - wheelStep)) < 0.01);
});

test('pending wheel movement is bounded to one viewport and boundary events cannot move the panel', () => {
  const e = fixture(true);
  for (let i = 0; i < 100; i++) e.wheel();
  assert.equal(e.clock.jobs.size, 1); settle(e);
  assert.equal(e.rail.scrollLeft, e.rail.clientWidth);
  e.rail.scrollLeft = 4300; e.wheel(); settle(e);
  assert.equal(e.rail.scrollLeft, 4320);
  assert.equal(e.wheel().defaultPrevented, true);
  e.rail.scrollLeft = 0; e.wheel();
  assert.equal(e.wheel({ deltaY: -120 }).stopped, true);
  assert.equal(e.clock.jobs.size, 0); assert.equal(e.rail.scrollLeft, 0);
});

test('native input takes over from pending wheel motion without changing vertical scroll', () => {
  for (const type of ['pointerdown', 'keydown', 'focusin', 'click', 'trackpad', 'scroll', 'outside', 'zoom']) {
    const e = fixture(true); e.rail.scrollLeft = 500; e.rail.scrollTop = 40;
    e.wheel(); frame(e);
    if (type === 'trackpad') {
      const event = e.wheel({ deltaX: -60, deltaY: 30 });
      assert.equal(event.defaultPrevented, false); assert.equal(event.stopped, true);
    } else if (type === 'scroll') e.rail.scrollLeft = 1500;
    else if (type === 'outside') assert.equal(e.wheel({ target: new Element() }).defaultPrevented, false);
    else if (type === 'zoom') assert.equal(e.wheel({ ctrlKey: true }).defaultPrevented, false);
    else e.player.dispatchEvent({ type });
    const previous = e.rail.scrollLeft; settle(e);
    assert.equal(e.rail.scrollLeft, previous); assert.equal(e.rail.scrollTop, 40);
  }
});

test('closing, hidden documents, fullscreen exit, navigation and grid replacement cancel before another write', () => {
  for (const change of [
    e => { e.player.active = false; }, e => { e.doc.hidden = true; },
    e => { e.doc.fullscreenElement = null; }, e => { e.win.location.href += '&new=1'; },
    e => { e.rail.isConnected = false; }, e => { e.rail.supported = false; },
    e => { e.player.queries.set(':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-main-content', [new Element()]); }
  ]) {
    const e = fixture(true); e.wheel(); frame(e); const previous = e.rail.scrollLeft;
    change(e); frame(e); assert.equal(e.clock.jobs.size, 0); assert.equal(e.rail.scrollLeft, previous);
  }
});

test('clear cancels frames and native input listeners; a stale callback cannot advance a newer motion', () => {
  const e = fixture(true); e.wheel(); const stale = [...e.clock.jobs.values()][0].fn;
  e.adapter.clear(); assert.equal(e.clock.jobs.size, 0); assert.equal(e.player.listenerCount, 0);
  e.adapter.sync(e.state, e.watch); e.wheel(); stale();
  assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clock.jobs.size, 1);
  settle(e); assert.equal(e.rail.scrollLeft, wheelStep);
});

test('reduced motion is immediate, including a preference change during wheel motion', () => {
  const e = fixture(true); e.media.matches = true;
  e.wheel(); assert.equal(e.rail.scrollLeft, wheelStep); assert.equal(e.clock.jobs.size, 0);
  e.media.matches = false; e.wheel(); frame(e); e.media.matches = true; frame(e);
  assert.equal(e.rail.scrollLeft, 2 * wheelStep); assert.equal(e.clock.jobs.size, 0);
});

function openingFixture(smooth = false) {
  const e = fixture(smooth);
  e.player.active = false;
  e.videoWheel = extra => e.wheel({ target: e.player, hit: e.player, clientY: 100, ...extra });
  return e;
}

test('one deliberate pixel, line or page input clicks the native opener without moving cards', () => {
  for (const input of [{ deltaY: 80 }, { deltaY: 1, deltaMode: 1 }, { deltaY: 1, deltaMode: 2 }]) {
    const e = openingFixture(true); e.rail.scrollLeft = 320;
    const ev = e.videoWheel(input);
    e.clock.tick(31); assert.equal(e.clicks, 0);
    e.clock.tick(1);
    assert.equal(e.clicks, 1); assert.equal(e.player.active, true);
    assert.equal(ev.defaultPrevented, true); assert.equal(ev.stopped, true);
    assert.equal(e.rail.scrollLeft, 320); assert.equal(e.clock.jobs.size, 0);
  }
});

test('small pixel input accumulates without native progressive movement; other native input resets it', () => {
  const e = openingFixture();
  assert.equal(e.videoWheel({ deltaY: 4 }).defaultPrevented, true);
  assert.equal(e.videoWheel({ deltaY: 6 }).defaultPrevented, true);
  assert.equal(e.clicks, 0);
  assert.equal(e.videoWheel({ deltaY: 10 }).defaultPrevented, true); assert.equal(e.clicks, 1);
  for (const interrupt of ['up', 'pointerdown', 'keydown', 'focusin', 'modifier']) {
    const f = openingFixture(); f.videoWheel({ deltaY: 10 });
    if (interrupt === 'up') f.videoWheel({ deltaY: -1 });
    else if (interrupt === 'modifier') f.videoWheel({ ctrlKey: true });
    else f.player.dispatchEvent({ type: interrupt });
    f.videoWheel({ deltaY: 10 }); assert.equal(f.clicks, 0);
    f.videoWheel({ deltaY: 10 }); assert.equal(f.clicks, 1);
  }
});

test('the immediately following input navigates from the same video position, without a cooldown or another click', () => {
  const e = openingFixture(true);
  e.videoWheel(); assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clicks, 0);
  e.videoWheel(); assert.equal(e.clock.jobs.size, 1);
  settle(e); assert.equal(e.rail.scrollLeft, wheelStep); assert.equal(e.clicks, 1);
  for (let i = 0; i < 20; i++) e.videoWheel();
  settle(e); assert.equal(e.clicks, 1);
  assert.equal(e.rail.scrollLeft, wheelStep + e.rail.clientWidth);
});

test('native opening can queue the next video input before visibility is sampled on the first frame', () => {
  const e = openingFixture(true), computed = e.win.getComputedStyle;
  e.win.getComputedStyle = el => ({ ...computed(el), visibility: 'hidden' });
  e.videoWheel(); e.clock.tick(32);
  assert.equal(e.clicks, 1); assert.equal(e.rail.scrollLeft, 0);
  assert.equal(e.videoWheel().defaultPrevented, true);
  assert.equal(e.clock.jobs.size, 1);
  frame(e); assert.ok(e.rail.scrollLeft > 0);
  e.win.getComputedStyle = computed;
  settle(e); assert.equal(e.rail.scrollLeft, wheelStep); assert.equal(e.clicks, 1);
});

test('current hit testing handles a retained video target when the rail moves under a stationary pointer', () => {
  const e = fixture(true);
  e.wheel({ target: e.player, hit: e.card }); settle(e);
  assert.equal(e.rail.scrollLeft, wheelStep);
  e.wheel({ target: e.player, hit: e.card, deltaY: -60 }); settle(e);
  assert.equal(e.rail.scrollLeft, 79.2);
  const outside = e.wheel({ target: e.player, hit: new Element() });
  assert.equal(outside.defaultPrevented, false); assert.equal(e.clock.jobs.size, 0);
});

test('upward video input closes natively at any horizontal position; horizontal video input stays native', () => {
  const e = openingFixture(true); e.videoWheel(); e.clock.tick(32); e.rail.scrollLeft = 500;
  const close = e.videoWheel({ deltaY: -120 });
  assert.equal(close.defaultPrevented, true); assert.equal(close.stopped, true);
  assert.equal(e.player.active, false); assert.equal(e.clicks, 2);
  const horizontal = e.videoWheel({ deltaX: 80, deltaY: 30 });
  assert.equal(horizontal.defaultPrevented, false); assert.equal(horizontal.stopped, false);
  assert.equal(e.rail.scrollLeft, 500); assert.equal(e.clock.jobs.size, 0);
});

test('missing, disabled, ambiguous and unsupported openers retain native wheel behavior', () => {
  for (const change of [
    e => e.player.queries.set(toggleSelector, []),
    e => e.player.queries.set(toggleSelector, [e.button, e.button]),
    e => { e.button.disabled = true; }, e => e.button.setAttribute('aria-disabled', 'true'),
    e => e.button.setAttribute('hidden', ''), e => { e.rail.supported = false; }
  ]) {
    const e = openingFixture(); change(e);
    const ev = e.videoWheel(); assert.equal(ev.defaultPrevented, false); assert.equal(e.clicks, 0);
  }
});

test('an unbound opener is never retried and synchronous input keeps native fallback', () => {
  const e = openingFixture(); let clicks = 0; e.button.click = () => clicks++;
  e.videoWheel({ deltaY: 10 });
  assert.equal(e.videoWheel().defaultPrevented, false); assert.equal(clicks, 1);
  e.videoWheel(); e.clock.tick(200);
  assert.equal(clicks, 2); assert.equal(e.player.active, false);
  assert.equal(e.clock.jobs.size, 0);
});

test('current controls and retained control targets take priority over opening and video navigation', () => {
  for (const opened of [false, true]) {
    const e = openingFixture(), control = new Element();
    e.player.append(control); control.closestMap.set(controls, control); e.player.active = opened;
    for (const extra of [{ hit: control }, { target: control, hit: e.card }]) {
      const ev = e.videoWheel(extra);
      assert.equal(ev.defaultPrevented, false); assert.equal(e.clicks, 0); assert.equal(e.rail.scrollLeft, 0);
    }
  }
});

test('opening ownership is released on teardown and replacement without scheduling asynchronous work', () => {
  const e = openingFixture(); e.videoWheel({ deltaY: 10 }); e.adapter.clear();
  e.adapter.sync(e.state, e.watch); e.videoWheel({ deltaY: 10 }); assert.equal(e.clicks, 0);
  e.videoWheel({ deltaY: 10 }); assert.equal(e.clicks, 1);
  assert.equal(e.clock.jobs.size, 0); assert.equal(e.observers.length, 0);
  assert.equal(e.player.listenerCount, 5);
});

test('native video closing uses the same button in pixel, line and page modes without card movement', () => {
  for (const input of [{ deltaY: -80 }, { deltaY: -1, deltaMode: 1 }, { deltaY: -1, deltaMode: 2 }]) {
    const e = openingFixture(true); e.button.click(); e.rail.scrollLeft = 3100;
    const ev = e.videoWheel(input);
    assert.equal(e.player.active, false); assert.equal(e.clicks, 2);
    assert.equal(ev.defaultPrevented, true); assert.equal(ev.stopped, true);
    assert.equal(e.rail.scrollLeft, 3100); assert.equal(e.clock.jobs.size, 0);
  }
});

test('closed upward input and residual input during closing cannot click, scroll or reach native wheel', () => {
  const e = openingFixture(true);
  for (const startOpen of [false, true]) {
    if (startOpen) { e.button.click(); e.videoWheel({ deltaY: -80 }); }
    const clicks = e.clicks;
    for (const hit of [e.player, e.card]) for (const deltaY of [-1, -20, -500]) {
      const ev = e.videoWheel({ hit, deltaY });
      assert.equal(ev.defaultPrevented, true); assert.equal(ev.stopped, true);
      assert.equal(e.player.active, false); assert.equal(e.clicks, clicks);
    }
    assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clock.jobs.size, 0);
  }
});

test('closed upward input never probes or clicks the opener, even during auto-hide or a wheel tail', () => {
  const e = openingFixture(true);
  e.button.checkVisibility = () => assert.fail('upward input cannot open the rail');
  for (const extra of [{}, { cancelable: false }, { deltaX: 2 }]) {
    const ev = e.videoWheel({ deltaY: -1, ...extra });
    assert.equal(ev.stopped, true);
    assert.equal(ev.defaultPrevented, ev.cancelable && !ev.deltaX);
  }
  assert.equal(e.clicks, 0);
  assert.equal(e.clock.jobs.size, 0);
});

test('a stray down tick within an upward burst cannot flash or reopen the rail', () => {
  for (const startOpen of [false, true]) {
    const e = openingFixture(true);
    if (startOpen) e.button.click();
    const expected = startOpen ? 2 : 0;
    for (const [ms, deltaY] of [[0,-120],[12,120],[8,-120],[16,-120],[31,-120],
      [193,-120],[14,-120],[10,-120],[15,120],[9,-120]]) {
      e.clock.tick(ms);
      const ev = e.videoWheel({ deltaY });
      assert.ok(ev.stopped && ev.defaultPrevented);
      assert.equal(e.player.active, false);
      assert.equal(e.clicks, expected);
    }
    assert.equal(e.rail.scrollLeft, 0);
    assert.equal(e.clock.jobs.size, 0);
    e.clock.tick(40); e.videoWheel();
    assert.equal(e.player.active, false);
    e.clock.tick(10); e.videoWheel();
    assert.equal(e.player.active, true);
    assert.equal(e.clicks, expected + 1);
  }
});

test('an upward burst can start with a stray down tick even on entry to fullscreen', () => {
  const e = openingFixture(true);
  e.videoWheel(); e.clock.tick(14); e.videoWheel({ deltaY: -120 });
  e.clock.tick(200);
  assert.equal(e.clicks, 0);
  assert.equal(e.clock.jobs.size, 0);
});

test('isolated down ticks between upward bursts never click, even for one frame', () => {
  for (const [deltaMode, step] of [[0, 40], [0, 120], [1, 3], [2, 1]]) {
    const e = openingFixture(true);
    // Milliseconds on each side of the stray tick, including a long pause.
    for (const [before, after] of [[43, 137], [211, 10], [232, 14], [173, 12], [221, 10], [171, 8], [850, 21]]) {
      e.videoWheel({ deltaMode, deltaY: -step });
      e.clock.tick(before);
      const ev = e.videoWheel({ deltaMode, deltaY: step });
      assert.ok(ev.stopped && ev.defaultPrevented);
      e.clock.tick(after);
      e.videoWheel({ deltaMode, deltaY: -step });
      e.clock.tick(200);
      assert.equal(e.clicks, 0, 'gap ' + before);
      assert.equal(e.clock.jobs.size, 0);
    }
  }
});

test('after upward scrolling a single deliberate step still opens and a follow-up scrolls immediately', () => {
  for (const repeat of [false, true]) {
    const e = openingFixture(true);
    e.videoWheel({ deltaY: -120 });
    e.clock.tick(200);
    e.videoWheel();
    assert.equal(e.clicks, 0);
    e.clock.tick(10);
    if (repeat) e.videoWheel();
    else e.clock.tick(22);
    assert.equal(e.clicks, 1);
    assert.equal(e.player.active, true);
    settle(e);
    e.clock.tick(100);
    assert.equal(e.clicks, 1);
    assert.equal(e.rail.scrollLeft, repeat ? wheelStep : 0);
  }
});

test('a pending wheel opening is cancelled by native input, teardown and grid changes', () => {
  for (const change of [
    e => e.button.click(), e => e.player.dispatchEvent({ type: 'pointerdown' }),
    e => e.player.dispatchEvent({ type: 'keydown' }), e => e.adapter.clear(),
    e => { e.player.active = true; }, e => { e.doc.hidden = true; }, e => { e.rail.supported = false; },
    e => { e.button.disabled = true; }, e => { e.win.location.href += '&t=3'; },
    e => e.player.queries.set(toggleSelector, [new Element('button')])
  ]) {
    const e = openingFixture(true);
    e.videoWheel({ deltaY: -120 }); e.clock.tick(250); e.videoWheel();
    assert.equal(e.clicks, 0);
    change(e);
    const clicks = e.clicks;
    e.clock.tick(300);
    assert.equal(e.clicks, clicks);
    assert.equal(e.clock.jobs.size, 0);
  }
});

test('a second consecutive down tick confirms a fast reversal without waiting', () => {
  const e = openingFixture(true);
  e.videoWheel({deltaY:-50});
  e.clock.tick(18); e.videoWheel({deltaY:50});
  assert.equal(e.clicks, 0);
  e.clock.tick(6); e.videoWheel({deltaY:50});
  assert.equal(e.clicks, 1);
  assert.equal(e.rail.scrollLeft, 0);
});

test('reopening during a native close transition avoids competing clicks or pending frames', () => {
  const e = openingFixture(true);
  for (let i = 0; i < 12; i++) {
    e.videoWheel();
    assert.equal(e.player.active, false);
    e.clock.tick(32);
    assert.equal(e.player.active, true);
    e.videoWheel(); assert.equal(e.clock.jobs.size, 1);
    const stale = [...e.clock.jobs.values()][0].fn;
    e.videoWheel({ deltaY: -120 }); assert.equal(e.player.active, false);
    assert.equal(e.clock.jobs.size, 0); stale();
    assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clicks, (i + 1) * 2);
    e.clock.tick(120); // 120 + 32 ms still reverses the 160 ms native transition.
  }
});

test('small upward video intent cancels pending cards before reaching the native closing threshold', () => {
  const e = openingFixture(true); e.button.click(); e.videoWheel();
  assert.equal(e.clock.jobs.size, 1);
  e.videoWheel({ deltaY: -4 }); assert.equal(e.clock.jobs.size, 0);
  assert.equal(e.player.active, true); assert.equal(e.rail.scrollLeft, 0);
  e.videoWheel({ deltaY: -16 }); assert.equal(e.player.active, false);
  assert.equal(e.clicks, 2); assert.equal(e.rail.scrollLeft, 0);
});

test('subpixel input in an integer reduced-motion scrollport cannot leak native panel movement', () => {
  const e = fixture(true); e.media.matches = true;
  let position = 500;
  Object.defineProperty(e.rail, 'scrollLeft', { get: () => position, set: x => { position = Math.round(x); } });
  const ev = e.wheel({ deltaY: .1 });
  assert.equal(ev.defaultPrevented, true); assert.equal(ev.stopped, true);
  assert.equal(position, 500); assert.equal(e.clock.jobs.size, 0);
});

test('stationary retained targets use the current surface for native closing and rail navigation', () => {
  const e = openingFixture(true); e.videoWheel();
  e.wheel({ target: e.player, hit: e.card }); settle(e);
  assert.equal(e.rail.scrollLeft, wheelStep); assert.equal(e.clicks, 1);
  e.wheel({ target: e.card, hit: e.player, clientY: 100, deltaY: -120 });
  assert.equal(e.player.active, false); assert.equal(e.clicks, 2);
  assert.equal(e.rail.scrollLeft, wheelStep); assert.equal(e.clock.jobs.size, 0);
});

test('an ongoing upward rail gesture stays open at the first boundary, including its residual tail', () => {
  for (const smooth of [false, true]) {
    const e = fixture(smooth); e.rail.scrollLeft = 80;
    e.wheel({ deltaY: -100 });
    for (let i = 0; i < 30; i++) {
      frame(e); const ev = e.wheel({ deltaY: -20 });
      assert.equal(ev.defaultPrevented, true); assert.equal(e.player.active, true);
    }
    assert.equal(e.clicks, 0); assert.equal(e.rail.scrollLeft, 0);
    e.clock.tick(121); e.wheel({ deltaY: -20 });
    assert.equal(e.player.active, false); assert.equal(e.clicks, 1);
  }
});

test('queued movement at the first boundary cancels before a later deliberate close', () => {
  const e = fixture(true); e.wheel();
  e.wheel({ deltaY: -120 }); assert.equal(e.player.active, true);
  assert.equal(e.clock.jobs.size, 0);
  e.wheel({ deltaY: 120 }); frame(e); e.wheel({ deltaY: -10000 }); settle(e);
  assert.equal(e.rail.scrollLeft, 0); assert.equal(e.player.active, true);
  e.wheel({ deltaY: 1 }); e.wheel({ deltaY: -120 });
  assert.equal(e.player.active, true); assert.equal(e.clock.jobs.size, 0);
  e.player.dispatchEvent({ type: 'pointerdown' });
  e.wheel({ deltaY: -120 }); assert.equal(e.player.active, false);
});

test('manual and keyboard native activation discard edge intent, opening accumulation and pending motion', () => {
  const e = openingFixture(true); e.videoWheel({ deltaY: 10 }); e.button.click();
  assert.equal(e.player.active, true);
  e.wheel(); assert.equal(e.clock.jobs.size, 1); e.button.click();
  assert.equal(e.player.active, false); assert.equal(e.clock.jobs.size, 0);
  e.videoWheel({ deltaY: 10 }); assert.equal(e.player.active, false);
  e.videoWheel({ deltaY: 10 }); assert.equal(e.player.active, true);
  e.rail.scrollLeft = 10; e.wheel({ deltaY: -20 }); settle(e);
  e.player.dispatchEvent({ type: 'keydown' }); e.button.click(); e.button.click();
  e.wheel({ deltaY: -20 }); assert.equal(e.player.active, false);
});

test('low-height rail keeps vertical scrolling before horizontal movement or native closing', () => {
  const e = fixture(true); e.rail.scrollHeight = 1000; e.rail.scrollTop = 200;
  for (const deltaY of [-120, 120]) {
    const ev = e.wheel({ deltaY });
    assert.equal(ev.defaultPrevented, false); assert.equal(ev.stopped, true);
    assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clicks, 0);
  }
  e.rail.scrollTop = 0; e.wheel({ deltaY: -120 });
  assert.equal(e.player.active, false); // A reversal starts a fresh edge gesture.
});

test('a vertical upward gesture reaching the top cannot immediately close the panel', () => {
  const e = fixture(); e.rail.scrollHeight = 1000; e.rail.scrollTop = 10;
  e.wheel({ deltaY: -120 }); e.rail.scrollTop = 0;
  e.wheel({ deltaY: -120 }); assert.equal(e.player.active, true);
  e.clock.tick(121); e.wheel({ deltaY: -120 }); assert.equal(e.player.active, false);
});

test('non-overflowing horizontal content still contains boundaries and permits native closing', () => {
  const e = fixture(); e.rail.scrollWidth = e.rail.clientWidth;
  assert.equal(e.wheel().defaultPrevented, true); assert.equal(e.player.active, true);
  e.wheel({ deltaY: -120 }); assert.equal(e.player.active, false);
  assert.equal(e.rail.scrollLeft, 0);
});

test('ads, ended mode and an unrecognized native toggle preserve fallback in either direction', () => {
  for (const state of ['ad-showing', 'ended-mode', 'unrecognized', 'disabled', 'ambiguous', 'unbound']) {
    const e = openingFixture(true), contains = e.player.classList.contains;
    e.player.active = true;
    if (state === 'unrecognized') e.player.queries.set(toggleSelector, []);
    else if (state === 'disabled') e.button.disabled = true;
    else if (state === 'ambiguous') e.player.queries.set(toggleSelector, [e.button, e.button]);
    else if (state === 'unbound') e.button.click = () => {};
    else e.player.classList.contains = name => name === state || contains(name);
    for (const deltaY of [-120, ...(state === 'unbound' ? [] : [120])]) {
      const ev = e.videoWheel({ deltaY });
      assert.equal(ev.defaultPrevented, false); assert.equal(ev.stopped, false);
      assert.equal(e.rail.scrollLeft, 0); assert.equal(e.clock.jobs.size, 0);
    }
  }
});

test('ad, ended and native fullscreen handoff cancel queued wheel motion before another scroll write', () => {
  for(const state of ['ad-showing','ended-mode','no-fullscreen','no-scrollable']) {
    const e=fixture(true);e.wheel();frame(e);const previous=e.rail.scrollLeft;
    const contains=e.player.classList.contains;
    e.player.classList.contains=name=>state==='no-fullscreen'&&name==='ytp-fullscreen'?false:
      state==='no-scrollable'&&name==='ytp-grid-scrollable'?false:name===state||contains(name);
    frame(e);assert.equal(e.rail.scrollLeft,previous,state);assert.equal(e.clock.jobs.size,0,state);
    const input=e.wheel();assert.equal(input.defaultPrevented,false,state);assert.equal(input.stopped,false,state);
  }
});
test('wheel closing returns focused cards to the native button before its click without scrolling', () => {
  const e=openingFixture(true);e.player.active=true;e.doc.activeElement=e.card;
  let focused=0,options;const click=e.button.click;
  e.button.focus=opts=>{focused++;options=opts;e.doc.activeElement=e.button;e.player.dispatchEvent({type:'focusin'});};
  e.button.click=()=>{assert.equal(e.doc.activeElement,e.button);click();};
  e.videoWheel({deltaY:-120});assert.equal(focused,1);assert.equal(options.preventScroll,true);assert.equal(e.player.active,false);
  assert.equal(e.clock.jobs.size,0);
});
test('opening and closing without focus inside the rail do not move keyboard focus', () => {
  for(const opened of [false,true]) {
    const e=openingFixture(true);e.player.active=opened;e.doc.activeElement=opened?new Element():e.card;
    let focused=0;e.button.focus=()=>focused++;
    e.videoWheel({deltaY:opened?-120:120});e.clock.tick(32);
    assert.equal(focused,0);assert.equal(e.player.active,!opened);
  }
});

test('a failed focus or a changed session leaves the open rail and native input alone', () => {
  for (const mode of ['noop', 'restart', 'zero', 'hidden']) {
    const e = openingFixture(true);
    e.player.active = true;
    e.doc.activeElement = e.card;
    e.button.focus = () => {
      if (mode === 'noop') return;
      e.doc.activeElement = e.button;
      if (mode === 'restart') { e.adapter.clear(); e.adapter.sync(e.state, e.watch); }
      if (mode === 'zero') e.button.rect.width = 0;
      if (mode === 'hidden') e.button.checkVisibility = () => false;
    };
    const event = e.videoWheel({ deltaY: -110 });
    assert.equal(event.defaultPrevented, false); assert.equal(event.stopped, false);
    assert.equal(e.clicks, 0); assert.equal(e.player.active, true);
    assert.equal(e.clock.jobs.size, 0);
  }
});
