// Reads the downloaded forecast the way the app does, and tries one trip with it. The web page only gets a new forecast that passes.
// Exit code 0: all good. 1: the forecast cannot be used. 2: only the 30 versions of the wind cannot be used.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), L = require('./setup.js'), { E, chart, polar, graph, passages, P, xy } = L;
const A = path.join(__dirname, '../app'), TIDE = require(A + '/js/tide.js'), SEA = require(A + '/js/sea.js'), DETAIL = require(A + '/js/detail.js'), GRIB = require(A + '/js/grib.js');
const unzip = async s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))), bytes = s => new Uint8Array(Buffer.from(s, 'base64')), GRID = { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 };
const load = (name, key) => { window[key] = null; try { (0, eval)(fs.readFileSync(path.join(A, 'data', name), 'utf8')); } catch (e) { return { error: e.code === 'ENOENT' ? name + ' is missing.' : name + ' is damaged.' }; } return window[key] || { error: name + ' is empty.' }; };
const say = (a, b) => console.log('  ' + a.padEnd(10) + b), round = (x, n = 1) => x.toFixed(n);
function numbers(name, f, most) {                                                          // speeds in knots at every point and hour
  let n = 0, sum = 0, top = 0; for (let i = 0; i < f.u.length; i++) { if (f.have && !f.have[i / f.hours | 0]) continue; const s = Math.hypot(f.u[i], f.v[i]); if (!Number.isFinite(s)) throw new Error(name + ' has gaps.'); n++; sum += s; if (s > top) top = s; }
  if (!n || top > most || sum / n < 0.01) throw new Error(`${name} cannot be right: ${round(sum / n)} knots on average, ${round(top)} at most.`); return `${round(sum / n)} knots on average, ${round(top)} at most`;
}
function heights(w, hours) {
  let n = 0, sum = 0, top = 0; for (let i = 0; i < w.s.length; i++) if (w.have[i / hours | 0]) { n++; sum += w.s[i]; top = Math.max(top, w.s[i]); } if (!(top < 25 && sum / n > 0.02)) throw new Error('The waves cannot be right: ' + round(sum / n) + ' m on average.'); return `${round(sum / n)} m on average, ${round(top)} m at most`;
}
(async () => {
  const live = load('live.js', 'LIVE'), many = load('many.js', 'MANY'); let f;
  try {
    if (live.error) throw new Error(live.error); const fine = !!live.detail; f = fine ? await DETAIL.forecast(live.detail, CHART, unzip) : GRIB.forecast(bytes(live.wind), bytes(live.current), CHART);
    say('Fetched', live.fetched + (fine ? '' : ' (the simpler forecast, because: ' + live.plain + ')')); const left = f.hours - (Date.now() - f.start) / 36e5; say('Covers', `${f.hours} hours from ${new Date(f.start).toISOString()}, ${round(left, 0)} of them still to come`); if (left < 30) throw new Error('The forecast is too old.');
    say('Wind', numbers('The wind', f.wind, 130)); say('Current', numbers('The current', f.current, 12));
    let waves = null; if (live.waves) try { waves = GRIB.waves(bytes(live.waves), CHART, f.start, f.hours, GRID); } catch (e) { say('Waves', e.message); require('./inside.js')(bytes(live.waves)).slice(0, 16).forEach(l => say('', l)); }
    const table = TIDE.parse(live.tide, f.start); TIDE.correct(f.current, table, P.streams.map(z => ({ ...z, line: z.line.map(xy) })), P.springTide); const sea = SEA.make(chart, f.wind, E.read, GRID, f.gust, waves); say('Gusts', sea.gust.kind === 'met' ? 'from the forecast' : 'estimated'); say('Waves', sea.wave.kind === 'met' ? 'from the forecast, ' + heights(waves, f.hours) : 'estimated'); say('Tide', `${(table || []).length} times of high and low water in Bergen`);
    const g = graph(17), H = n => E.nearestNode(g, ...xy(P.harbours.find(h => h[0] === n).slice(1))), pol = E.makePolar(polar, 85, 1 / 60), t0 = Math.max(0, (Date.now() - f.start) / 36e5), [r] = E.alternatives(g, E.makeWeather(f.wind, f.current, sea.gust, sea.wave), pol, { islands: chart.islands, passages, minIsland: 1, slowest: 2.2, limit: 25, gust: 35, wave: 2.5, zigzag: 5 / 60, tack: 1 / 60, engine: 5.5, least: 3, reef: [18, 24], room: 300, dock: [true, true], from: H('Bergen'), to: H('Haugesund'), t0, leadOnly: true });
    if (!r || !(r.hours > 5 && r.hours < 60)) throw new Error('No trip from Bergen to Haugesund could be worked out.'); say('Trip', `Bergen to Haugesund from now: ${round(r.hours)} hours, ${r.tacks + r.gybes} turns, wind to ${round(r.maxWind, 0)} knots`);
  } catch (e) { say('Problem', e.message); process.exit(1); }
  try {
    if (many.error || !many.u) throw new Error(many.error || 'many.js is empty.'); if (many.times[0] > f.start / 36e5 + 6 || many.times[many.times.length - 1] < f.start / 36e5 + 24) throw new Error('The versions do not cover the same hours.');
    const v = await DETAIL.versions(many, CHART, unzip, f.start); say('Versions', `${v.members}, fetched ${many.fetched}`);
  } catch (e) { say('Versions', 'cannot be used: ' + e.message); process.exit(2); }
})();
