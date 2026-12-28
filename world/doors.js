/* The middle of narrow straits, so that they stay open on charts with large squares. Used by names.py.
 *   node doors.js <coast> <out.json> */
const fs = require('fs'), zlib = require('zlib'), path = require('path'), A = [path.join(__dirname, '../app/js/'), path.join(__dirname, '../../route/app/js/')].find(p => fs.existsSync(p + 'land.js')), PLANE = require(A + 'plane.js')(require(A + 'geo.js')), LAND = require(A + 'land.js')(PLANE), [, , COAST, OUT] = process.argv;
const STRAITS = {
  Bosphorus: [[41.235, 29.135], [40.985, 28.985]], Dardanelles: [[40.44, 26.74], [40.01, 26.14]], Messina: [[38.31, 15.70], [37.95, 15.55]], 'Little Belt': [[55.63, 9.95], [55.30, 9.68]], 'Oresund': [[56.12, 12.50], [55.42, 12.72]],
  'Golden Gate': [[37.79, -122.62], [37.84, -122.43]], Kanmon: [[33.96, 131.06], [33.97, 130.82]], 'Seymour Narrows': [[50.02, -125.20], [50.42, -125.55]], Singapore: [[1.27, 104.45], [1.15, 103.55]], 'Magellan, east': [[-52.45, -68.45], [-53.10, -70.75]], 'Magellan, west': [[-53.55, -70.90], [-52.68, -74.75]],
  'Kyle Rhea': [[57.285, -5.72], [57.16, -5.70]], 'Sound of Mull': [[56.63, -6.10], [56.44, -5.60]], 'Hurst Narrows': [[50.68, -1.65], [50.77, -1.30]], Kvarnen: [[44.95, 14.05], [44.55, 14.65]], Tiran: [[27.75, 34.40], [28.15, 34.60]],
};
const index = zlib.gunzipSync(fs.readFileSync(COAST + '/index.bin')), get = (level, list) => list.map(([i, j, turn]) => { const kind = LAND.kind(index, level, i, j); return { level, i, j, turn, kind, piece: kind === 2 ? LAND.decode(zlib.gunzipSync(fs.readFileSync(`${COAST}/${level}/${i}_${j}.bin`))) : null }; });
const out = {}; for (const [name, ends] of Object.entries(STRAITS)) {
  const f = LAND.frame(ends, null, 6e6), c = LAND.chart(f, get(2, LAND.pieces(2, ...LAND.box(f))), [], null), line = LAND.middle(f, c.depth, ends.map(p => f.plane.toXY(...p))); if (!line) { console.log(name, 'closed'); continue; }
  out[name] = line.points.map(([x, y]) => f.plane.toLL(x, y).map(v => +v.toFixed(5))); console.log(name.padEnd(18), 'squares of', f.cell, 'm,', line.points.length, 'points,', (line.metres / 1852).toFixed(0), 'nm, narrowest', Math.round(line.narrow * 2), 'm');
}
fs.writeFileSync(OUT, JSON.stringify(out));
