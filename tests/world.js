/* Trips out in the world, worked out in Node the way the page does it (js/region.js and js/worker.js), with the coast and the forecast from a folder.
 *   node tests/world.js <page folder> ["Oslo>Göteborg;Palma de Mallorca>Ibiza"]
 * The folder is the finished web page: it has world/coast and world/wind. Says how each trip went, how much of each route lies on land on the real coast,
 * and how the six boats of the simulator manage among the other ships: do they arrive when the plan says, without touching ground or a ship? */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), PAGE = path.resolve(process.argv[2] || 'page'), A = path.join(PAGE, 'js') + '/';
const PLANE = require(A + 'plane.js')(require(A + 'geo.js')), LAND = require(A + 'land.js')(PLANE), makeEngine = require(A + 'engine.js'), regionMain = require(A + 'region.js'), makeWorld = require(A + 'world.js'), E = makeEngine();
const SIM = global.SIM = {}; for (const f of ['world', 'waves', 'boat', 'way', 'rules', 'traffic', 'helm', 'fleet']) require(path.join(PAGE, 'addons/sim3d/engine', f + '.js'));
const b64 = s => new Uint8Array(Buffer.from(s, 'base64')), un = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))), ms = t => (Number(process.hrtime.bigint() - t) / 1e9).toFixed(1) + ' s';
global.window = global; for (const f of ['world', 'ports']) (0, eval)(fs.readFileSync(path.join(PAGE, 'data', f + '.js'), 'utf8'));
global.fetch = async u => { const f = path.join(PAGE, 'world', u.replace('http://page/', '').split('?')[0]); if (!fs.existsSync(f)) return { ok: false, status: 404 }; const b = fs.readFileSync(f); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };

// the two background workers
const waits = new Map(); let n = 0; const region = (() => { const f = new Function('postMessage', 'regionMain', 'PLANE', 'LAND', 'E', `let onmessage; (${regionMain})(PLANE, LAND, E); return m => onmessage({ data: m });`)(o => { const w = waits.get(o.id); if (o.tell || !w) return; waits.delete(o.id); if (o.error) w[1](new Error(o.error)); else w[0](o); }, null, PLANE, LAND, makeEngine()); f({ cmd: 'init', base: 'http://page/', index: b64(WORLD.index), coast: b64(WORLD.coast), doors: WORLD.doors, home: null }); return q => new Promise((ok, no) => { const id = ++n; waits.set(id, [ok, no]); f({ ...q, id }); }); })();
const code = fs.readFileSync(A + 'worker.js', 'utf8'); function engine(chart, places, wx, boat) { let got; const f = new Function('postMessage', 'E', `let onmessage; ${code}; workerMain(E); return m => onmessage({ data: m });`)(d => { if (d.cmd !== 'progress') got = d; }, makeEngine()); f({ cmd: 'init', chart, places, wx, ...boat }); return q => { got = null; f(q); return got; }; }
const BOAT = { polar: E.parsePolar(fs.readFileSync(path.join(PAGE, 'polars/typical-35ft.csv'), 'utf8')), percent: 85, mast: 17, draft: 1.9, tack: 60, engine: 5.5, least: 3, reef1: 18, reef2: 24, room: 300 };

// land in one piece of the finest map, in squares of about 27 m
const grids = new Map(), index = un(WORLD.index); function onLand(lat, lon) {
  const i = (Math.floor(lon + 180) % 360 + 360) % 360, j = Math.floor(lat + 90), k = LAND.kind(index, 2, i, j); if (k < 2) return k === 1; const id = i + '_' + j, S = 4096;
  if (!grids.has(id)) { if (grids.size > 40) grids.delete(grids.keys().next().value); const g = new Uint8Array(S * S).fill(1); LAND.paint(g, S, S, [{ level: 2, i, j, kind: 2, piece: LAND.decode(zlib.gunzipSync(fs.readFileSync(path.join(PAGE, 'world/coast/2', id + '.bin')))) }], (x, y, o) => { o[0] = (x + 180 - i) * S; o[1] = (j + 1 - 90 - y) * S; }, false); grids.set(id, g); }
  return !grids.get(id)[Math.min(S - 1, (j + 1 - 90 - lat) * S | 0) * S + Math.min(S - 1, (lon + 180 - i) * S | 0)];
}

(async () => {
  (0, eval)(fs.readFileSync(path.join(PAGE, 'addons/sim3d/data/ferries.js'), 'utf8'));
  const world = makeWorld({ PLANE, LAND, base: 'http://page/', bytes: b64, unzip: async s => un(s) }); await world.readPorts(window.PORTS); let bad = 0;
  for (const trip of (process.argv[3] || 'Oslo>Göteborg').split(';')) {
    const [a, b] = trip.split('>').map(q => world.search(q, null, 1)[0]); if (!a || !b) { console.log(trip, 'not in the list of ports'); bad++; continue; } const ends = [a, b].map(p => [p.lat, p.lon]); let t = process.hrtime.bigint();
    try {
      const r = await region({ cmd: 'region', ends, most: 19.5e6 }), t1 = ms(t), P = PLANE.make(r.spec), w = r.weather, wx = E.makeWeather(w.wind, w.current, w.gust, w.wave); if (![w.wind.u, w.wind.v, w.gust.s, w.wave.s, w.current.u].every(f => f.every(Number.isFinite))) throw new Error('The forecast has gaps.');
      const top = Math.max(...Array.from({ length: Math.min(4e4, w.wind.u.length) }, (_, k) => { const q = Math.floor(k * w.wind.u.length / Math.min(4e4, w.wind.u.length)); return Math.hypot(w.wind.u[q], w.wind.v[q]); })); if (!(top > 2 && top < 150)) throw new Error(`The strongest wind is ${top} knots: that cannot be right.`);
      const say = engine({ w: r.w, h: r.h, cell: r.cell, depth: LAND.pack(r.depth), islands: r.islands, world: true, lines: r.lines }, { airGap: 1.5, fairways: [], bridges: [], passages: [], sounds: [] }, wx, BOAT); t = process.hrtime.bigint();
      const o = say({ cmd: 'routes', job: 1, p: { from: P.toXY(...ends[0]), to: P.toXY(...ends[1]), t0: Math.max(0, (Date.now() - w.start) / 36e5), limit: 25, gust: 35, wave: 2.5, zigzag: 5, tide: true, count: 3, apart: 25, dock: [true, true], zones: [], ...BOAT } }); if (!o.routes || !o.routes.length) throw new Error(o.text || 'No route was found.');
      const dry = o.routes.map(q => { let on = 0, all = 0; for (let k = 1; k < q.points.length; k++) { const [xa, ya] = q.points[k - 1], [xb, yb] = q.points[k], m = Math.max(1, Math.ceil(Math.hypot(xb - xa, yb - ya) / 80)); for (let i = 0; i < m; i++) { all++; if (onLand(...P.toLL(xa + (xb - xa) * i / m, ya + (yb - ya) * i / m))) on++; } } return 100 * on / all; }), off = [0, 1].map(i => PLANE.apart(...ends[i], ...P.toLL(...o.ends[i])) / 1852);
      console.log(`${trip}: ${(r.metres / 1852).toFixed(0)} nm by water, squares of ${r.cell} m. Chart and wind ${t1}, routes ${ms(t)}. Ends moved ${off.map(v => v.toFixed(1)).join(' and ')} nm. ${o.routes.map((q, i) => `${q.hours.toFixed(1)} h, ${q.nm.toFixed(0)} nm, ${q.tacks + q.gybes} turns, wind to ${q.maxWind.toFixed(0)} kn${dry[i] > 0.05 ? `, ${dry[i].toFixed(1)} % ON LAND` : ''}`).join(' | ')}`);
      const f = SIM.makeFleet(E, { t0: o.routes[0].log ? o.routes[0].log[0][0] : 0, start: w.start, chart: { w: r.w, h: r.h, cell: r.cell, depth: r.depth, world: true }, weather: { wind: wx.wind, current: wx.current, gust: wx.gust, wave: wx.wave }, boat: { length: 10.7, ...BOAT }, routes: o.routes.map((q, i) => ({ title: 'Route ' + (i + 1), points: q.points, modes: q.modes, hours: q.hours, nm: q.nm })) }), T = Date.now(), [la, lo] = ends[0], norway = la > 57.9 && lo > 4 && (lo < 11.2 || la > 63.2 && lo < 31.5); f.ships(true, await SIM.readFerries(FERRIES, P, r.w * r.cell, r.h * r.cell), norway); let ground = 0; while (f.crew.some(c => c.done === null) && f.s < 200 * 3600 && Date.now() - T < 60000) { f.advance(10, 300); for (const [, n] of f.news.splice(0)) if (n === 'aground') ground++; }
      const there = f.crew.filter(c => c.done !== null), late = there.map(c => (c.done / 3600 / c.route.hours - 1) * 100); console.log(`   the simulator: ${there.length} of ${f.crew.length} boats arrive, ${ground} times aground, ${f.crew.reduce((n, c) => n + c.boat.hits, 0)} touch one of the ${f.traffic.ships.length} other ships, against the plan ${Math.min(...late).toFixed(1)} to ${Math.max(...late).toFixed(1)} %`); if (dry.some(v => v > 1) || there.length < f.crew.length) bad++;
    } catch (e) { console.log(`${trip}: ${e.message}`); bad++; }
  }
  process.exitCode = bad ? 1 : 0;
})();
