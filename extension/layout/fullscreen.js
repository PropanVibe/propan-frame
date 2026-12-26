(function (root) {
  'use strict';

  function createFullscreenRail(win, doc) {
    let session = null, motion = null, gesture = null;
    const gestureGap = 120;
    const options = { capture: true, passive: false };
    const railSelector = ':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-main-content';
    const toggleSelector = ':scope > .ytp-fullscreen-grid > .ytp-fullscreen-grid-buttons-container > button.ytp-fullscreen-grid-expand-button.ytp-button[data-tooltip-target-id="ytp-fullscreen-grid-expand-button"]';
    const wheelControls = 'input,select,textarea,[role="slider"],[contenteditable="true"],.ytp-volume-area,.ytp-popup,.ytp-settings-menu,[role="menu"],[role="dialog"]';
    const playerControls = 'button,.ytp-chrome-bottom,.ytp-chrome-top,.ytp-fullscreen-quick-actions,' + wheelControls;
    const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)');
    const nativeInput = ['pointerdown', 'keydown', 'focusin', 'click'];

    function cancelMotion() {
      if (motion) win.cancelAnimationFrame(motion.frame);
      motion = null;
    }

    function resetInput() {
      if (gesture?.openTimer) win.clearTimeout(gesture.openTimer);
      gesture = null;
      cancelMotion();
    }

    function valid() {
      const s = session;
      return s && !doc.hidden && doc.fullscreenElement?.contains(s.player) &&
        win.location.href === s.url && s.watch.isConnected && s.player.isConnected &&
        s.watch.hasAttribute('fullscreen') && !s.watch.closest('[hidden]') &&
        s.player.classList.contains('ytp-fullscreen') &&
        s.player.classList.contains('ytp-grid-scrollable') &&
        !s.player.classList.contains('ad-showing') && !s.player.classList.contains('ended-mode');
    }

    function active() {
      return valid() && session.player.classList.contains('ytp-fullscreen-grid-active');
    }

    function toggleControl(player) {
      if (!player.classList.contains('ytp-grid-scrollable') ||
          player.classList.contains('ad-showing') || player.classList.contains('ended-mode') ||
          !(player.classList.contains('ytp-fullscreen-grid-peeking') || active())) return null;
      // YouTube uses this same native button for More videos / Hide videos;
      // the player's active class, not localized text, determines its action.
      const buttons = player.querySelectorAll(toggleSelector), button = buttons[0];
      return buttons.length === 1 && button.isConnected && !button.disabled &&
        button.getAttribute('aria-disabled') !== 'true' && !button.closest('[hidden]') ? button : null;
    }

    // Only inspect the toggle box on input, never on animation frames.
    function canToggle(s, rail, button, opened) {
      const players = s.watch.querySelectorAll('#movie_player');
      const rails = s.player.querySelectorAll(railSelector);
      if (players.length !== 1 || players[0] !== s.player || rails.length !== 1 || rails[0] !== rail ||
          !rail.parentElement.contains(button) || button.matches(':disabled') ||
          button.closest('[inert],[aria-disabled="true" i]')) return false;
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      if (button.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return true;

      // Auto-hide fades the whole grid, including its accessible opener.
      // Check the control independently of inherited grid visibility. Remove
      // the probe before dispatching any event or returning to the browser.
      if (opened || !s.player.classList.contains('ytp-autohide') ||
          win.getComputedStyle(rail.parentElement).visibility !== 'hidden') return false;
      const controls = button.parentElement;
      if (win.getComputedStyle(controls).opacity === '0' || win.getComputedStyle(button).opacity === '0') return false;
      controls.setAttribute('data-propan-check-toggle', '');
      try {
        return button.checkVisibility({ visibilityProperty: true }) &&
          win.getComputedStyle(controls).visibility === 'visible';
      } finally {
        controls.removeAttribute('data-propan-check-toggle');
      }
    }

    function animate(m, time) {
      if (motion !== m) return;
      m.frame = 0;
      const rail = m.rail;
      if (!active() || !rail.isConnected || rail !== session.player.querySelector(railSelector) ||
          rail.scrollLeft !== m.last) return cancelMotion();
      const style = win.getComputedStyle(rail);
      if (!toggleControl(session.player) ||
          style.getPropertyValue('--propan-fullscreen-rail').trim() !== 'horizontal') return cancelMotion();
      m.target = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, m.target));
      const distance = m.target - rail.scrollLeft;
      if (reducedMotion.matches || Math.abs(distance) <= 1) {
        rail.scrollLeft = m.target;
        return cancelMotion();
      }
      // A monotone response, without the browser smooth-scroll spring's
      // forward drift on reversal. Only this demand-driven frame chain runs.
      const elapsed = Math.max(0, Math.min(time - m.time, 32));
      rail.scrollLeft += distance * (1 - Math.exp(-elapsed / 35));
      if (rail.scrollLeft === m.last && elapsed > 0) {
        rail.scrollLeft += Math.sign(distance); // Progress on integer scrollports.
      }
      m.last = rail.scrollLeft;
      m.time = time;
      m.frame = win.requestAnimationFrame(t => animate(m, t));
    }

    function clear() {
      resetInput();
      if (session) {
        session.player.removeEventListener('wheel', onWheel, options);
        for (const type of nativeInput) session.player.removeEventListener(type, resetInput, true);
        session.player.removeAttribute('data-propan-fullscreen-rail');
      }
      session = null;
    }

    function confirmOpen(g) {
      if (gesture !== g) return false;
      const { rail, button } = g, s = session;
      resetInput();
      // The page, grid or native button may have changed during confirmation.
      if (!valid() || active() || toggleControl(s.player) !== button ||
          !canToggle(s, rail, button, false) ||
          win.getComputedStyle(rail).getPropertyValue('--propan-fullscreen-rail').trim() !== 'horizontal') return false;
      button.click();
      return session === s && active() && rail.isConnected;
    }

    function onWheel(event) {
      const s = session;
      if (!valid()) return resetInput();
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
          !(event.target instanceof win.Element) || !s.player.contains(event.target)) return resetInput();

      // YouTube can replace the inner grid after SPA navigation or an ad.
      // A wheel transaction can retain its old target as the panel moves under the pointer.
      const rail = s.player.querySelector(railSelector);
      if (!rail?.isConnected) return resetInput();

      const style = win.getComputedStyle(rail);
      if (style.getPropertyValue('--propan-fullscreen-rail').trim() !== 'horizontal') return resetInput();
      const playerRect = s.player.getBoundingClientRect();
      if (event.clientX < Math.max(0, playerRect.left) || event.clientX >= Math.min(win.innerWidth, playerRect.right) ||
          event.clientY < Math.max(0, playerRect.top) || event.clientY >= Math.min(win.innerHeight, playerRect.bottom)) return resetInput();
      const hit = doc.elementFromPoint?.(event.clientX, event.clientY);
      if (!(hit instanceof win.Element) || !s.player.contains(hit)) return resetInput();
      const { deltaMode, deltaX, deltaY } = event;
      const opened = active();
      const line = parseFloat(style.lineHeight) || 16;
      const direction = Math.sign(deltaY);
      const previousDirection = gesture?.rail === rail && event.timeStamp - gesture.time < gestureGap
        ? gesture.direction : 0;
      // Ignore one reversal within an upward gesture, but remember it so
      // another down tick can open immediately.
      const rebound = !deltaX && direction > 0 && previousDirection < 0;
      if (!opened && (deltaY < 0 || rebound)) {
        resetInput();
        if (event.target.closest(wheelControls) || hit.closest(wheelControls)) return;
        if (!deltaX && (rebound || deltaMode || -deltaY >= line)) {
          gesture = { rail, direction, time: event.timeStamp };
        }
        if (event.cancelable && !deltaX) event.preventDefault();
        event.stopPropagation();
        return;
      }
      const button = toggleControl(s.player);
      if (!button) return resetInput();
      const sourceControl = event.target.closest(playerControls), hitControl = hit.closest(playerControls);
      if ((sourceControl && sourceControl !== button) ||
          (hitControl && (hitControl !== button || opened))) return resetInput();
      const overRail = hit.closest('.ytp-fullscreen-grid-main-content') === rail;
      const overVideo = hit === s.player || hit.matches('.ytp-player-content') ||
        !!hit.closest('video.html5-main-video,.html5-video-container,.ytp-fullscreen-grid-hover-overlay');
      const overSurface = overRail || overVideo || hitControl === button;
      const consume = () => { event.preventDefault(); event.stopPropagation(); };
      const previous = rail.scrollLeft;
      function currentGesture() {
        if (gesture?.button !== button || previousDirection !== direction) {
          gesture = { rail, button, direction, time: event.timeStamp, distance: 0,
            atStart: previous <= 0 && !motion && !(rail.scrollTop > 0) };
        }
        gesture.time = event.timeStamp;
        return gesture;
      }
      function toggle(g) {
        if (!canToggle(s, rail, button, opened)) return resetInput();
        const unit = deltaMode === 1 ? line : deltaMode === 2 ? playerRect.height : 1;
        // Even the first wheel event in fullscreen can have the wrong sign.
        // Only a single tick strong enough to open on its own needs confirmation.
        if (!opened && !previousDirection && deltaY * unit >= line) {
          g.openTimer = win.setTimeout(() => confirmOpen(g), 32);
          return consume();
        }
        g.distance += Math.abs(deltaY) * unit;
        if (g.distance < line) { consume(); return; }
        resetInput(); // Closing must cancel the horizontal frame before clicking.
        // A programmatic native click does not move focus like a pointer click.
        // Release keyboard peeking before hiding a rail that still owns focus.
        if (opened && rail.contains(doc.activeElement)) {
          const grid = rail.parentElement;
          button.focus({ preventScroll: true });
          // Focus dispatches synchronously and can replace any part of the grid.
          if (doc.activeElement !== button || session !== s || !active() || rail.parentElement !== grid ||
              toggleControl(s.player) !== button || !canToggle(s, rail, button, opened) ||
              win.getComputedStyle(rail).getPropertyValue('--propan-fullscreen-rail').trim() !== 'horizontal') return;
        }
        button.click();
        // A missing native binding retains native fallback, without a retry.
        if (active() !== opened) {
          if (opened) gesture = { rail, direction, time: event.timeStamp }; // The click reset input.
          consume();
        }
      }
      if (!opened) {
        cancelMotion();
        if (!overSurface || !event.cancelable || deltaX || direction !== 1) return resetInput();
        if (!gesture?.openTimer) return toggle(currentGesture());
        if (!confirmOpen(gesture)) return;
        // The confirming tick is also the first navigation input.
      }
      const rect = rail.getBoundingClientRect();
      const inside = overRail && event.clientX >= rect.left && event.clientX < rect.right &&
        event.clientY >= Math.max(0, rect.top) && event.clientY < Math.min(win.innerHeight, rect.bottom);
      const videoWheel = overVideo && !deltaX;
      // The native active state can precede the visibility transition's first
      // frame. A following input over video can already queue navigation.
      if ((style.visibility !== 'visible' && !videoWheel) ||
          !rect.width || !rect.height || (!inside && !videoWheel)) return resetInput();

      const maximum = rail.scrollWidth - rail.clientWidth;
      if (deltaX) {
        resetInput();
        // The browser owns trackpad/diagonal movement. Do not apply it twice or
        // let its vertical component dismiss the grid while traversing the row.
        event.stopPropagation();
        return;
      }
      if (!event.cancelable || !direction) return resetInput();
      const g = currentGesture();
      if (videoWheel && direction < 0) { cancelMotion(); return toggle(g); }
      // A short viewport still needs the browser's vertical scrollport. Keep
      // its default action, but do not pass it to YouTube's progressive wheel.
      if (inside && ((direction < 0 && rail.scrollTop > 0) ||
          (direction > 0 && rail.scrollTop < rail.scrollHeight - rail.clientHeight))) {
        g.atStart = false;
        cancelMotion();
        event.stopPropagation();
        return;
      }
      if (direction < 0 && previous <= 0) {
        const canClose = inside && g.atStart && !motion;
        cancelMotion();
        if (canClose) return toggle(g);
        consume();
        return;
      }
      g.distance = 0;
      if (maximum <= 0 || (direction > 0 && previous >= maximum)) {
        cancelMotion();
        consume(); // Neither boundary leaks progressive panel movement.
        return;
      }
      const unit = deltaMode === 1 ? line : deltaMode === 2 ? rail.clientWidth : 1;
      const delta = deltaY * unit * 1.32;
      if (!reducedMotion || reducedMotion.matches) {
        cancelMotion();
        rail.scrollLeft = Math.max(0, Math.min(maximum, previous + delta));
      } else {
        if (motion && (motion.rail !== rail || motion.last !== previous)) cancelMotion();
        if (!motion) motion = { rail, last: previous, target: previous, time: win.performance.now(), frame: 0 };
        // Accumulate a burst, but discard the old direction's queued distance
        // on reversal and keep pending movement within one viewport.
        if (Math.sign(delta) !== Math.sign(motion.target - previous)) motion.target = previous;
        motion.target = Math.max(0, Math.min(maximum,
          Math.max(previous - rail.clientWidth, Math.min(previous + rail.clientWidth, motion.target + delta))));
        const m = motion;
        if (!m.frame) m.frame = win.requestAnimationFrame(t => animate(m, t));
      }
      consume();
    }

    function sync(state, watch) {
      if (doc.hidden || state.pageKind !== 'watch' || state.watchMode !== 'fullscreen' ||
          state.url !== win.location.href || !watch?.isConnected ||
          !watch.hasAttribute('fullscreen') || watch.closest('[hidden]')) return clear();
      const player = watch.querySelector('#movie_player');
      if (!player || !doc.fullscreenElement?.contains(player)) return clear();
      if (session?.player === player && session.url === state.url && session.watch === watch) return;
      clear();
      session = { player, watch, url: state.url };
      player.setAttribute('data-propan-fullscreen-rail', '');
      player.addEventListener('wheel', onWheel, options);
      for (const type of nativeInput) player.addEventListener(type, resetInput, true);
    }

    return { sync, clear };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createFullscreenRail };
  root.PropanYouTube = root.PropanYouTube || {};
  if (root.document) root.PropanYouTube.fullscreenRail = createFullscreenRail(root, root.document);
})(typeof globalThis !== 'undefined' ? globalThis : this);
