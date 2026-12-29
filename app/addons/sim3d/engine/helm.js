/* The helmsman: steers a boat along a route. He steers the ghosts, and your boat when you let go of the wheel. While you steer yourself he goes on thinking, and his course is the advice.
 *
 * His rules, tested with a simple boat on 180 trips between Haugesund and Bergen before this was written:
 *   on the line          nothing to do
 *   a bit off            a soft way back: he aims at a point on the line 250 m ahead. The drift he learns from his own track over the ground
 *   wind from ahead      never closer to the wind than the boat can sail. He goes about at the planned line, or when he is more than "room" metres to leeward of it
 *   water ahead shallow  bears away to where it is deep, or goes about */
(function (SIM) {
  'use strict';
  const { RAD, DEG, wrap, clamp } = SIM;

  // o: { room: metres beside the line when the wind is ahead, aim: metres ahead, lane: metres to the right of the line, so that boats on the same line do not sail inside each other }
  SIM.makeHelm = function (world, boat, o = {}) {
    const room = o.room || 300, far = o.aim || 250, scale = Math.max(1, world.chart.cell / 25), safe = world.chart.world ? 0.6 * world.chart.cell : 50; let P = [], M = [], l = null, nl = null, sum = [0], since = 0, extra = false, drift = 0, wait = 0, clock = 0;
    let aside = 0; const h = { on: true, leg: 0, mode: 0, want: 0, off: 0, toGo: 0, total: 0, done: false, turnIn: 0, next: '', lane: o.lane || 0, get route() { return { points: P, modes: M }; }, get waiting() { return extra; } };
    const line = j => { const [ax, ay] = P[j], [bx, by] = P[j + 1], L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L; return { ax, ay, bx, by, L, dir: (Math.atan2(ux, -uy) * DEG + 360) % 360, along: (x, y) => (x - ax) * ux + (y - ay) * uy, off: (x, y) => -(x - ax) * uy + (y - ay) * ux - aside }; };      // off: metres to the right of the line
    const go = j => { h.leg = j; l = line(j); nl = j + 1 < M.length ? line(j + 1) : null; extra = false; }, change = m => { if (m === h.mode) return; h.mode = m; since = 0; };
    const next = () => { if (h.leg + 1 >= M.length) { h.done = true; return; } go(h.leg + 1); if (M[h.leg] === 2 || h.mode === 2 || h.beating) change(M[h.leg]); };
    // the part of the route that is nearest to the boat, from leg a to leg b
    const nearest = (a, b) => { let best = a, bd = 1e18; for (let j = a; j < b; j++) { const [ax, ay] = P[j], [bx, by] = P[j + 1], ex = bx - ax, ey = by - ay, q = ex * ex + ey * ey || 1, f = clamp(((boat.x - ax) * ex + (boat.y - ay) * ey) / q, 0, 1), d = Math.hypot(boat.x - ax - f * ex, boat.y - ay - f * ey) * (1 + 0.02 * (j - a)); if (d < bd) { bd = d; best = j; } } return [best, bd]; };

    // a new route, or the old one again after you have steered yourself
    h.take = route => { if (route) { P = route.points; M = route.modes; sum = [0]; for (let k = 1; k < P.length; k++) sum.push(sum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); h.total = sum[sum.length - 1]; } h.done = false; boat.moored = false; go(nearest(0, M.length)[0]); h.mode = M[h.leg]; drift = 0; since = 999; if (!route && h.mode < 2) h.mode = boat.side; };

    h.think = (dt, t) => {
      if (h.done || !l) return; since += dt; clock += dt; if (clock < 0.45) return; const q = clock; clock = 0;
      aside += (h.lane * clamp((world.toShoal(boat.x, boat.y) - 60) / 120, 0, 1) - aside) * Math.min(1, q / 12); const { x, y } = boat, from = boat.head + boat.twa, best = SIM.bestAngle(boat.spec.pol, boat.tws) + 1; if (boat.sog > 0.8 && Math.abs(boat.turn) < 4) drift += (clamp(wrap(boat.cog - boat.head), -40, 40) - drift) * Math.min(1, q / 60);
      const upwind = d => Math.abs(wrap(from - d)) < best + 12; h.beating = M[h.leg] < 2 && upwind(l.dir); const zig = nl && M[h.leg + 1] < 2 && M[h.leg] < 2 && M[h.leg + 1] !== M[h.leg] && h.beating, s = l.along(x, y);
      if (s >= l.L - (nl ? 26 : 12) || Math.hypot(x - l.bx, y - l.by) < 34) next(); else if (zig && !extra && since > 120 && s > 0.35 * l.L && nl.off(x, y) * nl.off(l.ax, l.ay) <= 0) next();      // on the wind: go about when the line of the next board is reached
      else if (!h.on && (wait += q) > 4) { wait = 0; const [j] = nearest(h.leg, Math.min(M.length, h.leg + 8)); if (j > h.leg) { go(j); if (M[j] === 2 || h.mode === 2) change(M[j]); } }      // you steer, and have cut a corner
      if (h.done) return; h.beating = M[h.leg] < 2 && upwind(l.dir); const e = h.off = l.off(x, y); let want = l.dir - Math.atan(e / (far * scale)) * DEG - drift;
      if (h.mode < 2) {
        const sg = h.mode ? 1 : -1, lee = -sg * e, ahead = d => world.toShoal(x + Math.sin(boat.cog * RAD) * d, y - Math.cos(boat.cog * RAD) * d); let ang = sg * wrap(from - want); if (ang < -90) ang += 360;
        const about = () => { if (extra) { change(M[h.leg]); extra = false; } else if (nl && M[h.leg + 1] < 2 && M[h.leg + 1] !== M[h.leg] && l.along(x, y) > 0.35 * l.L) next(); else if (M[h.leg] === h.mode) { change(1 - h.mode); extra = true; } else change(M[h.leg]); };
        if (extra) { const z = M[h.leg] ? 1 : -1, can = z * wrap(from - Math.atan2(l.bx - x, -(l.by - y)) * DEG) > best + 7; want = from - sg * best; if (since > 90 && (can || -z * e < -room * scale || ahead(300 * scale) < safe)) { change(M[h.leg]); extra = false; } }      // a board across the line, until the next point can be reached on the right tack
        else if (ang > 90) { if (ang > 180) { if (ang > 186 && since > 400 && Math.abs(e) > 80 * scale) change(1 - h.mode); else want = from - sg * 178; } }
        else if (ang < best) want = from - sg * best;
        const open = d => { const c = (d + drift) * RAD; for (const m of [100, 200, 300, 400]) if (world.toShoal(x + Math.sin(c) * m * scale, y - Math.cos(c) * m * scale) < safe) return false; return true; }, tight = Math.abs(sg * wrap(from - want) - best) < 3;
        if (since > 20 && Math.abs(e) > 45 * scale && !open(want)) { let ok = false; for (let z = 8; z <= 80 && !ok; z += 8) for (const d of [want - sg * z, want + sg * z]) { const r = sg * wrap(from - d); if (r >= best - 1 && r <= 178 && open(d)) { want = d; ok = true; break; } } if ((!ok || tight) && since > 60) about(); }
        else if (tight && !extra && lee > room * scale && since > 150) about();
        if (since === 0) want = from - (h.mode ? 1 : -1) * (Math.abs(wrap(from - want)) > 90 ? 160 : best);
      }
      h.want = (want + 720) % 360; h.toGo = Math.max(0, h.total - sum[h.leg] - clamp(l.along(x, y), 0, l.L)); 
      // what comes next on the way: small bends do not count
      let j = h.leg + 1, way = Math.max(0, l.L - l.along(x, y)), d0 = l.dir, d1 = d0; for (; j < M.length; j++) { const z = line(j); d1 = z.dir; if (M[j] !== M[j - 1] || Math.abs(wrap(d1 - d0)) >= 8) break; way += z.L; }
      h.turnIn = way; h.turn = j < M.length ? wrap(d1 - d0) : 0; h.next = j >= M.length ? 'finish' : M[j] === 2 ? (M[j - 1] === 2 ? 'turn' : 'engine on') : M[j - 1] === 2 ? 'sails up' : M[j] !== M[j - 1] ? (upwind(d1) || h.beating ? 'tack' : 'gybe') : 'turn'; h.at = P[j];
    };
    // his hands on the wheel
    h.act = dt => { if (!h.on) return; boat.engine = h.mode === 2; if (h.done) { boat.moored = true; boat.rudder = 0; return; } boat.moored = false; boat.rudder = clamp(wrap(h.want - boat.head) * 0.05 - boat.turn * 0.07, -1, 1); };
    return h;
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
