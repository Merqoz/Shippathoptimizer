/* The shortest way by water from any place back to a route, round land and shallows. The helmsman asks for it when he cannot steer straight back.
 *
 *   SIM.wayBack(world, x, y, points, first) gives { points: [[x, y], ...], leg }: the corners of the way, the last one lies on that leg of the route. null: there is no way
 *
 * It spreads out over a net of squares around the boat, and joins the route at a slant: near by, but rather ahead than behind. The wind is not looked at. */
(function (SIM) {
  'use strict';
  const REACH = 120;                                                                             // squares to each side

  // on a chart with large squares she keeps a square more from the land, where that is possible
  SIM.wayBack = (world, x, y, P, first = 0) => (world.chart.world ? find(world, x, y, P, first, world.chart.cell * 1.7) : null) || find(world, x, y, P, first, world.chart.world ? world.chart.cell * 0.8 : 60);
  function find(world, x, y, P, first, keep) {
    const cell = world.chart.cell, step = Math.max(75, cell * 2), n = 2 * REACH + 1, far = new Float32Array(n * n).fill(Infinity), from = new Int32Array(n * n).fill(-1), x0 = x - REACH * step, y0 = y - REACH * step, room = new Float32Array(n * n).fill(-1);
    const deep = i => room[i] < 0 ? (room[i] = world.toShoal(x0 + (i % n) * step, y0 + Math.floor(i / n) * step)) : room[i], start = REACH * n + REACH;
    // the queue: a list for every 20 m of way
    const lists = [], put = (i, d) => { const k = Math.floor(d / 20); (lists[k] || (lists[k] = [])).push(i); }; far[start] = 0; put(start, 0);
    for (let k = 0; k < lists.length; k++) { const list = lists[k]; if (!list) continue; for (let q = 0; q < list.length; q++) { const i = list[q], d = far[i]; if (Math.floor(d / 20) !== k) continue; const a = i % n, b = Math.floor(i / n);
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v || a + u < 0 || b + v < 0 || a + u >= n || b + v >= n) continue; const j = i + u + v * n, w = deep(j); if (w < keep && (w <= deep(i) || deep(i) >= keep)) continue; const e = d + step * (u && v ? 1.4142 : 1) * (w < 3 * keep ? 1.35 : 1); if (e < far[j] - 0.01) { far[j] = e; from[j] = i; put(j, e); } } } lists[k] = null; }      // out of a shallow corner she may go where it gets deeper

    // where to join
    const sum = [0]; for (let k = 1; k < P.length; k++) sum.push(sum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); const all = sum[sum.length - 1]; let best = Infinity, leg = 0, to = null, at = -1;
    for (let k = first; k + 1 < P.length; k++) { const [ax, ay] = P[k], [bx, by] = P[k + 1], L = sum[k + 1] - sum[k], m = Math.max(1, Math.ceil(L / (step * 0.7))); for (let q = 0; q <= m; q++) { const f = q / m, px = ax + (bx - ax) * f, py = ay + (by - ay) * f, a = Math.round((px - x0) / step), b = Math.round((py - y0) / step); if (a < 0 || b < 0 || a >= n || b >= n) continue; const d = far[b * n + a] + 0.5 * (all - sum[k] - L * f); if (d < best) { best = d; leg = k; to = [px, py]; at = b * n + a; } } }
    if (!to) return null;

    // the way as squares, and then only its corners: as far as one can see over deep water
    const path = [to]; for (let i = at; i >= 0 && i !== start; i = from[i]) path.push([x0 + (i % n) * step, y0 + Math.floor(i / n) * step]); path.push([x, y]); path.reverse();
    const clear = ([ax, ay], [bx, by]) => { const L = Math.hypot(bx - ax, by - ay), m = Math.ceil(L / Math.max(25, cell * 0.7)); for (let k = 1; k <= m; k++) if (world.toShoal(ax + (bx - ax) * k / m, ay + (by - ay) * k / m) < keep * 0.75) return false; return true; }, out = [path[0]];
    for (let i = 0; i < path.length - 1;) { let k = path.length - 1; while (k > i + 1 && !clear(path[i], path[k])) k--; out.push(path[k]); i = k; }
    return { points: out, leg };
  }
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
