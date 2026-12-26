(function (root) {
  'use strict';

  const ns = root.PropanYouTube;
  if (!ns || !ns.config || !ns.pageState || !ns.geometry || !ns.lifecycle) {
    return;
  }

  if (root.__propanYoutubeController) {
    return;
  }

  const controller = ns.lifecycle.createLifecycle({
    win: root,
    doc: root.document,
    pageState: ns.pageState,
    geometry: ns.geometry,
    fullscreenRail: ns.fullscreenRail,
    playerSync: typeof ns.playerSync === 'function' ? ns.playerSync : null
  });

  root.__propanYoutubeController = controller;
  controller.start();
})(typeof globalThis !== 'undefined' ? globalThis : this);
