(function () {
  'use strict';

  const api = globalThis.browser || globalThis.chrome;
  const message = key => api?.i18n?.getMessage?.(key) || '';
  const language = api?.i18n?.getUILanguage?.() || message('@@ui_locale');
  document.documentElement.lang = /^ru([-_]|$)/i.test(language) ? 'ru' : 'en';

  for (const element of document.querySelectorAll('[data-i18n]')) {
    const translation = message(element.dataset.i18n);
    if (translation) element.textContent = translation;
    else element.lang = 'en';
  }

  const manifest = api?.runtime?.getManifest?.();
  const version = manifest?.version;
  if (typeof version === 'string' && /^\d+(?:\.\d+)*$/.test(version)) {
    const name = typeof manifest.version_name === 'string' && manifest.version_name.trim();
    document.getElementById('number').textContent =
      name && name !== version ? `${name} (${version})` : version;
    document.getElementById('version').hidden = false;
  }
  const main = document.querySelector('main');
  // Firefox can clip its 600px popup below the toolbar on short displays.
  const room = Math.floor(globalThis.screen?.availHeight * .8);
  if (room > 0 && room < 600) main.style.maxHeight = room + 'px';
  main.hidden = false;
})();
