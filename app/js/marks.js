/* Lights, buoys, beacons and perches: gets them in squares as the map moves, and draws them with the symbols of a sea chart.
 * The squares around the detailed chart come with the app (data/marks.js), the others from the web page. How a square is written: world/marks.py in the repository.
 *
 * makeMarks({ PLANE, base, near: window.MARKS }) */
function makeMarks(use) {
  'use strict';
  const { PLANE, base, near } = use, INK = '#101418', RAD = Math.PI / 180, SQUARE = { far: { w: 20, h: 10, n: 18 }, all: { w: 2, h: 1, n: 180 } }, FROM_ALL = 470;      // metres for a pixel: from here on every mark is looked at, further out only the strong lights
  const GLOW = { W: '#FFD426', R: '#E3241B', G: '#00A24C', Y: '#F5A000', O: '#F07A13', U: '#2A6FDB', V: '#9B3FC4', '?': '#B4008C' }, PAINT = { R: '#E3241B', G: '#00964A', W: '#FFFFFF', Y: '#FFD426', B: '#101418', O: '#F07A13', U: '#2A6FDB', E: '#98A2A8', N: '#7A4B2A', V: '#9B3FC4' }, RACON = '#B4008C';
  let index = null, asking = null, heard = () => {}, offline = 0; const kept = new Map(), clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  /* ---------- how important a mark is, and how far out it shows ---------- */
  const glow = l => GLOW[LIGHTS.unsure(l) ? '?' : l.colours[0]] || GLOW.W;                 // purple, as the drops on a printed chart, where the list does not say from where each colour is seen
  const reach = l => Math.max(0, ...l.far) || (l.main ? 15 : 0), HARD = /^(north|east|south|west|danger|safe)$/, strongest = l => l.main || reach(l) >= 14.5, ringed = m => m.light && m.kind !== 'platform' && (m.light.cut.length > 0 || strongest(m.light) && !LIGHTS.buoy(m)), cuts = l => l.cut.length ? l.cut : [{ c: LIGHTS.unsure(l) ? '?' : l.colours[0] || 'W', from: 0, to: 360 }];      // a strong light has a ring, also when it shines all round in one colour
  function rate(m) {                                                                           // sets rank, wide: metres for a pixel at which it appears at the latest, r: its size
    const l = m.light, f = l ? reach(l) : 0, buoy = LIGHTS.buoy(m), lit = l && LIGHTS.lit(m);
    if (m.kind === 'platform') { m.rank = 34; m.wide = 420; m.r = 7; } else if (lit) { m.rank = 40 + f + (l.main ? 20 : 0) + (ringed(m) ? 3 : 0); m.wide = strongest(l) ? 1500 : f >= 9.8 ? 700 : f >= 5 || ringed(m) ? 460 : buoy && HARD.test(m.side) ? 160 : 150; m.r = ringed(m) ? 10 : 8; }
    else { m.rank = HARD.test(m.side) ? 30 : m.kind === 'platform' ? 28 : m.side === 'port' || m.side === 'stbd' ? 24 : m.kind === 'hib' ? 20 : m.kind === 'beacon' ? 18 : m.kind === 'cairn' ? 14 : m.side === 'special' ? 12 : 10; m.wide = HARD.test(m.side) || m.kind === 'platform' ? 120 : m.side === 'port' || m.side === 'stbd' ? 95 : m.kind === 'beacon' || m.kind === 'hib' ? 75 : 50; m.r = m.kind === 'perch' ? 6 : 7; }
  }
  // A mark waits until it stands clear of the more important ones, so the chart never fills up. Each has its own distance, which does not change when the map moves
  function settle(list) {
    list.sort((a, b) => b.rank - a.rank); const n = list.length, X = new Float64Array(n), Y = new Float64Array(n), out = []; let k = 0;
    for (const m of list) {
      const x = m.X, y = m.Y, metre = 40075016.7 * Math.cos(m.lat * RAD), most = m.wide; let wide = most, host = null;
      for (let i = 0; i < k; i++) { const dy = Math.abs(Y[i] - y) * metre; if (dy > 40 * wide) continue; const dx = Math.abs(X[i] - x) * metre; if (dx > 40 * wide) continue; const d = Math.hypot(dx, dy); if (d < 4) { host = out[i]; break; } const w = d / (m.r + out[i].r + 3); if (w < wide) wide = w; }
      if (host) { if (m.light) (host.more || (host.more = [])).push(m.light); if (m.light && m.light.racon && host.light && !host.light.racon) host.light.racon = m.light.racon; continue; }      // a second light on the same spot
      m.from = metre / wide; X[k] = x; Y[k] = y; out[k++] = m;                                  // the whole world is so many pixels wide when it comes
    }
    return out.sort((a, b) => a.from - b.from);
  }
  function read(d, level, i, j) {
    const S = SQUARE[level], lon0 = i * S.w - 180, lat0 = j * S.h - 90, beats = d.r.map(([letters, group, period, turns]) => ({ letters, group, period, turns })), out = [];
    const make = ([a, o, w, name]) => { const [kind, side, colours, top] = d.w[w], lat = lat0 + a / 1e5, lon = lon0 + o / 1e5; return { lat, lon, X: PLANE.mercX(lon), Y: PLANE.mercY(lat), kind, side, colours, top, name, dir: -1, light: null }; };
    for (const r of d.l) { const m = make(r), [, , , , h, b, colours, far, cut = [], flags = 0, racon = ''] = r, l = m.light = { h: h / 10, beat: beats[b], colours, far: far.map(v => v / 10), cut: [], main: !!(flags & 1), flood: !!(flags & 2), racon }; for (let k = 0; k < cut.length; k += 3) l.cut.push({ c: colours[cut[k]], from: cut[k + 1] / 10, to: cut[k + 2] / 10 }); rate(m); if (m.kind === 'more') m.rank -= 30; out.push(m); }
    for (const r of d.m) { const m = make(r); if (r.length > 4) m.dir = r[4]; rate(m); out.push(m); } return settle(out);
  }

  /* ---------- the squares ---------- */
  function ask() { return asking || (asking = fetch(base + 'marks/index.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => { index = { all: new Set(d.all), far: new Set(d.far), made: d.made }; offline = 0; heard(); }).catch(e => { offline = 1; setTimeout(() => { asking = null; }, 20000); heard(-1); })); }
  const own = (level, id) => near && near[level] && near[level][id];
  // one square: its marks, or null while it is on its way
  function square(level, i, j) {
    const id = level + '/' + i + '_' + j, z = kept.get(id); if (z) return z.list; const S = SQUARE[level], mine = own(level, i + '_' + j);
    if (mine) { const list = read(mine, level, i, j); kept.set(id, { list }); return list; } if (!index) { ask(); return null; } if (!index[level].has(j * S.n + i)) return []; const q = { list: null }; kept.set(id, q);
    q.wait = fetch(base + 'marks/' + id + '.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => { q.list = read(d, level, i, j); offline = 0; heard(); }).catch(() => { setTimeout(() => kept.delete(id), 15000); if (!offline) { offline = 1; heard(-1); } });
    if (kept.size > 160) for (const [k, v] of kept) { if (v.list && k !== id && !k.startsWith('far')) kept.delete(k); if (kept.size < 120) break; } return null;
  }
  const squares = (level, S, W, N, E) => { const q = SQUARE[level], out = []; for (let j = Math.max(0, Math.floor((S + 90) / q.h)); j <= Math.min(180 / q.h - 1, Math.floor((N + 90) / q.h)); j++) for (let i = Math.floor((W + 180) / q.w); i <= Math.floor((E + 180) / q.w); i++) out.push([((i % q.n) + q.n) % q.n, j]); return out; };
  // what there is in a part of the world at this scale: lists, each with the marks that show furthest out first
  function inView(S, W, N, E, mpp) { if (mpp > 1500) return []; let level = mpp > FROM_ALL ? 'far' : 'all', l = squares(level, S, W, N, E); if (l.length > 90) l = squares(level = 'far', S, W, N, E); return l.map(([i, j]) => square(level, i, j)).filter(Boolean); }
  // everything in a box, for the simulator. Waits for what has to be fetched, but not for ever
  async function within(S, W, N, E, wait = 6000) {
    const l = squares('all', S, W, N, E), end = new Promise(r => setTimeout(r, wait)); if (l.some(([i, j]) => !own('all', i + '_' + j)) && !index) await Promise.race([ask(), end]);
    for (const [i, j] of l) square('all', i, j); await Promise.race([Promise.all(l.map(([i, j]) => { const z = kept.get(`all/${i}_${j}`); return z && z.wait; })), end]);
    return l.flatMap(([i, j]) => { const z = kept.get(`all/${i}_${j}`); return z && z.list || []; }).filter(m => m.lat >= S && m.lat <= N && (E - W >= 360 || ((m.lon - W) % 360 + 360) % 360 <= E - W));
  }

  /* For the simulator: what stands around some routes on a flat map. Lights as far away as they carry, everything else up to 9 km. plane: see js/plane.js, lines: the points of each route.
   * x, y: metres on that map. turn: degrees from true north to "up" there. wide: how far out it shows on a map, in metres for a pixel */
  async function around(plane, lines, wait) {
    const box = [1e9, 1e9, -1e9, -1e9], F = 36000, NEAR = 9000; for (const l of lines) for (const [x, y] of l) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    const [, mid] = plane.toLL((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), rim = []; for (const x of [box[0] - F, (box[0] + box[2]) / 2, box[2] + F]) for (const y of [box[1] - F, (box[1] + box[3]) / 2, box[3] + F]) { const [a, b] = plane.toLL(x, y); rim.push([a, mid + ((b - mid + 540) % 360) - 180]); }
    const list = await within(Math.min(...rim.map(p => p[0])), Math.min(...rim.map(p => p[1])), Math.max(...rim.map(p => p[0])), Math.max(...rim.map(p => p[1])), wait), out = [];
    // no further from one of the lines than "most"
    const near = (x, y, most) => { for (const l of lines) for (let k = 1; k < l.length; k++) { const [ax, ay] = l[k - 1], [bx, by] = l[k]; if (x < Math.min(ax, bx) - most || x > Math.max(ax, bx) + most || y < Math.min(ay, by) - most || y > Math.max(ay, by) + most) continue; const ex = bx - ax, ey = by - ay, f = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1); if (Math.hypot(x - ax - f * ex, y - ay - f * ey) < most) return true; } return false; };
    for (const m of list) { const [x, y] = plane.toXY(m.lat, m.lon), most = Math.max(NEAR, m.light && LIGHTS.lit(m) ? Math.min(F, reach(m.light) * 1852 + 500) : 0); if (x < box[0] - most || y < box[1] - most || x > box[2] + most || y > box[3] + most || !near(x, y, most)) continue; out.push({ x, y, turn: plane.turn(x, y), kind: m.kind, side: m.side, colours: m.colours, top: m.top, dir: m.dir, name: m.name, light: m.light, more: m.more || null, wide: 40075016.7 * Math.cos(m.lat * RAD) / m.from }); }
    return out;
  }

  /* ---------- the symbols ---------- */
  const scale = mpp => clamp(1.36 - 0.085 * Math.log2(mpp / 5), 0.84, 1.36), ring = (m, mpp) => (6.6 + 0.34 * Math.min(20, reach(m.light))) * scale(mpp) * (1 + 1.1 * clamp((40 - mpp) / 34, 0, 1));
  const poly = (x, p) => { x.beginPath(); p.forEach(([a, b], i) => { if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.closePath(); }, circle = (x, a, b, r) => { x.beginPath(); x.arc(a, b, r, 0, 7); }, inked = (x, fill, w = 1) => { if (fill) { x.fillStyle = fill; x.fill(); } x.strokeStyle = INK; x.lineWidth = w; x.stroke(); };
  function star(x, R) { x.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, q = k % 2 ? R * 0.42 : R; x.lineTo(Math.sin(a) * q, -Math.cos(a) * q); } x.closePath(); x.strokeStyle = '#fff'; x.lineWidth = 2; x.stroke(); x.fillStyle = INK; x.fill(); }
  // the drop of colour beside a light, as on paper charts
  function flare(x, color, long, a = 38) { x.save(); x.rotate(a * RAD); const r = long * 0.235, d = long - r; x.beginPath(); x.moveTo(1.6, 0); x.quadraticCurveTo(d * 0.62, -r * 0.55, d - r * 0.2, -r); x.arc(d, 0, r, -1.77, 1.77); x.quadraticCurveTo(d * 0.62, r * 0.55, 1.6, 0); x.closePath(); x.strokeStyle = '#fff'; x.lineWidth = 2.6; x.stroke(); inked(x, color, 0.75); x.restore(); }
  // the body of a buoy or beacon with its bands of colour, from the top down. Safe water marks have upright stripes
  function body(x, path, box, paint, upright) {
    path(); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); x.save(); path(); x.clip(); const [a, b, c, d] = box, n = paint.length || 1, up = upright && n > 1, k = up ? 4 : n; for (let i = 0; i < k; i++) { x.fillStyle = PAINT[paint[i % n]] || '#fff'; if (up) x.fillRect(a + (c - a) * i / k, b, (c - a) / k + 0.3, d - b); else x.fillRect(a, b + (d - b) * i / k, c - a, (d - b) / k + 0.3); } x.restore(); path(); inked(x, null, 1);
  }
  const cone = (x, y, up, r = 2.7) => { poly(x, up ? [[0, y - 2 * r + 0.4], [r, y], [-r, y]] : [[0, y], [r, y - 2 * r + 0.4], [-r, y - 2 * r + 0.4]]); x.strokeStyle = '#fff'; x.lineWidth = 1.6; x.stroke(); x.fillStyle = INK; x.fill(); }, CONES = { north: [1, 1], south: [0, 0], east: [1, 0], west: [0, 1] };
  function crown(x, side, y) {                                                                 // the topmark, above y
    if (CONES[side]) { const [a, b] = CONES[side]; cone(x, y - 0.8, b); cone(x, y - 6.4, a); } else if (side === 'danger') for (const q of [2.6, 7.4]) { circle(x, 0, y - q, 2.1); x.strokeStyle = '#fff'; x.lineWidth = 1.4; x.stroke(); x.fillStyle = INK; x.fill(); } else if (side === 'safe') { circle(x, 0, y - 2.8, 2.2); inked(x, PAINT.R, 0.7); } else if (side === 'special') { x.beginPath(); x.moveTo(-2, y - 4.6); x.lineTo(2, y - 0.8); x.moveTo(2, y - 4.6); x.lineTo(-2, y - 0.8); x.strokeStyle = PAINT.B; x.lineWidth = 1.3; x.stroke(); }
  }
  const BODY = {
    can: x => [() => poly(x, [[-4.2, -10], [4.2, -10], [4.2, -1.5], [-4.2, -1.5]]), [-5, -10, 5, -1.5]], cone: x => [() => poly(x, [[0, -11.5], [5, -1.5], [-5, -1.5]]), [-5, -11.5, 5, -1.5]], ball: x => [() => { x.beginPath(); x.arc(0, -5.6, 4.6, 0, 7); }, [-5, -10.2, 5, -1]],
    pillar: x => [() => poly(x, [[-1.4, -14], [1.4, -14], [2, -5.4], [4.6, -4.6], [4.6, -1.5], [-4.6, -1.5], [-4.6, -4.6], [-2, -5.4]]), [-5, -14, 5, -1.5]], spar: x => [() => poly(x, [[-1.7, -15], [1.7, -15], [1.7, -1.5], [-1.7, -1.5]]), [-2, -15, 2, -1.5]], barrel: x => [() => poly(x, [[-5.4, -7.4], [5.4, -7.4], [5.4, -1.5], [-5.4, -1.5]]), [-6, -7.4, 6, -1.5]],
    float: x => [() => poly(x, [[-1.5, -12.5], [1.5, -12.5], [2, -6], [7, -6], [5.4, -1.5], [-5.4, -1.5], [-7, -6], [-2, -6]]), [-7, -12.5, 7, -1.5]], beacon: x => [() => poly(x, [[-1.8, -13], [1.8, -13], [3.8, -1.5], [-3.8, -1.5]]), [-4, -13, 4, -1.5]]
  };
  function symbol(x, m, mpp) {
    const l = m.light && LIGHTS.lit(m) ? m.light : null, b = BODY[m.kind], floats = LIGHTS.buoy(m); x.lineJoin = 'round'; x.lineCap = 'butt';
    if (b) {
      const [path, box] = b(x); if (l) flare(x, glow(l), 15); x.save(); if (floats) x.rotate(13 * RAD); body(x, path, box, m.colours || (m.kind === 'beacon' ? 'B' : 'Y'), m.side === 'safe'); if (m.kind !== 'beacon' || CONES[m.side] || m.side === 'danger') crown(x, m.side === 'special' && m.kind !== 'pillar' && m.kind !== 'spar' ? '' : m.side, box[1]); x.restore(); circle(x, 0, 0, 1.9); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); inked(x, '#fff', 1);
    } else if (m.kind === 'perch') {
      x.strokeStyle = '#fff'; x.lineWidth = 3.4; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -9.5); x.stroke(); x.strokeStyle = INK; x.lineWidth = 1.5; x.beginPath(); x.moveTo(-2.4, 0); x.lineTo(2.4, 0); x.moveTo(0, 0); x.lineTo(0, -9.5); x.stroke();
      if (m.side && !m.colours) crown(x, m.side, -9.5); else if (m.dir >= 0) { x.save(); x.translate(0, -9.5); x.rotate(m.dir * RAD); poly(x, [[0, -6.6], [3, 0.6], [0, -0.8], [-3, 0.6]]); x.strokeStyle = '#fff'; x.lineWidth = 2.2; x.stroke(); inked(x, m.colours === 'R' ? PAINT.R : m.colours === 'G' ? PAINT.G : m.top === 'white' ? '#fff' : INK, 0.8); x.restore(); } else { circle(x, 0, -10.4, m.top === 'ball' ? 2.4 : 1.7); inked(x, m.colours ? PAINT[m.colours[0]] : INK, 0.8); }
    } else if (m.kind === 'cairn') for (const [a, c] of [[-2.7, -2.2], [2.7, -2.2], [0, -6.4]]) { circle(x, a, c, 2.5); x.strokeStyle = '#fff'; x.lineWidth = 2.6; x.stroke(); inked(x, '#fff', 1); }
    else if (m.kind === 'pile') {                                                              // a post with a red square or a green triangle, black and yellow with cones ...
      x.strokeStyle = '#fff'; x.lineWidth = 3.4; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -8); x.stroke(); x.strokeStyle = INK; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -8); x.stroke(); if (l) flare(x, glow(l), 14); const paint = m.colours || (m.side === 'port' ? 'R' : m.side === 'stbd' ? 'G' : 'B'), tri = m.side === 'stbd';
      if (CONES[m.side] || m.side === 'danger' || m.side === 'safe') { body(x, () => poly(x, [[-1.6, -9], [1.6, -9], [1.6, -2], [-1.6, -2]]), [-2, -9, 2, -2], paint, m.side === 'safe'); crown(x, m.side, -9); } else body(x, tri ? () => poly(x, [[0, -13], [3.9, -5.6], [-3.9, -5.6]]) : () => poly(x, [[-3.2, -12.4], [3.2, -12.4], [3.2, -6], [-3.2, -6]]), [-4, -13, 4, -5.6], paint, false); circle(x, 0, 0, 1.7); inked(x, '#fff', 1);
    } else if (m.kind === 'platform') { x.beginPath(); x.rect(-4, -4, 8, 8); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); inked(x, '#fff', 1.2); circle(x, 0, 0, 1.4); x.fillStyle = INK; x.fill(); if (l) flare(x, glow(l), 14); }
    else if (!l) { x.strokeStyle = INK; x.lineWidth = 1.4; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -7); x.stroke(); circle(x, 0, -8, 2.4); inked(x, GLOW.W, 0.8); circle(x, 0, 0, 1.6); inked(x, '#fff', 0.9); }      // a mark with only a floodlight
    else if (!ringed(m)) { const strong = l.main || reach(l) >= 9.8; flare(x, glow(l), strong ? 19 : 14); star(x, strong ? 5.6 : 4.1); }
  }
  // The coloured ring of a light with sectors. Each colour stands on the side from which it is seen
  const LINES = mpp => mpp < 16 ? 2.7 : 1.7;
  function sectors(x, m, mpp) {
    const l = m.light, list = cuts(l), R = ring(m, mpp), s = scale(mpp), wide = 2.6 * s + R * 0.03, arc = (c, r) => { x.beginPath(); x.arc(0, 0, r, (c.from + 90) * RAD, (c.from + 90 + LIGHTS.width(c)) * RAD); };
    if (mpp < 46) { const out = R * LINES(mpp); x.beginPath(); for (const c of list) if (LIGHTS.width(c) < 359.9) for (const b of [c.from, c.to]) { const a = (b + 90) * RAD; x.moveTo(Math.cos(a) * 5 * s, Math.sin(a) * 5 * s); x.lineTo(Math.cos(a) * out, Math.sin(a) * out); } x.strokeStyle = 'rgba(40,52,60,.6)'; x.lineWidth = 0.8; x.setLineDash([5, 2.5]); x.stroke(); x.setLineDash([]); }
    x.lineCap = 'butt'; for (const c of list) { arc(c, R); x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = wide + 3; x.stroke(); } for (const c of list) { arc(c, R); x.strokeStyle = INK; x.lineWidth = wide + 1; x.stroke(); } for (const c of list) { arc(c, R); x.strokeStyle = GLOW[c.c] || GLOW.W; x.lineWidth = wide; x.stroke(); }
    // close in, the letters stand outside the ring, as on the official chart
    if (mpp < 16) { x.font = '600 9.5px "Schibsted Grotesk", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; for (const c of list) { const wide2 = LIGHTS.width(c); if (wide2 * RAD * R < 13 || wide2 > 359.9) continue; const a = (c.from + 90 + wide2 / 2) * RAD, u = Math.cos(a) * (R + 10), v = Math.sin(a) * (R + 10); x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 2.6; x.strokeText(c.c, u, v); x.fillStyle = INK; x.fillText(c.c, u, v); } }
    x.save(); x.scale(s, s); star(x, reach(l) >= 9.8 || l.main ? 5.4 : 4); x.restore();
  }
  // pictures of the symbols, kept, because the same ones come again and again
  const pictures = new Map(); let sizeNow = '';
  function picture(m, mpp, dots) {
    const s = Math.round(scale(mpp) * 12) / 12, near = mpp < 16 ? 2 : mpp < 46 ? 1 : 0, big = ringed(m), step = big ? Math.round(ring(m, mpp)) : 0, now = s + ' ' + dots; if (now !== sizeNow || pictures.size > 2500) { pictures.clear(); sizeNow = now; }
    const l = m.light, id = big ? m : [m.kind, m.side, m.colours, m.top, m.dir, l ? LIGHTS.lit(m) + l.colours[0] + (l.main || reach(l) >= 9.8) + l.racon : ''].join(), old = pictures.get(id); if (old && old.step === step && old.near === near) return old;
    const half = Math.ceil(big ? ring(m, mpp) * (near ? LINES(mpp) : 1) + 8 : 26 * s) + 1, c = document.createElement('canvas'); c.width = c.height = Math.ceil(half * 2 * dots); const x = c.getContext('2d'); x.setTransform(dots, 0, 0, dots, half * dots, half * dots); if (big) sectors(x, m, mpp); if (!big || BODY[m.kind]) { x.save(); x.scale(s, s); symbol(x, m, mpp); x.restore(); }
    if (l && l.racon) { circle(x, 0, 0, big ? ring(m, mpp) + 5 * s : 10 * s); x.strokeStyle = RACON; x.lineWidth = 1.2; x.setLineDash([3.5, 2]); x.stroke(); } const q = { c, half, step, near }; pictures.set(id, q); return q;
  }
  function draw(x, m, px, py, mpp, dots) { const p = picture(m, mpp, dots); x.drawImage(p.c, Math.round((px - p.half) * dots) / dots, Math.round((py - p.half) * dots) / dots, p.half * 2, p.half * 2); }
  return { inView, within, around, draw, scale, ring, ringed, reach, cuts, GLOW, on(f) { heard = f; }, get offline() { return !!offline; } };
}
if (typeof module !== 'undefined') module.exports = makeMarks;
