/* Draws the polar diagram: round with the boat in the middle, or half and large. Wind always blows from the top. */
const POLAR = (function () {
  'use strict';
  const RAD = Math.PI / 180, FONT = '"Schibsted Grotesk", sans-serif', GREY = '#4A5057', LINE = '#D9DEE2', PICK = '#C2007B';
  // one hue from light to dark: the darker the line, the stronger the wind
  const shade = f => { const a = [126, 190, 214], b = [0, 50, 74]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',')})`; };

  function speed(p, tws, twa) {
    const at = (xs, x) => { let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++; return i; }, w = Math.min(tws, p.tws[p.tws.length - 1]), j = at(p.tws, w), n = p.tws.length;
    const col = r => w <= p.tws[0] || n < 2 ? p.v[r][0] * (p.tws[0] ? Math.min(1, w / p.tws[0]) : 1) : p.v[r][j] + (p.v[r][j + 1] - p.v[r][j]) * (w - p.tws[j]) / (p.tws[j + 1] - p.tws[j]);
    if (twa < p.twa[0]) return col(0) * Math.max(0, 1 - (p.twa[0] - twa) / 8); if (twa >= p.twa[p.twa.length - 1]) return col(p.twa.length - 1);
    const i = at(p.twa, twa); return col(i) + (col(i + 1) - col(i)) * (twa - p.twa[i]) / (p.twa[i + 1] - p.twa[i]);
  }
  function fit(c) { const r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, r.width, r.height); return [x, r.width, r.height]; }
  function word(x, t, px, py, o = {}) { x.font = `${o.w || 500} ${o.size || 12}px ${FONT}`; x.textAlign = o.a || 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; if (o.halo !== false) { x.strokeStyle = '#fff'; x.lineWidth = 3.5; x.strokeText(t, px, py); } x.fillStyle = o.c || GREY; x.fillText(t, px, py); }

  function frame(x, cx, cy, R, top, step, half) {
    x.lineWidth = 1; x.strokeStyle = LINE; const from = half ? -90 : 0, to = half ? 90 : 360;
    for (let v = step; v <= top + 1e-6; v += step) { x.beginPath(); x.arc(cx, cy, v / top * R, from * RAD, to * RAD); x.strokeStyle = v > top - 1e-6 ? '#000' : LINE; x.stroke(); }
    x.strokeStyle = LINE; for (let a = 0; a <= 180; a += 30) for (const s of half ? [1] : [1, -1]) { x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + s * Math.sin(a * RAD) * R, cy - Math.cos(a * RAD) * R); x.stroke(); }
  }
  function curve(x, p, k, tws, cx, cy, R, top, side) { x.beginPath(); let pen = false; for (let a = p.twa[0]; a <= 180; a += 2) { const r = speed(p, tws, a) * k / top * R, px = cx + side * Math.sin(a * RAD) * r, py = cy - Math.cos(a * RAD) * r; if (pen) x.lineTo(px, py); else x.moveTo(px, py); pen = true; } }
  const limits = (p, k) => { const m = Math.max(1, ...p.v.flat()) * k, step = m > 24 ? 5 : m > 5 ? 2 : 1; return [Math.ceil((m + 0.05) / step) * step, step]; };

  /* round: the boat in the middle, pointing where it sails, and a dot at its speed. live: {twa, side, tws, stw}, side 3 = under engine, when the polar does not count */
  function rose(canvas, p, percent, live) {
    if (canvas.clientWidth < 60) return; const [x, w, h] = fit(canvas), k = percent / 100, [top, step] = limits(p, k), R = Math.min(w / 2 - 6, h / 2 - 17), cx = w / 2, cy = h / 2 + 11, n = p.tws.length;
    // the part no boat can sail
    const no = p.twa[0]; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, R, (-90 - no) * RAD, (-90 + no) * RAD); x.closePath(); x.fillStyle = '#EEF1F3'; x.fill();
    frame(x, cx, cy, R, top, step, false); x.lineJoin = 'round';
    p.tws.forEach((t, i) => { x.strokeStyle = shade(n > 1 ? i / (n - 1) : 1); x.lineWidth = 1.5; for (const s of [1, -1]) { curve(x, p, k, t, cx, cy, R, top, s); x.stroke(); } });
    const power = live && live.side === 3; if (live && !power) for (const s of [1, -1]) { curve(x, p, k, live.tws, cx, cy, R, top, s); x.strokeStyle = '#fff'; x.lineWidth = 5; x.stroke(); curve(x, p, k, live.tws, cx, cy, R, top, s); x.strokeStyle = PICK; x.lineWidth = 2.5; x.stroke(); }
    for (let v = step * 2; v <= top + 1e-6; v += step * 2) word(x, v + (v + step * 2 > top + 1e-6 ? ' kn' : ''), cx + 5, cy + v / top * R - 8, { a: 'left', size: 11 });
    BOATS.wind(x, cx, cy, 0, R * 0.5, R + 12, '#1F2933'); if (live) word(x, Math.round(live.tws) + ' kn wind', cx + 12, cy - R - 8, { a: 'left', w: 700, c: '#1F2933', size: 13 });
    if (power) { BOATS.above(x, cx, cy, { heading: live.port ? live.twa : -live.twa, twa: live.twa, side: 3, size: Math.min(64, R * 0.5), color: PICK }); return; }
    if (!live) return; const a = (live.side ? -1 : 1) * live.twa, r = Math.min(1.02, live.stw / top) * R, px = cx + Math.sin(a * RAD) * r, py = cy - Math.cos(a * RAD) * r;
    x.beginPath(); x.moveTo(cx, cy); x.lineTo(px, py); x.strokeStyle = '#000'; x.lineWidth = 1.5; x.stroke(); BOATS.above(x, cx, cy, { heading: a, twa: live.twa, side: live.side, size: Math.min(64, R * 0.5), color: PICK });
    x.beginPath(); x.arc(px, py, 6.5, 0, 7); x.fillStyle = '#fff'; x.fill(); x.beginPath(); x.arc(px, py, 4.8, 0, 7); x.fillStyle = PICK; x.fill();
  }

  /* half and large, with every line named. hover: a wind angle, or null */
  function large(canvas, p, percent, hover) {
    if (canvas.clientWidth < 60) return; const [x, w, h] = fit(canvas), k = percent / 100, [top, step] = limits(p, k), R = Math.min(w - 74, (h - 44) / 2), cx = 34 + (w - 74 - R) / 2, cy = h / 2, n = p.tws.length;
    x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, R, -90 * RAD, (-90 + p.twa[0]) * RAD); x.closePath(); x.fillStyle = '#EEF1F3'; x.fill(); frame(x, cx, cy, R, top, step, true); x.lineJoin = 'round';
    for (let a = 0; a <= 180; a += 30) word(x, a + '°', cx + Math.sin(a * RAD) * (R + 17), cy - Math.cos(a * RAD) * (R + 13), { size: 13, a: a === 0 || a === 180 ? 'center' : 'left', halo: false });
    for (let v = step; v <= top + 1e-6; v += step) { word(x, String(v), cx - 6, cy - v / top * R, { a: 'right', halo: false }); word(x, String(v), cx - 6, cy + v / top * R, { a: 'right', halo: false }); }
    p.tws.forEach((t, i) => { curve(x, p, k, t, cx, cy, R, top, 1); x.strokeStyle = shade(n > 1 ? i / (n - 1) : 1); x.lineWidth = 2; x.stroke(); });
    // wind speeds along a slanting row, where the lines lie furthest apart
    let ba = 150, bs = 0; for (let a = 100; a <= 172; a += 4) { const v = p.tws.map(t => speed(p, t, a)), s = Math.min(...v.slice(1).map((q, i) => Math.abs(q - v[i])), 9); if (s > bs) { bs = s; ba = a; } }
    let last = -99; p.tws.forEach((t, i) => { const r = speed(p, t, ba) * k / top * R; if (Math.abs(r - last) < 13 && i < n - 1) return; last = r; word(x, String(t), cx + Math.sin(ba * RAD) * r, cy - Math.cos(ba * RAD) * r, { w: 700, c: shade(n > 1 ? i / (n - 1) : 1), size: 12.5 }); });
    if (hover !== null && hover !== undefined) { x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.sin(hover * RAD) * R, cy - Math.cos(hover * RAD) * R); x.strokeStyle = PICK; x.lineWidth = 1.5; x.stroke(); p.tws.forEach(t => { const r = speed(p, t, hover) * k / top * R; x.beginPath(); x.arc(cx + Math.sin(hover * RAD) * r, cy - Math.cos(hover * RAD) * r, 3.4, 0, 7); x.fillStyle = PICK; x.fill(); }); }
    canvas.angle = (px, py) => { const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy); if (dx < 0 || d > R + 12 || d < 12) return null; return Math.max(Math.round(p.twa[0]), Math.min(180, Math.round(Math.atan2(dx, -dy) / RAD))); };
  }

  const csv = p => ['TWA/TWS;' + p.tws.join(';'), ...p.twa.map((a, i) => a + ';' + p.v[i].map(v => v.toFixed(2)).join(';'))].join('\r\n') + '\r\n';
  return { rose, large, speed, csv, shade };
})();
