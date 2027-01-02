/* A motor ship of the trip, and her pilot. No graphics in here.
 *
 * The forces are those of the planner (js/ship.js): water, air and waves against her, and what the engine gives. Here they work on her mass, second by second, so she needs minutes to get under way
 * and miles to stop. She turns as K. Nomoto describes it (1957): the rudder gives a turn that builds up slowly, and both the time for that and the circle grow with her length. In a turn she slides
 * outwards and loses speed. The wind pushes her to the side and turns her bow into the wind, and the current carries her. Below six knots tugs hold a large ship against the wind, as in a real harbour.
 * Every second she counts what the engine gives and what it burns: kwh, fuel (kg), heavy: kg of that which is heavy oil, and shares: what goes against water, air and waves.
 * oil: what she burns now, 'gas' or 'heavy'. wind: what the wind does now: { side: kN from the side, ahead: kN that it holds her back, drift: degrees that she goes askew, slip: the same, plus to starboard, rudder: -1 to 1 that it asks for }.
 *
 *   SIM.makeShip(world, waves, spec)     spec: a ship made by makeShips().make(...).   ship.rudder = -1 to 1, ship.ease = 0 (the usual power) to 1 (stop)
 *   SIM.makePilot(world, ship, o)        steers her along a route, with the same handles as the helmsman of a sailboat (engine/helm.js) */
(function (SIM) {
  'use strict';
  const { RAD, DEG, MS, wrap, clamp } = SIM;

  SIM.makeShip = function (world, waves, spec) {
    const L = spec.L, mass = spec.shape.vol * 1.025 * 1.06, circle = spec.large ? 1.55 : 1.45, lag = spec.large ? 1.55 : 1.3, hands = spec.large ? 13 : 3.5, wake = spec.large ? 45 : 4, deep = spec.draft > 8.5 ? 3 : spec.draft > 4 ? 2 : 1, ride = SIM.makeRide(waves, spec.length, spec.swing), b = {
      spec, x: 0, y: 0, head: 0, u: 0, turn: 0, rudder: 0, blade: 0, engine: true, reef: 0, half: false, auto: true, heel: 0, roll: 0, pitch: 0, nod: 0, rise: 0, lift: 0, sheet: 0, side: 1, luff: 0, slow: 0, ease: 0, hits: 0, dive: 0, yaw: 0, steep: 0,
      sog: 0, cog: 0, stw: 0, tws: 0, twd: 0, twa: 0, aws: 0, awa: 0, slide: 0, current: [0, 0], aground: 0, sailed: 0, events: [], kw: 0, kwh: 0, own: 0, fuel: 0, heavy: 0, oil: 'gas', wind: { side: 0, ahead: 0, drift: 0, slip: 0, rudder: 0 }, shares: { water: 0, air: 0, sea: 0 }, parts: { water: 0, air: 0, sea: 0 }, along: 0, high: 0
    };
    // the course out of a tight place: the one with the most deep water on both sides of it, and near to where the track goes (b.way)
    const space = deep > 1 ? world.toDeep : world.toShoal, open = (x, y) => { let best = [b.head, -1e9]; for (let c = 0; c < 360; c += 15) { const a = c * RAD; let least = 2 * L; for (const f of [0.4, 0.8, 1.3, 2, 3, 4.5]) least = Math.min(least, space(x + Math.sin(a) * L * f, y - Math.cos(a) * L * f)); const v = least - 0.25 * L * Math.abs(wrap(c - (b.way === undefined ? b.head : b.way))) / 90; if (v > best[1]) best = [c, v]; } return best[0]; };
    // how she answers the rudder at a speed (m/s): seconds until the turn has built up, and degrees a second with the rudder hard over
    b.answer = (v = Math.max(1, b.u)) => ({ wait: lag * L / v, most: v / (circle * L) * DEG });
    b.place = (x, y, head, speed = 0) => { Object.assign(b, { x, y, head: (head + 360) % 360, u: speed * MS, turn: 0, heel: 0, roll: 0, pitch: 0, nod: 0, aground: 0, back: [x, y] }); };

    b.step = (dt, t, wild) => {
      const [wu, wv] = world.wind(b.x, b.y, t), [cu, cv] = b.current = world.current(b.x, b.y, t), ru = wu - cu, rv = wv - cv, wind = Math.hypot(ru, rv), rel = wrap(Math.atan2(-ru, -rv) * DEG - b.head), sea = world.sea(b.x, b.y, t), high = b.high = sea.high < 0.06 ? 0 : sea.high, from = Math.abs(wrap(sea.to * DEG + 180 - b.head));
      b.tws = Math.hypot(wu, wv); b.twd = (Math.atan2(-wu, -wv) * DEG + 360) % 360; b.twa = wrap(b.twd - b.head); b.side = b.twa > 0 ? 1 : 0;

      // ---- the engine: the usual power, less when she eases. It follows the order slowly
      const order = b.moored || b.aground ? 0 : Math.pow(clamp(1 - Math.max(b.slow, b.ease), 0, 1), 3) * spec.usual; b.kw += (order - b.kw) * Math.min(1, dt / (spec.large ? 25 : 2.5));
      // ---- speed: what the propeller gives against what holds her back
      const kn = b.u / MS, r = spec.against(kn, wind, Math.abs(rel), high, from), pull = b.kw * spec.good / Math.max(b.u, 0.32 * spec.speed * MS), tight = clamp(b.turn * RAD * L / Math.max(0.5, b.u), -1.2, 1.2), all = r.water * (1 + 5.5 * tight * tight) + r.air + r.sea; b.u = Math.max(0, b.u + (pull - (b.u > 0.05 ? all : 0)) / mass * dt); if (b.moored) b.u *= 1 - Math.min(1, dt / 6);
      { const f = Math.min(1, dt / 8), sum = Math.max(0.1, r.water + r.air + r.sea); for (const k in b.shares) { b.shares[k] += (r[k] / sum - b.shares[k]) * f; if (!b.moored) b.parts[k] += b.kw * r[k] / sum * dt / 3600; } if (!b.moored) { b.kwh += b.kw * dt / 3600; b.own += spec.own * dt / 3600; const kg = spec.burn(b.kw, b.oil) * dt / 3600; b.fuel += kg; if (b.oil === 'heavy') b.heavy += kg; } }

      // ---- turning. The wind on her side turns her bow, as much as a little rudder does, and most when she is slow
      const held = spec.large ? clamp((kn - 3) / 4, 0.12, 1) : 1, [push, lee0, turns] = spec.askew(Math.max(kn, 2), wind, Math.abs(rel)), lee = lee0 * held, weather = clamp(turns / (35 * RAD), -1, 1) * held * Math.sign(rel), { wait, most } = b.answer(); Object.assign(b.wind, { side: push * Math.sign(rel), ahead: r.air, drift: lee * DEG, slip: -lee * DEG * Math.sign(rel), rudder: weather }); b.blade += clamp(clamp(b.rudder, -1, 1) - b.blade, -dt / hands, dt / hands);
      b.turn += ((b.blade + weather) * Math.min(1, b.u / 1.2) * most + (wild ? b.yaw : 0) - b.turn) * Math.min(1, dt / wait); b.head = (b.head + b.turn * dt + 360) % 360;

      // ---- where she goes: she slides outwards in a turn, and to leeward in a side wind
      const off = -clamp(0.30 * tight, -0.3, 0.3) * DEG, drift = -lee * DEG * Math.sign(rel), a = (b.head + off + drift) * RAD; let gu = b.u * Math.sin(a) + cu * MS, gv = b.u * Math.cos(a) + cv * MS; if (b.aground || b.moored) gu = gv = 0; b.slide = off + drift; const nx = b.x + gu * dt, ny = b.y - gv * dt;
      if (b.aground) { b.u = b.turn = 0; b.wait += dt; const [px, py] = b.back, d = Math.hypot(px - b.x, py - b.y), e = wrap(b.out - b.head), most = (spec.large ? 3 : 12) * dt; if (b.wait > 4) { const m = Math.min(1, (spec.large ? 6 : 2.5) * dt / Math.max(0.1, d)); b.x += (px - b.x) * m; b.y += (py - b.y) * m; if (d < 60) b.head = (b.head + clamp(e, -most, most) + 360) % 360; if (d < 4 && Math.abs(e) < 4) b.aground = 0; } }      // tugs pull her back to where it was deep enough, and turn her bow to the deep water
      else if (world.depth(nx, ny) < (world.chart.world ? 1 : deep)) { b.aground = 1; b.wait = 0; b.out = open(...b.back); b.events.push('aground'); } else { b.x = nx; b.y = ny; b.sailed += Math.hypot(gu, gv) * dt; const room = deep > 1 ? world.toDeep(nx, ny) : world.toShoal(nx, ny); if (room > Math.max(60, L * 0.6) || !b.back) b.back = [nx, ny]; }
      b.sog = Math.hypot(gu, gv) / MS; if (b.sog > 0.2) b.cog = (Math.atan2(gu, gv) * DEG + 360) % 360; b.stw = b.u / MS; b.along = cu * Math.sin(b.head * RAD) + cv * Math.cos(b.head * RAD); const au = wu - gu / MS, av = wv - gv / MS; b.aws = Math.hypot(au, av); b.awa = wrap(Math.atan2(-au, -av) * DEG - b.head);

      // ---- she leans: to the outside of a turn, a little before the wind, and with the waves
      const lean = clamp(tight * b.u * b.u / (9.81 * L) * (spec.large ? 260 : 190), -9, 9) * -1 - Math.sign(b.awa) * clamp(push / (mass * 9.81) * (spec.large ? 420 : 300), 0, 7); ride(b, dt, wild, lean, 0);
    };
    b.wake = wake; return b;
  };

  // o: { lane: metres to the right of the line }
  SIM.makePilot = function (world, ship, o = {}) {
    const spec = ship.spec, L = spec.length, room = spec.draft > 4 ? world.toDeep : world.toShoal, safe = world.chart.world ? 1.1 * world.chart.cell : Math.max(60, L * 0.5), wide = world.chart.world ? world : Object.create(world, { toShoal: { value: room } });
    let P = [], T = [], drawn = [], sum = [0], turns = [], plan = null, whole = 0, clock = 0, life = 0, drift = 0, bends = 0, asked = -99, leant = [0, -999], aside = 0, stuck = false, near0 = false, hard = false, now = 0, feed = 0;
    // which oil she burns, by the metres along the planned line (js/oil.js in the planner)
    const oil = s => { const l = plan && plan.oil; if (!l || !l.length) return 'gas'; const d = s / (whole || 1) * l[l.length - 1].to; for (const q of l) if (d <= q.to) return q.kind; return l[l.length - 1].kind; };
    const h = { on: true, leg: 0, mode: 2, want: 0, off: 0, toGo: 0, total: 0, done: false, turnIn: 0, turn: 0, next: '', at: null, spots: [], lane: o.lane || 0, clear: null, dodge: null, calm: false, pinned: false, waiting: false, beating: false, get line() { return drawn; }, get route() { return { points: P, modes: P.slice(1).map(() => 2) }; }, get round() { return h.on && bends > h.leg ? bends : 0; } };
    // the track: a curve in every bend, with a circle that she follows with moderate rudder, as a pilot plans it. Smaller where the legs are short or the water is shallow. T: [x, y, leg], and drawn: the same with fewer points, for the line on the water
    const curves = () => {
      T = [[...P[0], 0]]; drawn = [P[0]]; const starts = [0]; for (let i = 1; i + 1 < P.length; i++) {
        const [ax, ay] = P[i - 1], [bx, by] = P[i], [cx, cy] = P[i + 1], l1 = Math.hypot(bx - ax, by - ay) || 1, l2 = Math.hypot(cx - bx, cy - by) || 1, d = Math.atan2(bx - ax, -(by - ay)), turn = wrap((Math.atan2(cx - bx, -(cy - by)) - d) * DEG) * RAD, half = Math.abs(turn) / 2; if (half < 0.01 || half > 1.35) { starts.push(T.length); T.push([bx, by, i]); drawn.push(P[i]); continue; }
        const t = Math.tan(half), g = Math.sign(turn), n = Math.max(2, Math.ceil(Math.abs(turn) / (5 * RAD))), least = Math.min(safe, 0.8 * room(bx, by)); let q = Math.min((spec.large ? 3.6 : 5) * L * t, 0.48 * l1, 0.48 * l2), arc; for (let tries = 0; tries < 6; tries++, q *= 0.65) { const R = q / t, sx = bx - Math.sin(d) * q, sy = by + Math.cos(d) * q, mx = sx + R * g * Math.cos(d), my = sy + R * g * Math.sin(d); arc = []; for (let k = 0; k <= n; k++) { const a = d + turn * k / n; arc.push([mx - R * g * Math.cos(a), my - R * g * Math.sin(a), k * 2 < n ? i - 1 : i]); } if (arc.every(e => room(e[0], e[1]) >= least)) break; }
        starts.push(T.length); T.push(...arc); drawn.push(...[0, 1, 2, 3].map(k => arc[Math.round(k * n / 3)]).filter((e, k, all) => all.indexOf(e) === k));
      }
      starts.push(T.length); T.push([...P[P.length - 1], P.length - 2]); drawn.push(P[P.length - 1]); sum = [0]; for (let k = 1; k < T.length; k++) sum.push(sum[k - 1] + Math.hypot(T[k][0] - T[k - 1][0], T[k][1] - T[k - 1][1])); whole = sum[sum.length - 1]; turns = starts;
    };
    const set = p => { P = p; curves(); bends = 0; now = 0; h.leg = 0; };
    // the place on the track that is nearest, from point a to point b: [point, metres from there, metres away]
    const nearest = (a, b) => { let best = [a, 0, 1e18]; for (let j = a; j < b; j++) { const [ax, ay] = T[j], [bx, by] = T[j + 1], ex = bx - ax, ey = by - ay, q = ex * ex + ey * ey || 1, f = clamp(((ship.x - ax) * ex + (ship.y - ay) * ey) / q, 0, 1), d = Math.hypot(ship.x - ax - f * ex, ship.y - ay - f * ey) * (1 + 0.02 * (T[j][2] - T[a][2])); if (d < best[2]) best = [j, f * Math.sqrt(q), d]; } return best; };
    const ahead = (s, side = aside) => { let j = now; while (j + 2 < T.length && sum[j + 1] < s) j++; const l = sum[j + 1] - sum[j] || 1, f = Math.max(0, (s - sum[j]) / l), [ax, ay] = T[j], [bx, by] = T[j + 1], dx = (bx - ax) / l, dy = (by - ay) / l; return [ax + (bx - ax) * f - dy * side, ay + (by - ay) * f + dx * side]; };      // past the finish: straight on
    const ahead0 = s => { const was = now; now = 0; const p = ahead(s, 0); now = was; return p; };
    // the course of the track at a place
    const course = (s, d = 0.3 * L) => { const [ax, ay] = ahead(Math.max(0, s - d), 0), [bx, by] = ahead(s + d, 0); return Math.atan2(bx - ax, -(by - ay)) * DEG; };
    // the ghosts keep some way beside the line, as far as the water allows from here to six lengths ahead, and come to the line at the end.
    // first: at the start they may stand nearer to a narrow place, because they come to the line on the way there, a metre for each nine that they sail. But not before a sharp bend
    const beside = (s, first) => { const all = h.lane * clamp((whole - s) / 1500, 0, 1); if (first) for (let d = 1; d < 6; d++) if (Math.abs(wrap(course(s + d * L) - course(s + 1))) > 40) return 0; for (let f = 1; f > 0.1; f -= 0.2) { let ok = true; for (let d = 0; ok && d < 13; d++) { const q = s + d * Math.max(0.5 * L, 30), e = Math.abs(all) * f - (first ? 0.11 * (q - s) : 0); if (q > whole || e <= 0) break; const [x, y] = ahead(q, Math.sign(all) * e); ok = room(x, y) > (first ? d ? 1.1 : 0.7 : 1.3) * safe; } if (ok) return all * f; } return 0; };
    const width = (x, y) => { const d = Math.hypot(x - ship.x, y - ship.y); let least = 1e9; for (let m = 0; m < d; m += 40) least = Math.min(least, room(ship.x + (x - ship.x) * m / d, ship.y + (y - ship.y) * m / d)); return least; }, free = (x, y) => width(x, y) >= safe * 0.6;
    const round = () => { if (life - asked < 60) return; asked = life; const w = SIM.wayBack(wide, ship.x, ship.y, plan.points); if (!w || w.points.length < 2) return; set([...w.points, ...plan.points.slice(w.leg + 1)]); bends = w.points.length - 1; };
    h.take = route => { if (route) { plan = route; set(route.points); h.total = whole; } else if (plan) set(plan.points); h.done = false; ship.moored = false; feed = 0; { const [j, m] = nearest(0, T.length - 1); now = j; h.leg = T[j][2]; h.toGo = Math.max(1, whole - sum[j] - m); } drift = 0; asked = -99; if (route) { aside = beside(0, true); h.start = [...ahead(0), (course(0.7 * L) + 360) % 360]; } else { const [x, y] = ahead(whole - h.toGo); if (!free(x, y)) round(); } };

    h.think = dt => {
      if (h.done || !plan) return; life += dt; clock += dt; 
      // aground: the tugs bring her to the fairway again, where the track has the most room near by, with her bow along it
      if (ship.aground) { if (!stuck && h.on) { const [j, m] = nearest(0, T.length - 1), s = sum[j] + m; let best = null, most = -1; for (let d = 0; d <= 4; d++) { const [x, y] = ahead0(s + d * 0.5 * L), e = room(x, y) - 12 * d; if (s + d * 0.5 * L < whole && e > most) { most = e; best = [x, y, s + d * 0.5 * L]; } } if (best && most > 20 && Math.hypot(best[0] - ship.x, best[1] - ship.y) < 8 * L) { ship.back = best.slice(0, 2); ship.out = (course(best[2]) + 360) % 360; near0 = true; } } stuck = true; return; }
      if (stuck) { stuck = false; asked = -99; drift = feed = aside = 0; now = nearest(0, T.length - 1)[0]; h.leg = Math.min(P.length - 2, T[now][2]); if (h.on && !near0) round(); near0 = false; }
      const beat = spec.large ? 1 : 0.4; if (clock < beat) return; const q = clock; clock = 0; const { x, y } = ship, v = Math.max(1.5, ship.u), ground = Math.max(1.5, ship.sog * MS), { wait } = ship.answer(v);
      // he knows the current and the wind, and so how many degrees to starboard of her bow she goes when she sails a course (slip). drift: what is left over
      const [cu0, cv0] = ship.current, slip = c => Math.asin(clamp((cu0 * Math.cos(c * RAD) - cv0 * Math.sin(c * RAD)) / Math.max(2, ship.stw), -0.6, 0.6)) * DEG + ship.wind.slip;
      let a = now, b = now + 1; while (!h.on && a > 0 && T[a][2] > h.leg - 4) a--; while (b < T.length - 1 && T[b][2] < h.leg + (h.on ? 3 : 9)) b++; const [j, m] = nearest(a, b); now = j; h.leg = Math.min(P.length - 2, T[j][2]); const s = sum[j] + m; if (h.lane) aside += clamp(beside(s) - aside, -0.12 * v * q, 0.12 * v * q);
      const [ax, ay] = T[j], [bx, by] = T[j + 1], l = Math.hypot(bx - ax, by - ay) || 1; h.off = -((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l - aside; h.toGo = Math.max(0, whole - s); if (!bends) ship.oil = oil(s); if (h.toGo < Math.max(35, L * 0.4) || j === T.length - 2 && (x - bx) * (bx - ax) + (y - by) * (by - ay) > 0 && Math.hypot(x - bx, y - by) < 6 * L) { h.done = true; return; }
      if (ship.sog > 1 && Math.abs(ship.turn) < 0.25 * ship.answer(v).most) drift += (clamp(wrap(ship.cog - ship.head - slip(ship.cog)), -25, 25) - drift) * Math.min(1, q / 40);
      // on the track: her bow as far inside the bend as she slides outwards, and back to the track when she is beside it. The rudder for the next bend goes over in good time: she needs that long until she turns. feed: how fast her head must turn there, degrees a second
      const back = clamp(1.7 * L + 0.55 * v * wait, 60, 1400), look = clamp(back + 0.35 * Math.abs(h.off), 60, 5 * L + 400), far2 = Math.abs(h.off) > 0.9 * L; hard = Math.abs(h.off) > 0.5 * L && room(x, y) < 4 * L && !(ship.meets && ship.meets.length && h.dodge && h.dodge.z); ship.way = course(s); const line = course(s + 0.33 * spec.L) - Math.atan(h.off / back) * DEG, turned = d => { const c = course(d); return c - slip(c); }, ahead2 = s + ground * (0.62 * wait + 0.5 * (spec.large ? 13 : 3.5) * 0.5); let want = line - slip(line) - drift; feed = wrap(turned(ahead2 + 0.5 * L) - turned(ahead2 - 0.5 * L)) / L * ground;
      // far beside it: he aims at a point on the track, with deep water all the way to it
      if (far2) { let aim = ahead(s + look); if (h.on && !free(aim[0], aim[1])) { let most = width(aim[0], aim[1]) + 1; for (const f of [0.75, 0.5, 0.3, 0.12, 0]) { const p = ahead(s + look * f), e = width(p[0], p[1]); if (e > most) { most = e + 1; aim = p; } if (e >= safe * 0.6) break; } } { const c = Math.atan2(aim[0] - x, -(aim[1] - y)) * DEG; want = c - slip(c) - drift; } feed = 0; if (h.on && (Math.abs(h.off) > 12 * L + 500 || Math.abs(h.off) > 2.5 * L && !free(aim[0], aim[1]))) { const old = T; round(); if (T !== old) { clock = beat; return; } } }
      // other ships: the course nearest to the wanted one that passes everybody at a safe distance, or less power
      // In narrow water a large ship does not overtake: she stays three lengths behind
      const near = ship.meets || [], behind = spec.large && room(x, y) < 5 * L ? near.filter(m => m.rule === 13 && m.act === 'give' && Math.abs(wrap(SIM.bearing(ship, m.ship) - ship.head)) < 75) : [], follow = behind.reduce((f, m) => Math.min(f, clamp((Math.hypot(m.ship.vx, m.ship.vy) / MS + 3 * ((m.dist - (L + m.ship.length) / 2) / L - 3) / 4) / spec.speed, 0.12, 1)), 1), list = near.length ? SIM.avoid(near.filter(m => !behind.includes(m)), ship) : []; h.clear = null; ship.slow = 0; if (!list.length && follow < 1) { h.dodge = null; h.clear = { z: 0, f: follow, risk: 0 }; if (h.on) ship.slow = 1 - follow; } else if (list.length) {
        const [cu, cv] = ship.current, tries = [], far = Math.max(300, 4 * L), open = (d, z) => { const c = (d + slip(d) + drift) * RAD, least = safe * 0.7 + Math.abs(Math.sin(z * RAD)) * 0.5 * v * wait; for (const k of [0.25, 0.5, 0.75, 1]) if (room(x + Math.sin(c) * far * k, y - Math.cos(c) * far * k) < least) return false; return true; }, was = h.dodge, lean = life - leant[1] < 120 ? leant[0] : 0, old = (ship.head + ship.turn * wait * 0.6 + slip(ship.head) + drift) * RAD, late = v * (0.6 * wait + (spec.large ? 7 : 2)), size = 2 * L;
        for (let k = 0; k < 31; k++) { const z = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6, d = want + z, c = d * RAD; if (z && !open(d, z)) continue; const way = late + size * Math.tan(Math.min(65, Math.abs(wrap((c - old) * DEG)) / 2) * RAD), dx = (Math.sin(old) - Math.sin(c)) * way, dy = -(Math.cos(old) - Math.cos(c)) * way; for (const f of [1, 0.55, 0.15]) if (f <= follow || f === 0.15) tries.push({ d, m: 2, f, z, dx, dy, vx: (Math.sin(c) * ship.stw * f + cu) * MS, vy: -(Math.cos(c) * ship.stw * f + cv) * MS, turn: wrap(d - ship.head), cost: Math.abs(z) * (z < 0 ? 1.15 : 1) + (1 - f) * 70 - (was && was.f === f && Math.abs(wrap(was.d - d)) < 9 ? 12 : 0) + (lean * z < 0 ? 22 : 0) }); }
        if (tries.length) { const { best: c, risk } = SIM.clearest({ x, y }, tries, list, spec.large ? 700 : 420); h.dodge = c; if (c.z) { leant = [Math.sign(c.z), life]; feed = 0; } if (c.z || c.f < 1) h.clear = { ...c, risk }; want = c.d; if (h.on) ship.slow = 1 - c.f; }
      } else h.dodge = null;
      h.want = (want + 720) % 360;
      // what comes next: small bends do not count. A turn begins where the curve begins
      h.spots = []; h.next = 'finish'; h.turn = 0; h.turnIn = h.toGo; h.at = P[P.length - 1]; for (let k = T[j][2] + 1; k + 1 < P.length; k++) { const d = wrap((Math.atan2(P[k + 1][0] - P[k][0], -(P[k + 1][1] - P[k][1])) - Math.atan2(P[k][0] - P[k - 1][0], -(P[k][1] - P[k - 1][1]))) * DEG); if (Math.abs(d) < 8) continue; const e = T[turns[k]]; h.spots.push([e[0], e[1]]); if (h.next === 'finish') { h.next = 'turn'; h.turn = d; h.turnIn = Math.max(0, sum[turns[k]] - s); h.at = h.spots[0]; } if (h.spots.length > 4) break; } if (h.spots.length < 5) h.spots.push(P[P.length - 1]);
    };
    // his hands on the wheel: the rudder that holds the curve, and more or less of it until her head is right, without swinging past. How much follows from how she answers. Beside the track in narrow water (hard) he uses more
    h.act = () => { if (!h.on) return; if (h.done) { ship.moored = true; ship.rudder = 0; return; } ship.moored = false; const { wait, most } = ship.answer(), w = (hard ? 2 : 1.25) / wait, kp = w * w * wait / most, kd = (1.8 * w * wait - 1) / most; ship.rudder = clamp(wrap(h.want - ship.head) * kp + feed / most - (ship.turn - feed) * kd - ship.wind.rudder, -1, 1); };      // and the rudder that the wind asks for
    return h;
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
