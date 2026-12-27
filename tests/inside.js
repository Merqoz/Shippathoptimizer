// What a GRIB file holds, one line for each kind of field. Reads only the headings, so it also works for files that the app cannot use.
module.exports = b => {
  const un = (o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[o + i]; return v; }, day = (y, m, d, h, min) => Date.UTC(y, m - 1, d, h, min), kinds = new Map(); let bytes = 0, strange = 0;
  const add = (key, time, size) => { const k = kinds.get(key) || { n: 0, size: 0, first: Infinity, last: -Infinity }; k.n++; k.size += size; k.first = Math.min(k.first, time); k.last = Math.max(k.last, time); kinds.set(key, k); };
  for (let o = 0; o < b.length - 16;) {
    if (!(b[o] === 71 && b[o + 1] === 82 && b[o + 2] === 73 && b[o + 3] === 66)) { o++; strange++; continue; } const ed = b[o + 7]; let end = o + 8;
    if (ed === 1) {
      const p = o + 8, g = p + un(p, 3), flags = b[p + 7]; let d = flags & 128 ? g + un(g, 3) : g; if (flags & 64) d += un(d, 3); end = o + un(o + 4, 3); const unit = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12, 13: 0.25, 14: 0.5, 254: 1 / 3600 }[b[p + 17]] || NaN, tri = b[p + 20];
      add(`edition 1, centre ${b[p + 4]}, table ${b[p + 3]}, parameter ${b[p + 8]}, level ${b[p + 9]}/${un(p + 10, 2)}, grid ${b[g + 5]} with ${un(g + 6, 2)} x ${un(g + 8, 2)}, packing ${b[d + 3] >> 4}, ${b[d + 10]} bits, range ${tri}`, day((b[p + 24] - 1) * 100 + b[p + 12], b[p + 13], b[p + 14], b[p + 15], b[p + 16]) + (tri === 10 ? un(p + 18, 2) : tri >= 2 && tri <= 5 ? b[p + 19] : b[p + 18]) * unit * 36e5, end - o);
    } else if (ed === 2) {
      end = o + un(o + 8, 8); let ref = 0, grid = '', what = '', time = 0;
      for (let p = o + 16; p < end - 4 && p < b.length - 32;) { const len = un(p, 4), s = b[p + 4]; if (len < 5) break;
        if (s === 1) ref = day(un(p + 12, 2), b[p + 14], b[p + 15], b[p + 16], b[p + 17]);
        if (s === 3) grid = `grid ${un(p + 12, 2)} with ${un(p + 30, 4)} x ${un(p + 34, 4)}, scan ${b[p + 71]}`;
        if (s === 4) { what = `edition 2, discipline ${b[o + 6]}, category ${b[p + 9]}, parameter ${b[p + 10]}, template ${un(p + 7, 2)}, level ${b[p + 22]}/${un(p + 24, 4)}`; time = ref + un(p + 18, 4) * ({ 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12, 13: 1 / 3600 }[b[p + 17]] || NaN) * 36e5; }
        if (s === 5) add(`${what}, ${grid}, packing ${un(p + 9, 2)}, ${b[p + 19]} bits`, time, end - o); p += len; }
    } else strange++;
    bytes += end - o; o = Math.max(end, o + 8);
  }
  const iso = t => Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16) : '?';
  return [`${b.length} bytes, ${b.length - bytes} of them outside the messages, starts with ${JSON.stringify(Buffer.from(b.slice(0, 24)).toString('latin1'))}`, ...[...kinds].map(([k, z]) => `${z.n} times ${k}: ${iso(z.first)} to ${iso(z.last)}, ${z.size} bytes`)];
};
