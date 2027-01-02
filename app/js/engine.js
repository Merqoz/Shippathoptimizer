/* Route engine. No page code in here: it runs in the app's background worker and in Node.
 *
 * How it works
 *  1. buildGraph   lays points about 300 m apart over all water that is deep enough and far enough from shallows,
 *                  and points about 150 m apart for the second look.
 *  2. search       spreads out from the start and keeps the earliest arrival at each point, on each tack.
 *                  Wind and current are read for the hour the boat gets there. Sailing towards the wind is only estimated here.
 *  3. alternatives picks the cheapest way round the islands, then ways that go round at least one island on another side,
 *                  with at least "minApart" of their length away from every way already picked.
 *  4. refine       sails each picked way again on the 150 m points, in all the water beside it: every tack costs time, the engine
 *                  may help where the water is narrow, and the current is in every leg. tidy() makes natural straight legs of it.
 *                  Each turn also counts some minutes extra in the choice (o.zigzag), most in tight water. That is not added to the trip time.
 *                  In open water the engine starts when the sails give less than o.least knots towards the goal. trim() says how much sail to carry.
 *  5. scanStart    does the same for the best route only. The app runs it for each start hour of the day.
 *  6. trial        times a finished route in another version of the wind forecast, to see how sure the answer is.
 *  7. reach        quick times from one harbour to many, to compare trips with nights in harbour (js/nights.js).
 *  8. drawn        sails exactly along a line that a person has drawn, and tacks along it where it is too close to the wind.
 *
 * Any chart will do: { w, h, cell, depth }. The distances below are for squares of 25 m; with larger squares they grow along (g.scale).
 *
 * Units: metres from the chart's north-west corner (x east, y south), hours since the forecast began,
 * knots, degrees. u/v are the speed of air and water towards east/north.
 */
function makeEngine() {
  'use strict';
  const NM = 1852, RAD = Math.PI / 180, DEG = 180 / Math.PI, KN = 1.943844;
  const TACK_H = 60 / 3600;            // time lost in a tack or gybe, unless the person sets it
  const WINDY = 0.35;                  // each knot above the wind limit makes a stretch count 35 % longer
  const GUSTY = 0.25, ROUGH = 1.4;     // the same for gusts: 25 % per knot above the limit, and for waves: 14 % per 10 cm. Only the worst of the three counts
  const CROWD = 0.6;                   // nearer the shallows than wished, a stretch counts 60 % longer, and up to twice that right at the edge
  const BEND_H = 120 / 3600;           // smallest saving that justifies another change of course on the same tack
  const ENGINE_H = 120 / 3600;         // time lost when the engine is started or stopped and the sails come down or go up
  const NARROW = 600;                  // water is narrow where a circle of this radius (m) does not fit between the shallows: there the engine may help
  const TIGHT = 600, ROOMY = 1100;     // the zigzag penalty counts in full where only a circle of 600 m fits, and only a third (OPEN) where 1100 m fits
  const OPEN = 1 / 3;
  const HARBOUR = 900;                 // out of and into a harbour under engine: the sails go up or come down 540 to 900 m from the quay
  const SURE = 0.96;                   // ways whose first estimate is within 4 % of the best one are all searched again
  const GUIDE = 0.9;                   // how far the first search's cost to the finish is trusted when the second one looks ahead
  const PINCH = 4;                     // degrees closer to the wind than the best angle that a boat can be held without losing much
  const EASY = 1.95;                   // tacks in an hour of beating in open water, as the first search estimates it
  const DRIFT = 0.5;                   // knots the boat still makes when there is no wind to speak of
  const CALM = 10, SLOWER = 1 / 45;    // the engine is slowed by wind from ahead above 10 knots: 6 knots become 4 against 25
  const KEEP = 1.25;                   // started because the sails gave too little, the engine runs on until they give a quarter more than that
  const HELPS = 1.2;                   // but only where it is at least 20 % faster than the sails: against strong wind it is not
  // A reef goes in 10 minutes before it is needed. It stays in while it is needed again within 45 minutes, or nearly (1.5 kn), and up to 2 hours when the wind
  // does not fall more than 5 kn below the limit until then.
  const EARLY = 10 / 60, AGAIN = 45 / 60, LESS = 1.5, HOLD = 2, FALL = 5;
  const CLOSE = 1.2;                   // ways within this many times the cheapest are solved exactly to find the best one
  const TOGETHER = 700;                // routes closer than this (m) count as the same stretch
  const wrap = a => { a = (a + 180) % 360; return a < 0 ? a + 180 : a - 180; };
  const thrust = (e, ahead) => ahead > CALM ? e * Math.max(0.35, 1 - SLOWER * (ahead - CALM)) : e;      // speed under engine with so many knots of wind from ahead
  // The same for any vessel: a motor ship (js/ship.js) knows her own speed in this wind, from this side, in waves of this height
  const drive = (ship, e, wu, wv, cu, cv, sn, cs, high) => { if (!ship) return thrust(e, -(wu * sn + wv * cs)); const ru = wu - cu, rv = wv - cv, w = Math.sqrt(ru * ru + rv * rv), c = w > 0.01 ? -(ru * sn + rv * cs) / w : 0; return ship.at(w, Math.acos(c > 1 ? 1 : c < -1 ? -1 : c) * DEG, high); };
  const highest = (pol, e) => pol.ship ? pol.ship.top() * 1.04 : Math.max(pol.max, e);
  const boards = width => Math.max(EASY, 3600 / Math.max(150, width - 225));                            // tacks in an hour of beating: a board is as long as the water is wide

  /* ---------- chart ---------- */

  function unpackDepth(bytes, w, h) {
    const k = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < bytes.length; i++) { k[j++] = bytes[i] & 15; k[j++] = bytes[i] >> 4; }
    return k;
  }

  // Distance to the nearest closed cell, in thirds of a cell, capped at 255.
  function clearance(depth, w, h, minClass, bars, shut) {
    const d = new Uint8Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = depth[i] < minClass ? 0 : 255;
    for (const [x0, y0, x1, y1] of bars) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n);
        if (x >= 0 && y >= 0 && x < w && y < h) d[y * w + x] = 0;
      }
    }
    for (const [x, y, r] of shut || []) for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, Math.floor(y + r)); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(w - 1, Math.floor(x + r)); i++) if ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 <= r * r || i === Math.floor(x) && j === Math.floor(y)) d[j * w + i] = 0;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      let v = d[i]; if (!v) continue;
      if (x && d[i - 1] + 3 < v) v = d[i - 1] + 3;
      if (y) {
        const u = i - w;
        if (d[u] + 3 < v) v = d[u] + 3;
        if (x && d[u - 1] + 4 < v) v = d[u - 1] + 4;
        if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4;
      }
      d[i] = v;
    }
    for (let y = h - 1, i = w * h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) {
      let v = d[i]; if (!v) continue;
      if (x < w - 1 && d[i + 1] + 3 < v) v = d[i + 1] + 3;
      if (y < h - 1) {
        const u = i + w;
        if (d[u] + 3 < v) v = d[u] + 3;
        if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4;
        if (x && d[u - 1] + 4 < v) v = d[u - 1] + 4;
      }
      d[i] = v;
    }
    return d;
  }

  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  // 24 half moves; with their opposites they give 48 headings
  const MOVES = [];
  for (let dy = -4; dy <= 4; dy++) for (let dx = 0; dx <= 4; dx++)
    if ((dx || dy > 0) && gcd(dx, Math.abs(dy)) === 1) MOVES.push([dx, dy]);

  function clearLine(g, xa, ya, xb, yb) {
    const c = g.cell, w = g.w, h = g.h, need = g.need, clr = g.clr;
    const ax = xa / c, ay = ya / c, L = Math.hypot(xb / c - ax, yb / c - ay);
    if (L < 1e-6) return true;
    const ux = (xb / c - ax) / L, uy = (yb / c - ay) / L;
    for (let t = 0; ;) {
      const x = ax + ux * t | 0, y = ay + uy * t | 0;
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const v = clr[y * w + x];
      if (v < need) return false;
      if (t >= L) return true;
      t = Math.min(L, t + Math.max(0.3, (v - need) / 3 * 0.85));
    }
  }

  // In checked main fairways the route may pass closer: cells there with at least the tight margin count as just clear enough.
  function openFairways(clr, w, h, cell, fairways, need, tight) {
    const hit = new Uint8Array(w * h);
    for (const [half, pts] of fairways) for (let k = 1; k < pts.length; k++) {
      const [xa, ya] = pts[k - 1], [xb, yb] = pts[k], ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey;
      const x0 = Math.max(0, Math.floor((Math.min(xa, xb) - half) / cell)), x1 = Math.min(w - 1, Math.ceil((Math.max(xa, xb) + half) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(ya, yb) - half) / cell)), y1 = Math.min(h - 1, Math.ceil((Math.max(ya, yb) + half) / cell));
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
        const x = (i + 0.5) * cell, y = (j + 0.5) * cell, f = Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / l));
        if ((x - xa - f * ex) ** 2 + (y - ya - f * ey) ** 2 <= half * half) hit[j * w + i] = 1;
      }
    }
    for (let i = 0; i < hit.length; i++) if (hit[i] && clr[i] >= tight && clr[i] < need) clr[i] = need;
  }

  /* Blocks of 6 x 6 cells (150 m) for the second search: the best spot in each block, how far that is from the shallows (thirds of
   * a cell), how wide the water is there, and whether it is narrow. */
  const FINE = 6, PER = 12 / FINE;
  function finePoints(clr, real, w, h, cell, need, sounds) {
    const nx = w / FINE | 0, ny = h / FINE | 0, n = nx * ny, off = new Uint8Array(n).fill(255), room = new Uint8Array(n), narrow = new Uint8Array(n), d = new Uint8Array(n), mid = (FINE - 1) / 2;
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      let best = -1e9, most = 0; for (let b = 0; b < FINE; b++) for (let a = 0, q = (j * FINE + b) * w + i * FINE; a < FINE; a++, q++) {
        const r = real[q]; if (r > most) most = r; if (clr[q] < need) continue;
        const z = Math.min(r, need + 15) * 2 - (a - mid) * (a - mid) - (b - mid) * (b - mid); if (z > best) { best = z; off[k] = b * FINE + a; room[k] = r; }
      }
      d[k] = most;
    }
    // how wide the water is: radius (m) of the largest circle between the shallows that holds each block
    const width = new Uint16Array(n), order = [], size = cell * FINE; for (let k = 0; k < n; k++) if (d[k]) order.push(k); order.sort((a, b) => d[b] - d[a]);
    for (const k of order) {
      const m = Math.min(ROOMY + 200, d[k] * cell / 3); if (width[k] >= m) continue; const z = m / size, q = z | 0, i = k % nx, j = k / nx | 0;
      for (let b = Math.max(0, j - q); b <= Math.min(ny - 1, j + q); b++) for (let a = Math.max(0, i - q); a <= Math.min(nx - 1, i + q); a++) if ((a - i) ** 2 + (b - j) ** 2 <= z * z) { const p = b * nx + a; if (width[p] < m) width[p] = m; }
    }
    // Narrow water: where the circle does not fit, in one piece at least 1.5 km long, so that nooks along the shore of a wide fjord do not count.
    const thin = k => { if (width[k] >= NARROW || off[k] === 255) return false; const i = k % nx, j = k / nx | 0; return !(i && width[k - 1] >= NARROW || i < nx - 1 && width[k + 1] >= NARROW || j && width[k - nx] >= NARROW || j < ny - 1 && width[k + nx] >= NARROW); }, seen = new Uint8Array(n);
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || !thin(s0)) continue; const list = [s0]; seen[s0] = 1; let x0 = nx, x1 = 0, y0 = ny, y1 = 0;
      for (let h = 0; h < list.length; h++) { const k = list[h], i = k % nx, j = k / nx | 0; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) { const q = b * nx + a; if (!seen[q] && thin(q)) { seen[q] = 1; list.push(q); } } }
      if (Math.hypot(x1 - x0, y1 - y0) * size >= 1500) for (const k of list) narrow[k] = 1;
    }
    // sounds with a strong stream, from one end to the other
    for (const [half, pts] of sounds || []) for (let k = 0; k < n; k++) if (off[k] !== 255 && !narrow[k] && distTo(pts, (k % nx + 0.5) * size, ((k / nx | 0) + 0.5) * size) < half) narrow[k] = 1;
    return { nx, ny, off, room, narrow, width, slot: new Int32Array(n).fill(-1) };
  }
  // what a stretch costs extra at each distance from the shallows
  function crowd(room, cell) { const want = room > 0 ? Math.ceil(room / cell * 3) + 3 : 0, p = new Float64Array(256); for (let r = 0; r < Math.min(255, want); r++) p[r] = CROWD * (1 + (want - r) / want); return p; }

  // what one turn at a place counts extra in the choice of route (hours), on top of the time it takes
  function fuss(g, o, x, y) { if (!o.zigzag) return 0; const F = g.fine, s = FINE * g.cell, w = F.width[(y / s | 0) * F.nx + (x / s | 0)], f = w < TIGHT ? 1 : w > ROOMY ? 0 : (ROOMY - w) / (ROOMY - TIGHT); return o.zigzag * (OPEN + (1 - OPEN) * f); }
  // the same for starting and stopping the engine: short spells of it are as tiresome as short tacks
  const bother = (g, o, a, b, p) => a === b ? 0 : a === 2 || b === 2 ? o.loud && hushed(o.loud, p[0], p[1], p[0], p[1], rim(g)) ? 0 : o.zigzag || 0 : fuss(g, o, p[0], p[1]);      // free where the person has asked for it

  /* opt: minClass 2 = at least 5 m, 3 = at least 10 m; keepOff in metres; bars = closed bridges [x0,y0,x1,y1] in metres;
   *      fairways = [half width, [[x,y],...]] where fairwayKeepOff is enough; sounds = the same, where the stream is strong and the engine may help;
   *      shut = circles [x, y, radius] to stay out of: the route may touch their edge; pins = places [x, y] that must be one of the points */
  function buildGraph(chart, opt) {
    const { w, h, cell } = chart, S = opt.spacing || 12, HB = 256;
    const thirds = m => Math.ceil(m / cell * 3) + 3;                  // one cell extra: the margin counts from the edge of the shallow cell to any point in this one
    const clr = clearance(chart.depth, w, h, opt.minClass, (opt.bars || []).map(b => b.map(v => v / cell)), (opt.shut || []).map(([x, y, r]) => [x / cell, y / cell, r / cell - thirds(opt.keepOff) / 3 + 0.5]));
    const need = thirds(opt.keepOff), real = clr.slice();            // real: true clearance, so points in narrow sounds end up mid-channel
    if (opt.fairways) openFairways(clr, w, h, cell, opt.fairways, need, thirds(opt.fairwayKeepOff));
    const nx = Math.floor(w / S), ny = Math.floor(h / S), at = new Int32Array(nx * ny).fill(-1);
    const X = [], Y = [], mid = (S - 1) / 2;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let best = -1e9, bx = 0, by = 0;
      for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
        const v = clr[(j * S + b) * w + i * S + a];
        if (v < need) continue;
        const s = Math.min(real[(j * S + b) * w + i * S + a], 30) * 5 - (a - mid) * (a - mid) - (b - mid) * (b - mid);
        if (s > best) { best = s; bx = i * S + a; by = j * S + b; }
      }
      if (best > -1e9) { at[j * nx + i] = X.length; X.push((bx + 0.5) * cell); Y.push((by + 0.5) * cell); }
    }
    for (const [x, y] of opt.pins || []) { const i = x / cell | 0, j = y / cell | 0, a = i >= 0 && j >= 0 && i < nx * S && j < ny * S ? at[(j / S | 0) * nx + (i / S | 0)] : -1; if (a >= 0 && clr[j * w + i] >= need) { X[a] = x; Y[a] = y; } }
    const n = X.length, fine = finePoints(clr, real, w, h, cell, need, opt.sounds);
    const g = { scale: Math.max(1, cell / 25), fine, room: new Uint8Array(n), narrow: new Uint8Array(n), width: new Uint16Array(n), w, h, cell, S, nx, ny, at, n, need, clr, X: Float32Array.from(X), Y: Float32Array.from(Y),
      gi: new Int16Array(n), gj: new Int16Array(n), fwd: new Uint32Array(n), bwd: new Uint32Array(n) };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = at[j * nx + i]; if (a < 0) continue;
      g.gi[a] = i; g.gj[a] = j; g.room[a] = real[(Y[a] / cell | 0) * w + (X[a] / cell | 0)]; { const q = (Y[a] / cell / FINE | 0) * fine.nx + (X[a] / cell / FINE | 0); g.narrow[a] = fine.narrow[q]; g.width[a] = fine.width[q]; }
      for (let m = 0; m < MOVES.length; m++) {
        const I = i + MOVES[m][0], J = j + MOVES[m][1];
        if (I >= nx || J < 0 || J >= ny) continue;
        const b = at[J * nx + I];
        if (b >= 0 && clearLine(g, g.X[a], g.Y[a], g.X[b], g.Y[b])) { g.fwd[a] |= 1 << m; g.bwd[b] |= 1 << m; }
      }
    }
    // keep only the largest connected piece of water
    const comp = new Int32Array(n).fill(-1), sizes = [], q = new Int32Array(n);
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      let a = 0, b = 0; q[b++] = s; comp[s] = sizes.length;
      while (a < b) {
        const u = q[a++];
        eachNeighbour(g, u, v => { if (comp[v] < 0) { comp[v] = sizes.length; q[b++] = v; } });
      }
      sizes.push(b);
    }
    g.main = sizes.reduce((m, v, i) => v > sizes[m] ? i : m, 0); g.comp = comp; g.sizes = sizes; g.mainSize = sizes[g.main];
    return g;
  }

  function eachNeighbour(g, a, f) {
    const i = g.gi[a], j = g.gj[a];
    for (let m = 0; m < 24; m++) {
      if (g.fwd[a] >>> m & 1) f(g.at[(j + MOVES[m][1]) * g.nx + i + MOVES[m][0]]);
      if (g.bwd[a] >>> m & 1) f(g.at[(j - MOVES[m][1]) * g.nx + i - MOVES[m][0]]);
    }
  }

  function nearestNode(g, x, y, piece = g.main) {
    let best = -1, bd = Infinity;
    for (let a = 0; a < g.n; a++) {
      if (g.comp[a] !== piece) continue;
      const d = (g.X[a] - x) ** 2 + (g.Y[a] - y) ** 2;
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  /* The same network with some of its points moved to exact places: the points that the person wants to pass. Gives [network, a point for each place].
   * A place too near the shallows or the land is moved to the nearest spot where the route may go. kept: points that must stay as they are. */
  function pinned(g, places, piece = g.main, kept = []) {
    const X = g.X.slice(), Y = g.Y.slice(), fwd = g.fwd.slice(), bwd = g.bwd.slice(), room = g.room.slice(), narrow = g.narrow.slice(), width = g.width.slice(), out = { ...g, X, Y, fwd, bwd, room, narrow, width }, taken = new Set(kept);
    const beside = (x, y) => { let best = -1, bd = Infinity; for (let a = 0; a < g.n; a++) { if (g.comp[a] !== piece || taken.has(a)) continue; const d = (X[a] - x) ** 2 + (Y[a] - y) ** 2; if (d < bd) { bd = d; best = a; } } return best; };
    const block = (i, j) => { const I = Math.floor(i / g.S), J = Math.floor(j / g.S), a = i >= 0 && j >= 0 && I < g.nx && J < g.ny && g.clr[j * g.w + i] >= g.need ? g.at[J * g.nx + I] : -1; return a >= 0 && !taken.has(a) && g.comp[a] === piece ? a : -1; };
    // the nearest square where the route may go, looking in wider and wider rings
    const spot = (x, y) => { const p = x / g.cell, q = y / g.cell, i = Math.floor(p), j = Math.floor(q); if (block(i, j) >= 0) return [x, y]; let best = null, bd = Infinity; for (let r = 1; r < 160 && (r - 1) ** 2 < bd; r++) for (let k = -r; k <= r; k++) for (const [u, v] of [[i + k, j - r], [i + k, j + r], [i - r, j + k], [i + r, j + k]]) { const d = (u + 0.5 - p) ** 2 + (v + 0.5 - q) ** 2; if (d < bd && block(u, v) >= 0) { bd = d; best = [(u + 0.5) * g.cell, (v + 0.5) * g.cell]; } } return best; };
    return [out, places.map(place => {
      const [x, y] = spot(...place) || place, i = Math.floor(x / g.cell), j = Math.floor(y / g.cell), I = Math.floor(i / g.S), J = Math.floor(j / g.S), a = block(i, j); let ok = a >= 0;
      if (ok) {
        const near = []; for (let m = 0; m < MOVES.length; m++) for (const s of [1, -1]) { const u = I + s * MOVES[m][0], v = J + s * MOVES[m][1], b = u >= 0 && v >= 0 && u < g.nx && v < g.ny ? g.at[v * g.nx + u] : -1; if (b >= 0) near.push([m, s, b, clearLine(g, x, y, X[b], Y[b])]); }
        ok = near.some(z => z[3]); if (ok) {
          X[a] = x; Y[a] = y; for (const [m, s, b, free] of near) { const [mine, other] = s > 0 ? [fwd, bwd] : [bwd, fwd], bit = 1 << m; if (free) { mine[a] |= bit; other[b] |= bit; } else { mine[a] &= ~bit; other[b] &= ~bit; } }
          const q = (y / g.cell / FINE | 0) * g.fine.nx + (x / g.cell / FINE | 0); room[a] = g.fine.room[q]; narrow[a] = g.fine.narrow[q]; width[a] = g.fine.width[q];
        }
      }
      const b = ok ? a : beside(...place); taken.add(b); return b;
    })];
  }

  // The piece of water that two places share. It need not be the largest one: a lake, or a sea with a closed strait
  function sharedWater(g, from, to) {
    const d = [from, to].map(([x, y]) => { const q = new Float64Array(g.sizes.length).fill(Infinity); for (let a = 0; a < g.n; a++) { const z = (g.X[a] - x) ** 2 + (g.Y[a] - y) ** 2, c = g.comp[a]; if (z < q[c]) q[c] = z; } return q; });
    let best = g.main, bd = Infinity; g.sizes.forEach((n, c) => { const z = Math.sqrt(d[0][c]) + Math.sqrt(d[1][c]) + (n < 12 ? 1e7 : 0); if (z < bd) { bd = z; best = c; } }); return best;
  }
  // Circles where the engine stays off, or must run: [[x, y, radius], ...]. Does the line from one point to another touch one, or come nearer than "more"?
  function hushed(list, xa, ya, xb, yb, more = 0) {
    for (const [x, y, z] of list) { const r = z + more; const ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey, f = l ? Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / l)) : 0; if ((xa + f * ex - x) ** 2 + (ya + f * ey - y) ** 2 < r * r) return true; } return false;
  }
  const hush = (g, list) => { const m = new Uint8Array(g.n); for (const [x, y, r] of list) for (let a = 0; a < g.n; a++) if ((g.X[a] - x) ** 2 + (g.Y[a] - y) ** 2 < r * r) m[a] = 1; return m; };

  /* ---------- wind and current ---------- */

  // A field: { nx, ny, step (m), x0, y0, hours: how many, u, v (or s) }. rate: how many of them in one hour, left out when they are an hour apart.
  let su = 0, sv = 0;                   // result of the last sample()
  function sample(f, x, y, t) {
    const T = f.hours;
    let fx = (x - f.x0) / f.step, fy = (y - f.y0) / f.step;
    fx = fx < 0 ? 0 : fx > f.nx - 1.000001 ? f.nx - 1.000001 : fx;
    fy = fy < 0 ? 0 : fy > f.ny - 1.000001 ? f.ny - 1.000001 : fy; if (f.rate) t *= f.rate;
    t = t < 0 ? 0 : t > T - 1.000001 ? T - 1.000001 : t;
    const i = fx | 0, j = fy | 0, k = t | 0, a = fx - i, b = fy - j, c = t - k;
    const p = (j * f.nx + i) * T + k, q = p + T, r = p + f.nx * T, s = r + T;
    const w00 = (1 - a) * (1 - b), w10 = a * (1 - b), w01 = (1 - a) * b, w11 = a * b, u = f.u, v = f.v;
    su = (1 - c) * (w00 * u[p] + w10 * u[q] + w01 * u[r] + w11 * u[s])
       + c * (w00 * u[p + 1] + w10 * u[q + 1] + w01 * u[r + 1] + w11 * u[s + 1]);
    sv = (1 - c) * (w00 * v[p] + w10 * v[q] + w01 * v[r] + w11 * v[s])
       + c * (w00 * v[p + 1] + w10 * v[q + 1] + w01 * v[r + 1] + w11 * v[s + 1]);
  }
  // the same for a field with one number per point: gusts, waves
  function scalar(f, x, y, t) {
    const T = f.hours, s = f.s; let fx = (x - f.x0) / f.step, fy = (y - f.y0) / f.step; fx = fx < 0 ? 0 : fx > f.nx - 1.000001 ? f.nx - 1.000001 : fx; fy = fy < 0 ? 0 : fy > f.ny - 1.000001 ? f.ny - 1.000001 : fy; if (f.rate) t *= f.rate; t = t < 0 ? 0 : t > T - 1.000001 ? T - 1.000001 : t;
    const i = fx | 0, j = fy | 0, k = t | 0, a = fx - i, b = fy - j, c = t - k, p = (j * f.nx + i) * T + k, q = p + f.nx * T;
    return (1 - b) * ((1 - a) * ((1 - c) * s[p] + c * s[p + 1]) + a * ((1 - c) * s[p + T] + c * s[p + T + 1])) + b * ((1 - a) * ((1 - c) * s[q] + c * s[q + 1]) + a * ((1 - c) * s[q + T] + c * s[q + T + 1]));
  }
  // read a field from outside the engine: knots towards east and north
  function read(f, x, y, t) { sample(f, x, y, t); return [su, sv]; }

  // packed file data (whole-number hourly differences) to knots
  function unpackField(o, ints, hours) {
    const n = o.nx * o.ny * hours, u = new Float32Array(n), v = new Float32Array(n), s = o.scale * KN;
    for (let p = 0; p < n; p += hours) {
      let a = 0, b = 0;
      for (let t = 0; t < hours; t++) { a += ints[p + t]; b += ints[n + p + t]; u[p + t] = a * s; v[p + t] = b * s; }
    }
    return { nx: o.nx, ny: o.ny, step: o.step, x0: o.x0, y0: o.y0, hours, u, v };
  }

  // gust (kn) and wave (m) may be left out; they share one grid
  function makeWeather(wind, current, gust, wave) {
    let m = 0;
    for (let i = 0; i < current.u.length; i++) m = Math.max(m, current.u[i] * current.u[i] + current.v[i] * current.v[i]);
    const still = { nx: 2, ny: 2, step: 1e7, x0: 0, y0: 0, hours: current.hours, u: new Float32Array(4 * current.hours), v: new Float32Array(4 * current.hours) };
    return { wind, current, still, hours: wind.hours, maxCurrent: Math.sqrt(m), gust: gust || null, wave: wave || null, strain: new Map() };
  }
  // Gusts and waves above the limits o.gust (kn) and o.wave (m), as the extra share a stretch counts there. null when nothing is above.
  function strainOf(wx, o) {
    const a = wx.gust && o.gust || 0, b = wx.wave && o.wave || 0, key = a + ' ' + b; if (!a && !b) return null; if (wx.strain.has(key)) return wx.strain.get(key);
    const f = wx.gust || wx.wave, s = new Float32Array(f.s.length), g = a ? wx.gust.s : null, w = b ? wx.wave.s : null; let any = false;
    for (let i = 0; i < s.length; i++) { const q = Math.max(g ? (g[i] - a) * GUSTY : 0, w ? (w[i] - b) * ROUGH : 0); if (q > 0) { s[i] = q; any = true; } }
    if (wx.strain.size > 3) wx.strain.clear(); const r = any ? { ...f, s } : null; wx.strain.set(key, r); return r;
  }

  /* ---------- boat ---------- */

  /* Polar file as text. Understands the usual layouts, with ; , tab or spaces between the numbers:
   *   a table with wind speeds along the top and wind angles down the side, or the other way round,
   *   a list with one reading per line: wind speed, wind angle, boat speed (in any order, best with headings),
   *   one line per wind speed followed by pairs of angle and boat speed (Expedition),
   *   and ORC tables with extra rows for beat and run. Gaps are filled from the readings beside them. */
  function parsePolar(text) {
    const lines = text.replace(/\uFEFF/g, '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^[#!]/.test(s));
    if (lines.length < 3) throw new Error('The file has too few rows.');
    const all = lines.join('\n'), sep = all.includes(';') ? /;/ : all.includes('\t') ? /\t/ : lines.every(l => l.includes(',')) && !/\d,\d+\s+\d/.test(lines[1]) ? /,/ : /\s+/;
    const num = s => { s = (s || '').replace(/["°]|kts?$|kn$|knots?$/gi, '').trim(); return s === '' || /[^\d.,+-]/.test(s) ? NaN : +(sep.source === ',' ? s : s.replace(',', '.')); };
    const rows = lines.map(l => l.split(sep).map(c => c.trim())), nums = rows.map(r => r.map(num)), count = r => r.filter(Number.isFinite).length, body = nums.filter(r => count(r) > 1), wide = Math.max(...rows.map(r => r.length));
    let tws, twa, v; const most = a => Math.max(...a.filter(Number.isFinite), -1), col = k => body.map(r => r[k]);
    if (wide === 3 && body.length > 8 && body.every(r => count(r) === 3)) {                                    // one reading per line
      const head = rows[0].map(s => s.toLowerCase()), find = re => head.findIndex(h => re.test(h)), kinds = [0, 1, 2].map(k => new Set(col(k)).size); let a = find(/twa|angle|vinkel/), w = find(/tws|wind ?sp|vind/), b = find(/bsp|stw|boat|speed|fart/); if (a < 0) a = [0, 1, 2].reduce((p, k) => most(col(k)) > most(col(p)) ? k : p); if (w < 0 || w === a) w = [0, 1, 2].filter(k => k !== a).reduce((p, k) => kinds[k] < kinds[p] ? k : p); b = 3 - a - w;
      const up = l => [...new Set(l)].sort((p, q) => p - q); tws = up(col(w)); twa = up(col(a)); v = twa.map(() => tws.map(() => NaN)); for (const r of body) v[twa.indexOf(r[a])][tws.indexOf(r[w])] = r[b];
    } else if (wide > 5 && body.length > 1 && body.every(r => count(r) > 4 && count(r) % 2 && r.slice(1).every((x, k, q) => k % 2 || k < 2 || !Number.isFinite(x) || x >= q[k - 2])) && most(body.map(r => r[count(r) - 2])) > 90 && most(col(0)) <= 70) {   // wind speed, then pairs
      tws = col(0); twa = [...new Set(body.flatMap(r => r.slice(1).filter((x, k) => k % 2 === 0 && Number.isFinite(x))))].sort((p, q) => p - q); v = twa.map(a => body.map(r => { const k = r.findIndex((x, i) => i % 2 && x === a); return k < 0 ? NaN : r[k + 1]; }));
    } else {
      const top = nums.findIndex(r => count(r.slice(1)) > 0 && count(r) >= Math.min(2, wide - 1)); if (top < 0) throw new Error('No table of numbers was found.'); const keep = nums[top].map((x, k) => k && Number.isFinite(x) ? k : 0).filter(Boolean); tws = keep.map(k => nums[top][k]); const rest = rows.slice(top + 1).map((r, i) => [r[0], nums[top + 1 + i]]), named = re => { const r = rest.find(q => re.test(q[0])); return r ? keep.map(k => r[1][k]) : null; };
      const table = rest.filter(q => Number.isFinite(q[1][0])); twa = table.map(q => q[1][0]); v = table.map(q => keep.map(k => q[1][k]));
      if (most(tws) > 60 && most(twa) <= 60) { [tws, twa, v] = [twa, tws, tws.map((_, k) => v.map(r => r[k]))]; }                        // angles along the top
      const ba = named(/beat ?ang|opt.*beat/i), bv = named(/beat ?vmg/i), ga = named(/gybe ?ang|run ?ang|opt.*run/i), rv = named(/run ?vmg/i);                      // ORC: best angles and speed made good
      for (const [an, vm] of [[ba, bv], [ga, rv]]) if (an && vm) an.forEach((x, k) => { const q = Math.round(x), s = Math.abs(vm[k] / Math.cos(x * RAD)); if (!Number.isFinite(q + s) || q > 180) return; let i = twa.indexOf(q); if (i < 0) { i = twa.findIndex(z => z > q); if (i < 0) i = twa.length; twa.splice(i, 0, q); v.splice(i, 0, tws.map(() => NaN)); } v[i][k] = s; });
    }
    if (!tws.length || !twa.length || twa.some(a => !(a >= 0 && a <= 180))) throw new Error('Wind angles from 0 to 180 are needed down the side, and wind speeds along the top.');
    if (v.flat().some(x => x < 0 || x >= 60)) throw new Error('Some boat speeds are below 0 or above 60 knots.');
    let order = twa.map((_, i) => i).sort((p, q) => twa[p] - twa[q]); twa = order.map(i => twa[i]); v = order.map(i => v[i]); order = tws.map((_, i) => i).filter(k => v.filter(r => Number.isFinite(r[k])).length > 2).sort((p, q) => tws[p] - tws[q]); tws = order.map(k => tws[k]); v = v.map(r => order.map(k => r[k]));
    if (!tws.length || twa.length < 3) throw new Error('Too few boat speeds were found.');
    if (tws.some((s, i) => i && s <= tws[i - 1]) || twa.some((s, i) => i && s <= twa[i - 1])) throw new Error('The same wind speed or angle appears twice.');
    if (twa[twa.length - 1] < 120) throw new Error('The angles must reach at least 120 degrees.');
    tws.forEach((_, k) => { const got = twa.map((_, i) => i).filter(i => Number.isFinite(v[i][k])); twa.forEach((a, i) => { if (Number.isFinite(v[i][k])) return; const lo = got.filter(g => g < i).pop(), hi = got.find(g => g > i); v[i][k] = lo === undefined ? v[hi][k] * Math.max(0, 1 - (twa[hi] - a) / 10) : hi === undefined ? v[lo][k] : v[lo][k] + (v[hi][k] - v[lo][k]) * (a - twa[lo]) / (twa[hi] - twa[lo]); }); });
    return { tws, twa, v };
  }

  function makePolar(p, percent, tack = TACK_H) {
    const tab = new Float32Array(101 * 182), k = percent / 100;   // wind 0-50 kn in half knots, angle 0-181
    const at = (xs, x) => { let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++; return i; };
    let max = 0;
    for (let s = 0; s <= 100; s++) for (let a = 0; a <= 181; a++) {
      const w = Math.min(s / 2, p.tws[p.tws.length - 1]), ang = Math.min(a, 180);
      const col = r => {
        if (w <= p.tws[0]) return p.v[r][0] * (p.tws[0] ? w / p.tws[0] : 1);
        const i = at(p.tws, w); return p.v[r][i] + (p.v[r][i + 1] - p.v[r][i]) * (w - p.tws[i]) / (p.tws[i + 1] - p.tws[i]);
      };
      let v;
      if (ang < p.twa[0]) v = col(0) * Math.max(0, 1 - (p.twa[0] - ang) / 8);
      else if (ang >= p.twa[p.twa.length - 1]) v = col(p.twa.length - 1);
      else { const i = at(p.twa, ang); v = col(i) + (col(i + 1) - col(i)) * (ang - p.twa[i]) / (p.twa[i + 1] - p.twa[i]); }
      tab[s * 182 + a] = v * k; if (v * k > max) max = v * k;
    }
    // Too close to the wind to hold the course: tack instead. beat = the angle below which that is faster.
    // upa = the angle that gains most to windward, upv = the speed there.
    // The first search only estimates this: SHORT is the share of the best progress to windward that tacking leaves. The second one sails every tack, from the plain table "raw".
    const SHORT = 0.944 - EASY * tack, raw = tab.slice(); for (let s = 0, row = 0; s <= 100; s++, row += 182) for (let a = 40; a <= 181; a++) if (raw[row + a] < DRIFT) raw[row + a] = DRIFT;
    const beat = new Uint8Array(101), upa = new Uint8Array(101).fill(45), upv = new Float32Array(101);
    for (let s = 0, row = 0; s <= 100; s++, row += 182) {
      let up = 0; for (let a = 0; a <= 90; a++) { const z = tab[row + a] * Math.cos(a * RAD); if (z > up) { up = z; upa[s] = a; upv[s] = tab[row + a]; } }
      for (let a = 0; a < 90; a++) { const z = SHORT * up / Math.cos(a * RAD); if (tab[row + a] >= z) { beat[s] = a; break; } tab[row + a] = z; }
      for (let a = 0; a <= 181; a++) if (tab[row + a] < DRIFT) tab[row + a] = DRIFT;
    }
    // A leg may be sailed a little closer to the wind than the best angle, to clear a point without another tack, but nobody holds a boat there for
    // long: the speed fades from 4 degrees inside the best angle to nothing at 8.
    for (let s = 0, row = 0; s <= 100; s++, row += 182) for (let a = 0; a < upa[s] - PINCH; a++) raw[row + a] *= Math.max(0, 1 - (upa[s] - PINCH - a) / PINCH);
    const low = new Float32Array(101); for (let s = 0; s <= 100; s++) low[s] = tab.subarray(s * 182, s * 182 + 181).reduce((m, v) => Math.min(m, v), 99);      // the least the sails give at this wind, whichever way she goes
    return { tab, raw, max, beat, upa, upv, low };
  }

  /* Everything about following one course over the ground at one place and time. mode: 0 = wind from port, 1 = wind from starboard, 2 = engine.
   * False if the boat cannot hold the course on that tack. With "anyway" she then makes the best of it, at a lower speed along the line. */
  const now = { sog: 0, stw: 0, tws: 0, twd: 0, twa: 0, along: 0, cur: 0, head: 0 };
  function step(wx, pol, cur, x, y, t, course, mode, engine, anyway) {
    sample(wx.wind, x, y, t); const wu = su, wv = sv;
    sample(cur, x, y, t); const cu = su, cv = sv;
    const ru = wu - cu, rv = wv - cv, w = Math.sqrt(ru * ru + rv * rv);     // the sails feel wind relative to the water
    const from = Math.atan2(-ru, -rv) * DEG, s = Math.sin(course * RAD), c = Math.cos(course * RAD), along = cu * s + cv * c, across = cu * c - cv * s;
    now.tws = Math.sqrt(wu * wu + wv * wv); now.twd = (Math.atan2(-wu, -wv) * DEG + 360) % 360; now.along = along; now.cur = Math.sqrt(cu * cu + cv * cv);
    if (mode === 2) {
      engine = drive(pol.ship, engine, wu, wv, cu, cv, s, c, pol.ship && wx.wave ? scalar(wx.wave, x, y, t) : 0); const z = -across / engine, crab = Math.asin(Math.max(-0.95, Math.min(0.95, z))); now.stw = engine; now.sog = engine * Math.cos(crab) + along; now.head = (course + crab * DEG + 360) % 360; now.twa = Math.abs(wrap(from - now.head));
      if (pol.ship && w > 1) { const q = wrap(from - now.head); now.head = (now.head + Math.sign(q) * pol.ship.askew(engine, w, Math.abs(q))[1] * DEG + 360) % 360; now.twa = Math.abs(wrap(from - now.head)); }      // a side wind pushes a ship to leeward, so she points a little into it
      if (Math.abs(z) < 0.95 && now.sog >= 0.3) return true; if (anyway) now.sog = 0.3; return false;
    }
    const fs = Math.min(w * 2, 99.99), i = fs | 0, f = fs - i, row = i * 182, tab = pol.raw, sign = mode ? 1 : -1; let last = 1e9, crab = 0, v = 0;
    for (let it = 0; it < 8; it++) {
      let r = sign * wrap(from - course - crab); if (r < -165) r = -r; else if (r < 0) break;             // a few degrees by the lee is still the same tack
      const a = r | 0, q = r - a, p = row + a; v = (1 - f) * ((1 - q) * tab[p] + q * tab[p + 1]) + f * ((1 - q) * tab[p + 182] + q * tab[p + 183]);
      const z = -across / v; if (!(z > -0.77 && z < 0.77)) break; crab = Math.asin(z) * DEG;
      if (Math.abs(crab - last) < 0.3) { now.stw = v; now.twa = r; now.sog = v * Math.cos(crab * RAD) + along; now.head = (course + crab + 360) % 360; if (now.sog >= 0.3) return true; break; }
      last = crab;
    }
    if (anyway) {
      const u = pol.upa[i], r = Math.abs(wrap(from - course)), up = pol.upv[i] * Math.cos(u * RAD), a = Math.min(180, Math.round(r));
      now.stw = r < u ? pol.upv[i] : tab[row + a]; now.twa = Math.max(r, u); now.head = r < u ? (from - sign * u + 360) % 360 : course; now.sog = Math.max(0.3, (r < u ? 0.8 * up / Math.cos(r * RAD) : tab[row + a] * 0.95) + along);
    }
    return false;
  }

  /* ---------- search ---------- */

  let hk = new Float64Array(1 << 18), hv = new Int32Array(1 << 18), hn = 0;
  function push(k, v) {
    if (hn === hk.length) {
      const a = new Float64Array(hn * 2), b = new Int32Array(hn * 2); a.set(hk); b.set(hv); hk = a; hv = b;
    }
    let i = hn++;
    while (i) { const p = i - 1 >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  }
  function pop() {
    const v = hv[0], k = hk[--hn], u = hv[hn];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= hn) break;
      if (c + 1 < hn && hk[c + 1] < hk[c]) c++;
      if (hk[c] >= k) break;
      hk[i] = hk[c]; hv[i] = hv[c]; i = c;
    }
    hk[i] = k; hv[i] = u;
    return v;
  }

  /* The first search, on the 300 m points.
   * o: { from, to (nodes), t0, back: true to run from the finish backwards, stretch: keep going until this many times the best time,
   *      mask: allowed nodes, limit: strongest wind wanted (kn), still: ignore the current, tack: hours lost in a tack or gybe,
   *      room: metres to keep from the shallows where there is space, engine: speed under engine (kn, 0 = never). It may help in narrow water, and in open
   *      water where sailing gives less than "least" knots towards the goal, tacks included (0 = not there),
   *      goals: with stretch, stop when all of these nodes are reached, hush: nodes where the engine stays off (see hush()), roar: nodes where it must run,
   *      only: under engine all the way,
   *      price: how much dearer the water at each node is made, to be led another way,
   *      rest, most: leave out nodes where the cost so far plus rest (cost of the other half) is above most }
   * T holds hours sailed. C is what the search minimises: the same hours, but counted more heavily where the wind is above the limit or the shallows are near. */
  function search(g, wx, pol, o) {
    const n2 = g.n * 2, T = new Float64Array(n2).fill(Infinity), C = new Float64Array(n2).fill(Infinity), par = new Int32Array(n2).fill(-1), done = new Uint8Array(n2);
    const order = o.stretch ? new Int32Array(n2) : null; let on = 0;
    const cur = o.still ? wx.still : wx.current, back = !!o.back, limit = o.limit || 1e9, mask = o.mask, rest = o.rest, most = o.most;
    const tack = o.tack === undefined ? TACK_H : o.tack, engine = o.engine || 0, extra = crowd(o.room, g.cell), { room, narrow } = g, price = o.price, hard = strainOf(wx, o), { width } = g, each = o.zigzag || 0, least = o.least || 0, goals = o.goals && new Set(o.goals), still = o.hush, roar = engine ? o.roar : null, only = !!o.only && engine > 0;
    const src = back ? o.to : o.from, dst = back ? o.from : o.to, tab = pol.tab, { X, Y, at, nx, gi, gj, fwd, bwd } = g;
    const guide = o.stretch ? 0 : 1 / (NM * ((only || roar ? highest(pol, engine) : pol.max) + (o.still ? 0 : wx.maxCurrent) + 0.01)), dx = X[dst], dy = Y[dst];
    hn = 0; T[src * 2] = T[src * 2 + 1] = C[src * 2] = C[src * 2 + 1] = 0; push(0, src * 2); push(0, src * 2 + 1);
    let end = -1, stop = Infinity;
    while (hn) {
      const s = pop(); if (done[s]) continue;
      const tt = T[s], cc = C[s]; if (cc > stop) break;
      done[s] = 1; if (order) order[on++] = s;
      const a = s >> 1, k = s & 1;
      if (a === dst && end < 0) { end = s; if (!order) break; stop = cc * o.stretch; }
      if (goals && goals.delete(a) && !goals.size) break;
      const x = X[a], y = Y[a], clock = back ? o.t0 - tt : o.t0 + tt;
      sample(wx.wind, x, y, clock); const wu = su, wv = sv;
      const w = Math.sqrt(wu * wu + wv * wv); let heavy = w > limit ? 1 + (w - limit) * WINDY : 1; if (hard) { const q = 1 + scalar(hard, x, y, clock); if (q > heavy) heavy = q; }
      sample(cur, x, y, clock); const cu = su, cv = sv;
      const ru = wu - cu, rv = wv - cv, fs = Math.min(Math.sqrt(ru * ru + rv * rv) * 2, 99.99), si = fs | 0, f = fs - si, row = si * 182, beat = pol.beat[si];
      const from = Math.atan2(-ru, -rv) * DEG, i = gi[a], j = gj[a], f1 = width[a] < TIGHT ? 1 : width[a] > ROOMY ? 0 : (ROOMY - width[a]) / (ROOMY - TIGHT), once = each * (OPEN + (1 - OPEN) * f1);
      const often = boards(width[a]), slow = 1 + (often - EASY) * tack, fussy = often * once, ship = pol.ship, high = ship && wx.wave ? scalar(wx.wave, x, y, clock) : 0;
      for (let dir = 0; dir < 2; dir++) {
        let bits = dir ? bwd[a] : fwd[a];
        while (bits) {
          const m = 31 - Math.clz32(bits); bits &= ~(1 << m);
          const mx = dir ? -MOVES[m][0] : MOVES[m][0], my = dir ? -MOVES[m][1] : MOVES[m][1], b = at[(j + my) * nx + i + mx];
          if (done[b * 2] && done[b * 2 + 1] || mask && !mask[b]) continue;
          let ex = X[b] - x, ey = y - Y[b];                    // east, north
          if (back) { ex = -ex; ey = -ey; }
          const L = Math.sqrt(ex * ex + ey * ey), sn = ex / L, cs = ey / L;
          const along = cu * sn + cv * cs, across = cu * cs - cv * sn;
          let rel = from - Math.atan2(ex, ey) * DEG, crab = 0, v = 0, side = 1, z = 0, r = 0;
          for (let it = 0; it < 2; it++) {
            r = rel - crab; if (r > 180) r -= 360; else if (r < -180) r += 360;
            side = 1; if (r < 0) { side = 0; r = -r; }
            const q0 = r | 0, q = r - q0, p = row + q0;
            v = (1 - f) * ((1 - q) * tab[p] + q * tab[p + 1]) + f * ((1 - q) * tab[p + 182] + q * tab[p + 183]);
            z = -across / v; if (z <= -1 || z >= 1) { v = 0; break; }
            crab = (z + z * z * z / 6) * DEG;
          }
          if (r < beat) side = k;
          let sog = v ? v * Math.sqrt(1 - z * z) + along : 0, motor = 0;                  // motor: the speed that the engine counts for
          if (engine && !(still && (still[a] || still[b]))) {                           // in narrow water where it pays, in open water where the sails give too little
            const tight = narrow[a] && narrow[b], sails = r < beat ? sog / slow : sog; if (only || roar && roar[a] && roar[b]) {      // it must run here. In a circle that neither draws the route in nor pushes it away: it counts as fast as the sails would be
              const en = drive(ship, engine, wu, wv, cu, cv, sn, cs, high), q = -across / en; sog = q > -1 && q < 1 ? en * Math.sqrt(1 - q * q) + along : 0; if (sog < 0.3) continue; motor = only ? sog : Math.max(sog, sails); side = k;
            } else if (tight || least && sails < least) { const en = thrust(engine, -(wu * sn + wv * cs)), q = -across / en; if (q > -1 && q < 1) { const e = en * Math.sqrt(1 - q * q) + along; if (e > (tight ? r < beat ? sog / (slow + fussy) : sog : sails * HELPS)) { sog = e; motor = tight ? e : Math.min(e, least); side = k; } } }
          }
          if (sog < 0.3) continue;
          const beating = r < beat && side === k && !motor, dt = L / (NM * sog) * (beating ? slow : 1) + (side !== k ? tack : 0), nc = cc + (side !== k ? once : beating ? dt * fussy : 0) + (motor ? L / (NM * motor) : dt) * heavy * (1 + (extra[room[a]] + extra[room[b]]) / 2) * (price ? (price[a] + price[b]) / 2 : 1), ns = b * 2 + side;
          if (nc < C[ns] && !(rest && nc + Math.min(rest[b * 2], rest[b * 2 + 1]) > most)) {
            C[ns] = nc; T[ns] = tt + dt; par[ns] = s;
            push(guide ? nc + Math.hypot(X[b] - dx, Y[b] - dy) * guide : nc, ns);
          }
        }
      }
    }
    return { T, C, par, end, hours: end < 0 ? Infinity : T[end], cost: end < 0 ? Infinity : C[end], order, count: on };
  }

  function trace(r, s) { const p = []; for (; s >= 0; s = r.par[s]) if (!p.length || p[p.length - 1] !== s >> 1) p.push(s >> 1); return p; }

  /* ---------- second search: every tack counted ---------- */

  const HEADS = [], FAR = 4;                                              // 48 headings, up to 850 m at a time
  for (let dy = -FAR; dy <= FAR; dy++) for (let dx = -FAR; dx <= FAR; dx++) if (gcd(Math.abs(dx), Math.abs(dy)) === 1) HEADS.push([dx, dy]);
  const HX = Int32Array.from(HEADS, q => q[0]), HY = Int32Array.from(HEADS, q => q[1]);
  let bx, by, bq, bh, bT, bC, bP, bD, bl, bk, room9 = 0;                       // working arrays, kept from one call to the next

  // What the sails give along a course, in knots over the ground, tacking included where the course is too close to the wind.
  // rel: where the wind comes from, seen from the course; si, f: wind speed as row and share in the table; slow: how much the tacks cost here
  function underSail(pol, si, f, rel, across, along, slow) {
    const tab = pol.tab, row = si * 182; let crab = 0, v = 0, z = 0, r = 0;
    for (let it = 0; it < 2; it++) { r = Math.abs(wrap(rel - crab)); const i = r | 0, q = r - i, p = row + i; v = (1 - f) * ((1 - q) * tab[p] + q * tab[p + 1]) + f * ((1 - q) * tab[p + 182] + q * tab[p + 183]); z = -across / v; if (z <= -1 || z >= 1) return 0; crab = (z + z * z * z / 6) * DEG; }
    const s = v * Math.sqrt(1 - z * z) + along; return r < pol.beat[si] ? s / slow : s;
  }
  // Where the engine may run: 0 = under sail only, 1 = either (narrow water, and near a harbour), 2 = engine only (in the harbour), 3 = open water: the engine only
  // where the sails give less than o.least knots. In the choice of route it then counts as slow as that, or the route would look for calm water to go faster.
  // o.dock: does the trip start and end in a harbour? o.quiet: circles where it stays off, whatever else would call for it. o.loud: circles where it runs. o.only: it runs all the way.
  // Just outside a circle either is allowed, so that there is room to start or stop it.
  // o.stuck: there is no way under sail because the current is too strong. 1 = the engine may also help where the current runs above 1 knot, 2 = anywhere.
  function fast(f, x, y) {
    if (!f.peak) { f.peak = new Float32Array(f.nx * f.ny); for (let k = 0; k < f.peak.length; k++) { let m = 0; for (let t = 0; t < f.hours; t++) { const u = f.u[k * f.hours + t], v = f.v[k * f.hours + t]; m = Math.max(m, u * u + v * v); } f.peak[k] = Math.sqrt(m); } }
    const c = (v, m) => Math.max(0, Math.min(m - 1, Math.round(v))); return f.peak[c((y - f.y0) / f.step, f.ny) * f.nx + c((x - f.x0) / f.step, f.nx)] > 1;
  }
  const rim = g => Math.max(360, 2.4 * FINE * g.cell);
  function motorWater(g, o, cur) {
    const F = g.fine, size = FINE * g.cell, ring = rim(g), dock = o.dock || [], quiet = o.quiet && o.quiet.length ? o.quiet : null, loud = o.loud && o.loud.length ? o.loud : null, ends = [dock[0] ? o.from : -1, dock[1] ? o.to : -1].filter(a => a >= 0).map(a => [g.X[a], g.Y[a], quiet && quiet.some(([u, v, r]) => Math.hypot(g.X[a] - u, g.Y[a] - v) < r + HARBOUR) ? 1 : 2]);
    return (x, y) => {
      if (!o.engine) return 0; if (quiet) for (const [u, v, r] of quiet) if ((x - u) ** 2 + (y - v) ** 2 < r * r) return 0; let beside = false;
      if (loud || o.only) { const must = quiet && hushed(quiet, x, y, x, y, ring) ? 1 : 2; if (o.only) return must; for (const [u, v, r] of loud) { const d = Math.hypot(x - u, y - v); if (d < r) return must; if (d < r + ring) beside = true; } }
      let k = o.stuck === 2 || o.stuck && fast(cur, x, y) ? 1 : F.narrow[(y / size | 0) * F.nx + (x / size | 0)];
      for (const [u, v, by] of ends) { const d = Math.hypot(x - u, y - v); if (d < 0.6 * HARBOUR) return by; if (d < HARBOUR) k = 1; } return k || (beside ? 1 : o.least ? 3 : 0);
    };
  }

  /* Sails one or more ways through the islands again, in all the water of a lane beside them. A point can be reached with the wind
   * from port (0), from starboard (1) or under engine (2). rest: least cost from each coarse point to the finish, to look in the
   * right direction first. most: give up above this cost. o.start: [x, y, mode] to begin somewhere on the way instead of at the start. */
  function refine(g, wx, pol, ways, lane, o, rest, most) {
    const F = g.fine, nx = F.nx, ny = F.ny, { off, room, slot } = F, size = FINE * g.cell, cur = o.still ? wx.still : wx.current, wind = wx.wind, raw = pol.raw;
    const tack = o.tack === undefined ? TACK_H : o.tack, engine = o.engine || 0, limit = o.limit || 1e9, extra = crowd(o.room, g.cell), top = highest(pol, engine), ship = pol.ship, hard = strainOf(wx, o), quick = 1 / (NM * (top + (o.still ? 0 : wx.maxCurrent) + 0.01));
    let cap = 0; for (let a = 0; a < g.n; a++) if (lane[a]) cap += PER * PER;
    if (cap > room9) { room9 = Math.ceil(cap * 1.3); bx = new Float64Array(room9); by = new Float64Array(room9); bq = new Int32Array(room9); bh = new Float64Array(room9); bT = new Float64Array(room9 * 3); bC = new Float64Array(room9 * 3); bP = new Int32Array(room9 * 3); bD = new Uint8Array(room9 * 3); bl = new Int32Array(room9); bk = new Uint8Array(room9); }
    const Z = new Float64Array(cap), swap = o.zigzag || 0, X = bx, Y = by, Q = bq, H = bh, T = bT, C = bC, par = bP, done = bD, link = bl, K = bk, kind = o.where || motorWater(g, o, cur), least = o.least || 0, quiet = o.quiet && o.quiet.length ? o.quiet : null, loud = engine && o.loud && o.loud.length ? o.loud : null, ring = rim(g); let n = 0;
    for (let a = 0; a < g.n; a++) if (lane[a]) {
      const h = rest ? Math.min(rest[2 * a], rest[2 * a + 1]) * GUIDE : 0; if (h > most) continue;
      for (let v = 0; v < PER; v++) for (let u = 0; u < PER; u++) { const i = g.gi[a] * PER + u, j = g.gj[a] * PER + v, q = j * nx + i; if (i >= nx || j >= ny || off[q] === 255) continue; slot[q] = n; Q[n] = q; X[n] = (i * FINE + off[q] % FINE + 0.5) * g.cell; Y[n] = (j * FINE + (off[q] / FINE | 0) + 0.5) * g.cell; link[n] = 0; H[n++] = h; }
    }
    // the coarse points of each way are kept as they are, and joined as they were: so there always is a way through the narrowest places
    const links = [[]], here = a => slot[(g.Y[a] / size | 0) * nx + (g.X[a] / size | 0)], pin = a => { const b = here(a); if (b >= 0) { X[b] = g.X[a]; Y[b] = g.Y[a]; if (!link[b]) { link[b] = links.length; links.push([]); } } return b; };
    for (const way of ways) for (let k = 0, last = -1; k < way.length; k++) { const b = pin(way[k]); if (b >= 0 && last >= 0 && b !== last) { links[link[last]].push(b); links[link[b]].push(last); } last = b; }
    let from = here(ways[0][0]); const goal = here(ways[0][ways[0].length - 1]), begin = o.start; if (begin) { from = slot[(begin[1] / size | 0) * nx + (begin[0] / size | 0)]; if (from >= 0) { X[from] = begin[0]; Y[from] = begin[1]; } }
    if (from < 0 || goal < 0 || from === goal) { for (let k = 0; k < n; k++) slot[Q[k]] = -1; return null; } for (let a = 0; a < n; a++) { K[a] = kind(X[a], Y[a]); Z[a] = fuss(g, o, X[a], Y[a]); }
    T.fill(Infinity, 0, n * 3); C.fill(Infinity, 0, n * 3); done.fill(0, 0, n * 3); hn = 0; for (let k = 0; k < 3; k++) if (begin ? k === begin[2] : k < 2 ? K[from] !== 2 : K[from]) { T[from * 3 + k] = C[from * 3 + k] = 0; par[from * 3 + k] = -1; push(H[from], from * 3 + k); }
    let end = -1;
    while (hn) {
      const s = pop(); if (done[s]) continue; done[s] = 1;
      const a = s / 3 | 0, k = s - a * 3; if (a === goal) { end = s; break; }
      const cc = C[s], tt = T[s], x = X[a], y = Y[a], clock = o.t0 + tt, q = Q[a], i = q % nx, j = q / nx | 0, ka = K[a], other = k < 2 ? a * 3 + 1 - k : -1;
      if (other >= 0 && done[other] && C[other] + tack + Z[a] <= cc) {              // turning over from the other tack may be cheaper than having come this way
        sample(wind, x, y, clock); const w0 = Math.sqrt(su * su + sv * sv); let heavy = w0 > limit ? 1 + (w0 - limit) * WINDY : 1; if (hard) { const z = 1 + scalar(hard, x, y, clock); if (z > heavy) heavy = z; } if (C[other] + tack * heavy * (1 + extra[room[q]]) + Z[a] <= cc) continue;
      }
      const more = links[link[a]], all = HX.length + more.length;
      for (let m = 0; m < all; m++) {
        let b, tied = false; if (m < HX.length) { const I = i + HX[m], J = j + HY[m]; if (I < 0 || J < 0 || I >= nx || J >= ny) continue; b = slot[J * nx + I]; if (b < 0) continue; } else { b = more[m - HX.length]; tied = true; }
        const bb = b * 3, kb = K[b], near = loud !== null && hushed(loud, x, y, X[b], Y[b], ring), mine = near && hushed(loud, x, y, X[b], Y[b]), power = (ka && kb || tied && (ka === 2 || kb === 2)) && !(quiet && hushed(quiet, x, y, X[b], Y[b])), sails = ka !== 2 && kb !== 2 && !mine; if ((!sails || done[bb] && done[bb + 1]) && (!power || done[bb + 2])) continue;
        const ex = X[b] - x, ey = y - Y[b], L = Math.sqrt(ex * ex + ey * ey), worst = Math.max(sails ? C[bb] : 0, sails ? C[bb + 1] : 0, power ? C[bb + 2] : 0); if (cc + L * quick >= worst) continue;
        const hx = x + ex / 2, hy = y - ey / 2, ht = clock + L / (NM * 11), sn = ex / L, cs = ey / L;
        const mid = room[(hy / size | 0) * nx + (hx / size | 0)], close = 1 + (extra[room[q]] + 2 * extra[mid] + extra[room[Q[b]]]) / 4;
        sample(cur, hx, hy, ht); const cu = su, cv = sv, along = cu * sn + cv * cs, across = cu * cs - cv * sn; if (cc + L / (NM * (top + along + 0.01)) * close >= worst) continue;
        sample(wind, hx, hy, ht); const wu = su, wv = sv, tws = Math.sqrt(wu * wu + wv * wv); let weight = tws > limit ? 1 + (tws - limit) * WINDY : 1; if (hard) { const z = 1 + scalar(hard, hx, hy, ht); if (z > weight) weight = z; } weight *= close;
        const ru = wu - cu, rv = wv - cv, fs = Math.min(Math.sqrt(ru * ru + rv * rv) * 2, 99.99), si = fs | 0, f = fs - si, row = si * 182, rel = (Math.atan2(-ru, -rv) - Math.atan2(ex, ey)) * DEG;
        let crab = 0, last = 1e9, v = 0, z = 0, side = 1, r = 0;
        if (sails) for (let it = 0; ; it++) {
          r = rel - crab; if (r > 180) r -= 360; else if (r < -180) r += 360; side = 1; if (r < 0) { side = 0; r = -r; }
          const q0 = r | 0, e = r - q0, p = row + q0; v = (1 - f) * ((1 - e) * raw[p] + e * raw[p + 1]) + f * ((1 - e) * raw[p + 182] + e * raw[p + 183]);
          z = -across / v; if (!(z > -0.77 && z < 0.77)) { v = 0; break; } crab = (z + z * z * z / 6 + 0.075 * z ** 5) * DEG; if (Math.abs(crab - last) < 0.3) break; if (it > 6) { v = 0; break; } last = crab;
        }
        if (v) {
          if (side !== k && k < 2 && r >= 165) side = k;
          const real = v * Math.sqrt(1 - z * z) + along, sog = o.stuck && real < 0.3 ? 0.3 : real;
          if (sog >= 0.3) { const dt = L / (NM * sog) + (k === 2 ? ENGINE_H : side !== k ? tack : 0), nc = cc + (k === 2 && near ? dt - ENGINE_H : dt) * weight + (k === 2 ? near ? 0 : swap : side !== k ? Z[a] : 0), ns = bb + side; if (nc < C[ns] && !done[ns] && nc + H[b] <= most && clearLine(g, x, y, X[b], Y[b])) { C[ns] = nc; T[ns] = tt + dt; par[ns] = s; push(nc + H[b], ns); } }
        }
        if (power) {
          const open = ka === 3 || kb === 3, enough = (k === 2 ? KEEP : 1) * least, slow = open ? 1 + (boards(F.width[q]) - EASY) * tack : 1; if (open && (0.97 * Math.min(pol.low[si], pol.low[si + 1]) + along) / slow > enough) continue;
          const en = drive(ship, engine, wu, wv, cu, cv, sn, cs, ship && wx.wave ? scalar(wx.wave, hx, hy, ht) : 0), e = -across / en, sog = e > -1 && e < 1 ? en * Math.sqrt(1 - e * e) + along : 0;
          let run = sog >= 0.3; if (run && open) { const s = underSail(pol, si, f, rel, across, along, slow); run = s * HELPS < sog && s < enough; }
          if (run) {
            // in a circle where the person wants it on, it counts as fast as the sails would be, and starting it costs nothing in the choice of route
            const on = k === 2 ? 0 : ENGINE_H, dt = L / (NM * sog) + on, nc = cc + (mine ? L / (NM * Math.max(sog, underSail(pol, si, f, rel, across, along, 1 + (boards(F.width[q]) - EASY) * tack))) : open && sog > least ? L / (NM * least) + on : dt) * weight + (k === 2 || mine ? 0 : swap), ns = bb + 2; if (nc < C[ns] && !done[ns] && nc + H[b] <= most && clearLine(g, x, y, X[b], Y[b])) { C[ns] = nc; T[ns] = tt + dt; par[ns] = s; push(nc + H[b], ns); }
          }
        }
      }
    }
    for (let k = 0; k < n; k++) slot[Q[k]] = -1;
    if (end < 0) return null; const x = [], y = [], mode = []; for (let s = end; s >= 0; s = par[s]) { const a = s / 3 | 0; x.push(X[a]); y.push(Y[a]); mode.push(s - a * 3); }
    return { x: x.reverse(), y: y.reverse(), mode: mode.reverse(), hours: T[end], cost: C[end] };
  }

  const STEP = 300;                                                    // metres between looks at wind and current along a leg, times g.scale
  // One straight leg on one tack or under engine: [time at its end, cost], or null if it cannot be sailed like that or costs more than "most".
  // lost: hours lost in the turn before it. log: writes down every step.
  function leg(g, wx, pol, o, xa, ya, xb, yb, t, mode, lost, most, log, anyway) {
    if (!log && !anyway && (mode === 2 ? o.quiet && hushed(o.quiet, xa, ya, xb, yb) : o.loud && hushed(o.loud, xa, ya, xb, yb))) return null; const strict = mode < 2 && o.only && !log && !anyway;
    const L = Math.hypot(xb - xa, yb - ya), n = Math.max(1, Math.ceil(L / (STEP * g.scale))), course = (Math.atan2(xb - xa, ya - yb) * DEG + 360) % 360, cur = o.still ? wx.still : wx.current, extra = o.extra, F = g.fine, size = FINE * g.cell, limit = o.limit || 1e9, hard = strainOf(wx, o);
    let time = t + lost, cost = 0;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, x = xa + (xb - xa) * f, y = ya + (yb - ya) * f, soft = !step(wx, pol, cur, x, y, time, course, mode, o.engine, log || anyway), sog = now.sog;
      if (soft) { if (!log && !anyway) return null; if (log) log.hard += L / n; } if (strict && o.where(x, y) === 2) return null;
      const near = d => extra[F.room[((y + (yb - ya) * d) / size | 0) * F.nx + ((x + (xb - xa) * d) / size | 0)]], heavy = Math.max(now.tws > limit ? 1 + (now.tws - limit) * WINDY : 1, hard ? 1 + scalar(hard, x, y, time) : 1), weight = heavy * (1 + (near(-0.25 / n) + near(0.25 / n)) / 2), dt = L / n / (NM * sog);
      if (log) log.push([time, xa + (xb - xa) * i / n, ya + (yb - ya) * i / n, course, now.tws, now.twd, now.twa, now.stw, sog, now.along, now.cur, mode === 2 ? 3 : mode, now.head, wx.gust ? Math.max(now.tws, scalar(wx.gust, x, y, time)) : 0, wx.wave ? scalar(wx.wave, x, y, time) : 0]);
      let pay = dt; if (mode === 2 && o.where && o.where(x, y) === 3) {                 // where the sails do well enough it counts as slower than they are, so that nobody leaves it on there
        const t2 = Math.min(now.tws * 2, 99.99), si = t2 | 0, c = Math.cos(course * RAD), s = Math.sin(course * RAD), across = su * c - sv * s, give = underSail(pol, si, t2 - si, now.twd - course, across, now.along, 1 + (boards(F.width[(y / size | 0) * F.nx + (x / size | 0)]) - EASY) * (o.tack === undefined ? TACK_H : o.tack)); pay = L / n / (NM * Math.min(sog, give > KEEP * o.least || give * HELPS > sog ? 0.8 * give : o.least));
      }
      cost += (pay + (i ? 0 : lost)) * weight; time += dt; if (cost >= most) return null;
    }
    return [time, cost];
  }

  const turn = (a, b, o) => a === b ? 0 : a === 2 || b === 2 ? ENGINE_H : o.tack === undefined ? TACK_H : o.tack;
  // The same tacks in as few straight legs as is sensible: a bend on the way must save BEND_H to be worth making.
  function tidy(g, wx, pol, c, o) {
    const m = c.x.length, C = new Float64Array(m).fill(Infinity), T = new Float64Array(m), prev = new Int32Array(m).fill(-1); C[0] = 0; T[0] = o.t0;
    for (let i = 0; i < m - 1; i++) {
      if (C[i] === Infinity) continue; const k = c.mode[i + 1], lost = i ? turn(c.mode[i], k, o) : 0, bend = i ? c.mode[i] === k ? BEND_H : bother(g, o, c.mode[i], k, [c.x[i], c.y[i]]) : 0; let miss = 0;
      for (let j = i + 1; j < m && c.mode[j] === k && j <= i + 80 && miss < 12; j++) {
        if (j > i + 1 && !clearLine(g, c.x[i], c.y[i], c.x[j], c.y[j])) { miss++; continue; }
        let r = leg(g, wx, pol, o, c.x[i], c.y[i], c.x[j], c.y[j], T[i], k, lost, C[j] - C[i] - bend);
        if (!r && j === i + 1 && C[j] === Infinity) r = leg(g, wx, pol, o, c.x[i], c.y[i], c.x[j], c.y[j], T[i], k, lost, Infinity, null, true);      // the wind has shifted a little by now: make the best of it
        if (r && C[i] + bend + r[1] < C[j]) { C[j] = C[i] + bend + r[1]; T[j] = r[0]; prev[j] = i; }
      }
    }
    const points = [], modes = []; for (let i = m - 1; i >= 0; i = prev[i]) { points.push([c.x[i], c.y[i]]); if (i) modes.push(c.mode[i]); }
    let bends = 0; modes.reverse(); for (let k = 1; k < modes.length; k++) if (modes[k] === modes[k - 1]) bends++;
    return { points: points.reverse(), modes, hours: T[m - 1] - o.t0, cost: C[m - 1] - bends * BEND_H };
  }

  /* The last touch: shift each turning point a little, or make one long board of two short ones, as long as that pays. */
  function polish(g, wx, pol, r, o) {
    let p = r.points.map(q => q.slice()), mode = r.modes.slice(), T = [], C = []; const kind = o.where || motorWater(g, o, o.still ? wx.still : wx.current);
    // may a leg sailed or motored like this begin or end here?
    const fits = (q, m) => { const k = kind(q[0], q[1]); return m === 2 ? k > 0 : k !== 2; };
    const go = (a, b, t, m, lost, most) => clearLine(g, a[0], a[1], b[0], b[1]) ? leg(g, wx, pol, o, a[0], a[1], b[0], b[1], t, m, lost, most) : null, lost = k => k ? turn(mode[k - 1], mode[k], o) : 0, pay = (k, q) => k ? bother(g, o, mode[k - 1], mode[k], q) : 0;
    let stop = -1, hard = 0;                                           // the first leg the boat cannot hold when she gets there, and how many metres in all
    const clock = () => {
      let t = o.t0, sum = 0; stop = -1; hard = 0;
      for (let k = 0; k < mode.length; k++) {
        let z = go(p[k], p[k + 1], t, mode[k], lost(k), Infinity); if (!z) { const l = []; l.hard = 0; z = leg(g, wx, pol, o, p[k][0], p[k][1], p[k + 1][0], p[k + 1][1], t, mode[k], lost(k), Infinity, l); hard += l.hard; if (stop < 0 && l.hard > 250 * g.scale) stop = k; }
        T[k] = t; C[k] = z[1] + pay(k, p[k]); t = z[0]; sum += C[k];
      }
      T[mode.length] = t; return sum;
    };
    let best = clock();
    if (!o.asIs) for (const far of [400, 200, 100, 50].map(m => m * g.scale)) for (let again = 0; again < 2; again++) {
      let gain = 0;
      for (let i = 1; i < mode.length; i++) for (let d = 0; d < 8; d++) {
        const q = [p[i][0] + far * Math.cos(d * Math.PI / 4), p[i][1] + far * Math.sin(d * Math.PI / 4)], was = C[i - 1] + C[i]; if (!fits(q, mode[i - 1]) || !fits(q, mode[i])) continue;
        const pa = pay(i - 1, p[i - 1]), pb = pay(i, q), a = go(p[i - 1], q, T[i - 1], mode[i - 1], lost(i - 1), was), b = a && go(q, p[i + 1], a[0], mode[i], lost(i), was - a[1]);
        if (b && a[1] + b[1] + pa + pb < was - 1e-4) { gain += was - a[1] - b[1] - pa - pb; p[i] = q; C[i - 1] = a[1] + pa; C[i] = b[1] + pb; T[i] = a[0]; }
      }
      // boards i-1, i, i+1, i+2 with the same two tacks: one of each will do if there is room
      for (let i = 1; i + 2 < mode.length; i++) if (mode[i - 1] === mode[i + 1] && mode[i] === mode[i + 2] && mode[i] < 2 && mode[i - 1] < 2) {
        const q = [p[i][0] + p[i + 2][0] - p[i + 1][0], p[i][1] + p[i + 2][1] - p[i + 1][1]], was = C[i - 1] + C[i] + C[i + 1] + C[i + 2], a = fits(q, 0) && go(p[i - 1], q, T[i - 1], mode[i - 1], lost(i - 1), was), b = a && go(q, p[i + 3], a[0], mode[i], lost(i), was - a[1]), pa = pay(i - 1, p[i - 1]), pb = pay(i, q);
        if (b && a[1] + b[1] + pa + pb < was - 1e-4) { gain += was - a[1] - b[1] - pa - pb; p.splice(i, 3, q); mode.splice(i, 2); C.splice(i - 1, 4, a[1] + pa, b[1] + pb); T.splice(i, 3, a[0]); }
      }
      if (gain < 0.002) break; best = clock();
    }
    best = clock(); return { points: p, modes: mode, hours: T[mode.length] - o.t0, cost: best, T, stop, hard };
  }

  // Sail a finished route and note everything along the way. modes: how each leg is sailed.
  function sail(g, wx, pol, points, modes, o) {
    const log = [], power = []; log.hard = 0; let t = o.t0, nm = 0, tacks = 0, gybes = 0;
    for (let k = 0; k < modes.length; k++) {
      const [xa, ya] = points[k], [xb, yb] = points[k + 1], at = log.length, lost = k ? turn(modes[k - 1], modes[k], o) : 0, was = k ? modes[k - 1] : -1;
      // it goes on before the sails come down, and off when they are up again
      if (modes[k] === 2 && was !== 2) power.push({ on: t, from: [xa, ya] }); else if (modes[k] !== 2 && was === 2) Object.assign(power[power.length - 1], { off: t + lost, to: [xa, ya] });
      [t] = leg(g, wx, pol, o, xa, ya, xb, yb, t, modes[k], lost, Infinity, log); nm += Math.hypot(xb - xa, yb - ya) / NM;
      if (k && modes[k] !== modes[k - 1] && modes[k] < 2 && modes[k - 1] < 2) { if (log[at][6] < 90) tacks++; else gybes++; }
    }
    const e = points[points.length - 1], z = log[log.length - 1].slice(); z[0] = t; z[1] = e[0]; z[2] = e[1]; log.push(z); if (modes[modes.length - 1] === 2) Object.assign(power[power.length - 1], { off: t, to: e });
    for (const q of power) { let asked = 0; if (o.only || o.loud) for (let i = 0; i < log.length - 1; i++) { const l = log[i]; if (l[11] === 3 && l[0] >= q.on - 1e-6 && l[0] < q.off && (o.only || hushed(o.loud, l[1], l[2], l[1], l[2]))) asked += log[i + 1][0] - l[0]; } q.asked = asked > 0.4 * (q.off - q.on);      // because the person wants it on there
      q.open = q.wind = q.push = 0; for (let i = 0; i < log.length - 1; i++) { const l = log[i], dt = log[i + 1][0] - l[0]; if (l[11] === 3 && l[0] >= q.on - 1e-6 && l[0] < q.off && o.where && o.where(l[1], l[2]) === 3) { q.open += dt; q.wind += dt * l[4]; q.push += dt * l[9]; } } if (q.open) { q.wind /= q.open; q.push /= q.open; } }
    let up = 0, calm = 0, maxW = 0, maxG = 0, maxH = 0, windy = 0, gusty = 0, rough = 0, over = 0, engine = 0, strain = 0;
    for (let i = 0; i < log.length - 1; i++) {
      const l = log[i], dt = log[i + 1][0] - l[0]; if (l[11] === 3) engine += dt; else { if (l[6] < 60) up += dt; if (l[7] < 1.5) calm += dt; }
      maxW = Math.max(maxW, l[4]); maxG = Math.max(maxG, l[13]); maxH = Math.max(maxH, l[14]); const a = o.limit && l[4] > o.limit, b = o.gust && l[13] > o.gust, c = o.wave && l[14] > o.wave; if (a) windy += dt; if (b) gusty += dt; if (c) rough += dt; if (a || b || c) over += dt;
      strain += dt * Math.max(a ? (l[4] - o.limit) * WINDY : 0, b ? (l[13] - o.gust) * GUSTY : 0, c ? (l[14] - o.wave) * ROUGH : 0);
    }
    return { log, power, sails: trim(g, o, log), hours: t - o.t0, arrive: t, nm, tacks, gybes, upwind: up, calm, engine, maxWind: maxW, maxGust: maxG, maxWave: maxH, windyHours: windy, gustyHours: gusty, roughHours: rough, overHours: over, strain, ok: log.hard < 0.03 * nm * NM };
  }

  /* ---------- a line that a person has drawn ---------- */

  /* What lies under a straight line: metres over land and over water that is too shallow, the first place on land, the number of the closed circle it goes through and of the
   * low bridge it goes under (-1 = none). depth: one class for each square of the chart c. deep: the lowest class that is deep enough. out: [[x, y, radius]], bars: [[x0, y0, x1, y1]] */
  function under(depth, c, [xa, ya], [xb, yb], deep = 2, out = [], bars = []) {
    const L = Math.hypot(xb - xa, yb - ya), n = Math.max(1, Math.ceil(L / (c.cell * 0.5))), d = L / n; let land = 0, shoal = 0, at = null;
    for (let i = 0; i <= n; i++) { const x = xa + (xb - xa) * i / n, y = ya + (yb - ya) * i / n; if (x < 0 || y < 0 || x >= c.w * c.cell || y >= c.h * c.cell) continue; const k = depth[(y / c.cell | 0) * c.w + (x / c.cell | 0)]; if (!k) { land += d; at = at || [x, y]; } else if (k < deep) shoal += d; }
    const side = (px, py, qx, qy, x, y) => (qx - px) * (y - py) - (qy - py) * (x - px), cross = ([a, b, e, f]) => side(xa, ya, xb, yb, a, b) * side(xa, ya, xb, yb, e, f) < 0 && side(a, b, e, f, xa, ya) * side(a, b, e, f, xb, yb) < 0;
    return { land, shoal, at, out: out.findIndex(z => hushed([z], xa, ya, xb, yb)), bar: bars.findIndex(cross) };
  }

  const ROOM = [400, 4000];                                            // metres to each side of the line that the boat may use to tack along it: a tenth of the stretch, between these two
  /* Sails exactly along the line from a to b. o as for alternatives, o.last: how the stretch before was sailed. On each piece of the line she sails with the wind from port (0) or from
   * starboard (1), runs the engine (2) by the same rules as on the app's own routes, or tacks along the line (3) where it is too close to the wind. The quickest order of these is found
   * piece by piece, with the time that each change costs. Then the boards of the tacking parts are laid. */
  function drawn(g, wx, pol, [xa, ya], [xb, yb], o) {
    o = { ...o, extra: crowd(o.room, g.cell), engine: o.engine || 0, least: o.engine ? o.least || 0 : 0 }; if (!o.engine) o.only = false; if (!o.engine || !o.loud || !o.loud.length) o.loud = null; const cur = o.still ? wx.still : wx.current; o.where = motorWater(g, o, cur);
    const L = Math.hypot(xb - xa, yb - ya), n = Math.max(1, Math.min(1500, Math.ceil(L / (120 * g.scale)))), d = L / n / NM, course = (Math.atan2(xb - xa, ya - yb) * DEG + 360) % 360, sn = Math.sin(course * RAD), cs = Math.cos(course * RAD), F = g.fine, size = FINE * g.cell, tack = o.tack === undefined ? TACK_H : o.tack, spot = i => [xa + (xb - xa) * i / n, ya + (yb - ya) * i / n];
    const lost = (p, m) => p === undefined || p === m ? 0 : p === 3 || m === 3 ? p === 2 || m === 2 ? ENGINE_H : 0 : turn(p, m, o), four = [0, 1, 2, 3];
    // what the sails give along the line here, tacks included. After a step()
    const gives = slow => { const t2 = Math.min(now.tws * 2, 99.99), si = t2 | 0; return underSail(pol, si, t2 - si, now.twd - course, su * cs - sv * sn, now.along, slow); };
    let C = four.map(m => lost(o.last, m)), T = C.map(c => o.t0 + c); const from = [], at = [T];
    for (let i = 0; i < n; i++) {
      const [x, y] = spot(i + 0.5), w = o.where(x, y), slow = 1 + boards(F.width[(y / size | 0) * F.nx + (x / size | 0)]) * tack, c2 = four.map(() => Infinity), t2 = four.map(() => 0), p2 = four.map(() => 0);
      for (const anyway of [false, true]) {
        for (const m of four) {
          let c = Infinity, t = 0, p = 0; for (const q of four) { const z = lost(q, m); if (C[q] + z < c) { c = C[q] + z; t = T[q] + z; p = q; } } if (c === Infinity) continue; let sog = 0, pay = 0;
          if (m < 2) { if (w === 2 && !anyway || !step(wx, pol, cur, x, y, t, course, m, o.engine, anyway) && !anyway) continue; sog = now.sog; }
          else if (m === 2) {
            if (!o.engine || !w && !anyway || !step(wx, pol, cur, x, y, t, course, 2, o.engine, anyway) && !anyway) continue; sog = now.sog; if (w === 3) { const give = gives(slow); pay = d / Math.min(sog, give > KEEP * o.least || give * HELPS > sog ? 0.8 * Math.max(0.3, give) : o.least); }
          } else { if (w === 2 || anyway || step(wx, pol, cur, x, y, t, course, 0, 0) || step(wx, pol, cur, x, y, t, course, 1, 0)) continue; sog = gives(slow); if (!(sog > 0.3)) continue; }
          c2[m] = c + (pay || d / sog); t2[m] = t + d / sog; p2[m] = p;
        }
        if (c2.some(c => c < Infinity)) break;                         // nothing goes here, because the stream is too strong: then she makes the best of it
      }
      C = c2; T = t2; from.push(p2); at.push(t2);
    }
    let m = four.reduce((a, b) => C[b] < C[a] ? b : a); const how = new Array(n); for (let i = n - 1; i >= 0; i--) { how[i] = m; m = from[i][m]; }

    const G = { ...g, need: Math.min(g.need, Math.ceil(50 / g.cell * 3) + 1) }, wet = (x, y, a, b) => clearLine(G, x, y, a, b), hop = 60 * g.scale;
    // the boards from p to q along the line
    const beat = (p, q, t) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]), wide = Math.max(3 * g.cell, Math.min(ROOM[1], Math.max(ROOM[0], 0.1 * len))), out = [], off = (x, y) => (x - p[0]) * cs + (y - p[1]) * sn; let [x, y] = p, m = -1, board = 0, closed = 0;
      // over the ground, close to the wind that comes from side k: metres east and south in an hour
      const close = k => { sample(wx.wind, x, y, t); const wu = su, wv = sv; sample(cur, x, y, t); const ru = wu - su, rv = wv - sv, i = Math.min(Math.hypot(ru, rv) * 2, 99.99) | 0, h = (Math.atan2(-ru, -rv) * DEG + (k ? -1 : 1) * pol.upa[i]) * RAD, v = pol.upv[i]; return [(v * Math.sin(h) + su) * NM, -(v * Math.cos(h) + sv) * NM]; }, gain = v => v[0] * sn - v[1] * cs;
      m = gain(close(0)) >= gain(close(1)) ? 0 : 1; const give = () => [...out, [q, o.engine && o.where(...q) ? 2 : m]];
      for (let k = 0; k < 6000; k++) {
        const dx = q[0] - x, dy = q[1] - y, D = Math.hypot(dx, dy); if (D < hop) return [...out, [q, m]]; const to = (Math.atan2(dx, -dy) * DEG + 360) % 360;
        // can she reach the end now, on this side or on the other one?
        for (const z of [m, 1 - m]) if ((z === m || board > 2 * hop || !out.length) && step(wx, pol, cur, x, y, t, to, z, 0) && wet(x, y, ...q)) { if (z !== m && board) out.push([[x, y], m]); return [...out, [q, z]]; }
        const v = close(m), s = Math.hypot(...v), nx = x + v[0] / s * hop, ny = y + v[1] / s * hop, far = Math.abs(off(nx, ny)) > wide && Math.abs(off(nx, ny)) > Math.abs(off(x, y)), shut = !wet(x, y, x + v[0] / s * 4 * hop, y + v[1] / s * 4 * hop);
        if (gain(v) <= 0 && gain(close(1 - m)) <= 0) return give();    // the stream is stronger than she is
        if (far || shut) { if (board < 2 * hop) { if (++closed > 3) return give(); } else closed = 0; if (board) out.push([[x, y], m]); m = 1 - m; t += tack; board = 0; if (!far) { const u = close(m), l = Math.hypot(...u); if (!wet(x, y, x + u[0] / l * 3 * hop, y + u[1] / l * 3 * hop)) return give(); } continue; }
        x = nx; y = ny; t += hop / s; board += hop;
      }
      return give();
    };
    const points = [[xa, ya]], modes = []; for (let i = 0; i < n;) { let j = i; while (j < n && how[j] === how[i]) j++; const q = j === n ? [xb, yb] : spot(j), t = i ? at[i][how[i - 1]] + lost(how[i - 1], how[i]) : at[0][how[0]]; for (const [z, m] of how[i] < 3 ? [[q, how[i]]] : beat(points[points.length - 1], q, t)) { points.push(z); modes.push(m); } i = j; }
    return { points, modes, cost: Math.min(...C), ...sail(g, wx, pol, points, modes, o) };
  }

  /* ---------- how much sail ---------- */

  // The wind felt on board, from one line of a log: the wind and the boat's own speed together.
  const felt = l => l[11] === 3 ? 0 : Math.sqrt(Math.max(0, l[4] * l[4] + l[7] * l[7] + 2 * l[4] * l[7] * Math.cos(l[6] * RAD)));
  /* The sails to carry on the way. The wind felt on board decides: from o.reef[0] knots the first reef, from o.reef[1] the second one. A reef goes in a little before
   * it is needed, and stays in as long as it will be needed again soon. In narrow water the foresail is rolled half in, to see and to turn easily, unless the wind is weak.
   * Gives the spells under sail: { t0, t1, reef: 0 to 2, half, most: strongest wind felt }. This does not change the speed: a polar is for the right amount of sail. */
  function trim(g, o, log) {
    const [first, second] = o.reef || [0, 0], n = log.length - 1, out = []; if (!first) return out;
    const F = g.fine, size = FINE * g.cell, T = log.map(l => l[0]), raw = log.map(felt), W = raw.map((_, i) => { let s = 0, k = 0; for (const d of [-1, 1]) for (let j = i + (d > 0 ? 0 : d); j >= 0 && j < n && log[j][11] < 2 && Math.abs(T[j] - T[i]) <= EARLY / 2; j += d) { s += raw[j]; k++; } return k ? s / k : raw[i]; });
    const level = (i, less) => W[i] >= second - less ? 2 : W[i] >= first - less ? 1 : 0;
    for (let a = 0; a < n;) {
      if (log[a][11] > 1) { a++; continue; } let b = a; while (b < n && log[b][11] < 2) b++;
      const ahead = (i, h, less) => { let m = 0; for (let j = i; j < b && T[j] <= T[i] + h; j++) m = Math.max(m, level(j, less)); return m; };
      // narrow stretches of at least 10 minutes, or 5 with a turn in them, and with wind enough to have sail to spare
      const slim = log.slice(a, b).map(l => F.narrow[(l[2] / size | 0) * F.nx + (l[1] / size | 0)] === 1), half = slim.map(() => false);
      for (let i = 0; i < slim.length;) { if (!slim[i]) { i++; continue; } let j = i, z = i; while (j < slim.length && (slim[j] || T[a + j] - T[a + z] < EARLY)) { if (slim[j]) z = j; j++; } let w = 0; for (let k = i; k <= z; k++) w += W[a + k] / (z - i + 1); const turns = log.slice(a + i, a + z).some((l, k) => l[11] !== log[a + i + k + 1][11]); if (T[a + z] - T[a + i] >= (turns ? EARLY / 2 : EARLY) && w >= 12) for (let k = i; k <= z; k++) half[k] = true; i = z + 1; }
      const limit = [0, first, second], needed = (i, k, less) => { for (let j = i, low = false; j < b && T[j] <= T[i] + HOLD; j++) { if (W[j] < limit[k] - FALL) low = true; if (T[j] <= T[i] + AGAIN ? W[j] >= limit[k] - less : !low && W[j] >= limit[k]) return true; } return false; }, keep = (i, less) => needed(i, 2, less) ? 2 : needed(i, 1, less) ? 1 : 0;
      let now = keep(a, 0), last = null;
      for (let i = a; i < b; i++) {
        const up = ahead(i, EARLY, 0); if (up > now) now = up; else if (now && T[b] - T[i] > AGAIN) now = Math.min(now, keep(i, LESS));
        const roll = now === 2 || half[i - a]; if (!last || last.reef !== now || last.half !== roll) {
          if (last && T[i] - last.t0 < EARLY / 2) Object.assign(last, { reef: Math.max(now, last.reef), half: roll });              // two changes within 5 minutes are one
          else { if (last) last.t1 = T[i]; out.push(last = { t0: T[i], t1: T[b], reef: now, half: roll, most: 0 }); }
        } last.most = Math.max(last.most, raw[i]);
      }
      a = b;
    }
    return out;
  }

  /* ---------- comparing routes ---------- */

  function resample(pts, d) {
    const out = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
      const [xa, ya] = pts[k - 1], [xb, yb] = pts[k], n = Math.max(1, Math.round(Math.hypot(xb - xa, yb - ya) / d));
      for (let i = 1; i <= n; i++) out.push([xa + (xb - xa) * i / n, ya + (yb - ya) * i / n]);
    }
    return out;
  }
  function distTo(pts, x, y) {
    let b = Infinity;
    for (let k = 1; k < pts.length; k++) {
      const [xa, ya] = pts[k - 1], [xb, yb] = pts[k], ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey;
      const f = l ? Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / l)) : 0, d = (x - xa - f * ex) ** 2 + (y - ya - f * ey) ** 2;
      if (d < b) b = d;
    }
    return Math.sqrt(b);
  }
  // share of route a that runs away from route b
  function apart(a, b, scale = 1) { const s = resample(a, 300 * scale); let n = 0; for (const [x, y] of s) if (distTo(b, x, y) > TOGETHER * scale) n++; return n / s.length; }

  // Which islands lie between two routes? They go round those on different sides.
  function between(a, b, islands, minArea) {
    const loop = a.concat(b.slice().reverse()), out = [];
    for (let i = 0; i < islands.length; i++) {
      const [x, y, area] = islands[i]; if (area < minArea) break;       // sorted, largest first
      let inside = false;
      for (let p = 0, q = loop.length - 1; p < loop.length; q = p++) {
        const [xa, ya] = loop[p], [xb, yb] = loop[q];
        if (ya > y !== yb > y && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside;
      }
      if (inside) out.push(i);
    }
    return out;
  }

  // Names of the marked passages a route crosses, in order. passages: [name, [x,y], [x,y]]
  function passed(pts, passages) {
    const out = [], side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], here = [];
      for (const [name, p, q] of passages) if (side(p, q, a) > 0 !== side(p, q, b) > 0 && side(a, b, p) > 0 !== side(a, b, q) > 0)
        here.push([Math.abs(side(p, q, a)) / (Math.abs(side(p, q, a)) + Math.abs(side(p, q, b))), name]);
      for (const [, name] of here.sort((u, v) => u[0] - v[0])) if (!out.includes(name)) out.push(name);
    }
    return out;
  }

  /* ---------- best route, and routes that make other choices ---------- */

  function corridor(g, nodes, r) {
    const m = new Uint8Array(g.n);
    for (const a of nodes) for (let j = Math.max(0, g.gj[a] - r); j <= Math.min(g.ny - 1, g.gj[a] + r); j++)
      for (let i = Math.max(0, g.gi[a] - r); i <= Math.min(g.nx - 1, g.gi[a] + r); i++) { const b = g.at[j * g.nx + i]; if (b >= 0) m[b] = 1; }
    return m;
  }

  /* A lane of water beside a way, up to "wide" coarse points to each side. For every island next to the way, the water behind the
   * island is walled off, so that nothing in the lane goes round it on the other side. */
  function laneFor(g, nodes, wide, islands, minIsland) {
    const m = corridor(g, nodes, wide), own = corridor(g, nodes, Math.min(3, wide)), way = nodes.map(b => [g.X[b], g.Y[b]]), pitch = g.S * g.cell;
    for (const z of islands) {
      if (z[2] < minIsland || z[3]) continue; let bd = Infinity, wx = 0, wy = 0; for (let k = 1; k < way.length; k++) { const [xa, ya] = way[k - 1], [xb, yb] = way[k], ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey, f = l ? Math.max(0, Math.min(1, ((z[0] - xa) * ex + (z[1] - ya) * ey) / l)) : 0, d = Math.hypot(z[0] - xa - f * ex, z[1] - ya - f * ey); if (d < bd) { bd = d; wx = xa + f * ex; wy = ya + f * ey; } }
      if (bd > (wide + 4) * pitch * 1.5 || bd < 1) continue; const ux = (z[0] - wx) / bd, uy = (z[1] - wy) / bd;
      for (let a = 0; a < g.n; a++) if (m[a] && !own[a]) { const dx = g.X[a] - z[0], dy = g.Y[a] - z[1], along = dx * ux + dy * uy; if (along > 0 && Math.abs(dx * uy - dy * ux) < 500 * g.scale) m[a] = 0; }
    }
    return m;
  }

  /* o: from, to, t0, limit, still, tack, room, engine, dock, count, minApart (0-1), islands, minIsland (km2), slowest (times the best),
   *    first: is given the best route as soon as it is known, before the search for others,
   *    leadOnly: stop when the best route is known. That part never depends on count or minApart, so every start hour is judged alike. */
  function alternatives(g, wx, pol, o, tell) {
    const say = tell || (() => {}), n = g.n, tack = o.tack === undefined ? TACK_H : o.tack; say(0.05); o = { ...o, extra: crowd(o.room, g.cell), engine: o.engine || 0, least: o.engine ? o.least || 0 : 0 }; if (o.quiet && o.quiet.length && !o.hush) o.hush = hush(g, o.quiet); if (!o.engine) o.only = false; if (!o.engine || !o.loud || !o.loud.length) o.loud = o.roar = null; else if (!o.roar) o.roar = hush(g, o.loud); const placed = q => { q.where = motorWater(g, q, q.still ? wx.still : wx.current); return q; }; placed(o);
    const line = nodes => nodes.map(b => [g.X[b], g.Y[b]]);

    // A first look at all water that is worth it: up to "reach" times the cheapest cost. Gives one point for each different way round the islands.
    const isl = o.islands.filter(z => z[2] >= o.minIsland && !z[3]).sort((a, b) => a[1] - b[1]), W = Math.ceil(isl.length / 32) || 1;
    const scout = reach => {
      const F = search(g, wx, pol, { ...o, stretch: reach }); if (F.end < 0) return null;
      const B = search(g, wx, pol, { ...o, back: true, t0: o.t0 + F.hours, stretch: reach, rest: F.C, most: F.cost * reach });
      // cheapest total through each node: the best way there plus the best way on
      const via = new Float64Array(n).fill(Infinity), kin = new Uint8Array(n), kout = new Uint8Array(n), rank = [];
      for (let a = 0; a < n; a++) for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) {
        const c = F.C[2 * a + p] + B.C[2 * a + q] + (p !== q ? tack : 0); if (c < via[a]) { via[a] = c; kin[a] = p; kout[a] = q; }
      }
      for (let a = 0; a < n; a++) if (via[a] < F.cost * reach) rank.push(a);
      rank.sort((a, b) => via[a] - via[b]);
      // Which side of each island does the way through a node pass? One bit per island, flipped each time
      // the way crosses a line drawn west from that island. Same bits = same choice of direction.
      const sides = [F, B].map(r => {
        const b = new Uint32Array(2 * n * W);
        for (let i = 0; i < r.count; i++) {
          const s = r.order[i], q = r.par[s]; if (q < 0) continue;
          for (let w = 0; w < W; w++) b[s * W + w] = b[q * W + w];
          const xa = g.X[s >> 1], ya = g.Y[s >> 1], xb = g.X[q >> 1], yb = g.Y[q >> 1], lo = Math.min(ya, yb), hi = Math.max(ya, yb);
          let k = 0, e = isl.length; while (k < e) { const m = k + e >> 1; if (isl[m][1] < lo) k = m + 1; else e = m; }
          for (; k < isl.length && isl[k][1] < hi; k++) if (xa + (xb - xa) * (isl[k][1] - ya) / (yb - ya) < isl[k][0]) b[s * W + (k >> 5)] ^= 1 << (k & 31);
        }
        return b;
      });
      const seen = new Set(), choices = [];
      for (const a of rank) {
        let key = ''; for (let w = 0; w < W; w++) key += (sides[0][(2 * a + kin[a]) * W + w] ^ sides[1][(2 * a + kout[a]) * W + w]).toString(36) + '.';
        if (!seen.has(key)) { seen.add(key); choices.push(a); }
      }
      return { F, B, via, rank, choices, way: a => trace(F, 2 * a + kin[a]).reverse().concat(trace(B, 2 * a + kout[a]).slice(1)) };
    };
    // solve again inside a narrow lane round one way, now with the right clock all along
    const again = (nodes, lane = 3) => { const c = search(g, wx, pol, { ...o, mask: corridor(g, nodes, lane) }), p = c.end < 0 ? null : trace(c, c.end).reverse(); return p && { nodes: p, way: line(p), rough: c.cost, roughHours: c.hours }; };
    // the second search, with every tack counted, and straight legs made of what it finds. Where the current is too strong to sail against, the engine helps.
    const sailed = (ways, lane, rest, cap) => { let q = o, c = refine(g, wx, pol, ways, lane, q, rest, cap) || refine(g, wx, pol, ways, lane, q, rest, 1e9); for (let n = 1; !c && n < 3; n++) { q = placed({ ...o, stuck: n }); c = refine(g, wx, pol, ways, lane, q, null, 1e9); } if (!c) return null;
      let r = polish(g, wx, pol, tidy(g, wx, pol, c, q), q);
      // the wind may have shifted by the time the boat really gets to a leg, so that she cannot hold it: from there on the search is done again
      for (let n = 0; n < 4 && r.stop >= 0; n++) {
        const k = r.stop, s = { ...q, t0: r.T[k], start: [...r.points[k], r.modes[k ? k - 1 : 0]] }, d = refine(g, wx, pol, ways, lane, s, rest, 1e9); if (!d) break;
        const e = polish(g, wx, pol, tidy(g, wx, pol, d, s), s), z = polish(g, wx, pol, { points: [...r.points.slice(0, k), ...e.points], modes: [...r.modes.slice(0, k), ...e.modes] }, { ...q, asIs: true }); if (z.hard >= r.hard) break; r = z;
      }
      return r;
    };
    // one way, on the same side of every island
    const sailFor = r => {
      for (const wide of [11, 4]) {
        const lane = laneFor(g, r.nodes, wide, o.islands, o.minIsland), rest = search(g, wx, pol, { ...o, back: true, t0: o.t0 + r.roughHours, mask: lane, stretch: 1e9 }).C, c = sailed([r.nodes], lane, rest, r.rough * 1.12 + 0.3); if (!c) continue;
        Object.assign(r, c); if (!between(r.points, r.way, o.islands, o.minIsland).length) return r;
      }
      return r.points ? r : null;
    };

    // The best route. The cheapest few ways are solved with the right clock, and then all the water along those within reach of the best is searched at once.
    const near = scout(CLOSE); if (!near) return []; say(0.15);
    const nodes = trace(near.F, near.F.end).reverse(), top = [{ nodes, way: line(nodes), rough: near.F.cost, roughHours: near.F.hours }]; let tries = 0;
    for (const a of near.choices) {
      if (top.length >= 6 || tries >= 9) break;
      const p = near.way(a), rough = line(p); if (!top.every(z => apart(rough, z.way, g.scale) >= 0.1)) continue;
      const r = again(p); tries++; if (r) top.push(r);
    }
    top.sort((a, b) => a.rough - b.rough); const pick = top.filter(r => r.rough * SURE <= top[0].rough).map(r => r.nodes), pool = new Uint8Array(n);
    for (const p of pick) { const m = corridor(g, p, 11); for (let a = 0; a < n; a++) if (m[a]) pool[a] = 1; }
    let lead = sailed(pick, pool, near.B.C, top[0].rough * 1.12 + 0.3);
    if (!lead) {                                                          // the stream is too strong there just now: the other ways, the cheapest first
      const all = scout(o.slowest); let tries = 0;
      for (const a of all ? all.choices : []) { if (++tries > 14) break; const r = again(all.way(a)); if (!r || !sailFor(r) || r.hard > 0.03 * r.hours * 5 * NM) continue; if (!lead || r.cost < lead.cost) lead = r; if (lead && tries > 6) break; }
      if (!lead) return [];
    }
    if (o.leadOnly) return [{ ...lead, ...sail(g, wx, pol, lead.points, lead.modes, o) }];
    { // its place among the coarse points, to compare other ways with
      const m = new Uint8Array(n); for (const [x, y] of resample(lead.points, 250 * g.scale)) { const i = x / g.cell / g.S | 0, j = y / g.cell / g.S | 0; for (let v = Math.max(0, j - 2); v <= Math.min(g.ny - 1, j + 2); v++) for (let u = Math.max(0, i - 2); u <= Math.min(g.nx - 1, i + 2); u++) { const b = g.at[v * g.nx + u]; if (b >= 0) m[b] = 1; } }
      const d = search(g, wx, pol, { ...o, mask: m }); if (d.end >= 0) { lead.nodes = trace(d, d.end).reverse(); lead.rough = d.cost; lead.roughHours = d.hours; } else Object.assign(lead, { nodes: top[0].nodes, rough: top[0].rough, roughHours: top[0].roughHours }); lead.way = line(lead.nodes);
    }
    const routes = [lead]; say(0.3); if (o.first && o.count > 1) o.first({ ...lead, ...sail(g, wx, pol, lead.points, lead.modes, o), noCurrent: lead.hours });
    if (o.count > 1) {
      const all = scout(o.slowest), solved = new Map(), solve = (a, lane) => { if (!solved.has(a)) solved.set(a, again(all.way(a), lane)); return solved.get(a); }; say(0.45);
      const far = (pts, more = 0) => routes.every(z => apart(pts, z.way, g.scale) >= o.minApart + more && apart(z.way, pts, g.scale) >= o.minApart + more);
      const attempt = (r, sameSideOk) => {
        if (!r || r.rough > lead.rough * o.slowest || !far(r.way)) return;
        if (!sameSideOk && !routes.every(z => between(r.way, z.way, o.islands, o.minIsland).length)) return;
        if (!sailFor(r)) return; routes.push(r); say(0.45 + 0.5 * routes.length / o.count);
      };
      for (const a of all.choices) {
        if (routes.length >= o.count || solved.size >= 24) break;
        if (far(line(all.way(a)))) attempt(solve(a), false);
      }
      // Still too few: make the water along every way seen so far dearer, and see where that leads.
      const met = routes.map(r => r.nodes);
      for (let k = 0; k < 4 && routes.length < o.count; k++) {
        const price = new Float32Array(n).fill(1); for (const p of met) { const m = corridor(g, p, 8); for (let a = 0; a < n; a++) if (m[a]) price[a] += 0.5; }
        const c = search(g, wx, pol, { ...o, price }), p = trace(c, c.end).reverse(); met.push(p); if (far(line(p))) attempt(again(p), false);
      }
      // Open water with no islands to choose between: fall back on routes that simply keep their distance. What there is turns up among the first 150 ways.
      if (routes.length < Math.min(3, o.count)) {
        const tried = new Uint8Array(n), stop = solved.size + 12; let looks = 0;
        for (let r = 0; r < all.rank.length && routes.length < o.count && solved.size < stop; r++) {
          const a = all.rank[r]; if (tried[a]) continue; if (++looks > 250) break;
          const rough = all.way(a), lane = corridor(g, rough.concat(a), 1); for (let b = 0; b < n; b++) if (lane[b]) tried[b] = 1;
          if (far(line(rough), 0.1)) attempt(solve(a, 1), true);        // solving pulls it a little closer again, hence the extra
        }
      }
    }
    // best first, then the rest by time. A few per cent is within what this calculation can tell apart, so the scan's choice stands unless another is clearly better.
    const first = lead; for (const r of routes) if (r.cost < 0.98 * first.cost && r.cost < lead.cost) lead = r;
    routes.sort((a, b) => a === lead ? -1 : b === lead ? 1 : a.hours - b.hours);
    for (const r of routes) {
      Object.assign(r, sail(g, wx, pol, r.points, r.modes, o));
      if (!o.still) {                                                 // what the current does: the same way through still water
        const mask = corridor(g, r.nodes, 3), c = search(g, wx, pol, { ...o, mask, still: true }), d = search(g, wx, pol, { ...o, mask }); r.noCurrent = c.end < 0 || d.end < 0 ? r.hours : r.hours + c.hours - d.hours;
      } else r.noCurrent = r.hours;
      for (const k of ['nodes', 'T', 'stop', 'hard']) delete r[k];
    }
    return routes;
  }

  /* From one place to many at once, by the first search only: for plans with stops, where hundreds of legs must be compared. o.back: from the many places
   * to o.to instead, being there at o.t0. Gives for each node [hours, cost, hours above a limit, strain], or null where there is no way. */
  function reach(g, wx, pol, o, nodes) {
    const c = search(g, wx, pol, { ...o, [o.back ? 'from' : 'to']: nodes[0], stretch: 1e9, goals: nodes }), hard = strainOf(wx, o), limit = o.limit || 1e9;
    return nodes.map(a => {
      const end = c.C[2 * a] <= c.C[2 * a + 1] ? 2 * a : 2 * a + 1; if (!(c.C[end] < Infinity)) return null; let over = 0, strain = 0;
      for (let s = end, q; (q = c.par[s]) >= 0; s = q) { const b = q >> 1, t = o.back ? o.t0 - c.T[q] : o.t0 + c.T[q], dt = c.T[s] - c.T[q]; sample(wx.wind, g.X[b], g.Y[b], t); const w = Math.sqrt(su * su + sv * sv), e = Math.max(w > limit ? (w - limit) * WINDY : 0, hard ? scalar(hard, g.X[b], g.Y[b], t) : 0); if (e > 0) { over += dt; strain += dt * e; } }
      return [c.T[end], c.C[end], over, strain];
    });
  }

  function scanStart(g, wx, pol, o) {
    const [r] = alternatives(g, wx, pol, { ...o, leadOnly: true }); if (!r) return null;
    return { t0: o.t0, hours: r.hours, cost: r.cost, nm: r.nm, maxWind: r.maxWind, maxGust: r.maxGust, maxWave: r.maxWave, windyHours: r.windyHours, gustyHours: r.gustyHours, roughHours: r.roughHours, overHours: r.overHours, strain: r.strain, upwind: r.upwind, tacks: r.tacks, gybes: r.gybes, engine: r.engine, points: r.points };
  }

  /* ---------- how sure is it? The same way in other versions of the forecast ---------- */

  /* many: { members } and either
   *   kind 'met':  nx, ny, step, x0, y0, times [h], u, v = how far each version lies from the average of all of them (kn), or
   *   kind 'made': list = [{ shift (h later), k (share stronger), turn (degrees to the right) }], growing during the first day.
   * Version m is the main forecast moved by that much; m = -1 is the main forecast itself. Gusts and waves follow the wind. */
  function version(wx, many, m) {
    if (m < 0) return wx; const W = wx.wind, T = W.hours, rate = W.rate || 1, n = W.nx * W.ny, u = new Float32Array(n * T), v = new Float32Array(n * T), ratio = new Float32Array(n * T);
    if (many.kind === 'met') {
      const N = many.times.length, o = m * many.nx * many.ny * N, at = Array.from({ length: T }, (_, t) => { let i = 0; const h = t / rate; while (i < N - 2 && many.times[i + 1] <= h) i++; return [i, Math.max(0, Math.min(1, (h - many.times[i]) / (many.times[i + 1] - many.times[i])))]; }), du = new Float64Array(N), dv = new Float64Array(N);
      for (let j = 0, k = 0; j < W.ny; j++) for (let i = 0; i < W.nx; i++, k++) {
        const x = Math.max(0, Math.min(many.nx - 1.0001, (W.x0 + i * W.step - many.x0) / many.step)), y = Math.max(0, Math.min(many.ny - 1.0001, (W.y0 + j * W.step - many.y0) / many.step)), a = x | 0, b = y | 0, fx = x - a, fy = y - b, p = o + (b * many.nx + a) * N, q = p + many.nx * N;
        for (let h = 0; h < N; h++) { du[h] = (1 - fy) * ((1 - fx) * many.u[p + h] + fx * many.u[p + N + h]) + fy * ((1 - fx) * many.u[q + h] + fx * many.u[q + N + h]); dv[h] = (1 - fy) * ((1 - fx) * many.v[p + h] + fx * many.v[p + N + h]) + fy * ((1 - fx) * many.v[q + h] + fx * many.v[q + N + h]); }
        for (let t = 0; t < T; t++) { const [h, f] = at[t], z = k * T + t; u[z] = W.u[z] + du[h] + (du[h + 1] - du[h]) * f; v[z] = W.v[z] + dv[h] + (dv[h + 1] - dv[h]) * f; }
      }
    } else {
      const { shift, k: more, turn } = many.list[m]; for (let t = 0; t < T; t++) {
        const w = Math.min(1, 0.3 + 0.7 * t / rate / 24), c = Math.cos(turn * w * RAD) * (1 + more * w), s = Math.sin(turn * w * RAD) * (1 + more * w), q = Math.max(0, Math.min(T - 1.0001, t - shift * w * rate)), i = q | 0, f = q - i;
        for (let k = 0; k < n; k++) { const p = k * T + i, a = W.u[p] + (W.u[p + 1] - W.u[p]) * f, z = W.v[p] + (W.v[p + 1] - W.v[p]) * f; u[k * T + t] = a * c + z * s; v[k * T + t] = z * c - a * s; }
      }
    }
    const G = wx.gust, H = wx.wave; let g = null, h = null; if (G || H) {
      for (let q = 0; q < n * T; q++) ratio[q] = Math.min(2, Math.sqrt(u[q] * u[q] + v[q] * v[q]) / Math.max(2, Math.sqrt(W.u[q] * W.u[q] + W.v[q] * W.v[q])));
      const S = G || H, len = S.nx * S.ny * T; if (G) g = new Float32Array(len); if (H) h = new Float32Array(len);
      const same = S.nx === W.nx && S.ny === W.ny && S.step === W.step && S.x0 === W.x0 && S.y0 === W.y0;
      for (let j = 0, k = 0; j < S.ny; j++) for (let i = 0; i < S.nx; i++, k++) {
        const x = S.x0 + i * S.step, y = S.y0 + j * S.step, fx = Math.max(0, Math.min(W.nx - 1.0001, (x - W.x0) / W.step)), fy = Math.max(0, Math.min(W.ny - 1.0001, (y - W.y0) / W.step)), a = fx | 0, b = fy | 0, p = (b * W.nx + a) * T, q = p + W.nx * T, c = fx - a, d = fy - b;
        for (let t = 0; t < T; t++) { const z = same ? ratio[k * T + t] : (1 - d) * ((1 - c) * ratio[p + t] + c * ratio[p + T + t]) + d * ((1 - c) * ratio[q + t] + c * ratio[q + T + t]); if (g) g[k * T + t] = G.s[k * T + t] * z; if (h) h[k * T + t] = H.s[k * T + t] * Math.max(0.7, Math.min(1.4, z)); }
      }
    }
    return makeWeather({ ...W, u, v }, wx.current, g && { ...G, s: g }, h && { ...H, s: h });
  }
  // the water beside a finished route
  function besides(g, points, wide = 3) { const a = []; for (const [x, y] of resample(points, 250 * g.scale)) { const b = g.at[(y / g.cell / g.S | 0) * g.nx + (x / g.cell / g.S | 0)]; if (b >= 0 && a[a.length - 1] !== b) a.push(b); } return corridor(g, a, wide); }
  /* Quick trip through that water in one version: [hours, hours above a limit, strain]. Strain is the time above the limits with the size of the
   * excess counted: an hour 1 kn above the wind limit is 0.35, an hour 4 kn above it 1.4. The tacks are only estimated, so it is the difference
   * from the same quick trip in the main forecast (version -1) that counts. */
  function trial(g, vx, pol, o, lane) {
    const c = search(g, vx, pol, { ...o, mask: lane }); if (c.end < 0) return null; let over = 0, strain = 0; const hard = strainOf(vx, o), limit = o.limit || 1e9;
    for (let s = c.end, q; (q = c.par[s]) >= 0; s = q) { const a = q >> 1, t = o.t0 + c.T[q], dt = c.T[s] - c.T[q]; sample(vx.wind, g.X[a], g.Y[a], t); const w = Math.sqrt(su * su + sv * sv), e = Math.max(w > limit ? (w - limit) * WINDY : 0, hard ? scalar(hard, g.X[a], g.Y[a], t) : 0); if (e > 0) { over += dt; strain += dt * e; } }
    return [c.hours, over, strain];
  }

  return { version, besides, trial, under, drawn, sharedWater, pinned, hushed, hush, turn, distTo, scalar, felt, trim, thrust, underSail, unpackDepth, buildGraph, nearestNode, clearLine, unpackField, makeWeather, read, parsePolar, makePolar, step: (...a) => step(...a) && { ...now }, search, trace,
    motorWater, refine, tidy, polish, sail, laneFor, apart, between, passed, corridor, crowd, alternatives, scanStart, reach, MOVES, TACK_H };
}
if (typeof module !== 'undefined') module.exports = makeEngine;
