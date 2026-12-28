/* Latitude/longitude to and from UTM zone 32N (metres), and chart metres (x east, y south of the chart corner). */
function geoCode() {
  'use strict';
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, E0 = 500000, L0 = 9, R = Math.PI / 180;
  const n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const be = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const de = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  const e = Math.sqrt(f * (2 - f));

  function toUTM(lat, lon) {
    const p = lat * R, l = (lon - L0) * R, s = Math.sin(p), t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
    const xi = Math.atan2(t, Math.cos(l)), et = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let x = et, y = xi;
    for (let j = 1; j <= 3; j++) { x += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * et); y += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * et); }
    return [E0 + k0 * A * x, k0 * A * y];
  }
  function toLatLon(east, north) {
    const xi = north / (k0 * A), et = (east - E0) / (k0 * A); let x = xi, y = et;
    for (let j = 1; j <= 3; j++) { x -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * et); y -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * et); }
    const ch = Math.asin(Math.sin(x) / Math.cosh(y)); let p = ch;
    for (let j = 1; j <= 3; j++) p += de[j - 1] * Math.sin(2 * j * ch);
    return [p / R, L0 + Math.atan2(Math.sinh(y), Math.cos(x)) / R];
  }
  // Angle from true north to map north, clockwise, in radians.
  function convergence(lat, lon) { return Math.atan(Math.tan((lon - L0) * R) * Math.sin(lat * R)); }

  function dm(v, pos, neg, w) {
    const h = v < 0 ? neg : pos; v = Math.abs(v); let d = Math.floor(v), m = (v - d) * 60;
    if (m.toFixed(1) === '60.0') { d++; m = 0; }
    return String(d).padStart(w, '0') + '°' + m.toFixed(1).padStart(4, '0') + '′' + h;
  }
  const text = (lat, lon) => dm(lat, 'N', 'S', 2) + ' ' + dm(lon, 'E', 'W', 3);
  return { toUTM, toLatLon, convergence, text };
}
const GEO = geoCode();
if (typeof module !== 'undefined') module.exports = GEO;
