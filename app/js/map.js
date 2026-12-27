/* The chart: land, depths, names, wind and current arrows, routes and boats. Two canvases: the chart below, everything that moves above. */
function makeMap(base, over, E, info) {
  'use strict';
  const { chart, depth, places, sampleWx } = info, W = chart.w * chart.cell, H = chart.h * chart.cell;
  const INK = '#000', LAND = '#FFF4B8', SHORE = '#4A4530', TIDE = '#00688A';
  const bx = base.getContext('2d'), ox = over.getContext('2d');
  const V = { x: W / 2, y: H / 2, k: 0.01 };                        // centre in metres, pixels per metre
  const show = { wind: true, current: true, tiles: false };
  let w = 0, h = 0, dpr = 1, routes = [], sel = 0, hot = -1, time = 0, ends = null, names = ['', ''], boxes = [], covered = [], respot = true, last = null, drag = null, dirty = true, listeners = {};

  /* ----- chart picture ----- */
  const tint = document.createElement('canvas'); tint.width = chart.w >> 1; tint.height = chart.h >> 1;
  (function () {
    const c = tint.getContext('2d'), im = c.createImageData(tint.width, tint.height), d = im.data;
    const col = [[255, 244, 184], [158, 214, 236], [203, 234, 246], [226, 244, 251], [240, 250, 253], [248, 253, 255], [252, 254, 255], [255, 255, 255]];
    for (let y = 0, p = 0; y < tint.height; y++) for (let x = 0; x < tint.width; x++, p += 4) {
      // average the four cells, water only, so depth borders look smooth
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = depth[(y * 2 + j) * chart.w + x * 2 + i]; if (k) { r += col[k][0]; g += col[k][1]; b += col[k][2]; n++; } }
      if (n) { d[p] = r / n; d[p + 1] = g / n; d[p + 2] = b / n; } else { d[p] = col[1][0]; d[p + 1] = col[1][1]; d[p + 2] = col[1][2]; }
      d[p + 3] = 255;
    }
    c.putImageData(im, 0, 0);
  })();
  const around = info.around; const coast = info.coast;                                          // [{box:[x0,y0,x1,y1], rings:[Float32Array]}]
  function trace(ctx, polys, step) {
    ctx.beginPath();
    for (const p of polys) for (const r of p.rings) {
      let lx = r[0], ly = r[1]; ctx.moveTo(lx, ly);
      for (let i = 2; i < r.length; i += 2) if (Math.abs(r[i] - lx) + Math.abs(r[i + 1] - ly) > step) { lx = r[i]; ly = r[i + 1]; ctx.lineTo(lx, ly); }
      ctx.closePath();
    }
  }

  const tiles = new Map(); let tileFails = 0;
  function drawTiles() {
    const z = Math.max(5, Math.min(14, Math.round(Math.log2(21664 * V.k * dpr)))), res = 21664 / 2 ** z, span = 256 * res;
    const X = x => chart.west + x, Y = y => chart.north - y, x0 = X(V.x - w / 2 / V.k), x1 = X(V.x + w / 2 / V.k), n1 = Y(V.y - h / 2 / V.k), n0 = Y(V.y + h / 2 / V.k);
    for (let c = Math.floor((x0 + 2e6) / span); c <= Math.floor((x1 + 2e6) / span); c++) for (let r = Math.floor((9045984 - n1) / span); r <= Math.floor((9045984 - n0) / span); r++) {
      const id = String(z).padStart(2, '0') + '/' + r + '/' + c; let t = tiles.get(id);
      if (!t) {
        t = new Image(); t.onload = () => { tileFails = 0; dirty = true; }; t.onerror = () => { t.bad = true; if (++tileFails === 6) emit('offline'); };
        t.src = 'https://cache.kartverket.no/v1/wmts/1.0.0/sjokartraster/default/utm32n/' + id + '.png'; tiles.set(id, t);
        if (tiles.size > 600) tiles.delete(tiles.keys().next().value);
      }
      if (t.complete && !t.bad && t.naturalWidth) {
        const px = (c * span - 2e6 - chart.west - V.x) * V.k + w / 2, py = (chart.north - (9045984 - r * span) - V.y) * V.k + h / 2;
        bx.drawImage(t, px, py, span * V.k + 0.6, span * V.k + 0.6);
      }
    }
  }

  function drawBase() {
    const px = 1 / V.k, x0 = V.x - w / 2 * px, x1 = V.x + w / 2 * px, y0 = V.y - h / 2 * px, y1 = V.y + h / 2 * px, L = (0 - V.x) * V.k + w / 2, T = (0 - V.y) * V.k + h / 2, R = L + W * V.k, B = T + H * V.k;
    const m = () => bx.setTransform(V.k * dpr, 0, 0, V.k * dpr, (w / 2 - V.x * V.k) * dpr, (h / 2 - V.y * V.k) * dpr), sees = (p, size) => p.box[2] > x0 && p.box[0] < x1 && p.box[3] > y0 && p.box[1] < y1 && (p.box[2] - p.box[0] + p.box[3] - p.box[1]) * V.k > size;
    // the coast all round, paler, for orientation: no depths there
    bx.setTransform(dpr, 0, 0, dpr, 0, 0); bx.fillStyle = '#EEF3F6'; bx.fillRect(0, 0, w, h); bx.lineJoin = 'round';
    m(); trace(bx, around.filter(p => sees(p, 2)), px); bx.fillStyle = '#F2EDD3'; bx.fill('evenodd'); bx.strokeStyle = '#AFA98C'; bx.lineWidth = 0.7 * px; bx.stroke();
    // the charted area
    bx.save(); bx.beginPath(); bx.rect(0, 0, W, H); bx.clip(); bx.fillStyle = '#fff'; bx.fillRect(0, 0, W, H);
    bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high'; bx.drawImage(tint, 0, 0, W, H);
    trace(bx, coast.filter(p => sees(p, 1.4)), px * 0.7); bx.fillStyle = LAND; bx.fill('evenodd'); bx.strokeStyle = SHORE; bx.lineWidth = 0.8 * px; bx.stroke(); bx.restore();
    bx.setTransform(dpr, 0, 0, dpr, 0, 0); if (show.tiles) drawTiles();
    bx.strokeStyle = '#000'; bx.lineWidth = 1; bx.strokeRect(Math.round(L) + 0.5, Math.round(T) + 0.5, Math.round(R - L), Math.round(B - T));
    // spots that names keep clear of: the buttons on top of the chart, and the text beside the frame
    const o = base.getBoundingClientRect(); covered = info.covers().map(r => [r.left - o.left - 3, r.top - o.top - 3, r.right - o.left + 3, r.bottom - o.top + 3]);
    if (w - R > 150 && T > 0) { covered.push([R + 4, T - 2, R + 160, T + 34]); bx.font = '500 12.5px "Schibsted Grotesk", sans-serif'; bx.fillStyle = '#4A5057'; bx.textAlign = 'left'; bx.textBaseline = 'alphabetic'; ['Depths, wind and routes', 'are inside this frame'].forEach((t, i) => bx.fillText(t, R + 9, T + 12 + 16 * i)); }
  }

  function drawNames(bx) {
    const zoom = V.k < 0.0105 ? 0 : V.k < 0.019 ? 1 : 2, used = boxes; used.push(...covered);
    bx.textAlign = 'center'; bx.textBaseline = 'middle'; bx.lineJoin = 'round';
    for (const [name, e, n, kind, z] of places.labels.concat(info.names)) {
      if (z > zoom || ends && names.includes(name) || routes[sel] && (routes[sel].stays || []).some(q => q.name === name)) continue;
      const [x0, y0] = scr(e - chart.west, chart.north - n); if (x0 < -60 || y0 < -20 || x0 > w + 60 || y0 > h + 20) continue;
      const size = kind === 'l' ? 14 : kind === 'w' ? 13 : 13;
      bx.font = `${kind === 'w' ? 'italic 500' : kind === 't' ? '700' : '500'} ${size}px "Schibsted Grotesk", sans-serif`; bx.letterSpacing = kind === 'l' ? '2px' : kind === 'w' ? '0.6px' : '0px';
      const tw = bx.measureText(name).width / 2 + 3, clash = ([p, q]) => used.some(u => u[0] < p + tw && u[2] > p - tw && u[1] < q + 9 && u[3] > q - 9);
      // waters and islands step aside for numbers and pins; a town's name stays put or is left out
      const free = [[0, 0], [0, 16], [0, -16], [30, 0], [-30, 0], [0, 28], [0, -28], [55, 0], [-55, 0]].slice(0, kind === 't' ? 1 : 9).map(([p, q]) => [x0 + p, y0 + q]).find(p => !clash(p) && p[0] > tw && p[0] < w - tw); if (!free) continue; const [x, y] = free; used.push([x - tw, y - 9, x + tw, y + 9]);
      bx.strokeStyle = kind === 'w' ? 'rgba(255,255,255,.9)' : 'rgba(255,248,214,.9)'; bx.lineWidth = 3.5; bx.strokeText(name, x, y);
      bx.fillStyle = kind === 'w' ? '#0B5570' : kind === 't' ? INK : '#5E5636'; bx.fillText(name, x, y);
    }
    bx.letterSpacing = '0px';
  }

  /* ----- moving parts ----- */
  const scr = (x, y) => [(x - V.x) * V.k + w / 2, (y - V.y) * V.k + h / 2], world = (px, py) => [(px - w / 2) / V.k + V.x, (py - h / 2) / V.k + V.y];
  const wet = (x, y) => { const i = x / chart.cell | 0, j = y / chart.cell | 0; return i >= 0 && j >= 0 && i < chart.w && j < chart.h ? depth[j * chart.w + i] : 0; };

  function arrow(x, y, u, v, len, head, width) {
    const s = Math.hypot(u, v), dx = u / s, dy = -v / s, tx = x + dx * len / 2, ty = y + dy * len / 2, bx0 = x - dx * len / 2, by0 = y - dy * len / 2;
    ox.moveTo(bx0, by0); ox.lineTo(tx - dx * head * 0.7, ty - dy * head * 0.7);
    ox.moveTo(tx, ty); ox.lineTo(tx - dx * head - dy * head * width, ty - dy * head + dx * head * width); ox.lineTo(tx - dx * head + dy * head * width, ty - dy * head - dx * head * width); ox.closePath();
  }
  function field(kind, gap, off) {
    const wx = sampleWx(), f = wx[kind], list = [], s0 = gap / V.k, ax = Math.floor((V.x - w / 2 / V.k) / s0) * s0 + off * s0, ay = Math.floor((V.y - h / 2 / V.k) / s0) * s0 + off * s0;
    for (let y = ay; y < V.y + h / 2 / V.k; y += s0) for (let x = ax; x < V.x + w / 2 / V.k; x += s0) {
      if (x < 0 || y < 0 || x > W || y > H || !wet(x, y)) continue;
      if (kind === 'current' && f.have) { const i = Math.round((x - f.x0) / f.step), j = Math.round((y - f.y0) / f.step); if (!f.have[Math.min(f.ny - 1, j) * f.nx + Math.min(f.nx - 1, i)]) continue; }
      const [u, v] = E.read(f, x, y, time); list.push([...scr(x, y), u, v, Math.hypot(u, v)]);
    }
    return list;
  }

  const at = (r, t) => {                                             // where is the boat at this hour?
    const L = r.log; let a = 0, b = L.length - 1; if (t <= L[0][0]) return { i: 0, f: 0, p: L[0], x: L[0][1], y: L[0][2], done: false };
    if (t >= L[b][0]) return { i: b, f: 0, p: L[b], x: L[b][1], y: L[b][2], done: true };
    while (b - a > 1) { const m = a + b >> 1; if (L[m][0] <= t) a = m; else b = m; }
    const f = (t - L[a][0]) / Math.max(1e-9, L[b][0] - L[a][0]); return { i: a, f, p: L[a], x: L[a][1] + (L[b][1] - L[a][1]) * f, y: L[a][2] + (L[b][2] - L[a][2]) * f, done: false };
  };

  function drawOver() {
    ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.clearRect(0, 0, w, h); ox.lineCap = 'round'; ox.lineJoin = 'round';
    if (show.current) {
      ox.strokeStyle = ox.fillStyle = TIDE;
      for (const [lo, hi, a] of [[0.12, 0.4, 0.45], [0.4, 0.8, 0.7], [0.8, 99, 1]]) {
        ox.globalAlpha = a; ox.lineWidth = 1.4; ox.beginPath();
        for (const [x, y, u, v, s] of field('current', 40, 0.5)) if (s >= lo && s < hi) arrow(x, y, u, v, 8 + Math.min(1.6, s) * 13, 6, 0.42);
        ox.stroke(); ox.fill();
      }
      ox.globalAlpha = 1;
    }
    if (show.wind) {
      ox.strokeStyle = ox.fillStyle = '#5A6068'; ox.lineWidth = 1.6; ox.beginPath();
      for (const [x, y, u, v, s] of field('wind', 120, 0)) if (s > 1) arrow(x, y, u, v, 12 + Math.min(40, s) * 0.95, 9, 0.36);
      ox.stroke(); ox.fill();
    }
    boxes = ends ? ends.map((p, i) => { const [x, y] = scr(p[0], p[1]); return [x - 16, y - 14, x + 30 + 8.5 * label(i).length, y + 14]; }) : []; 
    if (respot && routes[sel]) {                                       // numbers and signs keep off the big boat, its wind arrow and the marks for engine and sails, and then stay where they are while it sails on
      const b = helm(routes[sel], time), [x, y] = scr(b.x, b.y), a = at(routes[sel], time).p[5] * Math.PI / 180, z = boatSize(); const block = (...q) => { q.off = true; boxes.push(q); }; block(x - z / 2, y - z / 2, x + z / 2, y + z / 2); for (const [u, v] of [...(routes[sel].trims || []).map(q => [q.x, q.y]), ...routes[sel].power.flatMap(q => [q.from, q.to])]) { const [p, q] = scr(u, v); block(p - 7, q - 7, p + 7, q + 7); }
      for (let d = z * 0.62; d < z * 0.62 + 62; d += 12) block(x + Math.sin(a) * d - 9, y - Math.cos(a) * d - 9, x + Math.sin(a) * d + 9, y - Math.cos(a) * d + 9);
    }
    const place = routes[sel] && signSpots(routes[sel]); for (let i = 0; i < routes.length; i++) routes[i].spot = findSpot(routes[i], i); const signs = place ? place() : []; if (respot) { respot = false; boxes = boxes.filter(b => !b.off); }
    // routes: chosen one last, so it lies on top
    const order = routes.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    for (const i of order) {
      const r = routes[i], big = i === sel || i === hot, wide = i === 0 ? 6 : big ? 4.5 : 3; line(r.points);
      ox.strokeStyle = '#fff'; ox.globalAlpha = 0.95; ox.lineWidth = i === 0 ? 10 : big ? 8 : 6; ox.stroke(); ox.strokeStyle = r.color; ox.globalAlpha = 1; ox.lineWidth = wide;
      for (const q of r.parts) { ox.setLineDash(q.engine ? [wide * 1.5, wide * 1.2] : []); ox.lineCap = q.engine ? 'butt' : 'round'; line(q.points); ox.stroke(); }      // dashed: under engine
      ox.setLineDash([]); ox.lineCap = 'round';
    }
    ox.globalAlpha = 1; for (const i of order) if (i !== sel && i !== hot) own(routes[i]);
    if (!show.tiles) drawNames(ox);
    for (const i of order) badge(routes[i], i);
    if (ends) ends.forEach((p, i) => pin(p, i));
    for (const q of signs) sign(q, routes[sel].color);
    for (const i of order) boat(routes[i], i);
  }
  // where routes share water only one colour shows: give each number a short piece of line in its own colour
  function own(r) {
    if (!r.spot) return; const P = r.points, [sx, sy] = r.spot, reach = 30; let n = 0, bd = 1e9; const s = P.map((p, i) => { const q = scr(p[0], p[1]), d = Math.hypot(q[0] - sx, q[1] - sy); if (d < bd) { bd = d; n = i; } return q; });
    const go = dir => { const out = []; let left = reach; for (let i = n; i + dir >= 0 && i + dir < s.length && left > 0; i += dir) { const [a, b] = s[i], [c, d] = s[i + dir], l = Math.hypot(c - a, d - b), f = l > left ? left / l : 1; out.push([a + (c - a) * f, b + (d - b) * f]); left -= l; } return out; };
    const p = [...go(-1).reverse(), s[n], ...go(1)]; ox.beginPath(); p.forEach(([x, y], i) => { if (i) ox.lineTo(x, y); else ox.moveTo(x, y); }); ox.strokeStyle = '#fff'; ox.lineWidth = 6.5; ox.stroke(); ox.strokeStyle = r.color; ox.lineWidth = 3.5; ox.stroke();
  }
  const label = i => names[i] && names[i] !== 'My point' ? names[i] : i ? 'Finish' : 'Start';
  const rank = i => i === hot ? 9 : i === sel ? 8 : i === 0 ? 7 : -i;
  function line(pts) { ox.beginPath(); pts.forEach((p, i) => { const [x, y] = scr(p[0], p[1]); if (i) ox.lineTo(x, y); else ox.moveTo(x, y); }); }
  function findSpot(r, i) {
    if (!r.tags.length) return null; const R = i === 0 ? 13 : 11, ok = ([x, y]) => x > 20 && y > 60 && x < w - 20 && y < h - 40 && !boxes.some(b => b[0] < x + R + 3 && b[2] > x - R - 3 && b[1] < y + R + 3 && b[3] > y - R - 3);
    if (respot || !r.tag) r.tag = r.tags.find(p => ok(scr(p[0], p[1]))) || r.tags[0]; const [x, y] = scr(r.tag[0], r.tag[1]); boxes.push([x - R - 2, y - R - 2, x + R + 2, y + R + 2]); return [x, y];
  }
  /* Signs along the chosen route: nights in harbour, where the engine goes on and off, and where the sails change. Each looks for a free spot beside its place:
   * the harbours first, then the numbers of the routes, then the others. On and off lie together in one sign when they are close on the screen.
   * A sign that finds no room is only a mark until you zoom in. */
  const FAR = tw => [[-tw / 2, -58], [-tw / 2, 58], [46, -72], [46, 72], [-46 - tw, -72], [-46 - tw, 72], [70, 0], [-70 - tw, 0], [110, 40], [110, -40], [-110 - tw, 40], [-110 - tw, -40]], SPOTS = tw => [[15, 0], [-15 - tw, 0], [10, -25], [10, 25], [-10 - tw, -25], [-10 - tw, 25], [-tw / 2, -32], [-tw / 2, 32], [22, 46], [22, -46], [-22 - tw, 46], [-22 - tw, -46]], signFont = kind => `${kind === 'stay' ? 700 : 600} 12.5px "Schibsted Grotesk", sans-serif`;
  function signSpots(r) {
    const out = [], view = [V.k, V.x, V.y, w, h].join(), hit = (b, l) => l.some(u => u[0] < b[2] + 3 && u[2] > b[0] - 3 && u[1] < b[3] + 3 && u[3] > b[1] - 3), free = b => b[0] > 6 && b[1] > 6 && b[2] < w - 6 && b[3] < h - 6 && !hit(b, boxes) && !hit(b, covered);
    const pins = [...(ends || []), ...(r.stays || []).map(z => [z.x, z.y])].map(p => scr(p[0], p[1])), apart = ([x, y]) => pins.every(([u, v]) => Math.hypot(u - x, v - y) >= 12);
    const put = (own, key, x, y, text, kind, dots) => {
      if (respot || own.view !== view) { own.view = view; own.sign = {}; }                    // signs stay where they are while the boat sails on
      ox.font = signFont(kind); const tw = ox.measureText(text).width + (kind === 'engine' ? 12 : 29), box = ([dx, dy]) => [x + dx, y + dy - 10, x + dx + tw, y + dy + 10];
      const thread = b => { const u = Math.max(b[0], Math.min(b[2], x)) - x, v = Math.max(b[1], Math.min(b[3], y)) - y, n = Math.hypot(u, v) / 7 | 0, l = []; for (let i = 2; i < n; i++) l.push([x + u * i / n - 2, y + v * i / n - 2, x + u * i / n + 2, y + v * i / n + 2]); return l; };      // the line from the place to its sign
      const others = boxes.filter(b => !b.off && !(b[0] < x && b[2] > x && b[1] < y && b[3] > y)), good = d => free(box(d)) && !thread(box(d)).some(l => hit(l, others));
      if (own.sign[key] === undefined) own.sign[key] = SPOTS(tw).find(good) || (kind === 'engine' && key !== 'inout' && FAR(tw).find(good)) || (kind === 'stay' ? [15, 0] : null);
      const q = { x, y, text, kind, dots: dots.filter(apart), box: own.sign[key] && box(own.sign[key]), reef: own.reef, half: own.half, night: own.night }; if (q.box) boxes.push(q.box, ...thread(q.box)); out.push(q);
    };
    for (const z of r.stays || []) { const [x, y] = scr(z.x, z.y); boxes.push([x - 10, y - 10, x + 10, y + 10]); put(z, 'stay', x, y, `${z.name} ${info.hhmm(z.from)} to ${info.hhmm(z.to)}`, 'stay', []); }
    return () => {
      // in and out of a harbour for the night: one sign for both, as long as they are close on the screen
      const near = (p, z) => { const [x, y] = scr(p[0], p[1]), [u, v] = scr(z.x, z.y); return Math.hypot(x - u, y - v) < 45; }, same = new Set(), both = [];
      for (const z of r.stays || []) { const i = r.power.find(q => Math.abs(q.off - z.from) < 1e-3), o = r.power.find(q => Math.abs(q.on - z.to) < 1e-3); if (i && o && near(i.from, z) && near(o.to, z)) { same.add(i).add(o); both.push([z, i, o]); } }
      const first = q => q === r.power[0] ? 1 : 0, long = q => q.off - q.on; for (const q of r.power.filter(q => !same.has(q)).sort((a, b) => first(b) - first(a) || long(b) - long(a))) {
        const a = scr(q.from[0], q.from[1]), b = scr(q.to[0], q.to[1]), gap = Math.hypot(a[0] - b[0], a[1] - b[1]), on = info.hhmm(q.on), off = info.hhmm(q.off), then = q.then ? ', then ' + q.then : '';
        if (gap > 90) { put(q, 'on', a[0], a[1], 'Engine on ' + on, 'engine', [[...a, 1]]); put(q, 'off', b[0], b[1], `Engine off ${off}${then}`, 'engine', [[...b, 0]]); }
        else put(q, 'both', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, `Engine ${on} to ${off}${then}`, 'engine', gap > 15 ? [[...a, 1], [...b, 0]] : [[...a, 1]]);
      }
      for (const [z, i, o] of both) { const [x, y] = scr(z.x, z.y); put(z, 'inout', x, y, `Engine ${info.hhmm(i.on)} to ${info.hhmm(i.off)}, ${info.hhmm(o.on)} to ${info.hhmm(o.off)}${o.then ? ', then ' + o.then : ''}`, 'engine', []); }
      for (const z of r.trims || []) { const [x, y] = scr(z.x, z.y); put(z, 'sail', x, y, `${z.text} ${info.hhmm(z.t)}`, 'sail', [[x, y, 0]]); }
      return out;
    };
  }
  // a small pair of sails, as much as is up
  function sails(x, y, reef, half) {
    const m = [11, 9, 7][reef], f = half ? 6.5 : [11, 8.8, 6.5][reef]; ox.lineWidth = 1; ox.strokeStyle = INK; ox.lineJoin = 'round'; for (const [q, dx, len] of [[f, -1, 0.5], [m, 1, 0.62]]) { ox.beginPath(); ox.moveTo(x + dx * 0.7, y + 5.5); ox.lineTo(x + dx * 0.7, y + 5.5 - q); ox.lineTo(x + dx * (0.7 + q * len), y + 5.5); ox.closePath(); ox.fillStyle = dx < 0 ? '#FFE98A' : '#fff'; ox.fill(); ox.stroke(); }
  }
  function sign(q, color) {
    if (q.box) { const [x0, y0, x1, y1] = q.box, tx = Math.max(x0, Math.min(x1, q.x)), ty = Math.max(y0, Math.min(y1, q.y)), far = Math.hypot(tx - q.x, ty - q.y), k = 10 / far; if (far > 13) for (const [c, lw] of [['#fff', 4], [color, 1.5]]) { ox.strokeStyle = c; ox.lineWidth = lw; ox.beginPath(); ox.moveTo(q.x + (tx - q.x) * k, q.y + (ty - q.y) * k); ox.lineTo(tx, ty); ox.stroke(); } }
    if (q.kind === 'stay') { ox.beginPath(); ox.arc(q.x, q.y, 9, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.beginPath(); ox.arc(q.x, q.y, 7.5, 0, 7); ox.fillStyle = INK; ox.fill(); BOATS.harbour(ox, q.x, q.y, 4.6, '#fff', q.night); }
    for (const [x, y, on] of q.dots) {
      if (q.kind === 'sail') { ox.beginPath(); ox.moveTo(x, y - 6); ox.lineTo(x + 5.5, y + 4); ox.lineTo(x - 5.5, y + 4); ox.closePath(); ox.lineJoin = 'round'; ox.lineWidth = 4.5; ox.strokeStyle = '#fff'; ox.stroke(); ox.fillStyle = '#fff'; ox.fill(); ox.lineWidth = 2; ox.strokeStyle = color; ox.stroke(); continue; }
      ox.beginPath(); ox.arc(x, y, 6.5, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.beginPath(); ox.arc(x, y, on ? 5 : 4, 0, 7); if (on) { ox.fillStyle = color; ox.fill(); } else { ox.strokeStyle = color; ox.lineWidth = 2.2; ox.stroke(); }      // full: on, open: off
    }
    if (!q.box) return; const [x0, y0, x1, y1] = q.box, dark = q.kind === 'stay', in0 = q.kind === 'engine' ? 6 : 23; ox.fillStyle = dark ? INK : '#fff'; ox.fillRect(x0, y0, x1 - x0, y1 - y0); ox.strokeStyle = dark ? INK : color; ox.lineWidth = 1.5; ox.strokeRect(x0, y0, x1 - x0, y1 - y0);
    if (dark) BOATS.harbour(ox, x0 + 12, (y0 + y1) / 2, 5.5, '#fff', q.night); else if (q.kind === 'sail') sails(x0 + 11, (y0 + y1) / 2, q.reef, q.half);
    ox.font = signFont(q.kind); ox.textAlign = 'left'; ox.textBaseline = 'middle'; ox.fillStyle = dark ? '#fff' : INK; ox.fillText(q.text, x0 + in0, (y0 + y1) / 2 + 0.5);
  }
  function badge(r, i) {
    if (!r.spot) return; const [x, y] = r.spot, R = i === 0 ? 13 : 11;
    ox.beginPath(); ox.arc(x, y, R + 2, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.beginPath(); ox.arc(x, y, R, 0, 7); ox.fillStyle = r.color; ox.fill();
    ox.fillStyle = '#fff'; ox.font = `700 ${i === 0 ? 15 : 13}px "Schibsted Grotesk", sans-serif`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.fillText(i + 1, x, y + 0.5);
  }
  // how the boat lies at this hour: where the bow points (into the current, not along the line), which side the wind is on (3 = under engine, 4 = in harbour), angle and speed, and how much sail is up
  function helm(r, t) { const b = at(r, t), p = b.p, z = (r.sails || []).find(q => t >= q.t0 && t < q.t1) || {}; return { reef: z.reef || 0, half: !!z.half, x: b.x, y: b.y, heading: p[12], side: p[11], port: Math.sin((p[5] - p[12]) * Math.PI / 180) < 0, twa: p[6], stw: p[7] }; }
  const boatSize = () => Math.min(80, 56 + V.k * 700);
  function boat(r, i) {
    const b = helm(r, time), [x, y] = scr(b.x, b.y), main = i === sel; if (!main && (time < r.log[0][0] - 1e-6 || time >= r.arrive || b.side === 4)) return; if (!main) { BOATS.above(ox, x, y, { heading: b.heading, twa: b.twa, side: b.side, size: 30, color: r.color, deck: r.color }); return; }
    const p = at(r, time).p, size = boatSize(); if (show.wind && b.side !== 4) { const [tx, ty] = BOATS.wind(ox, x, y, p[5], size * 0.62, size * 0.62 + 46, '#1F2933'); label2(Math.round(p[4]) + ' kn', tx, ty); }
    BOATS.above(ox, x, y, { heading: b.heading, twa: b.twa, side: b.side, reef: b.reef, half: b.half, size, color: r.color, deck: '#fff' });
  }
  function label2(t, x, y) { ox.font = '700 13px "Schibsted Grotesk", sans-serif'; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round'; ox.strokeStyle = '#fff'; ox.lineWidth = 4; ox.strokeText(t, x, y); ox.fillStyle = '#1F2933'; ox.fillText(t, x, y); }
  function pin(p, i) {
    const [x, y] = scr(p[0], p[1]); ox.beginPath(); ox.arc(x, y, 8, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.lineWidth = 2.5; ox.strokeStyle = INK; ox.stroke();
    ox.beginPath(); ox.arc(x, y, 3, 0, 7); ox.fillStyle = INK; ox.fill();
    const t = label(i); ox.font = '700 13px "Schibsted Grotesk", sans-serif'; ox.textAlign = 'left'; ox.textBaseline = 'middle';
    const tw = ox.measureText(t).width, tx = x + 14; ox.fillStyle = '#fff'; ox.fillRect(tx - 4, y - 10, tw + 8, 20); ox.strokeStyle = INK; ox.lineWidth = 1; ox.strokeRect(tx - 4, y - 10, tw + 8, 20); ox.fillStyle = INK; ox.fillText(t, tx, y + 0.5);
  }

  /* ----- view ----- */
  function size() {
    const r = base.parentElement.getBoundingClientRect(); w = r.width; h = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [base, over]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; } dirty = true;
  }
  function clampView() { V.k = Math.max(Math.min(w / W, h / H) * 0.72, Math.min(0.25, V.k)); V.x = Math.max(0, Math.min(W, V.x)); V.y = Math.max(0, Math.min(H, V.y)); }
  function zoom(f, px = w / 2, py = h / 2) { last = null; const [a, b] = world(px, py); V.k *= f; clampView(); V.x = a - (px - w / 2) / V.k; V.y = b - (py - h / 2) / V.k; clampView(); dirty = true; }
  // is every one of these points on screen, or has the person chosen the view themselves?
  const fine = pts => !last || pts.every(p => { const [x, y] = scr(p[0], p[1]); return x > 8 && y > 8 && x < w - 8 && y < h - 8; });
  function fit(pts, pad = 60, inset = [0, 0, 0, 0]) {                  // inset: room taken by buttons at the top, right, bottom and left
    last = [pts, pad, inset];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const [t, r, b, l] = inset; V.k = Math.min((w - l - r - 2 * pad) / Math.max(4000, x1 - x0), (h - t - b - 2 * pad) / Math.max(4000, y1 - y0)); clampView(); V.x = (x0 + x1) / 2 + (r - l) / 2 / V.k; V.y = (y0 + y1) / 2 + (b - t) / 2 / V.k; clampView(); dirty = true;
  }

  /* ----- pointer ----- */
  const fingers = new Map(); let moved = 0;
  const nearEnd = (px, py, finger) => ends ? ends.findIndex(p => { const [x, y] = scr(p[0], p[1]); return Math.hypot(px - x, py - y) < (finger ? 28 : 16); }) : -1;
  function nearRoute(px, py, finger) {
    let best = -1, bd = finger ? 20 : 9; routes.forEach((r, i) => { for (let k = 1; k < r.points.length; k++) {
      const [xa, ya] = scr(...r.points[k - 1]), [xb, yb] = scr(...r.points[k]), ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey, f = l ? Math.max(0, Math.min(1, ((px - xa) * ex + (py - ya) * ey) / l)) : 0, d = Math.hypot(px - xa - f * ex, py - ya - f * ey) + (i === sel ? 0 : i * 0.01);
      if (d < bd) { bd = d; best = i; } } }); return best;
  }
  const pos = e => { const r = over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  over.addEventListener('pointerdown', e => { const p = pos(e); over.setPointerCapture(e.pointerId); fingers.set(e.pointerId, p); moved = 0; const n = nearEnd(...p, e.pointerType === 'touch'); drag = fingers.size === 1 && n >= 0 ? { end: n } : { pan: true }; });
  over.addEventListener('pointermove', e => {
    const p = pos(e), was = fingers.get(e.pointerId);
    if (!was) { const n = nearEnd(...p), r = n < 0 ? nearRoute(...p) : -1; over.style.cursor = n >= 0 ? 'grab' : r >= 0 ? 'pointer' : 'default'; if (r !== hot) { hot = r; emit('hover', r); dirtyOver(); } emit('point', world(...p)); return; }
    moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
    if (fingers.size === 2) { const o = [...fingers].find(([id]) => id !== e.pointerId)[1]; zoom(Math.hypot(p[0] - o[0], p[1] - o[1]) / Math.max(1, Math.hypot(was[0] - o[0], was[1] - o[1])), (p[0] + o[0]) / 2, (p[1] + o[1]) / 2); }
    else if (drag && drag.end >= 0) { ends[drag.end] = world(...p); dirtyOver(); }
    else { if (moved > 4) last = null; V.x -= (p[0] - was[0]) / V.k; V.y -= (p[1] - was[1]) / V.k; clampView(); dirty = true; }
    fingers.set(e.pointerId, p);
  });
  const up = e => {
    if (!fingers.has(e.pointerId)) return; const p = pos(e); fingers.delete(e.pointerId);
    if (drag && drag.end >= 0 && moved > 4) emit('end', drag.end, ends[drag.end]); else if (moved < (e.pointerType === 'touch' ? 12 : 5)) { const r = nearRoute(...p, e.pointerType === 'touch'); if (r >= 0) emit('pick', r); } drag = null;
  };
  over.addEventListener('pointerup', up); over.addEventListener('pointercancel', up);
  over.addEventListener('pointerleave', () => { if (hot >= 0) { hot = -1; emit('hover', -1); dirtyOver(); } emit('point', null); });
  over.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), ...pos(e)); }, { passive: false });
  over.addEventListener('dblclick', e => zoom(1.8, ...pos(e)));

  const emit = (n, ...a) => (listeners[n] || (() => {}))(...a); let overDirty = true; const dirtyOver = () => { overDirty = true; };
  (function loop() { if (dirty) { respot = true; drawBase(); drawOver(); dirty = overDirty = false; } else if (overDirty) { drawOver(); overDirty = false; } requestAnimationFrame(loop); })();
  new ResizeObserver(() => { const had = w; size(); if (!had) emit('ready'); else if (last) fit(...last); }).observe(base.parentElement);

  return {
    on: (n, f) => { listeners[n] = f; }, show, fit, fine, zoom, at, helm, wet, scr, area: [[0, 0], [W, H]],
    refresh: () => { dirty = true; },
    setRoutes(r, e) {
      for (const q of r) { q.parts = []; q.modes.forEach((m, k) => { const z = q.parts[q.parts.length - 1], engine = m === 2; if (z && z.engine === engine) z.points.push(q.points[k + 1]); else q.parts.push({ engine, points: [q.points[k], q.points[k + 1]] }); }); }
      routes = r; ends = e ? e.map(p => p.slice()) : ends; sel = 0; hot = -1; respot = true; dirtyOver(); },
    setEnds(e, n) { ends = e.map(p => p.slice()); if (n) names = n; dirtyOver(); }, select(i) { sel = i; dirtyOver(); }, hover(i) { hot = i; dirtyOver(); }, setTime(t) { time = t; dirtyOver(); }
  };
}
