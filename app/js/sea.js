/* Gusts and waves. Where the weather service gives them they are used; everywhere else they are estimated from the wind, from the open water
 * the wind blows over (waves) and from how much land there is around (gusts). Estimates are marked, so that the app can say so. */
const SEASTATE = (function () {
  'use strict';
  const G = 9.81, KN = 1.943844, OPEN = 300000, MASK = 8, RAYS = 24;                                // rays 15 degrees apart

  // land and sea in squares of 200 m
  function mask(chart) {
    const w = chart.w / MASK | 0, h = chart.h / MASK | 0, m = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let n = 0; for (let b = 1; b < MASK; b += 2) for (let a = 1; a < MASK; a += 2) if (chart.depth[(j * MASK + b) * chart.w + i * MASK + a]) n++; m[j * w + i] = n >= 8 ? 1 : 0; }
    return { w, h, m, cell: MASK * chart.cell };
  }

  // how far the water reaches in each direction (0 = north, clockwise), in metres. Outside the chart the open sea lies to the west.
  function reach(M, x, y) {
    const out = new Float32Array(RAYS), wide = M.w * M.cell, high = M.h * M.cell;
    for (let r = 0; r < RAYS; r++) {
      const a = r * 2 * Math.PI / RAYS, dx = Math.sin(a) * M.cell, dy = -Math.cos(a) * M.cell; let px = x, py = y, n = 0;
      for (; ; n++) {
        px += dx; py += dy; const i = px / M.cell | 0, j = py / M.cell | 0;
        if (px < 0) { n = OPEN / M.cell; break; }
        if (py < 0 || py >= high) { n += (px < (py < 0 ? 12000 : 22000) ? 200000 : 8000) / M.cell; break; }
        if (px >= wide || !M.m[j * M.w + i]) break;
      }
      out[r] = Math.min(OPEN, (n + 0.5) * M.cell);
    }
    const even = new Float32Array(RAYS);                                 // waves also come from the sides of the wind, up to 45 degrees
    for (let r = 0; r < RAYS; r++) { let s = 0, q = 0; for (let k = -3; k <= 3; k++) { const c = Math.cos(k * 2 * Math.PI / RAYS); s += out[(r + k + RAYS) % RAYS] * c * c; q += c; } even[r] = s / q; }
    return even;
  }

  // significant wave height (m) for wind u (m/s) over f metres of open water: Kahma and Calkoen 1992, never more than a fully grown sea
  const grown = (u, f) => u < 0.5 ? 0 : 4 * Math.sqrt(Math.min(3.64e-3, 5.2e-7 * Math.pow(G * f / (u * u), 0.9))) * u * u / G;
  // hours the wind must blow before the waves are as high as the open water allows (Shore Protection Manual)
  const needs = (u, f) => { const a = 0.71 * Math.pow(u, 1.23); return 68.8 * Math.pow(G * f / (a * a), 2 / 3) * a / G / 3600; };

  /* Both on the grid 'spec', every hour. gust and wave: what the weather service gave, or null. */
  function make(chart, wind, read, spec, gust, wave) {
    const M = mask(chart), { nx, ny, step, x0, y0 } = spec, hours = wind.hours, n = nx * ny, H = new Float32Array(n * hours), S = new Float32Array(n * hours), sp = new Float64Array(hours), sum = new Float64Array(hours + 1), dir = new Float64Array(hours);
    // land within 3 km
    const acc = new Int32Array((M.w + 1) * (M.h + 1)); for (let j = 0; j < M.h; j++) for (let i = 0, s = 0; i < M.w; i++) { s += 1 - M.m[j * M.w + i]; acc[(j + 1) * (M.w + 1) + i + 1] = acc[j * (M.w + 1) + i + 1] + s; }
    const land = (x, y) => { const c = (v, m) => Math.max(0, Math.min(m, v)), i = x / M.cell | 0, j = y / M.cell | 0, r = 15, a = c(i - r, M.w), b = c(i + r + 1, M.w), p = c(j - r, M.h), q = c(j + r + 1, M.h), W = M.w + 1; return b > a && q > p ? (acc[q * W + b] - acc[p * W + b] - acc[q * W + a] + acc[p * W + a]) / ((b - a) * (q - p)) : 0; };
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      const x = x0 + i * step, y = y0 + j * step, share = land(x, y); sum[0] = 0;
      for (let h = 0; h < hours; h++) { const [u, v] = read(wind, x, y, h); sp[h] = Math.hypot(u, v); dir[h] = Math.atan2(-u, -v); sum[h + 1] = sum[h] + sp[h] / KN; }
      for (let h = 0; h < hours; h++) { const e = sp[h] * (1.25 + 0.3 * share), g = gust ? gust.s[k * hours + h] : 0; S[k * hours + h] = g > 0 ? Math.max(g, sp[h]) : e; }
      // the nearest water, up to 1.2 km away: a point on a small island counts as the sea beside it
      let bx = -1, by = -1, bd = 1e9; const ci = x / M.cell | 0, cj = y / M.cell | 0; for (let b = -6; b <= 6; b++) for (let a = -6; a <= 6; a++) { const p = Math.min(M.w - 1, Math.max(0, ci + a)), q = Math.min(M.h - 1, Math.max(0, cj + b)), d = a * a + b * b; if (d < bd && M.m[q * M.w + p]) { bd = d; bx = (p + 0.5) * M.cell; by = (q + 0.5) * M.cell; } }
      if (bx < 0) continue; const F = reach(M, bx, by);
      for (let h = 0; h < hours; h++) {
        const q = (dir[h] / (2 * Math.PI) * RAYS + RAYS) % RAYS, r = q | 0, f = F[r] + (F[(r + 1) % RAYS] - F[r]) * (q - r), u = sp[h] / KN; if (u < 0.5) continue;
        const back = Math.max(1, Math.min(18, needs(Math.max(3, u), f))), from = h + 1 - back, mean = from >= 0 ? (sum[h + 1] - sum[from | 0] - (from - (from | 0)) * sp[from | 0] / KN) / back : (sum[h + 1] - from * sp[0] / KN) / back;
        H[k * hours + h] = grown(mean, f);
      }
    }
    if (wave) {                                                          // the forecast at sea, the estimate in the fjords, evenly mixed in between
      const near = new Float32Array(n).fill(99), t = wave.have; for (let k = 0; k < n; k++) if (t[k]) near[k] = 0;
      for (let again = 0; again < 7; again++) for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (i + a >= 0 && j + b >= 0 && i + a < nx && j + b < ny) near[k] = Math.min(near[k], near[k + a + b * nx] + 1);
      for (let k = 0; k < n; k++) { const w = Math.max(0, 1 - near[k] / 4); if (w > 0) for (let h = 0; h < hours; h++) H[k * hours + h] += w * (wave.s[k * hours + h] - H[k * hours + h]); }
    }
    const g = { nx, ny, step, x0, y0, hours }; return { gust: { ...g, s: S, kind: gust ? 'met' : 'estimate' }, wave: { ...g, s: H, kind: wave ? 'met' : 'estimate' } };
  }

  return { make, grown, needs, reach, mask };
})();
if (typeof module !== 'undefined') module.exports = SEASTATE;
