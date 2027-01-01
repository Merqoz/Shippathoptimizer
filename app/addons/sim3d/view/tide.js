/* The height of the water to look at: poles with a scale in the harbours of the trip, and the card with the curve. The heights come from engine/tide.js. */
(function (SIM) {
  'use strict';
  const { clamp } = SIM, H = 36e5;

  /* ---------- poles with a scale, standing in the water. The surface cuts the scale at the height above the zero of the chart ---------- */
  // places: [[x, y], ...] near which a pole is wanted. top: the highest number on the scale in metres
  SIM.makeStaffs = function (THREE, yard, ground, places, top) {
    const root = new THREE.Group(), low = -1, high = Math.ceil(top + 0.6), tall = high - low, wide = clamp(tall * 0.085, 0.42, 1.1), px = Math.min(256, 8192 / tall * 0.5) | 0;
    // one metre is black on white, the next one red on white; each step is ten centimetres
    const face = yard.picture(128, px * tall, (x, w, h) => { x.fillStyle = '#F6F6F1'; x.fillRect(0, 0, w, h); const y = m => h - (m - low) * px; for (let m = low; m < high; m++) { const c = m % 2 ? '#B3261B' : '#14181B'; x.fillStyle = c; for (let k = 0; k < 10; k++) if (k % 2 === 0) x.fillRect(w * 0.56, y(m + (k + 1) / 10), w * 0.44, px / 10); x.fillRect(w * 0.50, y(m + 1), w * 0.06, px); x.font = `700 ${Math.round(px * 0.42)}px "Schibsted Grotesk", "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(m), w * 0.25, y(m) - px * 0.24, w * 0.44); x.fillRect(0, y(m) - 2, w * 0.5, 4); } });
    const board = yard.mat('#fff', { map: face, roughness: 0.5 }), wood = yard.mat('#4A3B2B', { roughness: 0.9 }), all = [], used = [];
    for (const [px0, py0] of places) {
      // the nearest spot where the water is some two metres deep, beside the shore but not in the way
      let best = null, bd = 1e9; for (let r = 18; r < 420 && bd > 1e8; r += 9) for (let k = 0; k < 24; k++) { const a = k / 24 * 2 * Math.PI, x = px0 + Math.cos(a) * r, y = py0 + Math.sin(a) * r, h = ground.at(x, y); if (h > -1.2 || h < -ground.deep + 0.4) continue; const d = r + 9 * Math.abs(h + 2.4); if (d < bd) { bd = d; best = [x, y]; } } if (!best) best = [px0 + 22, py0 + 14]; if (used.some(q => Math.hypot(q[0] - best[0], q[1] - best[1]) < 60)) continue; used.push(best);
      const o = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(wide, tall, wide), board), p = new THREE.Mesh(new THREE.CylinderGeometry(wide * 0.36, wide * 0.42, ground.deep + 4 + high, 10), wood); b.position.y = low + tall / 2; p.position.y = high + 0.25 - (ground.deep + 4 + high) / 2; o.add(b, p); root.add(o); all.push({ o, x: best[0], y: best[1] });
    }
    return { root, all, high, update(ox, oy, level, cam) { for (const s of all) { s.o.position.set(s.x - ox, -level, s.y - oy); s.o.visible = Math.hypot(s.o.position.x - cam.x, s.o.position.z - cam.z) < 3000; } } };      // the zero of the scale lies "level" metres under the surface
  };

  /* ---------- the curve: some hours back and a day ahead ---------- */
  SIM.drawTide = function (canvas, card, ms, hhmm, hover) {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !card.line.length) return null; const d = Math.min(2, devicePixelRatio || 1); if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    const x = canvas.getContext('2d'), L = card.line, t0 = L[0][0], t1 = L[L.length - 1][0]; let lo = Math.min(...L.map(p => p[1])), hi = Math.max(...L.map(p => p[1])); if (hi - lo < 0.4) { const m = (hi + lo) / 2; lo = m - 0.2; hi = m + 0.2; } const X = t => (t - t0) / (t1 - t0) * w, top = 21, foot = h - 21, Y = v => foot - (v - lo) / (hi - lo) * (foot - top);
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); const path = () => { x.beginPath(); L.forEach(([t, v], i) => i ? x.lineTo(X(t), Y(v)) : x.moveTo(X(t), Y(v))); };
    path(); x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fillStyle = '#DCECF3'; x.fill(); const now = X(ms); x.save(); x.beginPath(); x.rect(0, 0, now, h); x.clip(); path(); x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fillStyle = '#C3DDE8'; x.fill(); x.restore(); path(); x.lineWidth = 2; x.strokeStyle = '#00688A'; x.stroke();
    // high and low water with time and height. A number that would touch the one before it stays away
    x.font = '600 11.5px "Schibsted Grotesk", "Segoe UI", sans-serif'; x.textAlign = 'center'; x.fillStyle = '#000'; const spot = hover == null ? null : clamp(hover, 0, w), T = spot === null ? ms : t0 + spot / w * (t1 - t0), i = clamp((T - L[0][0]) / (L[1][0] - L[0][0]), 0, L.length - 1.001), v = L[i | 0][1] + (L[(i | 0) + 1][1] - L[i | 0][1]) * (i % 1);
    for (const [t, q, high] of card.turns) { const text = `${hhmm(new Date(t))}  ${q.toFixed(2)}`, half = x.measureText(text).width / 2, at = clamp(X(t), half + 3, w - half - 3); if (Math.abs(X(t) - clamp(X(t), 14, w - 14)) > 1 || spot !== null && Math.abs(at - spot) < half + 50) continue; x.fillText(text, at, high ? Y(q) - 7 : Y(q) + 14); x.beginPath(); x.arc(X(t), Y(q), 2.2, 0, 7); x.fill(); }
    x.beginPath(); x.moveTo(X(T), 0); x.lineTo(X(T), h); x.lineWidth = 1; x.strokeStyle = '#000'; x.stroke(); x.beginPath(); x.arc(X(T), Y(v), 4.5, 0, 7); x.fillStyle = spot === null ? '#C2007B' : '#00688A'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke();
    if (spot !== null) { const text = `${hhmm(new Date(T))}  ${v.toFixed(2)} m`, half = x.measureText(text).width / 2 + 6, at = clamp(X(T), half + 1, w - half - 1), y = Y(v) < h / 2 ? h - 20 : 3; x.fillStyle = '#fff'; x.fillRect(at - half, y, 2 * half, 17); x.strokeStyle = '#000'; x.lineWidth = 1; x.strokeRect(at - half + 0.5, y + 0.5, 2 * half - 1, 16); x.fillStyle = '#000'; x.fillText(text, at, y + 12.5); } return v;
  };

  // the words of the card. least: the least depth of the chart here in metres or null, draft: of the boat
  SIM.tideWords = function (card, hhmm, { least = null, draft = 0, slim = false } = {}) {
    const way = Math.abs(card.rise) < 0.015 ? 'standing still' : card.rise > 0 ? 'rising' : 'falling', f = v => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2), n = card.next[0], from = card.live ? `Kartverket${card.blown ? ', with wind and air pressure' : ', the tide alone'}` : card.zone ? `Kartverket's tide for this water (${card.name}). Wind and air pressure not counted` : `Worked out from the tide station ${card.name}${card.far > 2500 ? `, ${card.far < 9500 ? (card.far / 1000).toFixed(1) : Math.round(card.far / 1000)} km away` : ''}. Wind and air pressure not counted`;
    return { now: f(card.now), way, arrow: way === 'rising' ? 1 : way === 'falling' ? -1 : 0, pace: Math.abs(card.rise) < 0.015 ? '' : `${Math.round(Math.abs(card.rise) * 100)} cm/h`, next: n ? `${n[2] ? 'High' : 'Low'} water ${hhmm(new Date(n[0]))}, ${f(n[1])} m` : '', from, rough: !card.live && !card.zone && card.far > 60000,
      keel: least === null ? '' : least <= 0 ? 'Shallow here: less than 5 m on the chart' : least >= 50 ? `Deep here: more than ${least} m on the chart` : `Under your keel at least ${f(least + card.now - draft).replace(/(\.\d)\d$/, '$1')} m`, slim };
  };
})(window.SIM = window.SIM || {});
