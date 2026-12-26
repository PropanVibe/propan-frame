(function (root) {
  'use strict';

  const configApi = (typeof module !== 'undefined' && module.exports)
    ? require('./config.js')
    : root.PropanYouTube.config;

  const pageStateApi = (typeof module !== 'undefined' && module.exports)
    ? require('./page-state.js')
    : (root.PropanYouTube && root.PropanYouTube.pageState);

  let lastHtmlAttrs = null;
  let lastHtmlVars = null;
  const scoped = new Map();
  let lastComputeKey = '';
  let lastComputedMetrics = null;
  let cacheInvalid = true;

  /**
   * Измеряет фактическую доступную ширину и левую границу основной рабочей области YouTube.
   * Предпочитает #page-manager; при передаче cachedArea не вызывает лишний getBoundingClientRect().
   */
  function measureAvailableArea(doc, win, cachedArea) {
    if (!doc) {
      return { width: 0, left: 0 };
    }

    if (cachedArea && Number.isFinite(cachedArea.width) && cachedArea.width > 50) {
      return {
        width: configApi.round2(cachedArea.width),
        left: configApi.round2(Math.max(0, cachedArea.left || 0))
      };
    }

    const pageManager = typeof doc.getElementById === 'function' ? doc.getElementById('page-manager') : null;
    if (
      pageManager &&
      pageManager.isConnected &&
      !pageManager.hasAttribute('hidden') &&
      !(typeof pageManager.closest === 'function' && pageManager.closest('[hidden]'))
    ) {
      const rect = pageManager.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 0) {
        return {
          width: configApi.round2(rect.width),
          left: configApi.round2(Math.max(0, rect.left))
        };
      }
    }

    const homeSkeleton = typeof doc.getElementById === 'function' ? doc.getElementById('home-container-skeleton') : null;
    if (
      homeSkeleton &&
      homeSkeleton.isConnected &&
      !homeSkeleton.hasAttribute('hidden') &&
      !(typeof homeSkeleton.closest === 'function' && homeSkeleton.closest('[hidden]'))
    ) {
      const rect = homeSkeleton.getBoundingClientRect();
      if (rect.width > 50) {
        return {
          width: configApi.round2(rect.width),
          left: configApi.round2(Math.max(0, rect.left))
        };
      }
    }

    const clientW = doc.documentElement ? doc.documentElement.clientWidth : 0;
    if (clientW > 0) {
      return { width: configApi.round2(clientW), left: 0 };
    }
    return {
      width: win && win.innerWidth ? configApi.round2(win.innerWidth) : 0,
      left: 0
    };
  }

  function measureAvailableWidth(doc, win, cachedArea) {
    return measureAvailableArea(doc, win, cachedArea).width;
  }

  /**
   * Чистая стадия Compute с мемоизацией по (A, vh, profileName).
   */
  function computeStage(availableWidth, availableHeight, profileName) {
    const safeA = Number.isFinite(availableWidth) ? availableWidth : 0;
    const safeH = Number.isFinite(availableHeight) ? availableHeight : 0;
    const key = `${safeA}|${safeH}|${profileName}`;
    if (key === lastComputeKey && lastComputedMetrics) {
      return lastComputedMetrics;
    }
    const metrics = configApi.computeGeometry(safeA, configApi.GEOMETRY, profileName, safeH);
    lastComputeKey = key;
    lastComputedMetrics = metrics;
    return metrics;
  }

  function clearScopedTarget(target, varsMap) {
    if (!target || !target.style || !varsMap) return false;
    const style = target.style;
    const keys = Object.keys(varsMap);
    if (keys.length === 0) return false;
    let changed = false;
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (typeof style.removeProperty === 'function') {
        style.removeProperty(k);
        changed = true;
      } else {
        style.setProperty(k, '');
        changed = true;
      }
    }
    return changed;
  }

  function resolveScopedTarget(doc, html, state, explicitTarget) {
    if (explicitTarget && explicitTarget.style) {
      return explicitTarget;
    }
    if (state.pageRoot && state.pageRoot.style) {
      return state.pageRoot;
    }
    if (pageStateApi && typeof pageStateApi.findActivePageRoot === 'function') {
      const found = pageStateApi.findActivePageRoot(doc, state.pageKind, state.url);
      if (found && found.style) {
        return found;
      }
    }
    const pm = typeof doc.getElementById === 'function' ? doc.getElementById('page-manager') : null;
    if (pm && pm.isConnected && pm.style) {
      return pm;
    }
    return html;
  }

  function syncVarMap(style, cache, targetVars, verifyDom) {
    let wrote = false;
    const keys = Object.keys(targetVars);
    for (let i = 0; i < keys.length; i += 1) {
      const name = keys[i];
      const nextVal = targetVars[name];
      if (cache[name] !== nextVal || (verifyDom && style.getPropertyValue(name).trim() !== nextVal)) {
        style.setProperty(name, nextVal);
        cache[name] = nextVal;
        wrote = true;
      }
    }
    return wrote;
  }

  function removeStaleVars(style, cache, keepVars) {
    let removed = false;
    const prevKeys = Object.keys(cache);
    for (let i = 0; i < prevKeys.length; i += 1) {
      const k = prevKeys[i];
      if (!Object.prototype.hasOwnProperty.call(keepVars, k)) {
        if (typeof style.removeProperty === 'function') {
          style.removeProperty(k);
        } else {
          style.setProperty(k, '');
        }
        delete cache[k];
        removed = true;
      }
    }
    return removed;
  }

  function scopedVars(kind, metrics, state) {
    const nextScopedVars = Object.create(null);
    if (kind === 'watch' && state.watchMode !== 'standard') {
      nextScopedVars['--propan-primary-width'] = metrics.primaryWidth + 'px';
      nextScopedVars['--propan-secondary-width'] = metrics.secondaryWidth + 'px';
      nextScopedVars['--propan-player-height'] = metrics.playerHeight + 'px';
    } else if (kind === 'search') {
      nextScopedVars['--propan-search-thumb-width'] = metrics.searchThumbnailWidth + 'px';
      nextScopedVars['--propan-shorts-columns'] = String(metrics.shortsColumns);
    } else if (
      kind === 'you' ||
      kind === 'subscriptions' ||
      kind === 'history' ||
      kind === 'playlists' ||
      kind === 'browse' ||
      kind === 'channel'
    ) {
      nextScopedVars['--propan-search-thumb-width'] = metrics.searchThumbnailWidth + 'px';
    }
    if (kind === 'playlist' || kind === 'channel') {
      const availableLeft = Number.isFinite(state.availableLeft) ? configApi.round2(state.availableLeft) : 0;
      nextScopedVars['--propan-available-left'] = availableLeft + 'px';
    }
    if (kind === 'history' || kind === 'playlist' || kind === 'channel') {
      nextScopedVars['--propan-available-width'] = metrics.availableWidth + 'px';
    }
    if (kind === 'playlist') nextScopedVars['--propan-playlist-stacked'] = metrics.playlistStacked ? '1' : '0';
    return nextScopedVars;
  }

  function releaseScope(el) {
    const entry = scoped.get(el);
    if (!entry) return false;
    if (el.tagName === 'YTD-BROWSE') el.removeAttribute('data-propan-owner');
    const changed = clearScopedTarget(el, entry.vars);
    scoped.delete(el);
    return changed;
  }

  /**
   * Read -> Compute -> Diff -> Write для геометрического состояния.
   * Глобальные переменные остаются на documentElement, компонент-специфичные локализуются на корне компонента.
   */
  function applyGeometry(doc, state, options) {
    if (!doc || !doc.documentElement) {
      return null;
    }

    const opts = options || {};
    const verify = cacheInvalid || opts.verify !== false;
    cacheInvalid = false;
    const html = doc.documentElement;
    const profileName = configApi.profileForPage(state.pageKind);
    const vh = Number.isFinite(state.availableHeight) ? state.availableHeight : 0;

    // 2. Compute
    const metrics = computeStage(state.availableWidth, vh, profileName);
    const hasRoot = Boolean(state.pageRoot && state.pageRoot.isConnected &&
      !state.pageRoot.closest('[hidden]'));
    const homeSkeleton = state.pageKind === 'home' && pageStateApi.findActiveElement(doc, '#home-container-skeleton');
    const active =
      (hasRoot || Boolean(homeSkeleton)) &&
      state.pageKind !== 'shorts' &&
      state.pageKind !== 'unsupported' &&
      !doc.fullscreenElement &&
      state.watchMode !== 'fullscreen' &&
      metrics.availableWidth > 0;
    const shortsLayout =
      hasRoot &&
      state.pageKind === 'shorts' &&
      !doc.fullscreenElement &&
      state.watchMode !== 'fullscreen' &&
      metrics.availableWidth > 0;

    const nextHtmlAttrs = {
      'data-propan-active': active ? 'true' : 'false',
      'data-propan-shorts-layout': shortsLayout ? 'true' : 'false',
      'data-propan-page': state.pageKind,
      'data-propan-profile': metrics.profileName,
      'data-propan-sidebar': state.sidebarState
    };
    if (state.pageKind === 'watch') {
      nextHtmlAttrs['data-propan-watch-mode'] = state.watchMode;
    }

    // Standard two-column Watch sizes its own boxes in CSS. Keep the metrics
    // for player recovery without writing inherited properties on every resize.
    const cssWatch = state.pageKind === 'watch' && state.watchMode === 'standard' && Boolean(state.pageRoot);
    const nextHtmlVars = Object.create(null);
    if ((active && !cssWatch) || shortsLayout) {
      nextHtmlVars['--propan-content-width'] = metrics.contentWidth + 'px';
    }
    if (active && !cssWatch) {
      nextHtmlVars['--propan-grid-columns'] = String(metrics.gridColumns);
      nextHtmlVars['--propan-grid-track-width'] = metrics.gridTrackWidth + 'px';
    }

    const scopedTarget = active ? resolveScopedTarget(doc, html, state, opts.scopedTarget) : null;
    const nextScopes = new Map();
    if (scopedTarget) {
      const vars = scopedVars(state.pageKind, metrics, state);
      if (scopedTarget === html) Object.assign(nextHtmlVars, vars);
      else nextScopes.set(scopedTarget, { kind: state.pageKind, vars });
      for (const { kind, el } of state.overlapping || []) {
        const m = configApi.computeGeometry(state.availableWidth, configApi.GEOMETRY, configApi.profileForPage(kind), vh);
        nextScopes.set(el, { kind, vars: {
          ...scopedVars(kind, m, state),
          '--propan-content-width': m.contentWidth + 'px',
          '--propan-grid-columns': String(m.gridColumns),
          '--propan-grid-track-width': m.gridTrackWidth + 'px'
        } });
      }
    }

    // 3. Diff & 4. Write
    if (!lastHtmlAttrs) lastHtmlAttrs = Object.create(null);
    if (!lastHtmlVars) lastHtmlVars = Object.create(null);

    let didWriteRoot = false;
    let didWriteScoped = false;

    const attrKeys = ['data-propan-active', 'data-propan-shorts-layout', 'data-propan-page', 'data-propan-profile', 'data-propan-sidebar', 'data-propan-watch-mode'];
    for (let i = 0; i < attrKeys.length; i += 1) {
      const k = attrKeys[i];
      if (Object.prototype.hasOwnProperty.call(nextHtmlAttrs, k)) {
        const val = nextHtmlAttrs[k];
        if (lastHtmlAttrs[k] !== val || (verify && html.getAttribute(k) !== val)) {
          html.setAttribute(k, val);
          lastHtmlAttrs[k] = val;
          didWriteRoot = true;
        }
      } else if (Object.prototype.hasOwnProperty.call(lastHtmlAttrs, k) || (verify && html.hasAttribute(k))) {
        html.removeAttribute(k);
        delete lastHtmlAttrs[k];
        didWriteRoot = true;
      }
    }

    if (removeStaleVars(html.style, lastHtmlVars, nextHtmlVars)) didWriteRoot = true;
    if (syncVarMap(html.style, lastHtmlVars, nextHtmlVars, verify)) didWriteRoot = true;

    for (const el of scoped.keys()) {
      if (nextScopes.has(el)) continue;
      if (releaseScope(el)) didWriteScoped = true;
    }
    for (const [el, { kind, vars }] of nextScopes) {
      let entry = scoped.get(el);
      if (!entry) {
        // Track the scope before the first write. syncVarMap records each
        // property only after setProperty succeeds, even on a partial apply.
        entry = { vars: Object.create(null), owner: null };
        scoped.set(el, entry);
      }
      const cache = entry.vars;
      if (el.tagName === 'YTD-BROWSE') {
        if (el.getAttribute('data-propan-owner') !== kind) {
          el.setAttribute('data-propan-owner', kind);
          didWriteScoped = true;
        }
        entry.owner = kind;
      }
      if (removeStaleVars(el.style, cache, vars)) didWriteScoped = true;
      if (syncVarMap(el.style, cache, vars, verify)) didWriteScoped = true;
    }

    return {
      active,
      metrics,
      scopedTarget,
      didWrite: didWriteRoot || didWriteScoped,
      didWriteRoot,
      didWriteScoped
    };
  }

  /**
   * Проверяет, совпадают ли текущие атрибуты и корневые CSS-переменные на <html> с последним применённым состоянием.
   * Позволяет отличать собственные записи от внешних мутаций без сброса очереди takeRecords().
   */
  function matchesAppliedRoot(html) {
    if (!html || !lastHtmlAttrs || !lastHtmlVars) {
      return false;
    }
    const expectedAttrKeys = ['data-propan-active', 'data-propan-shorts-layout', 'data-propan-page', 'data-propan-profile', 'data-propan-sidebar', 'data-propan-watch-mode'];
    for (let i = 0; i < expectedAttrKeys.length; i += 1) {
      const k = expectedAttrKeys[i];
      if (Object.prototype.hasOwnProperty.call(lastHtmlAttrs, k)) {
        if (html.getAttribute(k) !== lastHtmlAttrs[k]) return false;
      } else if (html.hasAttribute(k)) {
        return false;
      }
    }
    const style = html.style;
    if (!style) return false;
    const varKeys = Object.keys(lastHtmlVars);
    for (let i = 0; i < varKeys.length; i += 1) {
      const v = varKeys[i];
      if (style.getPropertyValue(v).trim() !== lastHtmlVars[v]) return false;
    }
    return true;
  }

  function matchesAppliedOwner(target, entry = scoped.get(target)) {
    return !entry?.owner || target.getAttribute('data-propan-owner') === entry.owner;
  }

  function matchesAppliedScoped(target) {
    const entry = scoped.get(target);
    if (!entry) return true;
    if (!matchesAppliedOwner(target, entry)) return false;
    const lastScopedVars = entry.vars;
    const style = target && target.style;
    if (!style) return false;
    const keys = Object.keys(lastScopedVars);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (style.getPropertyValue(k).trim() !== lastScopedVars[k]) {
        return false;
      }
    }
    return true;
  }

  function cleanup(doc) {
    for (const el of scoped.keys()) releaseScope(el);
    if (doc && doc.documentElement) {
      const html = doc.documentElement;
      const attrKeys = ['data-propan-active', 'data-propan-shorts-layout', 'data-propan-page', 'data-propan-profile', 'data-propan-sidebar', 'data-propan-watch-mode'];
      for (let i = 0; i < attrKeys.length; i += 1) {
        if (html.hasAttribute(attrKeys[i])) html.removeAttribute(attrKeys[i]);
      }
      if (html.style && lastHtmlVars) {
        clearScopedTarget(html, lastHtmlVars);
      }
    }
    lastHtmlAttrs = null;
    lastHtmlVars = null;
    resetCache();
  }

  function resetCache() {
    // Invalidation must not discard the ledger needed to remove DOM writes.
    cacheInvalid = true;
    lastComputeKey = '';
    lastComputedMetrics = null;
  }

  const api = Object.freeze({
    measureAvailableArea,
    measureAvailableWidth,
    applyGeometry,
    matchesAppliedRoot,
    matchesAppliedOwner,
    matchesAppliedScoped,
    releaseScope,
    cleanup,
    resetCache
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PropanYouTube = root.PropanYouTube || {};
  root.PropanYouTube.geometry = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
