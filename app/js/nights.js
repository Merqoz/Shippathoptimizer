/* Trips with nights in harbour. Looks at the whole forecast: which harbours lie on the way, and when to leave each of them. No page code in here.
 *
 *  1. onTheWay   the harbours that are little of a detour.
 *  2. hours      when to try leaving: every second hour.
 *  3. best       every combination of up to two stops, from quick times (engine: reach). One plan for each set of harbours.
 *  4. exact      the same choice among the finished legs, for the hours around the ones that looked best.
 *
 * What a plan costs, in hours: the time under way as the route calculation counts it (above the limits it counts extra), three times as much for being above
 * the limits, the extra for the dark, twice every hour beyond the longest day, one for each stop, and 3 minutes for each hour that one gets there later. */
const NIGHTS = (function () {
  'use strict';
  const STAY = 7, STOP = 1, LATER = 0.05, HARD = 2, LONG = 2;          // STAY: shortest time in harbour, hours

  // there, on: quick times [hours, ...] from the start to each harbour and from there to the finish; direct: from start to finish. Gives indexes, in the order they are passed.
  // A harbour that is as far away as the finish itself, or no nearer to it than the start is, does not count as on the way.
  function onTheWay(there, on, direct, most = 8) {
    const detour = i => there[i][0] + on[i][0] - direct, far = Math.max(1.5, 0.35 * direct);
    return there.map((_, i) => i).filter(i => there[i] && on[i] && Math.min(there[i][0], on[i][0]) > 0.75 && Math.max(there[i][0], on[i][0]) < 0.9 * direct && detour(i) < far).sort((a, b) => detour(a) - detour(b)).slice(0, most).sort((a, b) => there[a][0] - there[b][0]);
  }

  // clock: hour of the day (0 to 24) at an hour of the forecast
  function hours(from, to, clock, early = 0, late = 24) { const out = []; for (let t = Math.ceil(from); t <= to; t++) { const h = Math.round(clock(t)) % 24; if (h % 2 === 0 && h >= early && h <= late) out.push(t); } return out; }

  // leg: { hours, cost, strain }, leaving at t. o: { dark: spells, night: what an hour in the dark counts as, longest }
  function legCost(leg, t, o, share) { return leg.cost + HARD * leg.strain + (o.night - 1) * share(o.dark, t, t + leg.hours) + LONG * Math.max(0, leg.hours - o.longest); }

  /* legs(a, b): the known legs from a to b as [[t, leg], ...]. sets: the lists of stops to try. o also: now, last (latest arrival).
   * Gives the best plan for each set: { stops, times: when to leave each place, legs, cost, arrive }, cheapest first. */
  function choose(sets, legs, o, share) {
    const known = new Map(), of = (a, b) => { const k = a + '>' + b; if (!known.has(k)) known.set(k, legs(a, b).map(([t, leg]) => ({ t, leg, end: t + leg.hours, c: legCost(leg, t, o, share) })).filter(z => z.end <= o.last)); return known.get(k); };
    const out = []; for (const stops of sets) {
      const way = ['start', ...stops, 'finish']; let open = [{ end: -1e9, c: 0, list: [] }];
      for (let k = 1; k < way.length; k++) {
        const more = []; for (const z of of(way[k - 1], way[k])) { let b = null; for (const p of open) if (z.t >= p.end + (k > 1 ? STAY : 0) && (!b || p.c < b.c)) b = p; if (b) more.push({ end: z.end, c: b.c + z.c + (k > 1 ? STOP : 0), list: [...b.list, z] }); } open = more;
      }
      let b = null; for (const p of open) { const c = p.c + LATER * (p.end - o.now); if (!b || c < b.cost) b = { stops, times: p.list.map(z => z.t), legs: p.list.map(z => z.leg), cost: c, arrive: p.end }; } if (b) out.push(b);
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  // no stop, one, or two of these harbours, in the order they are passed
  function sets(list) { const out = [[]]; list.forEach((a, i) => { out.push([a]); for (let k = i + 1; k < list.length; k++) out.push([a, list[k]]); }); return out; }
  return { onTheWay, hours, choose, sets, legCost, STAY };
})();
if (typeof module !== 'undefined') module.exports = NIGHTS;
