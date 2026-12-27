/* Daylight. "Dark" means that the sun is more than 6 degrees below the horizon: then land, marks without a light and other boats are hard to see. */
const SUN = (function () {
  'use strict';
  const RAD = Math.PI / 180, DARK = -6;
  // height of the sun in degrees, at a time in milliseconds since 1970 (good to about 0.02 degrees)
  function height(ms, lat, lon) {
    const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * d) * RAD;
    const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l)), turn = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra;
    return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(turn)) / RAD;
  }
  // the dark spells from hour a to hour b after "start": [[from, to], ...]
  function dark(start, a, b, lat, lon) {
    const at = t => height(start + t * 36e5, lat, lon) - DARK, out = []; let from = at(a) < 0 ? a : null;
    for (let t = a, was = at(a); t < b;) {
      const u = Math.min(b, t + 1 / 6), now = at(u);
      if (was < 0 !== now < 0) { let p = t, q = u; for (let k = 0; k < 12; k++) { const m = (p + q) / 2; if (at(m) < 0 === was < 0) p = m; else q = m; } if (now < 0) from = q; else { out.push([from, q]); from = null; } }
      t = u; was = now;
    }
    if (from !== null) out.push([from, b]); return out;
  }
  // how many of the hours from a to b lie in those spells
  const share = (spells, a, b) => spells.reduce((s, [p, q]) => s + Math.max(0, Math.min(b, q) - Math.max(a, p)), 0);
  return { height, dark, share };
})();
if (typeof module !== 'undefined') module.exports = SUN;
