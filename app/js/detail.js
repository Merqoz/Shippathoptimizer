/* Puts the detailed forecast from fetch.cs on the app's own map grid: 1 km wind with gusts, 800 m current, and the 30 versions of the wind.
 * Each part comes with the position of every point, so it does not matter which map projection the weather service uses. */
const DETAIL = (function () {
  'use strict';
  const RAD = Math.PI / 180, KN = 1.943844, NONE = -32768;

  // column and row in the file for a position, and how much the file's own "east" is turned from true east. Starts from the last answer.
  function finder(B) {
    const { nx, ny, lat, lon } = B; let x = nx / 2, y = ny / 2;
    return (la, lo) => {
      const c = Math.cos(la * RAD); let turn = 0;
      for (let n = 0; n < 40; n++) {
        const i = Math.max(0, Math.min(nx - 2, Math.floor(x))), j = Math.max(0, Math.min(ny - 2, Math.floor(y))), a = x - i, b = y - j, p = j * nx + i;
        const read = f => [(1 - b) * ((1 - a) * f[p] + a * f[p + 1]) + b * ((1 - a) * f[p + nx] + a * f[p + nx + 1]), (1 - b) * (f[p + 1] - f[p]) + b * (f[p + nx + 1] - f[p + nx]), (1 - a) * (f[p + nx] - f[p]) + a * (f[p + nx + 1] - f[p + 1])];
        const [s, sx, sy] = read(lat), [t, tx, ty] = read(lon), det = sx * ty - sy * tx, dx = ((la - s) * ty - (lo - t) * sy) / det, dy = ((lo - t) * sx - (la - s) * tx) / det;
        x += Math.max(-25, Math.min(25, dx)); y += Math.max(-25, Math.min(25, dy)); turn = Math.atan2(sx, tx * c); if (Math.abs(dx) + Math.abs(dy) < 1e-3) break;
      }
      return [x, y, turn];
    };
  }

  // four neighbours with their weights for each point of the target grid, and how to turn the arrows onto the map
  function plan(B, t, chart) {
    const at = finder(B), n = t.nx * t.ny, idx = new Int32Array(n * 4), w = new Float32Array(n * 4), cos = new Float32Array(n), sin = new Float32Array(n); let inside = 0;
    for (let j = 0, k = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++, k++) {
      const [lat, lon] = GEO.toLatLon(chart.west + t.x0 + i * t.step, chart.north - t.y0 - j * t.step), [x, y, own] = at(lat, lon), turn = GEO.convergence(lat, lon) + (B.own ? own : 0);
      cos[k] = Math.cos(turn); sin[k] = Math.sin(turn); if (!(x >= -0.5 && y >= -0.5 && x <= B.nx - 0.5 && y <= B.ny - 0.5)) continue; inside++;
      const a = Math.max(0, Math.min(B.nx - 2, Math.floor(x))), b = Math.max(0, Math.min(B.ny - 2, Math.floor(y))), fx = Math.max(0, Math.min(1, x - a)), fy = Math.max(0, Math.min(1, y - b));
      [[a, b, (1 - fx) * (1 - fy)], [a + 1, b, fx * (1 - fy)], [a, b + 1, (1 - fx) * fy], [a + 1, b + 1, fx * fy]].forEach(([c, r, q], z) => { idx[k * 4 + z] = r * B.nx + c; w[k * 4 + z] = q; });
    }
    if (inside < 0.98 * n) throw new Error('The forecast does not cover the whole chart.');
    return { idx, w, cos, sin };
  }

  // numbers of one part: whole hundredths, stored as differences
  async function numbers(text, unzip) { const b = await unzip(text), d = new Int16Array(b.buffer, b.byteOffset, b.length / 2); return d; }
  const floats = async (text, unzip) => { const b = await unzip(text); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  function undo(d, layers) { for (let p = 0; p < d.length; p += layers) { let a = 0; for (let t = 0; t < layers; t++) { a = (a + d[p + t]) << 16 >> 16; d[p + t] = a; } } return d; }

  async function open(o, unzip, layers) {
    const B = { ...o, lat: await floats(o.lat, unzip), lon: await floats(o.lon, unzip) }, n = o.nx * o.ny; if (B.lat.length !== n || B.lon.length !== n) throw new Error('A part of the forecast is incomplete.');
    for (const k of ['u', 'v', 's']) if (o[k]) { B[k] = undo(await numbers(o[k], unzip), layers); if (B[k].length !== n * layers) throw new Error('A part of the forecast is incomplete.'); } return B;
  }

  // One part on the target grid, every hour from "start". names: ['u','v'] or ['s'].
  function put(B, t, chart, start, hours, names, sea) {
    const p = plan(B, t, chart), n = t.nx * t.ny, T = B.times.length, out = names.map(() => new Float32Array(n * hours)), have = new Uint8Array(n), arrows = names.length > 1;
    // where each hour lies between the moments of the file
    const pos = Array.from({ length: hours }, (_, h) => { const at = start + h; let i = 0; while (i < T - 2 && B.times[i + 1] <= at) i++; return [i, Math.max(0, Math.min(1, (at - B.times[i]) / (B.times[i + 1] - B.times[i])))]; }), f = names.map(() => new Float64Array(T));
    for (let k = 0; k < n; k++) {
      let sum = 0; for (const a of f) a.fill(0);
      for (let z = 0; z < 4; z++) { const q = p.w[k * 4 + z], a = p.idx[k * 4 + z] * T; if (!q || B[names[0]][a] === NONE) continue; sum += q; names.forEach((c, i) => { const s = B[c], g = f[i]; for (let h = 0; h < T; h++) g[h] += q * s[a + h]; }); }
      if (sum < 0.2) continue; have[k] = 1; const e = KN / 100 / sum;
      for (let h = 0; h < hours; h++) {
        const [i, w] = pos[h], a = (f[0][i] * (1 - w) + f[0][i + 1] * w) * e; if (!arrows) { out[0][k * hours + h] = a; continue; }
        const b = (f[1][i] * (1 - w) + f[1][i + 1] * w) * e; out[0][k * hours + h] = a * p.cos[k] - b * p.sin[k]; out[1][k * hours + h] = a * p.sin[k] + b * p.cos[k];
      }
    }
    if (sea) GRIB.spread(out[0], out[1], have, t, hours);
    const g = { nx: t.nx, ny: t.ny, step: t.step, x0: t.x0, y0: t.y0, hours, have }; names.forEach((c, i) => { g[c] = out[i]; }); return g;
  }

  /* Wind (with gusts) and current for the same hours. Either can be a finished field from GRIB.forecast instead: { start, hours, field }. */
  const WIND = { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 }, SEA = { nx: 96, ny: 197, step: 800, x0: 0, y0: 0 };
  async function forecast(L, chart, unzip) {
    const w = await open(L.wind, unzip, L.wind.times.length), c = await open(L.current, unzip, L.current.times.length), g = L.gust ? await open(L.gust, unzip, L.gust.times.length).catch(() => null) : null;
    const ends = [w, c], start = Math.ceil(Math.max(...ends.map(b => b.times[0])) - 1e-6), stop = Math.floor(Math.min(...ends.map(b => b.times[b.times.length - 1])) + 1e-6), hours = stop - start + 1;
    if (!(hours >= 12)) throw new Error('Wind and current cover fewer than 12 hours together.');
    return { start: start * 36e5, hours, wind: put(w, WIND, chart, start, hours, ['u', 'v']), gust: g && put(g, WIND, chart, start, hours, ['s']), current: put(c, SEA, chart, start, hours, ['u', 'v'], true) };
  }

  /* The versions: how far each one lies from the average of them all, on a 2.5 km grid at the hours of the file. start: ms since 1970 */
  async function versions(M, chart, unzip, start) {
    const t = { nx: 32, ny: 64, step: 2500, x0: 0, y0: 0 }, T = M.times.length, N = M.members, B = await open(M, unzip, T * N), p = plan(B, t, chart), n = t.nx * t.ny, u = new Float32Array(N * n * T), v = new Float32Array(N * n * T), a = new Float64Array(T * N), b = new Float64Array(T * N);
    for (let k = 0; k < n; k++) {
      a.fill(0); b.fill(0); let sum = 0;
      for (let z = 0; z < 4; z++) { const q = p.w[k * 4 + z], o = p.idx[k * 4 + z] * T * N; if (!q || B.u[o] === NONE) continue; sum += q; for (let l = 0; l < T * N; l++) { a[l] += q * B.u[o + l]; b[l] += q * B.v[o + l]; } }
      if (sum < 0.2) continue; const e = KN / 100 / sum;
      for (let h = 0; h < T; h++) {
        let ma = 0, mb = 0; for (let m = 0; m < N; m++) { ma += a[h * N + m]; mb += b[h * N + m]; } ma /= N; mb /= N;
        for (let m = 0; m < N; m++) { const x = (a[h * N + m] - ma) * e, y = (b[h * N + m] - mb) * e, o = (m * n + k) * T + h; u[o] = x * p.cos[k] - y * p.sin[k]; v[o] = x * p.sin[k] + y * p.cos[k]; }
      }
    }
    return { kind: 'met', members: N, ...t, times: M.times.map(h => h - start / 36e5), u, v };
  }

  return { forecast, versions, put, finder };
})();
if (typeof module !== 'undefined') { module.exports = DETAIL; if (typeof GEO === 'undefined') global.GEO = require('./geo.js'); if (typeof GRIB === 'undefined') global.GRIB = require('./grib.js'); }
