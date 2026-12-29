/* Who gives way when two ships meet at sea, and which course keeps clear. No graphics in here, and nothing that remembers: one question, one answer.
 *
 *   SIM.nearest(a, b)            how close two ships come if both go straight on: { cpa: metres, tcpa: seconds, dist }
 *   SIM.duty(a, b, where)        { first: 'give' | 'keep' | 'both', rule, how }: what a must do. b must do the opposite, or both the same
 *   SIM.space(a, b, room)        the distance at which they should pass each other. room: 0 in a narrow sound to 1 in open water
 *   SIM.clearest(me, tries, others, horizon)    the best of some courses and speeds
 *
 * A ship: { x, y (metres, x east, y south), vx, vy (metres a second over the ground), head (degrees), length,
 *           kind: 'sail' | 'power' | 'fishing' (with her gear out) | 'stuck' (cannot get out of the way), trade: a ferry, a cargo ship or another working boat,
 *           side: 0 with the wind from port, 1 from starboard (sailing boats) }
 * where: { tight: narrow water, a busy fairway or a harbour,  norway,  wind: [u, v] }
 *
 * The rules are the international ones (COLREG 1972) and one from Norway:
 *   13  whoever overtakes keeps clear: she comes from more than 22.5 degrees behind the beam of the other
 *   9b  in a narrow channel boats under 20 m and sailing boats must not be in the way of a ship that can only follow the channel
 *   44  Norway: pleasure boats keep clear of larger ships, ferries on a line and other working boats in narrow water, busy fairways and harbours
 *   18  under engine she keeps clear of a sailing boat, and both keep clear of one that is fishing, lies still or cannot get out of the way
 *   12  two sailing boats: the one with the wind from port keeps clear. With the wind from the same side the one to windward does
 *   14  head-on under engine: both turn to starboard
 *   15  crossing under engine: the one who has the other on her starboard side keeps clear, and does not cross ahead of her
 *   16  whoever keeps clear does so early and clearly    17  the other one holds course and speed, and acts herself if nothing happens */
(function (SIM) {
  'use strict';
  const { RAD, DEG, wrap, clamp } = SIM, RANK = { stuck: 0, fishing: 1, sail: 2, power: 3 };

  SIM.nearest = function (a, b) {
    const x = b.x - a.x, y = b.y - a.y, u = b.vx - a.vx, v = b.vy - a.vy, q = u * u + v * v, dist = Math.hypot(x, y); if (q < 0.01) return { cpa: dist, tcpa: 0, dist }; const t = -(x * u + y * v) / q; return { cpa: t > 0 ? Math.hypot(x + u * t, y + v * t) : dist, tcpa: t, dist };
  };
  // where the other one is seen from a ship, in degrees from her bow: to starboard is positive
  const seen = SIM.bearing = (a, b) => wrap(Math.atan2(b.x - a.x, a.y - b.y) * DEG - a.head);

  // a ship that can only follow the deep water of a narrow channel
  const bound = s => s.kind !== 'sail' && s.length >= 50, small = s => !s.trade && (s.kind === 'sail' || s.length < 20);

  SIM.duty = function (a, b, where = {}) {
    const back = seen(b, a), front = seen(a, b), va = a.vx * Math.sin(b.head * RAD) - a.vy * Math.cos(b.head * RAD), vb = b.vx * Math.sin(b.head * RAD) - b.vy * Math.cos(b.head * RAD), wa = b.vx * Math.sin(a.head * RAD) - b.vy * Math.cos(a.head * RAD), wb = a.vx * Math.sin(a.head * RAD) - a.vy * Math.cos(a.head * RAD), both = Math.abs(wrap(a.head - b.head));
    // narrow water, and the bigger one comes from behind: she must not run you down, but you go to the side and let her pass
    if (where.tight && both < 67.5) for (const [me, her, back2, vm, vh] of [[a, b, front, wb, wa], [b, a, back, vb, va]]) if (small(me) && her.trade && her.length >= 24 && Math.abs(back2) > 112.5 && vh > vm + 0.1 && (where.norway || bound(her))) return { first: 'both', rule: where.norway ? 44 : 9, how: 'pass' };
    // 13: before all the others. She comes up from behind, and is faster on the course of the other one
    if (Math.abs(back) > 112.5 && both < 67.5 && va > vb + 0.1) return { first: 'give', rule: 13, how: 'overtaking' };
    if (Math.abs(front) > 112.5 && both < 67.5 && wa > wb + 0.1) return { first: 'keep', rule: 13, how: 'overtaken' };
    if (where.tight) for (const [me, her, first] of [[a, b, 'give'], [b, a, 'keep']]) if (small(me) && !small(her) && me.kind !== 'stuck' && me.kind !== 'fishing') { if (where.norway && (her.trade || her.length >= 24)) return { first, rule: 44, how: 'narrow' }; if (bound(her)) return { first, rule: 9, how: 'narrow' }; }
    const ra = RANK[a.kind], rb = RANK[b.kind]; if (ra !== rb) return { first: ra > rb ? 'give' : 'keep', rule: 18, how: ra > rb ? b.kind : a.kind };
    if (a.kind === 'sail') {
      if (a.side !== b.side) return { first: a.side === 0 ? 'give' : 'keep', rule: 12, how: 'tacks' };
      const [u, v] = where.wind || [0, 0], up = -(a.x - b.x) * u + (a.y - b.y) * v; return { first: up > 0 ? 'give' : 'keep', rule: 12, how: 'windward' };      // up: how much further a is towards the wind
    }
    if (both > 168 && Math.abs(front) < 12 && Math.abs(back) < 12) return { first: 'both', rule: 14, how: 'head-on' };
    // 15: who has the other one to starboard? When both do, or neither (nearly head-on courses that part), the one with the other further to starboard
    const sa = front > 0 && front <= 112.5, sb = back > 0 && back <= 112.5; if (sa !== sb) return { first: sa ? 'give' : 'keep', rule: 15, how: 'crossing' }; return { first: front > back || front === back && a.x < b.x ? 'give' : 'keep', rule: 15, how: 'crossing' };
  };

  SIM.space = function (a, b, room) {
    const L = Math.max(a.length, b.length), net = a.kind === 'fishing' || b.kind === 'fishing' ? 150 : 0, half = (a.length + b.length) / 2, wide = 55 + 1.5 * L + 0.5 * half + net, close = 20 + half + 0.4 * net; return close + (wide - close) * clamp(room, 0, 1);
  };

  /* tries: [{ vx, vy, dx, dy, cost, turn }]: courses and speeds that are possible, with what each costs in itself; dx, dy: how much further she goes meanwhile, because turning and slowing
   * down take time; turn: degrees from the course she has now, to starboard positive.
   * others: [{ x, y, vx, vy, head, space, ahead: false when she must not cross ahead of her, port: true when it is wrong to turn to port }]. Gives { best, risk: how far below the space it stays, 0 to 1 } */
  SIM.clearest = function (me, tries, others, horizon = 600) {
    let best = null, low = Infinity, risk = 0;
    for (const t of tries) {
      let cost = t.cost, worst = 0; if (cost >= low) continue;
      for (const o of others) {
        const x = o.x - me.x - (t.dx || 0), y = o.y - me.y - (t.dy || 0), u = o.vx - t.vx, v = o.vy - t.vy, q = u * u + v * v, s = q < 1e-3 ? 0 : clamp(-(x * u + y * v) / q, 0, horizon), dx = x + u * s, dy = y + v * s, near = Math.hypot(dx, dy), now = Math.hypot(o.x - me.x, o.y - me.y), want = Math.min(o.space, Math.max(now * 0.98, o.space * 0.35));
        if (near < want) { const miss = 1 - near / o.space, soon = s < 200 ? 1 : 1 - 0.55 * (s - 200) / Math.max(1, horizon - 200); cost += (50 + 380 * miss * miss) * soon; worst = Math.max(worst, miss); }
        if (o.ahead === false && s > 5 && near < 5 * o.space) { const f = -dx * Math.sin(o.head * RAD) + dy * Math.cos(o.head * RAD); if (f > 0) cost += 26 * clamp(f / o.space, 0.2, 1) * clamp((5 * o.space - near) / (3 * o.space), 0, 1); }      // she would pass in front of her bow
        if (o.port && t.turn < -4) cost += 18; if (cost >= low) break;
      }
      if (cost < low) { low = cost; best = t; risk = worst; }
    }
    return { best, risk };
  };
  // colours for who keeps clear, the same everywhere: you, she, both
  SIM.DUTY = { give: '#B8360B', keep: '#0B6B35', both: '#8A5A00' };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
