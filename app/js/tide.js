/* High and low water, and the stream in the narrow sounds.
 * The forecast has one value every 800 m, which is too coarse for a sound that is 700 m wide. The pilot book (Den norske los) tells when the
 * stream runs hardest there, counted from high water in Bergen. So in the sounds listed in places.js the forecast keeps its slow drift, and
 * the part that comes and goes with the tide is replaced by the pilot book's rhythm and the size of today's tide. */
const TIDE = (function () {
  'use strict';
  const HALF = 6.21, WHOLE = 12.42;

  // Kartverket's answer (XML) to [[hours since start, cm, 1 = high water or 0 = low water]]
  function parse(xml, start) {
    const out = []; for (const [, tag] of String(xml || '').matchAll(/<waterlevel\b([^>]*)>/gi)) {
      const a = n => { const m = tag.match(new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)["\']', 'i')); return m ? m[1] : ''; }, t = Date.parse(a('time')), v = parseFloat(a('value'));
      if (Number.isFinite(t) && Number.isFinite(v)) out.push([(t - start) / 36e5, v, /high/i.test(a('flag')) ? 1 : /low/i.test(a('flag')) ? 0 : -1]);
    }
    return check(out);
  }
  // sorted, high and low in turn; anything else is not a table to trust
  function check(t) {
    t = t.slice().sort((a, b) => a[0] - b[0]); if (t.length < 4) return null;
    t = t.map((e, i) => { const o = t[i ? i - 1 : 1]; return [e[0], e[1], e[2] < 0 ? +(e[1] > o[1]) : e[2]]; });
    for (let i = 1; i < t.length; i++) { const gap = t[i][0] - t[i - 1][0]; if (t[i][2] === t[i - 1][2] || gap < 3 || gap > 10 || (t[i][1] > t[i - 1][1]) !== (t[i][2] === 1)) return null; }
    return t;
  }

  // Where in the tide: 0 at high water, half a turn at low water. And how large the tide is just then (cm).
  function tideAt(table) {
    const n = table.length, mid = []; for (let i = 1; i < n; i++) mid.push([(table[i][0] + table[i - 1][0]) / 2, Math.abs(table[i][1] - table[i - 1][1])]);
    return t => {
      let k = 0; while (k < n && table[k][0] <= t) k++;                     // table[k] is the next one
      let turn; if (k === 0) turn = (table[0][2] ? 1 : 0.5) - (table[0][0] - t) / WHOLE; else if (k === n) turn = (table[n - 1][2] ? 0 : 0.5) + (t - table[n - 1][0]) / WHOLE;
      else turn = (table[k - 1][2] ? 0 : 0.5) + 0.5 * (t - table[k - 1][0]) / (table[k][0] - table[k - 1][0]);
      let m = 0; while (m < mid.length && mid[m][0] <= t) m++;
      const range = m === 0 ? mid[0][1] : m === mid.length ? mid[m - 1][1] : mid[m - 1][1] + (mid[m][1] - mid[m - 1][1]) * (t - mid[m - 1][0]) / (mid[m][0] - mid[m - 1][0]);
      return [turn, range];
    };
  }

  // nearest point of a line: distance and direction there
  function near(line, x, y) {
    let best = Infinity, dx = 0, dy = 0; for (let k = 1; k < line.length; k++) {
      const [xa, ya] = line[k - 1], [xb, yb] = line[k], ex = xb - xa, ey = yb - ya, l = Math.hypot(ex, ey), f = Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / (l * l))), d = Math.hypot(x - xa - f * ex, y - ya - f * ey);
      if (d < best) { best = d; dx = ex / l; dy = ey / l; }
    } return [best, dx, dy];
  }

  /* streams: [{ name, kn, after, line }], line in chart metres (x east, y south). kn: strongest at spring tide along the line (0 = as strong as the
   * forecast has it), after: hours after high water in Bergen when it runs hardest along the line. springs: size of a spring tide in Bergen (cm).
   * Changes the current field. Returns what it did, for the texts: [{ name, line, along: Float32Array (kn each hour), kn, drift }] */
  function correct(cur, table, streams, springs) {
    if (!table) return []; const { nx, ny, step, x0, y0, hours, u, v, have } = cur, at = tideAt(table), done = [];
    for (const s of streams) {
      const pts = [], own = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const [d, dx, dy] = near(s.line, x0 + i * step, y0 + j * step); if (d < 2.4 * step) pts.push([j * nx + i, d, dx, dy]); if (d < 0.9 * step && (!have || have[j * nx + i])) own.push([j * nx + i, dx, dy]);
      }
      // the forecast's own current along the sound, and its average over a whole tide
      const raw = new Float64Array(hours); for (const [k, dx, dy] of own) for (let h = 0; h < hours; h++) raw[h] += (u[k * hours + h] * dx - v[k * hours + h] * dy) / own.length;
      const sum = new Float64Array(hours); for (let h = 1; h < hours; h++) sum[h] = sum[h - 1] + (raw[h] + raw[h - 1]) / 2;
      const upTo = t => { t = Math.max(0, Math.min(hours - 1.0001, t)); const i = t | 0, f = t - i; return sum[i] + f * (raw[i] + (raw[i + 1] - raw[i]) * f / 2); };
      const drift = Float64Array.from(raw, (_, h) => { if (hours <= WHOLE + 1) return sum[hours - 1] / (hours - 1); const c = Math.max(HALF, Math.min(hours - 1.001 - HALF, h)); return (upTo(c + HALF) - upTo(c - HALF)) / WHOLE; });
      let kn = s.kn; if (!kn) { let q = 0, r = 0; for (let h = 0; h < hours; h++) { q += (raw[h] - drift[h]) ** 2 / hours; r += at(h)[1] / hours; } kn = Math.sqrt(2 * q) * springs / r; }
      const along = Float32Array.from(raw, (_, h) => { const [turn, range] = at(h - s.after); return drift[h] + kn * range / springs * Math.cos(2 * Math.PI * turn); });
      for (const [k, d, dx, dy] of pts) { const w = Math.max(0, Math.min(1, (2.4 * step - d) / (0.95 * step))); for (let h = 0; h < hours; h++) { const q = k * hours + h; u[q] += w * (along[h] * dx - u[q]); v[q] += w * (-along[h] * dy - v[q]); } if (have && w > 0.5) have[k] = 1; }
      done.push({ name: s.name, line: s.line, along, kn, drift: Float32Array.from(drift), before: Float32Array.from(raw) });
    }
    return done;
  }

  // Along the line at an hour, and when it next turns (null if it does not within 13 hours)
  function stream(s, t) {
    const n = s.along.length, f = t => { t = Math.max(0, Math.min(n - 1.0001, t)); const i = t | 0; return s.along[i] + (s.along[i + 1] - s.along[i]) * (t - i); }, now = f(t);
    for (let q = t; q < Math.min(n - 1, t + 13); q += 1 / 12) if (f(q) * now < 0) return [now, q]; return [now, null];
  }

  return { parse, check, tideAt, correct, stream, near };
})();
if (typeof module !== 'undefined') module.exports = TIDE;
