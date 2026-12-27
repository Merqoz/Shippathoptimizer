/* Runs the route engine in the background so the window stays responsive. Started from text, so it also works from a plain folder. */
function workerMain(E) {
  'use strict';
  let chart, places, wx, many = null, held = null, lanes = [], lanesFor = 0; const graphs = new Map(), polars = new Map();

  function graph(mast, draft) {
    const deep = draft > 4 ? 3 : 2, shut = places.bridges.filter(b => mast + places.airGap > b[1]), key = deep + shut.map(b => b[0]).join('|');
    if (!graphs.has(key)) graphs.set(key, E.buildGraph({ ...chart, depth: E.unpackDepth(chart.depth, chart.w, chart.h) }, { minClass: deep, keepOff: 150, fairwayKeepOff: 40, spacing: 12, fairways: places.fairways, bars: shut.map(b => [...b[2], ...b[3]]), sounds: places.sounds }));
    return graphs.get(key);
  }
  function boat(p) {
    const key = [p.percent, p.tack, JSON.stringify(p.polar)].join('|'); if (!polars.has(key)) polars.set(key, E.makePolar(p.polar, p.percent, p.tack / 3600)); return polars.get(key);
  }
  function plan(p) {
    const g = graph(p.mast, p.draft), from = E.nearestNode(g, ...p.from), to = E.nearestNode(g, ...p.to);
    if (from === to) throw new Error('Start and finish are the same place.');
    return [g, boat(p), { from, to, t0: p.t0, limit: p.limit, gust: p.gust, wave: p.wave, zigzag: p.zigzag / 60, still: !p.tide, tack: p.tack / 3600, engine: p.engine, least: p.least, reef: [p.reef1, p.reef2 ? Math.max(p.reef1, p.reef2) : Infinity], room: p.room, dock: p.dock, count: p.count, minApart: p.apart / 100, islands: chart.islands, minIsland: 1, slowest: 2.2 }];
  }

  // names of the sounds and bridges on a finished route, and of the sounds taken under engine
  function name(r) {
    r.via = E.passed(r.points, places.passages); r.under = E.passed(r.points, places.bridges.map(b => [b[0], b[2], b[3]]));
    for (const q of r.power) {
      const run = r.log.filter(p => p[11] === 3 && p[0] >= q.on - 1e-6 && p[0] <= q.off + 1e-6);
      q.through = r.via.filter(n => { const [, [x, y], [u, v]] = places.passages.find(z => z[0] === n), l = (u - x) ** 2 + (v - y) ** 2; return run.some(p => { const f = Math.max(0, Math.min(1, ((p[1] - x) * (u - x) + (p[2] - y) * (v - y)) / l)); return Math.hypot(p[1] - x - f * (u - x), p[2] - y - f * (v - y)) < 2500; }); });
    }
    for (const k of ['nodes', 'T', 'stop', 'hard', 'way']) delete r[k]; return r;
  }

  onmessage = e => {
    const m = e.data;
    try {
      if (m.cmd === 'init') {
        chart = m.chart; places = m.places; wx = m.wx; graph(m.mast, m.draft);
        postMessage({ cmd: 'ready' });
      } else if (m.cmd === 'routes') {
        const [g, pol, o] = plan(m.p), rs = E.alternatives(g, wx, pol, o, f => postMessage({ cmd: 'progress', job: m.job, f }));
        rs.forEach(name); postMessage({ cmd: 'routes', job: m.job, routes: rs, ends: [[g.X[o.from], g.Y[o.from]], [g.X[o.to], g.Y[o.to]]] });
      } else if (m.cmd === 'scan') {
        const [g, pol, o] = plan(m.p), r = E.scanStart(g, wx, pol, o);
        postMessage({ cmd: 'scan', job: m.job, i: m.i, r });
      } else if (m.cmd === 'reach') {                                      // quick times between one place and many, for plans with nights in harbour
        const [g, pol, o] = plan(m.p); postMessage({ cmd: 'answer', id: m.id, r: E.reach(g, wx, pol, { ...o, back: m.back }, m.places.map(p => E.nearestNode(g, ...p))) });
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
