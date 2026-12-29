/* The helmsman: steers a boat along a route. He steers the ghosts, and your boat when you let go of the wheel. While you steer yourself he goes on thinking, and his course is the advice.
 *
 * His rules, tested with a simple boat on 180 trips between Haugesund and Bergen before this was written:
 *   on the line          nothing to do
 *   a bit off            a soft way back: he aims at a point on the line 250 m ahead. The drift he learns from his own track over the ground
 *   wind from ahead      never closer to the wind than the boat can sail. He goes about at the planned line, or when he is more than "room" metres to leeward of it
 *   land behind a corner he turns before he is there
 *   water ahead shallow  bears away to where it is deep, or goes about. On the planned line he trusts the planner, beside it he looks at the depths himself
 *   narrow, wind ahead   where a board across the line leads straight into the shallows he starts the engine, until she is back on the line and can sail along it
 *   hardly any wind      the engine, when the sails give less than the planner allows (boat.spec.least), until there is wind again
 *   land on the way back he takes the shortest way round it by water (way.js)
 *   other ships          he keeps clear when the rules say so (rules.js), early and rather to starboard, or slows down. When the other one must keep clear he holds his course
 *   run aground          for some minutes he looks more carefully, and looks for a new way back */
(function (SIM) {
  'use strict';
  const { RAD, DEG, wrap, clamp } = SIM;

  // o: { motor: he may use the engine, quiet: circles [{ x, y, r }] where he may not, room: metres beside the line when the wind is ahead, aim: metres ahead, lane: metres to the right of the line, so that boats on the same line do not sail inside each other }
  SIM.makeHelm = function (world, boat, o = {}) {
    const room = o.room || 300, far = o.aim || 250, scale = Math.max(1, world.chart.cell / 25), safe = world.chart.world ? 1.1 * world.chart.cell : 50, broad = room * Math.min(scale, 2.2), near = world.chart.world ? 0.9 : Infinity; let P = [], M = [], l = null, nl = null, sum = [0], since = 0, extra = false, drift = 0, wait = 0, clock = 0;
    let aside = 0, scare = 0, lost = 0, whole = 0, asked = -99, life = 0, bends = 0, stuck = 0, idle = 0, left = 0, calm = false, pinned = false, brink = 26, pull = 9, turnedAt = -999, leant = [0, -999]; const h = { on: true, leg: 0, mode: 0, want: 0, off: 0, toGo: 0, total: 0, done: false, turnIn: 0, next: '', lane: o.lane || 0, get route() { return { points: P, modes: M }; }, get waiting() { return extra; }, get calm() { return calm; }, get pinned() { return pinned; }, get round() { return h.on && bends > h.leg ? bends : 0; } };      // round: on a way round land, back to the route: the number of its stretches
    const line = j => { const [ax, ay] = P[j], [bx, by] = P[j + 1], L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L; return { ax, ay, bx, by, L, dir: (Math.atan2(ux, -uy) * DEG + 360) % 360, along: (x, y) => (x - ax) * ux + (y - ay) * uy, off: (x, y) => -(x - ax) * uy + (y - ay) * ux - aside }; };      // off: metres to the right of the line
    const go = j => { h.leg = j; l = line(j); nl = j + 1 < M.length ? line(j + 1) : null; extra = false; brink = nl && world.toShoal(l.bx + 55 * Math.sin(l.dir * RAD), l.by - 55 * Math.cos(l.dir * RAD)) < 30 ? clamp(l.L * 0.5, 26, 80) : 26; }, change = m => { if (m === h.mode) return; h.mode = m; since = 0; };
    const from_ = () => boat.head + boat.twa, turned = (d, m) => { let a = (m ? 1 : -1) * wrap(from_() - d); if (a < -90) a += 360; return a; };      // the angle to the wind on course d with the wind from side m. Below 0: the wind ahead comes from the other side. Above 180: the wind astern does
    const next = () => { if (h.leg + 1 >= M.length) { h.done = true; return; } go(h.leg + 1); const a = turned(l.dir, h.mode), m = calm || pinned ? 2 : M[h.leg]; if (m === 2 || h.mode === 2 || h.beating || (a > 184 || a < 35) && m !== h.mode) change(m); };
    // a gap of one or two squares of the chart: he keeps to the side with more water. Metres to the right of the line
    const middle = (x, y) => { const c = world.chart.cell; if (world.toShoal(x, y) > 2.1 * c) return 0; const a = l.dir * RAD, sn = Math.sin(a), cs = Math.cos(a), at = d => world.toShoal(x + sn * 60 + cs * d, y - cs * 60 + sn * d); return clamp((at(0.7 * c) - at(-0.7 * c)) / c, -1, 1) * 0.45 * c; };
    // the part of the route that is nearest to the boat, from leg a to leg b
    const nearest = (a, b) => { let best = a, bd = 1e18; for (let j = a; j < b; j++) { const [ax, ay] = P[j], [bx, by] = P[j + 1], ex = bx - ax, ey = by - ay, q = ex * ex + ey * ey || 1, f = clamp(((boat.x - ax) * ex + (boat.y - ay) * ey) / q, 0, 1), d = Math.hypot(boat.x - ax - f * ex, boat.y - ay - f * ey) * (1 + 0.02 * (j - a)); if (d < bd) { bd = d; best = j; } } return [best, bd]; };

    // a new route, or the old one again after you have steered yourself
    let plan = null; const set = (p, m) => { P = p; M = m; sum = [0]; for (let k = 1; k < P.length; k++) sum.push(sum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); whole = sum[sum.length - 1]; bends = 0; };
    const motor = () => o.motor !== false && !(plan && plan.sailOnly) && !(o.quiet || []).some(z => Math.hypot(boat.x - z.x, boat.y - z.y) < z.r);
    // the way round land, back to the route: its corners first, then the rest of the route. Against the wind in narrow water with the engine
    const round = () => {
      if (life - asked < 40) return; asked = life; const w = SIM.wayBack(world, boat.x, boat.y, plan.points); if (!w || w.points.length < 2) return; const Q = w.points, wind = from_(), best = SIM.bestAngle(boat.spec.pol, boat.tws) + 6;
      const modes = Q.slice(1).map(([bx, by], k) => { const [ax, ay] = Q[k], a = wrap(wind - Math.atan2(bx - ax, -(by - ay)) * DEG); if (Math.abs(a) < best) { let tight = false; for (let f = 0; f <= 1; f += 0.1) if (world.toShoal(ax + (bx - ax) * f, ay + (by - ay) * f) < 250 * scale) tight = true; if (tight && motor()) return 2; } return a > 0 ? 1 : 0; });
      set([...Q, ...plan.points.slice(w.leg + 1)], [...modes, ...plan.modes.slice(w.leg)]); bends = modes.length; pinned = false; go(0); change(calm ? 2 : M[0]); lost = 0;
    };
    const straight = () => { const [j] = nearest(0, M.length), [ax, ay] = P[j], [bx, by] = P[j + 1], ex = bx - ax, ey = by - ay, f = clamp(((boat.x - ax) * ex + (boat.y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = ax + f * ex - boat.x, dy = ay + f * ey - boat.y, L = Math.hypot(dx, dy); for (let d = 0; d < L; d += 30) if (world.toShoal(boat.x + dx * d / L, boat.y + dy * d / L) < safe) return false; return true; };
    h.take = route => {
      if (route) { plan = route; set(route.points, route.modes); h.total = whole; } else if (plan) set(plan.points, plan.modes); h.done = false; boat.moored = false; go(nearest(0, M.length)[0]); h.mode = M[h.leg]; drift = 0; since = 999; if (!route && h.mode < 2) h.mode = boat.side; asked = -99; calm = pinned = false; pull = 9; turnedAt = life; stuck = idle = 0; left = Infinity; if (!route && !straight()) round();
    };

    h.think = (dt, t) => {
      if (h.done || !l) return; since += dt; life += dt; clock += dt; if (clock < 0.45) return; const q = clock; clock = 0;
      const { x, y } = boat; aside += ((h.lane ? h.lane * clamp((Math.min(...[0, 160, 340].map(m => world.toShoal(x + m * Math.sin(l.dir * RAD), y - m * Math.cos(l.dir * RAD)))) - 60) / 120, 0, 1) : 0) + middle(x, y) - aside) * Math.min(1, q / 12); const from = boat.head + boat.twa, best = SIM.bestAngle(boat.spec.pol, boat.tws) + 1; if (boat.sog > 0.8 && Math.abs(boat.turn) < 4) drift += (clamp(wrap(boat.cog - boat.head), -40, 40) - drift) * Math.min(1, q / 60);
      const upwind = d => Math.abs(wrap(from - d)) < best + 12; h.beating = M[h.leg] < 2 && upwind(l.dir); const zig = nl && nl.L > 200 * scale && M[h.leg + 1] < 2 && M[h.leg] < 2 && M[h.leg + 1] !== M[h.leg] && h.beating, s = l.along(x, y);
      // a ship keeps clear of her: then she holds her course, and does not tack or gybe just in front of the ship
      const hold = h.on && h.mode < 2 && (boat.meets || []).some(m => m.act === 'keep' && m.danger && m.tcpa < 200 && !m.last) && [120, 240, 360].every(m => world.toShoal(x + Math.sin(boat.cog * RAD) * m, y - Math.cos(boat.cog * RAD) * m) > safe); if (hold) since = Math.min(since, 24);
      if (hold && nl && M[h.leg + 1] !== h.mode); else if (s >= l.L - (nl ? brink : 12) || Math.hypot(x - l.bx, y - l.by) < brink + 8) next(); else if (zig && !extra && since > 120 && s > 0.35 * l.L && nl.off(x, y) * nl.off(l.ax, l.ay) <= 0) next();      // on the wind: go about when the line of the next board is reached
      else if (!h.on && (wait += q) > 4) { wait = 0; const [j] = nearest(h.leg, Math.min(M.length, h.leg + 8)); if (j > h.leg) { go(j); if (M[j] === 2 || h.mode === 2) change(M[j]); } }      // you steer, and have cut a corner
      if (h.done) return; h.beating = M[h.leg] < 2 && upwind(l.dir); const e = h.off = l.off(x, y); const reach = world.chart.world || pinned ? Math.min(far * scale, Math.max(100, 0.6 * world.toShoal(x, y))) : far; let want = l.dir - Math.atan(e / reach) * DEG - drift;      // in narrow water he steers back to the line more sharply
      // where the water stays deep: the course d, looked at up to "reach" metres ahead
      const open = (d, reach = 400) => { const c = (d + drift) * RAD; for (const m of [60, 120, 200, 300, 400]) if (m <= reach && world.toShoal(x + Math.sin(c) * m * scale, y - Math.cos(c) * m * scale) < safe) return false; return true; }, beside = Math.abs(e) > 45 * scale || s < -60 * scale || scare > 0;
      // the open course that is nearest to the wanted one, and the side that the wind then comes from
      const around = d0 => { for (const reach of [400, 200, 120]) { let bc = 1e9, bd = 0, bm = h.mode; for (let z = -176; z <= 180; z += 8) { const d = d0 + z, a = wrap(from - d), m = h.mode === 2 ? 2 : a > 0 ? 1 : 0, cost = Math.abs(z) + (m === h.mode ? 0 : 30) + 0.3 * Math.abs(wrap(d - boat.head)); if (cost >= bc || m < 2 && Math.abs(a) < best - 1 || !open(d, reach)) continue; bc = cost; bd = d; bm = m; } if (bc < 1e9) return [bd, bm]; } return null; };
      scare = Math.max(0, scare - q); if (boat.aground) { scare = 300; if (h.on) round(); } lost = s < -250 * scale || Math.abs(e) > 900 * scale ? lost + q : 0; if (lost > 15) { lost = 0; if (h.on && !straight()) { round(); return; } const [j] = nearest(Math.max(0, h.leg - 6), Math.min(M.length, h.leg + 8)); if (j !== h.leg) { go(j); if (M[j] === 2 || h.mode === 2) change(M[j]); return; } }
      if (pinned) { if (M[h.leg] === 2 || !h.on || !motor() || life - turnedAt > 60 && Math.abs(e) < 25 && (Math.abs(wrap(from - l.dir)) > best + 3 || world.toShoal(x, y) > 300 * scale)) { pinned = false; turnedAt = life; if (h.on) change(M[h.leg]); } }
      // hardly any wind. What the sails and the current give towards the goal, over some minutes: tacks count too
      else if (h.on && M[h.leg] < 2 && boat.spec.least > 0) {
        const a = Math.abs(wrap(from - l.dir)), gives = h.beating ? SIM.polarSpeed(boat.spec.pol, boat.tws, best) * Math.cos(best * RAD) : SIM.polarSpeed(boat.spec.pol, boat.tws, Math.max(a, best)) * (a < best ? Math.cos((best - a) * RAD) : 1), [cu, cv] = boat.current, long = life - turnedAt; pull += (gives + cu * Math.sin(l.dir * RAD) + cv * Math.cos(l.dir * RAD) - pull) * Math.min(1, q / 200);
        if (!calm && pull < boat.spec.least - 0.5 && long > 240 && motor()) { calm = true; turnedAt = life; extra = false; change(2); } else if (calm && (pull > boat.spec.least && long > 240 || !motor())) { calm = false; turnedAt = life; change(M[h.leg]); }
      } else if (calm) { calm = false; turnedAt = life; change(M[h.leg]); }
      if (h.mode < 2) {
        const sg = h.mode ? 1 : -1, lee = -sg * e, ahead = d => world.toShoal(x + Math.sin(boat.cog * RAD) * d, y - Math.cos(boat.cog * RAD) * d), ang = turned(want, h.mode);
        const about = () => { if (extra || M[h.leg] !== h.mode) { change(M[h.leg]); extra = false; } else if (!open(from + sg * best, 300) && open(want, 200)) return; else if (nl && nl.L > 300 * scale && M[h.leg + 1] === 1 - h.mode && l.along(x, y) > 0.35 * l.L) next(); else { change(1 - h.mode); extra = true; } };      // onto the other side of the wind, where there is room for it
        if (extra) { const z = M[h.leg] ? 1 : -1, can = z * wrap(from - Math.atan2(l.bx - x, -(l.by - y)) * DEG) > best + 7; want = from - sg * best; if (since > 90 && (can || -z * e < -broad) || since > 25 && (ahead(200 * scale) < safe || ahead(300 * scale) < safe)) { const short = since < 90 && !can; change(M[h.leg]); extra = false; if (short && motor()) { pinned = true; turnedAt = life; change(2); } } }      // a board across the line, until the next point can be reached on the right tack
        else if (ang > 180) { if (ang > 186 && since > (ang > 205 ? 45 : ang > 192 ? 150 : 400) && (ang > 192 || Math.abs(e) > 80 * scale)) change(1 - h.mode); else want = from - sg * 178; }      // the wind astern comes from the other side: he gybes, but not for every small shift
        else if (ang < -best - 5 && since > 45) change(1 - h.mode);                                // the course is free on the other side of the wind: he tacks
        else if (ang < best) want = from - sg * best;
        const tight = Math.abs(sg * wrap(from - want) - best) < 3;
        if (since === 0) want = from - (h.mode ? 1 : -1) * (Math.abs(wrap(from - want)) > 90 ? 160 : best);
        else if (since > 20 && beside && !open(want)) { if (tight && h.beating && !scare) { if (since > 60) about(); } else { const c = around(want); if (c && (c[1] === h.mode || since > 40)) { want = c[0]; change(c[1]); extra = false; } } }
        else if (tight && !extra && lee > Math.min(broad, Math.max(100 * scale, near * world.toShoal(x, y))) && since > 150) about();
        if (since === 0 && !beside) want = from - (h.mode ? 1 : -1) * (Math.abs(wrap(from - want)) > 90 ? 160 : best);
      } else if (beside && !open(want)) { const c = around(want); if (c) want = c[0]; }
      // other ships: of the courses that she can sail, the one nearest to the wanted one that passes everybody he must keep clear of at a safe distance
      const list = boat.meets && boat.meets.length ? SIM.avoid(boat.meets, boat) : []; h.clear = null; boat.slow = 0; if (list.length) {
        const [cu, cv] = boat.current, tries = [], here = world.toShoal(x, y), least = Math.min(safe, here * 0.7), free = d => { const c = (d + drift) * RAD; for (const m of [50, 110, 190, 290, 400]) if (world.toShoal(x + Math.sin(c) * m * scale, y - Math.cos(c) * m * scale) < least) return false; return true; }, was = h.dodge, lean = life - leant[1] < 90 ? leant[0] : 0;
        for (let k = 0; k < 46; k++) { const z = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 8, d = want + z, a = wrap(from - d), m = h.mode === 2 ? 2 : a > 0 ? 1 : 0; if (m < 2 && Math.abs(a) < best - 2 || z && !free(d)) continue; const kn = m === 2 ? Math.max(boat.stw, 0.8 * boat.spec.engine) : Math.max(0.5 * boat.stw, SIM.polarSpeed(boat.spec.pol, boat.tws, Math.abs(a))), c = d * RAD;
          for (const f of [1, 0.5, 0.12]) tries.push({ d, m, f, z, vx: (Math.sin(c) * kn * f + cu) * SIM.MS, vy: -(Math.cos(c) * kn * f + cv) * SIM.MS, turn: wrap(d - boat.head), cost: Math.abs(z) * (z < 0 ? 1.15 : 1) + (m === h.mode ? 0 : 34) + (1 - f) * 62 + 0.12 * Math.abs(wrap(d - boat.head)) - (was && was.f === f && Math.abs(wrap(was.d - d)) < 12 ? 12 : 0) + (lean * z < 0 ? 22 : 0) }); }
        if (tries.length) { const { best: c, risk } = SIM.clearest({ x, y }, tries, list, 420); h.dodge = c; if (c.z) leant = [Math.sign(c.z), life]; if (c.z || c.f < 1) h.clear = { ...c, risk }; want = c.d; if (h.on) { if (c.m !== h.mode) { change(c.m); extra = false; } boat.slow = 1 - c.f; } }
      } else h.dodge = null;
      h.want = (want + 720) % 360; h.toGo = Math.max(0, whole - sum[h.leg] - clamp(l.along(x, y), 0, l.L));
      // hardly nearer for twelve minutes, and not on a board across the line: he looks for another way
      if (h.on && (stuck += q) > 360) { idle = left - h.toGo < 120 && !extra ? idle + 1 : 0; if (idle > 1) { idle = 0; round(); } left = h.toGo; stuck = 0; }
      // what comes next on the way: small bends do not count
      let j = h.leg + 1, way = Math.max(0, l.L - l.along(x, y)), d0 = l.dir, d1 = d0; for (; j < M.length; j++) { const z = line(j); d1 = z.dir; if (M[j] !== M[j - 1] || Math.abs(wrap(d1 - d0)) >= 8) break; way += z.L; }
      h.turnIn = way; h.turn = j < M.length ? wrap(d1 - d0) : 0; h.next = j >= M.length ? 'finish' : M[j] === 2 ? (M[j - 1] === 2 ? 'turn' : 'engine on') : M[j - 1] === 2 ? 'sails up' : M[j] !== M[j - 1] ? (upwind(d1) || h.beating ? 'tack' : 'gybe') : 'turn'; h.at = P[j];
    };
    // his hands on the wheel
    h.act = dt => { if (!h.on) return; boat.engine = h.mode === 2; if (h.done) { boat.moored = true; boat.rudder = 0; return; } boat.moored = false; boat.rudder = clamp(wrap(h.want - boat.head) * 0.05 - boat.turn * 0.07, -1, 1); };
    return h;
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
