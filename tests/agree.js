// The hourly scan and the five-route list must name the same best route, whatever n and x are.
const L = require('./setup.js'), { E, chart, polar, graph, passages, P, xy } = L, wx = L.rich();
const g = graph(17), tack = 60 / 3600, pol = E.makePolar(polar, 85, tack), H = n => E.nearestNode(g, ...xy(P.harbours.find(h => h[0] === n).slice(1)));
const base = { islands: chart.islands, minIsland: 1, slowest: 2.2, limit: 25, gust: 35, wave: 2.5, zigzag: 5 / 60, tack, engine: 5.5, least: 3, room: 300, dock: [true, true] };
let worst = 0, tScan = 0, tFive = 0, n = 0, better = [], few = 0;
for (const [a, b] of [['Haugesund', 'Bergen'], ['Bergen', 'Haugesund'], [P.harbours[2][0], P.harbours[7][0]], ['Leirvik', 'Bekkjarvik'], ['Os', 'Røvær']]) for (const t0 of [0, 7, 14.8, 21, 30, 38]) {
  const o = { ...base, from: H(a), to: H(b), t0 }; let t = Date.now(); const s = E.scanStart(g, wx, pol, o); tScan += Date.now() - t; t = Date.now();
  const five = E.alternatives(g, wx, pol, { ...o, count: 5, minApart: 0.25 }); tFive += Date.now() - t; if (five.length < 5) few++;
  n++; worst = Math.max(worst, Math.abs(five[0].hours - s.hours)); if (Math.abs(five[0].cost - s.cost) > 1e-6) better.push(((s.cost / five[0].cost - 1) * 100).toFixed(1) + ' %');
  console.log(`${a} > ${b} +${t0} h: scan ${s.hours.toFixed(2)}/${s.cost.toFixed(2)}  five ${five.map(r => r.hours.toFixed(2) + '/' + r.cost.toFixed(2)).join(' ')}`);
}
console.log('largest difference in hours', worst.toFixed(3), '| scan', (tScan / n).toFixed(0), 'ms, five routes', (tFive / n).toFixed(0), 'ms | another route cheaper than the scan\'s:', better.length, better.join(', '), '| fewer than five:', few, 'of', n);
