/* The world of the simulator: wind with gusts, current, sea state, depths. No graphics in here.
 *
 * Everything comes from the trip that the planner hands over (see README.md): the chart as squares with a depth class, and fields of wind, current, gusts
 * and waves, hour by hour. This file adds what a forecast leaves out: gusts that travel over the water, and how far it is to the shallows from any place.
 *
 * Units, the same as in the planner: metres on a flat map (x east, y south), hours since the forecast began (t), knots, degrees clockwise from north.
 * In the simulator time also runs in seconds since the start of the trip (s). */
(function (SIM) {
  'use strict';
  const RAD = Math.PI / 180, DEG = 180 / Math.PI, MS = 0.514444;                                 // MS: metres a second for one knot
  const wrap = a => ((a + 180) % 360 + 360) % 360 - 180, clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, f) => a + (b - a) * f;

  // random numbers that are the same every time for the same seed
  function random(seed) { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* A square of smooth random numbers from -1 to 1 that fits together at the edges. The gusts are read from it here, and the 3D view reads the same
   * square in its water, so the dark patches on the sea are the gusts that the boat will feel. */
  const N = 64;
  function patches(seed) {
    const r = random(seed), a = Float32Array.from({ length: N * N }, () => r() * 2 - 1), out = new Float32Array(N * N); let sum = 0, sq = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let v = 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) v += a[(j + b + N) % N * N + (i + c + N) % N] * (b && c ? 0.35 : b || c ? 0.6 : 1); out[j * N + i] = v; }
    for (const v of out) sum += v; const mean = sum / out.length; for (const v of out) sq += (v - mean) ** 2; const k = 1 / (2 * Math.sqrt(sq / out.length)); for (let i = 0; i < out.length; i++) out[i] = clamp((out[i] - mean) * k, -1, 1); return out;
  }
  function read(a, x, y) {
    let i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); i = (i % N + N) % N; j = (j % N + N) % N; const u = (i + 1) % N, v = (j + 1) % N;
    return mix(mix(a[j * N + i], a[j * N + u], f), mix(a[v * N + i], a[v * N + u], f), g);
  }

  // metres to the nearest square with a depth class below "least", in thirds of a square, at most 85 squares
  function distance(chart, least) {
    const { w, h, depth } = chart, d = new Uint8Array(w * h); for (let i = 0; i < d.length; i++) d[i] = depth[i] < least ? 0 : 255;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let v = d[i]; if (!v) continue; if (x && d[i - 1] + 3 < v) v = d[i - 1] + 3; if (y) { const u = i - w; if (d[u] + 3 < v) v = d[u] + 3; if (x && d[u - 1] + 4 < v) v = d[u - 1] + 4; if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4; } d[i] = v; }
    for (let y = h - 1, i = w * h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) { let v = d[i]; if (!v) continue; if (x < w - 1 && d[i + 1] + 3 < v) v = d[i + 1] + 3; if (y < h - 1) { const u = i + w; if (d[u] + 3 < v) v = d[u] + 3; if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4; if (x && d[u - 1] + 4 < v) v = d[u - 1] + 4; } d[i] = v; }
    const k = chart.cell / 3; return (x, y) => { const i = Math.floor(x / chart.cell), j = Math.floor(y / chart.cell); return i < 0 || j < 0 || i >= w || j >= h ? 0 : d[j * w + i] * k; };
  }

  /* E: the route engine of the planner (js/engine.js), used to read the fields. */
  SIM.makeWorld = function (E, trip, seed = 1) {
    const chart = trip.chart, W = trip.weather, noise = patches(seed), swing = patches(seed + 1), SMALL = 170, LARGE = 760;           // a gust is a few hundred metres wide
    const world = {
      chart, noise, SMALL, LARGE, drift: [0, 0],
      // the gusts travel with the wind: a little slower than it blows higher up
      tick(dt, x, y, t) { const [u, v] = E.read(W.wind, x, y, t); world.drift[0] += u * MS * dt; world.drift[1] -= v * MS * dt; },
      puff(x, y) { const [a, b] = world.drift; return 0.62 * read(noise, (x - a) / SMALL, (y - b) / SMALL) + 0.38 * read(noise, (x - a) / LARGE + 17.3, (y - b) / LARGE + 5.1); },
      // wind that blows towards east and north, in knots. calm: without the gusts, as the forecast says
      wind(x, y, t, calm) {
        const [u, v] = E.read(W.wind, x, y, t); if (calm) return [u, v];
        const now = Math.hypot(u, v), top = W.gust ? Math.max(now, E.scalar(W.gust, x, y, t)) : now * 1.3, more = now > 0.5 ? clamp(top / now - 1, 0.12, 0.7) : 0, k = 1 + more * world.puff(x, y);
        const [a, b] = world.drift, turn = 7 * read(swing, (x - a) / LARGE, (y - b) / LARGE) * RAD, c = Math.cos(turn) * k, s = Math.sin(turn) * k; return [u * c + v * s, v * c - u * s];
      },
      strongest: (x, y, t) => { const [u, v] = E.read(W.wind, x, y, t), now = Math.hypot(u, v); return W.gust ? Math.max(now, E.scalar(W.gust, x, y, t)) : now * 1.3; },
      current: (x, y, t) => E.read(W.current, x, y, t),
      // the sea: height of the waves (m, as in the forecast), the time between the long ones (s), and the way they run (radians, 0 = north)
      sea(x, y, t) {
        const [u, v] = E.read(W.wind, x, y, t), wind = Math.hypot(u, v); let high = W.wave ? E.scalar(W.wave, x, y, t) : 0.0035 * wind * wind; const shore = clamp(world.toLand(x, y) / 260, 0.25, 1); high = Math.max(0.03, high * shore);
        return { high, period: Math.sqrt(high * 18.3), to: Math.atan2(u, v), wind };
      },
      depth(x, y) { const i = Math.floor(x / chart.cell), j = Math.floor(y / chart.cell); return i < 0 || j < 0 || i >= chart.w || j >= chart.h ? 0 : chart.depth[j * chart.w + i]; },      // 0 is land, 1 is less than 5 m
      toShoal: distance(chart, chart.world ? 1 : 2), toLand: distance(chart, 1)
    };
    let deep = null; Object.defineProperty(world, 'toDeep', { get: () => deep || (deep = chart.world ? world.toLand : distance(chart, 3)) });      // metres to water of less than 10 m, for ships. Outside the detailed chart: to land
    return world;
  };
  Object.assign(SIM, { RAD, DEG, MS, NOISE: N, wrap, clamp, mix, random, patches, readPatch: read });
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
