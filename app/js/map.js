/* The map: the whole world, down to single harbours. Four canvases, from below: the water with the colours of the weather (base), streaks that move with it (flow),
 * the land (ground, see-through where there is water), and everything that belongs to the trip (over).
 *
 * Outside this file places are latitude and longitude. Inside, everything is drawn in the square world of web maps (0 to 1, Mercator), so north is always up.
 * Routes, wind and current come on the flat map of their region, in metres; region.plane leads back to latitude and longitude. */
function makeMap(base, over, E, info) {
  'use strict';
  const { PLANE, LAND: PIECES, world, home, places, flow, ground, marks } = info, { mercX, mercY, lonOf, latOf } = PLANE;
  const INK = '#000', LAND = '#FFF4B8', SHORE = '#4A4530', SEA = '#E4EFF5', TIDE = '#00688A', GRID = 'rgba(0,70,100,.16)', EARTH = 40075016.7, FONT = '"Schibsted Grotesk", sans-serif', RAD = Math.PI / 180;
  const KIND = { motor: { color: '#8A5A00', wash: 'rgba(245,196,107,.22)', text: 'Engine on' }, engine: { color: '#0B6B35', wash: 'rgba(11,107,53,.10)', text: 'Engine off' }, out: { color: '#A3201D', wash: 'rgba(163,32,29,.10)', text: 'Keep out' } };
  const bx = base.getContext('2d'), gx = ground.getContext('2d'), ox = over.getContext('2d');
  const V = { x: mercX(5.2), y: mercY(60), k: 60000 };              // centre, and pixels for the whole width of the world
  const show = { layer: 'wind', ports: true, official: false, marks: true };      // layer: wind, gust, wave, current or nothing
  const sky = SKY.layer(flow, { PLANE, world, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, few: matchMedia('(pointer: coarse)').matches }); let skyDirty = false;
  let w = 0, h = 0, dpr = 1, region = null, routes = [], sel = 0, hot = -1, time = 0, ends = null, names = ['', ''], zones = [], zone = null, armed = null, boxes = [], covered = [], respot = true, last = null, drag = null, dirty = true, listeners = {}, still = 0, port = null, dots = [], stops = [], held = -1, ghost = null, tip = null, pulled = null, hint = true, drawing = false, aimAt = null, ruled = false, seen2 = [], mark = null, lamp = null;
  const emit = (n, ...a) => (listeners[n] || (() => {}))(...a); let overDirty = true; const dirtyOver = () => { overDirty = true; };

  /* ----- places on the screen ----- */
  const put = (X, Y) => [(X - V.x) * V.k + w / 2, (Y - V.y) * V.k + h / 2], spot = (lat, lon) => { const X = mercX(lon); return put(X + Math.round(V.x - X), mercY(lat)); };
  const under = (px, py) => { const X = (px - w / 2) / V.k + V.x, Y = Math.max(0, Math.min(1, (py - h / 2) / V.k + V.y)); return [latOf(Y), lonOf(X - Math.floor(X))]; };
  // from the flat map of the region. The region keeps together also where it crosses 180 degrees
  const flat = (x, y) => { const [a, b] = region.plane.toLL(x, y), X = mercX(b); return [X + Math.round(region.mid - X), mercY(a)]; }, lift = () => Math.round(V.x - region.mid), scr = (x, y) => { const [X, Y] = flat(x, y); return put(X + lift(), Y); }, turn = (x, y) => region.plane.turn(x, y);
  const metre = (lat = latOf(V.y)) => V.k / (EARTH * Math.max(0.05, Math.cos(lat * RAD)));      // pixels for a metre
  const Zoom = () => Math.log2(V.k / 256);
  const wet = (x, y) => { const c = region.chart, i = x / c.cell | 0, j = y / c.cell | 0; return x >= 0 && y >= 0 && i < c.w && j < c.h ? region.depth[j * c.w + i] : -1; };

  /* ----- the detailed chart between Bergen and Haugesund: depths as a picture, its own coast ----- */
  const H = (() => {
    const C = home.chart, W = C.w * C.cell, T = C.h * C.cell, nx = 44, ny = 80, X = new Float64Array((nx + 1) * (ny + 1)), Y = X.slice(); for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) { const [a, b] = home.plane.toLL(W * i / nx, T * j / ny); X[k] = mercX(b); Y[k] = mercY(a); }
    const at = (x, y) => { const u = Math.max(0, Math.min(nx - 1e-9, x / W * nx)), v = Math.max(0, Math.min(ny - 1e-9, y / T * ny)), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * (nx + 1) + i, q = k + nx + 1; return [(1 - g) * ((1 - f) * X[k] + f * X[k + 1]) + g * ((1 - f) * X[q] + f * X[q + 1]), (1 - g) * ((1 - f) * Y[k] + f * Y[k + 1]) + g * ((1 - f) * Y[q] + f * Y[q + 1])]; };
    const edge = []; for (let i = 0; i <= 20; i++) edge.push(at(W * i / 20, 0)); for (let j = 1; j <= 40; j++) edge.push(at(W, T * j / 40)); for (let i = 19; i >= 0; i--) edge.push(at(W * i / 20, T)); for (let j = 39; j > 0; j--) edge.push(at(0, T * j / 40));
    const box = [Math.min(...edge.map(p => p[0])), Math.min(...edge.map(p => p[1])), Math.max(...edge.map(p => p[0])), Math.max(...edge.map(p => p[1]))]; let tint = null, coast = null;
    function picture() {
      tint = document.createElement('canvas'); tint.width = C.w >> 1; tint.height = C.h >> 1; const c = tint.getContext('2d'), im = c.createImageData(tint.width, tint.height), d = im.data, depth = home.depth;
      const col = [[255, 244, 184], [158, 214, 236], [203, 234, 246], [226, 244, 251], [240, 250, 253], [248, 253, 255], [252, 254, 255], [255, 255, 255]];
      for (let y = 0, p = 0; y < tint.height; y++) for (let x = 0; x < tint.width; x++, p += 4) {
        let r = 0, g = 0, b = 0, n = 0;                              // average the four squares, water only, so depth borders look smooth
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = depth[(y * 2 + j) * C.w + x * 2 + i]; if (k) { r += col[k][0]; g += col[k][1]; b += col[k][2]; n++; } }
        if (n) { d[p] = r / n; d[p + 1] = g / n; d[p + 2] = b / n; } else { d[p] = col[1][0]; d[p + 1] = col[1][1]; d[p + 2] = col[1][2]; } d[p + 3] = 255;
      } c.putImageData(im, 0, 0);
      coast = home.coast.flatMap(z => z.rings).map(r => { const p = new Float32Array(r.length), b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < r.length; i += 2) { const q = at(r[i], r[i + 1]), x = q[0] - box[0], y = q[1] - box[1]; p[i] = x; p[i + 1] = y; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return { p, box: b, cut: null }; });
    }
    const frame = (c, X0, Y0, k) => { c.beginPath(); edge.forEach(([X, Y], i) => { const x = (X - X0) * k, y = (Y - Y0) * k; if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.closePath(); };
    function water(c, X0, Y0, k, S) {
      if (!tint) picture(); const px = (X, Y) => [(X - X0) * k, (Y - Y0) * k];
      c.save(); frame(c, X0, Y0, k); c.clip(); c.fillStyle = '#fff'; c.fillRect(0, 0, S, S); const m = c.getTransform(), bw = 140, bh = 158; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      for (let j = 0; j * bh < tint.height; j++) for (let i = 0; i * bw < tint.width; i++) {
        const s = C.cell * 2, [xa, ya] = px(...at(i * bw * s, j * bh * s)), [xb, yb] = px(...at((i + 1) * bw * s, j * bh * s)), [xc, yc] = px(...at(i * bw * s, (j + 1) * bh * s)); if (Math.max(xa, xb, xc) + 40 < 0 || Math.max(ya, yb, yc) + 40 < 0 || Math.min(xa, xb, xc) - 40 > S || Math.min(ya, yb, yc) - 40 > S) continue;
        c.setTransform(m.a * (xb - xa) / bw, m.a * (yb - ya) / bw, m.a * (xc - xa) / bh, m.a * (yc - ya) / bh, m.a * xa + m.e, m.a * ya + m.f); const o = 0.7 / Math.max(1e-6, Math.hypot(xb - xa, yb - ya) / bw); c.drawImage(tint, i * bw, j * bh, bw, bh, 0, 0, bw + o, bh + o);
      }
      c.setTransform(m); c.restore();
    }
    function shore(c, X0, Y0, k, S) { if (!tint) picture(); c.save(); frame(c, X0, Y0, k); c.clip(); c.clearRect(-1, -1, S + 2, S + 2); rings(c, coast, (box[0] - X0) * k, (box[1] - Y0) * k, k, S, 1.4); c.restore(); frame(c, X0, Y0, k); c.strokeStyle = 'rgba(0,60,90,.45)'; c.lineWidth = 1; c.stroke(); }
    return { box, at, water, shore, covers: (lat, lon) => { const [x, y] = home.plane.toXY(lat, lon); return x > 0 && y > 0 && x < W && y < T; } };
  })();

  /* ----- drawing land ----- */
  // A ring as a path. Points that lie outside on the same side as the one before are left out, and steps smaller than the eye can see.
  function trace(c, p, sx, sy, k, S) {
    const n = p.length, M = 8; let lx = 0, ly = 0, side = 0, held = false, hx = 0, hy = 0;
    for (let i = 0; i < n; i += 2) {
      const x = p[i] * k + sx, y = p[i + 1] * k + sy, code = (x < -M ? 1 : x > S + M ? 2 : 0) | (y < -M ? 4 : y > S + M ? 8 : 0); if (!i) { c.moveTo(x, y); lx = x; ly = y; side = code; continue; }
      if (side & code) { side &= code; held = true; hx = x; hy = y; continue; } if (held) { c.lineTo(hx, hy); lx = hx; ly = hy; held = false; } if (Math.abs(x - lx) + Math.abs(y - ly) < 0.7) { side = code; continue; } c.lineTo(x, y); lx = x; ly = y; side = code;
    } if (held) c.lineTo(hx, hy); c.closePath();
  }
  // the parts of a ring that are coast, not the edge of a map piece
  function shore(c, r, sx, sy, k, S) {
    const p = r.p, m = p.length / 2, M = 8; let pen = false, lx = 0, ly = 0; for (let i = 0; i < m; i++) {
      if (r.cut[i]) { pen = false; continue; } const q = i + 1 === m ? 0 : i + 1, x1 = p[2 * i] * k + sx, y1 = p[2 * i + 1] * k + sy, x2 = p[2 * q] * k + sx, y2 = p[2 * q + 1] * k + sy;
      if (x1 < -M && x2 < -M || y1 < -M && y2 < -M || x1 > S + M && x2 > S + M || y1 > S + M && y2 > S + M) { pen = false; continue; } if (!pen) { c.moveTo(x1, y1); lx = x1; ly = y1; pen = true; } if (Math.abs(x2 - lx) + Math.abs(y2 - ly) < 0.7) continue; c.lineTo(x2, y2); lx = x2; ly = y2;
    }
  }
  const seen = (l, sx, sy, k, S, least) => l.filter(r => { const b = r.box, x0 = b[0] * k + sx, y0 = b[1] * k + sy, x1 = b[2] * k + sx, y1 = b[3] * k + sy; return x1 > -2 && y1 > -2 && x0 < S + 2 && y0 < S + 2 && x1 - x0 + y1 - y0 > least; });
  function rings(c, list, sx, sy, k, S, least, fill = LAND, line = 0.8, seams = []) {      // fill = null: a hole, for lakes
    const l = seen(list, sx, sy, k, S, least); if (!l.length) return; if (!fill) { c.globalCompositeOperation = 'destination-out'; fill = '#000'; } c.beginPath(); for (const r of l) trace(c, r.p, sx, sy, k, S); c.fillStyle = fill; c.fill('evenodd'); c.lineJoin = 'round';
    if (seams.length) { c.beginPath(); for (const [a, b, d, e] of seams) { const t = v => Math.max(-9, Math.min(S + 9, v)); c.moveTo(t(a * k + sx), b * k + sy); c.lineTo(t(d * k + sx), e * k + sy); } c.strokeStyle = fill; c.lineWidth = 1.4; c.lineCap = 'butt'; c.stroke(); } c.globalCompositeOperation = 'source-over';      // no line where two pieces of the map meet
    c.beginPath(); for (const r of l) if (r.cut) shore(c, r, sx, sy, k, S); else trace(c, r.p, sx, sy, k, S); c.strokeStyle = SHORE; c.lineWidth = line; c.stroke();
  }
  // Land in one square picture. False when some of it is still on its way: then a coarser coast stands in for it
  function land(c, X0, Y0, k, S, level) {
    const X1 = X0 + S / k, Y1 = Y0 + S / k; let whole = true; if (Y1 <= 0 || Y0 >= 1) return true;
    for (const [i, j, t] of PIECES.pieces(level, X0 * 360 - 180 + 1e-9, latOf(Math.min(1, Y1)), X1 * 360 - 180 - 1e-9, latOf(Math.max(0, Y0)))) {
      const L = PIECES.LEVELS[level], x = (t + i * L.w / 360 - X0) * k, y = (mercY(Math.min(85.05, -90 + (j + 1) * L.h)) - Y0) * k, y2 = (mercY(-90 + j * L.h) - Y0) * k, ww = L.w / 360 * k, z = world.piece(level, i, j);
      if (z === 0) continue; if (z === 1) { c.fillStyle = LAND; c.fillRect(x - 0.6, y - 0.6, ww + 1.2, y2 - y + 1.2); continue; }
      if (!z) { whole = false; if (level) { c.save(); c.beginPath(); c.rect(x, y, ww, y2 - y); c.clip(); land(c, X0, Y0, k, S, level - 1); c.restore(); } continue; }
      const sx = (t + z.x0 - X0) * k, sy = (z.y0 - Y0) * k, line = level ? 0.8 : 0.6; rings(c, z.land, sx, sy, k, S, level ? 1.1 : 0.9, LAND, line, z.landSeams); if (z.water.length) rings(c, z.water, sx, sy, k, S, level ? 3 : 9, null, line * 0.8, z.waterSeams);
    } return whole;
  }
  const STEPS = [30, 10, 5, 2, 1, 0.5, 1 / 6, 1 / 12, 1 / 30, 1 / 60], gridStep = k => STEPS.find((s, i) => i === STEPS.length - 1 || s / 360 * k < 330 && STEPS[i + 1] / 360 * k < 130);
  function grid(c, X0, Y0, k, S) {
    const s = gridStep(k), W = X0 * 360 - 180, Ea = (X0 + S / k) * 360 - 180, N = latOf(Math.max(0, Y0)), So = latOf(Math.min(1, Y0 + S / k)); c.beginPath(); for (let i = Math.ceil(W / s); i * s <= Ea; i++) { const x = Math.round((mercX(i * s) - X0) * k) + 0.5; c.moveTo(x, 0); c.lineTo(x, S); } for (let j = Math.ceil(So / s); j * s <= N; j++) if (Math.abs(j * s) < 85) { const y = Math.round((mercY(j * s) - Y0) * k) + 0.5; c.moveTo(0, y); c.lineTo(S, y); } c.strokeStyle = GRID; c.lineWidth = 1; c.stroke();
  }

  /* ----- the map in square pictures, kept while the view moves ----- */
  const SIZE = 256; let sheets = [];                                 // the newest last: { k, tiles: Map(id -> { c: the land, d: the depths or null, whole }) }
  function paint(k, i, j, old) {
    const n = Math.round(SIZE * dpr), sheet = q => { const c = q || document.createElement('canvas'); if (!q) c.width = c.height = n; const x = c.getContext('2d'); x.setTransform(n / SIZE, 0, 0, n / SIZE, 0, 0); x.clearRect(0, 0, SIZE, SIZE); return [c, x]; }, [c, x] = sheet(old && old.c), X0 = i * SIZE / k, Y0 = j * SIZE / k; let d = null;
    const z = Math.log2(k / 256), whole = land(x, X0, Y0, k, SIZE, z < 4.4 ? 0 : z < 8.8 ? 1 : 2); if (z > 7.3) for (const t of [Math.floor(X0), Math.floor(X0 + SIZE / k)]) { const a = X0 - t; if (H.box[2] > a && H.box[0] < a + SIZE / k && H.box[3] > Y0 && H.box[1] < Y0 + SIZE / k) { const [e, y] = sheet(old && old.d); H.water(y, a, Y0, k, SIZE); H.shore(x, a, Y0, k, SIZE); d = e; break; } } grid(x, X0, Y0, k, SIZE); return { c, d, whole };
  }
  // what the map shows of the weather. On the official chart only arrows, so that it stays readable
  const weather = () => show.official ? null : show.layer, abroad = () => region && region.src.kind !== 'archive' ? world.wind : null;
  // the finer weather for what is in view, once the map stands still
  let later = 0; function detail() { clearTimeout(later); if (!weather() || !abroad() || Zoom() < 4.4) return; later = setTimeout(() => { const [N, W] = under(0, 0), S = under(0, h)[0]; world.closer(S, W, N, W + w / V.k * 360, Zoom() > 6.4); }, 220); }
  function drawBase() {
    const now = performance.now(); let top = sheets[sheets.length - 1], more = false; if (!top || top.k !== V.k && now - still > 130) { top = { k: V.k, tiles: new Map() }; sheets.push(top); if (sheets.length > 4) sheets.shift(); } else if (top.k !== V.k) more = true;
    for (const c of [bx, gx]) { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.imageSmoothingEnabled = true; } bx.fillStyle = SEA; bx.fillRect(0, 0, w, h); gx.clearRect(0, 0, w, h);
    const snap = v => Math.round(v * dpr) / dpr, lay = (t, x, y, x2, y2) => { gx.clearRect(x, y, x2 - x, y2 - y); gx.drawImage(t.c, x, y, x2 - x, y2 - y); if (t.d) bx.drawImage(t.d, x, y, x2 - x, y2 - y); }; for (const s of sheets) {
      if (s === top && top.k === V.k) continue; const q = V.k / s.k, size = SIZE * q; if (size < 24 || size > 6000) continue; const ax = w / 2 - V.x * V.k, ay = h / 2 - V.y * V.k, turnW = V.k; for (const [id, t] of s.tiles) { const [i, j] = id.split('/').map(Number), y = ay + j * size; if (y > h || y + size < 0) continue; for (const n of [-1, 0, 1]) { const x = ax + i * size + n * turnW; if (x < w && x + size > 0) lay(t, snap(x), snap(y), snap(x + size), snap(y + size)); } }
    }
    if (top.k === V.k) {
      const ax = snap(w / 2 - V.x * V.k), ay = snap(h / 2 - V.y * V.k), todo = []; for (let j = Math.floor(-ay / SIZE); j * SIZE + ay < h; j++) for (let i = Math.floor(-ax / SIZE); i * SIZE + ax < w; i++) { const id = i + '/' + j, t = top.tiles.get(id); if (t) lay(t, i * SIZE + ax, j * SIZE + ay, (i + 1) * SIZE + ax, (j + 1) * SIZE + ay); if (!t || t.stale) todo.push([Math.hypot(i * SIZE + ax + 128 - w / 2, j * SIZE + ay + 128 - h / 2) + (t ? 1e4 : 0), i, j, id, t]); }
      todo.sort((a, b) => a[0] - b[0]); for (const [, i, j, id, t] of todo) { if (performance.now() - now > 14) { more = true; break; } const n = paint(V.k, i, j, t); top.tiles.set(id, n); lay(n, i * SIZE + ax, j * SIZE + ay, (i + 1) * SIZE + ax, (j + 1) * SIZE + ay); }
      if (!more && sheets.length > 1) sheets = sheets.slice(-2); const most = 260 / (dpr * dpr) + 60; if (top.tiles.size > most) for (const id of top.tiles.keys()) { const [i, j] = id.split('/').map(Number), x = i * SIZE + ax, y = j * SIZE + ay; if (x > w + 300 || y > h + 300 || x < -SIZE - 300 || y < -SIZE - 300) top.tiles.delete(id); if (top.tiles.size <= most * 0.8) break; }
    }
    if (region) { sky.look(V, w, h, dpr); if (weather()) sky.paint(bx, region.home ? 1 - 0.42 * Math.max(0, Math.min(1, (Zoom() - 10.4) / 1.6)) : 1); else sky.wipe(); }
    if (show.official) raster('official');
    const o = base.getBoundingClientRect(); covered = info.covers().map(r => [r.left - o.left - 3, r.top - o.top - 3, r.right - o.left + 3, r.bottom - o.top + 3]); return more;
  }
  marks.on(k => { if (k !== -1) dirtyOver(); else if (show.marks && !seen2.length && metre() > 1 / 260) emit('offline', 'marks'); });
  // a new piece of the coast has come: the pictures that show it are drawn again
  world.on((level, i, j) => {
    if (level === 0) { dirtyOver(); return; } if (level === -2) { emit('offline', 'coast'); return; } const L = level > 0 && PIECES.LEVELS[level]; for (const s of sheets) for (const [id, t] of s.tiles) { if (t.whole) continue; if (L) { const [a, b] = id.split('/').map(Number), S = SIZE / s.k, x = a * S - Math.floor(a * S), x0 = i * L.w / 360, y1 = mercY(-90 + j * L.h), y0 = mercY(Math.min(85.05, -90 + (j + 1) * L.h)); if ((x > x0 + L.w / 360 || x + S < x0) && (x - 1 > x0 + L.w / 360 || x - 1 + S < x0) || b * S > y1 || (b + 1) * S < y0) continue; } t.stale = true; } dirty = true;
  });
  const SOURCES = { official: (z, x, y) => `https://cache.kartverket.no/v1/wmts/1.0.0/sjokartraster/default/webmercator/${z}/${y}/${x}.png` }, RANGE = { official: [4, 18] }, tiles = new Map(), fails = { official: 0 }, tried = new Map(), good = t => t && t.complete && !t.bad && t.naturalWidth;
  function raster(kind) {
    const z = Math.min(RANGE[kind][1], Math.round(Math.log2(V.k * (dpr > 1 ? 1.6 : 1) / 256))); if (z < RANGE[kind][0]) return; const n = 2 ** z, size = V.k / n, ax = w / 2 - V.x * V.k, ay = h / 2 - V.y * V.k;
    for (let j = Math.max(0, Math.floor(-ay / size)); j < n && j * size + ay < h; j++) for (let q = Math.floor(-ax / size); q * size + ax < w; q++) {
      const i = ((q % n) + n) % n, id = kind + z + '/' + i + '/' + j, x = q * size + ax, y = j * size + ay; let t = tiles.get(id);
      if (!t) {
        t = new Image(); t.onload = () => { fails[kind] = 0; tried.delete(id); dirty = true; };
        t.onerror = () => { t.bad = true; if (++fails[kind] === 8) emit('offline', kind); const k = (tried.get(id) || 0) + 1; tried.set(id, k); if (k < 4) setTimeout(() => { if (tiles.get(id) === t) { tiles.delete(id); dirty = true; } }, 2500 * k); };      // one that did not come is asked for again, three times
        t.src = SOURCES[kind](z, i, j); tiles.set(id, t); if (tiles.size > 700) tiles.delete(tiles.keys().next().value);
      }
      if (good(t)) { gx.drawImage(t, x, y, size + 0.5, size + 0.5); continue; }
      for (let s = 1; s < 6 && z - s >= RANGE[kind][0]; s++) { const c = tiles.get(kind + (z - s) + '/' + (i >> s) + '/' + (j >> s)), m = 1 << s; if (good(c)) { const b = c.naturalWidth / m; gx.drawImage(c, (i & m - 1) * b, (j & m - 1) * b, b, b, x, y, size + 0.5, size + 0.5); break; } }      // until it comes: a part of a coarser one
    }
  }

  /* ----- arrows for wind and current, with the strength in figures ----- */
  // an arrow with the wind or the stream, and the strength at its tail. All have the same length: the figure and the colour tell the strength
  const tail = (x, y, u, v, text) => { const s = Math.hypot(u, v), q = text.length > 2 ? 24 : 21; return [x - u / s * q, y + v / s * (q - 1)]; };      // where the figure stands
  function vane(x, y, u, v, text, color) {
    const s = Math.hypot(u, v), dx = u / s, dy = -v / s, hx = x + dx * 15, hy = y + dy * 15, tx = x - dx * 11, ty = y - dy * 11, W = 4.6, L = 10; ox.lineCap = 'butt'; for (const [c, a] of [['rgba(255,255,255,.85)', 3.4], [color, 0]]) {
      ox.strokeStyle = ox.fillStyle = c; ox.lineWidth = 2 + a; ox.beginPath(); ox.moveTo(tx - dx * a / 3, ty - dy * a / 3); ox.lineTo(hx - dx * L * 0.8, hy - dy * L * 0.8); ox.stroke(); ox.beginPath(); ox.moveTo(hx, hy); ox.lineTo(hx - dx * L - dy * W, hy - dy * L + dx * W); ox.lineTo(hx - dx * L * 0.76, hy - dy * L * 0.76); ox.lineTo(hx - dx * L + dy * W, hy - dy * L - dx * W); ox.closePath(); if (a) { ox.lineWidth = a; ox.stroke(); } ox.fill();
    }
    ox.font = `700 12px ${FONT}`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round'; ox.strokeStyle = 'rgba(255,255,255,.88)'; ox.lineWidth = 3.4; const [a, b] = tail(x, y, u, v, text); ox.strokeText(text, a, b); ox.fillStyle = color; ox.fillText(text, a, b); ox.lineCap = 'round';
  }
  // they stay clear of names, signs and buttons
  function vanes(z) {
    const k = show.layer; if (!k || z < 1) return; const stream = k === 'current', free = (x, y) => x > 20 && y > 20 && x < w - 20 && y < h - 16 && !boxes.some(b => !b.off && b[0] < x + 20 && b[2] > x - 20 && b[1] < y + 20 && b[3] > y - 20) && !covered.some(b => b[0] < x + 16 && b[2] > x - 16 && b[1] < y + 16 && b[3] > y - 16), put2 = (x, y) => boxes.push([x - 14, y - 14, x + 14, y + 14]);
    // gusts and waves at a place: in the region from its own forecast, elsewhere from the one for the world
    const now = region.src.start + time * 36e5, W = abroad(), scalar = (n, rx, ry, lat, lon) => rx >= 0 ? E.scalar(region.src.wx[n], rx, ry, time) : W ? W[n](lat, lon, now) : null;
    if (k === 'wave') { for (const [x, y, , , , rx, ry, la, lo] of field('wind', 120, 0)) if ((rx >= 0 || world.open(la, lo) > 0.6) && free(x, y)) { const r = scalar('wave', rx, ry, la, lo); if (r === null) continue; const t = r.toFixed(1); ox.font = `700 12.5px ${FONT}`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round'; ox.strokeStyle = 'rgba(255,255,255,.88)'; ox.lineWidth = 3.4; ox.strokeText(t, x, y); ox.fillStyle = '#1D3F73'; ox.fillText(t, x, y); put2(x, y); } return; }
    for (const [x, y, u, v, s, rx, ry, la, lo] of field(stream ? 'current' : 'wind', stream ? region.home ? 74 : 96 : 118, stream ? 0.5 : 0)) { if (s < (stream ? 0.15 : 1) || !free(x, y)) continue; const g = k === 'gust' ? scalar('gust', rx, ry, la, lo) : s; if (g === null) continue; const text = stream ? s.toFixed(1) : String(Math.round(g)), [a, b] = tail(x, y, u, v, text), seat = [a - 4 * text.length, b - 7, a + 4 * text.length, b + 7];
      if (boxes.some(o => !o.off && o[0] < seat[2] && o[2] > seat[0] && o[1] < seat[3] && o[3] > seat[1])) continue; vane(x, y, u, v, text, stream ? '#005368' : '#1F2933'); put2(x, y); boxes.push(seat); }
  }
  // Arrows at fixed places on the map: in the region from its own forecast, everywhere else from the one for the whole world. [x, y, to the east, to the north, speed]
  function field(kind, gap, off) {
    const list = [], s0 = gap / V.k, wx = region.src.wx, f = wx[kind], c = region.chart, W = c.w * c.cell, T = c.h * c.cell, now = region.src.start + time * 36e5, far = abroad() && abroad()[kind];
    for (let j = Math.floor((V.y - h / 2 / V.k) / s0); (j + off) * s0 < V.y + h / 2 / V.k; j++) for (let i = Math.floor((V.x - w / 2 / V.k) / s0); (i + off) * s0 < V.x + w / 2 / V.k; i++) {
      const X = (i + off) * s0, Y = (j + off) * s0; if (Y <= 0.02 || Y >= 0.98) continue; const lat = latOf(Y), lon = lonOf(X - Math.floor(X)), [x, y] = region.plane.toXY(lat, lon); let u, v;
      if (x > 0 && y > 0 && x < W && y < T) {
        if (!wet(x, y)) continue; if (kind === 'current' && f.have) { const p = Math.round((x - f.x0) / f.step), q = Math.round((y - f.y0) / f.step); if (!f.have[Math.min(f.ny - 1, q) * f.nx + Math.min(f.nx - 1, p)]) continue; }
        const [a, b] = E.read(f, x, y, time), t = turn(x, y) * RAD, cs = Math.cos(t), sn = Math.sin(t); u = a * cs + b * sn; v = b * cs - a * sn;
      } else { if (!far || kind === 'current' && Zoom() < 5.2 || !world.sea(lat, lon)) continue; const q = far(lat, lon, now); if (!q) continue; [u, v] = q; }
      const inside = x > 0 && y > 0 && x < W && y < T; list.push([...put(X, Y), u, v, Math.hypot(u, v), inside ? x : -1, y, lat, lon]);
    } return list;
  }
  const at = (r, t) => {                                             // where is the boat at this hour?
    const L = r.log; let a = 0, b = L.length - 1; if (t <= L[0][0]) return { i: 0, f: 0, p: L[0], x: L[0][1], y: L[0][2], done: false };
    if (t >= L[b][0]) return { i: b, f: 0, p: L[b], x: L[b][1], y: L[b][2], done: true };
    while (b - a > 1) { const m = a + b >> 1; if (L[m][0] <= t) a = m; else b = m; }
    const f = (t - L[a][0]) / Math.max(1e-9, L[b][0] - L[a][0]); return { i: a, f, p: L[a], x: L[a][1] + (L[b][1] - L[a][1]) * f, y: L[a][2] + (L[b][2] - L[a][2]) * f, done: false };
  };

  function drawOver() {
    ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.clearRect(0, 0, w, h); ox.lineCap = 'round'; ox.lineJoin = 'round'; if (!region) return; const z = Zoom();
    nameSpots(); boxes = ends ? ends.flatMap((p, i) => { const [x, y] = pinAt(p), [u, v, tw] = nameAt[i]; return v === y ? [[Math.min(x - 16, u - 6), y - 14, Math.max(x + 16, u + tw + 6), y + 14]] : [[x - 12, y - 12, x + 12, y + 12], [u - 6, v - 12, u + tw + 6, v + 12]]; }) : [];
    if (respot && routes[sel]) {                                       // numbers and signs keep off the big boat, its wind arrow and the marks for engine and sails, and then stay where they are while it sails on
      const b = helm(routes[sel], time), [x, y] = scr(b.x, b.y), a = (at(routes[sel], time).p[5] + turn(b.x, b.y)) * RAD, size = boatSize(); const block = (...q) => { q.off = true; boxes.push(q); }; block(x - size / 2, y - size / 2, x + size / 2, y + size / 2); for (const [u, v] of [...(routes[sel].trims || []).map(q => [q.x, q.y]), ...routes[sel].power.flatMap(q => [q.from, q.to])]) { const [p, q] = scr(u, v); block(p - 7, q - 7, p + 7, q + 7); }
      for (let d = size * 0.62; d < size * 0.62 + 62; d += 12) block(x + Math.sin(a) * d - 9, y - Math.cos(a) * d - 9, x + Math.sin(a) * d + 9, y - Math.cos(a) * d + 9);
    }
    circles(); const flags = stopSpots();
    const place = routes[sel] && !speck(routes[sel]) && signSpots(routes[sel]); const change = respot && routes[sel] ? (routes[sel].oils || []).map(q => { const [p, b] = scr(q.x, q.y); return [p - 60, b - 39, p + 60, b + 39]; }) : [];      // the number of the chosen route leaves room for the signs of the oil
    for (let i = 0; i < routes.length; i++) routes[i].spot = findSpot(routes[i], i, i === sel ? change : []); const signs = place ? place() : []; if (respot) { respot = false; boxes = boxes.filter(b => !b.off); }
    if (lamp && lamp.light) beam(lamp); seamarks(); vanes(z); if (!show.official) for (const { m, x, y } of seen2) if (m.light && (metre() > 1 / 70 || marks.reach(m.light) >= 9.8)) { const b = marks.ringed(m) ? [x - 7, y - 7, x + 7, y + 7] : [x - 5, y - 5, x + 8, y + 8]; b.mark = true; boxes.push(b); } if (show.ports) harbours(z); if (ruled && !drawing) ruler();
    // routes: chosen one last, so it lies on top. Faint while a new one is drawn
    const order = routes.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    for (const i of order) {
      const r = routes[i], big = !drawing && (i === sel || i === hot), wide = drawing ? 2.5 : i === 0 || r.own && big ? 6 : big ? 4.5 : 3; line(r.path);
      ox.strokeStyle = '#fff'; ox.globalAlpha = drawing ? 0.4 : 0.95; ox.lineWidth = wide > 5 ? 10 : big ? 8 : 6; ox.stroke(); ox.strokeStyle = r.color; ox.globalAlpha = drawing ? 0.4 : 1; ox.lineWidth = wide;
      for (const q of r.parts) { const dash = q.engine && !vessel; ox.setLineDash(dash ? [wide * 1.5, wide * 1.2] : []); ox.lineCap = dash ? 'butt' : 'round'; line(q.path); ox.stroke(); }      // dashed: a sailboat under engine
      ox.setLineDash([]); ox.lineCap = 'round'; if (r.oil && !drawing) thread(r, wide);
    }
    ox.globalAlpha = 1; if (drawing) { markNames(); if (!show.official) drawNames(ox, z); degrees(); plates(); sketch(); ends.forEach((p, i) => pin(p, i)); for (const f of flags) flag(f); return; }
    for (const i of order) if (i !== sel && i !== hot) own(routes[i]);
    markNames(); if (!show.official) drawNames(ox, z); degrees(); plates();
    for (const i of order) badge(routes[i], i);
    if (ends) ends.forEach((p, i) => pin(p, i));
    for (const q of signs) sign(q, routes[sel].color);
    if (pulled) string(); else if (ghost) handle(ghost.x, ghost.y, !tip);
    for (const i of order) boat(routes[i], i); for (const f of flags) flag(f); if (mark) plate();
  }

  /* ----- lights, buoys and marks, with the symbols of a sea chart ----- */
  // On the official chart its own marks shrink with the picture. Nearer than this they are larger than on paper: then the pointer still tells what each one is, but nothing is drawn over them
  const OFFICIAL = 13.2, seat = m => put(m.X + Math.round(V.x - m.X), m.Y);
  function seamarks() {
    seen2 = []; if (!show.marks) return; const [N, W] = under(0, 0), S = under(0, h)[0], mpp = 1 / metre(); for (const list of marks.inView(S, W, N, W + w / V.k * 360, mpp)) for (const m of list) { if (m.from > V.k) break; const [x, y] = seat(m); if (x > -30 && y > -30 && x < w + 30 && y < h + 30) seen2.push({ m, x, y }); }
    seen2.sort((a, b) => b.m.rank - a.m.rank); if (show.official && Zoom() > OFFICIAL) return; for (let k = Math.min(seen2.length, 1400) - 1; k >= 0; k--) marks.draw(ox, seen2[k].m, seen2[k].x, seen2[k].y, mpp, dpr);
  }
  // the light that was clicked: which colour is seen from where, as far as an eye on the deck of a small boat sees it in clear weather
  function beam(m) {
    const l = m.light, [x, y] = seat(m), most = 3 * (w + h), up = LIGHTS.horizon(l.h || 4, 2.5); for (const c of marks.cuts(l)) { const r = Math.min(most, Math.min(LIGHTS.range(l, c.c), up) * 1852 * metre(m.lat)), a = (c.from + 90) * RAD, all = LIGHTS.width(c) > 359.9; ox.beginPath(); if (!all) ox.moveTo(x, y); ox.arc(x, y, r, a, a + LIGHTS.width(c) * RAD); if (!all) ox.closePath(); ox.fillStyle = '#fff'; ox.globalAlpha = 0.42; ox.fill(); ox.fillStyle = c.c === '?' ? '#fff' : marks.GLOW[c.c] || marks.GLOW.W; ox.globalAlpha = 0.34; ox.fill(); ox.globalAlpha = 0.75; ox.strokeStyle = '#3B4850'; ox.lineWidth = 0.9; ox.stroke(); } ox.globalAlpha = 1;
  }
  // name and rhythm beside the lights, where there is room: the strong ones first
  function markNames() {
    if (!seen2.length || show.official) return; const mpp = 1 / metre(), taken = [...boxes.filter(b => !b.mark), ...covered], pins = seen2.map(({ m, x, y }) => marks.ringed(m) ? [x - 7, y - 7, x + 7, y + 7] : [x - 5, y - 9, x + 5, y + 4]); let n = 0; ox.lineJoin = 'round'; ox.textBaseline = 'middle'; ox.textAlign = 'left';
    seen2.forEach(({ m, x, y }, k) => {
      const l = m.light; if (!l || !LIGHTS.lit(m) || n > 80 || mark && mark.m === m) return; const f = marks.reach(l), strong = l.main || f >= 9.8; if (mpp > (strong ? 230 : marks.ringed(m) ? 46 : 12)) return;
      const lines = [m.name, ...(mpp > 120 ? [] : [l, ...(m.more || [])].slice(0, 3).map(LIGHTS.text))].filter(Boolean); if (!lines.length) return; const size = strong ? 12 : 11.5; let tw = 0; lines.forEach((t, i) => { ox.font = `${i || !m.name ? 500 : 700} ${size}px ${FONT}`; tw = Math.max(tw, ox.measureText(t).width); });
      const R = (marks.ringed(m) ? marks.ring(m, mpp) : 11 * marks.scale(mpp)) + 4, H = lines.length * 6.6, hit = (a, b) => [taken, pins].some((q, i) => q.some((u, j) => !(i && j === k) && u[0] < a + tw + 2 && u[2] > a - 2 && u[1] < b + H && u[3] > b - H)), others = (a, b) => seen2.some((q, j) => j !== k && q.m.light && LIGHTS.lit(q.m) && Math.hypot(Math.max(a - q.x, 0, q.x - a - tw), Math.max(b - H - q.y, 0, q.y - b - H)) < R + 3),      // not where it could belong to another light
        free = [[x + R, y], [x - R - tw, y], [x - tw / 2, y + R + H - 2], [x - tw / 2, y - R - H + 2]].find(([a, b]) => a > 2 && a + tw < w - 2 && b > H && b < h - H && !hit(a, b) && !others(a, b)); if (!free) return;
      const [a, b] = free; taken.push([a - 2, b - H, a + tw + 2, b + H]); boxes.push([a - 2, b - H, a + tw + 2, b + H]); n++; lines.forEach((t, i) => { const v = b + (i - (lines.length - 1) / 2) * 13.2 + 0.5; ox.font = `${i || !m.name ? 500 : 700} ${size}px ${FONT}`; ox.strokeStyle = 'rgba(255,255,255,.9)'; ox.lineWidth = 3.2; ox.strokeText(t, a, v); ox.fillStyle = INK; ox.fillText(t, a, v); });
    });
  }
  // the one under the pointer says what it is
  function plate() {
    const { m, x, y } = mark, l = m.light, R = marks.ringed(m) ? marks.ring(m, 1 / metre()) + 4 : 13; ox.beginPath(); ox.arc(x, y - (marks.ringed(m) ? 0 : 5), R, 0, 7); ox.strokeStyle = '#fff'; ox.lineWidth = 4; ox.stroke(); ox.strokeStyle = INK; ox.lineWidth = 1.6; ox.stroke();
    const lines = [m.name || LIGHTS.mark(m)[0], ...(l && LIGHTS.lit(m) ? [l, ...(m.more || [])].slice(0, 3).map(LIGHTS.text) : m.name ? [LIGHTS.mark(m)[0]] : [])]; let tw = 0; lines.forEach((t, i) => { ox.font = `${i ? 500 : 700} 12.5px ${FONT}`; tw = Math.max(tw, ox.measureText(t).width); }); const H = lines.length * 15 + 8, a = x + R + 6 + tw + 14 < w ? x + R + 6 : x - R - 6 - tw - 14, b = Math.max(4, Math.min(h - H - 4, y - H / 2));
    ox.fillStyle = '#fff'; ox.fillRect(a, b, tw + 14, H); ox.strokeStyle = INK; ox.lineWidth = 1; ox.strokeRect(a + 0.5, b + 0.5, tw + 13, H - 1); ox.fillStyle = INK; ox.textAlign = 'left'; ox.textBaseline = 'middle'; lines.forEach((t, i) => { ox.font = `${i ? 500 : 700} 12.5px ${FONT}`; ox.fillText(t, a + 7, b + 12 + i * 15); });
  }
  const nearMark = (px, py, finger) => { let b = null, bd = finger ? 20 : 11; for (const q of seen2) { const d = Math.hypot(q.x - px, q.y - (marks.ringed(q.m) ? 0 : 5) - py); if (d < bd) { bd = d; b = q; } } return b && { ...b, d: bd }; };

  /* ----- ports and names ----- */
  // from which zoom a port is shown, by its importance (0 to 15)
  const FROM = [10.6, 9.9, 8.7, 8.3, 7.7, 7.1, 6.6, 6.1, 5.6, 5.1, 4.6, 4.2, 3.8, 3.4, 2.6, 0];
  function harbours(z) {
    dots = []; const [N, W] = under(0, 0), S = under(0, h)[0], span = w / V.k * 360, least = FROM.findIndex(f => z >= f); if (least < 0) { if (port) port = null; return; }
    const list = world.inBox(S, W, N, W + span, least).filter(p => p.kind < 3 || p.rank > 6), taken = names; let tell = 0; ox.textBaseline = 'middle'; ox.lineJoin = 'round';
    for (const p of list) {
      if (dots.length > 420) break; const [x, y] = spot(p.lat, p.lon); if (x < -5 || y < -5 || x > w + 5 || y > h + 5 || ends && ends.some(e => { const [a, b] = pinAt(e); return Math.hypot(a - x, b - y) < 13; })) continue; if (dots.some(d => Math.abs(d.x - x) < 7 && Math.abs(d.y - y) < 7)) continue; const d = { x, y, p }; dots.push(d);
      const town = p.kind === 0 || p.kind === 3, r = town ? 2.4 + Math.min(1.6, p.rank * 0.14) : 2.6; ox.beginPath(); ox.arc(x, y, r + 1.4, 0, 7); ox.fillStyle = 'rgba(255,255,255,.9)'; ox.fill(); ox.beginPath(); ox.arc(x, y, r, 0, 7); if (town) { ox.fillStyle = INK; ox.fill(); } else { ox.strokeStyle = '#0B5570'; ox.lineWidth = 1.6; ox.stroke(); }
    }
    for (const d of dots) boxes.push([d.x - 4, d.y - 4, d.x + 4, d.y + 4]);                    // names do not cover other ports
    const roads = drawing ? [] : routes.map((r, i) => [i === sel, way(r.path)]), crossed = (a, b, tw, all) => roads.some(([chosen, l]) => (all || chosen) && l.some(([x, y]) => x > a - 4 && x < a + tw + 4 && y > b - 9 && y < b + 9));      // and keep off the lines of the routes, which lie on top of them
    for (const d of dots) {
      const p = d.p, town = p.kind === 0 || p.kind === 3; if (p !== port && (tell > 90 || show.official || taken.includes(p.name) || !town && z < FROM[p.rank] + 0.9)) continue; const text = p.name.length > 34 ? p.name.slice(0, 32) + '…' : p.name; ox.font = `${town ? p.rank > 7 ? 700 : 600 : 500} ${town ? p.rank > 9 ? 13.5 : 12.5 : 12}px ${FONT}`; const tw = ox.measureText(text).width;
      const seats = [[7, 0], [-7 - tw, 0], [-tw / 2, -13], [-tw / 2, 13]].map(([a, b]) => [d.x + a, d.y + b]).filter(([a, b]) => a > 2 && a + tw < w - 2 && !boxes.some(u => u[0] < a + tw + 2 && u[2] > a - 2 && u[1] < b + 7 && u[3] > b - 7) && !covered.some(u => u[0] < a + tw && u[2] > a && u[1] < b + 7 && u[3] > b - 7)), free = seats.find(([a, b]) => !crossed(a, b, tw, true)) || seats.find(([a, b]) => !crossed(a, b, tw)) || (p === port ? seats[0] || [d.x + 7, d.y] : null); if (!free) continue;
      boxes.push([free[0] - 2, free[1] - 8, free[0] + tw + 2, free[1] + 8]); d.box = boxes[boxes.length - 1]; tell++; ox.textAlign = 'left'; ox.strokeStyle = 'rgba(255,255,255,.92)'; ox.lineWidth = 3.4; ox.strokeText(text, free[0], free[1] + 0.5); ox.fillStyle = town ? INK : '#0B4A61'; ox.fillText(text, free[0], free[1] + 0.5); if (p === port) { ox.beginPath(); ox.arc(d.x, d.y, 7, 0, 7); ox.strokeStyle = INK; ox.lineWidth = 2; ox.stroke(); }
    }
  }
  const OWN = places.labels.map(([name, e, n, kind, z]) => { const [a, b] = home.plane.toLL(e - home.chart.west, home.chart.north - n); return { name, lat: a, lon: b, kind, z }; });
  function drawNames(c, z) {
    const m = metre(60), level = m < 0.0042 ? -1 : m < 0.0105 ? 0 : m < 0.019 ? 1 : 2, used = boxes; used.push(...covered); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const write = (name, x0, y0, kind, size, tries = 9) => {
      if (x0 < -60 || y0 < -20 || x0 > w + 60 || y0 > h + 20) return; c.font = `${kind === 'w' ? 'italic 500' : kind === 't' ? '700' : '500'} ${size}px ${FONT}`; c.letterSpacing = kind === 'l' ? '2px' : kind === 'w' ? '0.6px' : '0px'; const tw = c.measureText(name).width / 2 + 3, hh = size * 0.7, clash = ([p, q]) => used.some(u => u[0] < p + tw && u[2] > p - tw && u[1] < q + hh && u[3] > q - hh);
      // waters and islands step aside for numbers and pins; a town's name stays put or is left out
      const free = [[0, 0], [0, 16], [0, -16], [30, 0], [-30, 0], [0, 28], [0, -28], [55, 0], [-55, 0]].slice(0, tries).map(([p, q]) => [x0 + p, y0 + q]).find(p => !clash(p) && p[0] > tw && p[0] < w - tw && p[1] > 8 && p[1] < h - 8); if (!free) return; const [x, y] = free; used.push([x - tw, y - hh, x + tw, y + hh]);
      c.strokeStyle = kind === 'w' ? 'rgba(255,255,255,.85)' : 'rgba(255,248,214,.9)'; c.lineWidth = 3.5; c.strokeText(name, x, y); c.fillStyle = kind === 'w' ? '#0B5570' : kind === 't' ? INK : '#5E5636'; c.fillText(name, x, y);
    };
    if (level >= 0) for (const q of OWN) { if (q.z > level || q.kind === 't' && show.ports || names.includes(q.name) || routes[sel] && (routes[sel].stays || []).some(s => s.name === q.name)) continue; const [x, y] = spot(q.lat, q.lon); write(q.name, x, y, q.kind, q.kind === 'l' ? 14 : 13, q.kind === 't' ? 1 : 9); }
    for (const [name, lat, lon, r, km] of world.seas) { const px = km * 1000 * metre(lat); if (r ? px < 34 || px > 4200 || z < r * 0.62 + 1 : z > 5.6) continue; const [x, y] = spot(lat, lon); write(name, x, y, 'w', r === 0 ? 16 : r < 3 ? 14.5 : 13, 7); }
    if (z > 5) for (const [name, lat, lon, , km, group] of world.islands) { const px = km * 1000 * metre(lat); if (px < (group ? 26 : 13) || px > 900) continue; const [x, y] = spot(lat, lon); write(name, x, y, 'l', 12.5, 3); }
    c.letterSpacing = '0px';
  }
  // latitude and longitude along the edges
  function degrees() {
    const s = gridStep(V.k), [N, W] = under(0, 0), S = under(0, h)[0], span = w / V.k * 360, text = (v, a, b) => { const q = Math.abs(v), d = Math.floor(q + 1e-6), m = Math.round((q - d) * 60); return `${d}°${m ? String(m).padStart(2, '0') + '′' : ''}${q < 1e-6 || q > 179.999 ? '' : v < 0 ? b : a}`; }; ox.font = `500 11px ${FONT}`; ox.lineJoin = 'round'; ox.strokeStyle = 'rgba(255,255,255,.9)'; ox.lineWidth = 3; ox.fillStyle = '#3E5F70';
    const put2 = (t, x, y, a) => { ox.textAlign = a; ox.textBaseline = 'middle'; const tw = ox.measureText(t).width, x0 = a === 'right' ? x - tw : x - tw / 2; if (covered.some(u => u[0] < x0 + tw && u[2] > x0 && u[1] < y + 7 && u[3] > y - 7) || boxes.some(u => u[0] < x0 + tw && u[2] > x0 && u[1] < y + 6 && u[3] > y - 6)) return; ox.strokeText(t, x, y); ox.fillText(t, x, y); };
    for (let j = Math.ceil(S / s); j * s <= N; j++) if (Math.abs(j * s) < 85) { const y = spot(j * s, W)[1]; if (y > 12 && y < h - 12) put2(text(j * s, 'N', 'S'), w - 5, y - 8, 'right'); }
    for (let i = Math.ceil(W / s); i * s <= W + span; i++) { let l = i * s; const x = (mercX(l) - mercX(W)) * V.k; if (l > 180) l -= 360; if (x > 24 && x < w - 60) put2(text(l, 'E', 'W'), x, h - 8, 'center'); }
  }

  /* ----- the person's own circles ----- */
  const ring = z => { const [x, y] = spot(z.lat, z.lon); return { x, y, r: z.r * metre(z.lat) }; };
  function circles() {
    for (const z of zones) {
      const { x, y, r } = ring(z), k = KIND[z.kind], on = z === zone; if (x + r < -20 || y + r < -20 || x - r > w + 20 || y - r > h + 20) continue; ox.beginPath(); ox.arc(x, y, Math.max(2, r), 0, 7); ox.fillStyle = k.wash; ox.fill();
      if (z.kind === 'out' && r > 6) { ox.save(); ox.clip(); ox.beginPath(); const d = 9; for (let q = Math.floor((x - r - y - r) / d) * d; q < x + r - (y - r); q += d) { ox.moveTo(q + y - r, y - r); ox.lineTo(q + y + r, y + r); } ox.strokeStyle = 'rgba(163,32,29,.28)'; ox.lineWidth = 1.2; ox.stroke(); ox.restore(); ox.beginPath(); ox.arc(x, y, Math.max(2, r), 0, 7); }
      ox.strokeStyle = '#fff'; ox.lineWidth = on ? 5.5 : 4; ox.stroke(); ox.strokeStyle = k.color; ox.lineWidth = on ? 3 : 2; ox.setLineDash(on ? [] : [7, 4]); ox.stroke(); ox.setLineDash([]);
      // its name stands above, below or beside it, where the fewest routes pass
      if (r > 20 || on) { ox.font = `700 12.5px ${FONT}`; const tw = ox.measureText(k.text).width + 10, q = r * 0.71, seat = ([a, b]) => [a, b, a + tw, b + 17], seats = [[x - tw / 2, y - r - 20], [x - tw / 2, y + r + 3], [x - q - tw - 2, y - q - 17], [x + q + 2, y - q - 17], [x - q - tw - 2, y + q], [x + q + 2, y + q]].map(seat).filter(b => b[0] > 2 && b[1] > 2 && b[2] < w - 2 && b[3] < h - 2); z.tag = seats.length ? seats.map((b, i) => [passing(b) + i * 0.01, b]).reduce((a, b) => b[0] < a[0] ? b : a)[1] : seat([x - tw / 2, y - r - 20]); boxes.push(z.tag); } else z.tag = null;
      if (on) for (const [a, b, big] of [[x, y, false], [x + r, y, true]]) { ox.beginPath(); ox.arc(a, b, big ? 7 : 6, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.strokeStyle = k.color; ox.lineWidth = 2.5; ox.stroke(); if (big) { ox.beginPath(); ox.moveTo(a - 3.4, b); ox.lineTo(a + 3.4, b); ox.lineWidth = 1.6; ox.stroke(); } }
    }
  }
  // how many routes run through a box on the screen
  function passing(b) {
    const n = lift(); let sum = 0; for (const r of routes) { let last = null; for (const [X, Y] of r.path) {
      const p = put(X + n, Y); if (last) { let u = 0, v = 1; const dx = p[0] - last[0], dy = p[1] - last[1]; for (const [d, f] of [[-dx, last[0] - b[0] + 4], [dx, b[2] + 4 - last[0]], [-dy, last[1] - b[1] + 4], [dy, b[3] + 4 - last[1]]]) { if (!d) { if (f < 0) u = 2; } else if (d < 0) u = Math.max(u, f / d); else v = Math.min(v, f / d); } if (u <= v) { sum++; break; } } last = p;
    } } return sum;
  }
  function plates() { for (const z of zones) if (z.tag) { const [a, b, c, d] = z.tag, k = KIND[z.kind]; if (c < 0 || d < 0 || a > w || b > h) continue; ox.fillStyle = '#fff'; ox.fillRect(a - 1.5, b - 1.5, c - a + 3, d - b + 3); ox.fillStyle = k.color; ox.fillRect(a, b, c - a, d - b); ox.font = `700 12.5px ${FONT}`; ox.fillStyle = '#fff'; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.fillText(k.text, (a + c) / 2, (b + d) / 2 + 0.5); } }
  // what of a circle lies under the pointer: 'size' at its handle, 'move' in the middle or on its name, 'edge' on the line
  function onCircle(px, py, finger) {
    const near = finger ? 22 : 11; if (zone) { const { x, y, r } = ring(zone); if (Math.hypot(px - x - r, py - y) < near) return [zone, 'size']; if (Math.hypot(px - x, py - y) < near + 2) return [zone, 'move']; }
    for (const z of zones.slice().reverse()) { const { x, y, r } = ring(z), t = z.tag; if (t && px > t[0] - 2 && px < t[2] + 2 && py > t[1] - 3 && py < t[3] + 3) return [z, 'move']; if (Math.abs(Math.hypot(px - x, py - y) - r) < near * 0.6) return [z, 'edge']; } return null;
  }

  /* ----- routes ----- */
  const label = i => names[i] && names[i] !== 'My point' ? names[i] : i ? 'Finish' : 'Start', rank = i => i === hot ? 9 : i === sel ? 8 : i === 0 ? 7 : routes[i].own ? 6 : -i, pinAt = e => { if (e.x !== undefined) return scr(e.x, e.y); return spot(e.lat, e.lon); };
  // points on the screen along a line, close enough together that no name slips between them
  function way(path) { const n = lift(), out = []; let o = null; for (const [X, Y] of path) { const q = put(X + n, Y); if (o && !(Math.max(o[0], q[0]) < 0 || Math.min(o[0], q[0]) > w || Math.max(o[1], q[1]) < 0 || Math.min(o[1], q[1]) > h)) { const l = Math.hypot(q[0] - o[0], q[1] - o[1]), m = Math.min(400, Math.ceil(l / 7)); for (let i = 0; i <= m; i++) out.push([o[0] + (q[0] - o[0]) * i / (m || 1), o[1] + (q[1] - o[1]) * i / (m || 1)]); } o = q; } return out; }
  function line(path) { const n = lift(); ox.beginPath(); path.forEach(([X, Y], i) => { const [x, y] = put(X + n, Y); if (i) ox.lineTo(x, y); else ox.moveTo(x, y); }); }
  // a leg on the map: straight on the flat map of the region, so slightly bent here when it is long
  function lay(points) { const out = []; points.forEach(([x, y], k) => { if (k) { const [a, b] = points[k - 1], n = Math.min(60, Math.ceil(Math.hypot(x - a, y - b) / 25000)); for (let i = 1; i < n; i++) out.push(flat(a + (x - a) * i / n, b + (y - b) * i / n)); } out.push(flat(x, y)); }); return out; }
  // where a large ship burns heavy oil: a dark thread in the line of her route
  function thread(r, wide) {
    ox.strokeStyle = '#1E1A17'; ox.lineWidth = Math.max(1.4, wide * 0.36); for (const q of r.oil.spans) if (q.kind === 'heavy') {
      if (!q.path) { const out = []; let s = 0; q.line.forEach((p, k) => { if (k) { const o = q.line[k - 1], l = Math.hypot(p[0] - o[0], p[1] - o[1]), spot = d => [o[0] + (p[0] - o[0]) * d / (l || 1), o[1] + (p[1] - o[1]) * d / (l || 1)]; if (s + l > q.from && s < q.to) { if (!out.length) out.push(spot(Math.max(0, q.from - s))); out.push(spot(Math.min(l, q.to - s))); } s += l; } }); q.path = lay(out); }
      line(q.path); ox.stroke();
    }
  }
  // where routes share water only one colour shows: give each number a short piece of line in its own colour
  function own(r) {
    if (!r.spot) return; const [sx, sy] = r.spot, reach = 30, u = lift(); let n = 0, bd = 1e9; const s = r.path.map((p, i) => { const q = put(p[0] + u, p[1]), d = Math.hypot(q[0] - sx, q[1] - sy); if (d < bd) { bd = d; n = i; } return q; });
    const go = dir => { const out = []; let left = reach; for (let i = n; i + dir >= 0 && i + dir < s.length && left > 0; i += dir) { const [a, b] = s[i], [c, d] = s[i + dir], l = Math.hypot(c - a, d - b), f = l > left ? left / l : 1; out.push([a + (c - a) * f, b + (d - b) * f]); left -= l; } return out; };
    const p = [...go(-1).reverse(), s[n], ...go(1)]; ox.beginPath(); p.forEach(([x, y], i) => { if (i) ox.lineTo(x, y); else ox.moveTo(x, y); }); ox.strokeStyle = '#fff'; ox.lineWidth = 6.5; ox.stroke(); ox.strokeStyle = r.color; ox.lineWidth = 3.5; ox.stroke();
  }
  function findSpot(r, i, off) {
    if (!r.tags.length) return null; const R = i === 0 ? 13 : 11, clear = ([x, y], l) => !l.some(b => b[0] < x + R + 3 && b[2] > x - R - 3 && b[1] < y + R + 3 && b[3] > y - R - 3), ok = q => q[0] > 20 && q[1] > 60 && q[0] < w - 20 && q[1] < h - 40 && clear(q, boxes);
    if (respot || !r.tag) { const good = r.tags.filter(p => ok(scr(p[0], p[1]))); r.tag = off.length && good.find(p => clear(scr(p[0], p[1]), off)) || good[0] || r.tags[0]; } const [x, y] = scr(r.tag[0], r.tag[1]); boxes.push([x - R - 2, y - R - 2, x + R + 2, y + R + 2]); return [x, y];
  }
  /* Signs along the chosen route: nights in harbour, where the engine goes on and off, and where the sails change. Each looks for a free spot beside its place:
   * the harbours first, then the numbers of the routes, then the others. On and off lie together in one sign when they are close on the screen.
   * A sign that finds no room is only a mark until you zoom in. Changes of sail are marks until they lie well apart, or until you point at one: the timeline tells them too. */
  const FAR = tw => [[-tw / 2, -58], [-tw / 2, 58], [46, -72], [46, 72], [-46 - tw, -72], [-46 - tw, 72], [70, 0], [-70 - tw, 0], [110, 40], [110, -40], [-110 - tw, 40], [-110 - tw, -40]], SPOTS = tw => [[15, 0], [-15 - tw, 0], [10, -25], [10, 25], [-10 - tw, -25], [-10 - tw, 25], [-tw / 2, -32], [-tw / 2, 32], [22, 46], [22, -46], [-22 - tw, 46], [-22 - tw, -46]], signFont = kind => `${kind === 'stay' ? 700 : 600} 12.5px "Schibsted Grotesk", sans-serif`;
  function signSpots(r) {
    const out = [], view = [V.k, V.x, V.y, w, h].join(), hit = (b, l) => l.some(u => u[0] < b[2] + 3 && u[2] > b[0] - 3 && u[1] < b[3] + 3 && u[3] > b[1] - 3), free = b => b[0] > 6 && b[1] > 6 && b[2] < w - 6 && b[3] < h - 6 && !hit(b, boxes) && !hit(b, covered);
    const pins = [...(ends || []).map(pinAt), ...(r.stays || []).map(z => scr(z.x, z.y))], apart = ([x, y]) => pins.every(([u, v]) => Math.hypot(u - x, v - y) >= 12);
    const put = (own, key, x, y, text, kind, dots) => {
      if (respot || own.view !== view) { own.view = view; own.sign = {}; }                    // signs stay where they are while the boat sails on
      ox.font = signFont(kind); const tw = ox.measureText(text).width + (kind === 'engine' ? 12 : 29), box = ([dx, dy]) => [x + dx, y + dy - 10, x + dx + tw, y + dy + 10];
      const thread = b => { const u = Math.max(b[0], Math.min(b[2], x)) - x, v = Math.max(b[1], Math.min(b[3], y)) - y, n = Math.hypot(u, v) / 7 | 0, l = []; for (let i = 2; i < n; i++) l.push([x + u * i / n - 2, y + v * i / n - 2, x + u * i / n + 2, y + v * i / n + 2]); return l; };      // the line from the place to its sign
      const others = boxes.filter(b => !b.off && !(b[0] < x && b[2] > x && b[1] < y && b[3] > y)), good = d => free(box(d)) && !thread(box(d)).some(l => hit(l, others));
      if (own.sign[key] === undefined) own.sign[key] = SPOTS(tw).find(good) || (kind === 'engine' && key !== 'inout' && FAR(tw).find(good)) || (kind === 'stay' || key === 'tip' ? [15, 0] : null);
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
      for (const z of r.oils || []) { const [x, y] = scr(z.x, z.y); put(z, 'oil', x, y, z.text, 'oil', [[x, y, z.kind === 'heavy']]); }
      const roomy = r.run * V.k > 150 * ((r.trims || []).length + 1); for (const z of r.trims || []) { const [x, y] = scr(z.x, z.y), words = `${z.text} ${info.hhmm(z.t)}`; if (roomy || z === tip) put(z, z === tip ? 'tip' : 'sail', x, y, words, 'sail', [[x, y, 0]]); else out.push({ x, y, text: words, kind: 'sail', dots: [[x, y, 0]].filter(apart), box: null }); }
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
    if (dark) BOATS.harbour(ox, x0 + 12, (y0 + y1) / 2, 5.5, '#fff', q.night); else if (q.kind === 'oil') { const a = x0 + 12, b = (y0 + y1) / 2 + 1; ox.beginPath(); ox.moveTo(a, b - 7.5); ox.bezierCurveTo(a + 2, b - 3, a + 5, b - 0.5, a + 5, b + 2); ox.arc(a, b + 2, 5, 0, Math.PI); ox.bezierCurveTo(a - 5, b - 0.5, a - 2, b - 3, a, b - 7.5); ox.closePath(); ox.fillStyle = q.dots.length && !q.dots[0][2] || /^Gas/.test(q.text) ? '#E0A93B' : '#1E1A17'; ox.fill(); ox.lineWidth = 1; ox.strokeStyle = INK; ox.stroke(); } else if (q.kind === 'sail') sails(x0 + 11, (y0 + y1) / 2, q.reef, q.half);
    ox.font = signFont(q.kind); ox.textAlign = 'left'; ox.textBaseline = 'middle'; ox.fillStyle = dark ? '#fff' : INK; ox.fillText(q.text, x0 + in0, (y0 + y1) / 2 + 0.5);
  }
  function badge(r, i) {
    if (!r.spot) return; const [x, y] = r.spot, R = i === 0 ? 13 : 11;
    ox.beginPath(); ox.arc(x, y, R + 2, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.beginPath(); ox.arc(x, y, R, 0, 7); ox.fillStyle = r.color; ox.fill();
    ox.fillStyle = '#fff'; if (r.own) { ox.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, q = k % 2 ? 3 : 7; ox.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q); } ox.closePath(); ox.fill(); return; }
    ox.font = `700 ${i === 0 ? 15 : 13}px "Schibsted Grotesk", sans-serif`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.fillText(i + 1, x, y + 0.5);
  }
  // how the boat lies at this hour: where the bow points (into the current, not along the line), which side the wind is on (3 = under engine, 4 = in harbour), angle and speed, and how much sail is up
  function helm(r, t) { const b = at(r, t), p = b.p, z = (r.sails || []).find(q => t >= q.t0 && t < q.t1) || {}; return { reef: z.reef || 0, half: !!z.half, x: b.x, y: b.y, heading: p[12], side: p[11], port: Math.sin((p[5] - p[12]) * Math.PI / 180) < 0, twa: p[6], stw: p[7] }; }
  let vessel = null;                                                     // a motor ship: { type, slim }, else a sailboat
  const speck = r => r.run * V.k < 110, boatSize = () => routes[sel] && speck(routes[sel]) ? 30 : Math.min(80, 56 + metre() * 700);      // a trip that is only a speck on the map gets no signs and a small boat
  function boat(r, i) {
    const b = helm(r, time), [x, y] = scr(b.x, b.y), main = i === sel, north = turn(b.x, b.y); if (!main && (time < r.log[0][0] - 1e-6 || time >= r.arrive || b.side === 4)) return; if (!main) { BOATS.above(ox, x, y, { heading: b.heading + north, twa: b.twa, side: b.side, size: 30, color: r.color, deck: r.color, ship: vessel }); return; }
    const p = at(r, time).p, size = boatSize(); if (b.side !== 4 && !speck(r)) { const [tx, ty] = BOATS.wind(ox, x, y, p[5] + north, size * 0.62, size * 0.62 + 46, '#1F2933'), l = Math.hypot(tx - x, ty - y) || 1, mx = x + (tx - x) * 0.74, my = y + (ty - y) * 0.74, ax = (ty - y) / l * 24, ay = (x - tx) / l * 24, free = ([u, v]) => !boxes.some(z => !z.off && u > z[0] - 18 && u < z[2] + 18 && v > z[1] - 8 && v < z[3] + 8), spots = [[tx, ty], [mx + ax, my + ay], [mx - ax, my - ay]]; label2(Math.round(p[4]) + ' kn', ...(spots.find(free) || spots[0])); }      // beside the arrow where a name is in the way
    BOATS.above(ox, x, y, { heading: b.heading + north, twa: b.twa, side: b.side, reef: b.reef, half: b.half, size, color: r.color, deck: '#fff', ship: vessel });
  }
  function label2(t, x, y) { ox.font = '700 13px "Schibsted Grotesk", sans-serif'; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round'; ox.strokeStyle = '#fff'; ox.lineWidth = 4; ox.strokeText(t, x, y); ox.fillStyle = '#1F2933'; ox.fillText(t, x, y); }
  // where the names of the start and the finish go: right of the mark, or where the edge of the map, the other mark and the other name leave room
  let nameAt = []; function nameSpots() {
    nameAt = []; if (!ends) return; ox.font = '700 13px "Schibsted Grotesk", sans-serif'; const marks = ends.map(pinAt);
    ends.forEach((p, i) => {
      const [x, y] = marks[i], tw = ox.measureText(label(i)).width, R = x + 14, L = x - 14 - tw, spots = [[R, y], [L, y], [R, y - 22], [R, y + 22], [L, y - 22], [L, y + 22]], [a, b] = marks[1 - i], o = nameAt[0];
      const free = ([u, v]) => u > 6 && u + tw < w - 6 && !(a > u - 14 && a < u + tw + 14 && Math.abs(b - v) < 19) && !(i && o && u - 6 < o[0] + o[2] + 6 && u + tw + 6 > o[0] - 6 && Math.abs(v - o[1]) < 21), ways = [];
      // the chosen route near this end, every few pixels: a name beside it reads better than one under it
      if (routes[sel]) { const n = lift(); let last = null; for (const [X, Y] of routes[sel].path) { const q = put(X + n, Y); if (last && Math.min(Math.hypot(q[0] - x, q[1] - y), Math.hypot(last[0] - x, last[1] - y)) < tw + 60) { const m = Math.min(60, Math.ceil(Math.hypot(q[0] - last[0], q[1] - last[1]) / 6)); for (let k = 0; k <= m; k++) ways.push([last[0] + (q[0] - last[0]) * k / m, last[1] + (q[1] - last[1]) * k / m]); } last = q; } }
      const cost = ([u, v], k) => k * 0.6 + ways.filter(q => q[0] > u - 7 && q[0] < u + tw + 7 && Math.abs(q[1] - v) < 13).length, s = spots.map((q, k) => [q, free(q) ? cost(q, k) : 1e9]).reduce((a, b) => b[1] < a[1] ? b : a); nameAt.push([...(s[1] < 1e9 ? s[0] : spots[R + tw > w - 6 && x > w / 2 ? 1 : 0]), tw]);
    });
  }
  function pin(p, i) {
    const [x, y] = pinAt(p); ox.beginPath(); ox.arc(x, y, 8, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.lineWidth = 2.5; ox.strokeStyle = INK; ox.stroke();
    ox.beginPath(); ox.arc(x, y, 3, 0, 7); ox.fillStyle = INK; ox.fill();
    const t = label(i); ox.font = '700 13px "Schibsted Grotesk", sans-serif'; ox.textAlign = 'left'; ox.textBaseline = 'middle';
    const [tx, ty, tw] = nameAt[i]; ox.fillStyle = '#fff'; ox.fillRect(tx - 4, ty - 10, tw + 8, 20); ox.strokeStyle = INK; ox.lineWidth = 1; ox.strokeRect(tx - 4, ty - 10, tw + 8, 20); ox.fillStyle = INK; ox.fillText(t, tx, ty + 0.5);
  }

  /* ----- the person's own points, and pulling the line ----- */
  const yours = () => routes.find(r => r.own), stopAt = z => spot(z.lat, z.lon);
  // each point with its name and the time when it is passed, in a place where that covers little
  function stopSpots() {
    const r = yours(), all = []; ox.font = `600 12.5px ${FONT}`; for (const [k, z] of stops.entries()) {
      const [x, y] = stopAt(z), q = r && r.own.stops[k], signed = r && routes[sel] === r && z.stay > 0, f = { k, x, y, text: signed ? '' : z.name + (q && !pulled ? ' ' + info.hhmm(q.t) : '') }; boxes.push([x - 10, y - 10, x + 10, y + 10]); all.push(f); if (x < -20 || y < -20 || x > w + 20 || y > h + 20 || !f.text) { f.text = ''; continue; }
      const tw = ox.measureText(f.text).width + 10, spots = [[14, -10], [-14 - tw, -10], [-tw / 2, -33], [-tw / 2, 13], [12, -31], [12, 11], [-12 - tw, -31], [-12 - tw, 11]], seat = ([a, b]) => [x + a, y + b, x + a + tw, y + b + 20], clash = b => b[0] < 4 || b[2] > w - 4 || b[1] < 4 || b[3] > h - 4 || boxes.some(u => !u.off && u[0] < b[2] + 2 && u[2] > b[0] - 2 && u[1] < b[3] + 2 && u[3] > b[1] - 2) || covered.some(u => u[0] < b[2] && u[2] > b[0] && u[1] < b[3] && u[3] > b[1]);
      f.box = spots.map(seat).find(b => !clash(b)) || seat(spots[0]); boxes.push(f.box);
    } return all;
  }
  function diamond(x, y, r) { ox.beginPath(); ox.moveTo(x, y - r); ox.lineTo(x + r, y); ox.lineTo(x, y + r); ox.lineTo(x - r, y); ox.closePath(); }
  function flag(f) {
    const big = f.k === held || pulled && pulled.stop === f.k; ox.lineJoin = 'miter'; diamond(f.x, f.y, big ? 13 : 11); ox.fillStyle = '#fff'; ox.fill(); diamond(f.x, f.y, big ? 10 : 8); ox.fillStyle = INK; ox.fill(); diamond(f.x, f.y, 3); ox.fillStyle = '#fff'; ox.fill(); ox.lineJoin = 'round'; if (!f.text) return;
    const [a, b, c, d] = f.box; ox.fillStyle = '#fff'; ox.fillRect(a, b, c - a, d - b); ox.strokeStyle = INK; ox.lineWidth = 1; ox.strokeRect(a, b, c - a, d - b); ox.font = `600 12.5px ${FONT}`; ox.textAlign = 'left'; ox.textBaseline = 'middle'; ox.fillStyle = INK; ox.fillText(f.text, a + 5, (b + d) / 2 + 0.5);
  }
  // the dot that shows that the line can be pulled
  function handle(x, y, words) {
    ox.beginPath(); ox.arc(x, y, 7, 0, 7); ox.fillStyle = '#fff'; ox.fill(); ox.lineWidth = 2.5; ox.strokeStyle = INK; ox.stroke(); if (!words || !hint) return;
    ox.font = `600 12.5px ${FONT}`; const t = 'Pull to add a point', tw = ox.measureText(t).width + 12, a = x + 14 + tw > w - 6 ? x - 14 - tw : x + 14, b = Math.max(6, y - 28); ox.fillStyle = INK; ox.fillRect(a, b, tw, 21); ox.fillStyle = '#fff'; ox.textAlign = 'left'; ox.textBaseline = 'middle'; ox.fillText(t, a + 6, b + 11);
  }
  // where the person's route passes one of the points now
  function where(k) { const r = yours(), c = r && r.cutPath && r.cutPath.length === stops.length ? r.cutPath[k] : -1; if (!(c >= 0)) return null; const [x, y] = put(r.path[c][0] + lift(), r.path[c][1]); return { i: routes.indexOf(r), seg: c + 1, x, y }; }
  // the line while it is pulled: from the route on one side to the pointer and back on the other side
  function string() {
    const { x, y } = pulled, ends2 = [], on = pulled.on || where(pulled.stop); if (on) {
      const r = routes[on.i], u = lift(), s = r.path.map(p => put(p[0] + u, p[1])), far = Math.max(70, 0.8 * Math.hypot(x - on.x, y - on.y)); for (const dir of [-1, 1]) { let [a, b] = [on.x, on.y], left = far, k = dir < 0 ? on.seg - 1 : on.seg; for (; k >= 0 && k < s.length && left > 0; k += dir) { const l = Math.hypot(s[k][0] - a, s[k][1] - b), f = l > left ? left / l : 1; a += (s[k][0] - a) * f; b += (s[k][1] - b) * f; left -= l; } ends2.push([a, b]); }
    }
    for (const [c, lw] of [['#fff', 7], [INK, 3]]) { ox.strokeStyle = c; ox.lineWidth = lw; ox.setLineDash(lw < 5 ? [7, 6] : []); ox.beginPath(); for (const q of ends2) { ox.moveTo(...q); ox.lineTo(x, y); } ox.stroke(); } ox.setLineDash([]); if (pulled.on) flag({ k: -9, x, y, text: '' });
  }
  // the place on the chosen route next to the pointer: { i, leg: which stretch of the person's route, seg, x, y }
  function onLine(px, py, near) {
    const r = routes[sel]; if (!r || r.legs) return null; const u = lift(); let best = null, bd = near; for (let k = 1; k < r.path.length; k++) { const [xa, ya] = put(r.path[k - 1][0] + u, r.path[k - 1][1]), [xb, yb] = put(r.path[k][0] + u, r.path[k][1]), ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey, f = l ? Math.max(0, Math.min(1, ((px - xa) * ex + (py - ya) * ey) / l)) : 0, x = xa + f * ex, y = ya + f * ey, d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { i: sel, seg: k, x, y }; } }
    if (best) best.leg = r.cutPath ? r.cutPath.filter(c => c < best.seg).length : 0; return best;
  }
  const nearStop = (px, py, finger) => { let b = -1, bd = finger ? 26 : 14; stops.forEach((z, k) => { const [x, y] = stopAt(z), d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; b = k; } }); return b; };

  /* ----- view ----- */
  function size() {
    const r = base.parentElement.getBoundingClientRect(); w = r.width; h = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [base, ground, over]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; } sheets = []; clampView(); dirty = true;
  }
  const least = () => Math.max(w, h, 300), most = 2.6e7;
  function clampView() { V.k = Math.max(least(), Math.min(most, V.k)); V.x -= Math.floor(V.x); const half = h / 2 / V.k; V.y = half >= 0.5 ? 0.5 : Math.max(half, Math.min(1 - half, V.y)); }
  const moved2 = () => { still = performance.now(); dirty = true; emit('view'); };
  function zoom(f, px = w / 2, py = h / 2) { last = null; const X = (px - w / 2) / V.k + V.x, Y = (py - h / 2) / V.k + V.y; V.k *= f; V.k = Math.max(least(), Math.min(most, V.k)); V.x = X - (px - w / 2) / V.k; V.y = Y - (py - h / 2) / V.k; clampView(); moved2(); }
  // is every one of these places on screen, or has the person chosen the view themselves?
  const fine = pts => !last || pts.every(p => { const [x, y] = spot(p[0], p[1]); return x > 8 && y > 8 && x < w - 8 && y < h - 8; });
  // pts: [[lat, lon], ...]. inset: room taken by buttons at the top, right, bottom and left. closest: pixels for a metre at most
  function fit(pts, pad = 60, inset = [0, 0, 0, 0], closest = 0.06) {
    if (!pts.length) return; last = [pts, pad, inset, closest]; const X0 = mercX(pts[0][1]); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [a, b] of pts) { let X = mercX(b); X += Math.round(X0 - X); const Y = mercY(a); x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    const [t, r, b, l] = inset, lat = latOf((y0 + y1) / 2); V.k = Math.min(closest * EARTH * Math.max(0.05, Math.cos(lat * RAD)), Math.max(40, w - l - r - 2 * pad) / Math.max(1e-9, x1 - x0), Math.max(40, h - t - b - 2 * pad) / Math.max(1e-9, y1 - y0)); V.k = Math.max(least(), Math.min(most, V.k)); V.x = (x0 + x1) / 2 + (r - l) / 2 / V.k; V.y = (y0 + y1) / 2 + (b - t) / 2 / V.k; clampView(); still = 0; dirty = true; emit('view');
  }
  function whole() { last = null; const [, lon] = under(w / 2, h / 2); V.k = least(); V.x = mercX(Zoom() > 4 ? lon : 10); V.y = mercY(22); clampView(); still = 0; dirty = true; emit('view'); }

  /* ----- drawing a route: straight lines from corner to corner ----- */
  const RED = '#B3261E', AMBER = '#A35C00', placeOf = p => p.lat === undefined ? region.plane.toLL(p.x, p.y) : [p.lat, p.lon];
  // course and distance from one place to another, as they are written beside a line
  function course(a, b) { let X = mercX(b[1]) - mercX(a[1]); X -= Math.round(X); return `${String(Math.round((Math.atan2(X, mercY(a[0]) - mercY(b[0])) / RAD + 360) % 360) % 360).padStart(3, '0')}°  ${(d => d < 10 ? d.toFixed(1) : d.toFixed(0))(PLANE.apart(...a, ...b) / 1852)} nm`; }
  function stretchOn(a, b, dash, wide, words) {
    const [xa, ya] = spot(...a), [xb, yb] = spot(...b), bad = info.look(a, b), c = bad === 'shoal' ? AMBER : bad ? RED : INK; for (const [k, l] of [['#fff', wide + 4], [c, wide]]) { ox.strokeStyle = k; ox.lineWidth = l; ox.setLineDash(l === wide ? dash : []); ox.lineCap = dash.length && l === wide ? 'butt' : 'round'; ox.beginPath(); ox.moveTo(xa, ya); ox.lineTo(xb, yb); ox.stroke(); } ox.setLineDash([]); ox.lineCap = 'round';
    const L = Math.hypot(xb - xa, yb - ya); if (!words || L < 105) return; const f = Math.min(0.5, 400 / L), t = course(a, b), nx = -(yb - ya) / L, ny = (xb - xa) / L, s = nx < 0 || nx === 0 && ny > 0 ? -1 : 1; ox.font = `700 13px ${FONT}`; const tw = ox.measureText(t).width / 2, away = 12 + Math.abs(nx) * tw; note(t, xa + (xb - xa) * f + nx * s * away, ya + (yb - ya) * f + ny * s * away, c);
  }
  function note(t, x, y, c) { ox.font = `700 13px ${FONT}`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round'; ox.strokeStyle = '#fff'; ox.lineWidth = 5; ox.strokeText(t, x, y); ox.fillStyle = c; ox.fillText(t, x, y); }
  function sketch() {
    const [a, b] = ends.map(placeOf), p = [a, ...stops.map(z => [z.lat, z.lon])], last = p[p.length - 1]; for (let k = 1; k < p.length; k++) stretchOn(p[k - 1], p[k], [], 3.5, true);
    // the middle of the map, for somebody who draws with the keys
    if (!aimAt && over.matches(':focus-visible')) { ox.beginPath(); for (const [i, j] of [[1, 0], [0, 1]]) { ox.moveTo(w / 2 - 11 * i, h / 2 - 11 * j); ox.lineTo(w / 2 + 11 * i, h / 2 + 11 * j); } ox.strokeStyle = '#fff'; ox.lineWidth = 5; ox.stroke(); ox.strokeStyle = INK; ox.lineWidth = 2; ox.stroke(); }
    if (aimAt && held < 0 && !pulled && Math.hypot(aimAt[0] - spot(...last)[0], aimAt[1] - spot(...last)[1]) > 14) { const q = under(...aimAt), end = nearEnd(...aimAt) === 1; stretchOn(last, end ? b : q, [], 2, false); const t = course(last, end ? b : q), bad = info.look(last, end ? b : q); ox.font = `700 13px ${FONT}`; const tw = ox.measureText(t).width / 2, x = aimAt[0] + 18 + 2 * tw > w - 6 ? aimAt[0] - 14 - tw : aimAt[0] + 14 + tw; note(t, x, Math.max(14, aimAt[1] - 16), bad === 'shoal' ? AMBER : bad ? RED : INK); } else stretchOn(last, b, [3, 7], 2.5, true);
  }
  // the lines as they were drawn, thin, below the route that was made of them
  function ruler() { if (!ends) return; const p = [ends[0], ...stops, ends[1]].map(q => spot(...placeOf(q))); ox.beginPath(); p.forEach(([x, y], k) => { if (k) ox.lineTo(x, y); else ox.moveTo(x, y); }); ox.strokeStyle = '#fff'; ox.lineWidth = 4; ox.globalAlpha = 0.8; ox.stroke(); ox.globalAlpha = 1; ox.strokeStyle = INK; ox.lineWidth = 1.5; ox.setLineDash([3, 4]); ox.stroke(); ox.setLineDash([]); }

  /* ----- pointer ----- */
  const fingers = new Map(); let moved = 0, grabbed = [0, 0];
  const nearEnd = (px, py, finger) => ends ? ends.findIndex(p => { const [x, y] = pinAt(p); return Math.hypot(px - x, py - y) < (finger ? 28 : 16); }) : -1;
  function nearRoute(px, py, finger) {
    let best = -1, bd = finger ? 20 : 9; const u = lift(); routes.forEach((r, i) => { for (let k = 1; k < r.path.length; k++) {
      const [xa, ya] = put(r.path[k - 1][0] + u, r.path[k - 1][1]), [xb, yb] = put(r.path[k][0] + u, r.path[k][1]), ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey, f = l ? Math.max(0, Math.min(1, ((px - xa) * ex + (py - ya) * ey) / l)) : 0, d = Math.hypot(px - xa - f * ex, py - ya - f * ey) + (i === sel ? 0 : i * 0.01);
      if (d < bd) { bd = d; best = i; } } }); return best;
  }
  const nearPort = (px, py, finger) => { let best = null, bd = finger ? 20 : 10; for (const d of dots) { const m = d.box && px > d.box[0] && px < d.box[2] && py > d.box[1] && py < d.box[3] ? 4 : Math.hypot(d.x - px, d.y - py); if (m < bd) { bd = m; best = d.p; } } return best; };
  const onPort = (q, [x, y]) => { const [a, b] = spot(q.lat, q.lon); return Math.hypot(a - x, b - y) < 6; };
  const pos = e => { const r = over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  over.addEventListener('pointerdown', e => {
    if (e.button) return; const p = pos(e), touch = e.pointerType === 'touch'; over.setPointerCapture(e.pointerId); fingers.set(e.pointerId, p); moved = 0; grabbed = p; const busy = armed || drawing, m = armed ? -1 : nearStop(...p, touch), n = busy || m >= 0 ? -1 : nearEnd(...p, touch), c = busy || m >= 0 || n >= 0 ? null : onCircle(...p, touch), l = busy || touch || m >= 0 || n >= 0 || c ? null : onLine(...p, 8); emit('down'); ghost = mark = null;
    drag = fingers.size > 1 ? { pan: true } : m >= 0 ? { stop: m } : n >= 0 ? { end: n } : l ? { pull: l } : c && c[0] === zone && c[1] !== 'edge' ? { zone: c[0], how: c[1], lat: c[0].lat, lon: c[0].lon } : { pan: true };
  });
  over.addEventListener('pointermove', e => {
    const p = pos(e), was = fingers.get(e.pointerId);
    if (!was) {
      if (drawing) { const m = nearStop(...p); held = m; aimAt = p; over.style.cursor = m >= 0 ? 'grab' : nearEnd(...p) === 1 ? 'pointer' : 'crosshair'; emit('point', under(...p)); dirtyOver(); return; }
      const m = armed ? -1 : nearStop(...p), n = armed || m >= 0 ? -1 : nearEnd(...p), c = armed || m >= 0 || n >= 0 ? null : onCircle(...p), q0 = armed || m >= 0 || n >= 0 || c ? null : nearPort(...p), g = armed || m >= 0 || n >= 0 || c || q0 && onPort(q0, p) ? null : onLine(...p, 8), q = g ? null : q0, r = armed || m >= 0 || n >= 0 || c || q ? -1 : nearRoute(...p); if (m !== held) { held = m; dirtyOver(); } if (g || ghost) { ghost = g; dirtyOver(); } over.style.cursor = armed ? 'crosshair' : m >= 0 || n >= 0 || g ? 'grab' : c ? c[1] === 'size' && c[0] === zone ? 'ew-resize' : c[0] === zone && c[1] === 'move' ? 'move' : 'pointer' : q || r >= 0 ? 'pointer' : 'default';
      const s = !armed && routes[sel] && (routes[sel].trims || []).find(q => { const [x, y] = scr(q.x, q.y); return Math.hypot(x - p[0], y - p[1]) < 11; }) || null; if (s !== tip) { tip = s; dirtyOver(); }
      if (r !== hot) { hot = r; emit('hover', r); dirtyOver(); } if (q !== port) { port = q; dirtyOver(); } { const k = armed || m >= 0 || n >= 0 || c ? null : nearMark(...p), on = k && !(g && k.d > Math.hypot(g.x - p[0], g.y - p[1]) - 1) && !(q && onPort(q, p)) ? k : null; if (on ? !mark || mark.m !== on.m : mark) { mark = on; dirtyOver(); } if (on) { over.style.cursor = 'pointer'; if (ghost) { ghost = null; dirtyOver(); } } } emit('point', under(...p)); return;
    }
    moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
    if (fingers.size === 2) { const o = [...fingers].find(([id]) => id !== e.pointerId)[1]; zoom(Math.hypot(p[0] - o[0], p[1] - o[1]) / Math.max(1, Math.hypot(was[0] - o[0], was[1] - o[1])), (p[0] + o[0]) / 2, (p[1] + o[1]) / 2); V.x -= (p[0] - was[0]) / 2 / V.k; V.y -= (p[1] - was[1]) / 2 / V.k; clampView(); }
    else if (drag && drag.pull) { if (moved > 5) { over.style.cursor = 'grabbing'; port = nearPort(...p); pulled = { on: drag.pull, x: p[0], y: p[1] }; dirtyOver(); } }
    else if (drag && drag.stop >= 0) { if (moved > 4) { port = nearPort(...p); pulled = { stop: drag.stop, x: p[0], y: p[1] }; const [lat, lon] = under(...p); stops[drag.stop] = { ...stops[drag.stop], lat, lon }; dirtyOver(); } }
    else if (drag && drag.end >= 0) { if (moved > 4) { const [lat, lon] = under(...p); ends[drag.end] = { lat, lon }; dirtyOver(); } }
    else if (drag && drag.zone) { const z = drag.zone; if (moved > 3) { if (drag.how === 'size') { const { x, y } = ring(z); z.r = Math.max(50, Math.hypot(p[0] - x, p[1] - y) / metre(z.lat)); } else { const [x, y] = spot(drag.lat, drag.lon); [z.lat, z.lon] = under(x + p[0] - grabbed[0], y + p[1] - grabbed[1]); } emit('zone', z, 'drag'); dirtyOver(); } }
    else if (drag) { if (moved > 4) last = null; V.x -= (p[0] - was[0]) / V.k; V.y -= (p[1] - was[1]) / V.k; clampView(); dirty = true; if (moved > 4) emit('view'); }
    fingers.set(e.pointerId, p);
  });
  const up = e => {
    if (!fingers.has(e.pointerId)) return; const p = pos(e), touch = e.pointerType === 'touch', d = drag, tap = moved < (touch ? 12 : 5) && e.type === 'pointerup' && fingers.size === 1; fingers.delete(e.pointerId); if (!fingers.size) drag = null; if (!d) return; const had = pulled; pulled = null;
    if (had && e.type === 'pointerup' && !fingers.size) { const [lat, lon] = under(...p), q = { lat, lon, port: nearPort(...p, touch) }; dirtyOver(); if (had.on) emit('pull', had.on, q); else emit('stop', had.stop, 'done', q); return; } if (had) { dirtyOver(); emit('stop', -1, 'done'); return; }
    if (d.end >= 0 && moved > 4) { emit('end', d.end, ends[d.end]); return; } if (d.zone && moved > 3) { emit('zone', d.zone, 'done'); return; } if (!tap) return; const [lat, lon] = under(...p);
    if (armed) { const f = armed; armed = null; over.style.cursor = 'default'; f({ lat, lon, port: nearPort(...p, touch) }); return; }
    if (drawing) { if (nearStop(...p, touch) >= 0) return; if (nearEnd(...p, touch) === 1) { emit('draw', 'done'); return; } const q = nearPort(...p, touch); emit('draw', 'add', { lat, lon, port: q && onPort(q, p) ? q : null }); return; }
    const s = nearStop(...p, touch); if (s >= 0) { emit('stop', s, 'pick', { x: p[0], y: p[1] }); return; } const c = nearEnd(...p, touch) >= 0 ? null : onCircle(...p, touch); if (c) { zone = c[0]; emit('zone', zone, 'pick', p); dirtyOver(); return; } if (zone) { zone = null; emit('zone', null, 'pick'); dirtyOver(); }
    const q = nearPort(...p, touch), n = nearEnd(...p, touch), l = n >= 0 || q && onPort(q, p) ? null : onLine(...p, touch ? 16 : 8), r = q && !l || n >= 0 ? -1 : l ? sel : nearRoute(...p, touch), k = n >= 0 ? null : nearMark(...p, touch);
    if (k && !(l && k.d > Math.hypot(l.x - p[0], l.y - p[1]) - 1) && !(r >= 0 && !l && k.d > 7)) { emit('tap', { lat, lon, x: p[0], y: p[1], port: q && onPort(q, p) ? q : null, end: n, mark: k.m }); return; }
    if (l) { const [a, b] = under(l.x, l.y); emit('line', l, { lat: a, lon: b, x: p[0], y: p[1] }); return; } if (r >= 0) { emit('pick', r); return; } emit('tap', { lat, lon, x: p[0], y: p[1], port: q, end: n });
  };
  over.addEventListener('pointerup', up); over.addEventListener('pointercancel', up);
  over.addEventListener('pointerleave', () => { if (aimAt) { aimAt = null; dirtyOver(); } if (ghost || tip || held >= 0) { ghost = tip = null; held = -1; dirtyOver(); } if (hot >= 0) { hot = -1; emit('hover', -1); dirtyOver(); } if (port) { port = null; dirtyOver(); } if (mark) { mark = null; dirtyOver(); } emit('point', null); });
  over.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 33 : 1))) * 0.0019), ...pos(e)); }, { passive: false });
  let finger = false; over.addEventListener('pointerdown', e => { finger = e.pointerType === 'touch'; });
  over.addEventListener('dblclick', e => { if (drawing) { if (!finger) emit('draw', 'done'); return; } emit('down'); zoom(2, ...pos(e)); });
  over.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-70, 0], ArrowRight: [70, 0], ArrowUp: [0, -70], ArrowDown: [0, 70] }[e.key]; if (d) { last = null; V.x += d[0] / V.k; V.y += d[1] / V.k; clampView(); moved2(); } else if (e.key === '+' || e.key === '=') zoom(1.6); else if (e.key === '-') zoom(1 / 1.6); else if (e.key === 'Enter' && drawing) { if (aimAt) emit('draw', 'done'); else { const [lat, lon] = under(w / 2, h / 2); emit('draw', 'add', { lat, lon, port: null }); } } else if (e.key === 'Backspace' && drawing) emit('draw', 'back'); else if (e.key === 'Enter') { const [lat, lon] = under(w / 2, h / 2); emit('tap', { lat, lon, x: w / 2, y: h / 2, port: nearPort(w / 2, h / 2), end: -1 }); } else return; e.preventDefault();
  });

  (function loop(now) {
    if (dirty) { dirty = skyDirty = false; respot = true; detail(); const more = drawBase(); drawOver(); overDirty = false; if (more) dirty = true; } else { if (skyDirty) { skyDirty = false; drawBase(); } if (overDirty) { overDirty = false; drawOver(); } }
    if (weather()) sky.step(now || 0, info.busy && info.busy()); requestAnimationFrame(loop);
  })();
  new ResizeObserver(() => { const had = w; size(); if (!had) emit('ready'); else if (last) fit(...last); }).observe(base.parentElement); size();

  return { setShip(v) { vessel = v; dirty = true; },
    on: (n, f) => { listeners[n] = f; }, show, fit, fine, zoom, whole, at, helm, wet, scr, spot, under, zoomNow: Zoom, covers: H.covers, get busy() { return dirty; },
    refresh: () => { sky.fresh(); dirty = true; }, repaint: () => { sheets = []; dirty = true; },
    // region: { plane, chart: { w, h, cell }, depth, src: { start, wx, kind }, home }
    setRegion(R) { const c = R.chart; region = { ...R, mid: mercX(R.plane.toLL(c.w * c.cell / 2, c.h * c.cell / 2)[1]) }; routes = []; sky.setRegion(region); dirty = true; },
    // what the map shows of the weather
    layer(k) { show.layer = k; sky.setKind(k); dirty = true; },
    setRoutes(r, e) {
      for (const q of r) { q.path = lay(q.points); q.parts = []; q.modes.forEach((m, k) => { const z = q.parts[q.parts.length - 1], engine = m === 2; if (z && z.engine === engine) z.points.push(q.points[k + 1]); else q.parts.push({ engine, points: [q.points[k], q.points[k + 1]] }); }); for (const z of q.parts) z.path = lay(z.points); q.run = q.path.reduce((s, p, k) => k ? s + Math.hypot(p[0] - q.path[k - 1][0], p[1] - q.path[k - 1][1]) : 0, 0); if (q.cuts) q.cutPath = q.cuts.map(k => lay(q.points.slice(0, k + 1)).length - 1); }
      routes = r; ghost = tip = null; if (e) ends = e.map(p => Array.isArray(p) ? { x: p[0], y: p[1] } : { ...p }); sel = 0; hot = -1; respot = true; dirtyOver(); },
    // the corners that hold all routes and both ends, as latitude and longitude
    get area() { const out = []; for (const r of routes) for (const [X, Y] of r.path) out.push([latOf(Y), lonOf(X)]); if (ends) for (const e of ends) out.push(e.x === undefined ? [e.lat, e.lon] : region.plane.toLL(e.x, e.y)); return out; },
    setEnds(e, n) { ends = e && e.map(p => ({ ...p })); if (n) names = n; respot = true; dirtyOver(); }, select(i) { sel = i; respot = true; dirtyOver(); }, hover(i) { hot = i; dirtyOver(); }, setTime(t) { time = t; sky.setTime(t); if (weather()) skyDirty = true; dirtyOver(); },
    setStops(l) { stops = l.map(z => ({ ...z })); held = -1; dirtyOver(); },
    // drawing: every click puts a corner, the event "draw" tells. ruled: show the drawn lines below the route that was made of them
    draw(on) { drawing = on; aimAt = null; ghost = tip = port = null; hot = -1; respot = true; over.style.cursor = on ? 'crosshair' : 'default'; dirtyOver(); }, get drawing() { return drawing; }, set ruled(v) { ruled = v; dirtyOver(); }, set hint(v) { hint = v; },
    setZones(l, z = null) { zones = l; zone = z; dirtyOver(); }, get zone() { return zone; }, pick(z) { zone = z; dirtyOver(); }, arm(f) { armed = f; over.style.cursor = f ? 'crosshair' : 'default'; }, get armed() { return !!armed; }, metre,
    // show the sectors of a light over the whole map, or null for none
    beam(m) { if (m !== lamp) { lamp = m; dirtyOver(); } }, get marks() { return seen2; }
  };
}
