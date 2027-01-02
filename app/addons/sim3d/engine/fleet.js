/* All boats of a trip and the clock: your boat and five ghosts. Each ghost sails one of the planner's routes.
 * When the trip is made by a motor ship (trip.boat.ship), the first ghost is the same ship on the same route on a calm day without current, and the others take the other routes.
 *
 *   const fleet = SIM.makeFleet(E, trip);    fleet.advance(seconds);    fleet.you.boat, fleet.crew[1].boat ... */
(function (SIM) {
  'use strict';
  const GHOSTS = 5, LANES = [-13, 13, -26, 26, -39], MORE = ['#C2007B', '#3E7FE0', '#0F7A3E', '#D07A00', '#5B3FA8'];

  SIM.makeFleet = function (E, trip, o = {}) {
    const ship = trip.boat.ship ? (o.makeShips || makeShips)().make(trip.boat.ship) : null, world = SIM.makeWorld(E, trip, o.seed || 1), waves = SIM.makeWaves(3), pol = E.makePolar(trip.boat.polar, trip.boat.percent, (trip.boat.tack || 60) / 3600), sel = trip.selected || 0; waves.x = waves.y = 0;
    const fleet = { world, waves, trip, ship, t0: trip.t0, t: trip.t0, s: 0, crew: [], pace: 1, news: [] };
    const join = (name, route, extra) => {
      const boat = SIM.makeBoat(E, world, waves, { length: trip.boat.length, mast: trip.boat.mast, draft: trip.boat.draft, engine: trip.boat.engine || 5.5, least: trip.boat.engine === 0 ? 0 : trip.boat.least === undefined ? 3 : trip.boat.least, reef1: trip.boat.reef1, reef2: trip.boat.reef2, pol }), helm = SIM.makeHelm(world, boat, { ...extra, motor: trip.boat.engine !== 0, quiet: trip.quiet || [] }), [[x, y], [u, v]] = route.points, d = Math.hypot(u - x, v - y) || 1, a = Math.atan2(u - x, -(v - y));
      const c = { name, boat, helm, route, track: [], done: null, ...extra }; boat.place(x + Math.cos(a) * helm.lane * 0.5, y + Math.sin(a) * helm.lane * 0.5, a * SIM.DEG, 0); helm.take(route); boat.engine = route.modes[0] === 2; boat.side = route.modes[0] === 1 ? 1 : 0; fleet.crew.push(c); return c;
    };
    // a motor ship: she passes the start with her usual speed. lane: metres beside the line
    const sail = (name, route, extra, sea = world) => {
      const boat = SIM.makeShip(sea, waves, ship), helm = SIM.makePilot(sea, boat, extra), P = route.points, [[x, y], [u, v]] = P, a = Math.atan2(u - x, -(v - y)), c = { name, boat, helm, route, track: [], done: null, ...extra }; boat.place(x, y, a * SIM.DEG); helm.take(route); const v0 = ship.large ? ship.speed : ship.speed * 0.4, [x0, y0, c0] = helm.start, [cu, cv] = sea.current(x0, y0, trip.t0), side = (cu * Math.cos(c0 * SIM.RAD) - cv * Math.sin(c0 * SIM.RAD)) / v0; boat.place(x0, y0, c0 - Math.asin(Math.max(-0.6, Math.min(0.6, side))) * SIM.DEG, v0);      // her bow a little into the current, so that she goes along the line
      boat.kw = ship.usual; boat.meets = []; fleet.crew.push(c); return c;
    };
    if (ship) {
      const still = Object.create(world, { wind: { value: () => [0, 0] }, current: { value: () => [0, 0] }, sea: { value: () => ({ high: 0, period: 3, to: 0, wind: 0 }) }, depth: { value: () => 7 } }), mine = trip.routes[sel], gap = Math.max(14, ship.beam * 1.9); fleet.you = sail(trip.boat.name || 'You', mine, { lane: 0, color: '#C2007B' });
      fleet.calm = sail('Calm day, no current', mine, { lane: -gap, color: '#64707A', ghost: true, calm: true, number: 1 }, still); trip.routes.filter((r, i) => i !== sel && !r.own).slice(0, 4).forEach((r, i) => sail(r.title, r, { lane: gap * [1, -2, 2, -3][i], color: r.color, ghost: true, number: i + 2 }));
    } else {
    fleet.you = join(trip.boat.name || 'You', trip.routes[sel], { lane: 0, color: '#C2007B' });
    // The ghosts take the routes that the planner found, not one that you drew. When there are fewer than five, the rest sail the same ones again: more strictly along the line, or with more room beside it
    const found = trip.routes.filter(r => !r.own), routes = found.length ? found : trip.routes; for (let i = 0; i < GHOSTS; i++) { const n = routes.length, r = routes[i % n], again = Math.floor(i / n); join(again ? `${r.title}, boat ${again + 1}` : r.title, r, { lane: LANES[i], room: [300, 150, 600, 100, 450][again], color: again ? MORE[i] : r.color, ghost: true, number: i + 1 }); }
    }

    // the other ships, on or off. lines: real ferry lines (SIM.readFerries), norway: the trip is in Norwegian waters
    fleet.traffic = null; fleet.ships = (on, lines = o.lines, norway = o.norway) => { if (on && !fleet.traffic) fleet.traffic = SIM.makeTraffic(world, trip, E, { boats: fleet.crew.filter(c => !c.calm).map(c => c.boat), pol, lines, norway, seed: o.seed }); fleet.busy = !!on; if (!on) for (const c of fleet.crew) if (c.boat.meets) c.boat.meets.length = 0; }; if (o.ships) fleet.ships(true);
    // a boat and a ship touch: she loses her way and drifts clear of the hull
    const touch = c => { for (const m of c.boat.meets) { if (m.dist > 260) continue; const z = m.ship, b = c.boat, half = ship ? ship.length / 2 : 0; if (ship ? ![-1, -0.5, 0, 0.5, 1].some(f => fleet.traffic.gap(z, { x: b.x + Math.sin(b.head * SIM.RAD) * half * f, y: b.y - Math.cos(b.head * SIM.RAD) * half * f }) < ship.beam / 2 - 4) : fleet.traffic.gap(z, b) > 0) continue; if (b.hitBy !== z || fleet.s - b.hitAt > 90) { b.hits++; fleet.news.push([c, 'hit', z]); } b.hitBy = z; b.hitAt = fleet.s; const a = z.head * SIM.RAD, side = Math.sign((b.x - z.x) * Math.cos(a) + (b.y - z.y) * Math.sin(a)) || 1; if (ship && ship.large) { b.u *= 0.8; continue; } b.u *= 0.2; b.x += Math.cos(a) * side * 3; b.y += Math.sin(a) * side * 3; } };
    fleet.sea = c => world.sea(c.boat.x, c.boat.y, fleet.t);
    /* near: a function that says which boats are in view and need their quick motions. The clock may run fast: then the steps are longer. */
    fleet.advance = (seconds, pace = 1, near = () => false) => {
      const most = pace <= 2 ? 1 / 20 : pace <= 12 ? 1 / 10 : pace <= 40 ? 0.15 : pace <= 120 ? 0.25 : 0.5, n = Math.max(1, Math.ceil(seconds / most - 1e-9)), dt = seconds / n;
      for (let k = 0; k < n; k++) {
        fleet.s += dt; fleet.t = fleet.t0 + fleet.s / 3600; const lead = fleet.you.boat; world.tick(dt, lead.x, lead.y, fleet.t);
        if (fleet.busy) fleet.traffic.step(dt, fleet.t); for (const c of fleet.crew) {
          if (c.done !== null && c.ghost) continue; c.helm.think(dt, fleet.t); c.helm.act(dt); c.boat.step(dt, fleet.t, dt <= 0.2 && near(c));
          if (c.helm.done && c.done === null) { c.done = fleet.s; if (ship) (c.log || (c.log = [[0, 0, 0, 0]])).push([c.helm.total, fleet.s, c.boat.kwh + c.boat.own, c.boat.fuel]); Object.assign(c.boat, ship ? { moored: true } : { moored: true, engine: false, u: 0, sog: 0, stw: 0, heel: 0, roll: 0, luff: 0 }); fleet.news.push([c, 'arrived']); } while (c.boat.events.length) fleet.news.push([c, c.boat.events.shift()]);
          if (ship && c.done === null) { const way = c.helm.total - c.helm.toGo, l = c.log || (c.log = [[0, 0, 0, 0]]); if (way > l[l.length - 1][0] + 200) l.push([way, fleet.s, c.boat.kwh + c.boat.own, c.boat.fuel]); }      // metres, seconds, kWh, kg of fuel: to compare the ships at the same place
          if (fleet.busy && c.done === null && c.boat.meets.length) touch(c); const z = c.track[c.track.length - 1]; if (!z || Math.hypot(c.boat.x - z[0], c.boat.y - z[1]) > 25) c.track.push([c.boat.x, c.boat.y, fleet.s]);
        }
      }
    };
    // who is where: the boat with the shortest way left comes first, those in harbour by their time
    fleet.order = () => fleet.crew.slice().sort((a, b) => (a.done === null) - (b.done === null) || (a.done !== null ? a.done - b.done : a.helm.toGo / a.helm.total - b.helm.toGo / b.helm.total));
    return fleet;
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
