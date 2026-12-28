/* Makes what a trip outside the detailed chart needs: the water around it, in squares, and the wind, gusts, waves and sea currents over it.
 * Runs in a background worker, started from text like js/worker.js. The pieces of the world come from the web page of the app (base).
 *
 *  region    { ends: [[lat, lon], [lat, lon]], through: more places that the chart must hold, most: squares at most } gives the chart and the weather */
function regionMain(PLANE, LAND, E) {
  'use strict';
  const RAD = Math.PI / 180, KN = 1.943844, G = 9.81, FAR = 60000, RAYS = 24;
  let base, index, doors, home, ready; const kept = new Map();
  const unzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  async function file(path, fresh) {
    let r; try { r = await fetch(base + path, fresh ? { cache: 'no-cache' } : {}); } catch { throw new Error('The map of the world comes from the internet, and there is no connection just now. Trips between Bergen and Haugesund still work.'); }
    if (!r.ok) throw new Error(`A piece of the world map or the forecast could not be fetched (${r.status}).`); return r.arrayBuffer();
  }
  // pieces of the coast, kept for the next trip
  async function get(level, list) {
    return Promise.all(list.map(async ([i, j, turn]) => {
      const kind = level ? LAND.kind(index, level, i, j) : 2, id = level + '/' + i + '_' + j; if (kind === 2 && !kept.has(id)) { if (kept.size > 260) for (const old of kept.keys()) if (old !== '0/0_0') { kept.delete(old); break; }      // the coarse whole world always stays
         kept.set(id, file('coast/' + id + '.bin').then(unzip).then(LAND.decode).catch(e => { kept.delete(id); throw e; })); }
      return { level, i, j, turn, kind, piece: kind === 2 ? await kept.get(id) : null };
    }));
  }

  /* ---------- weather ---------- */

  let table = null, asked = 0; async function forecast() { if (!table || Date.now() - asked > 18e5) { table = JSON.parse(new TextDecoder().decode(await file('wind/index.json', true))); asked = Date.now(); } return table; }
  // a piece of the forecast: { n: points along a side, b: the numbers, T: its hours, main: where the currents begin }
  async function windPiece(T, kind, i, j) {
    const b = await file(`wind/${T.run}/${kind}/${i}_${j}.bin`).then(unzip), n = kind === 'f' ? 41 : 21, one = n * n, hours = T.hours[kind], main = 5 * hours.length;
    for (let p = 0; p < b.length; p += one) { for (let k = 1; k < n; k++) b[p + k] += b[p + k - 1]; for (let r = 1; r < n; r++) { const q = p + r * n; b[q] += b[q - n]; for (let k = 1; k < n; k++) b[q + k] += b[q + k - 1] + b[q + k - n] - b[q + k - n - 1]; } }
    return { n, b, kind, hours, main: main * one };
  }
  const signed = v => v > 127 ? v - 256 : v;

  // Fields on a grid over the chart, one every three hours
  async function weather(f, depth, tell) {
    const T = await forecast(), now = (Date.now() - Date.parse(T.start)) / 36e5, first = T.hours.s[0], last = T.hours.s[T.hours.s.length - 1]; if (last - now < 30) throw new Error('The forecast for the whole world is out of date. A new one should come soon.');
    const X = f.w * f.cell, Y = f.h * f.cell, spec = (least, most) => { const step = Math.max(least, Math.sqrt(X * Y / most)), nx = Math.max(2, Math.ceil(X / step) + 1), ny = Math.max(2, Math.ceil(Y / step) + 1); return { nx, ny, step, x0: 0, y0: 0 }; }, A = spec(6000, 4500), B = spec(1500, 11000);
    const [W, S, E, N] = LAND.box(f), list = LAND.pieces(1, W, Math.max(-79.9, S), E, Math.min(79.9, N)).map(([i, j]) => [i, j]).filter(([i, j], k, l) => l.findIndex(z => z[0] === i && z[1] === j) === k && LAND.kind(index, 1, i, j) !== 1), fine = list.length <= 12, got = new Map(); let done = 0;
    await Promise.all(list.map(async ([i, j]) => { got.set(j * 36 + i, await windPiece(T, fine && LAND.kind(index, 1, i, j) === 2 ? 'f' : 's', i, j)); tell(++done, list.length); }));
    const every = 3, count = Math.floor((last - first) / every) + 1, between = l => Array.from({ length: count }, (_, t) => { const h = first + t * every; let k = 0; while (k < l.length - 2 && l[k + 1] <= h) k++; return [k, l.length > 1 ? Math.max(0, Math.min(1, (h - l[k]) / (l[k + 1] - l[k]))) : 0]; });
    const H = { f: between(T.hours.f), s: between(T.hours.s) }, days = T.daily, D = between(days);
    // for each point of a grid: its piece, four neighbours in it, and the turn from true north to the flat map
    const spots = Z => Array.from({ length: Z.nx * Z.ny }, (_, k) => {
      const x = (k % Z.nx) * Z.step, y = (k / Z.nx | 0) * Z.step, [lat, lon] = f.plane.toLL(x, y), gx = ((lon + 180) % 360 + 360) % 360, gy = Math.max(0, Math.min(179.999, lat + 90)), i = Math.floor(gx / 10) % 36, j = Math.floor(gy / 10), P = got.get(j * 36 + i); if (!P) return null;
      const m = P.n - 1, u = (gx / 10 - Math.floor(gx / 10)) * m, v = (gy / 10 - j) * m, a = Math.min(m - 1, u | 0), b = Math.min(m - 1, v | 0), p = u - a, q = v - b, o = b * P.n + a, t = f.plane.turn(x, y) * RAD; return { P, o: [o, o + 1, o + P.n, o + P.n + 1], w: [(1 - p) * (1 - q), p * (1 - q), (1 - p) * q, p * q], c: Math.cos(t), s: Math.sin(t), turn: t };
    });
    const read = (z, at, sign) => { let s = 0; for (let k = 0; k < 4; k++) { const v = z.P.b[at + z.o[k]]; s += z.w[k] * (sign ? signed(v) : v); } return s; };
    const vectors = (Z, sp, u, v, daily, scale) => sp.forEach((z, k) => { if (!z) return; const one = z.P.n * z.P.n, start = daily ? z.P.main : 0, when = daily ? D : H[z.P.kind], F = daily ? days.length : z.P.hours.length, a = new Float64Array(F * 2); for (let t = 0; t < F; t++) { const e = read(z, start + t * one, true) * scale, n = read(z, start + (F + t) * one, true) * scale; a[2 * t] = e * z.c - n * z.s; a[2 * t + 1] = n * z.c + e * z.s; } for (let t = 0; t < count; t++) { const [h, q] = when[t], h2 = Math.min(F - 1, h + 1); u[k * count + t] = a[2 * h] + (a[2 * h2] - a[2 * h]) * q; v[k * count + t] = a[2 * h + 1] + (a[2 * h2 + 1] - a[2 * h + 1]) * q; } });
    const fill = (Z, sp, ...arrays) => { const have = sp.map(z => !!z); if (have.every(Boolean) || !have.some(Boolean)) return; for (let round = 0; round < Z.nx + Z.ny && have.includes(false); round++) { const add = []; have.forEach((h, k) => { if (h) return; const i = k % Z.nx, j = k / Z.nx | 0, near = [i && k - 1, i < Z.nx - 1 && k + 1, j && k - Z.nx, j < Z.ny - 1 && k + Z.nx].filter(q => q !== false && have[q]); if (near.length) add.push([k, near[0]]); }); for (const [k, q] of add) { have[k] = true; for (const a of arrays) a.copyWithin(k * count, q * count, (q + 1) * count); } } };
    const sA = spots(A), n = A.nx * A.ny * count, u = new Float32Array(n), v = new Float32Array(n), cu = new Float32Array(n), cv = new Float32Array(n); vectors(A, sA, u, v, false, T.wind * KN); if (days.length) vectors(A, sA, cu, cv, true, T.stream * KN); fill(A, sA, u, v, cu, cv);
    // gusts, and waves with the shelter that the land gives: the sea forecast knows only the open sea
    const sB = spots(B), m = B.nx * B.ny * count, gust = new Float32Array(m), wave = new Float32Array(m), rays = open(f, depth, B), wet = new Uint8Array(B.nx * B.ny), most = T.hours.f.length, g = new Float64Array(most), hs = new Float64Array(most), ds = new Float64Array(most * 2);
    sB.forEach((z, k) => {
      if (!z) return; wet[k] = rays[k * RAYS] >= 0 ? 1 : 0; const one = z.P.n * z.P.n, nT = z.P.hours.length, when = H[z.P.kind];
      for (let t = 0; t < nT; t++) { g[t] = read(z, (2 * nT + t) * one) * T.gust * KN; hs[t] = read(z, (3 * nT + t) * one) * T.wave; let a = 0, b = 0; for (let q = 0; q < 4; q++) { const d = z.P.b[(4 * nT + t) * one + z.o[q]] / 256 * 2 * Math.PI; a += z.w[q] * Math.sin(d); b += z.w[q] * Math.cos(d); } ds[2 * t] = a; ds[2 * t + 1] = b; }
      const wx = Math.min(A.nx - 1, Math.round((k % B.nx) * B.step / A.step)), wy = Math.min(A.ny - 1, Math.round((k / B.nx | 0) * B.step / A.step)), w = (wy * A.nx + wx) * count;
      for (let t = 0; t < count; t++) {
        const [h, q] = when[t]; gust[k * count + t] = Math.max(g[h] + (g[h + 1] - g[h]) * q, Math.hypot(u[w + t], v[w + t])); const sea = hs[h] + (hs[h + 1] - hs[h]) * q; if (!wet[k]) continue;
        const from = Math.atan2(ds[2 * h] + (ds[2 * h + 2] - ds[2 * h]) * q, ds[2 * h + 1] + (ds[2 * h + 3] - ds[2 * h + 1]) * q) - z.turn, blow = Math.atan2(-u[w + t], -v[w + t]); let e = 0, all = 0, reach = 0, r2 = 0;
        for (let r = 0; r < RAYS; r++) { const a = r * 2 * Math.PI / RAYS, c = Math.cos(a - from), d = Math.cos(a - blow), far = rays[k * RAYS + r]; if (c > 0.25) { e += c * c * Math.min(1, Math.max(0, (far - 1500) / 22000)); all += c * c; } if (d > 0.7) { reach += d * d * far; r2 += d * d; } }
        const share = e / all, s = Math.hypot(u[w + t], v[w + t]) / KN, own = s < 0.5 ? 0 : 4 * Math.sqrt(Math.min(3.64e-3, 5.2e-7 * Math.pow(G * Math.max(200, reach / r2) / (s * s), 0.9))) * s * s / G; wave[k * count + t] = Math.sqrt(share * sea * sea + (1 - share) * own * own);
      }
    });
    fill(B, sB, gust, wave); { const sea = Array.from(wet, w => w ? true : null); if (sea.some(Boolean)) fill(B, sea, wave); }        // on land: the waves of the nearest water
    return { start: Date.parse(T.start) + first * 36e5, hours: (count - 1) * every, run: T.run, made: T.made, fine, wind: { ...A, hours: count, rate: 1 / every, u, v }, current: { ...A, hours: count, rate: 1 / every, u: cu, v: cv }, gust: { ...B, hours: count, rate: 1 / every, s: gust }, wave: { ...B, hours: count, rate: 1 / every, s: wave }, streams: days.length > 0 };
  }
  // how far the water reaches from each point of a grid, in metres, in 24 directions from "up", clockwise. -1: the point lies on land. Outside the chart: open sea
  function open(f, depth, Z) {
    const S = Math.max(1, Math.round(200 / f.cell)), w = Math.floor(f.w / S), h = Math.floor(f.h / S), c = S * f.cell, m = new Uint8Array(w * h), out = new Float32Array(Z.nx * Z.ny * RAYS).fill(-1), dx = [], dy = []; for (let r = 0; r < RAYS; r++) { dx.push(Math.sin(r * 2 * Math.PI / RAYS)); dy.push(-Math.cos(r * 2 * Math.PI / RAYS)); }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let n = 0; for (let b = 0; b < S; b += Math.max(1, S >> 2)) for (let a = 0; a < S; a += Math.max(1, S >> 2)) n += depth[(j * S + b) * f.w + i * S + a] ? 1 : -1; m[j * w + i] = n >= 0 ? 1 : 0; }
    for (let k = 0; k < Z.nx * Z.ny; k++) {
      const x = (k % Z.nx) * Z.step / c, y = (k / Z.nx | 0) * Z.step / c, i = Math.min(w - 1, x | 0), j = Math.min(h - 1, y | 0); if (x <= w && y <= h && !m[j * w + i]) continue;
      for (let r = 0; r < RAYS; r++) { let n = 0, px = x, py = y; const most = FAR / c; for (; n < most; n++) { px += dx[r]; py += dy[r]; if (px < 0 || py < 0 || px >= w || py >= h) { n = most; break; } if (!m[(py | 0) * w + (px | 0)]) break; } out[k * RAYS + r] = Math.min(FAR, (n + 0.5) * c); }
    }
    return out;
  }

  /* ---------- narrow water ---------- */

  /* On a chart with large squares narrow straits are closed, and so are harbours inside a fjord. They are opened again along the middle of the real water:
   * the known straits first, then the way from each end of the trip out to open water, worked out on a finer chart. depth is changed.
   * Gives for each: { line: the middle of the water, chain: the points that the route calculation uses for it, end: does it begin in a harbour } */
  async function narrows(f, depth, ends) {
    const X = f.w * f.cell, Y = f.h * f.cell, out = [];
    const add = (line, end) => { const chain = LAND.chain(f, line); if (chain.length < 2) return; LAND.open(depth, f, chain, 1.7); out.push({ line, chain, end }); };
    if (f.cell >= 50) for (const l of doors) { const p = l.map(q => f.plane.toXY(...q)); if (p.some(([x, y]) => x > 0 && y > 0 && x < X && y < Y)) add(p, false); }
    const graph = () => E.buildGraph({ w: f.w, h: f.h, cell: f.cell, depth }, { minClass: 2, keepOff: 150, fairwayKeepOff: 0, spacing: 12, fairways: out.map(z => [1.7 * f.cell, z.chain]), pins: out.flatMap(z => z.chain) });
    let g = graph(); const at = ends.map(p => f.plane.toXY(...p)), piece = E.sharedWater(g, ...at), B = 12 * f.cell;
    for (const [k, p] of at.entries()) {
      const a = E.nearestNode(g, ...p, piece); if (Math.hypot(g.X[a] - p[0], g.Y[a] - p[1]) < Math.max(1500, 6 * f.cell)) continue;
      for (const R of [18e3, 50e3, 150e3]) {
        const cell = Math.max(25, R / 900), n = Math.ceil(2 * R / cell / 12) * 12, F = { plane: PLANE.around(...ends[k], n * cell, n * cell), w: n, h: n, cell, level: 2 }, C = LAND.chart(F, await get(2, LAND.pieces(2, ...LAND.box(F))), home);
        const free = (i, j) => { if (i % 4 || j % 4) return false; const [x, y] = f.plane.toXY(...F.plane.toLL((i + 0.5) * cell, (j + 0.5) * cell)), u = x / f.cell | 0, v = y / f.cell | 0; if (x < 0 || y < 0 || u >= g.nx * 12 || v >= g.ny * 12 || g.clr[v * f.w + u] < g.need) return false; const b = g.at[(y / B | 0) * g.nx + (x / B | 0)]; return b >= 0 && g.comp[b] === piece; };
        const way = LAND.middle(F, C.depth, [[n * cell / 2, n * cell / 2], free]); if (!way || way.points.length < 2) continue;
        // a little further out, to a point of the calculation itself
        const line = way.points.map(q => f.plane.toXY(...F.plane.toLL(...q))), last = line[line.length - 1], b = g.at[(last[1] / B | 0) * g.nx + (last[0] / B | 0)]; line.push([g.X[b], g.Y[b]]); add(line, true); g = graph(); break;
      }
    }
    return out;
  }

  /* ---------- jobs ---------- */

  onmessage = async e => {
    const m = e.data, tell = (text, f) => postMessage({ id: m.id, tell: text, f });
    try {
      if (m.cmd === 'init') {
        base = m.base; doors = Object.values(m.doors); ready = unzip(m.index).then(b => { index = b; }); kept.set('0/0_0', unzip(m.coast).then(LAND.decode)); if (m.home) home = { plane: PLANE.make(m.home.spec), chart: m.home.chart, depth: m.home.depth }; return;
      }
      await ready;
      if (m.cmd === 'region') {
        tell('Finding the way by water', 0.05); const r = await LAND.rough(m.ends, get, doors); if (!r) throw new Error('There is no way by sea between these two places. The app does not know canals and rivers.');
        if (r.metres > 9.3e6) throw new Error(`That is ${Math.round(r.metres / 185200) * 100} nautical miles by sea, more than the app can work out in one go. Try a port on the way first.`);
        const f = LAND.frame([...m.ends, ...(m.through || [])], r, m.most); tell('Fetching the coast along the way', 0.2); const list = await get(f.level, LAND.pieces(f.level, ...LAND.box(f))); tell('Drawing the water in squares', 0.4); const c = LAND.chart(f, list, home), lines = await narrows(f, c.depth, m.ends);
        tell('Fetching the wind', 0.5); const w = await weather(f, c.depth, (a, b) => tell('Fetching the wind', 0.5 + 0.4 * a / b));
        const o = { id: m.id, done: true, spec: f.plane.spec, w: f.w, h: f.h, cell: f.cell, depth: c.depth, islands: c.islands, lines, metres: r.metres, way: r.way, weather: w }; postMessage(o, [c.depth.buffer, ...['wind', 'current'].flatMap(k => [w[k].u.buffer, w[k].v.buffer]), w.gust.s.buffer, w.wave.s.buffer]);
      }
    } catch (err) { postMessage({ id: m.id, error: err.message }); }
  };
}
if (typeof module !== 'undefined') module.exports = regionMain;
