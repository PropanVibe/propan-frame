(function (root) {
  'use strict';

  /**
   * Единый источник геометрических параметров Propan YouTube (CSS px / коэффициенты).
   */
  const GEOMETRY = Object.freeze({
    contentRatio: 0.85,
    primaryRatio: 0.65,
    secondaryRatio: 0.35,
    columnGap: 24,
    gridGap: 16,
    desktopGridColumns: 4,
    maxGridColumns: 8,
    minimumGridCardWidth: 220,
    maximumGridCardWidth: 304,
    ultrawideGridThreshold: 1584,
    playerAspectRatio: 16 / 9,
    relatedThumbnailRatio: 0.30,
    relatedThumbnailMinWidth: 168,
    relatedThumbnailMaxWidth: 200,
    searchThumbnailMinWidth: 140,
    searchThumbnailMaxWidth: 320,
    mastheadHeight: 56,
    watchTopPadding: 12,
    watchVerticalChrome: 68,
    watchMaxHeightRatio: 0.80,
    watchMinViewportFallbackRatio: 0.25,
    wideListMaxWidth: 1600,
    playlistStackThreshold: 850
  });

  // Width profiles do not change Watch's accepted geometry.
  const PROFILES = Object.freeze({
    wide: Object.freeze({ ratio: 0.85, maxWidth: Infinity }),
    home: Object.freeze({ ratio: GEOMETRY.contentRatio, maxWidth: Infinity }),
    collection: Object.freeze({ ratio: 0.85, maxWidth: 1264 }),
    columns: Object.freeze({ ratio: 0.85, maxWidth: 1360 }),
    watch: Object.freeze({ ratio: 0.85, maxWidth: Infinity }),
    compact: Object.freeze({ ratio: 0.70, maxWidth: 1120, thumbnailMax: 256, thumbnailRatio: 0.25, shortsMinWidth: 180 })
  });

  function profileForPage(kind) {
    if (kind === 'watch') return 'watch';
    if (kind === 'home') return 'home';
    if (kind === 'you' || kind === 'channel' || kind === 'playlists' || kind === 'memberships') return 'collection';
    if (kind === 'history' || kind === 'playlist') return 'columns';
    if (kind === 'search' || kind === 'channels') return 'compact';
    return 'wide';
  }

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function floor2(value) {
    return Math.floor(value * 100) / 100;
  }

  /**
   * Вычисляет монотонное ограничение максимальной высоты плеера Watch по доступной
   * вертикальной области viewport (с учётом masthead 56px и верхнего отступа 12px).
   */
  function computeWatchMaxPlayerHeight(viewportHeight, cfg = GEOMETRY) {
    if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
      return Infinity;
    }
    const chrome = Number.isFinite(cfg.watchVerticalChrome) ? cfg.watchVerticalChrome : 68;
    const ratio = Number.isFinite(cfg.watchMaxHeightRatio) ? cfg.watchMaxHeightRatio : 0.80;
    const fallbackRatio = Number.isFinite(cfg.watchMinViewportFallbackRatio) ? cfg.watchMinViewportFallbackRatio : 0.25;
    const availableVertical = Math.max(0, viewportHeight - chrome);
    return Math.max(viewportHeight * fallbackRatio, availableVertical * ratio);
  }

  /**
   * Вычисляет число колонок обычной видеосетки по фактической ширине контента C
   * с точным учётом (N - 1) межкарточных промежутков gridGap.
   * Пороги переключения при min=220, max=304, gap=16:
   * 2@456, 3@692, 4@928, 5@1584, 6@1904, 7@2224, 8@2544.
   */
  function computeGridColumns(contentWidth, cfg = GEOMETRY) {
    const safeContent = Number.isFinite(contentWidth) && contentWidth > 0 ? contentWidth : 0;
    const gap = Number.isFinite(cfg.gridGap) ? cfg.gridGap : 16;
    const minCard = Number.isFinite(cfg.minimumGridCardWidth) ? cfg.minimumGridCardWidth : 220;
    const minStep = minCard + gap;
    if (minStep <= 0) {
      return 1;
    }
    const desktopCols = Number.isFinite(cfg.desktopGridColumns) ? cfg.desktopGridColumns : 4;
    const maxCols = Number.isFinite(cfg.maxGridColumns) ? cfg.maxGridColumns : desktopCols;
    const maxCard = Number.isFinite(cfg.maximumGridCardWidth) ? cfg.maximumGridCardWidth : 304;
    const maxSlot = maxCard + gap;
    const baseCols = Math.min(desktopCols, Math.max(1, Math.floor((safeContent + gap) / minStep)));
    if (maxCols > desktopCols && maxSlot > 0) {
      const ultraCols = Math.min(maxCols, Math.floor((safeContent + gap) / maxSlot));
      if (ultraCols > desktopCols) {
        return ultraCols;
      }
    }
    return baseCols;
  }

  function effectiveProfileRatio(baseRatio, profileName, availableWidth) {
    if (availableWidth <= 0) {
      return baseRatio;
    }
    const threshold = profileName === 'compact' ? 560 : 380;
    const floor = profileName === 'compact' ? 280 : 240;
    if (availableWidth >= threshold) {
      return baseRatio;
    }
    const t = Math.max(0, Math.min(1, (threshold - availableWidth) / (threshold - floor)));
    return baseRatio + (0.94 - baseRatio) * t;
  }

  /**
   * Рассчитывает целевую геометрию рабочей области по доступной ширине A (CSS px).
   */
  function computeGeometry(availableWidth, cfg = GEOMETRY, profileName = 'wide', availableHeight = 0) {
    const safeA = Number.isFinite(availableWidth) && availableWidth > 0 ? round2(availableWidth) : 0;
    const profile = PROFILES[profileName] || PROFILES.wide;
    const baseRatio = profileName === 'wide' || profileName === 'watch' ? cfg.contentRatio : profile.ratio;
    const ratio = effectiveProfileRatio(baseRatio, profileName, safeA);
    let contentWidth = round2(Math.min(safeA * ratio, profile.maxWidth));
    let usableColumnsWidth = Math.max(0, contentWidth - cfg.columnGap);
    let primaryWidth = round2(usableColumnsWidth * cfg.primaryRatio);
    let secondaryWidth = round2(usableColumnsWidth * cfg.secondaryRatio);
    let playerWidth = primaryWidth;
    let playerHeight = cfg.playerAspectRatio > 0 ? round2(playerWidth / cfg.playerAspectRatio) : 0;

    // 1.4.0 (DEF-G01): Чистый монотонный clamp по доступной вертикальной области (vh - 68px)
    // на всей области A > 0: ноль обратного сжатия, сохранение 65/35, gap=24px и 16:9.
    let watchMaxPlayerHeight = null;
    if (profileName === 'watch' && Number.isFinite(availableHeight) && availableHeight > 0 && cfg.playerAspectRatio > 0) {
      const maxPlayerH = computeWatchMaxPlayerHeight(availableHeight, cfg);
      if (playerHeight > maxPlayerH) {
        const cappedWatchW = floor2((maxPlayerH * cfg.playerAspectRatio) / cfg.primaryRatio + cfg.columnGap);
        if (cappedWatchW < contentWidth) {
          watchMaxPlayerHeight = round2(maxPlayerH);
          contentWidth = cappedWatchW;
          usableColumnsWidth = Math.max(0, contentWidth - cfg.columnGap);
          primaryWidth = round2(usableColumnsWidth * cfg.primaryRatio);
          secondaryWidth = round2(usableColumnsWidth * cfg.secondaryRatio);
          playerWidth = primaryWidth;
          playerHeight = round2(playerWidth / cfg.playerAspectRatio);
        }
      }
    }
    let gridColumns = computeGridColumns(contentWidth, cfg);
    const maxCard = Number.isFinite(cfg.maximumGridCardWidth) ? cfg.maximumGridCardWidth : 304;
    // Home adds a column as soon as the current row would exceed the card cap.
    // Keep the minimum-card breakpoints on narrow screens. Above four columns
    // even the shortest new row fits the minimum, including at 4K and beyond.
    if (profileName === 'home' && gridColumns >= cfg.desktopGridColumns) {
      gridColumns = Math.max(gridColumns, Math.ceil((contentWidth + cfg.gridGap) / (maxCard + cfg.gridGap)));
    }
    const maxTrack = gridColumns * maxCard + Math.max(0, gridColumns - 1) * cfg.gridGap;
    const gridTrackWidth = round2(Math.min(contentWidth, maxTrack));
    const gridCardWidth = gridColumns > 0
      ? round2(Math.min(maxCard, Math.max(0, (gridTrackWidth - (gridColumns - 1) * cfg.gridGap) / gridColumns)))
      : 0;
    const wideListMax = Number.isFinite(cfg.wideListMaxWidth) ? cfg.wideListMaxWidth : 1600;
    const wideListWidth = round2(Math.min(contentWidth, wideListMax));
    const stackThreshold = Number.isFinite(cfg.playlistStackThreshold) ? cfg.playlistStackThreshold : 850;
    const playlistStacked = safeA > 0 && wideListWidth < stackThreshold;
    const searchThumbFloor = Math.min(cfg.searchThumbnailMinWidth || 140, contentWidth * 0.36);
    const searchThumbnailWidth = round2(profileName === 'compact'
      ? Math.min(profile.thumbnailMax, Math.max(searchThumbFloor, contentWidth * profile.thumbnailRatio))
      : Math.min(gridCardWidth, cfg.searchThumbnailMaxWidth));
    const shortsColumns = Math.min(4, Math.max(1, Math.floor((contentWidth + cfg.gridGap) / (PROFILES.compact.shortsMinWidth + cfg.gridGap))));

    return {
      profileName,
      shortsColumns,
      availableWidth: safeA,
      contentWidth,
      primaryWidth,
      secondaryWidth,
      playerWidth,
      playerHeight,
      watchMaxPlayerHeight,
      gridColumns,
      gridCardWidth,
      gridCardMaxWidth: maxCard,
      gridTrackWidth,
      wideListWidth,
      playlistStacked,
      columnGap: cfg.columnGap,
      gridGap: cfg.gridGap,
      playerAspectRatio: cfg.playerAspectRatio,
      relatedThumbnailRatioPercent: round2(cfg.relatedThumbnailRatio * 100),
      relatedThumbnailMinWidth: cfg.relatedThumbnailMinWidth,
      relatedThumbnailMaxWidth: cfg.relatedThumbnailMaxWidth,
      searchThumbnailMaxWidth: cfg.searchThumbnailMaxWidth,
      searchThumbnailWidth
    };
  }

  const api = Object.freeze({
    GEOMETRY,
    PROFILES,
    profileForPage,
    round2,
    floor2,
    computeWatchMaxPlayerHeight,
    computeGridColumns,
    computeGeometry
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PropanYouTube = root.PropanYouTube || {};
  root.PropanYouTube.config = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
