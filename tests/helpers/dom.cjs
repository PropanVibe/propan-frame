'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatchEvent(ev) { for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(ev); return true; }
  get listenerCount() { return [...this.listeners.values()].reduce((n, s) => n + s.size, 0); }
}
class Style {
  constructor() { this.values = new Map(); this.writes = 0; }
  setProperty(k, v, p = '') { if (String(v) === '') return this.removeProperty(k); this.values.set(k, [String(v), p]); this.writes++; }
  getPropertyValue(k) { return this.values.get(k)?.[0] || ''; }
  getPropertyPriority(k) { return this.values.get(k)?.[1] || ''; }
  removeProperty(k) { const v = this.getPropertyValue(k); this.values.delete(k); this.writes++; return v; }
}
class Element extends Target {
  constructor(tag = 'div', attrs = {}, rect = {}) {
    super(); this.tagName = tag.toUpperCase(); this.nodeType = 1; this.attrs = new Map(Object.entries(attrs));
    this.style = new Style(); this.isConnected = true; this.children = []; this.parentNode = null; this.queries = new Map(); this.closestMap = new Map();
    this.rect = { width: 1200, height: 800, top: 100, left: 0, ...rect };
  }
  get id() { return this.getAttribute('id') || ''; }
  get parentElement() { return this.parentNode; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  getBoundingClientRect() { const r = this.rect; return { ...r, bottom: r.top + r.height, right: r.left + r.width }; }
  append(...els) { for (const el of els) { this.children.push(el); el.parentNode = this; } }
  contains(el) { return el === this || this.children.some(c => c.contains(el)); }
  closest(s) { if (this.closestMap.has(s)) return this.closestMap.get(s); if (s === '[hidden]') return this.hasAttribute('hidden') ? this : this.parentNode?.closest(s) || null; return null; }
  matches(s) { return s === this.tagName.toLowerCase() || (s === 'ytd-menu-popup-renderer[role="menu"]' && this.tagName === 'YTD-MENU-POPUP-RENDERER' && this.getAttribute('role') === 'menu'); }
  querySelectorAll(s) {
    if (this.queries.has(s)) return this.queries.get(s);
    const result = []; const parts = s.split(',');
    const visit = node => { for (const ch of node.children) { if (parts.some(p => p.startsWith('#') ? ch.id === p.slice(1) : ch.tagName.toLowerCase() === p)) result.push(ch); visit(ch); } }; visit(this); return result;
  }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
class Clock {
  constructor() { this.now = 0; this.next = 1; this.jobs = new Map(); }
  add(fn, delay, frame) { const id = this.next++; this.jobs.set(id, {fn, at: this.now + delay, frame}); return id; }
  frames() { const jobs = [...this.jobs].filter(([,v]) => v.frame); for (const [id,j] of jobs) if (this.jobs.delete(id)) j.fn(); }
  tick(ms) { const end = this.now + ms; let count = 0; while (true) { const entry = [...this.jobs].filter(([,j]) => !j.frame && j.at <= end).sort((a,b)=>a[1].at-b[1].at)[0]; if (!entry) break; if (++count > 200) throw Error('Unbounded timers'); this.now = entry[1].at; this.jobs.delete(entry[0]); entry[1].fn(); } this.now = end; }
}
function environment(url = 'https://www.youtube.com/results?search_query=test') {
  const clock = new Clock(), observers = [];
  class Observer {
    constructor(fn) { this.fn = fn; this.targets = []; observers.push(this); }
    observe(target, options) { this.targets.push({ target, options }); }
    disconnect() { this.targets = []; }
    fire(records = []) { this.fn(records); }
  }
  const win = new Target(), doc = new Element('document');
  doc.location = new URL(url); doc.hidden = false; doc.documentElement = new Element('html'); doc.documentElement.clientWidth = 1440; doc.documentElement.clientHeight = 900; doc.append(doc.documentElement);
  doc.getElementById = id => doc.querySelector('#' + id); doc.activeElement = null;
  Object.assign(win, { document: doc, location: doc.location, innerWidth: 1440, innerHeight: 900, MutationObserver: Observer, ResizeObserver: Observer,
    requestAnimationFrame: fn => clock.add(fn, 0, true), cancelAnimationFrame: id => clock.jobs.delete(id), setTimeout: (fn, ms) => clock.add(fn, ms, false), clearTimeout: id => clock.jobs.delete(id), Event, Element,
    getComputedStyle: el => ({display: el.hasAttribute('hidden') ? 'none' : 'block',visibility:'visible'}) });
  win.window = win; win.globalThis = win; win.URL = URL; win.console = console;
  const context = vm.createContext(win);
  function load(rel) { vm.runInContext(fs.readFileSync(path.join(__dirname, '../../extension', rel), 'utf8'), context, {filename: rel}); return win.PropanYouTube; }
  return {win, doc, clock, observers, load};
}
function page(env, tag = 'ytd-search', attrs = {}) {
  const app = new Element('ytd-app'), pm = new Element('div', {id:'page-manager'}, {width:1200,height:800});
  const root = new Element(tag, attrs); env.doc.documentElement.append(app); app.append(pm); pm.append(root); return {app, pm, root};
}
function watch(env, bad = false) {
  const w = new Element('ytd-watch-flexy', {'video-id':'a', 'is-two-columns_':''});
  const outer = new Element('div', {id:'player-container-outer'}, {width:800,height:450});
  const player = new Element('div', {id:'movie_player'}, {width:bad?700:800,height:450});
  const controls = new Element('div', {}, {width:bad?600:776,height:40});
  w.append(outer); outer.append(player); player.append(controls); player.queries.set('.ytp-chrome-bottom',[controls]); return {w,outer,player,controls};
}
module.exports = {Target, Style, Element, Clock, environment, page, watch};
