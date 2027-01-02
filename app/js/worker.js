/* Runs the route engine in the background so the window stays responsive. Started from text, so it also works from a plain folder. */
function workerMain(E, SHIPS) {
  'use strict';
  let chart, places, wx, lines = [], many = null, held = null, lanes = [], lanesFor = 0, bed = null; const graphs = new Map(), polars = new Map();

  // zones: the person's own circles, { x, y, r, kind }: 'out' = stay out of it, 'engine' = the engine is off inside, 'motor' = the engine is on inside
  // the depth class that a draught needs: at least 5, 10 or 20 metres on the chart
  const needs = draft => draft > 8.5 ? 4 : draft > 4 ? 3 : 2;
  function graph(mast, draft, zones = []) {
    const deep = needs(draft), shut = places.bridges.filter(b => mast + places.airGap > b[1]), out = zones.filter(z => z.kind === 'out').map(z => [z.x, z.y, z.r]), key = deep + shut.map(b => b[0]).join('|') + out.join('|');
    if (!graphs.has(key)) {
      if (graphs.size > 2) graphs.delete(graphs.keys().next().value);
      graphs.set(key, E.buildGraph({ ...chart, depth: E.unpackDepth(chart.depth, chart.w, chart.h) }, { minClass: deep, keepOff: 150, fairwayKeepOff: chart.world ? 0 : 40, spacing: 12, fairways: [...places.fairways, ...lines.map(z => [1.7 * chart.cell, z.chain])], pins: lines.flatMap(z => z.chain), bars: shut.map(b => [...b[2], ...b[3]]), sounds: places.sounds, shut: out }));
    }
    return graphs.get(key);
  }
  function boat(p) {
    const key = [p.percent, p.tack, JSON.stringify(p.polar), JSON.stringify(p.ship || 0)].join('|'); if (!polars.has(key)) { const pol = E.makePolar(p.polar, p.percent, p.tack / 3600); if (p.ship) pol.ship = SHIPS.make(p.ship); polars.set(key, pol); } return polars.get(key);      // a motor ship: the engine runs all the way, at the speed that js/ship.js gives
  }
  // p.rule: 'sail' = the engine stays off all the way, 'engine' = it runs all the way
  function plan(p) {
    const zones = p.zones || [], g = graph(p.mast, p.draft, zones), piece = chart.world ? E.sharedWater(g, p.from, p.to) : g.main, from = E.nearestNode(g, ...p.from, piece), to = E.nearestNode(g, ...p.to, piece);
    if (from === to) throw new Error('Start and finish are the same place, or too close together for this chart.');
    const some = k => zones.filter(z => z.kind === k).map(z => [z.x, z.y, z.r]), quiet = some('engine'), loud = some('motor'), motor = !!p.ship, engine = p.rule === 'sail' && !motor ? 0 : p.engine, out = zones.filter(z => z.kind === 'out').map(z => [z.x, z.y, Math.PI * z.r * z.r / 1e6]);
    return [g, boat(p), { from, to, t0: p.t0, limit: motor ? 0 : p.limit, gust: motor ? 0 : p.gust, wave: motor ? 0 : p.wave, zigzag: motor ? 0 : p.zigzag / 60, still: !p.tide, tack: p.tack / 3600, engine, only: p.rule === 'engine' || motor, least: p.least, reef: [p.reef1, p.reef2 ? Math.max(p.reef1, p.reef2) : Infinity], room: p.room, dock: chart.cell > 125 ? [false, false] : p.dock, count: p.count, minApart: p.apart / 100,
      islands: out.length ? [...chart.islands, ...out].sort((a, b) => b[2] - a[2]) : chart.islands, minIsland: g.scale * g.scale, slowest: 2.2, quiet, hush: quiet.length ? E.hush(g, quiet) : null, loud, roar: engine && loud.length ? E.hush(g, loud) : null, piece }];
  }

  /* The person's own route: from the start through their points to the finish, one stretch after the other, each with its own rule ('auto', 'sail' or 'engine').
   * p.stops: [{ x, y, stay: hours }], p.rules: one more than the stops, p.way: the line that was pulled, [[x, y], ...]. Away from the points the route stays beside it.
   * Gives { legs, stops: where the route passes them }, or { stuck: the stretch where there is no way } */
  function own(p) {
    if (p.ship) p = { ...p, rules: p.rules.map(() => 'engine') }; if (p.straight) return straight(p); const [g0, pol, o0] = plan(p), places = p.stops.map(s => [s.x, s.y]), [g, nodes] = places.length ? E.pinned(g0, places, o0.piece, [o0.from, o0.to]) : [g0, []], way = [o0.from, ...nodes, o0.to]; let lane = null;
    if (p.way && p.way.length > 1) { lane = E.besides(g, p.way, 7); for (const [x, y] of places) { const r = 1.4 * E.distTo(p.way, x, y) + 8 * g.S * g.cell; for (let a = 0; a < g.n; a++) if ((g.X[a] - x) ** 2 + (g.Y[a] - y) ** 2 < r * r) lane[a] = 1; } }
    const through = lane => { const legs = []; let t = p.t0; for (let k = 0; k + 1 < way.length; k++) {
      const { stops, rules, way: line, base, ...plain } = p, rule = rules[k] || 'auto', dock = [k === 0 && p.dock[0], k + 2 === way.length && p.dock[1]], q = { ...o0, from: way[k], to: way[k + 1], t0: t, leadOnly: true, dock: chart.cell > 125 ? [false, false] : dock, engine: rule === 'sail' ? 0 : o0.engine, only: rule === 'engine' };
      let [r] = lane ? E.alternatives(g, wx, pol, { ...q, mask: lane }) : []; if (!r) [r] = E.alternatives(g, wx, pol, q); if (!r) return { stuck: k };
      // what the current does: the same way through still water
      const beside = E.besides(g, r.points), [a, b] = o0.still ? [] : [true, false].map(still => E.search(g, wx, pol, { ...q, mask: beside, still })); r.noCurrent = a && a.end >= 0 && b.end >= 0 ? r.hours + a.hours - b.hours : r.hours;
      const from = [g.X[way[k]], g.Y[way[k]]], to = [g.X[way[k + 1]], g.Y[way[k + 1]]], last = legs[k - 1], lost = last && !stops[k - 1].stay ? E.turn(last.modes[last.modes.length - 1], r.modes[0], q) : 0; if (lost) later(r, lost);
      legs.push({ ...name(r), rule, p: { ...plain, from, to, t0: t, rule, dock } }); t = r.arrive + (k < stops.length ? stops[k].stay || 0 : 0);
    }
    return { legs, hours: legs.reduce((s, r) => s + r.hours, 0) }; };
    // beside the line, unless the points cost much more there than they need to: then the best way through them
    let r = through(lane); if (lane && p.base && r.hours - p.base > 0.4 + 0.04 * p.base) { const free = through(null); if (free.legs && free.hours < r.hours - 0.5 * (r.hours - p.base)) r = free; }
    return r.legs ? { legs: r.legs, stops: nodes.map(a => [g.X[a], g.Y[a]]) } : r;
  }
  /* The same, where the person has drawn the lines: straight from point to point, exactly there. Only where a line goes over land, through a circle to keep out of or under a bridge
   * that is too low, the app finds the way round, as near the line as it can. look: what is wrong with the line { land, shoal: metres, out, bar: its name } */
  function straight(p) {
    const [g, pol, o0] = plan(p), { stops, rules, way: line, base, straight: _, ...plain } = p, deep = needs(p.draft), low = places.bridges.filter(b => p.mast + places.airGap > b[1]), out = (p.zones || []).filter(z => z.kind === 'out').map(z => [z.x, z.y, z.r]); bed = bed || E.unpackDepth(chart.depth, chart.w, chart.h);
    const at = a => [g.X[a], g.Y[a]], beneath = (a, b) => E.under(bed, chart, a, b, deep, out, low.map(z => [...z[2], ...z[3]])), open = (a, b) => { const u = beneath(a, b); return !u.land && u.out < 0 && u.bar < 0; };
    // the point of the network that can be reached from a place in a straight line. Is there none, the place lies on land or in a lake: then the route passes the nearest point instead
    const seat = q => { const near = [], far = (100 * g.cell) ** 2; for (let a = 0; a < g.n; a++) if (g.comp[a] === o0.piece) { const d = (g.X[a] - q[0]) ** 2 + (g.Y[a] - q[1]) ** 2; if (d < far) near.push([d, a]); } near.sort((a, b) => a[0] - b[0]); const z = near.slice(0, 60).find(([, a]) => open(q, at(a))); return z ? [z[1], q] : (a => [a, at(a)])(E.nearestNode(g, ...q, o0.piece)); };
    const P = [[o0.from, at(o0.from)], ...stops.map(s => seat([s.x, s.y])), [o0.to, at(o0.to)]], legs = []; let t = p.t0;
    for (let k = 0; k + 1 < P.length; k++) {
      const [[from, a], [to, b]] = [P[k], P[k + 1]], rule = rules[k] || 'auto', dock = chart.cell > 125 ? [false, false] : [k === 0 && p.dock[0], k + 2 === P.length && p.dock[1]], last = legs[k - 1], go = !last || stops[k - 1].stay ? undefined : last.modes[last.modes.length - 1], q = { ...o0, t0: t, dock, last: go, engine: rule === 'sail' ? 0 : o0.engine, only: rule === 'engine' };
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 5) return { stuck: k, text: 'These two points lie on top of each other.' };
      const u = beneath(a, b), look = { land: u.land, shoal: u.shoal, out: u.out >= 0, bar: u.bar < 0 ? '' : low[u.bar][0] }, free = !u.land && u.out < 0 && u.bar < 0; let r = null;
      if (free) { r = E.drawn(g, wx, pol, a, b, q); r.noCurrent = q.still ? r.hours : E.drawn(g, wx, pol, a, b, { ...q, still: true }).hours; }
      else {
        // round it on the app's own network, as near the line as it can, with a straight line from the corner to the network and back
        let points = [at(from)], modes = []; if (from !== to) { let way = null; for (const wide of [4, 12, 0]) { [way] = E.alternatives(g, wx, pol, { ...q, from, to, leadOnly: true, mask: wide ? E.besides(g, [a, b], wide) : undefined }); if (way) break; } if (!way) return { stuck: k }; ({ points, modes } = way); }
        const same = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]) < 5, link = (u, v) => E.drawn(g, wx, pol, u, v, q);
        if (!same(a, points[0])) { if (points.length > 1 && open(a, points[1])) points = [a, ...points.slice(1)]; else { const d = link(a, points[0]); points = [...d.points.slice(0, -1), ...points]; modes = [...d.modes, ...modes]; } }
        const n = points.length - 1; if (!same(b, points[n])) { if (n && open(points[n - 1], b)) points = [...points.slice(0, -1), b]; else { const d = link(points[n], b); points = [...points, ...d.points.slice(1)]; modes = [...modes, ...d.modes]; } }
        const o = { ...q, from, to, extra: E.crowd(o0.room, g.cell), where: E.motorWater(g, { ...q, from, to }, q.still ? wx.still : wx.current) }; r = { points, modes, ...E.sail(g, wx, pol, points, modes, o) }; r.noCurrent = r.hours;
      }
      const lost = go === undefined ? 0 : E.turn(go, r.modes[0], q); if (lost) later(r, lost); legs.push({ ...name(r), rule, look, drawn: free, line: [a, b], p: { ...plain, from: a, to: b, t0: t, rule, dock } }); t = r.arrive + (k < stops.length ? stops[k].stay || 0 : 0);
    }
    return { legs, hours: legs.reduce((s, r) => s + r.hours, 0), stops: P.slice(1, -1).map(z => z[1]) };
  }
  // the same route a little later: the time for the turn, or for starting or stopping the engine, at the point where it begins
  function later(r, d) { for (const l of r.log) l[0] += d; r.log.unshift([r.log[0][0] - d, ...r.log[0].slice(1)]); for (const q of r.power) { q.on += d; q.off += d; } for (const z of r.sails) { z.t0 += d; z.t1 += d; } r.arrive += d; r.hours += d; r.noCurrent += d; }
  const summed = legs => { const o = { points: legs.flatMap((r, k) => k ? r.points.slice(1) : r.points) }; for (const k of ['hours', 'cost', 'nm', 'tacks', 'gybes', 'upwind', 'engine', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'strain']) o[k] = legs.reduce((s, r) => s + r[k], 0); for (const k of ['maxWind', 'maxGust', 'maxWave']) o[k] = Math.max(...legs.map(r => r[k])); return o; };

  // names of the sounds and bridges on a finished route, and of the sounds taken under engine
  function name(r) {
    r.via = E.passed(r.points, places.passages); r.under = E.passed(r.points, places.bridges.map(b => [b[0], b[2], b[3]]));
    for (const q of r.power) {
      const run = r.log.filter(p => p[11] === 3 && p[0] >= q.on - 1e-6 && p[0] <= q.off + 1e-6);
      q.through = r.via.filter(n => { const [, [x, y], [u, v]] = places.passages.find(z => z[0] === n), l = (u - x) ** 2 + (v - y) ** 2; return run.some(p => { const f = Math.max(0, Math.min(1, ((p[1] - x) * (u - x) + (p[2] - y) * (v - y)) / l)); return Math.hypot(p[1] - x - f * (u - x), p[2] - y - f * (v - y)) < 2500; }); });
    }
    for (const k of ['nodes', 'T', 'stop', 'hard', 'way']) delete r[k]; if (lines.length) lines.forEach(z => follow(r, z)); return r;
  }

  /* On a chart with large squares the route runs through narrow water in straight lines from block to block. Here it is laid along the middle of the real water.
   * z: { line, chain: [[x, y, metres along the line], ...], end } */
  function follow(r, z) {
    const { chain, line } = z, c = chart.cell, sum = [0]; for (let k = 1; k < line.length; k++) sum.push(sum[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
    const on = s => { let k = 1; while (k < line.length - 1 && sum[k] < s) k++; const f = Math.max(0, Math.min(1, (s - sum[k - 1]) / Math.max(1e-6, sum[k] - sum[k - 1]))); return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f]; }, first = chain[0][2], last = chain[chain.length - 1][2];
    const lay = (x, y) => {
      let bd = 1e18, s = 0; for (let k = 1; k < chain.length; k++) { const [xa, ya, sa] = chain[k - 1], [xb, yb, sb] = chain[k], ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey || 1, f = Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / l)), d = (x - xa - f * ex) ** 2 + (y - ya - f * ey) ** 2; if (d < bd) { bd = d; s = sa + (sb - sa) * f; } }
      if (bd > (2.4 * c) ** 2) return null; const w = Math.max(0, Math.min(1, Math.min(z.end ? 1e9 : s - first, last - s) / (10 * c))), p = on(s); return [x + (p[0] - x) * w, y + (p[1] - y) * w];
    };
    const points = [r.points[0]], modes = []; let any = false; { const p = lay(...r.points[0]); if (p) points[0] = p; }
    for (let k = 0; k < r.modes.length; k++) {
      const [xa, ya] = r.points[k], [xb, yb] = r.points[k + 1], n = Math.max(1, Math.ceil(Math.hypot(xb - xa, yb - ya) / c)); let run = []; const close = () => { if (run.length) for (const p of slim(run, c / 6)) { points.push(p); modes.push(r.modes[k]); } run = []; };
      for (let i = 1; i <= n; i++) { const p = lay(xa + (xb - xa) * i / n, ya + (yb - ya) * i / n); if (p) { any = true; run.push(p); } else if (run.length) { close(); } } const tail = run.length > 0; close(); if (!tail) { points.push([xb, yb]); modes.push(r.modes[k]); }
    }
    if (!any) return; r.points = points; r.modes = modes; for (const q of r.power) for (const e of ['from', 'to']) q[e] = lay(...q[e]) || q[e];
    const moved = r.log.map(p => { const q = lay(p[1], p[2]); if (q) { p[1] = q[0]; p[2] = q[1]; } return !!q; }); r.log.forEach((p, k) => { if (!moved[k] || k + 1 >= r.log.length) return; const q = r.log[k + 1], dx = q[1] - p[1], dy = p[2] - q[2]; if (Math.hypot(dx, dy) < 1) return; const a = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360; p[12] = (p[12] + a - p[3] + 720) % 360; p[3] = a; });
  }
  // fewer points on a line: none further than "off" from it. The last one stays
  function slim(p, off) { const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]]; while (todo.length) { const [a, b] = todo.pop(); let far = off, at = -1; const ex = p[b][0] - p[a][0], ey = p[b][1] - p[a][1], l = Math.hypot(ex, ey) || 1; for (let k = a + 1; k < b; k++) { const d = Math.abs((p[k][0] - p[a][0]) * ey - (p[k][1] - p[a][1]) * ex) / l; if (d > far) { far = d; at = k; } } if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); } } return p.filter((_, k) => keep.has(k)); }

  onmessage = e => {
    const m = e.data;
    try {
      if (m.cmd === 'init') {
        chart = m.chart; places = m.places; wx = m.wx; bed = null; lines = chart.lines || []; graph(m.mast, m.draft);
        postMessage({ cmd: 'ready' });
      } else if (m.cmd === 'routes') {
        const [g, pol, o] = plan(m.p), ends = [[g.X[o.from], g.Y[o.from]], [g.X[o.to], g.Y[o.to]]]; o.first = r => postMessage({ cmd: 'first', job: m.job, route: name(r), ends });      // the best one is drawn while the others are looked for
        const rs = E.alternatives(g, wx, pol, o, f => postMessage({ cmd: 'progress', job: m.job, f })); rs.forEach(name); postMessage({ cmd: 'routes', job: m.job, routes: rs, ends });
      } else if (m.cmd === 'scan') {
        let r; if (m.p.stops) { const z = own(m.p); r = z.legs ? { t0: m.p.t0, ...summed(z.legs) } : null; } else { const [g, pol, o] = plan(m.p); r = E.scanStart(g, wx, pol, o); }
        postMessage({ cmd: 'scan', job: m.job, i: m.i, r });
      } else if (m.cmd === 'own') { postMessage({ cmd: 'answer', id: m.id, ...own(m.p) });
      } else if (m.cmd === 'ends') { const [g, , o] = plan(m.p); postMessage({ cmd: 'answer', id: m.id, ends: [o.from, o.to].map(a => [g.X[a], g.Y[a]]) });      // where the trip starts and ends on the network
      } else if (m.cmd === 'reach') {                                      // quick times between one place and many, for plans with nights in harbour
        const [g, pol, o] = plan(m.p); postMessage({ cmd: 'answer', id: m.id, r: E.reach(g, wx, pol, { ...o, back: m.back }, m.places.map(p => E.nearestNode(g, ...p, o.piece))) });
      } else if (m.cmd === 'leg') {                                        // the best route for one leg of such a plan
        const [g, pol, o] = plan(m.p), [r] = E.alternatives(g, wx, pol, { ...o, leadOnly: true }); postMessage({ cmd: 'answer', id: m.id, r: r ? name(r) : null, ends: [[g.X[o.from], g.Y[o.from]], [g.X[o.to], g.Y[o.to]]] });
      } else if (m.cmd === 'many') { many = m.many; held = null;
      } else if (m.cmd === 'version') {                                    // finished routes in one other version of the forecast
        if (!held || held.m !== m.m) held = { m: m.m, wx: E.version(wx, many, m.m) }; if (lanesFor !== m.job) { lanes = []; lanesFor = m.job; }
        const r = m.items.map((it, i) => { try { const [g, pol, o] = plan(it.p); return E.trial(g, held.wx, pol, o, lanes[i] || (lanes[i] = E.besides(g, it.points))); } catch { return null; } });      // two points in one square: too short to tell
        postMessage({ cmd: 'version', job: m.job, m: m.m, r });
      }
    } catch (err) { postMessage({ cmd: 'error', job: m.job, id: m.id, text: err.message }); }
  };
}
