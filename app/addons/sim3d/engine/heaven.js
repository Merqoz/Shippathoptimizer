/* Sun, moon, stars and planets as they really stand over the trip, and how the air colours their light. No graphics in here; the 3D view draws the sky with the same numbers (view/air.js).
 *
 * Where they stand: short formulas that are right to about a tenth of a degree for the moon and better for the sun (after P. Schlyter). Times in milliseconds since 1970, places in degrees.
 * The air: clean air, sea haze and ozone in layers, light that is scattered once worked out exactly and the rest as an average (after S. Hillaire, 2020). */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM, S = a => Math.sin(a * RAD), C = a => Math.cos(a * RAD), T2 = (y, x) => Math.atan2(y, x) / RAD, turn = a => ((a % 360) + 360) % 360;
  const day = ms => (ms - Date.UTC(1999, 11, 31)) / 864e5, tilt = d => 23.4393 - 3.563e-7 * d;
  // turn of the earth at a place: the right ascension that stands in the south, in degrees
  const sidereal = (ms, lon) => turn(280.46061837 + 360.98564736629 * (ms - 946728000000) / 864e5 + lon);
  // from longitude and latitude along the path of the sun to right ascension and declination
  function equator(l, b, d) { const e = tilt(d), x = C(l) * C(b), y = S(l) * C(b) * C(e) - S(b) * S(e), z = S(l) * C(b) * S(e) + S(b) * C(e); return [turn(T2(y, x)), T2(z, Math.hypot(x, y))]; }
  // height over the horizon and direction from north, for right ascension and declination
  function horizon(ra, dec, ms, lat, lon) { const H = sidereal(ms, lon) - ra, x = C(H) * C(dec), y = S(H) * C(dec), z = S(dec), u = x * S(lat) - z * C(lat), w = x * C(lat) + z * S(lat); return { high: T2(w, Math.hypot(u, y)), from: turn(T2(y, u) + 180) }; }
  function kepler(M, e) { let E = M + e / RAD * S(M) * (1 + e * C(M)); for (let i = 0; i < 6; i++) E -= (E - e / RAD * S(E) - M) / (1 - e * C(E)); return [C(E) - e, Math.sqrt(1 - e * e) * S(E)]; }
  const sunOf = d => { const w = 282.9404 + 4.70935e-5 * d, e = 0.016709 - 1.151e-9 * d, M = turn(356.0470 + 0.9856002585 * d), [x, y] = kepler(M, e); return { M, L: M + w, lon: turn(T2(y, x) + w), r: Math.hypot(x, y) }; };

  function sunAt(ms, lat, lon) { const d = day(ms), s = sunOf(d); return horizon(...equator(s.lon, 0, d), ms, lat, lon); }
  /* lit: how much of the disc is lit, 0 new to 1 full. growing: on its way to full */
  function moonAt(ms, lat, lon) {
    const d = day(ms), N = 125.1228 - 0.0529538083 * d, w = 318.0634 + 0.1643573223 * d, M = turn(115.3654 + 13.0649929509 * d), [a, b] = kepler(M, 0.0549), r0 = 60.2666 * Math.hypot(a, b), v = T2(b, a) + w, i = 5.1454, x = C(N) * C(v) - S(N) * S(v) * C(i), y = S(N) * C(v) + C(N) * S(v) * C(i), z = S(v) * S(i), s = sunOf(d), D = M + w + N - s.L, F = M + w, Q = s.M;
    const l = T2(y, x) - 1.274 * S(M - 2 * D) + 0.658 * S(2 * D) - 0.186 * S(Q) - 0.059 * S(2 * M - 2 * D) - 0.057 * S(M - 2 * D + Q) + 0.053 * S(M + 2 * D) + 0.046 * S(2 * D - Q) + 0.041 * S(M - Q) - 0.035 * S(D) - 0.031 * S(M + Q) - 0.015 * S(2 * F - 2 * D) + 0.011 * S(M - 4 * D);
    const q = T2(z, Math.hypot(x, y)) - 0.173 * S(F - 2 * D) - 0.055 * S(M - F - 2 * D) - 0.046 * S(M + F - 2 * D) + 0.033 * S(F + 2 * D) + 0.017 * S(2 * M + F), r = r0 - 0.58 * C(M - 2 * D) - 0.46 * C(2 * D), h = horizon(...equator(l, q, d), ms, lat, lon); h.high -= Math.asin(1 / r) / RAD * C(h.high);      // seen from the surface and not from the middle of the earth
    const far = Math.acos(clamp(C(s.lon - l) * C(q), -1, 1)) / RAD; return { ...h, lit: (1 - C(far)) / 2, growing: S(l - s.lon) > 0, far: r };
  }
  // the four bright planets: [name, N, i, w, a, e, M, each with its change a day, brightness, how it falls with the angle, colour]
  const PLANETS = [['Venus', 76.6799, 2.46590e-5, 3.3946, 54.8910, 1.38374e-5, 0.723330, 0.006773, 48.0052, 1.6021302244, -4.34, 0.013, [1, .97, .88]], ['Mars', 49.5574, 2.11081e-5, 1.8497, 286.5016, 2.92961e-5, 1.523688, 0.093405, 18.6021, 0.5240207766, -1.51, 0.016, [1, .66, .42]], ['Jupiter', 100.4542, 2.76854e-5, 1.3030, 273.8777, 1.64505e-5, 5.20256, 0.048498, 19.8950, 0.0830853001, -9.25, 0.014, [1, .94, .82]], ['Saturn', 113.6634, 2.38980e-5, 2.4886, 339.3939, 2.97661e-5, 9.55475, 0.055546, 316.9670, 0.0334442282, -9.0, 0.044, [1, .9, .7]]];
  function planets(ms) { const d = day(ms), s = sunOf(d), sx = s.r * C(s.lon), sy = s.r * S(s.lon); return PLANETS.map(([name, N0, Nd, i, w0, wd, a, e, M0, Md, m0, k, tone]) => { const N = N0 + Nd * d, [p, q] = kepler(turn(M0 + Md * d), e), r = a * Math.hypot(p, q), v = T2(q, p) + w0 + wd * d, x = r * (C(N) * C(v) - S(N) * S(v) * C(i)), y = r * (S(N) * C(v) + C(N) * S(v) * C(i)), z = r * S(v) * S(i), gx = x + sx, gy = y + sy, R = Math.hypot(gx, gy, z), F = Math.acos(clamp((r * r + R * R - s.r * s.r) / (2 * r * R), -1, 1)) / RAD, [ra, dec] = equator(T2(gy, gx), T2(z, Math.hypot(gx, gy)), d); return { name, ra, dec, mag: m0 + 5 * Math.log10(r * R) + k * F + (name === 'Venus' ? 4.2e-7 * F ** 3 : 0), tone }; }); }

  /* ---------- the air ---------- lengths in kilometres, what is lost and scattered for each kilometre, for red, green and blue */
  const GROUND = 6360, TOP = 6460, RAY = [5.802e-3, 13.558e-3, 33.1e-3], MIE = 3.996e-3, MIEX = 4.44e-3, OZONE = [0.650e-3, 1.881e-3, 0.085e-3], ALBEDO = 0.10;
  function layers(h, haze) { const r = Math.exp(-h / 8), m = Math.exp(-h / 1.2) * haze, o = Math.max(0, 1 - Math.abs(h - 25) / 15); return [r, m, o]; }
  // length from height h (km) to the edge of the air; mu: sine of the height of the ray over the horizon. Negative when it meets the ground
  const reach = (h, mu) => { const r = GROUND + h, b = r * mu, c = r * r - TOP * TOP; return -b + Math.sqrt(b * b - c); }, blocked = (h, mu) => { const r = GROUND + h, b = r * mu, q = b * b - (r * r - GROUND * GROUND); return mu < 0 && q > 0; };
  // how much light comes through the whole air to height h, when the lamp stands mu over the horizon
  function through(h, mu, haze) { if (blocked(h, mu)) return [0, 0, 0]; const l = reach(h, mu), n = 40; let R = 0, M = 0, O = 0, p = 0; for (let i = 0; i < n; i++) { const e = l * ((i + 1) / n) ** 2, t = (p + e) / 2, dt = e - p, r = GROUND + h, q = Math.sqrt(r * r + t * t + 2 * r * t * mu) - GROUND, [a, b, c] = layers(Math.max(0, q), haze); R += a * dt; M += b * dt; O += c * dt; p = e; } return [0, 1, 2].map(k => Math.exp(-(R * RAY[k] + M * MIEX + O * OZONE[k]))); }

  /* Two small tables that the sky is drawn with. Both RGB, rows from the bottom up.
   * light: how much comes through to height h (rows: sqrt(h / 100 km)) for a lamp at mu (columns: curved, fine at the horizon). more: light that has been scattered many times */
  const LW = 128, LH = 32, MW = 24, MH = 20, muOf = u => { const s = u * 2 - 1; return Math.sign(s) * s * s; }, uOf = mu => 0.5 + 0.5 * Math.sign(mu) * Math.sqrt(Math.abs(mu));
  function tables(haze = 1) {
    const light = new Float32Array(LW * LH * 3), more = new Float32Array(MW * MH * 3); for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) light.set(through(100 * (j / (LH - 1)) ** 2, muOf(i / (LW - 1)), haze), (j * LW + i) * 3);
    const t = { light, more, LW, LH, MW, MH, haze }, N = 6;
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
      const h = Math.max(0.01, 100 * (j / (MH - 1)) ** 2), ms = muOf(i / (MW - 1)), sun = [Math.sqrt(1 - ms * ms), ms, 0], L2 = [0, 0, 0], F = [0, 0, 0];
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const y = 1 - 2 * (a + 0.5) / N, p = 2 * Math.PI * (b + 0.5) / N, c = Math.sqrt(1 - y * y), v = [c * Math.cos(p), y, c * Math.sin(p)], down = blocked(h, y), r0 = GROUND + h, l = down ? (() => { const B = r0 * y; return -B - Math.sqrt(B * B - (r0 * r0 - GROUND * GROUND)); })() : reach(h, y), n = 14, T = [1, 1, 1]; let was = 0;
        for (let k = 0; k < n; k++) { const e = l * ((k + 1) / n) ** 1.6, x = (was + e) / 2, dt = e - was; was = e; const px = v[0] * x, py = r0 + v[1] * x, pz = v[2] * x, r = Math.hypot(px, py, pz), q = Math.max(0, r - GROUND), mu = (px * sun[0] + py * sun[1]) / r, [A, B, O] = layers(q, haze), S0 = blocked(q, mu) ? [0, 0, 0] : lookup(light, LW, LH, uOf(mu), Math.sqrt(q / 100)); for (let z = 0; z < 3; z++) { const sc = A * RAY[z] + B * MIE, ex = A * RAY[z] + B * MIEX + O * OZONE[z], s = Math.exp(-ex * dt), g = ex > 1e-9 ? (1 - s) / ex : dt; L2[z] += T[z] * sc * S0[z] * g / (4 * Math.PI) / (N * N); F[z] += T[z] * sc * g / (N * N); T[z] *= s; } }
        if (down) { const px = v[0] * l, py = r0 + v[1] * l, pz = v[2] * l, mu = (px * sun[0] + py * sun[1]) / Math.hypot(px, py, pz); if (mu > 0) { const S0 = lookup(light, LW, LH, uOf(mu), 0); for (let z = 0; z < 3; z++) L2[z] += T[z] * S0[z] * mu * ALBEDO / Math.PI / (N * N); } }
      }
      for (let z = 0; z < 3; z++) more[(j * MW + i) * 3 + z] = L2[z] / (1 - Math.min(0.97, F[z]));
    }
    return t;
  }
  function lookup(a, w, h, u, v) { const x = clamp(u, 0, 1) * (w - 1), y = clamp(v, 0, 1) * (h - 1), i = Math.min(w - 2, x | 0), j = Math.min(h - 2, y | 0), f = x - i, g = y - j, o = []; for (let k = 0; k < 3; k++) { const at = (p, q) => a[((j + q) * w + i + p) * 3 + k]; o.push((at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g); } return o; }
  const ray = c => 3 / (16 * Math.PI) * (1 + c * c), mie = c => { const g = 0.80, q = 1 + g * g - 2 * g * c; return 3 / (8 * Math.PI) * (1 - g * g) * (1 + c * c) / ((2 + g * g) * q * Math.sqrt(q)); };
  /* The light that comes from a part of the sky. dir, lamp: unit vectors, the second number up. The lamp has the strength 1 outside the air */
  function glow(t, dir, lamp, n = 24) {
    const h = 0.02, r0 = GROUND + h, y = Math.max(dir[1], 0.002), l = reach(h, y), c = dir[0] * lamp[0] + dir[1] * lamp[1] + dir[2] * lamp[2], pr = ray(c), pm = mie(c), T = [1, 1, 1], L = [0, 0, 0]; let was = 0;
    for (let k = 0; k < n; k++) { const e = l * ((k + 1) / n) ** 2, x = (was + e) / 2, dt = e - was; was = e; const px = dir[0] * x, py = r0 + y * x, pz = dir[2] * x, r = Math.hypot(px, py, pz), q = Math.max(0, r - GROUND), mu = (px * lamp[0] + py * lamp[1] + pz * lamp[2]) / r, [A, B, O] = layers(q, t.haze), S0 = blocked(q, mu) ? [0, 0, 0] : lookup(t.light, LW, LH, uOf(mu), Math.sqrt(q / 100)), M0 = lookup(t.more, MW, MH, uOf(mu), Math.sqrt(q / 100)); for (let z = 0; z < 3; z++) { const a = A * RAY[z], b = B * MIE, ex = a + B * MIEX + O * OZONE[z], s = Math.exp(-ex * dt), g = ex > 1e-9 ? (1 - s) / ex : dt; L[z] += T[z] * ((a * pr + b * pm) * S0[z] + (a + b) * M0[z]) * g; T[z] *= s; } }
    return L;
  }
  const beam = (t, high) => lookup(t.light, LW, LH, uOf(S(high)), 0.01);
  Object.assign(SIM, { sunAt, moonAt, planets, horizon, sidereal, AIRWORK: { GROUND, TOP, RAY, MIE, MIEX, OZONE, tables, glow, beam, through, lookup, uOf, LW, LH, MW, MH } });
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
