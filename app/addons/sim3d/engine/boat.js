/* How a sailboat moves. No graphics in here.
 *
 * The speed comes from the same polar as in the planner, so a boat in the simulator needs the same time as the plan says. Around that: she needs time to pick up
 * speed and to slow down, she turns with the rudder only while she moves, she heels, slides a little sideways, rolls and pitches in the waves, and stops on the ground.
 *
 * Steer her with  boat.rudder = -1 (port) to 1 (starboard),  boat.engine = true or false,  boat.reef = 0, 1 or 2  and  boat.trim = true (the crew sets the sails). */
(function (SIM) {
  'use strict';
  const { RAD, DEG, MS, wrap, clamp } = SIM, GLIDE = 46;                                         // GLIDE: metres in which she loses more than half of her speed without wind

  // speed from the polar table, in knots
  function polarSpeed(pol, wind, angle) { const f = Math.min(wind * 2, 99.99), i = f | 0, g = f - i, a = Math.min(180, angle), r = a | 0, q = a - r, p = i * 182 + r, t = pol.raw; return (1 - g) * ((1 - q) * t[p] + q * t[p + 1]) + g * ((1 - q) * t[p + 182] + q * t[p + 183]); }
  // the best angle to the wind when the goal lies to windward
  const bestAngle = (pol, wind) => { const f = Math.min(wind * 2, 99), i = f | 0; return pol.upa[i] + (pol.upa[i + 1] - pol.upa[i]) * (f - i); };
  const leeway = angle => 3.6 * clamp((130 - angle) / 85, 0, 1.1);                               // degrees that she slides to leeward

  /* spec: { length, mast, draft, engine (kn), pol: polar made by the planner's engine, reef1, reef2 (kn of wind felt on board) } */
  SIM.makeBoat = function (E, world, waves, spec) {
    const L = spec.length, big = Math.pow(L / 10.7, 0.5), out = [0, 0, 0], clear = Math.max(45, world.chart.cell * 1.5), b = {
      spec, x: 0, y: 0, head: 0, u: 0, turn: 0, rudder: 0, blade: 0, engine: false, reef: 0, half: false, auto: true,
      heel: 0, roll: 0, pitch: 0, nod: 0, rise: 0, lift: 0, sheet: 20, side: 1, luff: 0,
      slow: 0, ease: 0, hits: 0, sog: 0, cog: 0, stw: 0, tws: 0, twd: 0, twa: 0, aws: 0, awa: 0, slide: 0, current: [0, 0], aground: 0, calls: 0, sailed: 0, changed: -99, events: []
    };
    b.place = (x, y, head, speed = 0) => { Object.assign(b, { x, y, head: (head + 360) % 360, u: speed * MS, turn: 0, heel: 0, roll: 0, pitch: 0, nod: 0, aground: 0, back: [x, y] }); };

    // wild: also the quick motions in the waves, which only the boats in view need
    b.step = (dt, t, wild) => {
      const [wu, wv] = world.wind(b.x, b.y, t), [cu, cv] = b.current = world.current(b.x, b.y, t), ru = wu - cu, rv = wv - cv, wind = Math.hypot(ru, rv), from = Math.atan2(-ru, -rv) * DEG, rel = wrap(from - b.head), angle = Math.abs(rel);
      b.tws = Math.hypot(wu, wv); b.twd = (Math.atan2(-wu, -wv) * DEG + 360) % 360; b.twa = rel; if ((rel > 0 ? 1 : 0) !== b.side && angle < 167) { b.side = 1 - b.side; if (!b.engine) b.events.push(angle < 90 ? 'tack' : 'gybe'); } const side = b.side;      // 1: the wind comes from starboard. Before the wind she can run a little by the lee before the boom comes over

      if (b.moored) { b.u *= 1 - Math.min(1, dt); b.engine = false; }
      // ---- speed
      const ahead = wu * -Math.sin(b.head * RAD) + wv * -Math.cos(b.head * RAD); let goal;
      if (b.engine) goal = E.thrust(spec.engine, ahead);
      else if (b.moored) goal = 0; else { goal = polarSpeed(spec.pol, wind, angle); const right = b.wanted === undefined ? b.reef : b.wanted, d = b.reef - right; if (d > 0) goal *= 1 - 0.09 * d; else if (d < 0) goal *= 1 + 0.05 * d; }
      goal = Math.max(0, goal) * MS * (1 - Math.max(b.slow, b.ease));                    // slow: the helmsman eases the sheets, or takes speed off the engine, to let a ship pass. ease: you do
      b.u += (goal * goal - b.u * Math.abs(b.u)) / (GLIDE * big) * dt; if (goal < 0.05 && b.u < 0.05) b.u *= 1 - Math.min(1, dt / 8);
      b.luff += ((!b.engine && angle < 28 ? 1 - angle / 34 : 0) - b.luff) * Math.min(1, dt / 0.7);

      // ---- turning
      b.blade += clamp(clamp(b.rudder, -1, 1) - b.blade, -1.8 * dt, 1.8 * dt); const way = b.u / (5 * MS); let rate = b.blade * 13.5 * Math.min(1.25, way) / big; if (b.engine) rate += b.blade * 3.5;
      if (!b.engine && b.u < 0.55 && angle < 70) rate -= (rel >= 0 ? 1 : -1) * 2.4 * (1 - b.u / 0.55) * Math.min(1, wind / 8);      // no way on, bow to the wind: it blows her round until she can sail again
      b.turn += (rate - b.turn) * Math.min(1, dt / 0.8); b.head = (b.head + b.turn * dt + 360) % 360;

      // ---- where she goes
      const lee = b.engine ? 0 : leeway(angle) * (side ? -1 : 1) * Math.min(1, b.u / 0.8), a = (b.head + lee) * RAD; let gu = b.u * Math.sin(a) + cu * MS, gv = b.u * Math.cos(a) + cv * MS; if (b.aground || b.moored) gu = gv = 0;
      b.slide = lee; const nx = b.x + gu * dt, ny = b.y - gv * dt;
      if (b.aground) {                                                       // three seconds on the ground, then she is pulled back to where the water was deep enough, with the bow to open water
        b.u = 0; b.turn = 0; b.wait += dt; const [px, py] = b.back, d = Math.hypot(px - b.x, py - b.y); if (b.wait > 3) { b.head = (b.head + clamp(wrap(b.free - b.head), -40 * dt, 40 * dt) + 360) % 360; const m = Math.min(1, 2.5 * dt / Math.max(0.1, d)); b.x += (px - b.x) * m; b.y += (py - b.y) * m; if (d < 4 && (Math.abs(wrap(b.free - b.head)) < 5 || b.wait > 60)) b.aground = 0; }
      } else if (world.depth(nx, ny) < 1) { b.aground = 1; b.wait = 0; b.events.push('aground'); let most = -1; const [px, py] = b.back; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; let room = 0; for (let m = 1; m <= 5; m++) { const w = world.toShoal(px + Math.sin(a) * m * clear, py - Math.cos(a) * m * clear); if (w <= 0) break; room += Math.min(w, 4 * clear); } if (room > most) { most = room; b.free = k * 22.5; } } }
      else { b.x = nx; b.y = ny; b.sailed += Math.hypot(gu, gv) * dt; if (world.toShoal(nx, ny) > clear) b.back = [nx, ny]; }
      b.sog = Math.hypot(gu, gv) / MS; if (b.sog > 0.2) b.cog = (Math.atan2(gu, gv) * DEG + 360) % 360; b.stw = b.u / MS;
      const au = wu - gu / MS, av = wv - gv / MS; b.aws = Math.hypot(au, av); b.awa = wrap(Math.atan2(-au, -av) * DEG - b.head);

      // ---- reefs: the wind felt on board decides, and it must last a little
      b.felt = b.felt === undefined ? b.aws : b.felt + (b.aws - b.felt) * Math.min(1, dt / 40); const need = b.felt > spec.reef2 && spec.reef2 ? 2 : b.felt > spec.reef1 && spec.reef1 ? 1 : 0, less = b.felt > spec.reef2 - 2 && spec.reef2 ? 2 : b.felt > spec.reef1 - 2 && spec.reef1 ? 1 : 0;
      b.wanted = need > (b.wanted || 0) ? need : Math.min(b.wanted || 0, Math.max(need, less)); if (b.auto) b.reef = b.wanted;

      // ---- heel, roll and pitch: springs that the wind and the waves push
      const area = b.engine || b.moored ? 0.05 : [1, 0.74, 0.54][b.reef], x = Math.abs(b.awa), lean = 21 * area * Math.pow(b.aws / 17, 1.55) * Math.pow(Math.sin(Math.min(180, x) * RAD), 0.8) * (x > 90 ? 1 - 0.45 * (x - 90) / 90 : 1) * (x < 24 ? x / 24 : 1); let across = 0, along = 0;
      if (wild) {
        const s = Math.sin(b.head * RAD), c = -Math.cos(b.head * RAD), px = b.x - waves.x, py = b.y - waves.y; let z = 0; for (const f of [-0.36, 0, 0.36]) { waves.at(px + s * L * f, py + c * L * f, out, L * 0.6); z += out[0] / 3; along += (out[1] * s + out[2] * c) / 3; across += (out[1] * -c + out[2] * s) / 3; }
        b.lift += ((z - b.rise) * 9 - b.lift * 3.4) * dt; b.rise += b.lift * dt; b.nod += ((Math.atan(along) * DEG * 0.85 - b.pitch) * 7 - b.nod * 2.6) * dt; b.pitch += b.nod * dt;
      }
      const tilt = clamp(lean, 0, 44) * (b.awa > 0 ? -1 : 1);                                  // to starboard is positive; wind from starboard leans her to port
      if (dt > 0.2) { b.roll = 0; b.heel += (tilt - b.heel) * Math.min(1, dt / 2); } else { b.roll += ((tilt - Math.atan(across) * DEG * 0.6 - b.heel) * 3.2 - b.roll * 1.9) * dt; b.heel += b.roll * dt; }
      const want = clamp(x < 30 ? 6 + x * 0.12 : 9.6 + (x - 30) * 0.52, 4, 84); b.sheet += (want - b.sheet) * Math.min(1, dt / 1.6);      // how far the boom is let out, in degrees
    };
    return b;
  };
  Object.assign(SIM, { polarSpeed, bestAngle, leeway });
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
