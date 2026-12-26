// Loaded only after the test server's nonce and document URL have been verified.
(function () {
  const $ = s => document.querySelector(s);
  function rect(el) {
    const {x,y,width,height}=(typeof el==='string'?$(el):el).getBoundingClientRect();
    return {x,y,width,height};
  }
  function mount(kind, markup, guide=72) {
    document.body.innerHTML=`<style>
      body {margin:0}
      #page-manager {margin-inline-start:${guide}px}
      ytd-browse,ytd-rich-grid-renderer,ytd-two-column-browse-results-renderer,
      yt-section-list-renderer,ytd-rich-item-renderer,ytd-tabbed-page-header,
      yt-page-header-renderer,yt-page-header-view-model {display:block}
      ytd-rich-grid-renderer > #contents {display:flex;flex-wrap:wrap}
      .thumbnail {width:100%;aspect-ratio:16/9}
      #page-header.ytd-tabbed-page-header {padding-inline:107px}
      [is-rich-grid] #page-header.ytd-tabbed-page-header {padding-inline:24px}
      [is-constrained-list] #page-header-container {max-width:928px;margin:auto;padding-inline:32px}
      [is-constrained-list] #page-header {padding-inline:0}
      h1 {margin:0}
      #secondary {position:fixed;right:0;width:441px;height:100%}
      #primary,#secondary {min-height:100px}
    </style><div id="page-manager"><ytd-browse>${markup}</ytd-browse></div>`;
    apply(kind);
  }
  function apply(kind) {
    const pageRoot=$('ytd-browse');
    PropanYouTube.geometry.applyGeometry(document,{pageKind:kind,pageRoot,watchMode:'none',sidebarState:'collapsed',
      availableWidth:$('#page-manager').clientWidth,availableLeft:rect('#page-manager').x,availableHeight:innerHeight});
  }
  function home() {
    const item='<ytd-rich-item-renderer><div class="thumbnail"></div></ytd-rich-item-renderer>';
    mount('home',`<ytd-rich-grid-renderer><div id="contents">${item.repeat(15)}
      <ytd-rich-section-renderer>Shorts</ytd-rich-section-renderer>${item.repeat(2)}
      <ytd-continuation-item-renderer>More</ytd-continuation-item-renderer></div></ytd-rich-grid-renderer>
      <div id="home-container-skeleton"><div id="home-container-media"><div class="rich-grid-media-skeleton"></div></div></div>`);
    const items=Array.from(document.querySelectorAll('.thumbnail'),rect);
    return {area:rect('#page-manager'), track:rect('#contents'), skeleton:rect('#home-container-media'),
      row:items.filter(r=>r.y===items[0].y),last:items.at(-1),shelf:rect('ytd-rich-section-renderer'),
      more:rect('ytd-continuation-item-renderer'),overflow:document.documentElement.scrollWidth>innerWidth};
  }
  function heading(kind) {
    const mode=kind==='channels'?'is-constrained-list':kind==='playlists'?'is-rich-grid':'';
    const list='<div id="filter">Filter</div><div id="list">List</div>';
    mount(kind,`<div id="header"><ytd-tabbed-page-header ${mode}>
      <div id="page-header-container" class="ytd-tabbed-page-header">
      <div id="page-header" class="ytd-tabbed-page-header"><yt-page-header-renderer>
      <yt-page-header-view-model><h1>Заголовок страницы</h1></yt-page-header-view-model>
      </yt-page-header-renderer></div></div></ytd-tabbed-page-header></div>
      <ytd-two-column-browse-results-renderer ${kind==='history'?'has-secondary-column-data':''}>
      ${kind==='history'?'<div id="secondary">History controls</div>':''}
      <div id="primary">${kind==='playlists'?'<ytd-rich-grid-renderer><div id="contents" style="display:block">'+list+'</div></ytd-rich-grid-renderer>':list}</div>
      </ytd-two-column-browse-results-renderer>`);
    return {title:rect('h1'),filter:rect('#filter'),list:rect('#list'),secondary:$('#secondary')&&rect('#secondary')};
  }
  function historyList(mode='mixed', guide=72, scale=1) {
    const video='<ytd-video-renderer>Видео</ytd-video-renderer>';
    const cards='<ytm-shorts-lockup-view-model-v2 tabindex="0"><ytm-shorts-lockup-view-model>Shorts</ytm-shorts-lockup-view-model></ytm-shorts-lockup-view-model-v2>'.repeat(8);
    const row=`<div id="contents"><yt-horizontal-list-renderer>
      <div id="scroll-container"><div id="items">${cards}</div></div>
      <button id="next">Далее</button></yt-horizontal-list-renderer></div>`;
    const shelf=mode==='shorts'?
      `<ytd-shelf-renderer><div id="dismissible"><div class="grid-subheader">Shorts</div>${row}</div></ytd-shelf-renderer>`:
      `<ytd-reel-shelf-renderer><div id="header">Shorts</div>${row}</ytd-reel-shelf-renderer>`;
    const group=(date,body)=>`<ytd-item-section-renderer>
      <div id="header"><ytd-item-section-header-renderer><h2 id="title"><span>${date}</span></h2>
      </ytd-item-section-header-renderer></div><div id="contents">${body}</div>
      </ytd-item-section-renderer>`;
    const groups=mode==='empty'?'<ytd-message-renderer>Нет записей</ytd-message-renderer>':
      mode==='loading'?'<div role="status">Загрузка…</div>':
      group('Сегодня',mode==='music'?video:mode==='shorts'?shelf:shelf+video)+group('Вчера',video+video);
    mount('history',`<style>
      ytd-browse {font-size:${16*scale}px}
      ytd-section-list-renderer,ytd-item-section-renderer,ytd-video-renderer,
      yt-horizontal-list-renderer,ytd-message-renderer,#title span {display:block}
      #filter {display:flex;flex-wrap:wrap;gap:8px;padding-block:12px}
      button,input {font:inherit;min-height:32px;max-width:100%;box-sizing:border-box}
      #secondary {padding:12px 28px 0}
      #secondary button {display:block;min-height:40px;margin-top:16px}
      ytd-item-section-header-renderer {display:flex}
      #title {margin:0;padding:24px 0 8px;font-size:1.25em;line-height:1.4}
      ytd-reel-shelf-renderer,ytd-shelf-renderer,#dismissible {display:flex;flex-direction:column}
      ytd-reel-shelf-renderer > div,#dismissible > div {margin-top:24px}
      #scroll-container {overflow-x:auto;margin-top:-12px}
      #items {padding-top:12px}
      ytm-shorts-lockup-view-model-v2 {height:180px}
      ytm-shorts-lockup-view-model {display:inline-block}
      ytd-video-renderer {margin-top:16px;min-height:120px}
      ytd-video-renderer:last-child {margin-bottom:16px}
    </style><div id="header"><h1>История просмотра</h1></div>
    <ytd-two-column-browse-results-renderer has-secondary-column-data>
      <div id="secondary"><input type="search" aria-label="Поиск в истории">
        <button>Очистить историю просмотра</button><button>Не сохранять историю просмотра</button>
        <button>Управление историей</button><button>Комментарии</button></div>
      <div id="primary"><ytd-section-list-renderer><div id="header-container">
        <div id="filter"><button>Все</button><button>Shorts</button><button>Музыка</button></div></div>
        <div id="contents">${groups}</div></ytd-section-list-renderer></div>
    </ytd-two-column-browse-results-renderer>`,guide);
    window.scrollTo(0,0);
    if($('#next')) $('#next').onclick=()=>{const port=$('#scroll-container');port.scrollLeft=port.scrollWidth;};
    const boxes=s=>Array.from(document.querySelectorAll(s),rect);
    return {title:rect('h1'),filter:rect('#filter button'),dates:boxes('#title span'),
      shelf:boxes('ytd-reel-shelf-renderer > #header,.grid-subheader')[0],
      card:boxes('#items ytm-shorts-lockup-view-model')[0],videos:boxes('ytd-video-renderer'),
      area:rect('ytd-two-column-browse-results-renderer'),controls:rect('#secondary'),
      search:rect('input'),status:boxes('ytd-message-renderer,[role=status]')[0],
      overflow:document.documentElement.scrollWidth>innerWidth};
  }
  function masthead() {
    document.body.innerHTML=`<style>
      body {margin:0;height:160vh}
      ytd-masthead {position:fixed;inset:0 0 auto;height:56px;background:#eee}
      #buttons {display:flex;align-items:center;height:100%;justify-content:end;padding-right:16px;gap:12px}
      button {min-height:36px}
      #avatar-btn {width:48px}
      #create {width:118px}
      ytd-notification-topbar-button-renderer {width:40px}
      tp-yt-iron-dropdown {position:fixed}
      ytd-multi-page-menu-renderer {display:flex;flex-direction:column;width:300px;background:#eee}
      [menu-style$="-creation"] {width:max-content;max-width:300px}
      #spinner {display:grid;place-items:center;height:713px;width:300px}
      #container {overflow:auto}
      #header,#sections,#submenu {min-height:54px}
      [hidden] {display:none!important}
    </style>
    <ytd-masthead><div id="buttons">
      <yt-button-view-model><div id="button"><button id="create">Создать</button></div></yt-button-view-model>
      <ytd-notification-topbar-button-renderer></ytd-notification-topbar-button-renderer>
      <ytd-topbar-menu-button-renderer><button id="avatar-btn">A</button></ytd-topbar-menu-button-renderer>
    </div></ytd-masthead>
    <ytd-popup-container><tp-yt-iron-dropdown style="top:11px;left:44px">
      <div id="contentWrapper"></div></tp-yt-iron-dropdown></ytd-popup-container>`;
    let opener;
    function close() {
      $('#contentWrapper').replaceChildren();
      opener?.focus();
    }
    for(const [selector,kind] of [['#create','creation'],['#avatar-btn','account']]){
      $(selector).onclick=e=>{
        opener=e.currentTarget;
        panel(kind);
        $('ytd-multi-page-menu-renderer').focus();
      };
    }
    document.onkeydown=e=>{if(e.key==='Escape')close()};
    document.onclick=e=>{if(!e.target.closest('ytd-masthead,tp-yt-iron-dropdown'))close()};
  }
  function panel(stage, reuse=false) {
    const wrapper=$('#contentWrapper');
    const menu=reuse && wrapper.firstElementChild || document.createElement('ytd-multi-page-menu-renderer');
    const account=stage==='account', main=stage==='main', sub=stage==='submenu';
    const style=main||sub?'system':stage;
    menu.tabIndex=-1;
    menu.setAttribute('menu-style','multi-page-menu-style-type-'+style);
    menu.innerHTML=stage==='creation'?'<div style="width:204px;height:144px">Upload</div>':
      `<div id="spinner" class="ytd-multi-page-menu-renderer" ${account?'':'hidden'}>◌</div>
       <div id="header" ${account||sub?'hidden':''}>${main||sub?'<ytd-active-account-header-renderer>Account</ytd-active-account-header-renderer>':''}</div>
       <div id="container" ${account||sub?'hidden':''}><div id="sections">Menu</div></div>
       <div id="submenu" class="ytd-multi-page-menu-renderer" ${sub?'':'hidden'}>${sub?'<div style="height:175px">Theme</div>':''}</div>`;
    if(menu.parentElement!==wrapper)wrapper.replaceChildren(menu);
    return measure();
  }
  function measure(){
    const menu=$('#contentWrapper > *');
    return {box:rect(menu), wrapper:rect('#contentWrapper'), avatar:rect('#avatar-btn'),create:rect('#create'),
      masthead:rect('ytd-masthead'),focus:document.activeElement===menu};
  }
  window.fixture={home,heading,historyList,masthead,panel,measure,rect,mount,apply};
})();
