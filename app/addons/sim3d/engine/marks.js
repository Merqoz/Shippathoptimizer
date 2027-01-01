/* Lights and marks around the trip: where they stand, and which light an eye sees from a place. No graphics in here.
 *
 * A light is seen in the colour of the sector that the eye stands in, no further than it carries in clear weather, and only when it stands above the horizon: from the deck
 * of a small boat a lamp 10 m above the sea goes under at about 10 nautical miles, however strong it is. What a light does second by second: js/lights.js of the planner. */
(function (SIM) {
  'use strict';
  const { DEG } = SIM, L = typeof LIGHTS === 'undefined' ? require('../../../js/lights.js') : LIGHTS, NM = 1852;

  // list: the marks of the trip: { x, y, turn, kind, side, colours, top, dir, name, light, more } as js/marks.js of the planner makes them
  SIM.makeMarks = function (list = []) {
    const all = list.map((m, id) => ({ ...m, id, floats: L.buoy(m) })), lamps = [];
    for (const m of all) [m.light, ...(m.more || [])].forEach((l, k) => {
      if (!l || !L.lit({ light: l })) return; const P = l.beat.period || 10, seed = Math.abs(Math.sin(m.x * 12.9898 + m.y * 78.233 + k * 3.7) * 43758.5453) % 1;
      lamps.push({ m, l, k, id: m.id + (k ? '/' + k : ''), up: l.h > 0 ? l.h : m.floats ? 3 : 5, shift: seed * P, carries: Math.max(...[...l.colours].map(c => L.range(l, c)), 0) * NM });      // shift: neighbours do not blink in step
    });
    /* How an eye "eye" metres above the water at x, y sees a lamp at this second of the clock. lift: the lists count the heights of the lamps from high water; now they stand so much higher above the sea.
     *
     * c: colour letter or '' where it does not shine. far: metres away. bear: bearing from the eye to the lamp, true north. reach: metres up to which it is seen from here.
     * lit: 0 dark to 1. power: how much brighter than the faintest light that an eye can see, as a power of ten; below 0 it cannot be seen */
    function look(q, x, y, eye, second, lift = 0) {
      const dx = q.m.x - x, dy = q.m.y - y, far = Math.hypot(dx, dy), bear = (Math.atan2(dx, -dy) * DEG + (q.m.turn || 0) + 720) % 360, t = second + q.shift, c = L.seen(q.l, bear, t); if (!c) return { c, far, bear, reach: 0, lit: 0, power: -9 };
      const carries = L.range(q.l, c), over = L.horizon(q.up + lift, eye), nm = Math.max(0.01, far / NM), reach = Math.min(carries, over) * NM;
      return { c, far, bear, reach, lit: L.bright(q.l, t), power: far > reach ? -1 : 2 * Math.log10(carries / nm) + (nm - carries) * Math.log10(0.74) };                    // 0.74: how much of the light one nautical mile of clear air lets through
    }
    // the marks within some metres
    const near = (x, y, r) => all.filter(m => Math.abs(m.x - x) < r && Math.abs(m.y - y) < r && Math.hypot(m.x - x, m.y - y) < r);
    // which way to turn to come into the white sector next to the one you are in: -1 to port, 1 to starboard when you look at the light, 0 when you are in white or there is none beside you
    function white(l, bear) {
      if (l.cut.length < 2) return 0; const i = l.cut.findIndex(c => L.turn(bear - c.from) < L.width(c)); if (i < 0 || l.cut[i].c === 'W') return 0;
      const beside = (edge, end) => l.cut.some(c => c.c === 'W' && Math.abs(L.turn(c[end] - edge + 180) - 180) < 0.3), up = beside(l.cut[i].to, 'from'), down = beside(l.cut[i].from, 'to');      // the bearing grows when you go to port
      if (up && down) return L.turn(l.cut[i].to - bear) < L.turn(bear - l.cut[i].from) ? -1 : 1; return up ? -1 : down ? 1 : 0;
    }
    return { all, lamps, look, near, white };
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
