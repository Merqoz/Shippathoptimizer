/* Runs the route engine in the background so the window stays responsive. Started from text, so it also works from a plain folder. */
function workerMain(E) {
  'use strict';
  let chart, places, wx, lines = [], many = null, held = null, lanes = [], lanesFor = 0; const graphs = new Map(), polars = new Map();

  // zones: the person's own circles, { x, y, r, kind }: 'out' = stay out of it, 'engine' = the engine is off inside
  function graph(mast, draft, zones = []) {
    const deep = draft > 4 ? 3 : 2, shut = places.bridges.filter(b => mast + places.airGap > b[1]), out = zones.filter(z => z.kind === 'out').map(z => [z.x, z.y, z.r]), key = deep + shut.map(b => b[0]).join('|') + out.join('|');
    if (!graphs.has(key)) {
      if (graphs.size > 2) graphs.delete(graphs.keys().next().value);
      graphs.set(key, E.buildGraph({ ...chart, depth: E.unpackDepth(chart.depth, chart.w, chart.h) }, { minClass: deep, keepOff: 150, fairwayKeepOff: chart.world ? 0 : 40, spacing: 12, fairways: [...places.fairways, ...lines.map(z => [1.7 * chart.cell, z.chain])], pins: lines.flatMap(z => z.chain), bars: shut.map(b => [...b[2], ...b[3]]), sounds: places.sounds, shut: out }));
    }
    return graphs.get(key);
  }
  function boat(p) {
    const key = [p.percent, p.tack, JSON.stringify(p.polar)].join('|'); if (!polars.has(key)) polars.set(key, E.makePolar(p.polar, p.percent, p.tack / 3600)); return polars.get(key);
  }
  function plan(p) {
    const zones = p.zones || [], g = graph(p.mast, p.draft, zones), piece = chart.world ? E.sharedWater(g, p.from, p.to) : g.main, from = E.nearestNode(g, ...p.from, piece), to = E.nearestNode(g, ...p.to, piece);
    if (from === to) throw new Error('Start and finish are the same place, or too close together for this chart.');
    const quiet = zones.filter(z => z.kind === 'engine').map(z => [z.x, z.y, z.r]), out = zones.filter(z => z.kind === 'out').map(z => [z.x, z.y, Math.PI * z.r * z.r / 1e6]);
    return [g, boat(p), { from, to, t0: p.t0, limit: p.limit, gust: p.gust, wave: p.wave, zigzag: p.zigzag / 60, still: !p.tide, tack: p.tack / 3600, engine: p.engine, least: p.least, reef: [p.reef1, p.reef2 ? Math.max(p.reef1, p.reef2) : Infinity], room: p.room, dock: chart.cell > 125 ? [false, false] : p.dock, count: p.count, minApart: p.apart / 100,
      islands: out.length ? [...chart.islands, ...out].sort((a, b) => b[2] - a[2]) : chart.islands, minIsland: g.scale * g.scale, slowest: 2.2, quiet, hush: quiet.length ? E.hush(g, quiet) : null, piece }];
  }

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
        chart = m.chart; places = m.places; wx = m.wx; lines = chart.lines || []; graph(m.mast, m.draft);
        postMessage({ cmd: 'ready' });
      } else if (m.cmd === 'routes') {
        const [g, pol, o] = plan(m.p), ends = [[g.X[o.from], g.Y[o.from]], [g.X[o.to], g.Y[o.to]]]; o.first = r => postMessage({ cmd: 'first', job: m.job, route: name(r), ends });      // the best one is drawn while the others are looked for
        const rs = E.alternatives(g, wx, pol, o, f => postMessage({ cmd: 'progress', job: m.job, f })); rs.forEach(name); postMessage({ cmd: 'routes', job: m.job, routes: rs, ends });
      } else if (m.cmd === 'scan') {
        const [g, pol, o] = plan(m.p), r = E.scanStart(g, wx, pol, o);
        postMessage({ cmd: 'scan', job: m.job, i: m.i, r });
      } else if (m.cmd === 'reach') {                                      // quick times between one place and many, for plans with nights in harbour
        const [g, pol, o] = plan(m.p); postMessage({ cmd: 'answer', id: m.id, r: E.reach(g, wx, pol, { ...o, back: m.back }, m.places.map(p => E.nearestNode(g, ...p, o.piece))) });
      } else if (m.cmd === 'leg') {                                        // the best route for one leg of such a plan
        const [g, pol, o] = plan(m.p), [r] = E.alternatives(g, wx, pol, { ...o, leadOnly: true }); postMessage({ cmd: 'answer', id: m.id, r: r ? name(r) : null, ends: [[g.X[o.from], g.Y[o.from]], [g.X[o.to], g.Y[o.to]]] });
      } else if (m.cmd === 'many') { many = m.many; held = null;
      } else if (m.cmd === 'version') {                                    // finished routes in one other version of the forecast
        if (!held || held.m !== m.m) held = { m: m.m, wx: E.version(wx, many, m.m) }; if (lanesFor !== m.job) { lanes = []; lanesFor = m.job; }
        const r = m.items.map((it, i) => { const [g, pol, o] = plan(it.p); return E.trial(g, held.wx, pol, o, lanes[i] || (lanes[i] = E.besides(g, it.points))); });
        postMessage({ cmd: 'version', job: m.job, m: m.m, r });
      }
    } catch (err) { postMessage({ cmd: 'error', job: m.job, id: m.id, text: err.message }); }
  };
}
