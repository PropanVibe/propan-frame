(function (root) {
  'use strict';

  let current = null;
  let checked = null;
  let attempted = false;
  let epoch = 0;
  let checkToken = 0;
  let postLayoutRaf = 0;
  let recoveryTimer = 0;
  let verifyTimer = 0;
  let dispatchingResize = false;
  let statusHtml = null;
  let checkCount = 0;
  let syntheticResizeCount = 0;
  let lastStatus = 'idle';

  function setStatus(html, status) {
    lastStatus = status;
    statusHtml = html || statusHtml;
    if (!statusHtml) return;
    if (status === 'idle') statusHtml.removeAttribute('data-propan-player-sync');
    else if (statusHtml.getAttribute('data-propan-player-sync') !== status) {
      statusHtml.setAttribute('data-propan-player-sync', status);
    }
  }

  function clearTimers() {
    epoch += 1;
    checkToken += 1;
    if (postLayoutRaf && root.cancelAnimationFrame) root.cancelAnimationFrame(postLayoutRaf);
    if (recoveryTimer) root.clearTimeout(recoveryTimer);
    if (verifyTimer) root.clearTimeout(verifyTimer);
    postLayoutRaf = recoveryTimer = verifyTimer = 0;
  }

  function cancelRecovery() {
    clearTimers();
    current = checked = null;
    attempted = false;
    setStatus(null, 'idle');
  }

  function resolveOwner(doc, state, metrics, hint) {
    if (!doc || !doc.documentElement || doc.hidden || state.pageKind !== 'watch' ||
        state.watchMode !== 'standard' || doc.fullscreenElement ||
        (doc.location && state.url && doc.location.href !== state.url)) return null;
    const api = root.PropanYouTube && root.PropanYouTube.pageState;
    const watch = api && api.findActiveWatch ? api.findActiveWatch(doc, state.url) : hint;
    if (!watch || !watch.isConnected || watch.closest('[hidden]') || watch.hasAttribute('theater') ||
        watch.hasAttribute('fullscreen') || !watch.hasAttribute('is-two-columns_')) return null;
    const href = doc.location ? doc.location.href : state.url;
    const videoId = watch.getAttribute('video-id') || '';
    let requestedId = '';
    try { requestedId = new URL(href).searchParams.get('v') || ''; } catch (_) { /* hydration */ }
    // An absent video-id can hydrate. A known different video cannot be repaired for this URL.
    if (requestedId && videoId && videoId !== requestedId) return null;
    const outer = watch.querySelector('#player-container-outer');
    const player = watch.querySelector('#movie_player');
    // On exit, the Watch attribute and browser fullscreen state can clear
    // before YouTube has returned the native player to ordinary layout.
    if (player?.classList?.contains('ytp-fullscreen')) return null;
    const controls = player && player.querySelector('.ytp-chrome-bottom');
    const width = metrics && Number.isFinite(metrics.playerWidth) ? Math.round(metrics.playerWidth) : 0;
    return { watch, outer, player, controls, key: `${href}|${videoId}|${state.watchMode}|${width}` };
  }

  function sameOwner(a, b) {
    return Boolean(a && b && a.key === b.key && a.watch === b.watch && a.outer === b.outer &&
      a.player === b.player && a.controls === b.controls);
  }

  function measurable(owner) {
    return Boolean(owner && owner.outer && owner.player && owner.controls &&
      owner.outer.contains(owner.player) && owner.controls.getBoundingClientRect().width > 0);
  }

  function measureMismatch(owner) {
    if (!measurable(owner)) return { skip: true };
    const frame = owner.outer.getBoundingClientRect();
    const player = owner.player.getBoundingClientRect();
    if (frame.width < 100 || player.width < 100 || frame.height <= 0 || player.height <= 0) return { skip: true };
    const controls = owner.controls.getBoundingClientRect().width;
    return { skip: false, mismatched: Math.abs(controls - Math.max(0, player.width - 24)) > 8 ||
      Math.abs(player.width - frame.width) > 2 || Math.abs(player.height - frame.height) > 2 };
  }

  function evaluatePlayer(doc, state, metrics, hint) {
    const owner = resolveOwner(doc, state, metrics, hint);
    if (!owner) return cancelRecovery();
    const html = doc.documentElement;
    if (!sameOwner(current, owner)) {
      clearTimers();
      current = owner;
      checked = null;
      attempted = false;
    }
    checkCount += 1;
    const check = measureMismatch(owner);
    if (check.skip) {
      checked = null;
      setStatus(html, 'unmeasurable');
      return;
    }
    checked = owner;
    if (!check.mismatched) {
      setStatus(html, 'ok');
      return;
    }
    if (attempted) {
      // A pending attempt remains recovering; a completed attempt stays bounded.
      setStatus(html, recoveryTimer || verifyTimer ? 'recovering' : 'mismatch');
      return;
    }
    setStatus(html, 'recovering');
    attempted = true;
    const token = epoch;
    function stillCurrent() {
      return token === epoch && sameOwner(owner, resolveOwner(doc, state, metrics, hint));
    }
    recoveryTimer = root.setTimeout(() => {
      if (token !== epoch) return;
      recoveryTimer = 0;
      if (!stillCurrent()) return cancelRecovery();
      const recheck = measureMismatch(owner);
      if (recheck.skip) return setStatus(html, 'unmeasurable');
      if (!recheck.mismatched) return setStatus(html, 'ok');
      dispatchingResize = true;
      try {
        syntheticResizeCount += 1;
        root.dispatchEvent(new root.Event('resize'));
      } finally {
        dispatchingResize = false;
      }
      if (!stillCurrent()) return cancelRecovery();
      verifyTimer = root.setTimeout(() => {
        if (token !== epoch) return;
        verifyTimer = 0;
        if (!stillCurrent()) return cancelRecovery();
        const finalCheck = measureMismatch(owner);
        setStatus(html, finalCheck.skip ? 'unmeasurable' : finalCheck.mismatched ? 'mismatch' : 'ok');
      }, 200);
    }, 180);
  }

  function scheduleCheck(doc, state, metrics, hint, opts) {
    const owner = resolveOwner(doc, state, metrics, hint);
    if (!owner) return cancelRecovery();
    const didWrite = opts ? Boolean(opts.didWrite) : true;
    // Successful checks belong to the actual frame/player/controls, not just the URL.
    if (!didWrite && sameOwner(owner, checked) && lastStatus === 'ok' && measurable(owner)) return;
    if (!sameOwner(owner, current)) {
      clearTimers();
      current = owner;
      checked = null;
      attempted = false;
      setStatus(doc.documentElement, 'pending');
    }
    if (lastStatus === 'ok') setStatus(doc.documentElement, 'pending');
    if (postLayoutRaf && root.cancelAnimationFrame) root.cancelAnimationFrame(postLayoutRaf);
    const token = ++checkToken;
    if (root.requestAnimationFrame) {
      postLayoutRaf = root.requestAnimationFrame(() => {
        if (token !== checkToken) return;
        postLayoutRaf = 0;
        evaluatePlayer(doc, state, metrics, hint);
      });
    } else evaluatePlayer(doc, state, metrics, hint);
  }

  function playerSync(doc, state, metrics, hint) {
    return evaluatePlayer(doc, state, metrics, hint);
  }
  playerSync.scheduleCheck = scheduleCheck;
  playerSync.cancel = cancelRecovery;
  playerSync.isDispatchingResize = () => dispatchingResize;
  playerSync.getDiagnostics = () => ({ status: lastStatus, checkCount, syntheticResizeCount, lastKey: current ? current.key : '' });

  if (typeof module !== 'undefined' && module.exports) module.exports = playerSync;
  root.PropanYouTube = root.PropanYouTube || {};
  root.PropanYouTube.playerSync = playerSync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
