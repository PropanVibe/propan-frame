(function (root) {
  'use strict';

  const GAMING_CHANNEL = 'ytd-browse[page-subtype="channels"]:not([hidden]):has(ytd-horizontal-card-list-renderer[has-game-card] a[href="/gaming/games"])';

  const UNSUPPORTED_PREFIXES = [
    '/embed',
    '/live_chat',
    '/tv',
    '/account',
    '/paid_memberships',
    '/upload',
    '/create',
    '/report_history',
    '/logout'
  ];

  function isElementVisible(el) {
    if (!el || !el.isConnected) {
      return false;
    }
    if (el.hasAttribute('hidden') || (typeof el.closest === 'function' && el.closest('[hidden]'))) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findActiveElement(doc, selector) {
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return null;
    }
    const list = doc.querySelectorAll(selector);
    for (let i = 0; i < list.length; i += 1) {
      const el = list[i];
      if (isElementVisible(el)) return el;
    }
    return null;
  }

  /**
   * Определяет тип текущей активной страницы YouTube по URL и видимому корневому элементу.
   */
  function detectPageKind(urlInput, doc) {
    let parsedUrl = null;
    try {
      const raw = typeof urlInput === 'string'
        ? urlInput
        : (doc && doc.location ? doc.location.href : 'https://www.youtube.com/');
      parsedUrl = new URL(raw, 'https://www.youtube.com');
    } catch (_) {
      return 'unsupported';
    }

    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'www.youtube.com') {
      return 'unsupported';
    }

    const path = parsedUrl.pathname || '/';
    // Match manifest wildcards during SPA navigation too (including replay).
    if (path.startsWith('/live_chat') || path.startsWith('/tv')) return 'unsupported';
    for (let i = 0; i < UNSUPPORTED_PREFIXES.length; i += 1) {
      if (path === UNSUPPORTED_PREFIXES[i] || path.startsWith(UNSUPPORTED_PREFIXES[i] + '/')) {
        return 'unsupported';
      }
    }

    if (path === '/shorts' || path.startsWith('/shorts/')) {
      return 'shorts';
    }
    if (path === '/watch' || path.startsWith('/watch/')) {
      return 'watch';
    }
    if (path === '/results') {
      return 'search';
    }

    // The URL describes the request. The visible owner is resolved separately.
    if (path === '/' || path === '') return 'home';
    if (path === '/feed/subscriptions' || path === '/feed/subscriptions/shorts') return 'subscriptions';
    if (path === '/feed/history') return 'history';
    if (path === '/feed/playlists') return 'playlists';
    if (path === '/feed/you' || path === '/feed/library') return 'you';
    if (path === '/feed/channels') return 'channels';
    if (path === '/gaming' && doc?.querySelector(GAMING_CHANNEL)) return 'channel';
    if (path === '/playables') return 'playables';
    if (path === '/channel_memberships') return 'memberships';
    if (path === '/playlist') return 'playlist';
    if (/^\/(?:@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(?:\/|$)/.test(path)) return 'channel';

    // An unfamiliar URL may still show the outgoing Browse root during an SPA
    // transition. Its subtype is not evidence that the incoming page is supported.
    return 'unsupported';
  }

  function pageRootSelector(kind) {
    if (kind === 'watch') return 'ytd-watch-flexy';
    if (kind === 'shorts') return 'ytd-shorts';
    if (kind === 'search') return 'ytd-search';
    if (kind && kind !== 'unsupported') return 'ytd-browse';
    return null;
  }

  // Native "channels" is an individual channel. The directory has its own
  // subtype. The playlist index can use a generic, untyped Browse root.
  const browseKinds = new Map([
    ['home', 'home'], ['history', 'history'], ['subscriptions', 'subscriptions'],
    ['filteredsubscriptions', 'subscriptions'],
    ['you', 'you'], ['library', 'you'], ['channels', 'channel'], ['channel', 'channel'],
    ['music', 'channel'], ['playables', 'playables'], ['channel-memberships-shopfront', 'memberships'],
    ['subscriptions-channels', 'channels'], ['playlist', 'playlist'], ['playlists', 'playlists']
  ]);

  function browseContent(el) {
    const primary = el.querySelector('#primary') || el;
    const renderer = primary.querySelector('ytd-rich-grid-renderer,ytd-section-list-renderer,yt-section-list-renderer');
    const items = renderer?.querySelector('#contents,.ytSectionListRendererContents');
    return items?.firstElementChild || renderer || primary.firstElementChild || null;
  }

  function browseOwner(el, requested, previous) {
    const subtype = el.getAttribute('page-subtype');
    const nativeKind = browseKinds.get(subtype);
    // The shopfront can reuse its section wrapper after replacing the header.
    const content = (subtype === 'channel-memberships-shopfront' &&
      el.querySelector('yt-sponsorships-destination-hub-header-view-model')) || browseContent(el);
    const kind = nativeKind || requested;
    if (previous && (kind !== previous.kind || requested !== previous.kind)) {
      // Polymer may replace the subtype before the items, or vice versa.
      // Do not record the first incoming item as belonging to the old subtype.
      const item = previous.content;
      if ((item && el.contains(item) && isElementVisible(item)) ||
          (!nativeKind && content === item && previous.subtype === subtype) ||
          (nativeKind === previous.kind && requested !== previous.kind)) {
        return previous;
      }
    }
    return { kind, el, content, subtype };
  }

  // The returned owners array is also the next sync's input, even when Gaming
  // has no owner. Keep evidence for one handoff only, without retaining nodes.
  const gamingShelves = new WeakMap();

  function isGamingShelf(el, previous, pages) {
    const known = gamingShelves.get(previous)?.get(el);
    const link = el.querySelector('ytd-rich-list-header-renderer a[href="/gaming/games"]');
    if (!link && !known) return false;

    // The header itself can disappear. Match the item, never the reusable
    // two-column wrapper or the Browse root alone.
    let item = browseContent(el);
    if (item?.tagName === 'YTD-RICH-LIST-HEADER-RENDERER') item = item.nextElementSibling;
    if (item?.tagName === 'YTD-TWO-COLUMN-BROWSE-RESULTS-RENDERER') item = null;
    if (!link && (!known.has(item) || !isElementVisible(item))) return false;
    if (item) {
      if (!gamingShelves.has(pages)) gamingShelves.set(pages, new WeakMap());
      gamingShelves.get(pages).set(el, new WeakSet([item]));
    }
    return true;
  }

  // Neither navigate-finish nor page-data-updated proves visibility. Retain
  // the displayed owner until handoff, and size any overlapping roots locally.
  function resolvePageOwners(requested, previous, doc, url) {
    const selector = pageRootSelector(requested);
    const scope = doc.getElementById('page-manager') || doc;
    const pages = [];
    if (!selector) {
      let target;
      try { target = new URL(url || doc.location.href, 'https://www.youtube.com'); }
      catch (_) { return pages; }
      if (target.origin !== 'https://www.youtube.com' || target.pathname !== '/gaming') return pages;
      for (const el of scope.querySelectorAll('ytd-browse')) {
        if (el.getAttribute('page-subtype') === 'channels' && isElementVisible(el)) {
          isGamingShelf(el, previous, pages);
        }
      }
      // Only Music and the shopfront can keep an outgoing owner here.
      const old = previous[0];
      if ((old?.subtype === 'channel-memberships-shopfront' || old?.subtype === 'music') &&
          scope.contains(old.el) && isElementVisible(old.el) &&
          old.content && old.el.contains(old.content) && isElementVisible(old.content)) pages.push(old);
      return pages;
    }
    if (selector === 'ytd-browse' || selector === 'ytd-search' ||
        previous.some(p => p.el.tagName === 'YTD-BROWSE' || p.el.tagName === 'YTD-SEARCH')) {
      for (const el of scope.querySelectorAll('ytd-browse,ytd-search')) {
        if (!isElementVisible(el)) continue;
        const old = previous.find(p => p.el === el);
        if (el.tagName === 'YTD-SEARCH') {
          pages.push({ kind: 'search', el });
        } else {
          // Only the recognised Gaming layout can share the channel profile.
          if (!old && requested === 'channel' && el.getAttribute('page-subtype') === 'channels' &&
              !el.matches(GAMING_CHANNEL) && isGamingShelf(el, previous, pages)) continue;
          // A catalogue URL alone must neither resize the outgoing page nor
          // claim an untyped root. Keep the old item until the subtype agrees.
          if ((requested === 'playables' || requested === 'memberships') &&
              browseKinds.get(el.getAttribute('page-subtype')) !== requested) {
            if (old) pages.push(old);
            continue;
          }
          const fallback = selector === 'ytd-browse' ? requested : old?.kind;
          if (fallback || browseKinds.has(el.getAttribute('page-subtype'))) {
            pages.push(browseOwner(el, fallback, old));
          }
        }
      }
    }
    if (selector === 'ytd-browse' || selector === 'ytd-search') {
      const retained = pages.findIndex(p => p.el === previous[0]?.el);
      if (retained > 0) pages.unshift(...pages.splice(retained, 1));
    } else {
      // Watch hydration and fullscreen must never wait for Browse.
      const el = findActivePageRoot(scope, requested, url);
      if (el) pages.unshift({ kind: requested, el });
    }
    if (!pages.length && previous[0] && scope.contains(previous[0].el) && isElementVisible(previous[0].el)) return [previous[0]];
    return pages;
  }

  /**
   * Находит активный видимый корневой элемент страницы для заданного pageKind.
   */
  function findActivePageRoot(doc, pageKind, urlInput) {
    if (!doc || !pageKind || pageKind === 'unsupported') {
      return null;
    }
    if (pageKind === 'watch') {
      return findActiveWatch(doc, urlInput);
    }
    const selector = pageRootSelector(pageKind);
    return selector ? findActiveElement(doc, selector) : null;
  }

  /**
   * Находит активный элемент ytd-watch-flexy на странице просмотра.
   */
  function findActiveWatch(doc, urlInput) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const list = doc.querySelectorAll('ytd-watch-flexy');
    if (!list || list.length === 0) return null;

    let videoId = null;
    try { videoId = new URL(urlInput || doc.location.href).searchParams.get('v'); } catch (_) { /* no URL yet */ }

    let firstVisible = null;
    for (let i = 0; i < list.length; i += 1) {
      const el = list[i];
      if (!isElementVisible(el)) continue;
      if (videoId && el.getAttribute('video-id') === videoId) {
        return el;
      }
      if (!firstVisible) {
        firstVisible = el;
      }
    }
    return firstVisible;
  }

  function detectWatchMode(doc, urlInput, prefoundWatchEl) {
    if (!doc) {
      return 'standard';
    }
    if (doc.fullscreenElement) {
      return 'fullscreen';
    }
    const watchEl = prefoundWatchEl !== undefined ? prefoundWatchEl : findActiveWatch(doc, urlInput);
    if (watchEl) {
      if (watchEl.hasAttribute('fullscreen')) {
        return 'fullscreen';
      }
      if (watchEl.hasAttribute('theater')) {
        return 'theater';
      }
      if (!watchEl.hasAttribute('is-two-columns_')) {
        return 'single-column';
      }
      return 'standard';
    }
    const mini = findActiveElement(doc, 'ytd-miniplayer[active]');
    if (mini) {
      return 'miniplayer';
    }
    return 'standard';
  }

  /**
   * Определяет текущее состояние левого меню YouTube (expanded / collapsed / overlay / none).
   */
  function detectSidebarState(doc) {
    if (!doc || typeof doc.querySelector !== 'function') {
      return 'none';
    }
    const app = doc.querySelector('ytd-app');
    const drawer = doc.querySelector('tp-yt-app-drawer#guide');
    const miniGuide = doc.querySelector('ytd-mini-guide-renderer');

    const drawerOpened = !!(drawer && drawer.hasAttribute('opened'));
    const drawerPersistent = !!(drawer && drawer.hasAttribute('persistent'));

    if (drawerOpened && !drawerPersistent) {
      return 'overlay';
    }
    if ((app && app.hasAttribute('guide-persistent-and-visible')) || (drawerPersistent && drawerOpened)) {
      return 'expanded';
    }
    if (app && app.hasAttribute('mini-guide-visible')) {
      return 'collapsed';
    }
    if (miniGuide && isElementVisible(miniGuide)) {
      return 'collapsed';
    }

    // Pre-hydration fallback по стартовому skeleton sidebar.
    const skelGuide = typeof doc.getElementById === 'function' ? doc.getElementById('guide-skeleton') : null;
    if (skelGuide && isElementVisible(skelGuide)) {
      const w = skelGuide.getBoundingClientRect().width;
      if (w >= 180) return 'expanded';
      if (w > 0) return 'collapsed';
    }

    return 'none';
  }

  const api = Object.freeze({
    isElementVisible,
    findActiveElement,
    detectPageKind,
    pageRootSelector,
    resolvePageOwners,
    findActivePageRoot,
    findActiveWatch,
    detectWatchMode,
    detectSidebarState
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PropanYouTube = root.PropanYouTube || {};
  root.PropanYouTube.pageState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
