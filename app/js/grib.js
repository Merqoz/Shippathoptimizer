/* Reads GRIB files (editions 1 and 2, plain packing) and puts wind and current on the app's own map grid.
 * Written for MET Norway's yacht files: https://api.met.no/weatherapi/gribfiles/1.1/documentation */
const GRIB = (function () {
  'use strict';
  const RAD = Math.PI / 180, KN = 1.943844;

  function ibm(b, o) {
    const m = b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]; if (!m) return 0;
    return (b[o] & 128 ? -1 : 1) * m * Math.pow(16, (b[o] & 127) - 64) / 16777216;
  }
  // sign-and-size whole numbers, as GRIB stores them
  const sm = (b, o, n) => { let v = b[o] & 127; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return b[o] & 128 ? -v : v; };
  const un = (b, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[o + i]; return v; };

  function unpack(b, o, bits, count, R, E, D, map) {
    const out = new Float32Array(count), s = Math.pow(2, E), d = Math.pow(10, -D);
    let acc = 0, have = 0;
    for (let i = 0; i < count; i++) {
      if (map && !(b[map + (i >> 3)] >> (7 - (i & 7)) & 1)) { out[i] = NaN; continue; }
      let v = 0;
      if (bits) {
        while (have < bits) { acc = acc * 256 + b[o++]; have += 8; }
        const rest = Math.pow(2, have - bits); v = Math.floor(acc / rest); acc -= v * rest; have -= bits;
      }
      out[i] = (R + v * s) * d;
    }
    return out;
  }

  function edition1(b, o) {
    let p = o + 8; const pds = p, flags = b[p + 7], end = o + un(b, o + 4, 3);
    const century = b[p + 24], unit = b[p + 17], tri = b[p + 20];
    const hoursPer = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12, 13: 0.25, 14: 0.5, 254: 1 / 3600 }[unit]; if (!hoursPer) return [end, null];
    const lead = tri === 10 ? un(b, p + 18, 2) : tri >= 2 && tri <= 5 ? b[p + 19] : b[p + 18];
    const time = Date.UTC((century - 1) * 100 + b[p + 12], b[p + 13] - 1, b[p + 14], b[p + 15], b[p + 16]) + lead * hoursPer * 36e5;
    const m = { time, param: b[p + 8], table: b[p + 3], discipline: -1, levelType: b[p + 9], level: un(b, p + 10, 2) }, D = sm(b, p + 26, 2);
    p += un(b, p, 3);
    if (!(flags & 128)) return [end, null];
    const g = p, type = b[g + 5], G = m.grid = { type: { 0: 'latlon', 10: 'rotated', 3: 'lambert', 5: 'stereo' }[type], nx: un(b, g + 6, 2), ny: un(b, g + 8, 2),
      la1: sm(b, g + 10, 3) / 1000, lo1: sm(b, g + 13, 3) / 1000, own: !!(b[g + 16] & 8), R: 6367470 };
    if (!G.type) return [end, null];
    if (type === 0 || type === 10) {
      G.la2 = sm(b, g + 17, 3) / 1000; G.lo2 = sm(b, g + 20, 3) / 1000; G.scan = b[g + 27];
      if (type === 10) { G.pla = sm(b, g + 32, 3) / 1000; G.plo = sm(b, g + 35, 3) / 1000; G.pan = ibm(b, g + 38); }
    } else {
      G.lov = sm(b, g + 17, 3) / 1000; G.dx = un(b, g + 20, 3); G.dy = un(b, g + 23, 3); G.scan = b[g + 27];
      if (type === 3) { G.l1 = sm(b, g + 28, 3) / 1000; G.l2 = sm(b, g + 31, 3) / 1000; } else G.lad = 60;
    }
    p += un(b, p, 3);
    let map = 0; if (flags & 64) { map = p + 6; p += un(b, p, 3); }
    if (b[p + 3] & 0xC0) return [end, null];
    m.values = unpack(b, p + 11, b[p + 10], G.nx * G.ny, ibm(b, p + 6), sm(b, p + 4, 2), D, map);
    return [end, m];
  }

  function edition2(b, o) {
    const end = o + un(b, o + 8, 8), dv = new DataView(b.buffer, b.byteOffset), out = [], disc = b[o + 6];
    let p = o + 16, ref = 0, G = null, prod = null, R = 0, E = 0, D = 0, bits = -1, map = 0;
    while (p < end - 4) {
      const len = un(b, p, 4), s = b[p + 4];
      if (s === 1) ref = Date.UTC(un(b, p + 12, 2), b[p + 14] - 1, b[p + 15], b[p + 16], b[p + 17], b[p + 18]);
      if (s === 3) {
        const t = un(b, p + 12, 2), type = { 0: 'latlon', 1: 'rotated', 20: 'stereo', 30: 'lambert' }[t]; G = null;
        if (type) {
          G = { type, nx: un(b, p + 30, 4), ny: un(b, p + 34, 4), R: b[p + 14] === 6 ? 6371229 : b[p + 14] === 0 ? 6367470 : 6371200 };
          if (t < 2) {
            Object.assign(G, { la1: sm(b, p + 46, 4) / 1e6, lo1: sm(b, p + 50, 4) / 1e6, own: !!(b[p + 54] & 8), la2: sm(b, p + 55, 4) / 1e6, lo2: sm(b, p + 59, 4) / 1e6, scan: b[p + 71] });
            if (t === 1) { G.pla = sm(b, p + 72, 4) / 1e6; G.plo = sm(b, p + 76, 4) / 1e6; G.pan = dv.getFloat32(p + 80); }
          } else {
            Object.assign(G, { la1: sm(b, p + 38, 4) / 1e6, lo1: sm(b, p + 42, 4) / 1e6, own: !!(b[p + 46] & 8), lad: sm(b, p + 47, 4) / 1e6, lov: sm(b, p + 51, 4) / 1e6, dx: un(b, p + 55, 4) / 1000, dy: un(b, p + 59, 4) / 1000, scan: b[p + 64] });
            if (t === 30) { G.l1 = sm(b, p + 65, 4) / 1e6; G.l2 = sm(b, p + 69, 4) / 1e6; }
          }
        }
      }
      if (s === 4) {
        const per = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12, 13: 1 / 3600 }[b[p + 17]] || 1;
        prod = { discipline: disc, category: b[p + 9], param: b[p + 10], time: ref + sm(b, p + 18, 4) * per * 36e5, levelType: b[p + 22], level: un(b, p + 24, 4) * Math.pow(10, -sm(b, p + 23, 1)) };
      }
      if (s === 5) { bits = un(b, p + 9, 2) === 0 ? b[p + 19] : -1; if (bits >= 0) { R = dv.getFloat32(p + 11); E = sm(b, p + 15, 2); D = sm(b, p + 17, 2); } }
      if (s === 6) { if (b[p + 5] === 0) map = p + 6; else if (b[p + 5] === 255) map = 0; }
      if (s === 7 && G && prod && bits >= 0) out.push({ ...prod, grid: G, values: unpack(b, p + 5, bits, G.nx * G.ny, R, E, D, map) });
      p += len;
    }
    return [end, out];
  }

  function read(b) {
    const out = []; let o = 0;
    while (o < b.length - 8) {
      if (b[o] === 71 && b[o + 1] === 82 && b[o + 2] === 73 && b[o + 3] === 66) {
        const ed = b[o + 7]; if (ed !== 1 && ed !== 2) throw new Error('Unknown GRIB edition ' + ed + '.');
        const [end, m] = ed === 1 ? edition1(b, o) : edition2(b, o);
        if (Array.isArray(m)) out.push(...m); else if (m) out.push(m);
        o = Math.max(end, o + 8);
      } else o++;
    }
    return out;
  }

  /* ---------- from the file's grid to positions ---------- */

  function turned(G, lat, lon) {
    const p = lat * RAD, l = (lon - G.plo) * RAD, t = (90 + G.pla) * RAD, s = Math.sin(p), c = Math.cos(p);
    const y = Math.asin(s * Math.cos(t) - c * Math.sin(t) * Math.cos(l));
    return [y / RAD, Math.atan2(c * Math.sin(l), s * Math.sin(t) + c * Math.cos(t) * Math.cos(l)) / RAD - (G.pan || 0)];
  }
  function flat(G, lat, lon) {
    const p = lat * RAD; let l = lon - G.lov; l = ((l + 540) % 360) - 180;
    if (G.type === 'stereo') {
      const r = G.R * (1 + Math.sin((G.lad || 60) * RAD)) * Math.tan(Math.PI / 4 - p / 2);
      return [r * Math.sin(l * RAD), -r * Math.cos(l * RAD)];
    }
    const a = G.l1 * RAD, b = G.l2 * RAD, T = x => Math.tan(Math.PI / 4 + x / 2);
    const n = Math.abs(a - b) < 1e-9 ? Math.sin(a) : Math.log(Math.cos(a) / Math.cos(b)) / Math.log(T(b) / T(a));
    const F = Math.cos(a) * Math.pow(T(a), n) / n, r = G.R * F / Math.pow(T(p), n), th = n * l * RAD;
    return [r * Math.sin(th), -r * Math.cos(th)];
  }
  // column and row in storage order, for a position
  function place(G) {
    const left = G.scan & 128 ? -1 : 1, up = G.scan & 64 ? 1 : -1;
    if (G.type === 'latlon' || G.type === 'rotated') {
      let span = Math.abs(((G.lo2 - G.lo1) + 540) % 360 - 180); if (span < 1e-6) span = 360;
      const di = span / (G.nx - 1), dj = Math.abs(G.la2 - G.la1) / (G.ny - 1);
      return (lat, lon) => {
        if (G.type === 'rotated') [lat, lon] = turned(G, lat, lon);
        const d = ((lon - G.lo1) + 540) % 360 - 180; return [d * left / di, (lat - G.la1) * up / dj, Math.cos(lat * RAD) * di, dj];
      };
    }
    const [x1, y1] = flat(G, G.la1, G.lo1);
    return (lat, lon) => { const [x, y] = flat(G, lat, lon); return [(x - x1) * left / G.dx, (y - y1) * up / G.dy, G.dx, G.dy]; };
  }

  // For every point of the target map grid: four neighbours, weights, and how to turn the arrows onto the map.
  function plan(G, t) {
    const at = place(G), n = t.nx * t.ny, idx = new Int32Array(n * 4), w = new Float32Array(n * 4), cos = new Float32Array(n), sin = new Float32Array(n);
    const left = G.scan & 128 ? -1 : 1, up = G.scan & 64 ? 1 : -1, byCol = G.scan & 32; let inside = 0;
    for (let j = 0, k = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++, k++) {
      const [lat, lon] = GEO.toLatLon(t.west + t.x0 + i * t.step, t.north - t.y0 - j * t.step), [x, y] = at(lat, lon);
      let turn = GEO.convergence(lat, lon);                              // from true north to map north
      if (G.own) { const [x2, y2, sx, sy] = at(lat, lon + 0.02); turn -= Math.atan2((y2 - y) * up * sy, (x2 - x) * left * sx); }
      cos[k] = Math.cos(turn); sin[k] = Math.sin(turn);
      if (x < 0 || y < 0 || x > G.nx - 1 || y > G.ny - 1) continue;
      inside++;
      const a = Math.min(G.nx - 2, Math.floor(x)), b = Math.min(G.ny - 2, Math.floor(y)), fx = x - a, fy = y - b;
      [[a, b, (1 - fx) * (1 - fy)], [a + 1, b, fx * (1 - fy)], [a, b + 1, (1 - fx) * fy], [a + 1, b + 1, fx * fy]].forEach(([c, r, q], z) => { idx[k * 4 + z] = byCol ? c * G.ny + r : r * G.nx + c; w[k * 4 + z] = q; });
    }
    return { idx, w, cos, sin, share: inside / n };
  }

  const isWind = m => m.discipline === -1 ? (m.param === 33 || (m.param === 165 && m.table >= 128) ? 'u' : m.param === 34 || (m.param === 166 && m.table >= 128) ? 'v' : '') : m.discipline === 0 && m.category === 2 ? { 2: 'u', 3: 'v' }[m.param] || '' : '';
  const isCurrent = m => m.discipline === -1 ? (m.param === 49 ? 'u' : m.param === 50 ? 'v' : '') : m.discipline === 10 && m.category === 1 ? { 2: 'u', 3: 'v' }[m.param] || '' : '';

  function pairs(msgs, kind) {
    const by = new Map();
    for (const m of msgs) {
      const c = kind(m); if (!c) continue;
      if (kind === isWind && m.level && m.level !== 10 && (m.levelType === 105 || m.levelType === 103)) continue;       // only wind at 10 m
      const t = Math.round(m.time / 36e5) * 36e5; if (Math.abs(t - m.time) > 60e3) continue;
      const e = by.get(t) || {}; if (!e[c]) e[c] = m; by.set(t, e);
    }
    return new Map([...by].filter(([, e]) => e.u && e.v).sort((a, b) => a[0] - b[0]));
  }

  /* chart: {west, north}; returns {start, hours, wind, current} in the engine's layout */
  function forecast(windBytes, currentBytes, chart) {
    const W = pairs(read(windBytes), isWind), C = pairs(read(currentBytes), isCurrent);
    if (W.size < 6) throw new Error('No usable wind was found in the downloaded file.');
    if (C.size < 6) throw new Error('No usable current was found in the downloaded file.');
    const wt = [...W.keys()], ct = [...C.keys()], start = Math.max(wt[0], ct[0]), stop = Math.min(wt[wt.length - 1], ct[ct.length - 1]), hours = (stop - start) / 36e5 + 1;
    if (hours < 12) throw new Error('Wind and current cover fewer than 12 hours together.');
    const put = (by, spec, sea) => {
      const t = { ...spec, west: chart.west, north: chart.north }, n = t.nx * t.ny, u = new Float32Array(n * hours), v = new Float32Array(n * hours), plans = new Map();
      const times = [...by.keys()], known = new Uint8Array(hours); let have = null;
      for (const time of times) {
        const h = (time - start) / 36e5; if (h < 0 || h >= hours) continue;
        const e = by.get(time), key = JSON.stringify(e.u.grid); if (!plans.has(key)) plans.set(key, plan(e.u.grid, t));
        const p = plans.get(key); if (p.share < 0.95) throw new Error('The downloaded file does not cover the whole map.');
        const ok = new Uint8Array(n);
        for (let k = 0; k < n; k++) {
          let a = 0, b = 0, s = 0;
          for (let z = 0; z < 4; z++) { const x = e.u.values[p.idx[k * 4 + z]], y = e.v.values[p.idx[k * 4 + z]], q = p.w[k * 4 + z]; if (q && x === x && y === y && Math.abs(x) < 200 && Math.abs(y) < 200) { a += q * x; b += q * y; s += q; } }
          if (s > 0.2) { a *= KN / s; b *= KN / s; u[k * hours + h] = a * p.cos[k] - b * p.sin[k]; v[k * hours + h] = a * p.sin[k] + b * p.cos[k]; ok[k] = 1; }
        }
        known[h] = 1; have = ok;
      }
      for (let h = 1; h < hours; h++) if (!known[h]) {                     // a missing hour: draw a straight line across it
        let z = h; while (z < hours && !known[z]) z++;
        for (let k = 0; k < n; k++) for (const f of [u, v]) f[k * hours + h] = f[k * hours + h - 1] + (f[k * hours + Math.min(z, hours - 1)] - f[k * hours + h - 1]) / (z - h + 1);
        known[h] = 1;
      }
      if (sea) spread(u, v, have, t, hours);
      return { nx: t.nx, ny: t.ny, step: t.step, x0: t.x0, y0: t.y0, hours, u, v, have };
    };
    return { start, hours,
      wind: put(W, { nx: 31, ny: 63, step: 2500, x0: 0, y0: 1800 }, false),
      current: put(C, { nx: 96, ny: 197, step: 800, x0: 0, y0: 0 }, true) };
  }

  // Height of the waves (wind sea and swell together, metres) on the grid 'spec', for the hours from start on. have: where the file has waves.
  const isWave = m => m.discipline === -1 ? m.param === 100 && m.table <= 128 || m.param === 229 && m.table === 140 : m.discipline === 10 && m.category === 0 && m.param === 3;
  function waves(b, chart, start, hours, spec) {
    const by = new Map(); for (const m of read(b)) if (isWave(m)) { const h = Math.round((m.time - start) / 36e5); if (!by.has(h)) by.set(h, m); }
    const at = [...by.keys()].sort((a, b) => a - b); if (at.length < 4 || at[0] > 6 || at[at.length - 1] < Math.min(24, hours - 1)) throw new Error('No usable waves were found in the downloaded file.');
    const t = { ...spec, west: chart.west, north: chart.north }, n = t.nx * t.ny, s = new Float32Array(n * hours), have = new Uint8Array(n), all = at.map(h => {
      const m = by.get(h), p = plan(m.grid, t), o = new Float32Array(n).fill(NaN);
      for (let k = 0; k < n; k++) { let a = 0, w = 0; for (let z = 0; z < 4; z++) { const v = m.values[p.idx[k * 4 + z]], q = p.w[k * 4 + z]; if (q && v >= 0 && v < 25) { a += q * v; w += q; } } if (w > 0.4) o[k] = a / w; } return o;
    });
    for (let k = 0; k < n; k++) {
      if (!all.every(o => o[k] === o[k])) continue; have[k] = 1;
      for (let h = 0, i = 0; h < hours; h++) { while (i < at.length - 2 && at[i + 1] <= h) i++; const f = Math.max(0, Math.min(1, (h - at[i]) / (at[i + 1] - at[i]))); s[k * hours + h] = all[i][k] * (1 - f) + all[i + 1][k] * f; }
    }
    if (!have.some(Boolean)) throw new Error('The downloaded waves do not cover the map.'); return { s, have };
  }

  // The ocean model leaves narrow sounds blank. Carry the nearest value in, fading out over about 5 km.
  function spread(u, v, have, t, hours) {
    const from = new Int32Array(have.length).fill(-1), far = new Uint8Array(have.length); let edge = [];
    for (let k = 0; k < have.length; k++) if (have[k]) { from[k] = k; edge.push(k); }
    for (let d = 1; d <= 6 && edge.length; d++) {
      const next = [];
      for (const k of edge) { const i = k % t.nx, j = k / t.nx | 0;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b, q = y * t.nx + x; if (x >= 0 && y >= 0 && x < t.nx && y < t.ny && from[q] < 0) { from[q] = from[k]; far[q] = d; next.push(q); } } }
      edge = next;
    }
    for (let k = 0; k < have.length; k++) if (far[k]) {
      const f = Math.min(1, (7 - far[k]) / 3); have[k] = far[k] <= 4 ? 1 : 0;
      for (let h = 0; h < hours; h++) { u[k * hours + h] = u[from[k] * hours + h] * f; v[k * hours + h] = v[from[k] * hours + h] * f; }
    }
  }

  return { read, forecast, waves, spread };
})();
if (typeof module !== 'undefined') { module.exports = GRIB; if (typeof GEO === 'undefined') global.GEO = require('./geo.js'); }
