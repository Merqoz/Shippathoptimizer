/* Flat maps in metres (x east, y south) for the route calculation, and the square world of web maps (0 to 1, Mercator). No page code in here.
 *
 * utm(west, north): the detailed chart between Bergen and Haugesund, UTM zone 32N.
 * around(lat, lon, w, h): any other place. A stereographic map with its middle there: angles are true, and distances are right to about 1 % on trips up to 1000 km.
 * Both give { spec, toXY(lat, lon), toLL(x, y), turn(x, y) }. turn: degrees from true north to "up" on the flat map, clockwise. */
function makePlane(GEO) {
  'use strict';
  const RAD = Math.PI / 180, A = 6378137, E2 = 0.00669438;
  function utm(west, north) {
    return { spec: ['utm', west, north], toXY(lat, lon) { const [e, n] = GEO.toUTM(lat, lon); return [e - west, north - n]; }, toLL: (x, y) => GEO.toLatLon(west + x, north - y), turn(x, y) { const [a, b] = GEO.toLatLon(west + x, north - y); return GEO.convergence(a, b) / RAD; } };
  }
  function around(lat0, lon0, w, h) {
    const s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD), R0 = A * Math.sqrt(1 - E2) / (1 - E2 * s0 * s0), far = Math.hypot(w, h) / 2, R = R0 / (1 + far * far / (12 * R0 * R0)), mx = w / 2, my = h / 2;      // a little smaller, so that the middle is as much too short as the edge is too long
    const toXY = (lat, lon) => { const p = lat * RAD, l = (lon - lon0) * RAD, s = Math.sin(p), c = Math.cos(p), cl = Math.cos(l), k = 2 * R / (1 + s0 * s + c0 * c * cl); return [mx + k * c * Math.sin(l), my - k * (c0 * s - s0 * c * cl)]; };
    const toLL = (x, y) => { const u = x - mx, v = my - y, r = Math.hypot(u, v); if (r < 1e-6) return [lat0, lon0]; const c = 2 * Math.atan(r / (2 * R)), sc = Math.sin(c), cc = Math.cos(c); let lon = lon0 + Math.atan2(u * sc, r * c0 * cc - v * s0 * sc) / RAD; if (lon > 180) lon -= 360; else if (lon < -180) lon += 360; return [Math.asin(Math.max(-1, Math.min(1, cc * s0 + v * sc * c0 / r))) / RAD, lon]; };
    // true = flat map + turn: seen from a place on the map, the pole does not lie straight up
    const turn = (x, y) => { const [a, b] = toLL(x, y), [p, q] = toXY(Math.min(89.9, a + 0.01), b), t = -Math.atan2(p - x, y - q) / RAD; return t; };
    return { spec: ['around', lat0, lon0, w, h], toXY, toLL, turn };
  }
  const make = s => s[0] === 'utm' ? utm(s[1], s[2]) : around(...s.slice(1));

  /* ---------- web maps ---------- */
  const mercX = lon => (lon + 180) / 360, mercY = lat => { const s = Math.sin(Math.max(-85.06, Math.min(85.06, lat)) * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lonOf = x => x * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;
  // distance in metres between two places, along the globe
  function apart(a, b, c, d) { const p = Math.sin((c - a) * RAD / 2), q = Math.sin((d - b) * RAD / 2); return 2 * 6371009 * Math.asin(Math.min(1, Math.sqrt(p * p + Math.cos(a * RAD) * Math.cos(c * RAD) * q * q))); }
  return { utm, around, make, mercX, mercY, lonOf, latOf, apart };
}
if (typeof module !== 'undefined') module.exports = makePlane;
