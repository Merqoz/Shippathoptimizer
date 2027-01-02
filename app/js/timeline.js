/* The timeline under the map: days and hours, and under them the wind, the gusts, the waves and the current where the boat is, in the colours of the map,
 * with the sails and the engine below. For a motor ship: what the wind does to her speed, and which oil she burns. The hand that shows the time lies on top of it, so that this picture only changes with the trip. */
const TIMELINE = (function () {
  'use strict';
  const FONT = '"Schibsted Grotesk", sans-serif', GREY = '#4A5057', FOLD = 52, STEPS = [0.25, 0.5, 1, 2, 3, 6, 12, 24];
  const SAIL = [['#0B6B35', '#fff', 'full sail'], ['#8FC4A3', '#000', 'first reef'], ['#D5E9DC', '#000', 'second reef']], ENGINE = '#8A5A00', WITH = [0, 104, 138], AGAINST = [179, 64, 31];
  const HIGH = { arrow: 17, wind: 18, gust: 16, wave: 16, current: 16, gain: 16, tide: 12, sail: 14, oil: 14 }, NAMES = { wind: ['Wind', 'kn'], gust: ['Gusts', 'kn'], wave: ['Waves', 'm'], current: ['Current', 'kn'], gain: ['Push', 'kn', 'Wind push'], sail: ['Sails', ''], oil: ['Oil', ''] }, OIL = { heavy: ['#2B2521', '#fff', 'heavy oil'], gas: ['#EFC877', '#000', 'gas oil'] };
  const push = v => { const t = Math.min(1, Math.abs(v) / 1.6) ** 0.75 * 0.9, c = v > 0 ? WITH : AGAINST; return `rgb(${c.map(q => Math.round(255 + (q - 255) * t)).join()})`; };

  // The time axis from d.a to d.b. Long stays in harbour are folded into a narrow strip, so that the hours under way get the room.
  function axis(d, a, b) {
    const stays = (d.folds || []).filter(z => z.to - z.from > 3 && z.from >= d.a && z.to <= d.b), sea = d.b - d.a - stays.reduce((s, z) => s + z.to - z.from, 0), per = Math.max(0.01, (b - a - FOLD * stays.length) / Math.max(0.05, sea)), parts = []; let t = d.a, x = a;
    for (const z of stays) { parts.push([t, z.from, x, x + (z.from - t) * per]); x += (z.from - t) * per; parts.push([z.from, z.to, x, x + FOLD, z]); x += FOLD; t = z.to; } parts.push([t, d.b, x, b]);
    const X = t => { const p = parts.find(q => t <= q[1]) || parts[parts.length - 1]; return p[2] + (t - p[0]) / Math.max(1e-9, p[1] - p[0]) * (p[3] - p[2]); }, back = px => { const p = parts.find(q => px <= q[3]) || parts[parts.length - 1]; return Math.max(d.a, Math.min(d.b, p[0] + (px - p[2]) / Math.max(1e-9, p[3] - p[2]) * (p[1] - p[0]))); };
    return { X, back, per, parts };
  }

  // which rows there is room for, and how high they are together
  const rowsFor = d => ['arrow', 'wind', 'gust', 'wave', 'current', 'gain', 'tide', 'sail', 'oil'].filter(k => k === 'arrow' || k === 'wind' ? true : d.slim ? false : k === 'gain' ? !!d.ship : k === 'oil' ? (d.oil || []).length > 0 : k === 'sail' ? (d.sails || []).length + (d.power || []).length > 0 : k === 'tide' ? (d.tide || []).length > 0 : d.has.includes(k) && !(d.low && (k === 'gust' || k === 'wave')));
  const TOP = 43, height = d => TOP + rowsFor(d).reduce((s, k) => s + HIGH[k] + 1, 0);

  /* d: { a, b: first and last hour, at(t): { wind, from, gust, wave, current, push, gain: knots that the wind gives a ship, out: not under way } or null, has: which of gust, wave and current are known,
   *      until: the end of the forecast, note: words instead of figures, start, end: of the trip, all: the whole forecast and not just the trip, color: of the route, ship: a motor ship, oil: [{ t0, t1, kind }], power, sails, stays, folds, stops: [{ t }], dark, tide, limit: { wind, gust, wave }, now, clock(t), hhmm(t), date(t): from long to short, slim, low, blank: only the note } */
  function draw(canvas, d) {
    const r = canvas.getBoundingClientRect(), D = Math.min(2, window.devicePixelRatio || 1), w = r.width, h = r.height; canvas.width = Math.round(w * D); canvas.height = Math.round(h * D); const x = canvas.getContext('2d'); x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, w, h); if (w < 60) return null;
    const narrow = w < 560, L = narrow ? 50 : d.ship && !d.slim ? 84 : 66, R = narrow ? 8 : 14, ax = axis(d, L, w - R), { X, back, per, parts } = ax, rows = rowsFor(d), y = {}; let at = TOP; for (const k of rows) { y[k] = at; at += HIGH[k] + 1; } const bottom = at - 1;
    const text = (s, px, py, o = {}) => { x.font = `${o.w || 500} ${o.size || 11.5}px ${FONT}`; x.fillStyle = o.c || GREY; x.textAlign = o.a || 'center'; x.textBaseline = 'middle'; x.fillText(s, px, py); };
    if (d.blank) { text(d.note, L, height(d) / 2, { a: 'left', size: 14, c: '#000' }); return null; }
    const sea = parts.filter(p => !p[4]), folded = parts.filter(p => p[4]), step = STEPS.find(s => s * per >= (s < 1 ? 38 : 27)) || 24, shift = (1 - (d.clock(Math.ceil(d.a)) % 1)) % 1, ticks = [];
    for (const [p, q, u, v] of sea) for (let t = Math.ceil(p) - 1 + shift; t <= q + 1e-6; t += Math.min(1, step)) { if (t < p - 1e-6) continue; const hr = d.clock(t); if (step >= 1 && (step < 24 ? Math.round(hr) % step : Math.round(hr) !== 12)) continue; const px = X(t); if (px < u - 1 || px > v + 1) continue; ticks.push([t, px, px - u > 9 && v - px > 9]); }

    // days, with a line at midnight
    const mids = []; for (const [p, q] of sea) for (let t = Math.ceil(p) - 1 + shift; t <= q; t++) if (t > p + 1e-6 && Math.round(d.clock(t)) % 24 === 0) mids.push(t);
    { const cuts = [...sea.map(p => p[0]), ...mids].sort((a, b) => a - b); x.font = `700 13px ${FONT}`; const days = cuts.map((t, i) => { const part = sea.find(p => t >= p[0] - 1e-6 && t < p[1] - 1e-6); if (!part) return null; const px = X(t), next = Math.min(part[3], cuts[i + 1] !== undefined && cuts[i + 1] < part[1] ? X(cuts[i + 1]) : 1e9), room = next - px - 8; return { px, room, whole: room > 23 * per - 8, fits: d.date(t + 0.01).map(q => [q, x.measureText(q).width < room]) }; }).filter(Boolean), full = days.filter(q => q.whole), level = full.length > 1 ? [0, 1, 2, 3].find(k => full.every(q => q.fits[k][1])) : 0;
      for (const q of days) { const s = q.fits.find((f, k) => f[1] && k >= (level === undefined ? 9 : level)); if (s) text(s[0], q.px + (q.px > L + 2 ? 6 : 0), 9, { a: 'left', size: 13, w: 700, c: '#000' }); } }
    // hours: light by day, darker by night
    for (const [p, q, u, v] of sea) { x.fillStyle = '#fff'; x.fillRect(u, 18, v - u, 16); for (const [a, b] of d.dark || []) { const s = Math.max(a, p), e = Math.min(b, q); if (e > s) { x.fillStyle = '#D3DAEA'; x.fillRect(X(s), 18, X(e) - X(s), 16); } } }
    for (const [t, px, ok] of ticks) if (ok) text(step === 24 ? d.date(t)[2].replace(/\D/g, '') : step < 1 || step * per > 46 ? d.hhmm(t) : d.hhmm(t).slice(0, 2), px, 26.5, { c: '#000', size: 11.5, w: 600 });      // one a day: the date
    // the scale: black and white, like the border of a sea chart
    const bar = [1, 2, 3, 6, 12, 24].find(b => b * per > 7) || 24; for (const [p, q, u, v] of sea) { x.fillStyle = '#fff'; x.fillRect(u, 34, v - u, 7); for (let t = Math.ceil(p) - 1 + shift; t < q; t++) { const hr = Math.round(d.clock(t)) % 24, day = Math.round((t - hr) / 24); if ((bar < 24 ? Math.floor(hr / bar) : day) % 2) continue; const a = Math.max(u, X(Math.max(p, t))), b = Math.min(v, X(Math.min(q, t + 1))); if (b > a) { x.fillStyle = '#000'; x.fillRect(a, 34, b - a + 0.3, 7); } } x.strokeStyle = '#000'; x.lineWidth = 1; x.strokeRect(Math.round(u) + 0.5, 34.5, Math.round(v - u) - 1, 6); }

    // the values, every other pixel
    const some = []; for (const [p, q, u, v] of sea) for (let px = u; px < v; px += 2) some.push([px, Math.min(2, v - px), d.at(Math.max(p, Math.min(q, back(px + 1))))]);
    for (const k of ['wind', 'gust', 'wave']) if (y[k] !== undefined) for (const [px, pw, z] of some) if (z && z[k] != null) { x.fillStyle = SKY.colour(k, z[k]); x.fillRect(px, y[k], pw + 0.4, HIGH[k]); }
    if (y.current !== undefined) for (const [px, pw, z] of some) if (z) { x.fillStyle = z.push == null ? '#EEF1F3' : push(z.push); x.fillRect(px, y.current, pw + 0.4, HIGH.current); }
    if (y.gain !== undefined) for (const [px, pw, z] of some) if (z) { x.fillStyle = z.gain == null ? '#EEF1F3' : push(z.gain); x.fillRect(px, y.gain, pw + 0.4, HIGH.gain); }
    // after the end of the forecast the last wind goes on: striped
    if (d.until < d.b - 0.5) { x.save(); x.beginPath(); const a = X(d.until); x.rect(a, y.wind, w - R - a, (y.current === undefined ? y.wind + HIGH.wind : y.current + HIGH.current) - y.wind); x.clip(); x.beginPath(); const H = bottom - TOP; for (let q = a - H; q < w - R; q += 7) { x.moveTo(q, TOP + H); x.lineTo(q + H, TOP); } x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 2.5; x.stroke(); x.restore(); }
    // before the start and after the arrival the boat lies in harbour: paler there
    const out = d.all ? [] : [[d.a, Math.min(d.b, d.start)], [Math.max(d.a, d.end), d.b]].filter(z => d.start != null && z[1] - z[0] > 1e-6); for (const [a, b] of out) { x.fillStyle = 'rgba(255,255,255,.6)'; x.fillRect(X(a), TOP, X(b) - X(a), bottom - TOP); }
    const pale = t => out.some(z => t > z[0] - 1e-6 && t < z[1] + 1e-6 && (z[1] < d.start + 1e-6 ? t < d.start - 0.01 : t > d.end + 0.01));
    for (const [t, px, ok] of ticks) {
      if (!ok) continue; const z = d.at(t); if (!z) continue; const off = pale(t), figure = (k, s, v, over) => { if (y[k] === undefined) return; const cy = y[k] + HIGH[k] / 2 + 0.5, big = k === 'wind'; if (over && !off) { x.font = `700 ${big ? 12.5 : 11.5}px ${FONT}`; const tw = x.measureText(s).width + 7; x.fillStyle = '#FFD98A'; x.fillRect(px - tw / 2, y[k] + 1, tw, HIGH[k] - 2); text(s, px, cy, { c: '#000', w: 700, size: big ? 12.5 : 11.5 }); } else text(s, px, cy, { c: off ? '#5A636B' : v, w: big ? 700 : 600, size: big ? 12.5 : 11.5 }); };
      if (z.wind != null) figure('wind', String(Math.round(z.wind)), SKY.ink('wind', z.wind), d.limit.wind && z.wind > d.limit.wind); if (z.gust != null) figure('gust', String(Math.round(z.gust)), SKY.ink('gust', z.gust), d.limit.gust && z.gust > d.limit.gust); if (z.wave != null) figure('wave', z.wave.toFixed(1), SKY.ink('wave', z.wave), d.limit.wave && z.wave > d.limit.wave);
      if (y.current !== undefined) { const v = z.push == null ? z.current : z.push; if (v != null) figure('current', Math.abs(v) < 0.05 ? '0' : z.push == null ? v.toFixed(1) : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1), Math.abs(v) > 1.1 ? '#fff' : '#000', false); }
      if (y.gain !== undefined && z.gain != null) figure('gain', Math.abs(z.gain) < 0.05 ? '0' : (z.gain > 0 ? '+' : '−') + Math.abs(z.gain).toFixed(1), Math.abs(z.gain) > 1.1 ? '#fff' : '#000', false);
      if (z.wind > 0.5) {                                                   // the arrow flies with the wind, north is up
        const a = (z.from + 180) * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), cy = y.arrow + HIGH.arrow / 2, q = 6.5; x.globalAlpha = off ? 0.45 : 1; x.strokeStyle = x.fillStyle = '#1F2933'; x.lineWidth = 1.8; x.lineCap = 'butt'; x.beginPath(); x.moveTo(px - dx * q, cy - dy * q); x.lineTo(px + dx * 2, cy + dy * 2); x.stroke(); x.beginPath(); x.moveTo(px + dx * q, cy + dy * q); x.lineTo(px + dx * -0.5 - dy * 4, cy + dy * -0.5 + dx * 4); x.lineTo(px + dx * -0.5 + dy * 4, cy + dy * -0.5 - dx * 4); x.closePath(); x.fill(); x.globalAlpha = 1;
      }
    }
    // high and low water
    if (y.tide !== undefined) for (const [t, , high] of d.tide) { const p = sea.find(q => t > q[0] && t < q[1]); if (!p) continue; const px = X(t), cy = y.tide + HIGH.tide / 2, i = d.tide.findIndex(q => q[0] === t), after = d.tide[i + 1], room = Math.min(p[3], after ? X(Math.min(p[1], after[0])) : 1e9) - px - 14; x.fillStyle = '#005368'; x.beginPath(); if (high) { x.moveTo(px - 4.5, cy + 3.5); x.lineTo(px + 4.5, cy + 3.5); x.lineTo(px, cy - 4); } else { x.moveTo(px - 4.5, cy - 3.5); x.lineTo(px + 4.5, cy - 3.5); x.lineTo(px, cy + 4); } x.closePath(); x.fill(); x.font = `500 10.5px ${FONT}`; const s = [`${high ? 'high' : 'low'} water ${d.hhmm(t)}`, d.hhmm(t)].find(q => x.measureText(q).width < room - 4); if (s) text(s, px + 8, cy + 0.5, { a: 'left', size: 10.5, c: '#005368' }); }
    // how much sail, and the engine
    if (y.sail !== undefined) {
      const word = (s, a, b, c) => { x.font = `600 11px ${FONT}`; if (x.measureText(s).width < b - a - 6) text(s, (a + b) / 2, y.sail + HIGH.sail / 2 + 0.5, { size: 11, w: 600, c }); }, bh = HIGH.sail, bt = y.sail, cut = t => Math.max(L, Math.min(w - R, X(Math.max(d.a, Math.min(d.b, t)))));
      for (const z of d.sails || []) {
        const a = cut(z.t0), b = cut(z.t1), [c, ink, name] = SAIL[z.reef], half = z.half && z.reef < 2; if (b - a < 0.2) continue; x.fillStyle = c; x.fillRect(a, bt, b - a, bh);
        if (half) { x.save(); x.beginPath(); x.rect(a, bt, b - a, bh); x.clip(); x.beginPath(); for (let q = a - bh; q < b; q += 6) { x.moveTo(q, bt + bh); x.lineTo(q + bh, bt); } x.strokeStyle = '#fff'; x.lineWidth = 2; x.globalAlpha = z.reef ? 0.8 : 0.45; x.stroke(); x.restore(); } else word(name, a, b, ink); x.fillStyle = '#fff'; x.fillRect(a - 0.5, bt, 1, bh);
      }
      for (const q of d.power || []) { const a = cut(q.on), b = Math.max(a + 2, cut(q.off)); x.fillStyle = ENGINE; x.fillRect(a, bt, b - a, bh); word('engine', a, b, '#fff'); }
      for (const z of d.stays || []) if (!folded.some(p => p[4] === z)) { const a = cut(z.from), b = cut(z.to); if (b - a > 1) { x.fillStyle = '#fff'; x.fillRect(a, bt, b - a, bh); word(z.name, a, b, GREY); } }
    }
    // which oil a large ship burns
    if (y.oil !== undefined) for (const q of d.oil) { const a = Math.max(L, Math.min(w - R, X(Math.max(d.a, Math.min(d.b, q.t0))))), b = Math.max(L, Math.min(w - R, X(Math.max(d.a, Math.min(d.b, q.t1))))), [c, ink, name] = OIL[q.kind]; if (b - a < 0.2) continue; x.fillStyle = c; x.fillRect(a, y.oil, b - a, HIGH.oil); x.font = `600 11px ${FONT}`; if (x.measureText(name).width < b - a - 6) text(name, (a + b) / 2, y.oil + HIGH.oil / 2 + 0.5, { size: 11, w: 600, c: ink }); }
    // midnight, and the folded stays
    x.fillStyle = '#000'; for (const t of mids) x.fillRect(Math.round(X(t)), 2, 1, 34);      // not through the figures below
    for (const [a, b, p, q, z] of folded) { x.fillStyle = '#F1F4F8'; x.fillRect(p, 0, q - p, bottom); BOATS.harbour(x, (p + q) / 2, 40, 9, '#2B3A66', z.night); text(Math.round(b - a) + ' h', (p + q) / 2, 66, { w: 700, c: '#000', size: 13 }); text('harbour', (p + q) / 2, 82, { size: 11, w: 600 }); }
    // the person's points
    for (const z of d.stops || []) if (z.t >= d.a && z.t <= d.b) { const px = X(z.t); x.beginPath(); x.moveTo(px, 30); x.lineTo(px + 7.5, 37.5); x.lineTo(px, 45); x.lineTo(px - 7.5, 37.5); x.closePath(); x.fillStyle = '#000'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke(); }
    if (d.now != null && d.now > d.a + 0.02 && d.now < d.b) { const px = X(d.now); x.fillStyle = '#C2007B'; x.beginPath(); x.moveTo(px - 5, 28.5); x.lineTo(px + 5, 28.5); x.lineTo(px, 34); x.closePath(); x.fill(); }
    // where the trip lies in the whole forecast
    if (d.all && d.start != null) { const a = X(Math.max(d.a, d.start)), b = X(Math.min(d.b, d.end)); x.strokeStyle = '#fff'; x.lineWidth = 4; x.strokeRect(a, TOP - 0.5, b - a, bottom - TOP + 0.5); x.strokeStyle = d.color; x.lineWidth = 2; x.strokeRect(a, TOP - 0.5, b - a, bottom - TOP + 0.5); }
    if (d.note) text(d.note, L + 14, (TOP + bottom) / 2, { a: 'left', size: 14, c: '#000' });
    // names of the rows
    for (const k of rows) if (NAMES[k]) { const [a, b, long] = NAMES[k]; text(narrow || !b ? a : `${long || a} ${b}`, L - 6, y[k] + HIGH[k] / 2 + 0.5, { a: 'right', size: 11.5, w: k === 'wind' ? 700 : 500, c: k === 'wind' ? '#000' : GREY }); }
    return { X, back, left: L, right: w - R, bottom };
  }
  return { draw, height };
})();
