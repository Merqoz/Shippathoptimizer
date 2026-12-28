/* The coast of the whole world, in pieces, and the chart of water around a trip that is made from it. No page code in here: runs in a background worker and in Node.
 *
 * Pieces (made by world/coast.c in the repository, from OpenStreetMap): level 0 is the whole world, level 1 has pieces of 10 x 10 degrees, level 2 of 1 x 1 degree.
 *  decode    one piece: { land: [rings], water: [rings] }, a ring is an Int32Array x, y, x, y ... in steps of 1/Q of the piece, y towards the north
 *  rough     the shortest way by water on a coarse map, to see how large a chart the trip needs
 *  chart     the water around the trip in squares of 25 m or more, on a flat map: 0 = land or coast, 7 = water of unknown depth. Also the islands. */
function makeLand(PLANE) {
  'use strict';
  const LEVELS = [{ w: 360, h: 180, nx: 1, ny: 1, Q: 65536 }, { w: 10, h: 10, nx: 36, ny: 18, Q: 16384 }, { w: 1, h: 1, nx: 360, ny: 180, Q: 8192 }];

  function decode(b) {
    let p = 0; const num = () => { let v = 0, s = 0, c; do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128); return v; }, step = () => { const v = num(); return v % 2 ? -(v + 1) / 2 : v / 2; };
    const rings = () => { const out = []; for (let n = num(); n > 0; n--) { const k = num(), a = new Int32Array(k * 2); let x = 0, y = 0; for (let i = 0; i < k; i++) { x += step(); y += step(); a[2 * i] = x; a[2 * i + 1] = y; } out.push(a); } return out; };
    const land = rings(); return { land, water: rings() };
  }
  // index.bin: 0 sea, 1 land all over, 2 there is a file
  const kind = (index, level, i, j) => { const k = level === 1 ? j * 36 + i : 36 * 18 + j * 360 + i; return index[k >> 2] >> (k & 3) * 2 & 3; };
  // pieces of a level that a box needs (west and east may be beyond 180 degrees). [i, j, turns round the world]
  function pieces(level, west, south, east, north) {
    const L = LEVELS[level], out = []; for (let j = Math.max(0, Math.floor((south + 90) / L.h)); j <= Math.min(L.ny - 1, Math.floor((north + 90) / L.h)); j++) for (let i = Math.floor((west + 180) / L.w); i <= Math.floor((east + 180) / L.w); i++) out.push([((i % L.nx) + L.nx) % L.nx, j, Math.floor(i / L.nx)]); return out;
  }

  /* Paints the land of some pieces into squares. where(lon, lat, out): to squares; grid: Uint8Array w x h, 1 = water before. touch: also the squares that the coast only touches.
   * list: [{ level, i, j, kind, piece }]. doors: straits that must stay open, [half width in squares, [[lat, lon], ...]] */
  function paint(grid, w, h, list, where, touch) {
    const o = [0, 0], flip = new Uint8Array(w * h); let px = new Float64Array(4096), py = new Float64Array(4096), real = new Uint8Array(4096);
    const full = Q => Int32Array.from([0, 0, Q, 0, Q, Q, 0, Q]);
    for (const z of list) {
      if (!z.kind) continue; const L = LEVELS[z.level], Q = L.Q, W0 = -180 + z.i * L.w, S0 = -90 + z.j * L.h, cut = Q / 32, sets = z.kind === 1 ? [[full(Q)], []] : [z.piece.land, z.piece.water];
      for (let s = 0; s < 2; s++) {
        if (!sets[s].length) continue; let x0 = w, x1 = -1, y0 = h, y1 = -1; const lines = [];
        for (const r of sets[s]) {
          const n = r.length / 2; let m = 0;
          const add = (x, y, isReal) => { if (m + 2 > px.length) { const a = new Float64Array(m * 2 + 8), b = new Float64Array(m * 2 + 8), c = new Uint8Array(m * 2 + 8); a.set(px); b.set(py); c.set(real); px = a; py = b; real = c; } where(W0 + x / Q * L.w, S0 + y / Q * L.h, o); px[m] = o[0]; py[m] = o[1]; real[m++] = isReal; };
          for (let k = 0; k < n; k++) {
            const xa = r[2 * k], ya = r[2 * k + 1], q = (k + 1) % n, xb = r[2 * q], yb = r[2 * q + 1], side = xa === xb && (xa === 0 || xa === Q) || ya === yb && (ya === 0 || ya === Q); add(xa, ya, !side);
            // long edges get points at fixed places, the same in the piece next door, so that no gap opens between the two
            const dx = xb - xa, dy = yb - ya, len = Math.max(Math.abs(dx), Math.abs(dy)); if (len > cut) { const along = Math.abs(dx) >= Math.abs(dy), a = along ? xa : ya, b = along ? xb : yb, up = b > a; for (let c = up ? (Math.floor(a / cut) + 1) * cut : (Math.ceil(a / cut) - 1) * cut; up ? c < b : c > b; c += up ? cut : -cut) { const f = (c - a) / (b - a); add(xa + dx * f, ya + dy * f, !side); } }
          }
          if (!m) continue; let lo = 1e9, hi = -1e9, le = 1e9, ri = -1e9; for (let k = 0; k < m; k++) { if (py[k] < lo) lo = py[k]; if (py[k] > hi) hi = py[k]; if (px[k] < le) le = px[k]; if (px[k] > ri) ri = px[k]; } if (hi < 0 || lo > h || ri < 0 || le > w) continue;
          x0 = Math.min(x0, Math.max(0, Math.floor(le))); x1 = Math.max(x1, Math.min(w - 1, Math.ceil(ri))); y0 = Math.min(y0, Math.max(0, Math.floor(lo))); y1 = Math.max(y1, Math.min(h - 1, Math.ceil(hi)));
          for (let k = 0; k < m; k++) {                              // flip the first square to the right of the edge in every row it crosses
            const q = k + 1 === m ? 0 : k + 1; let xa = px[k], ya = py[k], xb = px[q], yb = py[q]; if (real[k]) lines.push(xa, ya, xb, yb); if (ya === yb) continue; if (ya > yb) { let t = xa; xa = xb; xb = t; t = ya; ya = yb; yb = t; }
            const j1 = Math.min(h - 1, Math.ceil(yb - 0.5) - 1), g = (xb - xa) / (yb - ya); for (let j = Math.max(0, Math.ceil(ya - 0.5)); j <= j1; j++) { const x = Math.ceil(xa + (j + 0.5 - ya) * g - 0.5); if (x < w) flip[j * w + (x < 0 ? 0 : x)] ^= 1; }
          }
        }
        for (let j = y0; j <= y1; j++) { let inside = 0; for (let k = j * w + x0, e = j * w + x1; k <= e; k++) { if (flip[k]) { inside ^= 1; flip[k] = 0; } if (inside) grid[k] = s; } for (let k = j * w + x1 + 1, e = Math.min((j + 1) * w, j * w + x1 + 3); k < e; k++) flip[k] = 0; }
        if (touch && !s) for (let k = 0; k < lines.length; k += 4) {      // every square that the coast runs through
          let x = lines[k], y = lines[k + 1]; const xb = lines[k + 2], yb = lines[k + 3]; if (Math.max(x, xb) < 0 || Math.min(x, xb) >= w || Math.max(y, yb) < 0 || Math.min(y, yb) >= h) continue;
          let i = Math.floor(x), j = Math.floor(y); const ie = Math.floor(xb), je = Math.floor(yb), dx = xb - x, dy = yb - y, si = dx > 0 ? 1 : -1, sj = dy > 0 ? 1 : -1, tx = dx ? Math.abs(1 / dx) : 1e9, ty = dy ? Math.abs(1 / dy) : 1e9; let mx = dx ? (dx > 0 ? i + 1 - x : x - i) * tx : 1e9, my = dy ? (dy > 0 ? j + 1 - y : y - j) * ty : 1e9;
          for (let n = Math.abs(ie - i) + Math.abs(je - j); n >= 0; n--) { if (i >= 0 && j >= 0 && i < w && j < h) grid[j * w + i] = 0; if (mx < my) { i += si; mx += tx; } else { j += sj; my += ty; } }
        }
      }
    }
  }
  // straits that are narrower than the squares are kept open along these lines
  function openDoors(grid, w, h, doors, where, half) {
    const o = [0, 0]; for (const line of doors) for (let k = 1; k < line.length; k++) {
      const [a, b] = line[k - 1], [c, d] = line[k]; where(b, a, o); const x0 = o[0], y0 = o[1]; where(d, c, o); const x1 = o[0], y1 = o[1], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3) + 1; if (Math.max(x0, x1) < 0 || Math.max(y0, y1) < 0 || Math.min(x0, x1) >= w || Math.min(y0, y1) >= h) continue;
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let v = Math.floor(y - half); v <= Math.floor(y + half); v++) for (let u = Math.floor(x - half); u <= Math.floor(x + half); u++) if (u >= 0 && v >= 0 && u < w && v < h) grid[v * w + u] = 1; }
    }
  }

  function heapOf() {
    const K = [], V = []; return { size: () => K.length,
      push(d, k) { let i = K.length; K.push(d); V.push(k); while (i) { const p = i - 1 >> 1; if (K[p] <= d) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = d; V[i] = k; },
      pop() { const top = V[0], d = K.pop(), k = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= d) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = d; V[i] = k; } return top; } };
  }

  /* The shortest way by water between two places, on squares of some kilometres. ends: [[lat, lon], [lat, lon]]. get(level, list of [i, j]) gives the pieces.
   * Gives { way: [[lat, lon], ...], metres } or null. The box grows until there is a way. */
  async function rough(ends, get, doors) {
    let [[la, oa], [lb, ob]] = ends; if (ob - oa > 180) ob -= 360; else if (oa - ob > 180) ob += 360;
    const direct = PLANE.apart(la, oa, lb, ob), mid = Math.cos((la + lb) / 2 * Math.PI / 180);
    for (const grow of [0.35, 1, 2.5, 6, 99]) {
      const pad = Math.max(60000, direct * grow) / 111195, wide = pad / Math.max(0.15, mid), S = Math.max(-78, Math.min(la, lb) - pad), N = Math.min(83, Math.max(la, lb) + pad); let W0 = Math.min(oa, ob) - wide, E0 = Math.max(oa, ob) + wide; const whole = E0 - W0 >= 350; if (whole) { const c = (oa + ob) / 2; W0 = c - 180; E0 = c + 180; }
      // squares in a Mercator map, at most about a million
      const y0 = PLANE.mercY(N), y1 = PLANE.mercY(S), xw = (E0 - W0) / 360, size = Math.max(Math.sqrt(xw * (y1 - y0) / 1.2e6), 250 / 4.0075e7 / mid), w = Math.ceil(xw / size), h = Math.ceil((y1 - y0) / size), grid = new Uint8Array(w * h).fill(1);
      const level = size * 4.0075e7 * mid > 12000 ? 0 : 1, list = await get(level, pieces(level, W0, S, E0, N)), turn = z => (z.turn || 0) * 360; let far = 0; const where = (lon, lat, o) => { o[0] = (lon + far - W0) / 360 / size; o[1] = (PLANE.mercY(lat) - y0) / size; };
      for (const t of new Set(list.map(turn))) { far = t; paint(grid, w, h, list.filter(z => turn(z) === t), where, false); } for (const t of whole ? [-360, 0, 360] : [Math.round(((W0 + E0) / 2) / 360) * 360, 0]) { far = t; openDoors(grid, w, h, doors || [], where, 0.8); }
      far = 0; const cell = (lat, lon) => { const o = [0, 0]; where(lon, lat, o); return [Math.min(w - 1, Math.max(0, o[0] | 0)), Math.min(h - 1, Math.max(0, o[1] | 0))]; };
      // the open water nearest to each end that belongs to a large piece of water
      const [ax, ay] = cell(la, oa), [bx, by] = cell(lb, ob), comp = new Int32Array(w * h).fill(-1), sizes = [], stack = new Int32Array(w * h); for (let s = 0; s < w * h; s++) if (grid[s] && comp[s] < 0) { let n = 0, top = 0; stack[top++] = s; comp[s] = sizes.length; while (top) { const k = stack[--top], i = k % w, j = k / w | 0; n++; for (let q = 0; q < 4; q++) { const u = i + (q === 0) - (q === 1), v = j + (q === 2) - (q === 3); if (u < 0 || v < 0 || u >= w || v >= h) continue; const m = v * w + u; if (grid[m] && comp[m] < 0) { comp[m] = sizes.length; stack[top++] = m; } } } sizes.push(n); }
      const near = (x, y) => { const best = new Map(), r = Math.min(90, Math.ceil(60000 / (size * 4.0075e7 * mid)) + 3); for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { const c = comp[j * w + i]; if (c < 0 || sizes[c] < 60) continue; const d = Math.hypot(i - x, j - y); if (!best.has(c) || best.get(c)[0] > d) best.set(c, [d, j * w + i]); } return best; };
      const from = near(ax, ay), to = near(bx, by); let pick = null; for (const [c, [d, k]] of from) if (to.has(c)) { const [e, m] = to.get(c); if (!pick || d + e < pick[0]) pick = [d + e, k, m]; } if (!pick) { if (grow === 99) return null; continue; }
      // shortest way: A* with the scale of the Mercator map in every row
      const [, start, goal] = pick, D = new Float64Array(w * h).fill(Infinity), P = new Int32Array(w * h).fill(-1), scale = Float64Array.from({ length: h }, (_, j) => Math.cos(PLANE.latOf(y0 + (j + 0.5) * size) * Math.PI / 180) * size * 4.0075e7), low = Math.min(...scale), gx = goal % w, gy = goal / w | 0, heap = heapOf();
      const done = new Uint8Array(w * h), guess = (i, j) => { const a = Math.abs(i - gx), b = Math.abs(j - gy); return low * 0.96 * (Math.max(a, b) + 0.414 * Math.min(a, b)); }; D[start] = 0; heap.push(0, start);
      while (heap.size()) { const k = heap.pop(); if (done[k]) continue; done[k] = 1; if (k === goal) break; const i = k % w, j = k / w | 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v) continue; const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= w || b >= h) continue; const m = b * w + a; if (!grid[m] || done[m]) continue; const near = u && v && !(grid[j * w + a] && grid[b * w + i]); if (near) continue; const d = D[k] + scale[j] * (u && v ? 1.41421 : 1); if (d < D[m]) { D[m] = d; P[m] = k; heap.push(d + guess(a, b), m); } } }
      if (D[goal] === Infinity) { if (grow === 99) return null; continue; } const edge = []; const way = []; for (let k = goal; k >= 0; k = P[k]) { const i = k % w, j = k / w | 0; way.push([PLANE.latOf(y0 + (j + 0.5) * size), W0 + (i + 0.5) * size * 360]); if (!whole && (i < 2 || j < 2 || i > w - 3 || j > h - 3)) edge.push(k); }
      if (edge.length > 6 && grow < 99) continue;                        // it creeps along the edge of the box: look at a larger one
      return { way: way.reverse(), metres: D[goal], square: size * 4.0075e7 * mid };
    }
    return null;
  }

  /* How large the chart must be: { plane, w, h, cell, level }. way: from rough(), ends: the two places. */
  function frame(ends, r, most = 19.5e6) {
    let pts = [...ends, ...(r ? r.way : [])]; const lon0 = pts[0][1]; pts = pts.map(([a, b]) => [a, b - lon0 > 180 ? b - 360 : lon0 - b > 180 ? b + 360 : b]);
    const lat = pts.map(p => p[0]), lon = pts.map(p => p[1]), mid = [(Math.min(...lat) + Math.max(...lat)) / 2, (Math.min(...lon) + Math.max(...lon)) / 2], P = PLANE.around(mid[0], mid[1], 0, 0), q = pts.map(p => P.toXY(p[0], p[1])), x = q.map(p => p[0]), y = q.map(p => p[1]);
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y), long = r ? r.metres : Math.hypot(x1 - x0, y1 - y0), pad = Math.max(12000, Math.min(400000, 0.14 * long + 6000)), W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad;
    const cell = [25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1250, 1500, 2000].find(c => W / c * H / c <= most) || 2500, w = Math.ceil(W / cell / 12) * 12, h = Math.ceil(H / cell / 12) * 12, [la, lo] = P.toLL((x0 + x1) / 2, (y0 + y1) / 2);
    return { plane: PLANE.around(la, lo, w * cell, h * cell), w, h, cell, level: cell <= 400 ? 2 : 1 };
  }
  // the box in degrees that covers a frame
  function box(f) { let W = 1e9, E = -1e9, S = 90, N = -90; const X = f.w * f.cell, Y = f.h * f.cell, [, mid] = f.plane.toLL(X / 2, Y / 2); for (let k = 0; k <= 40; k++) for (const [x, y] of [[X * k / 40, 0], [X * k / 40, Y], [0, Y * k / 40], [X, Y * k / 40]]) { let [a, b] = f.plane.toLL(x, y); if (b - mid > 180) b -= 360; else if (mid - b > 180) b += 360; W = Math.min(W, b); E = Math.max(E, b); S = Math.min(S, a); N = Math.max(N, a); } return [W, S, E, N]; }

  // The chart itself. list: the pieces of the box. home: { plane, chart, depth } the detailed chart, used where it covers this one.
  function chart(f, list, home) {
    const { w, h, cell, plane } = f, grid = new Uint8Array(w * h).fill(1), where = (lon, lat, o) => { const p = plane.toXY(lat, lon); o[0] = p[0] / cell; o[1] = p[1] / cell; }; paint(grid, w, h, list, where, true);
    const depth = new Uint8Array(w * h); for (let k = 0; k < grid.length; k++) depth[k] = grid[k] ? 7 : 0;
    if (home) {                                                         // real depths, where there are any: the shallowest within the square
      const C = home.chart, reach = cell / 2 / C.cell, B = 16; for (let j0 = 0; j0 < h; j0 += B) for (let i0 = 0; i0 < w; i0 += B) {
        const at = (i, j) => { const [a, b] = plane.toLL(i * cell, j * cell), p = home.plane.toXY(a, b); return [p[0] / C.cell, p[1] / C.cell]; }, a = at(i0, j0), b = at(i0 + B, j0), c = at(i0, j0 + B), d = at(i0 + B, j0 + B); if (Math.max(a[0], b[0], c[0], d[0]) < 2 || Math.max(a[1], b[1], c[1], d[1]) < 2 || Math.min(a[0], b[0], c[0], d[0]) > C.w - 2 || Math.min(a[1], b[1], c[1], d[1]) > C.h - 2) continue;
        for (let j = j0; j < Math.min(h, j0 + B); j++) for (let i = i0; i < Math.min(w, i0 + B); i++) {
          const u = (i + 0.5 - i0) / B, v = (j + 0.5 - j0) / B, x = (1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * c[0] + u * d[0]), y = (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * c[1] + u * d[1]); if (x < 2 || y < 2 || x > C.w - 2 || y > C.h - 2) continue;
          let low = 7; const s = Math.max(1, reach * 0.5); for (let q = y - reach + s / 2; q < y + reach; q += s) for (let p = x - reach + s / 2; p < x + reach; p += s) { const k = home.depth[(Math.min(C.h - 1, Math.max(0, q | 0))) * C.w + Math.min(C.w - 1, Math.max(0, p | 0))]; if (k < low) low = k; } depth[j * w + i] = low;
        }
      }
    }
    return { depth, islands: islands(depth, w, h, cell) };
  }
  // Pieces of land with water all round: [x, y (a point on it), km2], largest first. Land that reaches the edge of the chart is not an island here.
  function islands(depth, w, h, cell) {
    const S = 4, W = Math.floor(w / S), H = Math.floor(h / S), m = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let n = 0; for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) if (depth[(j * S + b) * w + i * S + a] < 2) n++; m[j * W + i] = n > 5 ? 1 : 0; }
    const seen = new Uint8Array(W * H), stack = new Int32Array(W * H), out = []; for (let s = 0; s < W * H; s++) {
      if (!m[s] || seen[s]) continue; let top = 0, n = 0, edge = false, sx = 0, sy = 0; const list = []; stack[top++] = s; seen[s] = 1;
      while (top) { const k = stack[--top], i = k % W, j = k / W | 0; n++; sx += i; sy += j; if (list.length < 4000 || !(n & 63)) list.push(k); if (!i || !j || i === W - 1 || j === H - 1) edge = true; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= W || b >= H) continue; const q = b * W + a; if (m[q] && !seen[q]) { seen[q] = 1; stack[top++] = q; } } }
      if (edge) continue; const cx = sx / n, cy = sy / n; let best = list[0], bd = 1e18; for (const k of list) { const d = (k % W - cx) ** 2 + ((k / W | 0) - cy) ** 2; if (d < bd) { bd = d; best = k; } } out.push([(best % W + 0.5) * S * cell, ((best / W | 0) + 0.5) * S * cell, n * (S * cell) ** 2 / 1e6]);
    }
    return out.sort((a, b) => b[2] - a[2]);
  }
  // how far each square is from land, in squares
  function away(depth, w, h) {
    const n = w * h, near = new Float32Array(n); for (let k = 0; k < n; k++) near[k] = depth[k] ? 1e6 : 0;
    const low = (k, q, d) => { const v = near[q] + d; if (v < near[k]) near[k] = v; }; for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) { if (!near[k]) continue; if (i) low(k, k - 1, 1); if (j) { low(k, k - w, 1); if (i) low(k, k - w - 1, 1.41); if (i < w - 1) low(k, k - w + 1, 1.41); } }
    for (let j = h - 1, k = n - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--, k--) { if (!near[k]) continue; if (i < w - 1) low(k, k + 1, 1); if (j < h - 1) { low(k, k + w, 1); if (i < w - 1) low(k, k + w + 1, 1.41); if (i) low(k, k + w - 1, 1.41); } }
    return near;
  }
  /* The way from one place to another that keeps to the middle of the water, for straits and for the way out of a harbour. from, to: metres on the chart.
   * to may also be a function of square numbers that says where the way may end. Gives { points, metres, narrow: smallest distance to land }, or null. */
  function middle(f, depth, [from, to], love = 1.5) {
    const { w, h, cell } = f, n = w * h, near = away(depth, w, h);
    const D = new Float64Array(n).fill(Infinity), P = new Int32Array(n).fill(-1), done = new Uint8Array(n), wide = 1000 / cell, heap = heapOf();
    const wet = ([x, y]) => { const a = x / cell, b = y / cell; let best = -1, bd = 1e18; for (let r = 0; r < 400 && (best < 0 || r * r < bd); r++) for (let j = Math.floor(b) - r; j <= Math.floor(b) + r; j++) { if (j < 0 || j >= h) continue; const edge = Math.abs(j - Math.floor(b)) === r; for (let i = Math.floor(a) - r; i <= Math.floor(a) + r; i += edge ? 1 : Math.max(1, 2 * r)) { if (i < 0 || i >= w || !depth[j * w + i] || done[j * w + i]) continue; const d = (i + 0.5 - a) ** 2 + (j + 0.5 - b) ** 2; if (d < bd) { bd = d; best = j * w + i; } } } return best; };
    const there = typeof to === 'function' ? to : null; let start = wet(from), goal = there ? -1 : wet(to); if (start < 0 || goal < 0 && !there) return null; D[start] = 0; heap.push(0, start);
    for (let tries = 0; ; tries++) {
      while (heap.size()) { const k = heap.pop(); if (done[k]) continue; done[k] = 1; if (k === goal) break; const i = k % w, j = k / w | 0; if (there && there(i, j)) { goal = k; break; } for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v) continue; const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= w || b >= h) continue; const m = b * w + a; if (!depth[m] || done[m]) continue; const d = D[k] + (u && v ? 1.41421 : 1) * (1 + love * Math.max(0, wide / Math.max(1, near[m]) - 1)); if (d < D[m]) { D[m] = d; P[m] = k; heap.push(d, m); } } }
      // a lake or a pond with no way out: on from the next water, as in Stockholm, where the lake and the sea are a street apart
      if (goal >= 0 || !there || tries > 60 || (start = wet(from)) < 0 || Math.hypot(start % w + 0.5 - from[0] / cell, (start / w | 0) + 0.5 - from[1] / cell) * cell > 6000) break; D[start] = 0; heap.push(0, start);
    }
    if (goal < 0 || D[goal] === Infinity) return null; const way = []; for (let k = goal; k >= 0; k = P[k]) way.push(k); way.reverse(); let narrow = 1e9; for (const k of way) narrow = Math.min(narrow, near[k]);
    // fewer points: never further from the line than a fifth of the way to the land
    const keep = new Uint8Array(way.length), stack = [[0, way.length - 1]], X = k => way[k] % w + 0.5, Y = k => (way[k] / w | 0) + 0.5; keep[0] = keep[way.length - 1] = 1;
    while (stack.length) { const [a, b] = stack.pop(); if (b - a < 2) continue; const ex = X(b) - X(a), ey = Y(b) - Y(a), l = ex * ex + ey * ey || 1; let far = 0, at = -1; for (let k = a + 1; k < b; k++) { const g = Math.max(0, Math.min(1, ((X(k) - X(a)) * ex + (Y(k) - Y(a)) * ey) / l)), d = Math.hypot(X(k) - X(a) - g * ex, Y(k) - Y(a) - g * ey) / Math.max(0.8, near[way[k]] / 5); if (d > far) { far = d; at = k; } } if (far > 1) { keep[at] = 1; stack.push([a, at], [at, b]); } }
    const points = []; for (let k = 0; k < way.length; k++) if (keep[k]) points.push([X(k) * cell, Y(k) * cell]); let metres = 0; for (let k = 1; k < points.length; k++) metres += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]); return { points, metres, narrow: narrow * cell };
  }
  /* A narrow way on a chart with large squares: one point for each block of 12 x 12 squares that the line runs through, so that the points of the route calculation
   * can follow it. line: metres. Gives [[x, y, metres along the line], ...]; the ends are kept. */
  function chain(f, line) {
    const B = 12 * f.cell, out = []; let run = null, sum = 0; const X = f.w * f.cell, Y = f.h * f.cell, near = (x, y) => Math.hypot(x / B - Math.floor(x / B) - 0.5, y / B - Math.floor(y / B) - 0.5), flush = () => { if (run) out.push(run); run = null; };
    for (let k = 1; k < line.length; k++) {
      const [xa, ya] = line[k - 1], [xb, yb] = line[k], L = Math.hypot(xb - xa, yb - ya), n = Math.max(1, Math.ceil(L / f.cell * 2)); for (let i = k > 1 ? 1 : 0; i <= n; i++) {
        const x = xa + (xb - xa) * i / n, y = ya + (yb - ya) * i / n, id = Math.floor(y / B) * 1e5 + Math.floor(x / B); if (x <= 0 || y <= 0 || x >= X || y >= Y) { flush(); continue; }
        const d = near(x, y); if (!run || run.id !== id) { flush(); run = { id, x, y, s: sum + L * i / n, d, n: 1 }; } else { run.n++; if (d < run.d) Object.assign(run, { x, y, s: sum + L * i / n, d }); }
      } sum += L;
    } flush();
    // a block whose corner is only touched can be left out where the ones before and after it are neighbours; the same block twice in a row is one
    const step = (a, b) => Math.max(Math.abs(Math.floor(a.id / 1e5) - Math.floor(b.id / 1e5)), Math.abs(a.id % 1e5 - b.id % 1e5)); for (let k = 1; k + 1 < out.length; k++) if (out[k].n < 5 && step(out[k - 1], out[k + 1]) <= 1) { out.splice(k, 1); k--; }
    const seen = new Map(), list = []; out.forEach(p => { if (seen.has(p.id)) { list.length = seen.get(p.id) + 1; for (const [id, k] of [...seen]) if (k >= list.length) seen.delete(id); } else { seen.set(p.id, list.length); list.push(p); } }); return list.map(p => [(Math.floor(p.x / f.cell) + 0.5) * f.cell, (Math.floor(p.y / f.cell) + 0.5) * f.cell, p.s]);
  }
  // makes water of the squares along such a chain
  function open(depth, f, points, half) { for (let k = 0; k < points.length; k++) { const [xa, ya] = points[Math.max(0, k - 1)], [xb, yb] = points[k], n = Math.ceil(Math.hypot(xb - xa, yb - ya) / f.cell * 3) + 1; for (let i = 0; i <= n; i++) { const x = (xa + (xb - xa) * i / n) / f.cell, y = (ya + (yb - ya) * i / n) / f.cell; for (let v = Math.floor(y - half); v <= Math.floor(y + half); v++) for (let u = Math.floor(x - half); u <= Math.floor(x + half); u++) if (u >= 0 && v >= 0 && u < f.w && v < f.h && depth[v * f.w + u] < 3 && (u + 0.5 - x) ** 2 + (v + 0.5 - y) ** 2 <= (half + 0.3) ** 2) depth[v * f.w + u] = 7; } } }
  const pack = d => { const o = new Uint8Array(Math.ceil(d.length / 2)); for (let i = 0; i < o.length; i++) o[i] = d[2 * i] | (d[2 * i + 1] || 0) << 4; return o; };
  return { LEVELS, decode, kind, pieces, paint, rough, frame, box, chart, islands, middle, chain, open, pack };
}
if (typeof module !== 'undefined') module.exports = makeLand;
