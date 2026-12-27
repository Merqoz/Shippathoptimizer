// Compares the detailed forecast in app/data/live.js with MET Norway's simpler one: two files from different forecast models, read in two different ways, should tell the same weather.
// node tests/compare.js <weather file> <current file>
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { E } = require('./setup.js'), A = path.join(__dirname, '../app'), DETAIL = require(A + '/js/detail.js'), GRIB = require(A + '/js/grib.js'), inside = require('./inside.js');
const say = (a, b) => console.log('  ' + a.padEnd(10) + b);
(async () => {
  const files = process.argv.slice(2, 4).map(f => new Uint8Array(fs.readFileSync(f))); files.forEach((b, i) => inside(b).slice(0, 12).forEach(l => say(i ? 'In file 2' : 'In file 1', l)));
  window.LIVE = null; (0, eval)(fs.readFileSync(path.join(A, 'data/live.js'), 'utf8')); const live = window.LIVE; if (live && live.waves) inside(new Uint8Array(Buffer.from(live.waves, 'base64'))).slice(0, 16).forEach(l => say('In waves', l));
  const g = GRIB.forecast(...files, CHART); say('Simple', `can be read: ${g.hours} hours from ${new Date(g.start).toISOString()}`); if (!live || !live.detail) { say('Compared', 'not possible, there is no detailed forecast'); return; }
  const f = await DETAIL.forecast(live.detail, CHART, async s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')))), shift = (f.start - g.start) / 36e5;
  for (const [name, a, b, least] of [['Wind', f.wind, g.wind, 6], ['Current', f.current, g.current, 0.4]]) {
    let n = 0, m = 0, sa = 0, sb = 0, off = 0, turn = 0, away = 0;
    for (let y = 6000; y < 154000; y += 4000) for (let x = 3000; x < 75000; x += 4000) for (let t = 0; t < Math.min(f.hours, g.hours - shift) - 1; t += 2) {
      if (t + shift < 0 || a.have && !a.have[Math.round((y - a.y0) / a.step) * a.nx + Math.round((x - a.x0) / a.step)] || b.have && !b.have[Math.round((y - b.y0) / b.step) * b.nx + Math.round((x - b.x0) / b.step)]) continue;
      const [u, v] = E.read(a, x, y, t), [p, q] = E.read(b, x, y, t + shift), s = Math.hypot(u, v), z = Math.hypot(p, q); n++; sa += s; sb += z; off += Math.abs(s - z);
      if (s > least && z > least) { const d = Math.atan2(u * q - v * p, u * p + v * q) * 180 / Math.PI; m++; turn += d; away += Math.abs(d); }
    }
    say(name, n ? `${(sa / n).toFixed(1)} and ${(sb / n).toFixed(1)} knots on average, ${(off / n).toFixed(1)} apart. Direction ${(away / m).toFixed(0)} degrees apart, ${(turn / m).toFixed(0)} to one side (${n} points and hours)` : 'nothing to compare');
  }
})().catch(e => { say('Problem', e.message); process.exit(1); });
