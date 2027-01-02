/* Motor ships: how fast they go and what it takes, in wind, waves and current. No page and no graphics in here; the planner, its worker, the simulator and the tests use the same numbers.
 *
 * A ship goes as fast as her engine can push her against four things:
 *   the water   friction and the waves that she makes herself. Large ships: J. Holtrop and G. Mennen (1982, 1984). Small boats: friction, and a wave part that grows with the
 *               fourth power of the speed, fitted to what fishing boats of 15 m use
 *   the air     the wind felt on board, on all that stands above the water. Wind from behind helps a little
 *   the waves   large ships: STAWAVE-1 (ISO 15016), 1/16 of the weight of the water in the wave, times the beam, times the root of beam to length of the bow. Small boats: G. Kreitner (ITTC 2005).
 *               That one holds while the waves are not much longer than the boat. Longer ones lift her, so beyond a height of an eighth of her length they hardly slow her more.
 *               Both in full from 45 degrees on each side of the bow, nothing from right behind
 *   the drift   a side wind makes her go a little askew, which costs a little more
 * The current is not a resistance: it carries the water, and the ship in it.
 *
 * Units: metres, knots, hours, kilowatts, kilonewtons, degrees. A forecast is made of fields as in js/engine.js. */
function makeShips() {
  'use strict';
  const MS = 0.514444, G = 9.81, SEA = 1.025, AIR = 0.001225, NU = 1.35e-6, RAD = Math.PI / 180, NM = 1852;      // SEA, AIR: tonnes in a cubic metre, so that forces come out in kN. NU: how thick sea water of 10 degrees is

  /* length over all, beam, draught, height: from the water to the highest point, for bridges. block: how full the hull is. front, flank: square metres above the water, seen from ahead and from the side.
   * max: the engine (kW). speed: what the captain sails on a calm day. good: how much of the engine's work reaches the water. burns: grams of fuel for a kWh. own: kW that the ship uses for herself */
  const TYPES = {
    tanker: { type: 'tanker', name: 'Oil tanker', what: 'Product tanker with 50,000 tonnes of cargo', length: 183, beam: 32.2, draft: 11, height: 42, speed: 14, block: 0.815, mid: 0.995, top: 0.90, between: 0.96, bow: 0.16, front: 480, flank: 2150, max: 8840, good: 0.74 * 0.985, burns: 171, own: 700, large: true, swing: { heave: 8.5, pitch: 8.2, roll: 12.5, calm: 0.08, still: 0.08 } },
    fishing: { type: 'fishing', name: 'Fishing boat', what: 'Coastal fishing boat just under 15 metres', length: 14.9, beam: 5.2, draft: 2.4, height: 9.5, speed: 9, block: 0.55, mid: 0.84, top: 0.80, between: 0.91, bow: 0.35, front: 27, flank: 58, max: 350, good: 0.50, burns: 208, own: 12, large: false, swing: { heave: 2.5, pitch: 2.6, roll: 4.3, calm: 0.14, still: 0.14 } }
  };
  const FUEL = { density: 0.845, carbon: 3.206 };            // marine gas oil, as the North Sea demands: kg in a litre, and kg of CO2 for each kg that is burnt (IMO)

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  function make(given) {
    const s = { ...TYPES[given.type], ...given }, base = TYPES[s.type], k = s.length / base.length, b = s.beam / base.beam, L = s.length * s.between, B = s.beam, T = s.draft, vol = L * B * T * s.block, CP = s.block / s.mid, weight = vol * SEA * G;
    // a ship of another size: what stands above the water and the engine grow with her
    if (!given.front) s.front = base.front * b * k; if (!given.flank) s.flank = base.flank * k * k; if (!given.max) s.max = base.max * k ** 1.75 * b ** 0.5; if (!given.own) s.own = base.own * k ** 1.2; if (!given.swing) s.swing = Object.fromEntries(Object.entries(base.swing).map(([n, v]) => [n, /calm|still/.test(n) ? v : v * Math.sqrt(k)]));
    const bulb = s.large ? 0.08 * B * T * s.mid : 0, wet = L * (2 * T + B) * Math.sqrt(s.mid) * (0.453 + 0.4425 * s.block - 0.2862 * s.mid - 0.003467 * B / T + 0.3696 * s.top) + 2.38 * bulb / s.block;
    const LR = L * (1 - CP), form = s.large ? 0.93 + 0.487118 * (B / L) ** 1.06806 * (T / L) ** 0.46106 * (L / LR) ** 0.121563 * (L ** 3 / vol) ** 0.36486 * (1 - CP) ** -0.604247 : 1.40, rough = s.large ? Math.max(0.0003, 0.006 * (L + 100) ** -0.16 - 0.00205) : 0.0006;
    // the waves that she makes (Holtrop and Mennen)
    const c7 = B / L < 0.11 ? 0.229577 * (B / L) ** (1 / 3) : B / L < 0.25 ? B / L : 0.5 - 0.0625 * L / B, entry = 1 + 89 * Math.exp(-((L / B) ** 0.80856) * (1 - s.top) ** 0.30484 * (1 - CP) ** 0.6367 * (LR / B) ** 0.34574 * (100 * vol / L ** 3) ** 0.16302), c1 = 2223105 * c7 ** 3.78613 * (T / B) ** 1.07961 * (90 - entry) ** -1.37565, c3 = 0.56 * bulb ** 1.5 / (B * T * (0.31 * Math.sqrt(bulb) + 0.55 * T)), c2 = Math.exp(-1.89 * Math.sqrt(c3));
    const c16 = CP < 0.8 ? 8.07981 * CP - 13.8673 * CP ** 2 + 6.984388 * CP ** 3 : 1.73014 - 0.7067 * CP, m1 = 0.0140407 * L / T - 1.75254 * Math.cbrt(vol) / L - 4.79323 * B / L - c16, slim = L ** 3 / vol, c15 = slim < 512 ? -1.69385 : slim > 1727 ? 0 : -1.69385 + (L / Math.cbrt(vol) - 8) / 2.36, turn = 1.446 * CP - 0.03 * L / B;
    const own = v => { const fn = Math.max(0.01, v / Math.sqrt(G * L)); return s.large ? c1 * c2 * weight * Math.exp(m1 * fn ** -0.9 + c15 * 0.4 * Math.exp(-0.034 * fn ** -3.29) * Math.cos(turn / (fn * fn))) : 0.48 * weight * fn ** 4; };

    // the four parts, in kN. v: knots through the water
    const water = kn => { const v = Math.max(0.05, kn * MS), q = 0.5 * SEA * v * v * wet, cf = 0.075 / (Math.log10(v * L / NU) - 2) ** 2; return q * (cf * (form + 0.04) + rough) + own(v); };
    // wind: knots, angle: degrees from the bow that the true wind comes from. Minus what still air takes, because that is part of what the engine needs on a calm day too
    const air = (kn, wind, angle) => { const x = wind * Math.cos(angle * RAD) + kn, y = wind * Math.sin(angle * RAD), f = x * Math.sqrt(x * x + y * y) * MS * MS, c = x > 0 ? 0.85 : 0.65; return 0.5 * AIR * s.front * (c * f - 0.85 * kn * kn * MS * MS); }, still = kn => 0.5 * AIR * s.front * 0.85 * (kn * MS) ** 2;
    const askew = (kn, wind, angle) => { const x = wind * Math.cos(angle * RAD) + kn, y = wind * Math.sin(angle * RAD), side = 0.5 * AIR * s.flank * 0.9 * y * Math.sqrt(x * x + y * y) * MS * MS, v = Math.max(1, kn * MS); return [side, clamp(side / (0.5 * SEA * v * v * Math.PI * T * T * (1 + 0.4 * s.block * B / T)), -0.3, 0.3)]; };      // the push from the side (kN), and the angle that she drifts by (radians; E. Clarke, 1983)
    const facing = angle => clamp(1.1716 * (1 + Math.cos(angle * RAD)) / 2, 0, 1), sea = (high, angle) => facing(angle) * (s.large ? SEA * G * high * high * B * Math.sqrt(B / (s.bow * L)) / 16 : 0.64 * SEA * G * high * high * s.block * B * B / L / (1 + (high / (0.12 * L)) ** 2));
    const against = (kn, wind, angle, high, from = angle) => { const [side, drift] = askew(kn, wind, angle); return { water: water(kn) + still(kn), air: air(kn, wind, angle) + Math.abs(side * drift), sea: sea(high, from) }; }, all = (...a) => { const r = against(...a); return r.water + r.air + r.sea; };

    // kW at the engine for a speed, and the speed for so many kW (the force grows with the speed, so there is only one)
    const power = (kn, wind = 0, angle = 0, high = 0, from = angle) => Math.max(0, all(kn, wind, angle, high, from)) * kn * MS / s.good, usual = s.power || Math.min(s.max, power(s.speed));
    const speed = (kw, wind = 0, angle = 0, high = 0, from = angle) => { let a = 0.3, b = s.speed * 1.6; if (power(a, wind, angle, high, from) > kw) return a; for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (power(m, wind, angle, high, from) > kw) b = m; else a = m; } return (a + b) / 2; };
    // kg of fuel in an hour. An engine burns least for its work at about three quarters of its power (IMO, fourth greenhouse gas study)
    const burn = kw => { const load = clamp(kw / s.max, 0.05, 1); return kw * s.burns * (0.455 * load * load - 0.710 * load + 1.280) / 1000 + s.own * 210 / 1000; };

    /* The same as a table, for the search: knots for so much wind (kn), from so many degrees off the bow, in waves of so many metres. */
    let grid = null; const WIND = 4, TURN = 15, HIGH = 0.5, nw = 17, na = 13, nh = 19, table = () => { grid = new Float32Array(nw * na * nh); for (let h = 0, i = 0; h < nh; h++) for (let w = 0; w < nw; w++) for (let a = 0; a < na; a++, i++) grid[i] = speed(usual, w * WIND, a * TURN, h * HIGH); return grid; };
    const at = (wind, angle, high) => { const g = grid || table(), w = Math.min(wind / WIND, nw - 1.001), a = Math.min(Math.abs(angle) / TURN, na - 1.001), h = Math.min(high / HIGH, nh - 1.001), i = w | 0, j = a | 0, k = h | 0, p = w - i, q = a - j, r = h - k, n = (k * nw + i) * na + j, m = n + nw * na, f = o => (g[o] * (1 - q) + g[o + 1] * q) * (1 - p) + (g[o + na] * (1 - q) + g[o + na + 1] * q) * p; return f(n) * (1 - r) + f(m) * r; };

    /* A trip along a line of points, as the weather wants it.  E: the route engine, wx: the forecast, t0: hours, still: no current.
     * how: 'power': the engine gives the usual power all the way, 'speed': she holds the usual speed through the water as long as the engine can.
     * parts: which of { current, wind, waves } there are. Gives { hours, kwh, fuel (kg), co2 (kg), parts: kWh against { water, air, sea }, own: kWh for the ship herself, most: kW, slow: lowest speed } */
    function sail(E, points, wx, t0, { how = 'power', parts = { current: 1, wind: 1, waves: 1 }, still = false } = {}) {
      const o = { hours: 0, kwh: 0, fuel: 0, parts: { water: 0, air: 0, sea: 0 }, own: 0, most: 0, slow: 99, nm: 0 }, cur = still ? wx.still : wx.current; let t = t0;
      for (let i = 1; i < points.length; i++) {
        const [xa, ya] = points[i - 1], [xb, yb] = points[i], far = Math.hypot(xb - xa, yb - ya); if (far < 0.5) continue; const n = Math.max(1, Math.ceil(far / 900)), sn = (xb - xa) / far, cs = (ya - yb) / far, step = far / n / NM, course = Math.atan2(sn, cs) / RAD;
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n, x = xa + (xb - xa) * f, y = ya + (yb - ya) * f, [wu, wv] = parts.wind ? E.read(wx.wind, x, y, t) : [0, 0], [cu, cv] = parts.current ? E.read(cur, x, y, t) : [0, 0], high = parts.waves && wx.wave ? E.scalar(wx.wave, x, y, t) : 0;
          // the sea comes from where the wind does, also when the wind itself is left out
          const [su, sv] = parts.wind ? [wu, wv] : E.read(wx.wind, x, y, t), ru = wu - cu, rv = wv - cv, wind = Math.hypot(ru, rv), off = a => Math.abs(((a / RAD - course + 540) % 360 + 360) % 360 - 180), angle = off(Math.atan2(-ru, -rv)), from = off(Math.atan2(-su, -sv));
          const along = cu * sn + cv * cs, across = cu * cs - cv * sn; let kw = usual, v = how === 'speed' ? s.speed : speed(usual, wind, angle, high, from); if (how === 'speed') { kw = power(v, wind, angle, high, from); if (kw > s.max) { kw = s.max; v = speed(kw, wind, angle, high, from); } }
          const z = clamp(across / v, -0.95, 0.95), sog = Math.max(0.3, v * Math.sqrt(1 - z * z) + along), dt = step / sog, r = against(v, wind, angle, high, from), sum = Math.max(1e-6, r.water + r.air + r.sea);
          t += dt; o.hours += dt; o.nm += step; o.kwh += kw * dt; o.fuel += burn(kw) * dt; o.own += s.own * dt; for (const q in r) o.parts[q] += kw * dt * r[q] / sum; o.most = Math.max(o.most, kw); o.slow = Math.min(o.slow, sog);
        }
      }
      o.co2 = o.fuel * FUEL.carbon; return o;
    }
    /* What the weather does to a trip: a calm day, then current, wind and waves put in one after the other. And the same trip at the speed of a calm day. */
    function compare(E, points, wx, t0, still) {
      const none = {}, run = (parts, how) => sail(E, points, wx, t0, { parts, how, still }), calm = run(none), a = run({ current: 1 }), b = run({ current: 1, wind: 1 }), now = run({ current: 1, wind: 1, waves: 1 }), less = (p, q) => ({ hours: p.hours - q.hours, kwh: p.kwh + p.own - q.kwh - q.own, fuel: p.fuel - q.fuel });
      return { calm, now, held: run({ current: 1, wind: 1, waves: 1 }, 'speed'), current: less(a, calm), wind: less(b, a), waves: less(now, b) };
    }
    return { ...s, L, usual, water, air, sea, askew, against, power, speedAt: speed, burn, at, top: () => at(0, 0, 0), sail, compare, shape: { vol, wet, form, weight } };
  }
  return { TYPES, FUEL, make };
}
if (typeof module !== 'undefined') module.exports = makeShips;
