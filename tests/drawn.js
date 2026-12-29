// Lines that a person has drawn: is every corner where it was put, do the boards stay beside the line and off the land, and are the times sensible?
const L = require('./setup.js'), { E, polar, chart } = L, g = L.graph(17), wx = L.rich(), pol = E.makePolar(polar, 85, 60 / 3600), H = n => { const h = L.P.harbours.find(z => z[0] === n); return E.nearestNode(g, ...L.xy(h.slice(1))); };
const base = { limit: 25, gust: 35, wave: 2.5, zigzag: 5 / 60, tack: 60 / 3600, engine: 5.5, least: 3, reef: [18, 24], room: 300, dock: [false, false], count: 1, minApart: 0.25, slowest: 2.2, islands: chart.islands, minIsland: g.scale * g.scale }; let bad = 0; const say = (ok, t) => { if (!ok) bad++; console.log((ok ? 'ok  ' : 'BAD ') + t); };
const depth = chart.depth, wetAt = (x, y) => depth[(y / 25 | 0) * chart.w + (x / 25 | 0)], off = (a, b, x, y) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return ((x - a[0]) * -(b[1] - a[1]) + (y - a[1]) * (b[0] - a[0])) / l; };
const legOk = (r, a, b) => { let worst = 0, dry = 0; for (let k = 1; k < r.points.length; k++) for (let f = 0; f <= 1; f += 0.02) { const x = r.points[k - 1][0] + (r.points[k][0] - r.points[k - 1][0]) * f, y = r.points[k - 1][1] + (r.points[k][1] - r.points[k - 1][1]) * f; worst = Math.max(worst, Math.abs(off(a, b, x, y))); if (!wetAt(x, y)) dry++; } return [worst, dry]; };
// eight directions in open water west of Bømlo, 6 nautical miles each, at several hours
const mid = [17000, 118000]; console.log('open water, 6 nm each way');
for (const t0 of [4, 14, 26, 38]) for (let d = 0; d < 360; d += 45) {
  const b = [mid[0] + Math.sin(d * Math.PI / 180) * 6 * 1852 * (d % 90 ? 0.6 : 0.6), mid[1] - Math.cos(d * Math.PI / 180) * 6 * 1852 * 0.6], u = E.under(depth, chart, mid, b), T = process.hrtime.bigint(), r = E.drawn(g, wx, pol, mid, b, { ...base, t0, from: H('Haugesund'), to: H('Bergen') }), ms = Number(process.hrtime.bigint() - T) / 1e6, [worst, dry] = legOk(r, mid, b), l = r.log[0];
  const e = r.points[r.points.length - 1]; say(e[0] === b[0] && e[1] === b[1] && (u.land || !dry) && worst < 1560 && r.hours > 0.3 && r.hours < 4, `t0 ${t0}, course ${d}°, wind ${l[4].toFixed(0)} kn from ${l[5].toFixed(0)}°: ${r.hours.toFixed(2)} h, ${r.nm.toFixed(1)} nm for ${(Math.hypot(b[0] - mid[0], b[1] - mid[1]) / 1852).toFixed(1)}, ${r.tacks} tacks, modes ${r.modes.join('')}, at most ${worst.toFixed(0)} m beside the line, on land ${dry}, ok ${r.ok}, ${ms.toFixed(1)} ms`);
}
// the app's own best route, drawn by hand through its corners: about the same time
console.log('the best route of the app, drawn again as straight lines');
for (const [A, B, t0] of [['Haugesund', 'Bergen', 8], ['Bergen', 'Haugesund', 30], ['Leirvik', 'Haugesund', 20], ['Bergen', 'Espevær', 41]]) {
  const o = { ...base, t0, from: H(A), to: H(B), dock: [true, true] }, [r] = E.alternatives(g, wx, pol, o), P = r.points; let t = t0, last, sum = 0, nm = 0, tacks = 0; const T = process.hrtime.bigint();
  for (let k = 0; k + 1 < P.length; k++) { const q = E.drawn(g, wx, pol, P[k], P[k + 1], { ...o, t0: t, last }), lost = last === undefined ? 0 : E.turn(last, q.modes[0], o); t = q.arrive + lost; last = q.modes[q.modes.length - 1]; sum += q.hours + lost; nm += q.nm; tacks += q.tacks; }
  say(Math.abs(sum / r.hours - 1) < 0.06, `${A} > ${B}: the app ${r.hours.toFixed(2)} h, ${r.nm.toFixed(1)} nm; drawn ${sum.toFixed(2)} h, ${nm.toFixed(1)} nm, ${P.length - 1} lines, ${(Number(process.hrtime.bigint() - T) / 1e6).toFixed(0)} ms`);
}
console.log(bad ? bad + ' WRONG' : 'all as it should be'); process.exitCode = bad ? 1 : 0;
