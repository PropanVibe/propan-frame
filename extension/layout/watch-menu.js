/* Let the confirmed Watch action menu refit natively after metadata reflow. */
(function (root) {
  'use strict';
  const selector = 'ytd-watch-metadata #actions ytd-menu-renderer > #button-shape button';

  function createWatchMenu(win, doc) {
    let session = null;
    let listening = false;
    const listeners = [];
    function listen(target, type, fn, options) {
      target.addEventListener(type, fn, options);
      listeners.push(() => target.removeEventListener(type, fn, options));
    }
    function end(s) {
      if (!s || session !== s) return;
      session = null;
      s.observer.disconnect();
      s.parentObserver.disconnect();
      s.resizeObserver?.disconnect();
      win.clearTimeout(s.timer);
      if (s.frame) win.cancelAnimationFrame(s.frame);
      win.removeEventListener('resize', s.onResize);
      win.removeEventListener('scroll', s.schedule, true);
    }
    function candidates(s) {
      return [...s.root.querySelectorAll('tp-yt-iron-dropdown')].filter(d =>
        d.querySelector('ytd-menu-popup-renderer[role="menu"]') && !d.closest('[hidden]') &&
        win.getComputedStyle(d).display !== 'none' && d.getBoundingClientRect().height > 0);
    }
    function update(s) {
      if (session !== s) return;
      if (doc.hidden || win.location.href !== s.url || !s.root.isConnected || !s.anchor.isConnected ||
          s.anchor.closest(selector) !== s.anchor || s.anchor.closest('ytd-menu-renderer') !== s.owner ||
          s.anchor.closest('ytd-watch-metadata') !== s.metadata) return end(s);
      const visible = candidates(s);
      if (visible.length > 1 || (s.dropdown && (visible[0] !== s.dropdown ||
          s.dropdown.querySelector('ytd-menu-popup-renderer[role="menu"]') !== s.menu))) return end(s);
      if (!s.dropdown) {
        // YouTube emits yt-popup-opened on the popup and on its originating
        // ytd-menu-renderer. Require both DOM targets plus native popup focus.
        // A sole generic popup in the shared container does not establish ownership.
        if (!s.confirmed || !s.openedMenu || visible.length !== 1 ||
            visible[0].querySelector('ytd-menu-popup-renderer[role="menu"]') !== s.openedMenu ||
            !s.openedMenu.contains(doc.activeElement)) return;
        s.dropdown = visible[0];
        s.menu = s.openedMenu;
        s.rect = s.anchor.getBoundingClientRect();
        if (win.ResizeObserver) {
          // Native window fitting can precede the responsive column reflow.
          // Observe only this menu's metadata, for the lifetime of its popup.
          s.resizeObserver = new win.ResizeObserver(() => update(s));
          s.resizeObserver.observe(s.metadata);
        }
        win.clearTimeout(s.timer);
      }
      const a = s.anchor.getBoundingClientRect();
      if (!a.width || !a.height || a.bottom < 0 || a.top > win.innerHeight) return end(s);
      if (['top', 'left', 'width', 'height'].some(key => a[key] !== s.rect[key])) {
        s.rect = a;
        // The same event used by Polymer's resizable behavior. YouTube retains
        // side selection, collision fitting, constrained scrolling and focus.
        s.dropdown.dispatchEvent(new win.Event('iron-resize'));
      }
    }
    function onClick(event) {
      const anchor = event.target instanceof win.Element && event.target.closest(selector);
      if (!anchor || win.location.pathname !== '/watch') {
        if (session && !(session.dropdown && session.dropdown.contains(event.target))) end(session);
        return;
      }
      if (session) end(session);
      const popupRoot = doc.querySelector('ytd-popup-container');
      const owner = anchor.closest('ytd-menu-renderer');
      const metadata = anchor.closest('ytd-watch-metadata');
      if (!popupRoot || !owner || !metadata) return;
      const s = { anchor, owner, metadata, root: popupRoot, url: win.location.href, dropdown: null, frame: 0 };
      if (candidates(s).length) return;
      session = s;
      s.schedule = () => { if (!s.frame) s.frame = win.requestAnimationFrame(() => { s.frame = 0; update(s); }); };
      s.onResize = s.schedule;
      s.observer = new win.MutationObserver(() => update(s));
      s.observer.observe(popupRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
      // Follow direct links up to Document, including removal of ytd-app.
      // Ignore sibling churn without measuring the menu or scanning subtrees.
      let branch;
      function observeParents() {
        branch = new WeakSet();
        for (let node = popupRoot; node.parentNode; node = node.parentNode) {
          branch.add(node);
          s.parentObserver.observe(node.parentNode, { childList: true });
        }
      }
      s.parentObserver = new win.MutationObserver(records => {
        if (session !== s || !records.some(r => Array.prototype.some.call(r.removedNodes, node => branch.has(node)))) return;
        if (!popupRoot.isConnected || doc.querySelector('ytd-popup-container') !== popupRoot) return end(s);
        // A whole wrapper can move synchronously while the same popup stays open.
        s.parentObserver.disconnect();
        observeParents();
        update(s);
      });
      observeParents();
      s.timer = win.setTimeout(() => end(s), 1500);
      win.addEventListener('resize', s.onResize);
      win.addEventListener('scroll', s.schedule, true);
    }
    function onPopup(event) {
      const s = session;
      if (!s) return;
      if (event.target === s.owner) s.confirmed = true;
      else if (event.target instanceof win.Element && event.target.matches('ytd-menu-popup-renderer[role="menu"]') &&
               s.root.contains(event.target)) {
        if (s.openedMenu && s.openedMenu !== event.target) return end(s);
        s.openedMenu = event.target;
      } else return end(s);
      update(s);
    }
    function start() {
      if (listening) return;
      listening = true;
      listen(doc, 'click', onClick, true);
      listen(doc, 'yt-popup-opened', onPopup, true);
      listen(doc, 'iron-overlay-closed', e => { if (session && e.target === session.dropdown) end(session); }, true);
      listen(doc, 'keydown', e => { if (e.key === 'Escape') end(session); }, true);
      listen(doc, 'focusin', e => {
        if (session?.dropdown && !session.dropdown.contains(e.target) && !session.anchor.contains(e.target)) end(session);
      }, true);
      listen(doc, 'visibilitychange', () => { if (doc.hidden) end(session); });
      listen(win, 'yt-navigate-start', () => end(session));
      listen(win, 'pagehide', () => end(session));
    }
    function stop() {
      end(session);
      for (const remove of listeners.splice(0)) remove();
      listening = false;
    }
    return { start, stop, document: doc };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createWatchMenu };
  root.PropanYouTube = root.PropanYouTube || {};
  if (root.document) {
    const current = root.PropanYouTube.watchMenu;
    if (current?.document !== root.document || typeof current.start !== 'function' || typeof current.stop !== 'function') {
      if (typeof current?.stop === 'function') current.stop();
      root.PropanYouTube.watchMenu = createWatchMenu(root, root.document);
    }
    if (!root.__propanYoutubeController || root.__propanYoutubeController.getDiagnostics().started) {
      root.PropanYouTube.watchMenu.start();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
