/* Two small charts: trip length by start hour, and wind, current, sails and engine along the chosen route with the time scale under it. */
const CHARTS = (function () {
  'use strict';
  const FONT = '"Schibsted Grotesk", sans-serif', GREY = '#4A5057', LINE = '#DDE1E5', PICK = '#C2007B', TIDE = '#00688A', AGAINST = '#B3401F', SAFE = '#0B6B35';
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

  // The time axis. Nights in harbour are folded into a narrow strip, so that the hours under way get the room.
  const FOLD = 46;
  function axis(d, a, b) {
    const stays = d.stays || [], sea = d.t1 - d.t0 - stays.reduce((s, z) => s + z.to - z.from, 0), per = (b - a - FOLD * stays.length) / sea, parts = []; let t = d.t0, x = a;
    for (const z of stays) { parts.push([t, z.from, x, x + (z.from - t) * per]); x += (z.from - t) * per; parts.push([z.from, z.to, x, x + FOLD, z]); x += FOLD; t = z.to; } parts.push([t, d.t1, x, b]);
    const X = t => { const p = parts.find(q => t <= q[1]) || parts[parts.length - 1]; return p[2] + (t - p[0]) / (p[1] - p[0]) * (p[3] - p[2]); }, back = px => { const p = parts.find(q => px <= q[3]) || parts[parts.length - 1]; return Math.max(d.t0, Math.min(d.t1, p[0] + (px - p[2]) / (p[3] - p[2]) * (p[1] - p[0]))); };
    return { X, back, per, parts };
  }
  // the scale: black and white hours, like the border of a sea chart
  function scale(x, d, { X, per, parts }, y) {
    // the longer the trip, the fewer hours are named; on trips of many days only the days
    const every = per > 62 ? 1 : per > 31 ? 2 : per > 20 ? 3 : per > 6.6 ? 6 : per > 3.6 ? 12 : 24, days = Math.max(1, Math.ceil(46 / (per * 24))), bar = per > 2.2 ? 1 : per > 0.5 ? 6 : 24;
    for (const [a, b, p, q, stay] of parts) {
      x.fillStyle = '#fff'; x.fillRect(p, y, q - p, 9); if (stay) { text(x, d.day(b), (p + q) / 2, y + 20, { a: 'center', w: 700, c: '#000' }); continue; }
      for (let t = Math.floor(a); t < b; t++) { const u = Math.max(p, X(Math.max(a, t))), v = Math.min(q, X(Math.min(b, t + 1))), hr = +d.hhmm(t).slice(0, 2); if ((bar < 24 ? hr / bar | 0 : Math.round((t - hr) / 24)) % 2 === 0) { x.fillStyle = '#000'; x.fillRect(u, y, v - u + 0.3, 9); } if (t >= a && hr % every === 0 && (every < 24 || Math.round((t - hr) / 24) % days === 0) && X(t) < q - 4 && !(stay || parts.some(z => z[4] && X(t) > z[2] - 24 && X(t) < z[3] + 24))) text(x, hr === 0 ? d.day(t) : d.hhmm(t), X(t), y + 20, { a: 'center', w: hr === 0 ? 700 : 500, c: hr === 0 ? '#000' : GREY }); }
    }
    x.lineWidth = 1; x.strokeStyle = '#000'; for (const [, , p, q] of parts) x.strokeRect(Math.round(p) + 0.5, y + 0.5, Math.round(q - p) - 1, 8);
  }

  /* d: {log, power: [{on, off}], sails: [{t0, t1, reef, half}], stays: [{from, to, night: how many nights}], dark: [[from, to]], tide: [[hour, cm, high?]], t0, t1, limit, hhmm, day} time in hours */
  const SAIL = [['#0B6B35', '#fff', 'full sail'], ['#8FC4A3', '#000', 'first reef'], ['#D5E9DC', '#000', 'second reef']];
  function strip(canvas, d, time) {
    const [x, w, h] = fitCanvas(canvas), L = 30, R = 92, wt = 8, wh = 42, ct = 62, ch = 38, bt = 104, bh = 14, st = 122; x.clearRect(0, 0, w, h); if (d.slim) return bare(x, w, h, d, time, canvas);
    const ax = axis(d, L, w - R), { X, parts } = ax, sea = parts.filter(p => !p[4]); canvas.time = ax.back;
    const wm = Math.max(20, Math.ceil(Math.max(d.limit || 0, ...d.log.map(r => Math.max(r[4], r[13] || 0))) / 10) * 10), WY = v => wt + wh - v / wm * wh, cm = Math.max(0.5, Math.ceil(Math.max(...d.log.map(r => Math.abs(r[9]))) * 2) / 2), CY = v => ct + ch / 2 - v / cm * ch / 2;
    for (const [a, b] of d.dark || []) for (const [p, q] of sea) { const u = Math.max(a, p), v = Math.min(b, q); if (v > u) { x.fillStyle = '#DFE4EF'; x.fillRect(X(u), wt - 4, X(v) - X(u), ct + ch - wt + 4); } }
    for (const v of [0, wm / 2, wm]) { x.fillStyle = v ? '#CDD3D9' : '#9AA1A8'; x.fillRect(L, Math.round(WY(v)), w - L - R, 1); text(x, String(v), L - 5, WY(v), { a: 'right', size: 11 }); }
    // wind above the limit
    const path = (yf, base) => { x.beginPath(); x.moveTo(X(d.log[0][0]), base); for (const r of d.log) x.lineTo(X(r[0]), yf(r)); x.lineTo(X(d.log[d.log.length - 1][0]), base); x.closePath(); };
    if (d.limit) { x.save(); x.beginPath(); x.rect(L, wt - 2, w - L - R, WY(d.limit) - wt + 2); x.clip(); path(r => WY(r[4]), WY(0)); x.fillStyle = '#F0B348'; x.globalAlpha = 0.6; x.fill(); x.restore(); x.setLineDash([4, 3]); x.beginPath(); x.moveTo(L, WY(d.limit)); x.lineTo(w - R, WY(d.limit)); x.strokeStyle = '#8A5A00'; x.lineWidth = 1; x.stroke(); x.setLineDash([]); text(x, `Your ${d.limit} kn`, w - R + 6, WY(d.limit), { size: 11, c: '#6B4600' }); }
    for (const [k, c, l] of [[13, '#8B939A', 1.2], [4, '#2B3036', 2]]) { x.beginPath(); d.log.forEach((r, i) => { if (i) x.lineTo(X(r[0]), WY(r[k])); else x.moveTo(X(r[0]), WY(r[k])); }); x.strokeStyle = c; x.lineWidth = l; x.lineJoin = 'round'; x.stroke(); }
    // current: with the boat above the line, against it below
    for (const [sg, c] of [[1, TIDE], [-1, AGAINST]]) { x.save(); x.beginPath(); if (sg > 0) x.rect(L, ct - 2, w - L - R, ch / 2 + 2); else x.rect(L, ct + ch / 2, w - L - R, ch / 2 + 2); x.clip(); path(r => CY(r[9]), CY(0)); x.fillStyle = c; x.fill(); x.restore(); }
    x.fillStyle = '#5A6068'; x.fillRect(L, Math.round(CY(0)), w - L - R, 1); text(x, '+' + cm, L - 5, CY(cm) + 3, { a: 'right', size: 11 }); text(x, '−' + cm, L - 5, CY(-cm) - 3, { a: 'right', size: 11 });
    text(x, 'pushes you', w - R + 6, CY(cm / 2), { size: 11, c: TIDE, w: 600 }); text(x, 'holds you back', w - R + 6, CY(-cm / 2), { size: 11, c: AGAINST, w: 600 });
    // high and low water
    for (const [t, , high] of d.tide || []) if (sea.some(([a, b]) => t > a && t < b)) { const a = X(t), b = CY(0) + 0.5, q = high ? -7 : 7; x.beginPath(); x.moveTo(a, b + q); x.lineTo(a - 5, b); x.lineTo(a + 5, b); x.closePath(); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); x.fillStyle = '#000'; x.fill(); }
    // how much sail, and the engine
    const word = (s, a, b, c) => { x.font = `600 11px ${FONT}`; if (x.measureText(s).width < b - a - 6) text(x, s, (a + b) / 2, bt + bh / 2 + 0.5, { a: 'center', size: 11, w: 600, c }); };
    for (const z of d.sails || []) {
      const a = X(z.t0), b = X(z.t1), [c, ink, name] = SAIL[z.reef], half = z.half && z.reef < 2; x.fillStyle = c; x.fillRect(a, bt, b - a, bh);
      if (half) { x.save(); x.beginPath(); x.rect(a, bt, b - a, bh); x.clip(); x.beginPath(); for (let q = a - bh; q < b; q += 6) { x.moveTo(q, bt + bh); x.lineTo(q + bh, bt); } x.strokeStyle = '#fff'; x.lineWidth = 2; x.globalAlpha = z.reef ? 0.8 : 0.45; x.stroke(); x.restore(); } else word(name, a, b, ink);
      x.fillStyle = '#fff'; x.fillRect(a - 0.5, bt, 1, bh);
    }
    for (const q of d.power) { const a = X(q.on), b = Math.max(a + 2, X(q.off)); x.fillStyle = PICK; x.fillRect(a, bt, b - a, bh); word('engine', a, b, '#fff'); }
    if (d.power.length || (d.sails || []).length) text(x, (d.sails || []).length ? 'sails, engine' : 'engine on', w - R + 6, bt + bh / 2 + 0.5, { size: 11, c: d.power.length ? PICK : '#0B6B35', w: 600 });
    for (const [a, b, p, q, stay] of parts) if (stay) { x.fillStyle = '#fff'; x.fillRect(p, wt - 6, q - p, bt + bh - wt + 6); BOATS.harbour(x, (p + q) / 2, wt + 20, 9, '#2B3A66', stay.night); text(x, Math.round(b - a) + ' h', (p + q) / 2, ct + 27, { a: 'center', w: 700, c: '#000', size: 13 }); text(x, 'harbour', (p + q) / 2, bt + bh / 2 + 0.5, { a: 'center', size: 11, w: 600 }); }
    scale(x, d, ax, st);
    const px = X(time); x.fillStyle = '#fff'; x.fillRect(px - 2, wt - 6, 4, st - wt + 6); x.fillStyle = PICK; x.fillRect(px - 1, wt - 6, 2, st - wt + 8);
    x.beginPath(); x.moveTo(px, st - 1); x.lineTo(px - 7, st - 11); x.lineTo(px + 7, st - 11); x.closePath(); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); x.fill();
  }
  // only the scale, for when the map has the whole window
  function bare(x, w, h, d, time, canvas) {
    const y = Math.round(h / 2) - 10, ax = axis(d, 16, w - 16); canvas.time = ax.back; scale(x, d, ax, y); const px = ax.X(time); x.beginPath(); x.moveTo(px, y + 1); x.lineTo(px - 8, y - 11); x.lineTo(px + 8, y - 11); x.closePath(); x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke(); x.fillStyle = PICK; x.fill();
  }
  return { day, strip };
})();
