/* Which oil a large ship burns, and where: heavy oil in open water, gas oil near land. No page in here; the planner and the tests use it.
 *
 * Heavy oil is what is left when crude oil is refined. It is cheap, but it holds a lot of sulphur. So there are rules for it:
 *   scrubber     a ship that washes her exhaust gas may burn it everywhere. But the dirty water from the washing may not go into the sea near land: Denmark, Sweden and Finland forbid it
 *                within 12 nautical miles since July 2025, and the countries round the north-east Atlantic, Norway too, in harbours and inner waters from July 2027. So such ships change to gas oil near land
 *   no scrubber  in the emission control areas (MARPOL, annex VI) oil may hold 0.10 % sulphur, and that is gas oil. Outside them 0.50 %
 * Here the captain chooses how far from land open water begins. He changes back before he comes nearer than that, and he does not change at all for less than ten miles:
 * the change takes about an hour, because heavy oil must be hot before it runs. */
function makeOil() {
  'use strict';
  const NM = 1852, LEAST = 10 * NM, AGAIN = 1.04;
  /* The emission control areas: [name, from when on the sulphur counts, corners (latitude, longitude)]. The lines over land go anywhere on the land. North Sea, Baltic and Mediterranean are as the convention has them.
   * The others reach 200 nautical miles out, and here their edge is right to about 20 miles. */
  const AREAS = [
    ['the North Sea and the Baltic', 0, [[62, -4], [62, 12], [66.5, 18], [66.5, 26], [60.5, 31], [59, 31], [53.5, 24], [53, 15], [50, 6], [48.4, 2], [48.5, -5], [50.2, -5], [50.5, -4.5], [51.5, -1.8], [53.5, -1.8], [55.6, -3.9], [57.5, -4.4], [58.5, -4]]],
    ['the Mediterranean', 0, [[36.3, -5.6], [35.7, -5.6], [34, -5], [33, 8], [30.5, 10], [29.5, 19], [30.5, 30], [30.8, 34], [34, 37], [37.3, 37], [37, 30], [39, 28], [40.2, 30], [41, 30], [41, 26], [41.5, 23], [43, 19.5], [45, 16], [46, 14.2], [46, 12], [44.5, 10.5], [45, 8], [44, 7], [44, 4], [43.6, 2.5], [42, 2], [41, 0], [39, -1.5], [37.5, -3], [36.9, -5]]],
    ['the Norwegian Sea', Date.UTC(2027, 2, 1), [[62, 1.4], [63.9, -0.5], [64.6, 0.9], [65.6, 1.7], [66.6, 2.7], [67.6, 3.4], [68.8, 5.2], [70, 7.3], [71.2, 10.2], [72.2, 13.8], [73, 18], [73.9, 22], [74.4, 26], [74, 31], [73.3, 36], [70.3, 32.1], [69.9, 31.2], [69.7, 30.8], [69, 28], [68, 20], [66, 15.5], [64, 13], [62, 12]]],
    ['the coast of North America', 0, [[60, -64.2], [60, -56.7], [57.8, -55], [56.8, -52.4], [54.5, -49.9], [52, -48.3], [50, -46.9], [47.5, -46.7], [45, -47.6], [43.2, -50], [42, -54.5], [41, -58], [40.6, -62], [40.4, -66], [38.5, -69.5], [37, -71.3], [35.5, -71.4], [33.5, -73.5], [32, -75.5], [30.5, -76.5], [29.5, -76.6], [27.5, -78.9], [25.5, -79.4], [24.6, -79.8], [24, -81.5], [23.8, -83.2], [25.2, -86.3], [25.7, -88.5], [25.9, -91.5], [25.9, -97.5], [30, -98], [40, -90], [49, -80], [52, -72], [55, -66], [58, -63.8]]],
    ['the coast of North America', 0, [[32.5, -117.1], [31.1, -118.6], [30.6, -121.8], [32, -123.4], [34.5, -124.8], [37, -126.8], [40, -128.7], [43, -129.2], [46, -129.6], [48.5, -130.5], [51, -134.5], [53.5, -138.5], [56, -141], [57, -144], [56.5, -148], [56, -152], [55, -156], [56, -158], [58.5, -157], [62, -152], [60.5, -140], [57, -132], [52, -126], [45, -121], [36, -119]]],
    ['the coast of North America', 0, [[26, -163], [26, -157], [22, -151.5], [17.5, -151.7], [15.5, -155], [17, -160], [21, -164.2]]],
    ['the American Caribbean', 0, [[21, -68], [21.3, -65.5], [19.5, -64.5], [18.2, -64.3], [17.3, -64.4], [15.2, -65], [14.9, -67], [16, -68.3], [18.2, -68]]],
    ['the Canadian Arctic', Date.UTC(2027, 2, 1), [[60, -64.2], [60, -56.7], [62, -57.5], [66, -57.7], [70, -60], [73, -66], [75.5, -73], [78, -74], [82, -61], [85, -70], [85, -125], [78, -141], [69.6, -141], [66, -120], [60, -95]]]
  ];
  // in which of them a place lies, at a time (milliseconds), or null
  function area(lat, lon, ms) { for (const [name, since, ring] of AREAS) { if (since > ms) continue; let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (a > lat !== c > lat && lon < (d - b) * (lat - a) / (c - a) + b) inside = !inside; } if (inside) return name; } return null; }

  /* How far it is to the nearest land, for every place on a chart. depth: 0 where there is land. Gives (x, y) => metres. Squares of about 400 m, larger ones on very large charts */
  function offing(chart, depth) {
    const { w, h, cell } = chart, S = Math.max(1, Math.round(400 / cell), Math.ceil(Math.sqrt(w * h / 1e6))), nx = Math.ceil(w / S), ny = Math.ceil(h / S), far = new Float64Array(nx * ny).fill(1e12); let any = false;
    for (let y = 0; y < h; y++) { const row = (y / S | 0) * nx; for (let x = 0, k = y * w; x < w; x++, k++) if (!depth[k]) { far[row + (x / S | 0)] = 0; any = true; } }
    // the square of the distance to the nearest square with land, first along the rows and then along the columns (Felzenszwalb and Huttenlocher, 2012)
    const most = Math.max(nx, ny), f = new Float64Array(most), v = new Int32Array(most), z = new Float64Array(most + 1), line = (at, step, n) => { for (let i = 0; i < n; i++) f[i] = far[at + i * step]; let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20; for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; far[at + q * step] = (q - v[k]) ** 2 + f[v[k]]; } };
    if (any) { for (let j = 0; j < ny; j++) line(j * nx, 1, nx); for (let i = 0; i < nx; i++) line(i, nx, ny); } const size = S * cell, m = new Float32Array(nx * ny); for (let k = 0; k < m.length; k++) m[k] = Math.sqrt(far[k]) * size;
    return (x, y) => { const u = Math.max(0, Math.min(nx - 1.001, x / size - 0.5)), q = Math.max(0, Math.min(ny - 1.001, y / size - 0.5)), i = u | 0, j = q | 0, a = u - i, b = q - j, k = j * nx + i, r = nx > 1 ? 1 : 0, d = ny > 1 ? nx : 0; return (m[k] * (1 - a) + m[k + r] * a) * (1 - b) + (m[k + d] * (1 - a) + m[k + d + r] * a) * b; };
  }

  /* What she burns along a line of points.  rule: 'open' (in open water, with a scrubber), 'areas' (in open water outside the emission control areas), 'never'.
   * miles: where open water begins, off: from offing(), place: (x, y) => [latitude, longitude], ms: when she starts.
   * Gives { at: metres => 'gas' or 'heavy', list: [{ from, to (metres), kind, x, y }], open: nautical miles in open water, off: the most that she is from land (metres), areas: names of the areas that she comes through } */
  function plan(points, { rule, miles, off, place, ms = 0 }) {
    const sum = [0]; for (let i = 1; i < points.length; i++) sum.push(sum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])); const whole = sum[sum.length - 1], n = Math.max(1, Math.min(6000, Math.ceil(whole / 400))), step = whole / n, spot = s => { let i = 1; while (i + 1 < sum.length && sum[i] < s) i++; const f = (s - sum[i - 1]) / (sum[i] - sum[i - 1] || 1); return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * f, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * f]; };
    let list = [], far = 0, open = 0, on = false, k = 1; const names = new Set(); for (let j = 0; j < n; j++) {
      const s = (j + 0.5) * step; while (k + 1 < sum.length && sum[k] < s) k++; const f = (s - sum[k - 1]) / (sum[k] - sum[k - 1] || 1), x = points[k - 1][0] + (points[k][0] - points[k - 1][0]) * f, y = points[k - 1][1] + (points[k][1] - points[k - 1][1]) * f, d = off(x, y), limit = miles * NM; far = Math.max(far, d); const name = rule === 'areas' ? area(...place(x, y), ms) : null; if (name) names.add(name); if (d >= limit) open += step / NM;
      on = rule !== 'never' && !name && d >= limit * (on ? 1 : AGAIN); const kind = on ? 'heavy' : 'gas', last = list[list.length - 1]; if (last && last.kind === kind) last.to = s + step / 2; else list.push({ from: s - step / 2, to: s + step / 2, kind });
    }
    // not for a short stretch
    list = list.reduce((l, q) => { const kind = q.kind === 'heavy' && q.to - q.from < LEAST ? 'gas' : q.kind, last = l[l.length - 1]; if (last && last.kind === kind) last.to = q.to; else l.push({ ...q, kind }); return l; }, []); for (const q of list) [q.x, q.y] = spot(q.from); if (list.length) list[list.length - 1].to = whole;
    return { at: s => { for (const q of list) if (s <= q.to) return q.kind; return list.length ? list[list.length - 1].kind : 'gas'; }, list, open, off: far, areas: [...names] };
  }
  return { AREAS, area, offing, plan };
}
if (typeof module !== 'undefined') module.exports = makeOil;
