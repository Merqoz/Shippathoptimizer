/* Reads a polar diagram from a picture. No page code in here.
 *
 *  1. ground    finds the paper colour, and how strongly each pixel differs from it ("ink")
 *  2. centre    every bit of a ring points straight at the centre; the spot most of them agree on wins
 *  3. circles   evenly spaced rings give the speed scale, and the spokes show whether the picture is tilted
 *  4. trace     looks outward from the centre at every half degree, sees where lines cross, and follows each line
 *  5. numbers   reads the printed numbers: boat speed on the rings, wind speed in the legend
 *
 * read(picture, fix) returns everything in picture pixels. The person sees it drawn on top of the picture and can
 * correct it: fix = { cx, cy, ring, speed, side, add: [[x, y]] } keeps those values and works out the rest again.
 */
const GRAPH = (function () {
  'use strict';
  const RAD = Math.PI / 180, clamp = (v, a, b) => v < a ? a : v > b ? b : v, median = a => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };
  const digits = () => typeof DIGITS !== 'undefined' ? DIGITS : require('./digits.js');

  /* ---------- 1. paper and ink ---------- */
  function ground(img) {
    const { width: w, height: h, data: d } = img, n = w * h, S = 24, bw = Math.ceil(w / S), bh = Math.ceil(h / S), key = p => (d[p] >> 3) << 10 | (d[p + 1] >> 3) << 5 | d[p + 2] >> 3;
    const hist = new Float64Array(32768); for (let i = 0; i < n; i += 2) hist[key(i * 4)] += 2;
    const share = k => { let s = 0; const r = k >> 10, g = k >> 5 & 31, b = k & 31; for (let x = Math.max(0, r - 1); x <= Math.min(31, r + 1); x++) for (let y = Math.max(0, g - 1); y <= Math.min(31, g + 1); y++) for (let z = Math.max(0, b - 1); z <= Math.min(31, b + 1); z++) s += hist[x << 10 | y << 5 | z]; return s / n; };
    const paper = new Map(), isPaper = k => { let v = paper.get(k); if (v === undefined) paper.set(k, v = share(k) > 0.035); return v; };
    const blocks = [], count = new Map();
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      count.clear(); let best = -1, bc = 0;
      for (let j = y * S; j < Math.min(h, y * S + S); j++) for (let i = x * S; i < Math.min(w, x * S + S); i++) { const k = key((j * w + i) * 4), c = (count.get(k) || 0) + 1; count.set(k, c); if (c > bc && isPaper(k)) { bc = c; best = k; } }
      if (best < 0) { blocks.push(null); continue; }
      let r = 0, g = 0, b = 0, c = 0; for (let j = y * S; j < Math.min(h, y * S + S); j++) for (let i = x * S; i < Math.min(w, x * S + S); i++) { const p = (j * w + i) * 4; if (key(p) === best) { r += d[p]; g += d[p + 1]; b += d[p + 2]; c++; } }
      blocks.push([r / c, g / c, b / c]);
    }
    const all = blocks.filter(Boolean), usual = all.length ? [0, 1, 2].map(c => median(all.map(b => b[c]))) : [255, 255, 255];
    const A = [new Int16Array(n), new Int16Array(n), new Int16Array(n)], ink = new Uint8Array(n);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const near = []; for (let j = Math.max(0, y - 1); j <= Math.min(bh - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(bw - 1, x + 1); i++) { const b = blocks[j * bw + i]; if (b && !near.some(c => Math.max(Math.abs(c[0] - b[0]), Math.abs(c[1] - b[1]), Math.abs(c[2] - b[2])) < 7)) near.push(b); }
      if (!near.length) near.push(usual);
      for (let j = y * S; j < Math.min(h, y * S + S); j++) for (let i = x * S; i < Math.min(w, x * S + S); i++) {
        const q = j * w + i, p = q * 4; let bd = 999; for (const c of near) { const r = c[0] - d[p], g = c[1] - d[p + 1], b = c[2] - d[p + 2], m = Math.max(Math.abs(r), Math.abs(g), Math.abs(b)); if (m < bd) { bd = m; A[0][q] = r; A[1][q] = g; A[2][q] = b; } } ink[q] = bd;
      }
    }
    // soft: how much a pixel stands out from its own surroundings, so a pale grid line counts as much as a strong curve
    const M = 4, t = new Uint8Array(n), soft = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let i = Math.max(0, x - M); i <= Math.min(w - 1, x + M); i++) { const v = ink[y * w + i]; if (v > m) m = v; } t[y * w + x] = m; }
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let m = 0; for (let j = Math.max(0, y - M); j <= Math.min(h - 1, y + M); j++) { const v = t[j * w + x]; if (v > m) m = v; } const v = ink[y * w + x]; soft[y * w + x] = m < 9 ? 0 : Math.round(255 * clamp((v / m - 0.25) / 0.6, 0, 1) * clamp((m - 8) / 6, 0, 1)); }
    return { w, h, A, ink, soft };
  }

  /* ---------- 2. centre ---------- */
  function votes(g) {
    const { w, h, soft } = g, n = w * h, xx = new Float32Array(n), yy = new Float32Array(n), xy = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x, a = soft[p - w - 1], b = soft[p - w], c = soft[p - w + 1], d = soft[p - 1], e = soft[p + 1], f = soft[p + w - 1], k = soft[p + w], l = soft[p + w + 1];
      const gx = c + 2 * e + l - a - 2 * d - f, gy = f + 2 * k + l - a - 2 * b - c; xx[p] = gx * gx; yy[p] = gy * gy; xy[p] = gx * gy;
    }
    const spots = []; for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) if (soft[y * w + x] > 90) spots.push(y * w + x);
    const C = 3, px = Math.round(w * 0.2), py = Math.round(h * 0.2), aw = Math.ceil((w + 2 * px) / C), ah = Math.ceil((h + 2 * py) / C), sum = new Float32Array(aw * ah), step = Math.max(1, spots.length / 16000);
    for (let s = 0; s < spots.length; s += step) {
      const p = spots[s | 0], x0 = p % w, y0 = p / w | 0; let a = 0, b = 0, c = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const q = p + j * w + i; a += xx[q]; b += yy[q]; c += xy[q]; }
      const t = a + b, D = Math.hypot(a - b, 2 * c); if (!t || D / t < 0.75) continue;
      const th = 0.5 * Math.atan2(2 * c, a - b), ux = Math.cos(th), uy = Math.sin(th);                 // across the line, so towards the centre if this is a ring
      for (const sg of [1, -1]) { let x = (x0 + px) / C, y = (y0 + py) / C; for (;;) { x += sg * ux; y += sg * uy; const i = x | 0, j = y | 0; if (x < 0 || y < 0 || i >= aw || j >= ah) break; sum[j * aw + i]++; } }
    }
    const blur = v => { const o = new Float32Array(v.length); for (let y = 1; y < ah - 1; y++) for (let x = 1; x < aw - 1; x++) { const p = y * aw + x; o[p] = v[p - aw - 1] + v[p - aw] + v[p - aw + 1] + v[p - 1] + v[p] + v[p + 1] + v[p + aw - 1] + v[p + aw] + v[p + aw + 1]; } return o; };
    const v = blur(blur(sum)); let m = 0; for (const q of v) if (q > m) m = q; return (x, y) => { const i = (x + px) / C | 0, j = (y + py) / C | 0; return i < 0 || j < 0 || i >= aw || j >= ah ? 0 : v[j * aw + i] / m; };
  }

  const at = (a, g, x, y) => { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= g.w - 1 || j >= g.h - 1) return 0; const u = x - i, v = y - j, p = j * g.w + i; return (1 - v) * ((1 - u) * a[p] + u * a[p + 1]) + v * ((1 - u) * a[p + g.w] + u * a[p + g.w + 1]); };

  // how much of each circle round this point is drawn, for the right and the left half
  function cover(g, cx, cy, steps, field) {
    const far = Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(g.w - cx, cy), Math.hypot(cx, g.h - cy), Math.hypot(g.w - cx, g.h - cy))), side = [new Float32Array(far + 1), new Float32Array(far + 1)], line = new Float32Array(far + 3); side.wide = [new Float32Array(far + 1), new Float32Array(far + 1)];
    for (let s = 0; s < 2; s++) for (let k = 0; k < steps; k++) { const a = (k + 0.5) / steps * Math.PI, ux = Math.sin(a) * (s ? -1 : 1), uy = -Math.cos(a), o = side[s], q = side.wide[s]; line.fill(0); for (let r = 6; r <= far; r++) { const x = cx + ux * r, y = cy + uy * r; if (x < 0 || y < 0 || x >= g.w - 1 || y >= g.h - 1) { if (r > 40) break; continue; } line[r] = at(field, g, x, y) / 255 / steps; o[r] += line[r]; } for (let r = 6; r <= far; r++) q[r] += Math.max(line[r - 1], line[r], line[r + 1]); }
    return side;
  }
  function peaks(c, low) {                                            // circles stand out from the radii beside them
    const out = [], n = c.length; for (let r = 8; r < n - 3; r++) if (c[r] >= c[r - 1] && c[r] > c[r + 1] && c[r] > 0.18) { const near = []; for (let k = Math.max(3, r - 12); k <= Math.min(n - 1, r + 12); k++) if (Math.abs(k - r) > 3) near.push(c[k]); const e = c[r] - median(near); if (e > low) { let a = 0, b = 0, m = Math.min(c[r - 3] || 0, c[r + 3] || 0); for (let k = r - 2; k <= r + 2; k++) { const v = Math.max(0, c[k] - m); a += v * k; b += v; } out.push([b ? a / b : r, e]); } }
    return out;
  }
  const sharp = (g, x, y, steps) => { const c = cover(g, x, y, steps, g.soft); let best = 0; for (const s of c) { let t = 0; for (const [, e] of peaks(s, 0.2)) t += e * e; best = Math.max(best, t); } return best; };

  // the same test on a shrunken picture, where thin rings are wide enough to be found from a little way off
  const shrink = (g, f) => { const w = Math.ceil(g.w / f), h = Math.ceil(g.h / f), o = new Uint8Array(w * h); for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const p = (y / f | 0) * w + (x / f | 0), v = g.soft[y * g.w + x]; if (v > o[p]) o[p] = v; } return { w, h, soft: o, f }; };
  function rough(l, cx, cy, steps) {
    let best = 0; const far = Math.min(260, Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(l.w - cx, cy), Math.hypot(cx, l.h - cy), Math.hypot(l.w - cx, l.h - cy))));
    for (const s of [1, -1]) {
      const c = new Float32Array(far + 4); for (let k = 0; k < steps; k++) { const a = (k + 0.5) / steps * Math.PI, ux = Math.sin(a) * s, uy = -Math.cos(a); for (let r = 2; r <= far; r++) { const x = Math.floor(cx + ux * r), y = Math.floor(cy + uy * r); if (x < 0 || y < 0 || x >= l.w || y >= l.h) { if (r > 12) break; continue; } c[r] += l.soft[y * l.w + x]; } }
      let t = 0; for (let r = 4; r < far; r++) { const v = c[r]; if (v < c[r - 1] || v <= c[r + 1]) continue; const e = (v - Math.max(Math.min(c[r - 2], c[r - 3]), Math.min(c[r + 2], c[r + 3]))) / 255 / steps; if (e > 0.25) t += e * e; } best = Math.max(best, t);
    }
    return best;
  }
  function merit(g, x, y) {                                            // how well rings and spokes agree with this centre
    const c = cover(g, x, y, 120, g.soft); let best = 0; c.wide.forEach((q, i) => { const p = peaks(q, 0.3); if (!p.length) return; let t = 0; for (const [, e] of p) t += e ** 3; const R = p.reduce((a, b) => b[1] > 0.6 ? b : a)[0]; const sp = spokes(g, x, y, R, [i ? -1 : 1]).map(q => q[2]).sort((a, b) => b - a).slice(0, 5); for (const e of sp) t += 0.5 * e * e; best = Math.max(best, t); }); return best;
  }
  // walk uphill in smaller and smaller steps
  const climb = (x, y, test, sizes, tries) => { let s = test(x, y); for (const d of sizes) for (let go = true, k = 0; go && k < tries; k++) { go = false; for (const [a, b] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]]) { const t = test(x + a, y + b); if (t > s * 1.002 + 1e-6) { s = t; x += a; y += b; go = true; } } } return [x, y, s]; };
  function centre(g, close) {                                          // close: [x, y, room] looks only round there
    const vote = close ? null : votes(g), f = Math.max(1, Math.round(Math.max(g.w, g.h) / 230)), L = shrink(g, f), M = shrink(g, Math.max(1, Math.round(f / 2.4))), list = [], far = (x, y) => close && Math.hypot(x - close[0], y - close[1]) > close[2];
    const [x0, y0, x1, y1] = close ? [close[0] - close[2], close[1] - close[2], close[0] + close[2], close[1] + close[2]].map(v => v / f) : [-L.w * 0.15, -L.h * 0.15, L.w * 1.15, L.h * 1.15];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { if (far(x * f, y * f)) continue; const v = vote ? vote(x * f, y * f) : 0; if (vote && v < 0.14) continue; const s = rough(L, x, y, 36); if (s > (vote ? 0.1 : 0)) list.push([x * f, y * f, s * (1 + 0.15 * v)]); }
    list.sort((a, b) => b[2] - a[2]); const top = []; for (const c of list) { if (top.length >= 7) break; if (top.every(t => Math.hypot(t[0] - c[0], t[1] - c[1]) > (vote ? 3.2 : 2) * f)) top.push(c); }
    let best = null; for (const [x0, y0] of top) { const [x1, y1] = climb(x0, y0, (x, y) => rough(M, x / M.f, y / M.f, 48), [1.5 * M.f, 0.7 * M.f], 6), c = climb(x1, y1, (x, y) => sharp(g, x, y, 40), [2.4, 1.2, 0.6], 6); if (far(c[0], c[1])) continue; const v = merit(g, c[0], c[1]); if (!best || v > best[3]) best = [...c, v]; }
    if (!best) return null; const [x, y, score] = climb(best[0], best[1], (x, y) => sharp(g, x, y, 120), [0.6, 0.3, 0.15], 4); return { x, y, score, merit: best[3] };
  }
  // the person pointed at the centre: take the spot close by that fits the rings best, if there is one
  function snap(g, x, y) { const c = centre(g, [x, y, 0.04 * Math.max(g.w, g.h)]); return c && c.merit > 1.03 * merit(g, x, y) ? { x: c.x, y: c.y } : { x, y }; }

  /* ---------- 3. rings, their spacing, and tilt ---------- */
  function circles(g, cx, cy) {
    const c = cover(g, cx, cy, 240, g.soft), found = c.wide.map(s => { const p = peaks(s, 0.22), top = Math.max(0, ...p.map(q => q[1])); return p.filter(q => q[1] > 0.27 * top); }), weight = found.map(p => p.reduce((s, q) => s + q[1], 0));
    const both = Math.min(...weight) > 0.55 * Math.max(...weight), side = weight[0] >= weight[1] * 0.55 ? 1 : -1, rs = found[side > 0 ? 0 : 1].map(p => p[0]);
    let gap = 0, score = 0; const top = rs.length ? rs[rs.length - 1] : 0;
    const tries = new Set(); for (const r of rs) for (let k = 1; k <= 14; k++) if (r / k > 11) tries.add(r / k);
    for (let d of tries) {
      let hit = 0, a = 0, b = 0; const seen = new Set(); for (const r of rs) { const k = Math.round(r / d); if (k && Math.abs(r - k * d) < 1.6 + 0.012 * r) { if (!seen.has(k)) hit++; seen.add(k); a += r * k; b += k * k; } }
      const want = Math.max(1, ...seen), s = hit - 0.55 * (want - hit) - 0.35 * (rs.length - hit); if (s > score + 0.01 || s > score - 0.01 && d > gap) { score = s; gap = b ? a / b : d; }
    }
    const R = rs.filter(r => gap && Math.abs(r / gap - Math.round(r / gap)) * gap < 1.6 + 0.012 * r); return { rs, gap, R: R.length ? R[R.length - 1] : top, side, both, outer: top };
  }
  /* How far the picture leans, in degrees clockwise. Spokes stand at round angles, the rounder the likelier, but they look the
   * same five or ten degrees on. What tells them apart: the angles printed round the outside, where half a graph ends, or that
   * both halves of a full graph are alike. A small lean is likelier than a large one. */
  const ROUND = new Map(); for (let a = 0; a <= 180; a += 5) ROUND.set(a, a % 90 ? a % 45 && a % 30 ? a % 15 ? a % 10 ? 0.25 : 0.5 : 0.6 : 0.8 : 1); for (let a = 22.5; a < 180; a += 45) ROUND.set(a, 0.6);
  function leaning(g, cx, cy, geo) {
    const R = geo.R, list = geo.spokes, off = [], tries = []; for (const n of g.numbers || (g.numbers = numbers(g))) { const dx = n.x - cx, dy = n.y - cy, d = Math.hypot(dx, dy); if (n.v % 5 || n.v > 360 || d < 0.99 * R || d > 1.36 * R + 2 * n.h) continue; const a = Math.atan2(dx, -dy) / RAD, t = [a - n.v, a + n.v, a - n.v + 360, a + n.v - 360].reduce((p, q) => Math.abs(q) < Math.abs(p) ? q : p); if (Math.abs(t) < 17) off.push(t); }
    let l = []; for (const t of off) { const q = off.filter(o => Math.abs(o - t) < 2); if (q.length > l.length) l = q; } const m = l.length ? l.reduce((a, b) => a + b) / l.length : 0, sure = l.length >= 3 && l.length >= 0.5 * off.length, odd = list.map(([s, a]) => Math.abs(s * a - 5 * Math.round(s * a / 5)));
    const about = sure ? m : !geo.both ? ends(g, cx, cy, geo) : !list.length || median(odd) > 0.8 ? halves(g, cx, cy, geo) : null;
    for (const [s, a] of list) for (const r of ROUND.keys()) if (Math.abs(a - r) < 17) tries.push(s * (a - r));
    const fits = t => list.map(([s, a, k]) => { let b = null; for (const [r, w] of ROUND) { const e = s * (a - r) - t; if (Math.abs(e) < 0.9 && (!b || w > b[1])) b = [e, w, k]; } return b; }).filter(Boolean);
    // the printed angles stand up to a few degrees off, so they only decide between spokes that fit about equally well
    let best = 0, bs = 0, f = []; const S = tries.map(t => { const q = fits(t); return [t, q, q.reduce((s, z) => s + z[1] * z[2], 0)]; }), top = Math.max(1e-9, ...S.map(z => z[2])), wide = sure ? 3 : 2; for (const [t, q, z] of S) { const v = (z / top + (about !== null ? 0.8 * Math.exp(-(((t - about) / wide) ** 2)) : 0)) * (1 - 0.035 * Math.abs(t)); if (v > bs + 1e-9 && (Math.abs(t) < 6 || about !== null && Math.abs(t - about) < 3)) { bs = v; best = t; f = q; } }
    const near = about !== null && Math.abs(best - about) < 1.7; if (f.length && (near || f.length >= 2 && f.length >= 0.6 * list.length || list.length < 3 && f[0][1] === 1 && f[0][2] > 0.55)) { const t = best + f.reduce((s, q) => s + q[0] * q[2], 0) / f.reduce((s, q) => s + q[2], 0); return list.length < 3 && Math.abs(t) < 1 ? 0 : t; }
    return about !== null && Math.abs(about) > (l.length > 5 ? 0.5 : 1.2) ? about : 0;
  }
  function ends(g, cx, cy, geo) {                                      // half a graph: the rings stop at the line between 0 and 180 degrees
    const rs = geo.rs.filter(r => r > 0.3 * geo.R), s = geo.side, p = new Map(), there = a => { if (!p.has(a)) { const u = Math.sin(a * RAD), v = -Math.cos(a * RAD); let t = 0; for (const r of rs) { let m = 0; for (let d = -2; d <= 2; d++) m = Math.max(m, at(g.soft, g, cx + u * (r + d), cy + v * (r + d))); t += m / 255; } p.set(a, t / rs.length); } return p.get(a); };
    if (!rs.length) return null; let best = null, bv = 0.42; for (let t = -16; t <= 16; t += 0.5) { let v = 0; for (let d = 1; d <= 12; d++) v += there(t + s * d) - there(t - s * d) + there(180 + t - s * d) - there(180 + t + s * d); v /= 24; if (v > bv) { bv = v; best = t; } } return best;
  }
  function halves(g, cx, cy, geo) {                                    // a full graph: turn it until left and right are each other's mirror image
    const [P, Q] = [1, -1].map(s => trace(crossings(g, cx, cy, geo, s, 0), [])), val = (l, a) => { const i = a * 2 - l.from; return i < 0 || i > l.r.length - 1 ? NaN : l.r[Math.round(i)]; }; if (P.length < 2 || Q.length < 2) return null;
    let best = null, bv = 1e9, mid = []; for (let t = -14; t <= 14; t += 0.5) { let sum = 0, n = 0; for (const p of P) { let b = 1e9; for (const q of Q) { let d = 0, c = 0; for (let a = 20; a <= 165; a += 3) { const x = val(p, a + t), y = val(q, a - t); if (x === x && y === y) { d += Math.min(12, Math.abs(x - y)); c++; } } if (c > 14) b = Math.min(b, d / c); } if (b < 1e9) { sum += b; n++; } } if (n < 2) continue; const v = sum / n; mid.push(v); if (v < bv) { bv = v; best = t; } }
    return best !== null && bv < 0.55 * median(mid) && Math.abs(best) < 14 ? best : null;
  }
  function spokes(g, cx, cy, R, sides) {
    const out = [], step = 0.25; for (const s of sides) { const c = new Float32Array(180 / step + 1); for (let i = 0; i < c.length; i++) { const a = i * step * RAD, ux = Math.sin(a) * s, uy = -Math.cos(a); let t = 0, n = 0; for (let r = 0.3 * R; r < 0.97 * R; r += 1.5) { t += at(g.soft, g, cx + ux * r, cy + uy * r) / 255; n++; } c[i] = t / n; }
      for (let i = 0; i < c.length; i++) { const l = c[i - 1] || 0, u = c[i + 1] || 0; if (c[i] < l || c[i] <= u) continue; const near = []; for (let k = -14; k <= 14; k++) if (Math.abs(k) > 4 && c[i + k] !== undefined) near.push(c[i + k]); if (c[i] - median(near) > 0.3) out.push([s, (i * step * c[i] + (i - 1) * step * l + (i + 1) * step * u) / (c[i] + l + u), c[i] - median(near)]); } }
    return out.filter(o => Number.isFinite(o[1]));
  }

  /* ---------- a photo taken at an angle ---------- */
  /* It turns the rings into ovals. Finds how the paper was turned away from the camera, by fitting evenly spaced rings to the
   * picture, and draws the picture again as seen from straight above. Returns null when the picture is straight already. */
  function straighten(img) {
    const g = img.ground || (img.ground = ground(img)), c = img.mid || (img.mid = centre(g)); if (!c || c.merit < 0.2) return null;
    const cx = c.x, cy = c.y, f = Math.max(1, Math.round(Math.max(g.w, g.h) / 520)), L = shrink(g, f); let best = null;
    // the rings, seen sharply and seen through half-closed eyes, where an oval still looks round
    for (const [q, z] of [[g, 1], [L, f]]) {
      const s = circles(q, cx / z, cy / z); if (!s.gap || s.gap * z < 14) continue; const gap = s.gap * z, n = Math.round(s.R / s.gap); if (n < 2 || best && Math.abs(best.gap / gap - 1) < 0.02 && best.n === n) continue;
      const m = fitRings(g, cx, cy, gap, n, s.both ? [1, -1] : [s.side]); if (m && (!best || m.after > best.after)) best = { ...m, gap, n };
    }
    let oval = !!best && best.after >= 0.5 && best.after >= best.before + 0.04 && best.moved >= 2.5 && best.moved < 0.1 * best.R, out = img;
    if (oval) { out = redraw(img, cx, cy, best.R, best.H, 0); out.ground = ground(out); const m = snap(out.ground, cx, cy); if (merit(out.ground, m.x, m.y) < 1.04 * c.merit) { oval = false; out = img; } }      // keep it only if the rings really got rounder
    // then the turn: a graph that leans is set upright, so its numbers can be read
    const G = out.ground || (out.ground = ground(out)), geo = circles(G, cx, cy), R = geo.R || Math.min(G.w, G.h) * 0.4, lean = (geo.R = R, geo.spokes = spokes(G, cx, cy, R, geo.both ? [1, -1] : [geo.side]), leaning(G, cx, cy, geo));
    const up = Math.abs(lean) > (oval ? 2 : 3.5); if (up) out = redraw(img, cx, cy, oval ? best.R : R, oval ? best.H : [1, 0, 0, 0, 1, 0, 0, 0], lean); if (out === img) return null;
    out.ground = ground(out); const m = snap(out.ground, cx, cy); out.mid = { ...m, merit: merit(out.ground, m.x, m.y) }; out.moved = oval ? best.moved : 0; out.lean = up ? lean : 0; return out;
  }
  function redraw(img, cx, cy, R, H, lean) {
    const { width: w, height: h, data: d } = img, o = new Uint8ClampedArray(w * h * 4), cs = Math.cos(lean * RAD), sn = Math.sin(lean * RAD);
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) {
      const p0 = (x - cx) / R, p1 = (y - cy) / R, u = cs * p0 - sn * p1, v = sn * p0 + cs * p1, k = H[6] * u + H[7] * v + 1, a = clamp(cx + R * (H[0] * u + H[1] * v + H[2]) / k, 0, w - 1.001), b = clamp(cy + R * (H[3] * u + H[4] * v + H[5]) / k, 0, h - 1.001), i = a | 0, j = b | 0, s = a - i, t = b - j, q = (j * w + i) * 4, r = q + w * 4;
      for (let e = 0; e < 3; e++) o[p + e] = (1 - t) * ((1 - s) * d[q + e] + s * d[q + 4 + e]) + t * ((1 - s) * d[r + e] + s * d[r + 4 + e]); o[p + 3] = 255;
    }
    return { width: w, height: h, data: o };
  }
  function fitRings(g, cx, cy, gap, n, sides) {
    const R = gap * n, H = [1, 0, 0, 0, 1, 0, 0, 0], spots = []; for (let k = 1; k <= n; k++) for (const s of sides) for (let a = 1.5; a < 180; a += 3) spots.push([s * Math.sin(a * RAD) * k / n, -Math.cos(a * RAD) * k / n]);
    const put = (u, v) => { const k = H[6] * u + H[7] * v + 1; return [cx + R * (H[0] * u + H[1] * v + H[2]) / k, cy + R * (H[3] * u + H[4] * v + H[5]) / k, k]; };
    const look = win => { const out = []; for (const [u, v] of spots) { const [x, y, k] = put(u, v); if (x < win || y < win || x > g.w - win - 2 || y > g.h - win - 2) continue; const [x2, y2] = put(u * 0.98, v * 0.98), l = Math.hypot(x - x2, y - y2) || 1, nx = (x - x2) / l, ny = (y - y2) / l; let b = 0, bt = 0; for (let t = -win; t <= win; t += 0.6) { const z = at(g.soft, g, x + nx * t, y + ny * t) / 255 * (1 - 0.45 * Math.abs(t) / win); if (z > b) { b = z; bt = t; } } if (b > 0.3) out.push([u, v, x, y, k, nx, ny, bt]); else out.push(null); } return out; };
    const share = l => { let a = 0, b = 0; for (const q of l) { b++; if (q && Math.abs(q[7]) < 1.3) a++; } return b ? a / b : 0; }, before = share(look(4));
    for (const [win, rounds] of [[Math.min(16, 0.34 * gap), 6], [Math.min(9, 0.3 * gap), 6], [5, 6], [3, 5]]) for (let go = 0; go < rounds; go++) {
      const l = look(win).filter(Boolean); if (l.length < 40) return null; const off = median(l.map(q => Math.abs(q[7]))), soft = Math.max(0.8, 2.2 * off), A = Array.from({ length: 8 }, () => new Float64Array(9));
      for (const [u, v, x, y, k, nx, ny, t] of l) { const px = (x - cx) / R, py = (y - cy) / R, J = [nx * u, nx * v, nx, ny * u, ny * v, ny, -(nx * px + ny * py) * u, -(nx * px + ny * py) * v].map(q => q * R / k), w = 1 / (1 + (t / soft) ** 2) ** 2; for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += w * J[i] * J[j]; A[i][8] += w * J[i] * t; } }
      let tr = 0; for (let i = 0; i < 8; i++) tr += A[i][i]; for (let i = 0; i < 8; i++) A[i][i] += tr * (i > 5 ? 2e-4 : 2e-5);
      for (let i = 0; i < 8; i++) { let p = i; for (let j = i + 1; j < 8; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-12) return null; for (let j = 0; j < 8; j++) if (j !== i) { const m = A[j][i] / A[i][i]; for (let e = i; e < 9; e++) A[j][e] -= m * A[i][e]; } }
      for (let i = 0; i < 8; i++) H[i] += A[i][8] / A[i][i]; if (Math.abs(H[6]) > 0.5 || Math.abs(H[7]) > 0.5 || H[0] < 0.6 || H[4] < 0.6 || H[0] > 1.6 || H[4] > 1.6) return null;
    }
    // how far the paper's rings lie from perfect circles about their middle
    let moved = 0; for (const [u, v] of spots) { const [x, y] = put(u, v), [a, b] = put(0, 0), s = (H[0] + H[4]) / 2; moved = Math.max(moved, Math.abs(Math.hypot(x - a, y - b) - R * s * Math.hypot(u, v))); }
    return { H, R, before, after: share(look(4)), moved };
  }

  /* ---------- 4. follow the lines ---------- */
  const ROWS = 361, unlike = (a, b) => { const c = clamp(a.u[0] * b.u[0] + a.u[1] * b.u[1] + a.u[2] * b.u[2], -1, 1); return Math.acos(c) / RAD / 17 + 1.5 * Math.max(0, Math.abs(Math.log2(a.k / b.k)) - 0.65); };

  function crossings(g, cx, cy, geo, side, tilt) {
    const R = geo.outer || geo.R, nr = Math.ceil(R * 1.035) + 2, rows = [], raw = [], sp = geo.spokes.filter(s => s[0] === side).map(s => s[1] - side * tilt), all = geo.rs.slice(); if (geo.gap) for (let q = geo.gap; q < geo.R + 1; q += geo.gap) if (!all.some(z => Math.abs(z - q) < 3)) all.push(q); const ringAt = r => all.some(q => Math.abs(q - r) < 2.1);
    for (let i = 0; i < ROWS; i++) { const a = (i / 2 * side + tilt) * RAD, ux = Math.sin(a), uy = -Math.cos(a), v = [0, 1, 2].map(() => new Float32Array(nr)), k = new Float32Array(nr); for (let r = 3; r < nr; r++) { const x = cx + ux * r, y = cy + uy * r; for (let c = 0; c < 3; c++) v[c][r] = at(g.A[c], g, x, y); k[r] = Math.max(Math.abs(v[0][r]), Math.abs(v[1][r]), Math.abs(v[2][r])); } raw.push([v, k]); }
    // what the grid looks like: judged ring by ring, because a speed line may run along one of them
    const looks = geo.rs.filter(q => q < nr - 3).map(q => { const l = []; for (const [v, k] of raw) { let b = Math.round(q); for (const t of [b - 1, b + 1]) if (k[t] > k[b]) b = t; if (k[b] > 12) l.push([k[b], v[0][b], v[1][b], v[2][b]]); } return l.length > 20 ? [0, 1, 2, 3].map(c => median(l.map(z => z[c]))) : null; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    const look = looks.length ? looks[(looks.length - 1) >> 1] : [0, 1, 1, 1], gk = look[0], gu = (u => { const l = Math.hypot(...u) || 1; return u.map(x => x / l); })(look.slice(1)), clear = (r, i) => !(ringAt(r) || sp.some(s => r * Math.abs(Math.sin((i / 2 - s) * RAD)) < 2));
    const lone = [], every = []; raw.forEach(([, k], i) => { for (let r = 8; r < nr - 2; r += 3) if (clear(r, i)) { every.push(k[r]); if (k[r] > 24) lone.push(k[r]); } }); lone.sort((a, b) => a - b); every.sort((a, b) => a - b);
    const strong = lone.length ? lone[Math.floor(lone.length * 0.93)] : 120, noise = every.length ? every[Math.floor(every.length * 0.72)] : 0, T = clamp(Math.max(0.15 * strong, 2.6 * noise + 5), 15, 60);
    raw.forEach(([v, k], i) => {
      const list = [], u = r => { const l = Math.hypot(v[0][r], v[1][r], v[2][r]) || 1; return [v[0][r] / l, v[1][r] / l, v[2][r] / l]; };
      const ok = r => { if (k[r] < T) return false; if (clear(r, i)) return true; const z = u(r), c = z[0] * gu[0] + z[1] * gu[1] + z[2] * gu[2]; return !(c > 0.93 && k[r] < 1.45 * gk + 14); };
      for (let r = Math.max(4, Math.round(0.035 * R)); r < nr - 1; r++) {
        if (!ok(r)) continue; let e = r; while (e + 1 < nr - 1 && ok(e + 1)) e++;
        // several lines can touch: cut the stretch where the ink dips or the colour changes
        const top = []; for (let q = r; q <= e; q++) if (k[q] >= (q > r ? k[q - 1] : 0) && k[q] >= (q < e ? k[q + 1] : 0)) { const z = { r: q, u: u(q), k: k[q] }, l = top[top.length - 1]; if (l) { let dip = 1e9, cut = q; for (let t = l.r; t <= q; t++) if (k[t] < dip) { dip = k[t]; cut = t; } const other = Math.acos(clamp(z.u[0] * l.u[0] + z.u[1] * l.u[1] + z.u[2] * l.u[2], -1, 1)) / RAD > 17; if (dip < 0.86 * Math.min(l.k, z.k) || other && q - l.r > 1) { l.e = cut; z.s = cut; top.push(z); } else if (z.k > l.k) { z.s = l.s; top[top.length - 1] = z; } } else { z.s = r; top.push(z); } }
        if (top.length) { top[top.length - 1].e = e; for (const z of top) { let a = 0, b = 0; for (let q = z.s; q <= z.e; q++) { const m = Math.max(0, k[q] - T * 0.5); a += m * q; b += m; } list.push({ r: b ? a / b : z.r, wide: z.e - z.s + 1, u: z.u, k: z.k, used: 0 }); } }
        r = e + 1;
      }
      rows.push(list);
    });
    return { rows, R, gu, gk, T, rings: all };
  }

  function follow(rows, i, c, slope, dir, id, tone) {                   // from one crossing, row by row, with a guess where the line will be next
    const out = []; let r = c.r, miss = 0; const look = { u: tone.u.slice(), k: tone.k };
    for (let j = i + dir; j >= 0 && j < ROWS; j += dir) {
      const guess = r + slope, tol = 2.3 + 0.55 * Math.abs(slope) + 0.3 * miss; let best = null, bc = 1e9;
      for (const q of rows[j]) { const d = Math.abs(q.r - guess); if (d > tol) continue; const t = unlike(q, look); if (t > 1.15) continue; const s = d + 2.5 * t; if (s < bc) { bc = s; best = q; } }
      if (best) { const s = (best.r - (miss ? r - slope * miss : r)) / (miss + 1); slope = clamp(slope + 0.28 * (s - slope), -14, 14); r = best.r; miss = 0; out.push([j, best]); best.used = best.used || id; for (let q = 0; q < 3; q++) look.u[q] += 0.06 * (best.u[q] - look.u[q]); look.k += 0.06 * (best.k - look.k); }
      else { r = guess; if (++miss > 17) break; }
    }
    return out;
  }

  const spread = a => { const s = Float64Array.from(a).sort(); return s[Math.floor(s.length * 0.94)] - s[Math.floor(s.length * 0.06)]; };
  function trace(X, clicks) {
    const { rows, R, gu, gk } = X, next = new Map(); for (const l of rows) for (const c of l) c.used = 0;
    // short sure pieces first: crossings that are each other's best match in neighbouring rows
    for (let i = 0; i + 1 < ROWS; i++) { const pick = (a, l) => { let b = null, bc = 5; for (const q of l) { const s = Math.abs(q.r - a.r) + 2.5 * unlike(a, q); if (s < bc) { bc = s; b = q; } } return b; }; for (const a of rows[i]) { const b = pick(a, rows[i + 1]); if (b && pick(b, rows[i]) === a) next.set(a, b); } }
    const heads = new Set(next.keys()); for (const b of next.values()) heads.delete(b);
    const pieces = []; rows.forEach((l, i) => { for (const a of l) if (heads.has(a)) { const p = [[i, a]]; let c = a, j = i; while (next.has(c)) { c = next.get(c); p.push([++j, c]); } if (p.length > 6) pieces.push(p); } }); pieces.sort((a, b) => b.length - a.length);
    const lines = []; let id = 0;
    const grow = p => {
      id++; const tone = { u: [0, 1, 2].map(c => median(p.map(q => q[1].u[c]))), k: median(p.map(q => q[1].k)) }, fit = q => { let a = 0, b = 0, c = 0, d = 0; const n = q.length; if (n < 3) return 0; for (const [i, z] of q) { a += i; b += z.r; c += i * i; d += i * z.r; } return (n * d - a * b) / (n * c - a * a); };
      const up = follow(rows, p[0][0], p[0][1], -fit(p.slice(0, 9)), -1, id, tone), down = follow(rows, p[p.length - 1][0], p[p.length - 1][1], fit(p.slice(-9)), 1, id, tone); for (const q of p) q[1].used = q[1].used || id;
      const all = [...up.reverse(), ...p, ...down], rs = all.map(q => q[1].r), span = all[all.length - 1][0] - all[0][0];
      return { all, tone, span, id, flat: spread(rs) };
    };
    for (const p of pieces) { if (p.filter(q => q[1].used).length > 0.35 * p.length) continue; const l = grow(p); if (l.span >= 24 && l.all.length > 0.3 * l.span) lines.push(l); }
    for (const [i, r] of clicks || []) { let b = null, bd = 9, bi = 0; for (let j = Math.max(0, i - 3); j <= Math.min(ROWS - 1, i + 3); j++) for (const q of rows[j]) { const d = Math.abs(q.r - r) + Math.abs(j - i); if (d < bd) { bd = d; b = q; bi = j; } } if (!b || lines.some(l => l.id === b.used)) continue; const l = grow([[bi, b]]); if (l.span >= 30) { l.asked = true; lines.push(l); } }
    const like = (l, u) => l.tone.u[0] * u[0] + l.tone.u[1] * u[1] + l.tone.u[2] * u[2];
    // join pieces of one line that a corner or a crossing broke apart
    const ends = l => { const a = l.all, n = a.length, m = Math.min(7, n - 1); return { a: a[0][0], ra: a[0][1].r, sa: (a[m][1].r - a[0][1].r) / (a[m][0] - a[0][0]), b: a[n - 1][0], rb: a[n - 1][1].r, sb: (a[n - 1][1].r - a[n - 1 - m][1].r) / (a[n - 1][0] - a[n - 1 - m][0]) }; };
    for (let go = true; go;) {
      go = false; let best = null; for (const p of lines) for (const q of lines) { if (p === q) continue; const e = ends(p), f = ends(q), g = f.a - e.b; if (g < -8 || g > 22 || q.span < 12 || unlike(p.tone, q.tone) > 1) continue; const d = Math.min(Math.abs(e.rb + e.sb * g / 2 - f.ra + f.sa * g / 2), Math.abs(e.rb - f.ra)), room = 2.5 + 0.55 * Math.max(3, g); if (d < room && (!best || d / room < best.s)) best = { p, q, s: d / room }; }
      if (best) { const { p, q } = best, end = p.all[p.all.length - 1][0]; p.all = p.all.concat(q.all.filter(z => z[0] > end)); p.span = p.all[p.all.length - 1][0] - p.all[0][0]; p.flat = spread(p.all.map(z => z[1].r)); lines.splice(lines.indexOf(q), 1); go = true; }
    }
    // pieces of the grid are not speed lines: they keep to the rings, or lie on the outer circle
    const good = lines.filter(l => { if (l.asked) return true; if (l.span < 76) return false; const m = median(l.all.map(q => q[1].r)), on = l.all.filter(q => X.rings.some(r => Math.abs(r - q[1].r) < 2.2)).length / l.all.length; return m > 0.07 * R && !(l.flat < 0.012 * R + 2 && (like(l, gu) > 0.93 || Math.abs(m - R) < 0.02 * R)) && !(on > 0.6 && like(l, gu) > 0.93 && l.tone.k < 1.9 * gk + 24); });
    // one reading per half degree, gaps filled, bumps smoothed
    for (const l of good) {
      const a = l.all[0][0], b = l.all[l.all.length - 1][0], v = new Float64Array(b - a + 1).fill(NaN); for (const [i, q] of l.all) v[i - a] = q.r; let p = 0; for (let i = 1; i < v.length; i++) if (!Number.isNaN(v[i])) { for (let k = p + 1; k < i; k++) v[k] = v[p] + (v[i] - v[p]) * (k - p) / (i - p); p = i; }
      l.from = a; l.to = b; l.r = v.map((_, i) => { const lo = Math.max(0, i - 5), hi = Math.min(v.length - 1, i + 5), m = Math.min(i - lo, hi - i); if (m < 2) return v[i]; let s = 0, n = 0; const near = median(v.subarray(i - m, i + m + 1)); for (let k = i - m; k <= i + m; k++) if (Math.abs(v[k] - near) < 6 + 0.02 * R) { s += v[k]; n++; } return n ? s / n : v[i]; });
    }
    good.sort((a, b) => b.all.length - a.all.length); const keep = [];
    for (const l of good) { const twin = keep.some(k => { const a = Math.max(k.from, l.from), b = Math.min(k.to, l.to); if (b - a < 0.55 * (l.to - l.from)) return false; let s = 0; for (let i = a; i <= b; i++) s += Math.abs(k.r[i - k.from] - l.r[i - l.from]) < 1.6 ? 1 : 0; return s > 0.6 * (b - a); }); if (!twin) keep.push(l); }
    // innermost line first
    const mean = (l, a, b) => { let s = 0, n = 0; for (let i = Math.max(a, l.from); i <= Math.min(b, l.to); i++) { s += l.r[i - l.from]; n++; } return n ? s / n : NaN; };
    keep.sort((p, q) => { const a = Math.max(p.from, q.from), b = Math.min(p.to, q.to); return b > a ? mean(p, a, b) - mean(q, a, b) : mean(p, 0, 360) - mean(q, 0, 360); });
    return keep;
  }

  /* ---------- 5. numbers ---------- */
  let net = null; const load = () => { if (net) return net; const D = digits(), un = s => { const b = typeof atob === 'function' ? Uint8Array.from(atob(s), c => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, 'base64')); return new Int8Array(b.buffer, b.byteOffset, b.length); }; return net = { ...D, W1: un(D.W1), W2: un(D.W2) }; };
  function digit(a, w, h) {                                            // a: ink of one character, 0 to 1. Returns [digit or 10, certainty]
    const D = load(), W = Math.min(D.w, Math.max(2, w * D.h / h)), x0 = (D.w - W) / 2, q = new Float32Array(D.w * D.h), P = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x];
    for (let i = 0; i < D.h; i++) for (let j = 0; j < D.w; j++) { let s = 0; for (const u of [1 / 6, 0.5, 5 / 6]) for (const v of [1 / 6, 0.5, 5 / 6]) { const y = (i + u) / D.h * h - 0.5, x = (j + v - x0) / W * w - 0.5; if (x <= -0.5 || x >= w - 0.5) continue; const yi = Math.floor(y), xi = Math.floor(x), fy = y - yi, fx = x - xi; s += (1 - fy) * ((1 - fx) * P(xi, yi) + fx * P(xi + 1, yi)) + fy * ((1 - fx) * P(xi, yi + 1) + fx * P(xi + 1, yi + 1)); } q[i * D.w + j] = s / 9; }
    const H = new Float32Array(D.n), z = new Float32Array(11); for (let k = 0; k < D.n; k++) { let s = 0; const o = k * q.length; for (let i = 0; i < q.length; i++) if (q[i]) s += q[i] * D.W1[o + i]; H[k] = Math.max(0, s * D.s1 + D.b1[k]); }
    let m = -1e9, b = 0; for (let k = 0; k < 11; k++) { let s = 0; const o = k * D.n; for (let i = 0; i < D.n; i++) s += H[i] * D.W2[o + i]; z[k] = s * D.s2 + D.b2[k]; if (z[k] > m) { m = z[k]; b = k; } } let t = 0; for (const v of z) t += Math.exp(v - m); return [b, 1 / t];
  }
  function numbers(g) {
    const { w, h, ink, A } = g, out = [];
    for (const T of [150, 95, 55]) {
      const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), chars = [];
      for (let p = 0; p < w * h; p++) {
        if (seen[p] || ink[p] < T) continue; let n = 0, k = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; stack[n++] = p; seen[p] = 1;
        while (n) { const q = stack[--n], x = q % w, y = q / w | 0; k++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { const z = j * w + i; if (!seen[z] && ink[z] >= T) { seen[z] = 1; stack[n++] = z; } } }
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1; if (ch < 6 || ch > 70 || cw > 1.25 * ch || k < 0.1 * cw * ch) continue;
        const a = new Float32Array(cw * ch); let m = 1; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const v = ink[(y + y0) * w + x + x0]; a[y * cw + x] = v; if (v > m) m = v; } let u = [0, 0, 0], s = 0; for (let i = 0; i < a.length; i++) { if (a[i] > 0.7 * m) { const q = ((i / cw | 0) + y0) * w + i % cw + x0; for (let c = 0; c < 3; c++) u[c] += A[c][q]; s++; } a[i] /= m; }
        const l = Math.hypot(...u) || 1, [d, sure] = digit(a, cw, ch); chars.push({ x0, x1, y0, y1, h: ch, d, sure, u: u.map(v => v / l), k: m });
      }
      chars.sort((a, b) => a.x0 - b.x0); const used = new Set();
      for (const c of chars) {
        if (used.has(c) || c.d > 9) continue; const word = [c]; used.add(c); const mate = (z, right) => chars.find(q => q !== z && !used.has(q) && Math.abs((q.y0 + q.y1) - (z.y0 + z.y1)) < 0.3 * z.h && q.h > 0.6 * z.h && q.h < 1.6 * z.h && (right ? q.x0 - z.x1 : z.x0 - q.x1) > -0.12 * z.h && (right ? q.x0 - z.x1 : z.x0 - q.x1) < (q.d === 1 || z.d === 1 ? 0.48 : 0.36) * z.h);
        if (chars.some(q => q !== c && q.d === 10 && Math.abs((q.y1) - (c.y1)) < 0.25 * c.h && q.h > 0.5 * c.h && c.x0 - q.x1 > -0.1 * c.h && c.x0 - q.x1 < 0.22 * c.h)) continue;     // tail of a word
        for (let z = c; ;) { const q = mate(z, true); if (!q || q.d > 9 || Math.abs(q.h - z.h) > 0.28 * z.h) break; used.add(q); word.push(q); z = q; } if (word.length > 3) continue;
        const sure = Math.min(...word.map(q => q.sure)); if (sure < 0.55) continue;
        const b = word[word.length - 1]; out.push({ v: +word.map(q => q.d).join(''), x0: c.x0, x1: b.x1, y0: Math.min(...word.map(q => q.y0)), y1: Math.max(...word.map(q => q.y1)), x: (c.x0 + b.x1) / 2, y: (c.y0 + c.y1) / 2, h: Math.max(...word.map(q => q.h)), n: word.length, u: c.u, k: c.k, sure });
      }
    }
    // the same number can turn up at several ink levels: keep the longest, then the surest
    out.sort((a, b) => b.n - a.n || b.sure - a.sure); const keep = []; for (const n of out) if (!keep.some(k => n.x0 < k.x1 + 1 && n.x1 > k.x0 - 1 && n.y0 < k.y1 && n.y1 > k.y0)) keep.push(n); return keep;
  }

  // speed per pixel, from the numbers printed along the rings: they grow evenly with distance, give or take a fixed step beside the ring
  function scale(nums, cx, cy, gap, R, tilt) {
    const cs = Math.cos(tilt * RAD), sn = Math.sin(tilt * RAD);
    const rows = []; for (const n of nums) {
      const p = n.x - cx, q = n.y - cy, dx = cs * p + sn * q, dy = cs * q - sn * p, d = Math.hypot(dx, dy), a = Math.abs(Math.atan2(dx, -dy) / RAD); n.role = d > 1.015 * R && d < 1.3 * R + 2 * n.h && (Math.abs(a - n.v) < 7 || Math.abs(360 - a - n.v) < 7) ? 'angle' : '';
      if (n.role || d > 1.12 * R + n.h) continue;
      if (Math.abs(dx) < 4.5 * n.h) rows.push([dy > 0 ? 'down' : 'up', Math.abs(dy), n]); if (Math.abs(dy) < 2.5 * n.h) rows.push([dx > 0 ? 'right' : 'left', Math.abs(dx), n]); if (Math.abs(dx) >= 2 * n.h && Math.abs(dy) >= 2 * n.h) rows.push([Math.atan2(dx, -dy) / RAD, d, n]);
    }
    let best = null; const same = (a, b) => typeof a === 'string' || typeof b === 'string' ? a === b : Math.abs(a - b) < 9, near = v => [0.5, 1, 2, 2.5, 3, 4, 5].reduce((a, b) => Math.abs(Math.log(b / v)) < Math.abs(Math.log(a / v)) ? b : a);
    for (const p of rows) for (const q of rows) {
      if (q[2].v <= p[2].v || q[1] <= p[1] + 4 || !same(p[0], q[0])) continue; const k = (q[2].v - p[2].v) / (q[1] - p[1]), off = p[1] - p[2].v / k; if (Math.abs(off) > Math.max(1.7 * p[2].h, 0.05 * R)) continue;
      const step = gap ? near(k * gap) : 0; if (gap && Math.abs(k * gap / step - 1) > 0.09) continue;
      const hit = rows.filter(z => same(z[0], p[0]) && same(z[0], q[0]) && Math.abs(z[1] - off - z[2].v / k) < 0.3 * z[2].h + 1.5), kinds = new Set(hit.map(z => z[2].v)).size, worth = kinds + 0.1 * hit.reduce((a, z) => a + z[2].sure, 0) - 0.02 * Math.abs(off) / p[2].h; if (kinds > (gap ? 1 : 2) && (!best || worth > best.worth)) best = { worth, kinds, hit, k, step };
    }
    if (!best) return null; for (const z of best.hit) z[2].role = 'ring';
    let a = 0, b = 0, c = 0, d = 0; const n = best.hit.length; for (const [, t, z] of best.hit) { a += t; b += z.v; c += t * t; d += t * z.v; } return { sure: best.kinds > 2 || best.kinds === 2 && !!gap, step: best.step, k: n * c - a * a > 1 ? (n * d - a * b) / (n * c - a * a) : best.k };
  }

  const USUAL = { 1: [10], 2: [8, 16], 3: [6, 12, 20], 4: [6, 10, 14, 20], 5: [6, 8, 10, 12, 16], 6: [6, 8, 10, 12, 16, 20], 7: [6, 8, 10, 12, 14, 16, 20], 8: [6, 8, 10, 12, 14, 16, 20, 24], 9: [4, 6, 8, 10, 12, 14, 16, 20, 24], 10: [4, 6, 8, 10, 12, 14, 16, 20, 25, 30] };
  const WINDS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18, 20, 22, 24, 25, 26, 28, 30, 35, 40, 45, 50, 60]);
  function winds(g, nums, lines, geo, cx, cy, side, tilt) {
    // small letters such as the s in "kts" can look like a 5: drop numbers that are clearly lower than another one beside them
    const n = lines.length, got = new Array(n).fill(0), free = nums.filter(q => !q.role && WINDS.has(q.v) && q.sure > 0.6 && !nums.some(z => z !== q && Math.abs(z.y1 - q.y1) < 0.3 * z.h && Math.abs(z.x - q.x) < 9 * z.h && q.h < 0.84 * z.h)), tone = l => ({ u: l.tone.u, k: l.tone.k }), who = u => { let b = -1, bd = 14; lines.forEach((l, i) => { const a = Math.acos(clamp(l.tone.u[0] * u[0] + l.tone.u[1] * u[1] + l.tone.u[2] * u[2], -1, 1)) / RAD; if (a < bd) { bd = a; b = i; } }); return b; };
    const grey = lines.filter(l => Math.min(...l.tone.u) > 0.5).length, single = u => lines.filter(l => Math.acos(clamp(l.tone.u[0] * u[0] + l.tone.u[1] * u[1] + l.tone.u[2] * u[2], -1, 1)) / RAD < 9).length === 1;
    const pairs = [];
    for (const q of free) {
      if (Math.min(...q.u) < 0.45 && single(q.u)) { pairs.push([who(q.u), q.v, 1]); continue; }                              // the number has the colour of its line
      // a piece of coloured line in the same row, to the left or right of the number
      for (const dir of [-1, 1]) { let run = 0, sum = [0, 0, 0], hit = -1, at = 0; for (let s = Math.round(0.3 * q.h); s < 12 * q.h && hit < 0; s++) { const x = Math.round(dir < 0 ? q.x0 - s : q.x1 + s); if (x < 1 || x >= g.w - 1) break; let b = -1, bk = 40; for (let y = Math.round(q.y - 0.45 * q.h); y <= q.y + 0.45 * q.h; y++) { const p = y * g.w + x; if (y > 0 && y < g.h && g.ink[p] > bk) { bk = g.ink[p]; b = p; } } const c = b < 0 ? null : [g.A[0][b], g.A[1][b], g.A[2][b]], l = c ? Math.hypot(...c) : 1; if (c && Math.min(...c) / l < 0.45) { run++; for (let k = 0; k < 3; k++) sum[k] += c[k] / l; } else { if (run > 0.9 * q.h) { const m = Math.hypot(...sum); const u = sum.map(v => v / m); if (single(u)) { hit = who(u); at = x; } } run = 0; sum = [0, 0, 0]; } } if (hit >= 0) { pairs.push([hit, q.v, 0.8, q, Math.abs((dir < 0 ? q.x0 : q.x1) - at)]); break; } }
    }
    // two numbers beside the same sample line: the nearer one is meant
    for (let i = pairs.length - 1; i >= 0; i--) if (pairs[i][3] && pairs.some(p => p !== pairs[i] && p[3] && p[0] === pairs[i][0] && Math.abs(p[3].y - pairs[i][3].y) < 0.6 * p[3].h && p[4] < pairs[i][4])) pairs.splice(i, 1);
    // numbers standing at the end of a line
    lines.forEach((l, i) => { for (const e of [l.to, l.from]) { const a = (e / 2 * side + tilt) * RAD, r = l.r[e - l.from], x = cx + Math.sin(a) * r, y = cy - Math.cos(a) * r; for (const q of free) if (Math.hypot(q.x - x, q.y - y) < 1.7 * q.h) { const rival = lines.some((k, j) => j !== i && e >= k.from && e <= k.to && Math.abs(k.r[e - k.from] - r) < 1.3 * q.h); if (!rival) pairs.push([i, q.v, 0.6]); } } });
    // wind speeds must rise from the inner to the outer line: keep the longest run that does
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const best = pairs.map(p => [p[2], -1]); let top = -1; pairs.forEach((p, i) => { for (let j = 0; j < i; j++) if (pairs[j][0] < p[0] && pairs[j][1] < p[1] && best[j][0] + p[2] > best[i][0]) best[i] = [best[j][0] + p[2], j]; if (top < 0 || best[i][0] > best[top][0]) top = i; }); for (let i = top; i >= 0; i = best[i][1]) got[pairs[i][0]] = pairs[i][1];
    // a list such as "6, 8, 10, 12 kn" with exactly as many numbers as there are lines
    if (got.filter(Boolean).length < n) { const rowsOf = new Map(); const legend = free.filter(q => { const dx = Math.abs(q.x - cx), dy = Math.abs(q.y - cy); return !(Math.hypot(dx, dy) < 1.03 * geo.R && (dx < 5 * q.h || dy < 2.5 * q.h)); }); for (const q of legend) { const k = [...rowsOf.keys()].find(y => Math.abs(y - q.y) < 0.4 * q.h); if (k === undefined) rowsOf.set(q.y, [q]); else rowsOf.get(k).push(q); } const col = legend.slice().sort((a, b) => a.y - b.y), lists = [...rowsOf.values()].map(r => r.sort((a, b) => a.x - b.x).map(q => q.v)); for (const q of col) { const c = col.filter(z => Math.abs(z.x1 - q.x1) < 0.7 * q.h || Math.abs(z.x0 - q.x0) < 0.7 * q.h).map(z => z.v); if (c.length > 2) lists.push(c); } search: for (const all of lists) for (let o = 0; n > 2 && o + n <= all.length; o++) { let l = all.slice(o, o + n); if (l[0] > l[n - 1]) l = l.reverse(); if (l.every((v, i) => !i || v > l[i - 1]) && got.every((v, i) => !v || v === l[i])) { l.forEach((v, i) => { got[i] = v; }); break search; } } }
    const count = got.filter(Boolean).length, known = count === n || count >= Math.max(3, 0.6 * n) ? count : 0, guess = USUAL[n] || Array.from({ length: n }, (_, i) => 4 + 2 * i);
    if (known && known < n) for (let i = 0; i < n; i++) if (!got[i]) { let a = i - 1, b = i + 1; while (a >= 0 && !got[a]) a--; while (b < n && !got[b]) b++; const lo = a >= 0 ? got[a] : Math.max(1, (b < n ? got[b] : 8) - 2 * (b - a)), hi = b < n ? got[b] : lo + 2 * (b - a) * (lo >= 16 ? 2 : 1); got[i] = -Math.round(lo + (hi - lo) * (i - a) / (b - a)); }
    const plain = n > 3 && got.every((v, i) => !i || Math.abs(v) - Math.abs(got[i - 1]) === 1);                 // 4, 5, 6, 7: more likely some other row of numbers
    return got.map((v, i) => known ? [Math.abs(v), v > 0 && !plain] : [guess[i], false]);
  }

  /* ---------- all together ---------- */
  const hex = (u, k, dark) => { const c = [0, 1, 2].map(i => clamp(Math.round((dark ? 30 : 255) - u[i] * k * 1.05), 0, 255)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); };
  function read(img, fix = {}) {
    const g = img.ground || (img.ground = ground(img)), c = fix.cx !== undefined ? (fix.free ? snap(g, fix.cx, fix.cy) : { x: fix.cx, y: fix.cy }) : img.mid || (img.mid = centre(g)), none = () => ({ problem: 'none', lines: [], cx: img.width * 0.35, cy: img.height / 2, side: 1, tilt: 0, ring: Math.min(img.height, img.width) * 0.38, speed: 10, sureSpeed: false, step: 2, found: 0, rings: [] }); if (!c || c.merit < 0.3) return none();
    const geo = circles(g, c.x, c.y); if (fix.ring && (!geo.rs.length || fix.ring > geo.outer * 1.05)) geo.outer = geo.R = fix.ring; if (!geo.R) geo.R = geo.outer = fix.ring || Math.min(img.height, img.width) * 0.4;
    geo.spokes = spokes(g, c.x, c.y, geo.R, geo.both ? [1, -1] : [geo.side]); const tilt = fix.tilt !== undefined ? fix.tilt : leaning(g, c.x, c.y, geo);
    const tryside = s => { const X = crossings(g, c.x, c.y, geo, s, tilt), clicks = (fix.add || []).map(([x, y]) => { const a = Math.atan2(x - c.x, c.y - y) / RAD - tilt; return [Math.round(a * s * 2), Math.hypot(x - c.x, y - c.y)]; }).filter(q => q[0] >= 0 && q[0] < ROWS); return { s, lines: trace(X, clicks) }; };
    let best; if (fix.side) best = tryside(fix.side); else { best = tryside(geo.side); if (geo.both || !best.lines.length) { const o = tryside(-geo.side), len = q => q.lines.reduce((t, l) => t + l.all.length, 0); if (len(o) > 1.25 * len(best)) best = o; } }
    if (c.merit < 0.8 && best.lines.length < 2 && !(fix.add || []).length) return none();
    const nums = g.numbers || (g.numbers = numbers(g)), sc = scale(nums, c.x, c.y, geo.gap, geo.R, tilt), k = geo.gap ? Math.round(geo.R / geo.gap) : 1, sure = !!(sc && sc.sure), step = sc && sc.step || (k >= 8 ? 1 : 2), full = sc && !sc.step ? Math.round(sc.k * geo.R * 2) / 2 : k > 2 || sc ? k * step : 10, w = winds(g, nums, best.lines, geo, c.x, c.y, best.s, tilt);
    const dark = median(best.lines.map(l => Math.max(...l.tone.u))) < 0.2;
    return { merit: c.merit, both: geo.both, cx: c.x, cy: c.y, side: best.s, tilt, rings: geo.rs, ring: fix.ring || (geo.gap ? k * geo.gap : geo.R), speed: fix.speed || (fix.ring ? +(full * fix.ring / geo.R).toFixed(1) : full), sureSpeed: sure, step, found: geo.rs.length,
      lines: best.lines.map((l, i) => ({ color: hex(l.tone.u, l.tone.k, dark), wind: w[i][0], sure: w[i][1], from: l.from / 2, to: l.to / 2, r: l.r })), problem: best.lines.length ? '' : 'lines' };
  }

  // spots along a line, in picture pixels
  const path = (q, l) => Array.from(l.r, (r, i) => { const a = ((l.from + i / 2) * q.side + q.tilt) * RAD; return [q.cx + Math.sin(a) * r, q.cy - Math.cos(a) * r]; });

  // two lines for one wind speed, such as jib and spinnaker, or two pieces of a broken line: the faster one counts at every angle
  function joined(lines) {
    const by = new Map(); for (const l of lines) if (by.has(l.wind)) by.get(l.wind).push(l); else by.set(l.wind, [l]);
    return [...by.values()].map(g => {
      if (g.length < 2) return g[0]; const from = Math.min(...g.map(l => l.from)), to = Math.max(...g.map(l => l.to)), r = new Float64Array(Math.round((to - from) * 2) + 1).fill(NaN);
      for (const l of g) l.r.forEach((v, i) => { const k = Math.round((l.from - from) * 2) + i; if (!(r[k] >= v)) r[k] = v; }); let p = 0; for (let i = 1; i < r.length; i++) if (!Number.isNaN(r[i])) { for (let k = p + 1; k < i; k++) r[k] = r[p] + (r[i] - r[p]) * (k - p) / (i - p); p = i; }
      return { ...g[0], from, to, r };
    });
  }
  /* The speed table: every 5 degrees from where the lines begin. Where a line is hidden under others at one end,
   * the missing piece keeps the shape of the nearest lines that can be seen there. */
  function table(q) {
    const L = joined(q.lines.filter(l => l.wind > 0)).sort((a, b) => a.wind - b.wind), kn = q.speed / q.ring, first = Math.min(...L.map(l => l.from)), twa = []; for (let a = Math.ceil(first / 5) * 5; a <= 180; a += 5) twa.push(a); if (twa[0] - first > 1.4) twa.unshift(Math.round(first));
    const seen = (l, a) => a >= l.from - 0.6 && a <= l.to + 0.6, val = (l, a) => { const i = (clamp(a, l.from, l.to) - l.from) * 2, j = Math.min(l.r.length - 2, Math.floor(i)); return l.r[j] + (l.r[j + 1] - l.r[j]) * Math.min(1, i - j); };
    const v = twa.map(a => L.map((l, n) => {
      if (seen(l, a)) return val(l, a) * kn; const edge = a < l.from ? l.from + 1 : l.to - 1, near = [];
      for (const dir of [-1, 1]) for (let k = n + dir; k >= 0 && k < L.length; k += dir) if (seen(L[k], a) && seen(L[k], edge)) { near.push([val(L[k], a) / val(L[k], edge), 1 / Math.abs(k - n)]); break; }
      if (near.length) return val(l, edge) * kn * near.reduce((s, z) => s + z[0] * z[1], 0) / near.reduce((s, z) => s + z[1], 0);
      return a < l.from ? Math.max(0, val(l, edge) * kn * (1 - (l.from - a) / 10)) : val(l, edge) * kn;
    }));
    return { tws: L.map(l => l.wind), twa, v };
  }
  return { read, path, table, numbers, ground, straighten };
})();
if (typeof module !== 'undefined') module.exports = GRAPH;
