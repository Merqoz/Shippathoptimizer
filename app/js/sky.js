/* The weather on the map: a colour for the strength, streaks that move with the wind or the water, and the key to the colours.
 * One thing at a time: wind, gust, wave or current. The timeline uses the same colours for its numbers. */
const SKY = (function () {
  'use strict';
  const RAD = Math.PI / 180, rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  // from light to dark all the way, so that darker always means more. Weak and strong differ in colour too: green, blue, violet
  const BLOW = [[0, '#FAFCFB'], [5, '#E3F3EF'], [10, '#C5E7E1'], [15, '#A3D6DA'], [20, '#8ABFDB'], [25, '#7FA3D6'], [30, '#8084C8'], [40, '#7253A8'], [55, '#411C66']];
  const SCALE = {
    wind: { name: 'Wind, knots', stops: BLOW, digits: 0 }, gust: { name: 'Gusts, knots', stops: BLOW, digits: 0 },
    wave: { name: 'Waves, metres', stops: [[0, '#F8FBFD'], [0.5, '#DEEAF6'], [1, '#BCD5EC'], [2, '#8BB3DC'], [3, '#628DC8'], [4, '#4A6CB2'], [6, '#394B92'], [9, '#28306B']], digits: 1 },
    current: { name: 'Current, knots', stops: [[0, '#F9FCFC'], [0.3, '#DCF0EF'], [0.6, '#B2DFDD'], [1, '#7CC5C6'], [1.5, '#47A5AB'], [2, '#22838D'], [3, '#0D6270'], [5, '#063E4A']], digits: 1 }
  };
  for (const s of Object.values(SCALE)) {                               // a table of 512 colours for each
    s.max = s.stops[s.stops.length - 1][0]; s.table = new Uint8Array(512 * 3); const c = s.stops.map(q => rgb(q[1]));
    for (let i = 0; i < 512; i++) { const v = i / 511 * s.max; let k = 0; while (k < c.length - 2 && s.stops[k + 1][0] <= v) k++; const f = (v - s.stops[k][0]) / (s.stops[k + 1][0] - s.stops[k][0]); for (let q = 0; q < 3; q++) s.table[3 * i + q] = Math.round(c[k][q] + (c[k + 1][q] - c[k][q]) * f); }
  }
  const at = (s, v) => 3 * Math.max(0, Math.min(511, Math.round(v / s.max * 511))), colour = (kind, v) => { const s = SCALE[kind], i = at(s, v); return `rgb(${s.table[i]},${s.table[i + 1]},${s.table[i + 2]})`; };
  // black or white figures on a colour, whichever reads better
  const light = (r, g, b) => { const q = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * q(r) + 0.7152 * q(g) + 0.0722 * q(b); }, ink = (kind, v) => { const s = SCALE[kind], i = at(s, v); return light(s.table[i], s.table[i + 1], s.table[i + 2]) > 0.18 ? '#000' : '#fff'; };

  /* flow: the canvas for the streaks. use: { PLANE, world, calm: no moving parts wanted } */
  function layer(flow, use) {
    const { PLANE, world } = use, { lonOf, latOf } = PLANE, STEP = 12, fx = flow.getContext('2d'), small = document.createElement('canvas'), sx = small.getContext('2d');
    let kind = 'wind', V = null, region = null, box = null, time = 0, w = 0, h = 0, dpr = 1, nx = 0, ny = 0, U, Vv, S, A, RX, RY, W8, C, Z, lats, lons, im = null, stale = true, old = '', bits = [], last = 0, clean = true, tired = 0;

    // where on the globe the region of the trip lies
    function setRegion(R) {
      region = R; const c = R.chart, X = c.w * c.cell, Y = c.h * c.cell, p = []; for (let k = 0; k <= 16; k++) for (const q of [[k / 16, 0], [k / 16, 1], [0, k / 16], [1, k / 16]]) p.push(R.plane.toLL(q[0] * X, q[1] * Y)); const mid = R.plane.toLL(X / 2, Y / 2)[1];
      box = { S: Math.min(...p.map(q => q[0])), N: Math.max(...p.map(q => q[0])), mid, far: Math.max(...p.map(q => Math.abs(((q[1] - mid + 540) % 360) - 180))), X, Y, edge: 0.06 * Math.min(X, Y) }; old = ''; stale = true;
    }
    // the view has moved: which place lies under each point of a grid of STEP pixels
    function look(v, width, height, ratio) {
      const key = [v.x, v.y, v.k, width, height, ratio].join(); if (key === old) return; const was = V; old = key; V = { ...v };
      if (width !== w || height !== h || ratio !== dpr) {
        w = width; h = height; dpr = ratio; nx = Math.ceil(w / STEP) + 1; ny = Math.ceil(h / STEP) + 1; const n = nx * ny; [U, Vv, S, A, RX, RY, W8, C, Z] = Array.from({ length: 9 }, () => new Float32Array(n)); lats = new Float64Array(ny); lons = new Float64Array(nx); small.width = nx; small.height = ny; im = sx.createImageData(nx, ny); flow.width = Math.round(w * dpr); flow.height = Math.round(h * dpr); flow.style.width = w + 'px'; flow.style.height = h + 'px'; bits = [];
      } else if (was) for (const b of bits) { b[0] = ((b[0] - w / 2) / was.k + was.x - V.x) * V.k + w / 2; b[1] = ((b[1] - h / 2) / was.k + was.y - V.y) * V.k + h / 2; }
      wipe(); stale = true; for (let i = 0; i < nx; i++) { const X = (i * STEP - w / 2) / V.k + V.x; lons[i] = lonOf(X - Math.floor(X)); } for (let j = 0; j < ny; j++) lats[j] = latOf(Math.max(0, Math.min(1, (j * STEP - h / 2) / V.k + V.y)));
      if (!region) return; const { plane } = region; for (let j = 0, k = 0; j < ny; j++) {
        const la = lats[j], row = la > box.S - 0.2 && la < box.N + 0.2; for (let i = 0; i < nx; i++, k++) {
          W8[k] = 0; if (!row || Math.abs(((lons[i] - box.mid + 540) % 360) - 180) > box.far + 0.2) continue; const [x, y] = plane.toXY(la, lons[i]), d = Math.min(x, y, box.X - x, box.Y - y); if (!(d > 0)) continue;
          const t = plane.turn(x, y) * RAD; W8[k] = Math.min(1, d / box.edge); RX[k] = x; RY[k] = y; C[k] = Math.cos(t); Z[k] = Math.sin(t);
        }
      }
    }
    const setTime = t => { if (t !== time) { time = t; stale = true; } }, setKind = k => { if (k !== kind) { kind = k; stale = true; wipe(); bits = []; } };
    const wipe = () => { if (!clean) { fx.setTransform(1, 0, 0, 1, 0, 0); fx.clearRect(0, 0, flow.width, flow.height); clean = true; } };

    // the values at this hour, for every point of the grid: U, Vv to the east and north, S the strength, A how much of it there is to show
    function read() {
      stale = false; if (!region || !kind) return; const wx = region.src.wx, F = wx[kind], D = kind === 'gust' ? wx.wind : kind === 'wave' ? null : F, W = region.src.kind !== 'archive' ? world.wind : null, ms = region.src.start + time * 36e5;
      const T = f => { const t = Math.max(0, Math.min(f.hours - 1.0001, time * (f.rate || 1))), q = t | 0; return [q, t - q]; }, [tf, ff] = F ? T(F) : [0, 0], [td, fd] = D ? T(D) : [0, 0];
      const pick = (f, a, t, g, x, y) => { const p = Math.max(0, Math.min(f.nx - 1.0001, (x - f.x0) / f.step)), q = Math.max(0, Math.min(f.ny - 1.0001, (y - f.y0) / f.step)), i = p | 0, j = q | 0, c = p - i, d = q - j, k = (j * f.nx + i) * f.hours + t, r = k + f.nx * f.hours, m = f.hours, z = o => a[o] + (a[o + 1] - a[o]) * g; return (1 - d) * ((1 - c) * z(k) + c * z(k + m)) + d * ((1 - c) * z(r) + c * z(r + m)); };
      for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
        const e = W8[k]; let u = 0, v = 0, s = 0, a = 0; if (e > 0 && F) { const x = RX[k], y = RY[k]; if (D) { const p = pick(D, D.u, td, fd, x, y), q = pick(D, D.v, td, fd, x, y); u = p * C[k] + q * Z[k]; v = q * C[k] - p * Z[k]; } s = F.s ? pick(F, F.s, tf, ff, x, y) : Math.sqrt(u * u + v * v); a = e; }
        if (e < 1 && W) {                                                 // outside the chart of the trip: the forecast for the world. Its waves are those out at sea, so they fade among islands and in fjords
          const la = lats[j], lo = lons[i], q = kind === 'wave' ? null : W[kind === 'current' ? 'current' : 'wind'](la, lo, ms), r = kind === 'wave' || kind === 'gust' ? W[kind](la, lo, ms) : q && Math.sqrt(q[0] * q[0] + q[1] * q[1]);
          if (r !== null) { if (q) { u = u * e + q[0] * (1 - e); v = v * e + q[1] * (1 - e); } s = s * e + r * (1 - e); a = kind === 'wave' ? e + (1 - e) * world.open(la, lo) : 1; }
        } U[k] = u; Vv[k] = v; S[k] = s; A[k] = a;
      }
    }
    // the colours, under the land. They cover the depths almost wholly, so that a colour means the same here, in the key and in the timeline.
    // cover: less of it when the map is so near that the shallows matter
    function paint(c, cover = 1) {
      if (!kind || !V) return; if (stale) read(); const s = SCALE[kind], d = im.data; for (let k = 0, p = 0; k < nx * ny; k++, p += 4) { const q = at(s, S[k]); d[p] = s.table[q]; d[p + 1] = s.table[q + 1]; d[p + 2] = s.table[q + 2]; d[p + 3] = 236 * A[k]; }
      sx.putImageData(im, 0, 0); c.save(); c.globalAlpha = cover; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(small, -STEP / 2, -STEP / 2, nx * STEP, ny * STEP); c.restore();
    }
    /* Streaks: short lines that drift with the field and fade behind. busy: the routes are being worked out, so leave the computer in peace */
    const SPEED = { wind: 2.5, gust: 2, current: 26 };                  // pixels in a second for each knot
    function step(now, busy) {
      const dt = Math.min(0.05, (now - last) / 1000), rate = SPEED[kind]; if (!rate || use.calm || !V || !region) { last = now; return; } if (busy && now - last < 60) return; last = now; if (stale) read();
      const want = Math.min(use.few ? 650 : 2400, w * h / (kind === 'current' ? 620 : 760)) | 0; while (bits.length < want) bits.push([Math.random() * w, Math.random() * h, Math.random() * 2.6]); if (bits.length > want) bits.length = want;
      fx.setTransform(dpr, 0, 0, dpr, 0, 0); tired += dt; if (tired > 0.05) { fx.globalCompositeOperation = 'destination-out'; fx.fillStyle = `rgba(0,0,0,${Math.min(0.5, tired * 2.6).toFixed(3)})`; fx.fillRect(0, 0, w, h); tired = 0; } fx.globalCompositeOperation = 'source-over'; clean = false;
      const top = kind === 'current' ? 2.2 : 27, paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], some = [0, 0, 0, 0], least = kind === 'current' ? 0.08 : 1; for (const b of bits) {
        const gx = b[0] / STEP, gy = b[1] / STEP, i = gx | 0, j = gy | 0; b[2] -= dt; if (b[2] < 0 || gx < 0 || gy < 0 || i + 1 >= nx || j + 1 >= ny) { b[0] = Math.random() * w; b[1] = Math.random() * h; b[2] = 1.2 + Math.random() * 1.6; continue; }
        const k = j * nx + i, c = gx - i, d = gy - j, m = (1 - c) * (1 - d), n = c * (1 - d), o = (1 - c) * d, p = c * d; if (A[k] < 0.3 || A[k + nx + 1] < 0.3) { b[2] = -1; continue; } const u = m * U[k] + n * U[k + 1] + o * U[k + nx] + p * U[k + nx + 1], v = m * Vv[k] + n * Vv[k + 1] + o * Vv[k + nx] + p * Vv[k + nx + 1], s = Math.sqrt(u * u + v * v); if (s < least) { b[2] = -1; continue; }
        const x = b[0] + u * rate * dt, y = b[1] - v * rate * dt, q = s > top ? 3 : s > top * 0.55 ? 2 : s > top * 0.25 ? 1 : 0; paths[q].moveTo(b[0], b[1]); paths[q].lineTo(x, y); some[q]++; b[0] = x; b[1] = y;
      }
      fx.lineCap = 'round'; const dark = kind === 'current' ? '0,72,88' : '22,48,60'; [[1, `rgba(${dark},.42)`], [1.15, `rgba(${dark},.5)`], [1.3, `rgba(${dark},.58)`], [1.5, 'rgba(255,255,255,.9)']].forEach(([lw, c], q) => { if (some[q]) { fx.lineWidth = lw; fx.strokeStyle = c; fx.stroke(paths[q]); } });
    }
    return { setRegion, look, setTime, setKind, paint, step, wipe, get kind() { return kind; }, get stale() { return stale; }, fresh: () => { stale = true; } };
  }

  // the key to the colours: each step of the scale gets the same room. limit: a mark for the person's own
  function key(kind, limit) {
    const s = SCALE[kind], n = s.stops.length - 1, f = v => { let k = 0; while (k < n - 1 && s.stops[k + 1][0] <= v) k++; return Math.max(0, Math.min(100, (k + (v - s.stops[k][0]) / (s.stops[k + 1][0] - s.stops[k][0])) / n * 100)); };
    return `<b>${s.name}</b><i style="background:linear-gradient(90deg,${s.stops.map((q, k) => `${q[1]} ${(k / n * 100).toFixed(1)}%`).join(',')})">${limit ? `<u style="left:${f(limit).toFixed(1)}%" title="Your limit: ${limit}"></u>` : ''}</i><span>${s.stops.slice(0, -1).map((q, k) => `<em style="left:${(k / n * 100).toFixed(1)}%">${q[0]}</em>`).join('')}</span>`;
  }
  return { SCALE, colour, ink, layer, key };
})();
if (typeof module !== 'undefined') module.exports = SKY;
