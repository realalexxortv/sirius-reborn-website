/* Sirius Reborn interactive 2D Nav Map (Universe + rebuilt System views). */
(function () {
  'use strict';

  var esc = SR.escapeHtml;
  // Shared jump-hole visibility across Universe and System views (hidden by default on load)
  var showJumpHoles = false;

  var HOUSE_COLORS = {
    'Liberty': '#8ccdff',
    'Bretonia': '#cdc8ff',
    'Kusari': '#96dcff',
    'Rheinland': '#ffc482',
    'Edge Worlds': '#96ebc8',
    'Border Worlds': '#d7e1eb',
    'Independent Worlds': '#d7e1eb'
  };

  var MAJOR_HOUSES = [
    { prefix: 'li', name: 'LIBERTY', color: '#8ccdff' },
    { prefix: 'br', name: 'BRETONIA', color: '#cdc8ff' },
    { prefix: 'ku', name: 'KUSARI', color: '#96dcff' },
    { prefix: 'rh', name: 'RHEINLAND', color: '#ffc482' }
  ];

  // Shared image cache across mounts
  var imgCache = {};
  function go(url) {
    if (window.SRNavigate) window.SRNavigate(url);
    else location.href = url;
  }
  function loadImage(src, onLoad) {
    if (!src) return null;
    src = SR.resolveUrl(src, '/');
    var entry = imgCache[src];
    if (entry) {
      if (entry.ready) return entry.img;
      if (onLoad) entry.cbs.push(onLoad);
      return null;
    }
    var img = new Image();
    entry = { img: img, ready: false, cbs: onLoad ? [onLoad] : [] };
    imgCache[src] = entry;
    img.onload = function () {
      entry.ready = true;
      var cbs = entry.cbs.slice();
      entry.cbs.length = 0;
      cbs.forEach(function (fn) { fn(); });
    };
    img.src = src;
    return null;
  }

  function hexToRgba(hex, a) {
    if (!hex || hex[0] !== '#' || hex.length < 7) return 'rgba(140,200,255,' + a + ')';
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function sectorLabel(x, y, span) {
    var sq = span / 8;
    var col = Math.max(0, Math.min(7, Math.floor((x + span * 0.5) / sq)));
    var row = Math.max(0, Math.min(7, Math.floor((y + span * 0.5) / sq)));
    return String.fromCharCode(65 + col) + '-' + (row + 1);
  }

  function pointInPoly(px, py, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1];
      var xj = poly[j][0], yj = poly[j][1];
      if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  // Deterministic PRNG for asteroid/ice field rock scatter
  function mulberry32(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildFieldPoints(zone, idx) {
    if (zone._pts) return zone._pts;
    var poly = zone.poly;
    if (!poly || poly.length < 3) return (zone._pts = []);
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < poly.length; i++) {
      if (poly[i][0] < minX) minX = poly[i][0];
      if (poly[i][0] > maxX) maxX = poly[i][0];
      if (poly[i][1] < minY) minY = poly[i][1];
      if (poly[i][1] > maxY) maxY = poly[i][1];
    }
    var rand = mulberry32(1337 + idx * 7919);
    var pts = [];
    var target = 110;
    var tries = 0;
    while (pts.length < target && tries < target * 6) {
      tries++;
      var x = minX + rand() * (maxX - minX);
      var y = minY + rand() * (maxY - minY);
      if (pointInPoly(x, y, poly)) {
        pts.push([x, y, 1.0 + rand() * 1.9, rand() * Math.PI * 2]);
      }
    }
    zone._pts = pts;
    return pts;
  }

  // Shared pan/zoom controller for a canvas
  function createViewport(canvas, opts) {
    var cam = { x: opts.cx, y: opts.cy, scale: 1, minScale: opts.minScale || 0.7, maxScale: opts.maxScale || 8 };
    var dragging = false, moved = false, lastX = 0, lastY = 0;
    var pointers = {};
    var pinchDist = 0;

    function baseFit() {
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(1, rect.width);
      var h = Math.max(1, rect.height);
      return Math.min(w, h) / opts.worldSpan;
    }

    function worldToScreen(wx, wy) {
      var rect = canvas.getBoundingClientRect();
      var ppu = baseFit() * cam.scale;
      return [
        rect.width * 0.5 + (wx - cam.x) * ppu,
        rect.height * 0.5 + (wy - cam.y) * ppu
      ];
    }

    function screenToWorld(sx, sy) {
      var rect = canvas.getBoundingClientRect();
      var ppu = baseFit() * cam.scale;
      return [
        cam.x + (sx - rect.width * 0.5) / ppu,
        cam.y + (sy - rect.height * 0.5) / ppu
      ];
    }

    function clampCam() {
      var lim = opts.worldSpan * 0.55;
      cam.x = Math.max(opts.cx - lim, Math.min(opts.cx + lim, cam.x));
      cam.y = Math.max(opts.cy - lim, Math.min(opts.cy + lim, cam.y));
    }

    function zoomAt(factor, sx, sy) {
      var before = screenToWorld(sx, sy);
      cam.scale = Math.max(cam.minScale, Math.min(cam.maxScale, cam.scale * factor));
      var after = screenToWorld(sx, sy);
      cam.x += before[0] - after[0];
      cam.y += before[1] - after[1];
      clampCam();
      opts.onChange();
    }

    function reset() {
      cam.x = opts.cx;
      cam.y = opts.cy;
      cam.scale = 1;
      opts.onChange();
    }

    function onWheel(e) {
      e.preventDefault();
      var rect = canvas.getBoundingClientRect();
      var factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
    }

    function onPointerDown(e) {
      canvas.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        dragging = true;
        moved = false;
        lastX = e.clientX;
        lastY = e.clientY;
      } else if (ids.length === 2) {
        dragging = false;
        var p0 = pointers[ids[0]], p1 = pointers[ids[1]];
        pinchDist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      }
    }

    function onPointerMove(e) {
      var rect = canvas.getBoundingClientRect();
      var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      if (pointers[e.pointerId]) {
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      }
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        var p0 = pointers[ids[0]], p1 = pointers[ids[1]];
        var d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (pinchDist > 4) {
          var midX = (p0.x + p1.x) * 0.5 - rect.left;
          var midY = (p0.y + p1.y) * 0.5 - rect.top;
          zoomAt(d / pinchDist, midX, midY);
        }
        pinchDist = d;
        moved = true;
        return;
      }
      if (dragging) {
        var dx = e.clientX - lastX, dy = e.clientY - lastY;
        if (Math.hypot(dx, dy) > 2) moved = true;
        lastX = e.clientX;
        lastY = e.clientY;
        var ppu = baseFit() * cam.scale;
        cam.x -= dx / ppu;
        cam.y -= dy / ppu;
        clampCam();
        opts.onChange();
      } else if (opts.onHover) {
        opts.onHover(sx, sy);
      }
    }

    function onPointerUp(e) {
      delete pointers[e.pointerId];
      if (dragging && !moved && opts.onClick) {
        var rect = canvas.getBoundingClientRect();
        opts.onClick(e.clientX - rect.left, e.clientY - rect.top);
      }
      dragging = false;
      pinchDist = 0;
    }

    function onPointerLeave() {
      if (!dragging && opts.onHover) opts.onHover(-999, -999);
    }

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);

    return {
      cam: cam,
      baseFit: baseFit,
      worldToScreen: worldToScreen,
      screenToWorld: screenToWorld,
      zoomCenter: function (f) {
        var r = canvas.getBoundingClientRect();
        zoomAt(f, r.width * 0.5, r.height * 0.5);
      },
      reset: reset,
      destroy: function () {
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
      }
    };
  }

  function resizeCanvas(canvas) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width * dpr));
    var h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: rect.width, h: rect.height };
  }

  // Greedy label placement so text stays crisp and never piles up
  function drawLabels(ctx, items) {
    items.sort(function (a, b) { return b.prio - a.prio; });
    var placed = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      ctx.font = it.font;
      var tw = ctx.measureText(it.text).width;
      var th = it.size || 12;
      var lx = it.align === 'center' ? it.x - tw * 0.5 : it.x;
      var ly = it.y - th * 0.5;
      var box = [lx - 3, ly - 2, lx + tw + 3, ly + th + 2];
      var hit = false;
      if (!it.force) {
        for (var j = 0; j < placed.length; j++) {
          var b = placed[j];
          if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) {
            hit = true;
            break;
          }
        }
      }
      if (hit) continue;
      placed.push(box);
      ctx.textAlign = it.align || 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(4, 8, 16, 0.85)';
      ctx.lineJoin = 'round';
      ctx.strokeText(it.text, it.x, it.y);
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, it.x, it.y);
    }
  }

  // ========================================================================= Universe View
  function mountUniverse(container, navData) {
    var univ = navData.universe || { systems: [], links: [], holeLinks: [] };
    var systems = univ.systems || [];
    var links = univ.links || [];
    var holeLinks = univ.holeLinks || [];
    var byNick = {};
    var rebuiltList = [];
    systems.forEach(function (s) {
      byNick[s.nick.toLowerCase()] = s;
      if (s.rebuilt) rebuiltList.push(s);
    });
    rebuiltList.sort(function (a, b) { return a.name.localeCompare(b.name); });
    var gatePairs = {};
    links.forEach(function (lk) {
      var a = lk[0].toLowerCase(), b = lk[1].toLowerCase();
      gatePairs[a < b ? (a + '|' + b) : (b + '|' + a)] = true;
    });

    // Precompute house watermark centres (matching UFLUniverseMap::FScene::HouseNames)
    var houseLabels = MAJOR_HOUSES.map(function (h) {
      var sx = 0, sy = 0, n = 0;
      systems.forEach(function (s) {
        if (s.nick.toLowerCase().indexOf(h.prefix) === 0) { sx += s.x; sy += s.y; n++; }
      });
      return n ? { name: h.name, color: h.color, x: sx / n, y: sy / n + 0.85 } : null;
    }).filter(Boolean);

    var optsHtml = rebuiltList.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.name) + ' (' + esc(s.house) + ')</option>';
    }).join('');

    container.innerHTML =
      '<div class="navmap-shell">' +
        '<div class="navmap-bar">' +
          '<div class="navmap-bar-left">' +
            '<span class="navmap-pill"><b>' + rebuiltList.length + '</b> of ' + systems.length + ' systems rebuilt</span>' +
            '<select class="navmap-select" aria-label="Jump to rebuilt system">' +
              '<option value="">Jump to system…</option>' + optsHtml +
            '</select>' +
          '</div>' +
          '<div class="navmap-bar-right">' +
            (holeLinks.length ? '<label class="navmap-chk"><input type="checkbox" data-layer="holes"' + (showJumpHoles ? ' checked' : '') + '>Show jump holes</label>' : '') +
            '<button type="button" class="navmap-btn" data-act="in" title="Zoom in">+</button>' +
            '<button type="button" class="navmap-btn" data-act="out" title="Zoom out">&minus;</button>' +
            '<button type="button" class="navmap-btn" data-act="reset" title="Reset view">Reset</button>' +
          '</div>' +
        '</div>' +
        '<div class="navmap-stage">' +
          '<canvas class="navmap-canvas"></canvas>' +
          '<div class="navmap-tip" hidden></div>' +
          '<div class="navmap-legend">' +
            '<span><i class="dot rebuilt"></i>Rebuilt (click to open)</span>' +
            '<span><i class="dot unbuilt"></i>Not yet rebuilt</span>' +
            '<span><i class="line gate"></i>Jump gate</span>' +
            (holeLinks.length ? '<span class="navmap-legend-hole"' + (showJumpHoles ? '' : ' hidden') + '><i class="line hole"></i>Jump hole</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>';

    var canvas = container.querySelector('.navmap-canvas');
    var tip = container.querySelector('.navmap-tip');
    var sel = container.querySelector('.navmap-select');
    sel.addEventListener('change', function () {
      if (sel.value) go('/map/' + encodeURIComponent(sel.value) + '/');
    });

    var showHoles = showJumpHoles;
    var holesCb = container.querySelector('.navmap-chk input[data-layer="holes"]');
    var holeLegend = container.querySelector('.navmap-legend-hole');
    if (holesCb) {
      holesCb.checked = showHoles;
      holesCb.addEventListener('change', function () {
        showHoles = showJumpHoles = holesCb.checked;
        if (holeLegend) holeLegend.hidden = !showHoles;
        schedule();
      });
    }

    var hovered = null;
    var raf = 0;

    function schedule() {
      if (!raf) raf = requestAnimationFrame(draw);
    }

    var bd = navData.backdrop || { image: 'images/map/universe.webp', x0: -1.5, y0: -1.5, x1: 17.5, y1: 17.5 };
    loadImage(bd.image, schedule);

    function pickSystem(sx, sy) {
      var best = null, bestD = 20;
      for (var i = 0; i < systems.length; i++) {
        var s = systems[i];
        var p = vp.worldToScreen(s.x, s.y);
        var d = Math.hypot(p[0] - sx, p[1] - sy);
        var hitR = s.rebuilt ? 18 : 13;
        if (d < hitR && d < bestD) { best = s; bestD = d; }
      }
      return best;
    }

    var vp = createViewport(canvas, {
      cx: 8, cy: 8, worldSpan: 17.6, minScale: 0.85, maxScale: 5.5,
      onChange: schedule,
      onHover: function (sx, sy) {
        var hit = pickSystem(sx, sy);
        if (hit !== hovered) {
          hovered = hit;
          canvas.style.cursor = hit && hit.rebuilt ? 'pointer' : 'grab';
          schedule();
        }
        if (hit) {
          var status = hit.rebuilt
            ? '<span class="tip-ready">Click to open system map</span>'
            : '<span class="tip-dim">Not yet rebuilt</span>';
          var dangerTxt = hit.danger ? (' · Danger ' + hit.danger + (hit.dangerWord ? ' (' + hit.dangerWord + ')' : '')) : '';
          tip.innerHTML = '<b>' + esc(hit.name) + '</b><small>' + esc(hit.house) + esc(dangerTxt) + '</small>' + status;
          tip.hidden = false;
          var r = canvas.getBoundingClientRect();
          var tx = Math.min(r.width - 210, Math.max(12, sx + 16));
          var ty = Math.min(r.height - 86, Math.max(12, sy - 14));
          tip.style.left = tx + 'px';
          tip.style.top = ty + 'px';
        } else {
          tip.hidden = true;
        }
      },
      onClick: function (sx, sy) {
        var hit = pickSystem(sx, sy);
        if (hit && hit.rebuilt) {
          go('/map/' + encodeURIComponent(hit.id) + '/');
        }
      }
    });

    container.querySelectorAll('.navmap-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-act');
        if (a === 'in') vp.zoomCenter(1.3);
        else if (a === 'out') vp.zoomCenter(1 / 1.3);
        else vp.reset();
      });
    });

    function draw() {
      raf = 0;
      var r = resizeCanvas(canvas);
      var ctx = r.ctx, w = r.w, h = r.h;
      var ppu = vp.baseFit() * vp.cam.scale;

      // 1. Deep space background
      ctx.fillStyle = '#040810';
      ctx.fillRect(0, 0, w, h);

      // 2. Painted nebula backdrop
      var bdImg = loadImage(bd.image);
      if (bdImg) {
        var p0 = vp.worldToScreen(bd.x0, bd.y0);
        var p1 = vp.worldToScreen(bd.x1, bd.y1);
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.drawImage(bdImg, p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
        ctx.restore();
      }

      // 3. 16x16 holo grid + corner brackets
      var g0 = vp.worldToScreen(0, 0);
      var g1 = vp.worldToScreen(16, 16);
      ctx.lineWidth = 1;
      for (var i = 0; i <= 16; i++) {
        var gx = vp.worldToScreen(i, 0)[0];
        var gy = vp.worldToScreen(0, i)[1];
        var edge = (i === 0 || i === 16);
        ctx.strokeStyle = edge ? 'rgba(92, 168, 238, 0.36)' : 'rgba(92, 168, 238, 0.075)';
        ctx.beginPath(); ctx.moveTo(gx, g0[1]); ctx.lineTo(gx, g1[1]); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(g0[0], gy); ctx.lineTo(g1[0], gy); ctx.stroke();
      }
      var arm = Math.max(10, ppu * 0.45);
      ctx.strokeStyle = 'rgba(116, 200, 255, 0.75)';
      ctx.lineWidth = 2;
      [[g0[0], g0[1], 1, 1], [g1[0], g0[1], -1, 1], [g1[0], g1[1], -1, -1], [g0[0], g1[1], 1, -1]].forEach(function (c) {
        ctx.beginPath();
        ctx.moveTo(c[0] + c[2] * arm, c[1]);
        ctx.lineTo(c[0], c[1]);
        ctx.lineTo(c[0], c[1] + c[3] * arm);
        ctx.stroke();
      });

      // 4. House watermarks
      houseLabels.forEach(function (hl) {
        var p = vp.worldToScreen(hl.x, hl.y);
        var fs = Math.max(13, Math.min(34, ppu * 0.46));
        ctx.font = '600 ' + fs + 'px Cinzel, Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = hexToRgba(hl.color, 0.25);
        ctx.fillText(hl.name, p[0], p[1]);
      });

      // 5. Jump gate links
      var hovNick = hovered ? hovered.nick.toLowerCase() : '';
      for (var li = 0; li < links.length; li++) {
        var a = byNick[links[li][0].toLowerCase()];
        var b = byNick[links[li][1].toLowerCase()];
        if (!a || !b) continue;
        var pa = vp.worldToScreen(a.x, a.y);
        var pb = vp.worldToScreen(b.x, b.y);
        var isHot = hovNick && (a.nick.toLowerCase() === hovNick || b.nick.toLowerCase() === hovNick);
        var anyBuilt = a.rebuilt || b.rebuilt;
        var bothBuilt = a.rebuilt && b.rebuilt;

        // Soft outer glow
        ctx.strokeStyle = isHot ? 'rgba(95, 205, 255, 0.32)' : (bothBuilt ? 'rgba(65, 130, 235, 0.20)' : 'rgba(55, 100, 190, 0.08)');
        ctx.lineWidth = isHot ? 6 : (bothBuilt ? 4.5 : 3);
        ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();

        // Crisp core line
        ctx.strokeStyle = isHot ? 'rgba(130, 225, 255, 0.95)' : (bothBuilt ? 'rgba(105, 175, 255, 0.78)' : (anyBuilt ? 'rgba(90, 145, 225, 0.42)' : 'rgba(75, 115, 175, 0.22)'));
        ctx.lineWidth = isHot ? 2 : (bothBuilt ? 1.5 : 1.1);
        ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
      }

      // 5b. Jump hole links (hidden by default; bowed gently when a jump gate also links the same pair)
      if (showHoles && holeLinks.length) {
        ctx.save();
        for (var hi = 0; hi < holeLinks.length; hi++) {
          var ha = byNick[holeLinks[hi][0].toLowerCase()];
          var hb = byNick[holeLinks[hi][1].toLowerCase()];
          if (!ha || !hb) continue;
          var hpa = vp.worldToScreen(ha.x, ha.y);
          var hpb = vp.worldToScreen(hb.x, hb.y);
          var hHot = hovNick && (ha.nick.toLowerCase() === hovNick || hb.nick.toLowerCase() === hovNick);
          var hAny = ha.rebuilt || hb.rebuilt;
          var hBoth = ha.rebuilt && hb.rebuilt;
          var ka = ha.nick.toLowerCase(), kb = hb.nick.toLowerCase();
          var hasGate = !!gatePairs[ka < kb ? (ka + '|' + kb) : (kb + '|' + ka)];
          var cx = 0, cy = 0;
          if (hasGate) {
            var dx = hpb[0] - hpa[0], dy = hpb[1] - hpa[1];
            var len = Math.hypot(dx, dy) || 1;
            var bow = Math.min(18, Math.max(9, len * 0.14));
            cx = (hpa[0] + hpb[0]) * 0.5 - (dy / len) * bow;
            cy = (hpa[1] + hpb[1]) * 0.5 + (dx / len) * bow;
          }

          ctx.setLineDash([]);
          ctx.strokeStyle = hHot ? 'rgba(197, 140, 255, 0.30)' : (hBoth ? 'rgba(175, 115, 245, 0.17)' : 'rgba(155, 100, 225, 0.08)');
          ctx.lineWidth = hHot ? 5.5 : (hBoth ? 4 : 2.6);
          ctx.beginPath();
          ctx.moveTo(hpa[0], hpa[1]);
          if (hasGate) ctx.quadraticCurveTo(cx, cy, hpb[0], hpb[1]); else ctx.lineTo(hpb[0], hpb[1]);
          ctx.stroke();

          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = hHot ? 'rgba(220, 180, 255, 0.96)' : (hBoth ? 'rgba(197, 140, 255, 0.84)' : (hAny ? 'rgba(182, 130, 242, 0.54)' : 'rgba(160, 115, 215, 0.32)'));
          ctx.lineWidth = hHot ? 2 : (hBoth ? 1.5 : 1.15);
          ctx.beginPath();
          ctx.moveTo(hpa[0], hpa[1]);
          if (hasGate) ctx.quadraticCurveTo(cx, cy, hpb[0], hpb[1]); else ctx.lineTo(hpb[0], hpb[1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 6. Systems (dimmed unbuilt first, glowing rebuilt on top)
      var labels = [];
      for (var pass = 0; pass < 2; pass++) {
        for (var si = 0; si < systems.length; si++) {
          var s = systems[si];
          if ((pass === 0) === !!s.rebuilt) continue;
          var sp = vp.worldToScreen(s.x, s.y);
          var isHov = hovered === s;

          if (!s.rebuilt) {
            ctx.beginPath();
            ctx.arc(sp[0], sp[1], isHov ? 4.2 : 2.7, 0, Math.PI * 2);
            ctx.fillStyle = isHov ? 'rgba(170, 195, 225, 0.75)' : 'rgba(130, 155, 190, 0.38)';
            ctx.fill();
            if (isHov) {
              ctx.beginPath();
              ctx.arc(sp[0], sp[1], 8, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(160, 185, 220, 0.45)';
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            labels.push({
              x: sp[0], y: sp[1] + 12, text: s.name, align: 'center',
              font: '500 10.5px Barlow, sans-serif', size: 11,
              color: isHov ? 'rgba(205, 220, 240, 0.85)' : 'rgba(155, 175, 205, 0.42)',
              prio: isHov ? 90 : 10
            });
          } else {
            var glowR = (14 + (s.starSize || 1) * 5) * Math.min(1.4, Math.max(0.85, vp.cam.scale * 0.75)) * (isHov ? 1.25 : 1);
            var grad = ctx.createRadialGradient(sp[0], sp[1], 0, sp[0], sp[1], glowR);
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.22, hexToRgba(s.color, 0.9));
            grad.addColorStop(0.55, hexToRgba(s.color, 0.28));
            grad.addColorStop(1, hexToRgba(s.color, 0));
            ctx.fillStyle = grad;
            ctx.beginPath(); ctx.arc(sp[0], sp[1], glowR, 0, Math.PI * 2); ctx.fill();

            // Subtle interactive ring around rebuilt systems
            ctx.beginPath();
            ctx.arc(sp[0], sp[1], isHov ? 11.5 : 7.5, 0, Math.PI * 2);
            ctx.strokeStyle = isHov ? 'rgba(110, 225, 255, 0.95)' : 'rgba(95, 195, 255, 0.42)';
            ctx.lineWidth = isHov ? 1.8 : 1.1;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(sp[0], sp[1], isHov ? 3.8 : 3.0, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();

            labels.push({
              x: sp[0], y: sp[1] + 15, text: s.name, align: 'center',
              font: (isHov ? '600 13px' : '600 12px') + ' Barlow, sans-serif', size: 13,
              color: isHov ? '#ffffff' : '#e8f3ff',
              prio: isHov ? 100 : 60,
              force: isHov
            });
          }
        }
      }
      drawLabels(ctx, labels);
    }

    addEventListener('resize', schedule);
    schedule();
    return function cleanup() {
      cancelAnimationFrame(raf);
      removeEventListener('resize', schedule);
      vp.destroy();
    };
  }

  // ========================================================================= System View
  function mountSystem(container, navData, sysId) {
    var sys = (navData.systems || []).filter(function (s) { return s.id === sysId; })[0];
    if (!sys) {
      container.innerHTML =
        '<div class="navmap-missing">' +
          '<p>This system has not been rebuilt yet.</p>' +
          '<a class="more back" href="/map/">Universe Map</a>' +
        '</div>';
      return function () {};
    }

    var span = sys.span || 272000;
    var zones = sys.zones || [];
    var lanes = sys.lanes || [];
    var objs = sys.objects || [];

    // Preload station icons
    var raf = 0;
    function schedule() { if (!raf) raf = requestAnimationFrame(draw); }
    objs.forEach(function (o) {
      if (o.type === 'station' && o.icon) loadImage('images/map/icons/' + o.icon + '.webp', schedule);
    });

    var counts = { planet: 0, station: 0, gate: 0, hole: 0, wreck: 0 };
    objs.forEach(function (o) { if (counts[o.type] != null) counts[o.type]++; });

    container.innerHTML =
      '<div class="navmap-shell">' +
        '<div class="navmap-bar">' +
          '<div class="navmap-bar-left">' +
            '<a class="navmap-back" href="/map/">&larr; Universe Map</a>' +
            '<a class="navmap-wiki-link" href="/wiki/systems/' + encodeURIComponent(sys.id) + '/">Wiki Page &rarr;</a>' +
            (sys.danger ? '<a class="navmap-pill" href="/wiki/guides/danger-levels/">Danger <b>' + esc(String(sys.danger)) + '</b>' + (sys.dangerWord ? ' (' + esc(sys.dangerWord) + ')' : '') + '</a>' : '') +
          '</div>' +
          '<div class="navmap-bar-right">' +
            '<label class="navmap-chk"><input type="checkbox" data-layer="grid" checked>Grid</label>' +
            '<label class="navmap-chk"><input type="checkbox" data-layer="zones" checked>Zones</label>' +
            '<label class="navmap-chk"><input type="checkbox" data-layer="lanes" checked>Lanes</label>' +
            '<label class="navmap-chk"><input type="checkbox" data-layer="labels" checked>Labels</label>' +
            (counts.hole ? '<label class="navmap-chk"><input type="checkbox" data-layer="holes"' + (showJumpHoles ? ' checked' : '') + '>Show jump holes</label>' : '') +
            (counts.wreck ? '<label class="navmap-chk"><input type="checkbox" data-layer="wrecks">Show wrecks</label>' : '') +
            '<button type="button" class="navmap-btn" data-act="in" title="Zoom in">+</button>' +
            '<button type="button" class="navmap-btn" data-act="out" title="Zoom out">&minus;</button>' +
            '<button type="button" class="navmap-btn" data-act="reset" title="Reset view">Reset</button>' +
          '</div>' +
        '</div>' +
        '<div class="navmap-sys-layout">' +
          '<div class="navmap-stage">' +
            '<canvas class="navmap-canvas"></canvas>' +
            '<div class="navmap-coord"></div>' +
          '</div>' +
          '<aside class="navmap-info"></aside>' +
        '</div>' +
      '</div>';

    var canvas = container.querySelector('.navmap-canvas');
    var coordEl = container.querySelector('.navmap-coord');
    var infoEl = container.querySelector('.navmap-info');
    var layers = { grid: true, zones: true, lanes: true, labels: true, holes: showJumpHoles, wrecks: false };
    var hovered = null, selected = null;

    container.querySelectorAll('.navmap-chk input').forEach(function (cb) {
      var initLayer = cb.getAttribute('data-layer');
      if (initLayer === 'holes') cb.checked = showJumpHoles;
      cb.addEventListener('change', function () {
        var layer = cb.getAttribute('data-layer');
        layers[layer] = cb.checked;
        if (layer === 'holes') {
          showJumpHoles = cb.checked;
          if (!cb.checked) {
            if (selected && selected.type === 'hole') { selected = null; renderInfo(null); }
            if (hovered && hovered.type === 'hole') hovered = null;
          }
        }
        if (layer === 'wrecks' && !cb.checked) {
          if (selected && selected.type === 'wreck') { selected = null; renderInfo(null); }
          if (hovered && hovered.type === 'wreck') hovered = null;
        }
        schedule();
      });
    });

    function renderInfo(obj) {
      if (!obj) {
        infoEl.innerHTML =
          (sys.image ? '<a class="navmap-thumb" href="/wiki/systems/' + encodeURIComponent(sys.id) + '/"><img src="' + esc(SR.resolveUrl(sys.image, '/')) + '" alt="' + esc(sys.name) + '"></a>' : '') +
          '<h3>' + esc(sys.name) + '</h3>' +
          '<p class="navmap-sub">' + esc(sys.house) + '</p>' +
          '<dl class="navmap-stats">' +
            '<div><dt>Planets</dt><dd>' + counts.planet + '</dd></div>' +
            '<div><dt>Stations</dt><dd>' + counts.station + '</dd></div>' +
            '<div><dt>Jump gates</dt><dd>' + counts.gate + '</dd></div>' +
            (counts.hole ? '<div><dt>Jump holes</dt><dd>' + counts.hole + '</dd></div>' : '') +
            '<div><dt>Trade lanes</dt><dd>' + lanes.length + '</dd></div>' +
            (counts.wreck ? '<div><dt>Wrecks</dt><dd>' + counts.wreck + '</dd></div>' : '') +
          '</dl>' +
          '<p class="navmap-hint">Click any planet, station, sun, or jump gate on the map to inspect it.</p>' +
          '<a class="navmap-cta" href="/wiki/systems/' + encodeURIComponent(sys.id) + '/">Open System Wiki &rarr;</a>';
        return;
      }
      var sec = sectorLabel(obj.x, obj.y, span);
      var wikiHref = obj.wikiId
        ? '/wiki/' + (obj.type === 'planet' ? 'planets' : 'stations') + '/' + encodeURIComponent(obj.wikiId) + '/'
        : '';
      var media = '';
      if (obj.image) {
        var objImg = SR.resolveUrl(obj.image, '/');
        media = wikiHref
          ? '<a class="navmap-thumb" href="' + wikiHref + '"><img src="' + esc(objImg) + '" alt="' + esc(obj.name) + '"></a>'
          : '<div class="navmap-thumb"><img src="' + esc(objImg) + '" alt="' + esc(obj.name) + '"></div>';
      } else if (obj.type === 'station' && obj.icon) {
        media = '<div class="navmap-icon-preview"><img src="/images/map/icons/' + esc(obj.icon) + '.webp" alt=""></div>';
      }
      var action = '';
      if ((obj.type === 'gate' || obj.type === 'hole') && obj.destName) {
        if (obj.dest && obj.dest.toLowerCase() === sys.nick.toLowerCase()) {
          action = '<p class="navmap-dim-note">Shortcut within ' + esc(sys.name) + '</p>';
        } else if (obj.destId) {
          action = '<a class="navmap-cta" href="/map/' + encodeURIComponent(obj.destId) + '/">Jump to ' + esc(obj.destName) + ' &rarr;</a>';
        } else {
          action = '<p class="navmap-dim-note">Leads to ' + esc(obj.destName) + ' (not yet rebuilt)</p>';
        }
      } else if (wikiHref) {
        action = '<a class="navmap-cta" href="' + wikiHref + '">' + (obj.type === 'planet' ? 'Open Planet Wiki' : 'Open Station Wiki') + ' &rarr;</a>';
      }
      var desc = obj.description ? '<p class="navmap-desc">' + esc(obj.description.split(/\n+/)[0]) + '</p>' : '';
      var lootHtml = '';
      if (obj.type === 'wreck' && Array.isArray(obj.loot) && obj.loot.length) {
        lootHtml = '<div class="navmap-loot"><h4>Loot</h4><ul>' + obj.loot.map(function (it) {
          var rCls = 'rarity-' + String(it.rarity || 'common').toLowerCase();
          var qty = it.count > 1 ? '<span class="navmap-loot-qty">' + it.count + '&times;</span> ' : '';
          var label = it.wikiId
            ? '<a href="/wiki/weapons/' + encodeURIComponent(it.wikiId) + '/">' + esc(it.name) + '</a>'
            : esc(it.name);
          return '<li class="' + esc(rCls) + '">' + qty + label + '</li>';
        }).join('') + '</ul></div>';
      }
      infoEl.innerHTML =
        '<button type="button" class="navmap-close" aria-label="System overview">&times;</button>' +
        media +
        '<h3>' + esc(obj.name) + '</h3>' +
        '<p class="navmap-sub">' + esc(obj.subtype || obj.type) + ' &middot; Sector ' + esc(sec) + '</p>' +
        (obj.faction ? '<p class="navmap-faction"><b>Faction:</b> ' + esc(obj.faction) + '</p>' : '') +
        desc +
        lootHtml +
        action;
      infoEl.querySelector('.navmap-close').addEventListener('click', function () {
        selected = null;
        renderInfo(null);
        schedule();
      });
    }

    function pickObject(sx, sy) {
      var best = null, bestD = 24;
      for (var i = 0; i < objs.length; i++) {
        var o = objs[i];
        if (o.type === 'hole' && !layers.holes) continue;
        if (o.type === 'wreck' && !layers.wrecks) continue;
        var p = vp.worldToScreen(o.x, o.y);
        var d = Math.hypot(p[0] - sx, p[1] - sy);
        var r = o.type === 'planet' ? 20 : (o.type === 'sun' ? 22 : 18);
        if (d < r && d < bestD) { best = o; bestD = d; }
      }
      return best;
    }

    var vp = createViewport(canvas, {
      cx: 0, cy: 0, worldSpan: span * 1.12, minScale: 0.75, maxScale: 8,
      onChange: schedule,
      onHover: function (sx, sy) {
        if (sx < 0) {
          coordEl.textContent = '';
          if (hovered) { hovered = null; schedule(); }
          return;
        }
        var w = vp.screenToWorld(sx, sy);
        if (Math.abs(w[0]) <= span * 0.5 && Math.abs(w[1]) <= span * 0.5) {
          coordEl.textContent = 'Sector ' + sectorLabel(w[0], w[1], span);
        } else {
          coordEl.textContent = '';
        }
        var hit = pickObject(sx, sy);
        if (hit !== hovered) {
          hovered = hit;
          canvas.style.cursor = hit ? 'pointer' : 'grab';
          schedule();
        }
      },
      onClick: function (sx, sy) {
        var hit = pickObject(sx, sy);
        if (hit && hit === selected && (hit.type === 'gate' || hit.type === 'hole') && hit.destId && hit.destId !== sys.id) {
          go('/map/' + encodeURIComponent(hit.destId) + '/');
          return;
        }
        selected = hit;
        renderInfo(hit);
        schedule();
      }
    });

    container.querySelectorAll('.navmap-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-act');
        if (a === 'in') vp.zoomCenter(1.35);
        else if (a === 'out') vp.zoomCenter(1 / 1.35);
        else vp.reset();
      });
    });

    function draw() {
      raf = 0;
      var r = resizeCanvas(canvas);
      var ctx = r.ctx, w = r.w, h = r.h;
      var ppu = vp.baseFit() * vp.cam.scale;
      var half = span * 0.5;

      // 1. Deep space backdrop
      var bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      bg.addColorStop(0, '#071120');
      bg.addColorStop(1, '#03070f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 2. Outer holo ring
      var ctr = vp.worldToScreen(0, 0);
      var ringR = half * ppu;
      ctx.beginPath();
      ctx.arc(ctr[0], ctr[1], ringR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12, 28, 52, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(84, 165, 240, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 3. Nebulae & asteroid/ice fields
      var labels = [];
      if (layers.zones) {
        for (var zi = 0; zi < zones.length; zi++) {
          var z = zones[zi];
          if (!z.poly || z.poly.length < 3) continue;
          ctx.beginPath();
          for (var pi = 0; pi < z.poly.length; pi++) {
            var zp = vp.worldToScreen(z.poly[pi][0], z.poly[pi][1]);
            if (pi === 0) ctx.moveTo(zp[0], zp[1]); else ctx.lineTo(zp[0], zp[1]);
          }
          ctx.closePath();

          if (z.nebula) {
            ctx.fillStyle = hexToRgba(z.color, 0.22);
            ctx.fill();
            ctx.strokeStyle = hexToRgba(z.color, 0.42);
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
          if (z.field) {
            var pts = buildFieldPoints(z, zi);
            ctx.fillStyle = z.ice ? 'rgba(165, 222, 255, 0.48)' : 'rgba(160, 175, 195, 0.40)';
            for (var fi = 0; fi < pts.length; fi++) {
              var fp = vp.worldToScreen(pts[fi][0], pts[fi][1]);
              var sz = pts[fi][2] * Math.min(1.8, Math.max(0.75, vp.cam.scale * 0.85));
              ctx.fillRect(fp[0] - sz * 0.5, fp[1] - sz * 0.5, sz, sz);
            }
          }
          if (layers.labels && z.name) {
            var zc = vp.worldToScreen(z.cx, z.cy);
            labels.push({
              x: zc[0], y: zc[1], text: z.name, align: 'center',
              font: '500 10.5px Barlow, sans-serif', size: 11,
              color: z.nebula ? hexToRgba(z.color, 0.85) : 'rgba(175, 195, 220, 0.58)',
              prio: 15
            });
          }
        }
      }

      // 4. A-H / 1-8 sector grid
      if (layers.grid) {
        var g0 = vp.worldToScreen(-half, -half);
        var g1 = vp.worldToScreen(half, half);
        var sq = span / 8;
        ctx.lineWidth = 1;
        for (var gi = 0; gi <= 8; gi++) {
          var v = -half + gi * sq;
          var gx = vp.worldToScreen(v, 0)[0];
          var gy = vp.worldToScreen(0, v)[1];
          var isEdge = (gi === 0 || gi === 8);
          ctx.strokeStyle = isEdge ? 'rgba(90, 165, 235, 0.34)' : 'rgba(90, 165, 235, 0.11)';
          ctx.beginPath(); ctx.moveTo(gx, g0[1]); ctx.lineTo(gx, g1[1]); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(g0[0], gy); ctx.lineTo(g1[0], gy); ctx.stroke();
        }
        ctx.font = '600 11px Barlow, sans-serif';
        ctx.fillStyle = 'rgba(135, 185, 235, 0.55)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (var ci = 0; ci < 8; ci++) {
          var cx = vp.worldToScreen(-half + (ci + 0.5) * sq, 0)[0];
          var cy = vp.worldToScreen(0, -half + (ci + 0.5) * sq)[1];
          ctx.fillText(String.fromCharCode(65 + ci), cx, g0[1] - 11);
          ctx.fillText(String(ci + 1), g0[0] - 12, cy);
        }
      }

      // 5. Trade lanes
      if (layers.lanes) {
        for (var li = 0; li < lanes.length; li++) {
          var lane = lanes[li];
          if (lane.length < 2) continue;
          ctx.save();
          ctx.beginPath();
          for (var ri = 0; ri < lane.length; ri++) {
            var lp = vp.worldToScreen(lane[ri][0], lane[ri][1]);
            if (ri === 0) ctx.moveTo(lp[0], lp[1]); else ctx.lineTo(lp[0], lp[1]);
          }
          ctx.strokeStyle = 'rgba(65, 145, 245, 0.22)';
          ctx.lineWidth = 5;
          ctx.stroke();

          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = 'rgba(120, 200, 255, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);

          // Ring dots
          ctx.fillStyle = 'rgba(150, 220, 255, 0.65)';
          for (var rj = 0; rj < lane.length; rj++) {
            var rp = vp.worldToScreen(lane[rj][0], lane[rj][1]);
            ctx.beginPath(); ctx.arc(rp[0], rp[1], 2.1, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        }
      }

      // 6. Objects: suns -> planets -> gates -> stations
      var sunPos = null;
      for (var s0 = 0; s0 < objs.length; s0++) {
        if (objs[s0].type === 'sun') { sunPos = objs[s0]; break; }
      }

      var order = { sun: 0, planet: 1, gate: 2, hole: 3, station: 4, wreck: 5 };
      var sortedObjs = objs.slice().sort(function (a, b) { return (order[a.type] || 9) - (order[b.type] || 9); });

      for (var oi = 0; oi < sortedObjs.length; oi++) {
        var o = sortedObjs[oi];
        if (o.type === 'hole' && !layers.holes) continue;
        if (o.type === 'wreck' && !layers.wrecks) continue;
        var p = vp.worldToScreen(o.x, o.y);
        var isSel = selected === o;
        var isHov = hovered === o;

        if (o.type === 'sun') {
          var sr = Math.max(14, Math.min(46, (o.radius || 7000) * ppu * 1.4));
          var sg = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], sr * 1.8);
          sg.addColorStop(0, '#ffffff');
          sg.addColorStop(0.28, hexToRgba(o.color || '#ffe8b0', 0.92));
          sg.addColorStop(0.65, hexToRgba(o.color || '#ffb850', 0.25));
          sg.addColorStop(1, 'rgba(255,180,80,0)');
          ctx.fillStyle = sg;
          ctx.beginPath(); ctx.arc(p[0], p[1], sr * 1.8, 0, Math.PI * 2); ctx.fill();

          if (layers.labels) {
            labels.push({ x: p[0], y: p[1] + sr * 0.9 + 11, text: o.name, align: 'center', font: '600 11.5px Barlow, sans-serif', size: 12, color: '#ffe8b8', prio: isSel || isHov ? 100 : 50, force: isSel || isHov });
          }
        } else if (o.type === 'planet') {
          var pr = Math.max(7.5, Math.min(28, (o.radius || 4500) * ppu));
          var lx = -0.35, ly = -0.35;
          if (sunPos) {
            var dx = sunPos.x - o.x, dy = sunPos.y - o.y;
            var dl = Math.hypot(dx, dy) || 1;
            lx = dx / dl * 0.42; ly = dy / dl * 0.42;
          }
          var pg = ctx.createRadialGradient(p[0] + lx * pr, p[1] + ly * pr, pr * 0.1, p[0], p[1], pr);
          pg.addColorStop(0, '#f4f8ff');
          pg.addColorStop(0.35, o.color || '#78b0e8');
          pg.addColorStop(1, '#101d30');
          ctx.beginPath(); ctx.arc(p[0], p[1], pr, 0, Math.PI * 2);
          ctx.fillStyle = pg; ctx.fill();
          ctx.strokeStyle = o.landable ? 'rgba(135, 220, 255, 0.82)' : 'rgba(160, 195, 230, 0.45)';
          ctx.lineWidth = o.landable ? 1.5 : 1;
          ctx.stroke();

          if (layers.labels) {
            labels.push({ x: p[0], y: p[1] + pr + 11, text: o.name, align: 'center', font: '600 12px Barlow, sans-serif', size: 12, color: '#eef6ff', prio: isSel || isHov ? 100 : 75, force: isSel || isHov });
          }
        } else if (o.type === 'gate') {
          var gr = 7.5;
          ctx.save();
          ctx.translate(p[0], p[1]);
          // Outer ring + diamond gate marker
          ctx.beginPath(); ctx.arc(0, 0, gr + 2.5, 0, Math.PI * 2);
          ctx.strokeStyle = o.destId ? 'rgba(90, 220, 255, 0.55)' : 'rgba(110, 160, 220, 0.35)';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(0, -gr); ctx.lineTo(gr, 0); ctx.lineTo(0, gr); ctx.lineTo(-gr, 0); ctx.closePath();
          ctx.fillStyle = o.destId ? 'rgba(70, 195, 255, 0.28)' : 'rgba(85, 130, 200, 0.22)';
          ctx.fill();
          ctx.strokeStyle = o.destId ? '#6ee2ff' : '#8db8ee';
          ctx.lineWidth = 1.7;
          ctx.stroke();
          ctx.restore();

          if (layers.labels) {
            var gLabel = o.destName ? (o.destName + ' Gate') : o.name;
            labels.push({ x: p[0], y: p[1] + 15, text: gLabel, align: 'center', font: '600 11.5px Barlow, sans-serif', size: 12, color: o.destId ? '#8be8ff' : '#b2cce8', prio: isSel || isHov ? 100 : 65, force: isSel || isHov });
          }
        } else if (o.type === 'hole') {
          var hr = 7.5;
          var sameSys = o.dest && o.dest.toLowerCase() === sys.nick.toLowerCase();
          var hActive = !!(o.destId || sameSys);
          ctx.save();
          ctx.translate(p[0], p[1]);
          // Soft violet halo
          ctx.beginPath();
          ctx.arc(0, 0, hr + 4, 0, Math.PI * 2);
          ctx.fillStyle = hActive ? 'rgba(197, 140, 255, 0.18)' : 'rgba(165, 120, 220, 0.12)';
          ctx.fill();
          // Dashed outer vortex ring
          ctx.setLineDash([3.5, 2.5]);
          ctx.beginPath();
          ctx.arc(0, 0, hr + 2, 0, Math.PI * 2);
          ctx.strokeStyle = isSel || isHov ? '#e6ccff' : (hActive ? '#c58cff' : '#9c78c8');
          ctx.lineWidth = isSel || isHov ? 2.0 : 1.5;
          ctx.stroke();
          ctx.setLineDash([]);
          // Dark anomaly core + bright inner rim
          ctx.beginPath();
          ctx.arc(0, 0, hr * 0.62, 0, Math.PI * 2);
          ctx.fillStyle = '#090414';
          ctx.fill();
          ctx.strokeStyle = hActive ? '#dcc2ff' : '#b294d8';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          // Pinpoint centre spark
          ctx.beginPath();
          ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
          ctx.fillStyle = hActive ? '#f2e6ff' : '#cbb4e8';
          ctx.fill();
          ctx.restore();

          if (layers.labels) {
            var hLabel = (!sameSys && o.destName) ? (o.destName + ' Hole') : o.name;
            labels.push({ x: p[0], y: p[1] + 15, text: hLabel, align: 'center', font: '600 11.5px Barlow, sans-serif', size: 12, color: hActive ? '#dcc2ff' : '#b79cd8', prio: isSel || isHov ? 100 : 60, force: isSel || isHov });
          }
        } else if (o.type === 'station') {
          var iconImg = o.icon ? loadImage('images/map/icons/' + o.icon + '.webp') : null;
          var stSize = Math.max(18, Math.min(34, 21 * Math.pow(vp.cam.scale, 0.35)));
          if (iconImg) {
            ctx.drawImage(iconImg, p[0] - stSize * 0.5, p[1] - stSize * 0.5, stSize, stSize);
          } else {
            ctx.fillStyle = '#9fd4ff';
            ctx.fillRect(p[0] - 5, p[1] - 5, 10, 10);
          }
          if (layers.labels) {
            labels.push({ x: p[0], y: p[1] + stSize * 0.5 + 9, text: o.name, align: 'center', font: '500 11.5px Barlow, sans-serif', size: 12, color: '#dcecff', prio: isSel || isHov ? 100 : 55, force: isSel || isHov });
          }
        } else if (o.type === 'wreck') {
          var wr = 6.5;
          ctx.save();
          ctx.translate(p[0], p[1]);
          ctx.beginPath();
          ctx.arc(0, 0, wr + 3.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 72, 72, 0.16)';
          ctx.fill();
          ctx.strokeStyle = isSel || isHov ? '#ff8a8a' : '#ff5252';
          ctx.lineWidth = isSel || isHov ? 2.4 : 2.0;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-wr, -wr); ctx.lineTo(wr, wr);
          ctx.moveTo(wr, -wr); ctx.lineTo(-wr, wr);
          ctx.stroke();
          ctx.restore();
          if (layers.labels) {
            labels.push({ x: p[0], y: p[1] + wr + 11, text: o.name, align: 'center', font: '600 11.5px Barlow, sans-serif', size: 12, color: '#ff9e9e', prio: isSel || isHov ? 100 : 45, force: isSel || isHov });
          }
        }

        // Selection / hover bracket
        if (isSel || isHov) {
          var br = o.type === 'planet' ? Math.max(13, Math.min(34, (o.radius || 4500) * ppu + 5)) : 16;
          ctx.strokeStyle = isSel ? '#68f0b8' : 'rgba(110, 220, 255, 0.85)';
          ctx.lineWidth = isSel ? 2.2 : 1.5;
          for (var k = 0; k < 4; k++) {
            var a0 = k * Math.PI * 0.5 + 0.32, a1 = (k + 1) * Math.PI * 0.5 - 0.32;
            ctx.beginPath(); ctx.arc(p[0], p[1], br, a0, a1); ctx.stroke();
          }
        }
      }

      if (layers.labels) drawLabels(ctx, labels);
    }

    renderInfo(null);
    addEventListener('resize', schedule);
    schedule();
    return function cleanup() {
      cancelAnimationFrame(raf);
      removeEventListener('resize', schedule);
      vp.destroy();
    };
  }

  window.SRMap = {
    mount: function (container, navData, systemId) {
      return systemId ? mountSystem(container, navData, systemId) : mountUniverse(container, navData);
    }
  };
})();
