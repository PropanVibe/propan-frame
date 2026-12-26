(function (root) {
  'use strict';

  const FALLBACK_DELAY_MS = 100;
  const DISCOVERY_TIMEOUT_MS = 10000;
  const HYDRATION_RETRY_MS = 320;
  const ROOT_TAGS = new Set(['YTD-WATCH-FLEXY', 'YTD-BROWSE', 'YTD-SEARCH', 'YTD-SHORTS']);
  const APP_ATTRS = ['guide-persistent-and-visible', 'mini-guide-visible', 'is-watch-page'];
  const PAGE_ROOT_ATTRS = [
    'hidden',
    'page-subtype',
    'theater',
    'fullscreen',
    'is-two-columns_',
    'video-id',
    'anchored-panel-active',
    'i-max-theater-mode',
    'style'
  ];
  const SIDEBAR_ATTRS = ['opened', 'persistent', 'hidden', 'active'];
  const ROOT_HTML_ATTRS = [
    'style',
    'data-propan-active',
    'data-propan-page',
    'data-propan-profile',
    'data-propan-sidebar',
    'data-propan-watch-mode',
    'data-propan-shorts-layout'
  ];

  function createLifecycle({ win, doc, pageState, geometry, playerSync, fullscreenRail }) {
    let started = false;
    let syncCount = 0;
    let writeCount = 0;
    let skippedWriteCount = 0;
    let lastUrl = '';
    let lastVh = -1;
    let lastWatchMode = null;
    let activeWatch = null;
    let generation = 0;
    let syncToken = 0;
    let errorCount = 0;
    let lastError = null;
    let observerCallbackCount = 0;
    let mutationRecordCount = 0;

    let pending = null;
    let pendingReasons = new Set();
    let hydrationTimer = null;
    let discoveryTimer = null;
    let discoverySelector = null;
    let postLayoutRaf = null;
    let postLayoutToken = 0;
    let dirtyWhileHidden = false;
    let forceVerifyRoot = true;
    let rootsDirty = true;

    let committedKind = null;
    let owners = [];
    let contentObserver = null;
    let observedOwner = null;
    let observedPath = [];
    let html = null;
    let appEl = null;
    let pm = null;
    let pmParent = null;
    let cachedArea = null;
    let cachedAreaSidebar = null;
    let cachedAreaFromRo = false;
    let lastRoWidth = -1;

    let discoveryObserver = null;
    let pmParentObserver = null;
    let appObserver = null;
    let pageChildrenObserver = null;
    let wrapperObserver = null;
    let observedWrappers = new Set();
    let activeRootsObserver = null;
    let resizeObserver = null;
    let rootObserver = null;
    let observedRootEls = new Set();
    let unsubscribers = [];

    const MO = win && win.MutationObserver;
    const RO = win && win.ResizeObserver;

    function listen(target, type, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, handler, options);
      unsubscribers.push(() => {
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(type, handler, options);
        }
      });
    }

    function cancelPending(op) {
      if (!op) return;
      if (op.rafId !== null && win.cancelAnimationFrame) win.cancelAnimationFrame(op.rafId);
      if (op.timerId !== null && win.clearTimeout) win.clearTimeout(op.timerId);
    }

    function cancelHydrationTimer() {
      if (hydrationTimer !== null && win.clearTimeout) {
        win.clearTimeout(hydrationTimer);
        hydrationTimer = null;
      }
    }

    function cancelPostLayoutRaf() {
      postLayoutToken += 1;
      if (postLayoutRaf !== null && win.cancelAnimationFrame) {
        win.cancelAnimationFrame(postLayoutRaf);
        postLayoutRaf = null;
      }
    }

    function cancelPlayerWork() {
      cancelPostLayoutRaf();
      if (playerSync && typeof playerSync.cancel === 'function') playerSync.cancel();
    }

    function onFullscreenActivation(event) {
      // Native fullscreen requests precede fullscreenchange. An already due
      // ordinary recovery timer must not resize the player in that interval.
      if (doc.hidden || doc.fullscreenElement || lastWatchMode !== 'standard' ||
          !activeWatch?.isConnected || activeWatch.closest('[hidden]') || event.defaultPrevented) return;
      const target = event.target, player = activeWatch.querySelector('#movie_player');
      if (!(target instanceof win.Element) || !player?.isConnected) return;
      const editable = target.isContentEditable || target.closest('input,textarea,select');
      if (editable) return;
      let requested = false;
      if (event.type === 'keydown') {
        requested = event.key?.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey;
      } else if (player.contains(target)) {
        requested = event.type === 'click'
          ? Boolean(target.closest('.ytp-fullscreen-button'))
          : !target.closest('button,a,[role="slider"],.ytp-chrome-top,.ytp-chrome-bottom,.ytp-settings-menu');
      }
      if (!requested) return;
      cancelPlayerWork();
      // Reuse the next layout check, including the rejected-request path.
      // No independent fullscreen state or timeout is needed.
      scheduleSync('player');
    }

    function stopDiscovery() {
      if (discoveryTimer !== null && win && win.clearTimeout) {
        win.clearTimeout(discoveryTimer);
        discoveryTimer = null;
      }
      if (discoveryObserver) {
        discoveryObserver.disconnect();
        discoveryObserver = null;
      }
      discoverySelector = null;
    }

    function hasRelevantChild(container) {
      if (!container) return false;
      const ch = container.children;
      if (ch && ch.length) {
        for (let i = 0; i < ch.length; i += 1) {
          const el = ch[i];
          const tag = el.tagName ? el.tagName.toUpperCase() : '';
          if (ROOT_TAGS.has(tag) || el.id === 'home-container-skeleton') return true;
        }
      }
      if (typeof container.querySelector === 'function') {
        return Boolean(container.querySelector('ytd-watch-flexy,ytd-browse,ytd-search,ytd-shorts,#home-container-skeleton'));
      }
      return false;
    }

    function startDiscovery(targetSelector, timeoutMs) {
      if (!MO || !doc) return;
      stopDiscovery();
      const targetRoot = (pm && pm.isConnected) ? pm : (doc.documentElement || doc);
      if (!targetRoot) return;
      const limitMs = timeoutMs || DISCOVERY_TIMEOUT_MS;
      discoverySelector = targetSelector || null;

      const obs = new MO((records) => {
        if (!started || obs !== discoveryObserver) return;
        observerCallbackCount += 1;
        mutationRecordCount += records ? records.length : 0;
        const nextPm = typeof doc.getElementById === 'function' ? doc.getElementById('page-manager') : null;
        if (targetSelector) {
          const scope = (nextPm && nextPm.isConnected) ? nextPm : doc;
          const foundActive = typeof pageState.findActiveElement === 'function'
            ? pageState.findActiveElement(scope, targetSelector)
            : (typeof scope.querySelector === 'function' ? scope.querySelector(targetSelector) : null);
          if (foundActive) {
            stopDiscovery();
            rootsDirty = true;
            scheduleSync('root-change');
          }
          return;
        }
        // Once #page-manager itself mounts, disconnect global discovery immediately;
        // pageChildrenObserver (shallow childList) takes over for #page-manager children.
        if (nextPm && nextPm.isConnected) {
          stopDiscovery();
          rootsDirty = true;
          scheduleSync('root-change');
        }
      });
      discoveryObserver = obs;

      obs.observe(targetRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      if (win && win.setTimeout) {
        discoveryTimer = win.setTimeout(() => {
          if (obs === discoveryObserver) {
            stopDiscovery();
          }
        }, limitMs);
      }
    }

    function collectObservedTargets() {
      const targets = [];
      if (pm && pm.children && pm.children.length) {
        for (let i = 0; i < pm.children.length; i += 1) {
          const child = pm.children[i];
          const tag = child.tagName ? child.tagName.toUpperCase() : '';
          if (ROOT_TAGS.has(tag) || child.id === 'home-container-skeleton') {
            targets.push({ el: child, attrs: PAGE_ROOT_ATTRS });
          }
        }
        if (typeof pm.querySelectorAll === 'function') {
          const nested = pm.querySelectorAll('ytd-watch-flexy,ytd-browse,ytd-search,ytd-shorts,#home-container-skeleton');
          for (let i = 0; i < nested.length; i += 1) {
            if (!targets.some(item => item.el === nested[i])) {
              targets.push({ el: nested[i], attrs: PAGE_ROOT_ATTRS });
            }
          }
        }
      } else if (!pm && typeof doc.querySelectorAll === 'function') {
        const found = doc.querySelectorAll('ytd-watch-flexy,ytd-browse,ytd-search,ytd-shorts,#home-container-skeleton');
        for (let i = 0; i < found.length; i += 1) {
          targets.push({ el: found[i], attrs: PAGE_ROOT_ATTRS });
        }
      }

      if (typeof doc.querySelector === 'function') {
        const guide = doc.querySelector('tp-yt-app-drawer#guide');
        if (guide) targets.push({ el: guide, attrs: SIDEBAR_ATTRS });
        const miniGuide = doc.querySelector('ytd-mini-guide-renderer');
        if (miniGuide) targets.push({ el: miniGuide, attrs: SIDEBAR_ATTRS });
        const miniPlayer = doc.querySelector('ytd-miniplayer');
        if (miniPlayer) targets.push({ el: miniPlayer, attrs: SIDEBAR_ATTRS });
      }
      return targets;
    }

    function belongsToManager(el) {
      return el.isConnected && (!pm || pm.contains(el));
    }

    // Layout is suspended in a hidden tab. Release lost owners without
    // measuring the page or waiting for a foreground frame.
    function releaseHiddenRoots() {
      attachObservers();
      // Keep the current handoff context until the next visible sync.
      const retained = owners.filter(owner => {
        if (belongsToManager(owner.el)) return true;
        if (owner === observedOwner) observeHandoff(null);
        if (owner.el === activeWatch) activeWatch = null;
        geometry.releaseScope(owner.el);
        return false;
      });
      owners.splice(0, owners.length, ...retained);
    }

    function removedRootPath(records) {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (observedRootEls.has(node) || observedWrappers.has(node)) return true;
        }
      }
      return false;
    }

    function onRootChildren(records) {
      observerCallbackCount += 1;
      mutationRecordCount += records.length;
      rootsDirty = true;
      if (doc.hidden && removedRootPath(records)) releaseHiddenRoots();
      if (owners[0] && !belongsToManager(owners[0].el)) syncHandoff();
      else scheduleSync('root-change');
    }

    function syncWrapperObserver(targets) {
      // A move can change the path to the manager without changing the roots.
      const wrappers = new Set();
      if (pm) {
        for (const { el, attrs } of targets) {
          if (attrs !== PAGE_ROOT_ATTRS) continue;
          for (let node = el.parentElement; node && node !== pm && !wrappers.has(node); node = node.parentElement) {
            wrappers.add(node);
          }
        }
      }
      if (wrappers.size === observedWrappers.size && [...wrappers].every(el => observedWrappers.has(el))) return;
      wrapperObserver?.disconnect();
      wrapperObserver = null;
      observedWrappers = wrappers;
      if (!wrappers.size) return;
      const obs = new MO(records => {
        if (!started || obs !== wrapperObserver || !removedRootPath(records)) return;
        onRootChildren(records);
      });
      wrapperObserver = obs;
      for (const node of wrappers) obs.observe(node, { childList: true });
    }

    function syncActiveRootObservers() {
      if (!MO) return;
      const targets = collectObservedTargets();
      syncWrapperObserver(targets);
      let changed = targets.length !== observedRootEls.size;
      if (!changed) {
        for (let i = 0; i < targets.length; i += 1) {
          if (!observedRootEls.has(targets[i].el)) {
            changed = true;
            break;
          }
        }
      }
      if (!changed && activeRootsObserver) {
        rootsDirty = false;
        return;
      }

      if (activeRootsObserver) {
        activeRootsObserver.disconnect();
        activeRootsObserver = null;
      }
      observedRootEls = new Set();

      if (targets.length > 0) {
        const obs = new MO((records) => {
          if (!started || obs !== activeRootsObserver) return;
          let relevant = false;
          let handoff = false;
          let hasSidebarAttr = false;
          let hasStyleTamper = false;
          let nonIgnoredCount = 0;
          for (let i = 0; i < records.length; i += 1) {
            const rec = records[i];
            const attr = rec.attributeName;
            if ((attr === 'hidden' || attr === 'page-subtype') &&
                (rec.target.tagName === 'YTD-BROWSE' || rec.target.tagName === 'YTD-SEARCH')) {
              handoff = true;
            }
            if (attr === 'fullscreen' || attr === 'theater') cancelPlayerWork();
            if (attr === 'style') {
              if (typeof geometry.matchesAppliedScoped === 'function' && geometry.matchesAppliedScoped(rec.target)) {
                continue;
              }
              hasStyleTamper = true;
              relevant = true;
              nonIgnoredCount += 1;
              continue;
            }
            nonIgnoredCount += 1;
            if (attr === 'opened' || attr === 'persistent') {
              hasSidebarAttr = true;
              relevant = true;
              break;
            }
            if (attr === 'hidden' || !rec.target || !rec.target.hasAttribute || !rec.target.hasAttribute('hidden')) {
              relevant = true;
            }
          }
          if (!relevant) return;
          observerCallbackCount += 1;
          mutationRecordCount += nonIgnoredCount || (records ? records.length : 0);
          if (hasSidebarAttr) {
            cachedArea = null;
            cachedAreaFromRo = false;
          }
          if (hasStyleTamper) {
            forceVerifyRoot = true;
            scheduleSync('root-recovery');
            return;
          }
          if (handoff) syncHandoff();
          else scheduleSync(hasSidebarAttr ? 'sidebar' : 'root-attr');
        });
        activeRootsObserver = obs;
        for (let i = 0; i < targets.length; i += 1) {
          const item = targets[i];
          if (typeof item.el.addEventListener === 'function' || item.el.nodeType === 1 || typeof item.el.getAttribute === 'function') {
            try {
              obs.observe(item.el, { attributes: true, attributeFilter: item.attrs });
              observedRootEls.add(item.el);
            } catch (_) {
              // Ignore mock elements that are not real Nodes in unit tests.
            }
          }
        }
      }
      rootsDirty = false;
    }

    function attachObservers() {
      const nextHtml = doc.documentElement;
      if (html !== nextHtml) {
        if (rootObserver) rootObserver.disconnect();
        html = nextHtml;
        forceVerifyRoot = true;
        if (html && MO) {
          const obs = new MO((records) => {
            if (!started || obs !== rootObserver) return;
            if (typeof geometry.matchesAppliedRoot === 'function' && geometry.matchesAppliedRoot(html)) {
              return;
            }
            observerCallbackCount += 1;
            mutationRecordCount += records ? records.length : 0;
            forceVerifyRoot = true;
            scheduleSync('root-recovery');
          });
          rootObserver = obs;
          try {
            obs.observe(html, { attributes: true, attributeFilter: ROOT_HTML_ATTRS });
          } catch (_) {
            rootObserver = null;
          }
        }
      }

      const nextApp = typeof doc.querySelector === 'function' ? doc.querySelector('ytd-app') : null;
      if (nextApp !== appEl) {
        if (appObserver) appObserver.disconnect();
        appEl = nextApp;
        if (appEl && MO) {
          const obs = new MO((records) => {
            if (!started || obs !== appObserver) return;
            observerCallbackCount += 1;
            mutationRecordCount += records ? records.length : 0;
            cachedArea = null;
            cachedAreaFromRo = false;
            scheduleSync('sidebar');
          });
          appObserver = obs;
          try {
            obs.observe(appEl, { attributes: true, attributeFilter: APP_ATTRS });
          } catch (_) {
            appObserver = null;
          }
        }
      }

      const nextPm = typeof doc.getElementById === 'function' ? doc.getElementById('page-manager') : null;
      const nextParent = nextPm && nextPm.parentNode ? nextPm.parentNode : null;

      if (nextPm !== pm) {
        stopDiscovery();
        if (resizeObserver) resizeObserver.disconnect();
        if (pageChildrenObserver) pageChildrenObserver.disconnect();
        resizeObserver = null;
        pageChildrenObserver = null;
        pm = nextPm;
        cachedArea = null;
        cachedAreaFromRo = false;
        lastRoWidth = -1;
        rootsDirty = true;

        if (pm && RO) {
          const observed = pm;
          const ro = new RO((entries) => {
            if (!started || pm !== observed || ro !== resizeObserver) return;
            const entry = entries && entries[0];
            const width = entry && entry.contentRect ? entry.contentRect.width : observed.getBoundingClientRect().width;
            if (lastRoWidth < 0) {
              lastRoWidth = width;
              if (cachedArea && Math.abs(width - cachedArea.width) < 0.25) {
                return;
              }
            } else if (Math.abs(width - lastRoWidth) < 0.25) {
              return;
            }
            observerCallbackCount += 1;
            lastRoWidth = width;
            if (committedKind !== 'playlist' && width > 50) {
              cachedArea = { width: Math.round(width * 100) / 100, left: cachedArea ? cachedArea.left : 0 };
              cachedAreaFromRo = true;
            } else {
              cachedArea = null;
              cachedAreaFromRo = false;
            }
            scheduleSync('viewport');
          });
          resizeObserver = ro;
          try {
            ro.observe(pm);
          } catch (_) {
            resizeObserver = null;
          }
        }

        if (pm && MO) {
          const obs = new MO((records) => {
            if (!started || obs !== pageChildrenObserver) return;
            onRootChildren(records);
          });
          pageChildrenObserver = obs;
          try {
            obs.observe(pm, { childList: true });
          } catch (_) {
            pageChildrenObserver = null;
          }
        }
      }

      if (nextParent !== pmParent) {
        if (pmParentObserver) pmParentObserver.disconnect();
        pmParentObserver = null;
        pmParent = nextParent;
        if (pmParent && MO) {
          const obs = new MO((records) => {
            if (!started || obs !== pmParentObserver) return;
            observerCallbackCount += 1;
            mutationRecordCount += records ? records.length : 0;
            const curPm = typeof doc.getElementById === 'function' ? doc.getElementById('page-manager') : null;
            if (curPm !== pm) {
              cachedArea = null;
              cachedAreaFromRo = false;
              rootsDirty = true;
              if (doc.hidden) releaseHiddenRoots();
              scheduleSync('root-change');
            }
          });
          pmParentObserver = obs;
          try {
            obs.observe(pmParent, { childList: true });
          } catch (_) {
            pmParentObserver = null;
          }
        }
      }

      if (!pm && !discoveryObserver && MO) {
        startDiscovery(null, DISCOVERY_TIMEOUT_MS);
      }

      if (rootsDirty) {
        syncActiveRootObservers();
      }
    }

    function executePending(token) {
      if (!started || !pending || pending.token !== token) return;
      const op = pending;
      pending = null;
      cancelPending(op);
      if (doc && doc.hidden === true) {
        dirtyWhileHidden = true;
        return;
      }
      const reasons = pendingReasons;
      pendingReasons = new Set();
      try {
        executeSync(reasons);
      } catch (err) {
        errorCount += 1;
        lastError = err && err.message ? err.message : String(err);
      }
    }

    // Coalesced scheduler: 1 rAF + 100ms fallback timer.
    // Skips background execution when doc.hidden === true and resumes on visibilitychange.
    function scheduleSync(reason) {
      if (!started) return;
      if (reason) pendingReasons.add(reason);
      if (doc && doc.hidden === true) {
        dirtyWhileHidden = true;
        return;
      }
      if (pending !== null) return;
      if (!win || !win.requestAnimationFrame) {
        const reasons = pendingReasons;
        pendingReasons = new Set();
        try {
          executeSync(reasons);
        } catch (err) {
          errorCount += 1;
          lastError = err && err.message ? err.message : String(err);
        }
        return;
      }
      syncToken += 1;
      const token = syncToken;
      const op = { token, rafId: null, timerId: null };
      pending = op;
      op.rafId = win.requestAnimationFrame(() => executePending(token));
      if (pending === op && win.setTimeout) {
        op.timerId = win.setTimeout(() => executePending(token), FALLBACK_DELAY_MS);
      }
    }

    function onNavigationSignal(kind) {
      if (kind === 'start') {
        fullscreenRail?.clear();
        cancelPlayerWork();
      }
      const url = win && win.location ? win.location.href : (doc && doc.location ? doc.location.href : '');
      const urlChanged = Boolean(url && url !== lastUrl);
      if (urlChanged || !pm || !hasRelevantChild(pm)) {
        if (urlChanged) generation += 1;
        rootsDirty = true;
        scheduleSync('navigation');
        return;
      }
      // For finish/data-updated when URL hasn't changed and page is already committed,
      // only resync if pending navigation hasn't settled to requested page kind yet.
      if (kind === 'start' || !committedKind) {
        rootsDirty = true;
        scheduleSync('navigation');
        return;
      }
      const requested = pageState.detectPageKind(url, doc);
      // A reused fullscreen Watch can finish hydrating its native suggestions
      // after the URL/root has already committed. Reuse the existing signals.
      if (kind === 'finish' && doc.fullscreenElement && requested === 'watch') {
        scheduleSync('player');
        return;
      }
      if (requested !== committedKind) {
        rootsDirty = true;
        scheduleSync('navigation');
      } else if (owners.some(owner => !geometry.matchesAppliedOwner(owner.el))) {
        // Repair at the native checkpoint, without observing our own writes.
        scheduleSync('root-attr');
      }
    }

    function schedulePostLayoutPlayerSync(docRef, state, metrics, watchEl, didWrite) {
      if (!playerSync) return;
      if (typeof playerSync.scheduleCheck === 'function') {
        playerSync.scheduleCheck(docRef, state, metrics, watchEl, { didWrite });
        return;
      }
      if (typeof playerSync === 'function') {
        cancelPostLayoutRaf();
        const token = postLayoutToken;
        const syncVersion = syncToken;
        if (win && win.requestAnimationFrame) {
          postLayoutRaf = win.requestAnimationFrame(() => {
            if (!started || token !== postLayoutToken || syncVersion !== syncToken || docRef.hidden) return;
            postLayoutRaf = null;
            try {
              playerSync(docRef, state, metrics, watchEl);
            } catch (err) {
              errorCount += 1;
              lastError = err && err.message ? err.message : String(err);
            }
          });
        } else {
          playerSync(docRef, state, metrics, watchEl);
        }
      }
    }

    // YouTube can swap roots inside a frame callback. Flush the existing
    // coalesced operation in the mutation checkpoint before that frame paints.
    function syncHandoff() {
      scheduleSync('root-change');
      if (pending) executePending(pending.token);
    }

    // Only while a reused Browse page is waiting for content. Observe the
    // direct ancestors of the retained item, never the whole feed/subtree.
    function observeHandoff(owner) {
      if (!owner && !observedOwner) return;
      // A retained item or any of its wrappers can move between deliveries.
      const path = [];
      if (owner && MO) {
        const start = owner.content && owner.el.contains(owner.content) ? owner.content : owner.el;
        for (let node = start; node; node = node.parentElement) {
          path.push(node);
          if (node === owner.el) break;
        }
      }
      if (owner === observedOwner && path.length === observedPath.length &&
          path.every((node, i) => node === observedPath[i])) return;

      observedPath = path;
      contentObserver?.disconnect();
      contentObserver = null;
      observedOwner = owner;
      if (!owner || !MO) return;
      const obs = new MO(records => {
        if (!started || contentObserver !== obs) return;
        observerCallbackCount += 1;
        mutationRecordCount += records.length;
        syncHandoff();
      });
      contentObserver = obs;
      for (const node of path) {
        // activeRootsObserver already watches hidden on the Browse root.
        obs.observe(node, node === owner.el ? { childList: true } :
          { childList: true, attributes: true, attributeFilter: ['hidden'] });
      }
    }

    function executeSync(reasons) {
      const reasonSet = reasons || new Set();
      if (
        reasonSet.has('sidebar') ||
        reasonSet.has('visibility') ||
        reasonSet.has('root-change') ||
        reasonSet.has('manual') ||
        (reasonSet.has('viewport') && !cachedAreaFromRo)
      ) {
        cachedArea = null;
      }
      cachedAreaFromRo = false;
      if (reasonSet.has('root-recovery') || reasonSet.has('manual')) {
        forceVerifyRoot = true;
      }

      if (started) attachObservers();

      // 1. Read Phase
      const url = win && win.location ? win.location.href : (doc && doc.location ? doc.location.href : '');
      const urlChanged = Boolean(lastUrl && lastUrl !== url);
      if (urlChanged) {
        generation += 1;
        rootsDirty = true;
      }
      lastUrl = url;

      const requestedKind = pageState.detectPageKind(url, doc);
      const previous = owners[0];
      owners = pageState.resolvePageOwners(requestedKind, owners, doc, url);
      // A root first found during a non-navigation sync also needs a removal path.
      if (started && MO && pm && owners.some(owner => !observedRootEls.has(owner.el))) {
        syncActiveRootObservers();
      }
      const pageKind = owners[0]?.kind || requestedKind;
      const pageRoot = owners[0]?.el || null;
      committedKind = pageKind;
      const waitingBrowse = pageKind !== requestedKind && pageRoot?.tagName === 'YTD-BROWSE'
        && pageState.pageRootSelector(requestedKind) === 'ytd-browse';
      // Gaming can replace the item without another subtype or URL signal.
      const waitingNative = requestedKind === 'unsupported' && pageRoot !== null;
      const subtype = pageRoot?.getAttribute('page-subtype');
      const waitingItem = waitingNative || (waitingBrowse && (!subtype || subtype !== owners[0].subtype));
      observeHandoff(started && waitingItem ? owners[0] : null);

      const sidebarState = pageState.detectSidebarState(doc);
      if (sidebarState !== cachedAreaSidebar) {
        cachedArea = null;
      }

      const watchEl = pageKind === 'watch' ? pageRoot : null;

      const hasWrapperWithoutDirectRoot = Boolean(pm && !pageRoot && pm.children && pm.children.length > 0);
      const needsRootDiscovery =
        requestedKind !== 'unsupported' &&
        ((pageKind !== requestedKind && !waitingBrowse && owners.length < 2) || hasWrapperWithoutDirectRoot);

      if (needsRootDiscovery && started) {
        const targetSelector = typeof pageState.pageRootSelector === 'function' ? pageState.pageRootSelector(requestedKind) : null;
        if (targetSelector && (!discoveryObserver || discoverySelector !== targetSelector)) {
          startDiscovery(targetSelector, 2500);
        }
        // A hydration retry may check an unresolved root once. Only a new
        // external signal may schedule another check.
        if (!hydrationTimer && !reasonSet.has('hydration-retry') && win && win.setTimeout) {
          const navGen = generation;
          hydrationTimer = win.setTimeout(() => {
            hydrationTimer = null;
            if (!started || generation !== navGen) return;
            if (doc && doc.hidden === true) {
              dirtyWhileHidden = true;
              return;
            }
            rootsDirty = true;
            scheduleSync('hydration-retry');
          }, HYDRATION_RETRY_MS);
        }
      } else {
        cancelHydrationTimer();
        if (discoveryObserver && pm && (pageRoot || hasRelevantChild(pm))) {
          stopDiscovery();
        }
      }

      const watchMode = pageKind === 'watch'
        ? pageState.detectWatchMode(doc, url, watchEl)
        : (pageKind === 'shorts' && doc.fullscreenElement ? 'fullscreen' : 'none');
      lastWatchMode = watchMode;
      activeWatch = watchEl;

      // ResizeObserver supplies a content width, not a viewport inset. Even
      // an overlapping Channel needs both values from the same manager rect.
      const needsPosition = pageKind === 'playlist' || owners.some(owner => owner.kind === 'channel');
      const area = geometry.measureAvailableArea(doc, win, needsPosition ? null : cachedArea);
      if (area && area.width > 50) {
        cachedArea = area;
        cachedAreaSidebar = sidebarState;
        if (lastRoWidth < 0) lastRoWidth = area.width;
      }

      const vh = (win && Number.isFinite(win.innerHeight) && win.innerHeight > 0)
        ? win.innerHeight
        : (doc.documentElement ? doc.documentElement.clientHeight || 0 : 0);
      lastVh = vh;

      const state = {
        url,
        pageKind,
        watchMode,
        sidebarState,
        availableWidth: area.width,
        availableLeft: area.left,
        availableHeight: vh,
        pageRoot,
        overlapping: owners.slice(1)
      };

      // 2. Compute -> 3. Diff -> 4. Write
      let verify = forceVerifyRoot;
      forceVerifyRoot = false;
      if (!verify) {
        if (html && typeof geometry.matchesAppliedRoot === 'function' && !geometry.matchesAppliedRoot(html)) {
          verify = true;
        } else if (pageRoot && typeof geometry.matchesAppliedScoped === 'function' && !geometry.matchesAppliedScoped(pageRoot)) {
          verify = true;
        }
      }
      const applied = geometry.applyGeometry(doc, state, { verify, scopedTarget: pageRoot });
      if (started) fullscreenRail?.sync(state, watchEl);
      // Cached Channel tabs may still have an overflow button measured while
      // hidden. Ask the native strip to refit once after the frame is applied.
      if (started && applied?.active && pageKind === 'channel' && pageRoot &&
          (previous?.el !== pageRoot || previous.kind !== pageKind)) {
        const tabs = pageRoot.querySelector('ytd-tabbed-page-header tp-yt-paper-tabs#tabs[scrollable]');
        tabs?.dispatchEvent(new win.Event('iron-resize'));
      }

      syncCount += 1;
      if (applied && applied.didWrite) {
        writeCount += 1;
      } else {
        skippedWriteCount += 1;
      }

      // 5. Post-layout player check
      if (started && playerSync && applied && pageKind === requestedKind) {
        schedulePostLayoutPlayerSync(doc, state, applied.metrics, watchEl, applied.didWrite || reasonSet.has('player') || reasonSet.has('visibility'));
      }
    }

    function runSync() {
      forceVerifyRoot = true;
      cachedArea = null;
      cachedAreaFromRo = false;
      rootsDirty = true;
      try {
        executeSync(new Set(['manual']));
      } catch (err) {
        errorCount += 1;
        lastError = err && err.message ? err.message : String(err);
      }
    }

    // Native Tab scrolling can leave just a sliver of a Shorts link visible.
    function revealSearchFocus({ target }) {
      if (committedKind !== 'search' || doc.hidden || !target.matches?.(':focus-visible')) return;
      const row = target.closest('grid-shelf-view-model .ytGridShelfViewModelGridShelfRow');
      if (!row || row === target || row.closest('ytd-search') !== owners[0]?.el ||
          !row.closest('html[data-propan-active="true"] ytd-search:not([hidden])') ||
          !row.matches(':has(> .ytGridShelfViewModelGridShelfItem :is(a[href^="/shorts/"],ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2,shorts-lockup-view-model), > :is(ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2,shorts-lockup-view-model))')) return;

      const box = target.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      const left = Math.max(0, bounds.left + row.clientLeft);
      const right = Math.min(doc.documentElement.clientWidth, bounds.left + row.clientLeft + row.clientWidth);
      if (!box.width || box.width > right - left) return;
      const margin = Math.min(3, (right - left - box.width) / 2);
      const delta = Math.min(0, box.left - left - margin) || Math.max(0, box.right - right + margin);
      if (delta) row.scrollBy({ left: delta, behavior: 'instant' });
    }

    function start() {
      if (started) return;
      started = true;
      win.PropanYouTube?.watchMenu?.start();
      dirtyWhileHidden = false;
      forceVerifyRoot = true;

      listen(doc, 'focusin', revealSearchFocus, true);
      listen(win, 'yt-navigate-start', () => onNavigationSignal('start'), true);
      for (const event of ['yt-navigate-finish', 'yt-page-data-updated', 'pageshow']) {
        listen(win, event, () => onNavigationSignal('finish'), true);
      }
      listen(win, 'popstate', () => onNavigationSignal('start'), true);
      listen(win, 'yt-player-updated', () => {
        if (committedKind !== 'watch') return;
        // The player or controls may have hydrated/replaced without a mode change.
        scheduleSync('player');
      }, true);
      listen(win, 'yt-guide-toggle', () => {
        cachedArea = null;
        cachedAreaFromRo = false;
        scheduleSync('sidebar');
      }, true);
      listen(win, 'resize', (ev) => {
        if (ev && ev.isTrusted === false && playerSync && typeof playerSync.isDispatchingResize === 'function' && playerSync.isDispatchingResize()) {
          return;
        }
        const curVh = (win && Number.isFinite(win.innerHeight) && win.innerHeight > 0) ? win.innerHeight : 0;
        // ResizeObserver handles #page-manager width changes; on Watch height changes
        // we also sync on window.resize in the same frame so layout and kevlar settle once.
        if (pm && resizeObserver && (committedKind !== 'watch' || curVh === lastVh)) {
          return;
        }
        cachedArea = null;
        cachedAreaFromRo = false;
        scheduleSync('viewport');
      }, { passive: true });
      listen(doc, 'fullscreenchange', () => {
        // Invalidate ordinary work now, even if an existing coalesced sync is
        // waiting for the next frame and YouTube's Watch attribute lags behind.
        cancelPlayerWork();
        fullscreenRail?.clear();
        cachedArea = null;
        cachedAreaFromRo = false;
        scheduleSync('viewport');
      }, true);
      for (const event of ['click', 'dblclick', 'keydown']) {
        listen(doc, event, onFullscreenActivation, true);
      }
      listen(doc, 'visibilitychange', () => {
        if (doc.hidden) {
          fullscreenRail?.clear();
          if (rootsDirty) releaseHiddenRoots();
          dirtyWhileHidden = true;
          if (pending !== null || hydrationTimer !== null) {
            dirtyWhileHidden = true;
          }
          cancelPending(pending);
          pending = null;
          cancelHydrationTimer();
          cancelPostLayoutRaf();
          if (playerSync && typeof playerSync.cancel === 'function') {
            playerSync.cancel();
          }
          return;
        }
        if (dirtyWhileHidden) {
          dirtyWhileHidden = false;
          cachedArea = null;
          cachedAreaFromRo = false;
          scheduleSync('visibility');
        }
      }, false);
      listen(doc, 'DOMContentLoaded', () => {
        rootsDirty = true;
        onNavigationSignal('finish');
      }, { once: true });

      if (win && win.navigation && typeof win.navigation.addEventListener === 'function') {
        listen(win.navigation, 'currententrychange', () => onNavigationSignal('start'), false);
      }

      attachObservers();
      if (doc && doc.hidden === true) {
        dirtyWhileHidden = true;
        return;
      }
      runSync();
    }

    function stop() {
      started = false;
      fullscreenRail?.clear();
      syncToken += 1;
      win.PropanYouTube?.watchMenu?.stop();
      cancelPending(pending);
      pending = null;
      pendingReasons.clear();
      cancelHydrationTimer();
      cancelPostLayoutRaf();
      stopDiscovery();

      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
      if (pmParentObserver) { pmParentObserver.disconnect(); pmParentObserver = null; }
      if (appObserver) { appObserver.disconnect(); appObserver = null; }
      if (pageChildrenObserver) { pageChildrenObserver.disconnect(); pageChildrenObserver = null; }
      if (wrapperObserver) { wrapperObserver.disconnect(); wrapperObserver = null; }
      observedWrappers.clear();
      if (activeRootsObserver) { activeRootsObserver.disconnect(); activeRootsObserver = null; }
      if (rootObserver) { rootObserver.disconnect(); rootObserver = null; }

      for (let i = 0; i < unsubscribers.length; i += 1) {
        try { unsubscribers[i](); } catch (_) { /* noop */ }
      }
      unsubscribers = [];

      if (playerSync && typeof playerSync.cancel === 'function') {
        playerSync.cancel();
      }

      observeHandoff(null);
      owners = [];
      observedRootEls.clear();
      pm = null;
      pmParent = null;
      appEl = null;
      html = null;
      cachedArea = null;
      cachedAreaSidebar = null;
      cachedAreaFromRo = false;
      lastRoWidth = -1;
      lastVh = -1;
      lastWatchMode = null;
      activeWatch = null;
      dirtyWhileHidden = false;
      rootsDirty = true;
    }

    function dispose(opts) {
      stop();
      if (opts && opts.cleanDom) {
        if (typeof geometry.cleanup === 'function') {
          geometry.cleanup(doc);
        }
        if (doc && doc.documentElement && typeof doc.documentElement.removeAttribute === 'function') {
          doc.documentElement.removeAttribute('data-propan-player-sync');
        }
      } else if (typeof geometry.resetCache === 'function') {
        geometry.resetCache();
      }
      committedKind = null;
      lastUrl = '';
    }

    function getDiagnostics() {
      return {
        started,
        syncCount,
        writeCount,
        skippedWriteCount,
        generation,
        errorCount,
        lastError,
        observerCallbackCount,
        mutationRecordCount,
        discoveryActive: Boolean(discoveryObserver),
        hasPageManagerObserver: Boolean(pm && resizeObserver),
        hasPageChildrenObserver: Boolean(pm && pageChildrenObserver),
        hasActiveRootsObserver: Boolean(activeRootsObserver),
        hasContentObserver: Boolean(contentObserver),
        hasStructuralObserver: false,
        hasRootObserver: Boolean(rootObserver),
        listenerCount: unsubscribers.length
      };
    }

    return { start, stop, dispose, scheduleSync, runSync, getDiagnostics };
  }

  const api = Object.freeze({ createLifecycle });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PropanYouTube = root.PropanYouTube || {};
  root.PropanYouTube.lifecycle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
