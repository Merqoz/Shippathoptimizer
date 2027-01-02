/* Motor ships: how fast they go and what it takes, in wind, waves and current. No page and no graphics in here; the planner, its worker, the simulator and the tests use the same numbers.
 *
 * A ship goes as fast as her engine can push her against four things:
 *   the water   friction and the waves that she makes herself. Large ships: J. Holtrop and G. Mennen (1982, 1984). Small boats: friction, and a wave part that grows with the
 *               fourth power of the speed, fitted to what fishing boats of 15 m use
 *   the air     the wind felt on board, on all that stands above the water, with what W. Blendermann (1994) found in wind tunnels for loaded tankers, empty tankers and fishing boats.
 *               Forecasts give the wind at 10 m. Nearer to the water there is less of it and higher up more. Wind from behind helps a little
 *   the waves   large ships: STAWAVE-1 (ISO 15016), 1/16 of the weight of the water in the wave, times the beam, times the root of beam to length of the bow. Small boats: G. Kreitner (ITTC 2005).
 *               That one holds while the waves are not much longer than the boat. Longer ones lift her, so beyond a height of an eighth of her length they hardly slow her more.
 *               Both in full from 45 degrees on each side of the bow, nothing from right behind
 *   the drift   wind from the side pushes her sideways and turns her. She goes a little askew and holds some rudder to stay on her line: D. Clarke (1983) for the hull, M. Fujii for the rudder,
 *               and what both cost after ISO 15016 (2002)
 * The current is not a resistance: it carries the water, and the ship in it.
 *
 * A real ship needs a little more or less than such formulas say. "fit" is the factor between the two, found from what she burns a day (see SIZES and fit()).
 *
 * Units: metres, knots, hours, kilowatts, kilonewtons, degrees. A forecast is made of fields as in js/engine.js. */
function makeShips() {
  'use strict';
  const MS = 0.514444, G = 9.81, SEA = 1.025, AIR = 0.001225, NU = 1.35e-6, RAD = Math.PI / 180, NM = 1852;      // SEA, AIR: tonnes in a cubic metre, so that forces come out in kN. NU: how thick sea water of 10 degrees is

  /* length over all, beam, draft, height: from the water to the highest point, for bridges. block: how full the hull is. max: the engine (kW). speed: what the captain sails on a calm day.
   * good: how much of the engine's work reaches the water. burns: grams of gas oil for a kWh. own: kW that the ship uses for herself. free: metres of hull above the water when she is loaded.
   * front, flank: square metres of house, funnel and gear above the hull, seen from ahead and from the side (fishing boat: with the hull). tall: how high the middle of that stands, above the hull.
   * aft: where it stands, in lengths behind the middle. push: how the wind takes hold: from the side, from ahead, from behind, and how these work together when it comes at an angle. blade: size of the rudder, as a share of length times draft */
  const TYPES = {
    tanker: { type: 'tanker', name: 'Oil tanker', what: 'Product tanker for 50,000 tonnes', length: 183, beam: 32.2, draft: 11, height: 38, speed: 13, block: 0.815, mid: 0.995, top: 0.90, between: 0.96, bow: 0.16, free: 8.1, front: 450, flank: 530, tall: 7.5, aft: 0.36, push: [0.70, 0.90, 0.55, 0.40], light: [0.70, 0.75, 0.55, 0.40], blade: 1 / 58, max: 9480, fit: 1, good: 0.74 * 0.985, burns: 171, own: 700, large: true, swing: { heave: 8.5, pitch: 8.2, roll: 12.5, calm: 0.08, still: 0.08 } },
    fishing: { type: 'fishing', name: 'Fishing boat', what: 'Coastal fishing boat just under 15 metres', length: 14.9, beam: 5.2, draft: 2.4, height: 9.5, speed: 9, block: 0.55, mid: 0.84, top: 0.80, between: 0.91, bow: 0.35, free: 0, front: 27, flank: 58, tall: 2.6, aft: 0.03, push: [0.95, 0.70, 0.70, 0.40], light: [0.95, 0.70, 0.70, 0.40], blade: 1 / 28, max: 350, fit: 1, good: 0.50, burns: 208, own: 12, large: false, swing: { heave: 2.5, pitch: 2.6, roll: 4.3, calm: 0.14, still: 0.14 } }
  };
  /* Ships of known size. Tankers: the standard ships of the Baltic Exchange (Guide to Market Benchmarks, May 2025) with what they burn a day, loaded, at 13 knots: day, in tonnes of heavy oil.
   * Their length, beam, draft, height and engine are the usual ones for such ships. Fishing boats: two that were for sale in Norway in 2025 and 2026. hour: litres an hour at that speed, where it was told. like: takes the factor of that boat in the list, which is of the same kind */
  const SIZES = {
    tanker: [{ name: 'Product tanker, 50,000 tonnes', what: 'Product tanker for 50,000 tonnes', day: 23.3 }, { name: 'Small tanker, 37,000 tonnes', what: 'Product tanker for 37,000 tonnes', length: 183, beam: 27.4, draft: 10.5, height: 36, max: 7860, day: 21.3 }, { name: 'Aframax, 115,000 tonnes', what: 'Crude oil tanker for 115,000 tonnes', length: 250, beam: 44, draft: 13.6, height: 39, max: 13560, day: 35.3 }, { name: 'Suezmax, 160,000 tonnes', what: 'Crude oil tanker for 160,000 tonnes', length: 274, beam: 48, draft: 16, height: 42, max: 16860, day: 38.5 }, { name: 'Supertanker, 300,000 tonnes', what: 'Crude oil tanker for 300,000 tonnes', length: 333, beam: 60, draft: 20.5, height: 47, max: 25480, day: 57.3 }],
    fishing: [{ name: 'Coastal boat, 15 m', what: 'Coastal fishing boat just under 15 metres', like: 1 }, { name: 'Sjark, 11 m', what: 'Sjark, a small coastal fishing boat', length: 10.99, beam: 4.15, draft: 2.02, height: 7.5, speed: 7.5, max: 294, hour: 20 }, { name: 'Seiner, 31 m', what: 'Coastal seiner', length: 31.3, beam: 8.2, draft: 4.15, height: 17, speed: 10.5, max: 735 }]
  };
  const EMPTY = 0.6;                                         // an empty tanker takes sea water in her side tanks and then lies at about this share of her full draft
  /* What she burns. Heavy oil is what is left when crude oil is refined: thick, cheap and full of sulphur. heat: MJ in a kg. carbon: kg of CO2 for each kg that is burnt (IMO). density: kg in a litre. barrels: in a tonne */
  const FUEL = { gas: { heat: 42.7, carbon: 3.206, density: 0.845, barrels: 7.45 }, heavy: { heat: 40.2, carbon: 3.114, density: 0.98, barrels: 6.35 } };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  function make(given) {
    const s = { ...TYPES[given.type], ...given }, base = TYPES[s.type], k = s.length / base.length, b = s.beam / base.beam, full = s.full = Math.max(s.full || 0, s.draft), up = full - s.draft, light = clamp(up / ((1 - EMPTY) * full), 0, 1); if (up) s.block = 1 - (1 - s.block) * Math.cbrt(full / s.draft);      // up: how much higher she lies than with her cargo. There her hull is slimmer
    const L = s.length * s.between, B = s.beam, T = s.draft, vol = L * B * T * s.block, CP = s.block / s.mid, weight = vol * SEA * G;
    // a ship of another size: what stands above the water and the engine grow with her
    const house = s.large ? Math.pow(k, 0.4) : k; s.free = s.large ? base.free * Math.pow(k, 0.25) + up : 0; s.front = s.large ? base.front * b ** 0.7 * k ** 0.2 : base.front * b * k; s.flank = s.large ? base.flank * k : base.flank * k * k; if (!given.max) s.max = base.max * k ** 1.75 * b ** 0.5; if (!given.own) s.own = base.own * k ** 1.2; if (!given.swing) s.swing = Object.fromEntries(Object.entries(base.swing).map(([n, v]) => [n, /calm|still/.test(n) ? v : v * Math.sqrt(k)]));
    const bulb = s.large ? 0.08 * B * T * s.mid : 0, wet = L * (2 * T + B) * Math.sqrt(s.mid) * (0.453 + 0.4425 * s.block - 0.2862 * s.mid - 0.003467 * B / T + 0.3696 * s.top) + 2.38 * bulb / s.block;
    const LR = L * (1 - CP), form = s.large ? 0.93 + 0.487118 * (B / L) ** 1.06806 * (T / L) ** 0.46106 * (L / LR) ** 0.121563 * (L ** 3 / vol) ** 0.36486 * (1 - CP) ** -0.604247 : 1.40, rough = s.large ? Math.max(0.0003, 0.006 * (L + 100) ** -0.16 - 0.00205) : 0.0006;
    // the waves that she makes (Holtrop and Mennen)
    const c7 = B / L < 0.11 ? 0.229577 * (B / L) ** (1 / 3) : B / L < 0.25 ? B / L : 0.5 - 0.0625 * L / B, entry = 1 + 89 * Math.exp(-((L / B) ** 0.80856) * (1 - s.top) ** 0.30484 * (1 - CP) ** 0.6367 * (LR / B) ** 0.34574 * (100 * vol / L ** 3) ** 0.16302), c1 = 2223105 * c7 ** 3.78613 * (T / B) ** 1.07961 * (90 - entry) ** -1.37565, c3 = 0.56 * bulb ** 1.5 / (B * T * (0.31 * Math.sqrt(bulb) + 0.55 * T)), c2 = Math.exp(-1.89 * Math.sqrt(c3));
    const c16 = CP < 0.8 ? 8.07981 * CP - 13.8673 * CP ** 2 + 6.984388 * CP ** 3 : 1.73014 - 0.7067 * CP, m1 = 0.0140407 * L / T - 1.75254 * Math.cbrt(vol) / L - 4.79323 * B / L - c16, slim = L ** 3 / vol, c15 = slim < 512 ? -1.69385 : slim > 1727 ? 0 : -1.69385 + (L / Math.cbrt(vol) - 8) / 2.36, turn = 1.446 * CP - 0.03 * L / B;
    const own = v => { const fn = Math.max(0.01, v / Math.sqrt(G * L)); return s.large ? c1 * c2 * weight * Math.exp(m1 * fn ** -0.9 + c15 * 0.4 * Math.exp(-0.034 * fn ** -3.29) * Math.cos(turn / (fn * fn))) : 0.48 * weight * fn ** 4; };

    // the four parts, in kN. v: knots through the water
    const flow = kn => { const v = Math.max(0.05, kn * MS), q = 0.5 * SEA * v * v * wet, cf = 0.075 / (Math.log10(v * L / NU) - 2) ** 2; return q * (cf * (form + 0.04) + rough) + own(v); }, water = kn => s.fit * flow(kn);
    // the wind. kn: her speed, wind: knots at 10 m, angle: degrees from the bow that the true wind comes from. AF, AL: square metres from ahead and from the side, zf, zl: how high the middle of each lies
    const hf = 0.97 * B * s.free, hl = 0.98 * s.length * s.free, AF = hf + s.front, AL = hl + s.flank, mid = s.free + s.tall * house, zf = (hf * s.free / 2 + s.front * mid) / AF, zl = (hl * s.free / 2 + s.flank * mid) / AL, kf = (Math.max(1.5, zf) / 10) ** (1 / 7), kl = (Math.max(1.5, zl) / 10) ** (1 / 7), [CT, CA, CB, MIX] = base.push.map((v, i) => v + (base.light[i] - v) * light), centre = -s.aft * s.flank / AL;
    const felt = (kn, wind, angle) => { const x = wind * Math.cos(angle) + kn, y = wind * Math.sin(angle); return [0.5 * AIR * (x * x + y * y) * MS * MS, Math.atan2(Math.abs(y), x)]; }, join = (g, c) => 1 - MIX / 2 * (1 - c * AF / AL / CT) * Math.sin(2 * g) ** 2;
    const ahead = (kn, wind, angle) => { const [q, g] = felt(kn, wind * kf, angle), c = g < Math.PI / 2 ? CA : CB; return q * AF * c * Math.cos(g) / join(g, c); }, still = kn => 0.5 * AIR * (kn * MS) ** 2 * AF * CA;
    /* What a side wind does: [the push from the side (kN), the angle that she drifts by, the rudder that holds her on her course (both in radians), what the two cost (kN)].
     * The hull pushes back ahead of the middle, the rudder at the stern, and the wind works near the middle: three forces that must be in balance, and so must their turning. */
    const grip = Math.PI * T * T * (1 + 0.4 * s.block * B / T), lead = (0.5 + 2.4 * T / L) / (1 + 0.4 * s.block * B / T), fin = s.blade * L * full * Math.min(1, (T + 0.1 * full) / (0.75 * full)) * 2.5 * 1.2;
    const askew = (kn, wind, angle) => {
      const [p, g] = felt(kn, wind * kl, angle * RAD), c = g < Math.PI / 2 ? CA : CB, side = p * AL * CT * Math.sin(g) / join(g, c), arm = centre - 0.18 * (g - Math.PI / 2), v = Math.max(1, kn * MS), q = 0.5 * SEA * v * v, hull = Math.max(0, side * (0.5 + arm) / (0.5 + lead)), a = q * grip, e = q * 0.8 * L * T;
      const drift = Math.min(0.35, (Math.sqrt(a * a + 4 * e * hull) - a) / (2 * e)), rudder = clamp((side - hull) / (q * fin * 1.25), -0.61, 0.61); return [side, drift, rudder, q * (Math.PI / 2 * T * T * drift * drift + 0.75 * fin * rudder * rudder)];
    };
    // minus what still air takes, because that is part of what the engine needs on a calm day too. Her bow points a little into the wind, by the angle that she drifts
    const air = (kn, wind, angle) => { const [, drift, , cost] = askew(kn, wind, angle); return ahead(kn, wind, angle * RAD - drift) - still(kn) + cost; };
    const facing = angle => clamp(1.1716 * (1 + Math.cos(angle * RAD)) / 2, 0, 1), sea = (high, angle) => facing(angle) * (s.large ? SEA * G * high * high * B * Math.sqrt(B / (s.bow * L)) / 16 : 0.64 * SEA * G * high * high * s.block * B * B / L / (1 + (high / (0.12 * L)) ** 2));
    const against = (kn, wind, angle, high, from = angle) => ({ water: water(kn) + still(kn), air: wind ? air(kn, wind, angle) : 0, sea: sea(high, from) }), all = (...a) => { const r = against(...a); return r.water + r.air + r.sea; };

    // kW at the engine for a speed, and the speed for so many kW (the force grows with the speed, so there is only one)
    const power = (kn, wind = 0, angle = 0, high = 0, from = angle) => Math.max(0, all(kn, wind, angle, high, from)) * kn * MS / s.good, usual = s.power || Math.min(s.max, power(s.speed));
    const speed = (kw, wind = 0, angle = 0, high = 0, from = angle) => { let a = 0.3, b = s.speed * 1.6; if (power(a, wind, angle, high, from) > kw) return a; for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (power(m, wind, angle, high, from) > kw) b = m; else a = m; } return (a + b) / 2; };
    // kg of fuel in an hour. An engine burns least for its work at about three quarters of its power (IMO, fourth greenhouse gas study). A kg of heavy oil holds less heat than a kg of gas oil, so it takes more of it
    const burn = (kw, oil = 'gas') => { const load = clamp(kw / s.max, 0.05, 1); return (kw * s.burns * (0.455 * load * load - 0.710 * load + 1.280) + s.own * 210) / 1000 * FUEL.gas.heat / FUEL[oil].heat; };

    /* The same as a table, for the search: knots for so much wind (kn), from so many degrees off the bow, in waves of so many metres. */
    let grid = null; const WIND = 4, TURN = 15, HIGH = 0.25, nw = 17, na = 13, nh = 37, table = () => { grid = new Float32Array(nw * na * nh); for (let h = 0, i = 0; h < nh; h++) for (let w = 0; w < nw; w++) for (let a = 0; a < na; a++, i++) grid[i] = speed(usual, w * WIND, a * TURN, h * HIGH); return grid; };
    const at = (wind, angle, high) => { const g = grid || table(), w = Math.min(wind / WIND, nw - 1.001), a = Math.min(Math.abs(angle) / TURN, na - 1.001), h = Math.min(high / HIGH, nh - 1.001), i = w | 0, j = a | 0, k = h | 0, p = w - i, q = a - j, r = h - k, n = (k * nw + i) * na + j, m = n + nw * na, f = o => (g[o] * (1 - q) + g[o + 1] * q) * (1 - p) + (g[o + na] * (1 - q) + g[o + na + 1] * q) * p; return f(n) * (1 - r) + f(m) * r; };

    /* A trip along a line of points, as the weather wants it.  E: the route engine, wx: the forecast, t0: hours, still: no current.
     * how: 'power': the engine gives the usual power all the way, 'speed': she holds the usual speed through the water as long as the engine can.
     * parts: which of { current, wind, waves } there are. oil: what she burns after so many metres, 'gas' or 'heavy' (js/oil.js).
     * Gives { hours, kwh, fuel (kg), heavy: kg of that which is heavy oil, far: nautical miles on it, co2 (kg), parts: kWh against { water, air, sea }, own: kWh for the ship herself, most: kW, slow: lowest speed,
     *         back, helps: hours that the wind holds her back and pushes her, side: its strongest push from the side (kN), drift, rudder: the most that she points into the wind for it, and its rudder (degrees), away: the most that she would drift without that (metres a minute) } */
    function sail(E, points, wx, t0, { how = 'power', parts = { current: 1, wind: 1, waves: 1 }, still = false, oil = null } = {}) {
      const o = { hours: 0, kwh: 0, fuel: 0, heavy: 0, far: 0, co2: 0, parts: { water: 0, air: 0, sea: 0 }, own: 0, most: 0, slow: 99, nm: 0, back: 0, helps: 0, side: 0, drift: 0, away: 0, rudder: 0 }, cur = still ? wx.still : wx.current; let t = t0, gone = 0, long = 0; for (let i = 1; i < points.length; i++) long += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); const piece = Math.max(900, long / 2500);      // metres. Longer on an ocean, where the forecast is coarse too
      for (let i = 1; i < points.length; i++) {
        const [xa, ya] = points[i - 1], [xb, yb] = points[i], far = Math.hypot(xb - xa, yb - ya); if (far < 0.5) continue; const n = Math.max(1, Math.ceil(far / piece)), sn = (xb - xa) / far, cs = (ya - yb) / far, step = far / n / NM, course = Math.atan2(sn, cs) / RAD;
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n, x = xa + (xb - xa) * f, y = ya + (yb - ya) * f, [wu, wv] = parts.wind ? E.read(wx.wind, x, y, t) : [0, 0], [cu, cv] = parts.current ? E.read(cur, x, y, t) : [0, 0], high = parts.waves && wx.wave ? E.scalar(wx.wave, x, y, t) : 0;
          // the sea comes from where the wind does, also when the wind itself is left out
          const [su, sv] = parts.wind ? [wu, wv] : E.read(wx.wind, x, y, t), ru = wu - cu, rv = wv - cv, wind = Math.hypot(ru, rv), off = a => Math.abs(((a / RAD - course + 540) % 360 + 360) % 360 - 180), angle = off(Math.atan2(-ru, -rv)), from = off(Math.atan2(-su, -sv));
          const along = cu * sn + cv * cs, across = cu * cs - cv * sn; let kw = usual, v = how === 'speed' ? s.speed : speed(usual, wind, angle, high, from); if (how === 'speed') { kw = power(v, wind, angle, high, from); if (kw > s.max) { kw = s.max; v = speed(kw, wind, angle, high, from); } }
          const z = clamp(across / v, -0.95, 0.95), sog = Math.max(0.3, v * Math.sqrt(1 - z * z) + along), dt = step / sog, r = against(v, wind, angle, high, from), sum = Math.max(1e-6, r.water + r.air + r.sea), use = oil ? oil(gone + far * f) : 'gas', kg = burn(kw, use) * dt;
          t += dt; o.hours += dt; o.nm += step; o.kwh += kw * dt; o.fuel += kg; o.co2 += kg * FUEL[use].carbon; if (use === 'heavy') { o.heavy += kg; o.far += step; } o.own += s.own * dt; for (const q in r) o.parts[q] += kw * dt * r[q] / sum; o.most = Math.max(o.most, kw); o.slow = Math.min(o.slow, sog);
          if (parts.wind) { if (r.air > 0.01 * sum) o.back += dt; else if (r.air < -0.01 * sum) o.helps += dt; const [side, drift, rudder] = askew(v, wind, angle); o.side = Math.max(o.side, side); o.drift = Math.max(o.drift, drift / RAD); o.away = Math.max(o.away, Math.sin(drift) * v * NM / 60); o.rudder = Math.max(o.rudder, Math.abs(rudder) / RAD); }
        }
        gone += far;
      }
      return o;
    }
    /* What the weather does to a trip: a calm day, then current, wind and waves put in one after the other. And the same trip at the speed of a calm day. */
    function compare(E, points, wx, t0, still, oil) {
      const none = {}, run = (parts, how) => sail(E, points, wx, t0, { parts, how, still, oil }), calm = run(none), a = run({ current: 1 }), b = run({ current: 1, wind: 1 }), now = run({ current: 1, wind: 1, waves: 1 }), less = (p, q) => ({ hours: p.hours - q.hours, kwh: p.kwh + p.own - q.kwh - q.own, fuel: p.fuel - q.fuel });
      return { calm, now, held: run({ current: 1, wind: 1, waves: 1 }, 'speed'), current: less(a, calm), wind: less(b, a), waves: less(now, b) };
    }
    return { ...s, L, AF, AL, usual, water, still, air, sea, askew, against, power, speedAt: speed, burn, at, top: () => at(0, 0, 0), sail, compare, shape: { vol, wet, form, weight } };
  }
  /* How much more or less water resistance a ship has than the formulas say, from what she burns on a calm day: kg an hour at her speed. Gives the factor */
  function fit(given, kg, oil = 'gas') {
    const z = make({ ...given, fit: 1 }), still = z.water(z.speed) ; let a = 0, b = 3 * z.max; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (z.burn(m, oil) > kg) b = m; else a = m; }
    return clamp((a * z.good / (z.speed * MS) - z.still(z.speed)) / still, 0.4, 2.5);
  }
  for (const [type, list] of Object.entries(SIZES)) for (const q of list) { Object.assign(q, { ...Object.fromEntries(['length', 'beam', 'draft', 'height', 'speed', 'max'].map(k => [k, TYPES[type][k]])), ...q }); const g = { type, ...Object.fromEntries(['length', 'beam', 'draft', 'height', 'speed', 'max'].map(k => [k, q[k]])) }; q.fit = q.day ? fit({ ...g, speed: 13 }, q.day * 1000 / 24, 'heavy') : q.hour ? fit(g, q.hour * FUEL.gas.density) : 1; }
  for (const list of Object.values(SIZES)) for (const q of list) if (q.like !== undefined) q.fit = list[q.like].fit; for (const type in TYPES) TYPES[type].fit = SIZES[type][0].fit;
  return { TYPES, SIZES, FUEL, EMPTY, make, fit };
}
if (typeof module !== 'undefined') module.exports = makeShips;
