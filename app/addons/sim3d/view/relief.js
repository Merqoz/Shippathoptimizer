/* Real heights outside the detailed chart, from the free Terrain Tiles on the internet: pictures of 256 by 256 dots, in which the colour of each dot is a height (40 m wide in Norway, 76 m at the equator).
 * They are fetched around the boat while she sails. Where one is missing, or without the internet, the hills are made up (view/land.js). */
(function (SIM) {
  'use strict';
  const { RAD } = SIM, Z = 11, N = 256, ALL = 2 ** Z * N, FROM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

  // plane: from metres to latitude and longitude and back. fresh(x0, y0, x1, y1): called when heights for this part of the map have come
  SIM.makeRelief = function (plane, fresh) {
    const kept = new Map(), wait = []; let open = 0, last = -1, tile = null, stopped = false;
    const where = (x, y) => { const [lat, lon] = plane.toLL(x, y), s = Math.sin(lat * RAD); return [((lon + 180) / 360 % 1 + 1) % 1 * ALL, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * ALL]; };
    const dot = (i, j) => { const k = (j >> 8) * 65536 + (i >> 8); if (k !== last) { last = k; tile = kept.get(k); } return tile && tile.h ? tile.h[(j & 255) * N + (i & 255)] : NaN; };
    async function get(k, a, b) {
      const t = kept.get(k); try {
        const r = await fetch(`${FROM}${Z}/${a}/${b}.png`, { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined }); if (!r.ok) throw new Error(r.status); const m = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0); const d = x.getImageData(0, 0, N, N).data, h = new Float32Array(N * N); for (let i = 0; i < h.length; i++) h[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768; t.h = h; last = -1;
        const back = (u, v) => { const lon = u / 2 ** Z * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v / 2 ** Z))) / RAD; return plane.toXY(lat, lon); }, P = [back(a, b), back(a + 1, b), back(a, b + 1), back(a + 1, b + 1)], X = P.map(p => p[0]), Y = P.map(p => p[1]); t.done = true; fresh(Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y));
      } catch { t.done = true; t.lost = true; if (++get.lost > 3 && ![...kept.values()].some(q => q.h)) stopped = true; }      // there is no internet: ask no more
    }
    get.lost = 0; const next = () => { while (open < 5 && wait.length && !stopped) { const [k, a, b] = wait.shift(); open++; get(k, a, b).finally(() => { open--; next(); }); } };
    return {
      // the height at a place, or NaN when it is not known (yet)
      at(x, y) { const [u, v] = where(x, y), i = Math.floor(u - 0.5), j = Math.floor(v - 0.5), f = u - 0.5 - i, g = v - 0.5 - j, a = dot(i, j), b = dot(i + 1, j), c = dot(i, j + 1), d = dot(i + 1, j + 1); return (a * (1 - f) + b * f) * (1 - g) + (c * (1 - f) + d * f) * g; },
      // asks for what lies within "far" metres, the nearest first. Gives a promise for it
      async want(x, y, far) {
        if (stopped) return; const [u0, v0] = where(x - far, y - far), [u1, v1] = where(x + far, y + far), [u, v] = where(x, y), list = []; for (let b = Math.floor(Math.min(v0, v1) / N); b <= Math.floor(Math.max(v0, v1) / N); b++) for (let a = Math.floor(Math.min(u0, u1) / N); a <= Math.floor(Math.max(u0, u1) / N); a++) { const k = b * 65536 + a; if (b >= 0 && b < 2 ** Z && a >= 0 && a < 2 ** Z) list.push([Math.hypot((a + 0.5) * N - u, (b + 0.5) * N - v), k, a, b]); }
        if (list.length > 120) return; list.sort((p, q) => p[0] - q[0]); for (const [, k, a, b] of list) if (!kept.has(k)) { kept.set(k, { done: false }); wait.push([k, a, b]); } next(); while (!stopped && list.some(q => !kept.get(q[1]).done)) await new Promise(r => setTimeout(r, 60));
      },
      get count() { let n = 0; for (const t of kept.values()) if (t.h) n++; return n; }
    };
  };
})(window.SIM = window.SIM || {});
