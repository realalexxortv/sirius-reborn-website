/* Sirius Reborn site: History API router (with #/ legacy support) + renderers for the news panel. */
(function () {
  'use strict';

  var esc = SR.escapeHtml;
  var view = document.getElementById('view');
  var titleEl = document.getElementById('panel-title');
  var subEl = document.getElementById('panel-sub');
  var root = document.documentElement;
  var STATIC_EXT = /\.(?:webp|png|jpe?g|gif|svg|ico|pdf|json|xml|txt|zip|exe|iso|mp4|webm|css|js)$/i;

  function asset(p) { return SR.resolveUrl(p, '/'); }

  var state = { settings: null, posts: null, navmap: null };
  var mapCleanup = null;

  // ---------------------------------------------------------------- layout
  // The footer panels are the mockup's 1712px strip scaled to the column
  // width; the page reserves the footer's height at the bottom.
  var footerInner = document.querySelector('.footer-inner');
  var footer = document.querySelector('.site-footer');
  function fit() {
    var compact = root.clientWidth < 900;
    root.classList.toggle('compact', compact);
    if (!compact) root.style.setProperty('--fz', footerInner.clientWidth / 1712);
    root.style.setProperty('--footer-h', (compact ? 0 : footer.offsetHeight) + 'px');
    sizeSubtitle();
  }
  addEventListener('resize', fit);

  // Subtitle rules span the width of the heading, as in the mockup.
  function sizeSubtitle() {
    if (root.classList.contains('compact')) return;
    var w = titleEl.offsetWidth;
    titleEl.parentNode.style.setProperty('--title-w', Math.max(w, 380) + 'px');
  }

  // ---------------------------------------------------------------- data
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
      return r.json();
    });
  }

  function loadSettings() {
    return getJSON('/content/settings.json').then(function (s) {
      state.settings = s;
      applySettings(s);
    });
  }

  function loadPosts() {
    if (state.posts) return Promise.resolve(state.posts);
    return getJSON('/content/news.json').then(function (d) {
      state.posts = SR.sortPosts((d.posts || []).filter(function (p) { return !p.draft; }));
      return state.posts;
    });
  }

  function get(obj, path) {
    return path.split('.').reduce(function (o, k) { return o && o[k]; }, obj);
  }

  function applySettings(s) {
    document.querySelectorAll('[data-setting]').forEach(function (el) {
      var v = get(s, el.getAttribute('data-setting'));
      if (v != null) el.textContent = String(v).replace('{year}', new Date().getFullYear());
    });
    var pct = Math.max(0, Math.min(100, +get(s, 'status.percent') || 0));
    document.getElementById('status-pct').textContent = Math.round(pct);
    requestAnimationFrame(function () {
      document.querySelector('.ring-fill').style.strokeDasharray = pct + ' 100';
    });
    document.querySelectorAll('[data-link]').forEach(function (a) {
      var url = get(s, 'links.' + a.getAttribute('data-link'));
      // "/wiki/" or legacy "#/wiki" open in place
      var internal = url && (url[0] === '/' || url.indexOf('#/') === 0);
      if (internal) {
        a.removeAttribute('target');
        a.removeAttribute('rel');
        url = SR.cleanPath(url);
      } else {
        a.target = '_blank';
      }
      if (url) { a.href = url; a.removeAttribute('aria-disabled'); a.title = ''; }
      else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); a.title = 'Coming soon'; }
    });
  }

  // --------------------------------------------------------------- funding
  // The funding worker (funding/, settings funding.api): the goals and the last backers. No API or no answer: nothing shown.
  // Uses default fetch caching so the worker's Cache-Control (30 s) avoids re-fetching on navigation.
  function loadFunding() {
    var api = get(state.settings, 'funding.api');
    if (!api) return Promise.resolve(null);
    return fetch(api.replace(/\/+$/, '') + '/funding').then(function (r) {
      if (!r.ok) throw new Error('funding: HTTP ' + r.status);
      return r.json();
    }).catch(function (e) { console.error(e); return null; });
  }

  function money(v, cur) {
    try {
      return new Intl.NumberFormat('en', { style: 'currency', currency: cur, minimumFractionDigits: v % 1 ? 2 : 0 }).format(v);
    } catch (e) { return v + ' ' + cur; }
  }

  function isGoalReached(g) {
    return Boolean(g && (g.reached || g.raised >= g.target));
  }

  function goalHtml(g) {
    var pct = Math.min(100, 100 * g.raised / g.target);
    var reached = isGoalReached(g);
    return '<div class="fund-goal' + (reached ? ' is-reached' : '') + '">' +
      '<div class="fund-head"><h3>' + esc(g.label) +
        (reached ? '<span class="fund-badge">Reached</span>' : '') + '</h3>' +
        '<span class="fund-sum"><b>' + esc(money(g.raised, g.currency)) + '</b> of ' + esc(money(g.target, g.currency)) +
        (g.monthly ? ' this month' : '') + '</span></div>' +
      '<div class="fund-bar" role="progressbar" aria-label="' + esc(g.label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '">' +
        '<i style="width:' + pct + '%"></i></div></div>';
  }

  function reachedGoalsHtml(list) {
    if (!list.length) return '';
    return '<details class="fund-reached">' +
      '<summary>Reached goals <span class="fund-reached-count">(' + list.length + ')</span></summary>' +
      '<ul>' + list.map(function (g) {
        return '<li><span class="fund-check" aria-hidden="true">\u2713</span>' +
          '<span class="fund-r-label">' + esc(g.label) + '</span>' +
          '<span class="fund-r-meta">Reached \u00b7 ' + esc(money(g.target, g.currency)) + '</span></li>';
      }).join('') + '</ul></details>';
  }

  var SOURCES = { kofi: 'Ko-fi', patreon: 'Patreon', manual: '' };
  function fundingHtml(f) {
    var d = function (iso) { var p = SR.dateParts(iso); return p.month + ' ' + p.day; };
    var active = f.goals.filter(function (g) { return !g.archived; });
    var reached = f.goals.filter(function (g) { return g.archived; });
    return '<section class="funding">' + active.map(goalHtml).join('') +
      reachedGoalsHtml(reached) +
      '<div class="fund-backers"><h3>The Crew</h3>' +
      '<p class="fund-invite">Join the crew and your name goes up here, next to everyone keeping Sirius online.' +
        (f.backers.length ? '' : ' Nobody here yet: be the first.') + '</p>' +
      (f.backers.length ? '<ol>' + f.backers.map(function (b) {
        var via = SOURCES[b.source];
        return '<li><b>' + esc(b.name) + '</b><small>' + (via ? esc(via) + ' \u00b7 ' : '') + esc(d(b.at)) + '</small></li>';
      }).join('') + '</ol>' : '') +
      fundTotalHtml(f.total) +
      '</div></section>';
  }

  // Under the crew: everything given so far and by how many (none yet, or an older worker without it: nothing)
  function fundTotalHtml(t) {
    if (!t || !(t.amount > 0)) return '';
    return '<p class="fund-total">Together, <b>' + t.people + (t.people === 1 ? ' backer has' : ' backers have') + '</b> given <b>' +
      esc(money(t.amount, t.currency)) + '</b> so far. Thank you!</p>';
  }

  // Above the timeline: the current active goal (first unreached non-archived goal, else first non-archived), one line, to the Donate page.
  function fundingStripHtml(f) {
    if (!f || !f.goals || !f.goals.length) return '';
    var g = f.goals.find(function (x) { return !x.archived && !isGoalReached(x); }) ||
            f.goals.find(function (x) { return !x.archived; }) ||
            f.goals[0];
    if (!g) return '';
    var pct = Math.min(100, 100 * g.raised / g.target);
    var reached = isGoalReached(g);
    return '<a class="fund-strip' + (reached ? ' is-reached' : '') + '" href="/donate/"><span>' + esc(g.label) +
      (reached ? '<span class="fund-badge">Reached</span>' : '') + '</span>' +
      '<span class="fund-bar"><i style="width:' + pct + '%"></i></span>' +
      '<b>' + esc(money(g.raised, g.currency)) + ' / ' + esc(money(g.target, g.currency)) + '</b></a>';
  }

  // ------------------------------------------------------------ renderers
  function setHead(title, sub, docTitle) {
    titleEl.textContent = title;
    subEl.textContent = sub || '';
    subEl.parentNode.style.visibility = sub ? '' : 'hidden';
    document.title = (docTitle ? docTitle + ' | ' : '') + 'Sirius Reborn | Reimagining of the 2003 Classic';
    sizeSubtitle();
  }

  function entryHtml(p) {
    var d = SR.dateParts(p.date);
    var href = '/news/' + encodeURIComponent(p.slug) + '/';
    var img = p.image
      ? '<img class="pic" src="' + esc(asset(p.image)) + '" alt="" loading="lazy">'
      : '<span class="pic"></span>';
    return '<article class="entry">' +
      '<img class="dot" src="/assets/ui/timeline-dot.png" alt="">' +
      '<time class="date" datetime="' + esc(p.date) + '">' + esc(d.month) + ' ' + esc(d.day) + ', ' + esc(d.year) + '</time>' +
      '<a class="thumb" href="' + href + '" tabindex="-1" aria-hidden="true">' + img +
        '<img class="ring" src="/assets/ui/thumb-ring.png" alt=""></a>' +
      '<div class="text">' +
        '<h2><a href="' + href + '">' + esc(p.title) + '</a></h2>' +
        '<p class="excerpt">' + esc(p.excerpt) + '</p>' +
        '<div class="meta">' + (p.tag ? '<span class="tag">' + esc(p.tag) + '</span>' : '<span></span>') +
          '<a class="more" href="' + href + '">Read more</a></div>' +
      '</div></article>';
  }

  function renderTimeline() {
    setHead('Development News Timeline', 'The Journey to Rebirth');
    return Promise.all([loadPosts(), loadFunding()]).then(function (r) {
      var posts = r[0];
      var end = (state.settings && state.settings.timelineFooter) || '';
      view.innerHTML = fundingStripHtml(r[1]) + (posts.length
        ? '<div class="timeline">' + posts.map(entryHtml).join('') + '</div>' +
          (end ? '<p class="timeline-end">' + esc(end) + '</p>' : '')
        : '<p class="empty">No news yet. Stay tuned.</p>');
    });
  }

  // Discussion happens on the community Discord rather than in on-site comments.
  function discussHtml() {
    var url = get(state.settings, 'links.discord');
    if (!url) return '';
    return '<aside class="discuss">' +
      '<p>Thoughts on this update? Join the conversation with the community.</p>' +
      '<a class="discuss-btn" href="' + esc(url) + '" target="_blank" rel="noopener">' +
        '<img src="/assets/ui/hub-discord.png" alt="" width="40" height="40">Discuss on Discord</a>' +
    '</aside>';
  }

  function renderPost(slug) {
    return loadPosts().then(function (posts) {
      var p = posts.filter(function (x) { return x.slug === slug; })[0];
      if (!p) return renderNotFound();
      setHead('Development News', p.tag || 'The Journey to Rebirth', p.title);
      view.innerHTML = '<article class="post">' +
        '<a class="more back" href="/">Back to timeline</a>' +
        '<div class="post-meta"><time datetime="' + esc(p.date) + '">' + esc(SR.formatDate(p.date)) + '</time>' +
          (p.tag ? '<span class="tag">' + esc(p.tag) + '</span>' : '') + '</div>' +
        '<h2 class="post-title">' + esc(p.title) + '</h2>' +
        (p.image && p.showImage !== false ? '<figure class="post-hero" hidden><img src="' + esc(asset(p.image)) + '" alt=""></figure>' : '') +
        '<div class="md">' + SR.renderMarkdown(p.body || p.excerpt || '', '/') + '</div>' +
        discussHtml() +
      '</article>';
      // Timeline thumbnails are often small; only show a hero image when it's big enough.
      var hero = view.querySelector('.post-hero');
      if (hero) hero.querySelector('img').onload = function () { if (this.naturalWidth >= 480) hero.hidden = false; };
    });
  }

  var pageCache = {};
  function renderPage(name) {
    var load = pageCache[name] || (pageCache[name] = fetch('/content/pages/' + name + '.md', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }));
    return Promise.all([load, name === 'donate' ? loadFunding() : null]).then(function (r) {
      var fm = SR.parseFrontMatter(r[0]);
      setHead(fm.meta.title || name, fm.meta.subtitle || '', fm.meta.title || name);
      view.innerHTML = '<div class="page page-' + name + '">' + (r[1] ? fundingHtml(r[1]) : '') +
        '<div class="md">' + SR.renderMarkdown(fm.body, '/') + '</div></div>';
      if (name === 'gallery') return renderGalleryShots(view.querySelector('.page'));
    });
  }

  // The gallery: the game's loading screens with the title card (content/gallery.json, newest first), written by the
  // game repo's wiki update, so each update adds the new ones.
  function renderGalleryShots(page) {
    return fetch('/content/gallery.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      page.insertAdjacentHTML('beforeend', '<div class="gallery-grid">' + list.map(function (e) {
        var imgUrl = asset(e.image);
        return '<figure class="gallery-shot"><a href="' + esc(imgUrl) + '" target="_blank" rel="noopener">' +
          '<img src="' + esc(imgUrl) + '" alt="Sirius Reborn" loading="lazy"></a></figure>';
      }).join('') + '</div>');
    });
  }

  // --------------------------------------------------------------- roadmap
  // content/roadmap.json, written by the game repo's release update: the phase under way, its areas and in each the
  // issues labelled public (open or done). Drawn as a route: one waypoint per area, its ring the area's share done.
  // Below it the future: the public issues planned after the phase and later, one group each, without rings.
  function chips(items, cls) {
    return '<ul class="rm-chips">' + items.map(function (i) {
      return '<li class="rm-chip' + cls + (i.done ? ' done' : '') + '">' + esc(i.title) + (i.done ? '<span class="sr"> (done)</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function renderRoadmap() {
    return getJSON('/content/roadmap.json').then(function (r) {
      setHead('Roadmap', r.phase + ' \u00b7 ' + r.percent + '% Complete', 'Roadmap');
      var stops = (r.areas || []).map(function (a) {
        var done = a.items.filter(function (i) { return i.done; }).length;
        var pct = Math.round(100 * done / a.items.length);
        return '<section class="rm-stop">' +
          '<div class="rm-ring" role="img" aria-label="' + pct + '% done"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="22"/>' +
          '<circle class="rm-ring-fill" cx="26" cy="26" r="22" pathLength="100" stroke-dasharray="' + pct + ' 100"/></svg>' +
          '<span>' + pct + '%</span></div>' +
          '<div class="rm-stop-head"><h2>' + esc(a.name) + '</h2><span class="rm-count">' + done + ' of ' + a.items.length + ' done</span></div>' +
          chips(a.items, '') + '</section>';
      }).join('');
      var count = function (n) { return n + (n === 1 ? ' item' : ' items'); };
      var later = (r.future || []).map(function (g) {
        var n = g.areas.reduce(function (s, a) { return s + a.items.length; }, 0);
        return '<section class="rm-group"><div class="rm-stop-head"><h3>' + esc(g.name) + '</h3><span class="rm-count">' + count(n) +
          '</span></div><div class="rm-areas">' + g.areas.map(function (a) {
            return '<div class="rm-area"><div class="rm-stop-head"><h4>' + esc(a.name) + '</h4><span class="rm-count">' +
              count(a.items.length) + '</span></div>' + chips(a.items, ' later') + '</div>';
          }).join('') + '</div></section>';
      }).join('');
      view.innerHTML = '<div class="rm">' +
        '<div class="rm-intro"><p>What is left before ' + esc(r.phase) + ', area by area: the bigger items only, bug fixes are in the ' +
          '<a href="/">patch notes</a>. It is updated with every release.</p>' +
          '<p class="rm-legend"><span><i class="o"></i>Planned</span><span><i class="d"></i>Done</span></p></div>' +
        (stops ? '<div class="rm-route">' + stops + '</div>' : '<p class="empty">The roadmap is being written. Stay tuned.</p>') +
        (later ? '<div class="rm-future"><h2>Future Roadmap</h2><p>What comes after ' + esc(r.phase) + ' and further out. ' +
          'These are plans and ideas, not promises: the order can change.</p><div class="rm-later">' + later + '</div></div>' : '') +
        '<p class="rm-meta">As of ' + esc(r.release) + ' \u00b7 ' + esc(SR.formatDate(r.date)) + '</p></div>';
    });
  }

  // ------------------------------------------------------------------ wiki
  // content/wiki/<kind>.json, filled by the game repo's wiki update PRs. Values marked og come from the original game's
  // data and get SR.ogIcon(); summary and body are our own text from the CMS.
  var wikiCache = {};
  function loadWiki(kind) {
    return wikiCache[kind] || (wikiCache[kind] = getJSON('/content/wiki/' + kind + '.json').then(function (d) {
      return (d.entries || []).filter(function (e) { return !e.hidden; });
    }, function () { return []; }));
  }

  var HOUSE_ORDER = ['Liberty', 'Bretonia', 'Rheinland', 'Kusari', 'Border Worlds', 'Edge Worlds', 'Independent Worlds', 'Independents'];
  var GROUPED_KINDS = { ships: 'Independents', planets: 'Independent Worlds', stations: 'Independent Worlds' };
  var WIKI_HUB_META = {
    ships:    { blurb: 'Fighters, freighters, transports and capital ships by house', cover: 'defender' },
    systems:  { blurb: 'Rebuilt Sirius star systems', cover: 'new-york' },
    planets:  { blurb: 'Landable worlds and uninhabited planets by space', cover: 'planet-manhattan' },
    stations: { blurb: 'Dockable stations, outposts and shipyards by house', cover: 'baltimore-shipyard' },
    weapons:  { blurb: 'Gun lines, turrets, signature Epics, Legendaries, missiles, torpedoes and mines', cover: 'justice' },
    guides:   { blurb: 'How Danger levels, the Armory, Legendary Workshop, loot, contracts and ship customization work', cover: 'armory-weapon-engineering' }
  };

  function wikiKind(key) { return SR.WIKI_KINDS.filter(function (k) { return k.key === key; })[0]; }

  function wikiCardHtml(kind, e) {
    var img = e.images && e.images[0];
    var epic = kind === 'weapons' && e.epic;
    var legendary = kind === 'weapons' && e.legendary;
    var cls = 'wiki-card' + (legendary ? ' wiki-card-legendary' : epic ? ' wiki-card-epic' : '');
    var tag = legendary ? '<span class="wiki-legendary-tag">Legendary</span>'
      : epic ? '<span class="wiki-epic-tag">Signature Epic</span>' : '';
    return '<a class="' + cls + '" href="/wiki/' + kind + '/' + encodeURIComponent(e.id) + '/">' +
      (img ? '<img src="' + esc(asset(img)) + '" alt="" loading="lazy">' : '<span class="wiki-noimg"></span>') +
      tag +
      '<b>' + esc(e.name) + '</b>' + (e.subtitle ? '<small>' + esc(e.subtitle) + '</small>' : '') + '</a>';
  }

  function wikiSubNavHtml(activeKey) {
    return '<nav class="wiki-tabs" aria-label="Wiki categories">' +
      SR.WIKI_KINDS.map(function (k) {
        return '<a href="/wiki/' + k.key + '/"' + (k.key === activeKey ? ' aria-current="page"' : '') + '>' + esc(k.title) + '</a>';
      }).join('') + '</nav>';
  }

  function wikiWeaponSubtabsHtml(active) {
    return '<nav class="wiki-subtabs" aria-label="Weapons views">' +
      '<a href="/wiki/weapons/"' + (active === 'list' ? ' aria-current="page"' : '') + '>All Weapons</a>' +
      '<a class="wiki-subtab-epic" href="/wiki/weapons/affixes/"' + (active === 'affixes' ? ' aria-current="page"' : '') + '>Affixes</a>' +
      '<a class="wiki-subtab-cores" href="/wiki/weapons/cores/"' + (active === 'cores' ? ' aria-current="page"' : '') + '>Cores</a>' +
      '<a class="wiki-subtab-stabilizers" href="/wiki/weapons/stabilizers/"' + (active === 'stabilizers' ? ' aria-current="page"' : '') + '>Stabilizers</a>' +
      '<a class="wiki-subtab-protocols" href="/wiki/weapons/protocols/"' + (active === 'protocols' ? ' aria-current="page"' : '') + '>Protocols</a>' +
    '</nav>';
  }

  function groupWeaponsByLine(list) {
    var byLine = {};
    list.forEach(function (e) {
      var key = e.line || e.id;
      (byLine[key] || (byLine[key] = [])).push(e);
    });
    var groups = Object.keys(byLine).map(function (key) {
      var arr = byLine[key].slice().sort(function (a, b) {
        if (!!a.epic !== !!b.epic) return a.epic ? 1 : -1;
        if (!!a.turret !== !!b.turret) return a.turret ? 1 : -1;
        return (a.name || '').localeCompare(b.name || '');
      });
      return { lead: arr[0].name || '', entries: arr };
    });
    groups.sort(function (a, b) { return a.lead.localeCompare(b.lead); });
    return groups;
  }

  function groupByHouse(list, kindKey) {
    var fallback = GROUPED_KINDS[kindKey] || 'Independents';
    var byHouse = {};
    list.forEach(function (e) {
      var h = e.house || fallback;
      (byHouse[h] || (byHouse[h] = [])).push(e);
    });
    var order = HOUSE_ORDER.concat(Object.keys(byHouse).filter(function (h) { return HOUSE_ORDER.indexOf(h) < 0; }));
    return order.filter(function (h) { return byHouse[h] && byHouse[h].length; }).map(function (h) {
      return {
        house: h,
        id: 'wiki-group-' + kindKey + '-' + SR.slugify(h),
        entries: byHouse[h].slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); })
      };
    });
  }

  function wikiJumpHtml(items, label) {
    if (items.length < 2) return '';
    return '<nav class="wiki-jump" aria-label="' + esc(label) + '">' + items.map(function (it) {
      return '<button type="button" data-scroll="' + esc(it.id) + '">' + esc(it.title) +
        '<span>' + it.count + '</span></button>';
    }).join('') + '</nav>';
  }

  function joinRegions(list) {
    if (!list || !list.length) return '';
    if (list.length === 1) return list[0];
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  function ogLegendHtml() {
    return '<p class="og-legend">' + SR.ogIcon() + '<span>' + esc(SR.OG_TITLE) + '</span></p>';
  }

  function renderWiki(kindKey) {
    if (!kindKey) {
      setHead('Sirius Wiki', 'Reimagined, Piece by Piece', 'Wiki');
      return Promise.all(SR.WIKI_KINDS.map(function (k) { return loadWiki(k.key); })).then(function (lists) {
        var cards = SR.WIKI_KINDS.map(function (k, i) {
          var list = lists[i];
          var meta = WIKI_HUB_META[k.key] || {};
          var pick = list.filter(function (e) { return e.id === meta.cover && e.images && e.images[0]; })[0] ||
            list.filter(function (e) { return e.images && e.images[0]; })[0];
          var img = pick && pick.images && pick.images[0];
          return '<a class="wiki-hub-card" href="/wiki/' + k.key + '/">' +
            (img ? '<img src="' + esc(asset(img)) + '" alt="" loading="lazy">' : '<span class="wiki-noimg"></span>') +
            '<div class="wiki-hub-body">' +
              '<div class="wiki-hub-head"><h2>' + esc(k.title) + '</h2><span>' + list.length + '</span></div>' +
              (meta.blurb ? '<p>' + esc(meta.blurb) + '</p>' : '') +
            '</div></a>';
        }).join('');
        view.innerHTML = '<div class="wiki">' +
          '<p class="wiki-intro">Every ship, system, planet, station and weapon rebuilt for Sirius Reborn so far. Pick a category below to browse.</p>' +
          '<div class="wiki-hub">' + cards + '</div></div>';
      });
    }
    var k = wikiKind(kindKey);
    if (!k) return Promise.resolve(renderNotFound());
    setHead(k.title, 'Sirius Wiki', k.title + ' | Wiki');
    return loadWiki(k.key).then(function (list) {
      var jump = '';
      var body = '';
      if (!list.length) {
        body = '<p class="empty">Nothing here yet. Stay tuned.</p>';
      } else if (GROUPED_KINDS[k.key]) {
        var groups = groupByHouse(list, k.key);
        jump = wikiJumpHtml(groups.map(function (g) {
          return { id: g.id, title: g.house, count: g.entries.length };
        }), 'Jump to faction');
        body = groups.map(function (g) {
          return '<div class="wiki-group" id="' + esc(g.id) + '">' +
            '<h3>' + esc(g.house) + ' <span>' + g.entries.length + '</span></h3>' +
            '<div class="wiki-grid">' + g.entries.map(function (e) { return wikiCardHtml(k.key, e); }).join('') + '</div></div>';
        }).join('');
      } else if (k.key === 'weapons') {
        var legendaries = list.filter(function (e) { return e.legendary; }).sort(function (a, b) {
          return (a.name || '').localeCompare(b.name || '');
        });
        var standard = list.filter(function (e) { return !e.legendary; });
        var lines = groupWeaponsByLine(standard);
        var linesHtml = '<div class="wiki-weapon-lines">' + lines.map(function (g) {
          return '<div class="wiki-weapon-line">' + g.entries.map(function (e) { return wikiCardHtml(k.key, e); }).join('') + '</div>';
        }).join('') + '</div>';
        if (legendaries.length) {
          jump = wikiJumpHtml([
            { id: 'wiki-group-weapons-legendary', title: 'Legendary', count: legendaries.length },
            { id: 'wiki-group-weapons-lines', title: 'Weapon Lines', count: standard.length }
          ], 'Jump to weapons group');
          body = '<div class="wiki-group wiki-group-legendary" id="wiki-group-weapons-legendary">' +
            '<h3>Legendary <span>' + legendaries.length + '</span></h3>' +
            '<div class="wiki-grid">' + legendaries.map(function (e) { return wikiCardHtml(k.key, e); }).join('') + '</div></div>' +
            '<div class="wiki-group" id="wiki-group-weapons-lines">' +
            '<h3>Weapon Lines <span>' + standard.length + '</span></h3>' +
            linesHtml + '</div>';
        } else {
          body = linesHtml;
        }
      } else if (k.key === 'guides') {
        body = '<p class="wiki-intro">In-depth pilot guides covering how Sirius Reborn&rsquo;s gameplay systems work.</p>' +
          '<div class="wiki-guides-list">' + list.map(function (e) {
            var img = e.images && e.images[0];
            return '<a class="wiki-guide-card" href="/wiki/guides/' + encodeURIComponent(e.id) + '/">' +
              (img ? '<img class="wiki-guide-thumb" src="' + esc(asset(img)) + '" alt="" loading="lazy">' : '') +
              '<div class="wiki-guide-body">' +
                '<h3>' + esc(e.name) + '</h3>' +
                (e.subtitle ? '<div class="wiki-guide-sub">' + esc(e.subtitle) + '</div>' : '') +
                (e.summary ? '<p>' + esc(e.summary) + '</p>' : '') +
                '<span class="wiki-guide-cta">Read guide &rarr;</span>' +
              '</div></a>';
          }).join('') + '</div>';
      } else {
        body = '<div class="wiki-grid">' + list.map(function (e) { return wikiCardHtml(k.key, e); }).join('') + '</div>';
      }
      view.innerHTML = '<div class="wiki">' +
        wikiSubNavHtml(k.key) +
        (k.key === 'weapons' ? wikiWeaponSubtabsHtml('list') : '') +
        jump +
        '<section class="wiki-section" id="wiki-section-' + esc(k.key) + '">' + body + '</section></div>';
      view.querySelectorAll('.wiki-jump button').forEach(function (b) {
        b.addEventListener('click', function () {
          var target = document.getElementById(b.getAttribute('data-scroll'));
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });
    });
  }

  function renderWikiAffixes() {
    setHead('Weapon Affixes', 'Sirius Wiki · Weapons', 'Weapon Affixes | Wiki');
    return loadWiki('weapons').then(function (list) {
      var baseByLine = {};
      list.forEach(function (e) { if (e.line && !e.epic && !e.legendary && !e.turret) baseByLine[e.line] = e; });
      var byAffix = {};
      list.forEach(function (e) {
        var tr = (e.stats || []).filter(function (r) { return r.label === 'Trait'; })[0];
        if (!tr || !tr.value) return;
        var idx = tr.value.indexOf(':');
        var name = idx > 0 ? tr.value.slice(0, idx).trim() : tr.value.trim();
        var desc = idx > 0 ? tr.value.slice(idx + 1).trim() : '';
        if (!byAffix[name]) byAffix[name] = { name: name, desc: desc, weapons: [] };
        byAffix[name].weapons.push(e);
      });
      var affixes = Object.keys(byAffix).sort(function (a, b) { return a.localeCompare(b); }).map(function (k) {
        var g = byAffix[k];
        g.weapons.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
        return g;
      });
      var html = affixes.map(function (a) {
        var allLeg = a.weapons.length > 0 && a.weapons.every(function (w) { return w.legendary; });
        var chips = a.weapons.map(function (w) {
          var base = w.line ? baseByLine[w.line] : null;
          return '<a class="wiki-affix-chip' + (w.legendary ? ' wiki-affix-chip-legendary' : '') + '" href="/wiki/weapons/' + encodeURIComponent(w.id) + '/">' +
            '<b>' + esc(w.name) + '</b>' + (base ? ' <span>(' + esc(base.name) + ')</span>' : '') + '</a>';
        }).join('');
        return '<section class="wiki-affix-card' + (allLeg ? ' wiki-affix-card-legendary' : '') + '">' +
          '<div class="wiki-affix-head"><h3>' + esc(a.name) + '</h3>' +
            '<span class="wiki-affix-count">' + a.weapons.length + (a.weapons.length === 1 ? ' weapon' : ' weapons') + '</span></div>' +
          (a.desc ? '<p class="wiki-affix-desc">' + esc(a.desc) + '</p>' : '') +
          '<div class="wiki-affix-weapons">' + chips + '</div></section>';
      }).join('');
      view.innerHTML = '<div class="wiki">' +
        wikiSubNavHtml('weapons') +
        wikiWeaponSubtabsHtml('affixes') +
        '<p class="wiki-intro">Signature Epic and Legendary weapon bonuses and every gun that carries them.</p>' +
        (html ? '<div class="wiki-affixes">' + html + '</div>' : '<p class="empty">No weapon affixes yet.</p>') + '</div>';
    });
  }

  var armoryCache = null;
  function loadArmory() {
    return armoryCache || (armoryCache = getJSON('/content/wiki/armory.json').catch(function () {
      return { cores: [], stabilizers: [], protocols: [] };
    }));
  }

  function armoryParagraphsHtml(text) {
    return String(text || '').split(/\n\n+/).map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
      return '<p class="wiki-armory-body">' + esc(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function armoryRarityClass(rarity) {
    return 'rarity-' + String(rarity || 'common').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function armorySourceHtml(text) {
    return esc(text).replace(/Danger\s+\d+\+/g, function (m) {
      return '<a class="wiki-inline-link" href="/wiki/guides/danger-levels/">' + m + '</a>';
    });
  }

  function renderWikiArmory(section) {
    var meta = {
      cores: {
        title: 'Weapon Cores',
        intro: 'Offense and Utility Weapon Cores install into weapon sockets at the Hangar Armory Workbench. Each craft advances a core from Grade I to Grade V (or Grade VI Overclocked) while spending Frame Tolerance. Tractoring cores deposits them straight into your Armory bank with zero cargo volume.'
      },
      stabilizers: {
        title: 'Armory Stabilizers',
        intro: 'Optional modifiers slotted to the left of the core selector on the Armory Workbench. A Stabilizer is consumed alongside your next core craft to protect Frame Tolerance, preserve roll percentiles, mutate cores, weld a core into the frame, or overclock a core past Grade V.'
      },
      protocols: {
        title: 'Armory Protocols',
        intro: 'Macro weapon operations slotted to the right of the core selector on the Armory Workbench. Protocols extract cores, recalibrate rolled values, strip unwanted cores, rewire socket layouts, transfer mods to a higher-Mark chassis, or duplicate a finished weapon.'
      }
    }[section];
    setHead(meta.title, 'Sirius Wiki · Weapons', meta.title + ' | Wiki');
    return loadArmory().then(function (armory) {
      var content = '';
      if (section === 'cores') {
        var list = armory.cores || [];
        var sides = [
          { key: 'Offense', title: 'Offense Cores', cls: 'wiki-armory-offense', note: 'Install into the left-hand Offense sockets of the Workbench.' },
          { key: 'Utility', title: 'Utility Cores', cls: 'wiki-armory-utility', note: 'Install into the right-hand Utility sockets of the Workbench.' }
        ];
        content = sides.map(function (s) {
          var items = list.filter(function (c) { return c.side === s.key; });
          if (!items.length) return '';
          var cards = items.map(function (c) {
            var grades = (c.grades || []).map(function (g) {
              var oc = g.grade === 'OC' ? ' is-oc' : '';
              return '<span class="wiki-armory-grade' + oc + '"><b>' + esc(g.grade) + '</b> ' + esc(g.range) + '</span>';
            }).join('');
            var leadText = String(c.description || '').split(/\n\n+/)[0] || '';
            return '<article class="wiki-armory-card ' + s.cls + '">' +
              (c.icon ? '<img class="wiki-armory-icon" src="' + esc(asset(c.icon)) + '" alt="" loading="lazy">' : '') +
              '<div class="wiki-armory-main">' +
                '<div class="wiki-armory-head">' +
                  '<div class="wiki-armory-title">' +
                    (c.code ? '<span class="wiki-armory-code">' + esc(c.code) + '</span>' : '') +
                    '<h3>' + esc(c.name) + '</h3>' +
                  '</div>' +
                  '<div class="wiki-armory-badges">' +
                    '<span class="wiki-armory-badge ' + s.cls + '">' + esc(c.side) + '</span>' +
                    '<span class="wiki-armory-badge ' + armoryRarityClass(c.rarity) + '">' + esc(c.rarity) + '</span>' +
                  '</div>' +
                '</div>' +
                (leadText ? '<p class="wiki-armory-body">' + esc(leadText) + '</p>' : '') +
                (grades ? '<div class="wiki-armory-grades">' + grades + '</div>' : '') +
                (c.source ? '<p class="wiki-armory-source"><b>Where to find:</b> ' + armorySourceHtml(c.source) + '</p>' : '') +
              '</div></article>';
          }).join('');
          return '<section class="wiki-armory-group">' +
            '<div class="wiki-armory-group-head"><h2>' + esc(s.title) + ' <span>' + items.length + '</span></h2>' +
            '<p>' + esc(s.note) + '</p></div>' +
            '<div class="wiki-armory-list">' + cards + '</div></section>';
        }).join('');
      } else {
        var list2 = armory[section] || [];
        var cards2 = list2.map(function (it) {
          var rCls = armoryRarityClass(it.rarity);
          return '<article class="wiki-armory-card ' + rCls + '">' +
            (it.icon ? '<img class="wiki-armory-icon" src="' + esc(asset(it.icon)) + '" alt="" loading="lazy">' : '') +
            '<div class="wiki-armory-main">' +
              '<div class="wiki-armory-head">' +
                '<h3>' + esc(it.name) + '</h3>' +
                '<div class="wiki-armory-badges">' +
                  '<span class="wiki-armory-badge ' + rCls + '">' + esc(it.rarity) + '</span>' +
                '</div>' +
              '</div>' +
              (it.summary ? '<p class="wiki-armory-summary">' + esc(it.summary) + '</p>' : '') +
              armoryParagraphsHtml(it.description) +
              (it.source ? '<p class="wiki-armory-source"><b>Where to find:</b> ' + armorySourceHtml(it.source) + '</p>' : '') +
            '</div></article>';
        }).join('');
        content = cards2 ? '<div class="wiki-armory-list">' + cards2 + '</div>' : '';
      }
      view.innerHTML = '<div class="wiki">' +
        wikiSubNavHtml('weapons') +
        wikiWeaponSubtabsHtml(section) +
        '<p class="wiki-intro">' + esc(meta.intro) + '</p>' +
        (content || '<p class="empty">Nothing here yet.</p>') + '</div>';
    });
  }

  function ogValue(row) {
    var val = Array.isArray(row.links) && row.links.length
      ? row.links.map(function (it) {
          if (!it.href) return esc(it.label);
          var href = it.href.indexOf('#/') === 0 ? SR.cleanPath(it.href) : it.href;
          return '<a class="wiki-inline-link" href="' + esc(href) + '">' + esc(it.label) + '</a>';
        }).join(', ')
      : esc(row.value);
    return val + (row.og ? ' ' + SR.ogIcon() : '');
  }

  function wikiTableHtml(t) {
    return '<div class="wiki-table-wrap"><table class="wiki-table">' +
      '<caption>' + esc(t.title) + (t.og ? ' ' + SR.ogIcon() : '') + '</caption>' +
      '<thead><tr>' + t.columns.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead>' +
      '<tbody>' + t.rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderWikiEntry(kindKey, id) {
    var k = wikiKind(kindKey);
    if (!k) return Promise.resolve(renderNotFound());
    return loadWiki(k.key).then(function (list) {
      var e = list.filter(function (x) { return x.id === id; })[0];
      if (!e) return renderNotFound();
      setHead(e.name, e.subtitle || k.one, e.name + ' | Wiki');
      var imgs = e.images || [];
      var stats = (e.stats || []).filter(function (r) { return !(k.key === 'ships' && r.label === 'Sold at'); });
      var tables = e.tables || [];
      var buyable = k.key === 'ships' && Array.isArray(e.buyableIn) ? e.buyableIn : [];
      var soldAt = k.key === 'ships' && Array.isArray(e.soldAt) ? e.soldAt : [];
      var buyableOg = e.buyableInOg !== false;
      var desc = String(e.description || '').split(/\n+/).filter(Boolean);
      var descOg = e.descriptionOg !== false;
      var hasOg = stats.some(function (r) { return r.og; }) ||
        tables.some(function (t) { return t.og; }) ||
        ((buyable.length > 0 || soldAt.length > 0) && buyableOg) ||
        (desc.length > 0 && descOg);
      var siblings = k.key === 'weapons' && e.line
        ? list.filter(function (x) { return x.line === e.line && x.id !== e.id; })
        : [];
      var lineLinkHtml = '';
      if (k.key === 'weapons' && e.legendary) {
        lineLinkHtml = '<p class="wiki-line-link wiki-line-link-legendary">Legendary weapon &middot; built in the Gun Workshop from salvaged parts</p>';
      } else if (siblings.length) {
        if (e.epic) {
          var base = siblings.filter(function (x) { return !x.epic && !x.turret; })[0] || siblings[0];
          lineLinkHtml = '<p class="wiki-line-link">Signature Epic of the <a href="/wiki/weapons/' +
            encodeURIComponent(base.id) + '/">' + esc(base.name) + '</a> line</p>';
        } else {
          var epicSib = siblings.filter(function (x) { return x.epic; })[0];
          if (epicSib) {
            var epicTrait = (epicSib.stats || []).filter(function (r) { return r.label === 'Trait'; })[0];
            lineLinkHtml = '<a class="wiki-epic-callout" href="/wiki/weapons/' + encodeURIComponent(epicSib.id) + '/">' +
              '<span class="wiki-epic-tag">Signature Epic</span>' +
              '<b>' + esc(epicSib.name) + '</b>' +
              (epicTrait ? '<small>' + esc(epicTrait.value) + '</small>' : '') +
            '</a>';
          }
        }
      }
      var buyableHtml = '';
      if (buyable.length || soldAt.length) {
        var saleChips = soldAt.map(function (s) {
          var targetHref = s.stationId ? '/wiki/stations/' + encodeURIComponent(s.stationId) + '/'
            : s.planetId ? '/wiki/planets/' + encodeURIComponent(s.planetId) + '/'
            : '';
          var sysPart = s.system
            ? (s.systemId && !targetHref
                ? ' <small>(<a class="wiki-sale-sys" href="/wiki/systems/' + encodeURIComponent(s.systemId) + '/">' + esc(s.system) + '</a>)</small>'
                : ' <small>(' + esc(s.system) + ')</small>')
            : '';
          if (targetHref) {
            return '<a class="wiki-sale-chip wiki-sale-link" href="' + targetHref + '">' +
              esc(s.base) + sysPart + '</a>';
          }
          return '<span class="wiki-sale-chip">' + esc(s.base) + sysPart + '</span>';
        }).join('');
        buyableHtml = '<div class="wiki-buyable">' +
          '<p class="wiki-buyable-head">' +
            (buyable.length ? 'Buyable in ' + esc(joinRegions(buyable)) : 'Where to buy') +
            (buyableOg ? ' ' + SR.ogIcon() : '') +
          '</p>' +
          (saleChips ? '<div class="wiki-sale-list">' + saleChips + '</div>' : '') +
        '</div>';
      }
      var mapSysId = k.key === 'systems' ? e.id : ((k.key === 'planets' || k.key === 'stations') && e.systemId ? e.systemId : '');
      var entryCls = 'wiki-entry' + (k.key === 'weapons' && e.legendary ? ' wiki-entry-legendary' : k.key === 'weapons' && e.epic ? ' wiki-entry-epic' : k.key === 'guides' ? ' wiki-entry-guide' : '');
      view.innerHTML = '<article class="' + entryCls + '">' +
        (k.key === 'guides' ? wikiSubNavHtml('guides') : '') +
        '<a class="more back" href="/wiki/' + k.key + '/">' + esc(k.title) + '</a>' +
        (mapSysId ? ' <a class="more" style="margin-left:14px" href="/map/' + encodeURIComponent(mapSysId) + '/">View on Nav Map</a>' : '') +
        (imgs.length ? '<figure class="wiki-hero"><a href="' + esc(asset(imgs[0])) + '" target="_blank" rel="noopener">' +
          '<img src="' + esc(asset(imgs[0])) + '" alt="' + esc(e.name) + '"></a></figure>' : '') +
        (imgs.length > 1 ? '<div class="wiki-thumbs">' + imgs.map(function (src, i) {
          var u = asset(src);
          return '<button type="button" data-src="' + esc(u) + '"' + (i ? '' : ' aria-current="true"') + '>' +
            '<img src="' + esc(u) + '" alt=""></button>';
        }).join('') + '</div>' : '') +
        (e.summary ? '<p class="wiki-summary">' + esc(e.summary) + '</p>' : '') +
        (e.body ? '<div class="md">' + SR.renderMarkdown(e.body, '/') + '</div>' : '') +
        ((e.epic || e.legendary) ? lineLinkHtml : '') +
        buyableHtml +
        (stats.length ? '<table class="wiki-stats"><tbody>' + stats.map(function (r) {
          return '<tr><th>' + esc(r.label) + '</th><td>' + ogValue(r) + '</td></tr>';
        }).join('') + '</tbody></table>' : '') +
        tables.map(wikiTableHtml).join('') +
        (!(e.epic || e.legendary) ? lineLinkHtml : '') +
        (desc.length ? '<section class="wiki-og-text"><h3>' +
          (descOg ? 'From the original game ' + SR.ogIcon() : 'Description') + '</h3>' +
          desc.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</section>' : '') +
        (hasOg ? ogLegendHtml() : '') +
        '<p class="wiki-meta">Added ' + esc(SR.formatDate(e.added)) +
          (e.updated && e.updated !== e.added ? ' · Updated ' + esc(SR.formatDate(e.updated)) : '') + '</p>' +
      '</article>';
      var hero = view.querySelector('.wiki-hero');
      view.querySelectorAll('.wiki-thumbs button').forEach(function (b) {
        b.addEventListener('click', function () {
          hero.querySelector('img').src = hero.querySelector('a').href = b.getAttribute('data-src');
          view.querySelectorAll('.wiki-thumbs button').forEach(function (x) { x.removeAttribute('aria-current'); });
          b.setAttribute('aria-current', 'true');
        });
      });
    });
  }

  // ---------------------------------------------------------------- nav map
  function loadNavMap() {
    if (state.navmap) return Promise.resolve(state.navmap);
    return getJSON('/content/wiki/navmap.json').then(function (d) {
      state.navmap = d;
      return d;
    });
  }

  function renderMap(systemId) {
    return loadNavMap().then(function (data) {
      if (systemId) {
        var sys = (data.systems || []).filter(function (s) { return s.id === systemId; })[0];
        setHead(sys ? sys.name : 'System Map', sys ? sys.house + ' · Nav Map' : 'Sirius Sector', (sys ? sys.name + ' | ' : '') + 'Nav Map');
      } else {
        setHead('Sirius Nav Map', 'The Sirius Sector', 'Nav Map');
      }
      view.innerHTML = '<div class="navmap-root"></div>';
      mapCleanup = SRMap.mount(view.querySelector('.navmap-root'), data, systemId || '');
    });
  }

  function renderNotFound() {
    setHead('Lost in Space', 'Signal not found', 'Not found');
    view.innerHTML = '<p class="empty">Nothing at these coordinates. <a class="more" href="/">Back to the timeline</a></p>';
  }

  // --------------------------------------------------------------- router
  function navigate(raw, replace) {
    var target = SR.cleanPath(raw);
    if (location.pathname !== target || location.hash) {
      history[replace ? 'replaceState' : 'pushState'](null, '', target);
    }
    route();
  }
  window.SRNavigate = navigate;

  function route() {
    if (mapCleanup) { mapCleanup(); mapCleanup = null; }
    // Legacy "#/..." URLs redirect seamlessly in place to clean paths
    if (location.hash && location.hash.indexOf('#/') === 0) {
      var upgraded = SR.cleanPath(location.hash);
      if (location.pathname !== upgraded || location.hash) {
        history.replaceState(null, '', upgraded);
      }
    }
    var rawPath = decodeURIComponent(location.pathname || '/').replace(/\/+$/, '') || '/';
    var parts = rawPath.split('/').filter(Boolean);
    if (parts[0] === 'support') {
      parts[0] = 'donate';
      history.replaceState(null, '', '/donate/');
    }
    var navKey = 'home', job;

    if (!parts.length) job = renderTimeline();
    else if (parts[0] === 'news' && parts[1]) job = renderPost(parts[1]);
    else if (parts[0] === 'roadmap') { navKey = 'roadmap'; job = renderRoadmap(); }
    else if (parts[0] === 'map') { navKey = 'map'; job = renderMap(parts[1]); }
    else if (parts[0] === 'wiki') {
      navKey = 'wiki';
      if (parts[1] === 'weapons' && parts[2] === 'affixes') job = renderWikiAffixes();
      else if (parts[1] === 'weapons' && (parts[2] === 'cores' || parts[2] === 'stabilizers' || parts[2] === 'protocols')) job = renderWikiArmory(parts[2]);
      else job = parts[2] ? renderWikiEntry(parts[1], parts[2]) : renderWiki(parts[1]);
    }
    else if (SR.PAGES.indexOf(parts[0]) >= 0) { navKey = parts[0]; job = renderPage(parts[0]); }
    else job = Promise.resolve(renderNotFound());

    document.querySelectorAll('.nav-btn').forEach(function (a) {
      var on = a.getAttribute('data-route') === navKey;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });

    job.catch(function (err) {
      console.error(err);
      view.innerHTML = '<p class="error">Transmission failed: ' + esc(err.message) + '</p>';
    });
    scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('#/') === 0) {
      e.preventDefault();
      navigate(href);
      return;
    }
    if (href[0] !== '/' || href.indexOf('//') === 0) return;
    if (/^\/(?:admin|overlay)(?:\/|$)/i.test(href) || STATIC_EXT.test(href.split('?')[0])) return;
    e.preventDefault();
    navigate(href);
  });

  addEventListener('popstate', route);
  addEventListener('hashchange', function () {
    if (location.hash && location.hash.indexOf('#/') === 0) route();
  });
  fit();
  if (document.fonts) document.fonts.ready.then(sizeSubtitle);
  loadSettings().catch(function (e) { console.error(e); }).then(route);
})();
