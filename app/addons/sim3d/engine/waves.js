/* The waves: twenty long-crested waves on top of each other, from 2 m to 170 m long. Each has a height, a direction and a place in its swing.
 * How high each one is follows from the height of the sea in the forecast (JONSWAP spectrum). The 3D view draws exactly these waves, and the boats ride on them.
 *
 * Places are counted from an origin near the camera (move it with "move"), so that the numbers stay small. */
(function (SIM) {
  'use strict';
  const G = 9.81, COUNT = 20, SHORT = 2.1, LONG = 170;

  SIM.makeWaves = function (seed = 3) {
    const r = SIM.random(seed), n = COUNT, step = Math.pow(LONG / SHORT, 1 / (n - 1)), len = new Float64Array(n), k = new Float64Array(n), w = new Float64Array(n), dw = new Float64Array(n), aside = new Float64Array(n), phase = new Float64Array(n);
    for (let i = 0; i < n; i++) { len[i] = SHORT * Math.pow(step, i + (r() - 0.5) * 0.5); k[i] = 2 * Math.PI / len[i]; w[i] = Math.sqrt(G * k[i]); phase[i] = r() * 2 * Math.PI; const wide = 0.85 - 0.5 * i / n; aside[i] = ((i % 2 ? 1 : -1) * (0.25 + 0.75 * r())) * wide; }
    for (let i = 0; i < n; i++) dw[i] = (w[Math.max(0, i - 1)] - w[Math.min(n - 1, i + 1)]) / (i && i < n - 1 ? 2 : 1);
    const S = { n, len, k, amp: new Float32Array(n), kx: new Float32Array(n), ky: new Float32Array(n), sharp: new Float32Array(n), phase: new Float32Array(n), high: 0, period: 3, to: 0, slope: 0 }, goal = new Float64Array(n), flat = [0, 0]; let ready = false;

    // the sea that the forecast wants here. It changes slowly, over about ten seconds
    S.set = (sea, dt = 0) => {
      const f = ready ? 1 - Math.exp(-dt / 10) : 1; S.high += (sea.high - S.high) * f; S.period += (Math.max(1.2, sea.period) - S.period) * f; S.to += Math.atan2(Math.sin(sea.to - S.to), Math.cos(sea.to - S.to)) * f; ready = true;
      const top = 2 * Math.PI / S.period; let sum = 0; for (let i = 0; i < n; i++) { const q = w[i] / top, peak = Math.exp(-((q - 1) ** 2) / (2 * (q < 1 ? 0.07 : 0.09) ** 2)); goal[i] = Math.pow(w[i], -5) * Math.exp(-1.25 * Math.pow(q, -4)) * Math.pow(2.2, peak) * dw[i]; sum += goal[i]; }
      const all = S.high * S.high / 16; let steep = 0; S.slope = 0; for (let i = 0; i < n; i++) { S.amp[i] = Math.sqrt(2 * goal[i] / (sum || 1) * all); steep += k[i] * S.amp[i]; S.slope += (k[i] * S.amp[i]) ** 2 / 2; }
      const Q = Math.min(1, 0.85 / Math.max(0.01, steep)); for (let i = 0; i < n; i++) { const a = S.to + aside[i]; S.kx[i] = k[i] * Math.sin(a); S.ky[i] = -k[i] * Math.cos(a); S.sharp[i] = Q; }
    };
    S.tick = dt => { for (let i = 0; i < n; i++) { phase[i] = (phase[i] + w[i] * dt) % (2 * Math.PI); S.phase[i] = phase[i]; } };
    S.move = (dx, dy) => { for (let i = 0; i < n; i++) { phase[i] = ((phase[i] - S.kx[i] * dx - S.ky[i] * dy) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); S.phase[i] = phase[i]; } };      // the origin moves by dx, dy

    // which point of the flat water has been carried to this place by the waves
    S.under = (x, y, out) => { let px = x, py = y; for (let again = 0; again < 2; again++) { let dx = 0, dy = 0; for (let i = 0; i < n; i++) { if (len[i] < 6) continue; const q = S.sharp[i] * S.amp[i] / k[i], s = Math.sin(S.kx[i] * px + S.ky[i] * py - phase[i]); dx -= q * S.kx[i] * s; dy -= q * S.ky[i] * s; } px = x - dx; py = y - dy; } out[0] = px; out[1] = py; return out; };
    /* The surface at a place counted from the origin: out = [height, slope towards x, slope towards y]. least: leave out waves shorter than this, which a long hull does not feel. */
    S.at = (x, y, out, least = 0) => {
      S.under(x, y, flat); const px = flat[0], py = flat[1];
      let z = 0, u = 0, v = 0; for (let i = 0; i < n; i++) { if (len[i] < least) continue; const a = S.kx[i] * px + S.ky[i] * py - phase[i], s = S.amp[i] * Math.sin(a); z += S.amp[i] * Math.cos(a); u -= S.kx[i] * s; v -= S.ky[i] * s; }
      out[0] = z; out[1] = u; out[2] = v; return out;
    };
    S.tick(0); return S;
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
