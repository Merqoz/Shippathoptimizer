/* A small chart: trip length by start hour. */
const CHARTS = (function () {
  'use strict';
  const FONT = '"Schibsted Grotesk", sans-serif', GREY = '#4A5057', LINE = '#DDE1E5', PICK = '#C2007B', SAFE = '#0B6B35';
  function fitCanvas(c) {
    const r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
    const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return [x, r.width, r.height];
  }
  function text(x, s, px, py, o = {}) { x.font = `${o.w || 500} ${o.size || 12}px ${FONT}`; x.fillStyle = o.c || GREY; x.textAlign = o.a || 'left'; x.textBaseline = o.b || 'middle'; if (o.halo) { x.strokeStyle = '#fff'; x.lineWidth = 4; x.lineJoin = 'round'; x.strokeText(s, px, py); } x.fillText(s, px, py); }

  /* d: {starts:[h], results:[{hours, overHours, sure: {low, allow}}|null], best, worst, safe, chosen, dark: [[from, to]], hhmm(h)} */
  function day(canvas, d, hover) {
    const [x, w, h] = fitCanvas(canvas), L = 34, R = 12, T = 26, B = 22, X = t => L + (t - d.starts[0]) / 24 * (w - L - R);
    x.clearRect(0, 0, w, h); for (const [a, b] of d.dark || []) { const u = Math.max(a, d.starts[0]), z = Math.min(b, d.starts[0] + 24); if (z > u) { x.fillStyle = '#E6EAF3'; x.fillRect(X(u), T - 10, X(z) - X(u), h - T - B + 10); } }
    const v = d.results.filter(Boolean).flatMap(r => r.sure ? [r.hours, r.sure.low, r.sure.allow] : [r.hours]); let lo = 0, hi = 1;
    if (v.length) { const a = Math.min(...v), b = Math.max(...v); lo = Math.max(0, Math.floor((a - 0.25 - 0.34 * (b - a)) * 2) / 2); hi = Math.ceil((b + 0.15) * 2) / 2; }      // room for the word "Best" below the lowest dot
    if (hi - lo < 1) hi = lo + 1; const Y = q => T + (hi - q) / (hi - lo) * (h - T - B), step = hi - lo > 60 ? 20 : hi - lo > 26 ? 10 : hi - lo > 12 ? 5 : hi - lo > 5 ? 2 : hi - lo > 1.6 ? 1 : 0.5;
    if (v.length) for (let q = Math.ceil(lo / step) * step; q <= hi + 1e-9; q += step) { x.fillStyle = LINE; x.fillRect(L, Math.round(Y(q)), w - L - R, 1); text(x, q % 1 ? '' : q + ' h', L - 6, Y(q), { a: 'right' }); }
    for (let t = Math.ceil(d.starts[0]); t <= d.starts[0] + 24; t++) { const hr = +d.hhmm(t).slice(0, 2); if (hr % 6 === 0) { x.fillStyle = '#9AA1A8'; x.fillRect(X(t), h - B, 1, 4); text(x, d.hhmm(t), X(t), h - 9, { a: X(t) > w - 30 ? 'right' : X(t) < L + 12 ? 'left' : 'center' }); } }
    x.fillStyle = '#9AA1A8'; x.fillRect(L, h - B, w - L - R, 1);
    if (d.chosen != null) { x.fillStyle = PICK; x.fillRect(X(d.chosen) - 0.75, T - 4, 1.5, h - T - B + 4); }
    // where 8 of 10 versions of the forecast end up
    for (let i = 0; i < d.results.length; i++) { const run = []; while (i < d.results.length && d.results[i] && d.results[i].sure) run.push(i++); if (run.length > 1) { x.beginPath(); run.forEach(k => x.lineTo(X(d.starts[k]), Y(d.results[k].sure.allow))); run.reverse().forEach(k => x.lineTo(X(d.starts[k]), Y(d.results[k].sure.low))); x.closePath(); x.fillStyle = '#D9E0E6'; x.fill(); } }
    x.beginPath(); let pen = false; d.results.forEach((r, i) => { if (!r) { pen = false; return; } const px = X(d.starts[i]), py = Y(r.hours); if (pen) x.lineTo(px, py); else x.moveTo(px, py); pen = true; });
    x.strokeStyle = '#2B3036'; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
    d.results.forEach((r, i) => { if (!r) return; const big = i === d.best || i === d.worst || i === d.safe || i === hover, px = X(d.starts[i]), py = Y(r.hours); x.beginPath(); x.arc(px, py, big ? 5.5 : 3, 0, 7); x.fillStyle = i === d.best ? PICK : i === d.safe ? SAFE : r.overHours > 0.5 && !big ? '#fff' : '#2B3036'; x.fill(); x.lineWidth = big ? 2 : 1.5; x.strokeStyle = big ? '#fff' : '#2B3036'; x.stroke(); });
    const beside = d.safe >= 0 && d.best >= 0 && Math.abs(X(d.starts[d.safe]) - X(d.starts[d.best])) < 110;
    for (const [i, word, up, c] of [[d.worst === d.safe ? -1 : d.worst, 'Slowest', true, '#000'], [d.safe === d.best ? -1 : d.safe, 'Safest', beside || d.safe === d.worst, SAFE], [d.best, 'Quickest', false, PICK]]) if (i >= 0 && d.results[i]) {
      const px = Math.max(L + 46, Math.min(w - 48, X(d.starts[i]))), here = d.results.filter((r, k) => r && Math.abs(X(d.starts[k]) - px) < 50), py = up ? Y(Math.max(...here.map(r => Math.max(r.hours, r.sure ? r.sure.allow : 0)))) - 13 : Y(Math.min(...here.map(r => Math.min(r.hours, r.sure ? r.sure.low : 99)))) + 14;      // clear of the line and the band
      text(x, `${word} ${d.hhmm(d.starts[i])}`, px, Math.max(8, Math.min(h - B - 8, py)), { a: 'center', w: 700, c, size: 13, halo: true });
    }
    canvas.hit = px => { let b = -1, bd = 1e9; d.starts.forEach((t, i) => { const q = Math.abs(X(t) - px); if (d.results[i] && q < bd) { bd = q; b = i; } }); return [b, b < 0 ? 0 : X(d.starts[b]), b < 0 ? 0 : Y(d.results[b].hours)]; };
  }

  return { day };
})();
