/* Draws the boat, seen from above and from the side to scale: a sailboat with her sails set for the wind, an oil tanker or a fishing boat. */
const BOATS = (function () {
  'use strict';
  const RAD = Math.PI / 180;

  // How far the sails are let out, in degrees from the centre line: pulled in close to the wind, right out before it.
  const boom = twa => { const t = [[0, 4], [35, 8], [60, 22], [90, 42], [120, 62], [150, 78], [180, 86]]; let i = 0; while (i < t.length - 2 && t[i + 1][0] < twa) i++; return t[i][1] + (t[i + 1][1] - t[i][1]) * Math.min(1, (twa - t[i][0]) / (t[i + 1][0] - t[i][0])); };

  // How much of each sail is up, along its foot: all of it, first reef, second reef. half: the foresail rolled half in.
  const MAIN = [1, 0.88, 0.75], fore = (reef, half) => half ? 0.5 : [1, 0.75, 0.5][reef || 0];

  /* From above. o: heading in degrees clockwise from up, twa 0-180, side 0 = wind from port, 1 = from starboard, 3 = under engine without sails, 4 = moored,
   * reef 0 to 2 and half = how much sail, size = length in pixels */
  function above(x, px, py, o) {
    if (o.ship) return motor(x, px, py, o);
    const L = o.size, lee = o.side ? -1 : 1, out = boom(o.twa) * RAD, line = Math.max(1, L * 0.03); x.save(); x.translate(px, py); x.rotate(o.heading * RAD); x.lineJoin = x.lineCap = 'round';
    const hull = () => { x.beginPath(); x.moveTo(0, -0.5 * L); x.bezierCurveTo(0.13 * L, -0.27 * L, 0.18 * L, 0, 0.165 * L, 0.2 * L); x.quadraticCurveTo(0.155 * L, 0.38 * L, 0.115 * L, 0.48 * L); x.lineTo(-0.115 * L, 0.48 * L); x.quadraticCurveTo(-0.155 * L, 0.38 * L, -0.165 * L, 0.2 * L); x.bezierCurveTo(-0.18 * L, 0, -0.13 * L, -0.27 * L, 0, -0.5 * L); x.closePath(); };
    hull(); x.lineWidth = line * 2 + 4; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = o.deck || '#fff'; x.fill(); x.lineWidth = Math.max(1.4, line * 1.35); x.strokeStyle = o.ink || '#000'; x.stroke();
    if (L > 26) { x.beginPath(); x.moveTo(-0.075 * L, 0.02 * L); x.lineTo(0.075 * L, 0.02 * L); x.lineTo(0.085 * L, 0.36 * L); x.lineTo(-0.085 * L, 0.36 * L); x.closePath(); x.globalAlpha = 0.5; x.lineWidth = line * 0.8; x.stroke(); x.globalAlpha = 1; }
    // a sail is a curved line from the mast (or the bow) to its free corner, bellied out away from the wind
    const sail = (ax, ay, len, ang, belly) => { const ex = ax + lee * Math.sin(ang) * len, ey = ay + Math.cos(ang) * len, mx = (ax + ex) / 2 + lee * Math.cos(ang) * belly, my = (ay + ey) / 2 - Math.sin(ang) * belly; x.beginPath(); x.moveTo(ax, ay); x.quadraticCurveTo(mx, my, ex, ey); };
    const mast = () => { x.beginPath(); x.arc(0, -0.1 * L, Math.max(1.4, 0.035 * L), 0, 7); x.fillStyle = o.ink || '#000'; x.fill(); };
    if (o.side > 2) {                                                // the sails lie on the boom, and the propeller leaves a wake
      x.lineWidth = L < 34 ? 3 : L * 0.055; x.strokeStyle = o.deck === o.color ? '#fff' : o.color; x.beginPath(); x.moveTo(0, -0.1 * L); x.lineTo(0, 0.36 * L); x.stroke(); if (L >= 34) mast();
      x.lineWidth = line; x.strokeStyle = '#5A6068'; if (o.side === 3) for (const s of [1, -1]) { x.beginPath(); x.moveTo(s * 0.05 * L, 0.56 * L); x.quadraticCurveTo(s * 0.07 * L, 0.68 * L, s * 0.16 * L, 0.8 * L); x.stroke(); }
      x.restore(); return;
    }
    if (L < 34) { sail(0, -0.12 * L, 0.56 * L, out, 0.13 * L); x.lineWidth = 5.5; x.strokeStyle = '#000'; x.stroke(); sail(0, -0.12 * L, 0.56 * L, out, 0.13 * L); x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke(); x.restore(); return; }
    for (const [ax, ay, len, ang, belly] of [[0, -0.47 * L, 0.46 * L * Math.sqrt(fore(o.reef, o.half)), out + 5 * RAD, 0.13 * L], [0, -0.1 * L, 0.5 * L * MAIN[o.reef || 0], out, 0.12 * L]]) { sail(ax, ay, len, ang, belly); x.lineWidth = L * 0.1 + 2.5; x.strokeStyle = '#fff'; x.stroke(); sail(ax, ay, len, ang, belly); x.lineWidth = Math.max(2, L * 0.075); x.strokeStyle = o.color; x.stroke(); }
    mast(); x.restore();
  }

  // A motor ship from above. o.ship: { type, slim: length to beam }
  function motor(x, px, py, o) {
    const L = o.size * (o.ship.type === 'tanker' ? 1.25 : 0.95), B = L / o.ship.slim / 2, line = Math.max(1.2, L * 0.022), big = o.ship.type === 'tanker'; x.save(); x.translate(px, py); x.rotate(o.heading * RAD); x.lineJoin = x.lineCap = 'round';
    x.beginPath(); x.moveTo(0, -0.5 * L); x.quadraticCurveTo(B * 0.9, -0.44 * L, B, big ? -0.34 * L : -0.18 * L); x.lineTo(B, 0.42 * L); x.quadraticCurveTo(B, 0.5 * L, B * 0.7, 0.5 * L); x.lineTo(-B * 0.7, 0.5 * L); x.quadraticCurveTo(-B, 0.5 * L, -B, 0.42 * L); x.lineTo(-B, big ? -0.34 * L : -0.18 * L); x.quadraticCurveTo(-B * 0.9, -0.44 * L, 0, -0.5 * L); x.closePath();
    x.lineWidth = line * 2 + 4; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = L < 36 ? o.color : big ? '#B4533C' : '#fff'; x.fill(); x.lineWidth = line * 1.3; x.strokeStyle = o.ink || '#000'; x.stroke();
    if (L >= 36) { x.fillStyle = '#fff'; x.lineWidth = line * 0.9; const box = (a, b, c, d) => { x.beginPath(); x.rect(a, b, c, d); x.fill(); x.stroke(); }; if (big) { x.beginPath(); x.moveTo(0, -0.36 * L); x.lineTo(0, 0.26 * L); x.moveTo(-B * 0.8, -0.02 * L); x.lineTo(B * 0.8, -0.02 * L); x.strokeStyle = '#fff'; x.stroke(); x.strokeStyle = o.ink || '#000'; box(-B * 0.86, 0.29 * L, B * 1.72, 0.11 * L); } else box(-B * 0.66, -0.16 * L, B * 1.32, 0.26 * L); x.fillStyle = o.color; x.beginPath(); x.arc(0, big ? 0.345 * L : 0.0, Math.max(1.6, L * 0.035), 0, 7); x.fill(); }
    if (o.side === 3) { x.lineWidth = line; x.strokeStyle = '#5A6068'; for (const s of [1, -1]) { x.beginPath(); x.moveTo(s * B * 0.5, 0.55 * L); x.quadraticCurveTo(s * B * 0.7, 0.66 * L, s * B * 1.5, 0.78 * L); x.stroke(); } } x.restore();
  }

  // An arrow that blows from the wind's direction and ends just short of the boat.
  function wind(x, px, py, from, near, far, color) {
    const a = from * RAD, ux = Math.sin(a), uy = -Math.cos(a), hx = px + ux * near, hy = py + uy * near, tx = px + ux * far, ty = py + uy * far, w = 7; x.save(); x.lineCap = 'butt'; x.lineJoin = 'round';
    for (const [c, lw] of [['#fff', 7], [color, 3]]) { x.strokeStyle = x.fillStyle = c; x.lineWidth = lw; x.beginPath(); x.moveTo(tx, ty); x.lineTo(hx + ux * 10, hy + uy * 10); x.stroke(); x.beginPath(); x.moveTo(hx, hy); x.lineTo(hx + ux * 13 - uy * w, hy + uy * 13 + ux * w); x.lineTo(hx + ux * 13 + uy * w, hy + uy * 13 - ux * w); x.closePath(); if (lw > 5) { x.lineWidth = 4; x.stroke(); } x.fill(); }
    x.restore(); return [tx + ux * 10, ty + uy * 10];
  }

  // From the side, to scale, with the measures that matter for bridges and shallow water, and as much sail as is up: reef, half, or none = true. Returns SVG text.
  function side(d) {
    if (d.ship) return ship(d);
    const L = d.length, M = d.mast, D = d.draft, W = 336, H = d.height || 178, sea = 24, k = Math.min((H - sea - 14) / M, 170 / L, 12), base = H - sea - Math.max(0, D * k - sea + 7), cx = W / 2 - 14, X = v => (cx + v * k).toFixed(1), Y = v => (base - v * k).toFixed(1), n = v => String(+(+v).toFixed(1)), F = 0.1 * L;
    const mast = -0.07 * L, deck = F * 0.95, top = M, b = L / 2;
    // a reefed mainsail is the same sail let down, with the rest bundled on the boom. A rolled foresail is a smaller one, with the rest around its stay.
    const m = MAIN[d.reef || 0], q = Math.sqrt(fore(d.reef, d.half)), foot = deck + 0.115 * L, main = (x, y) => `${X(mast + 0.012 * L + (x - mast - 0.012 * L) * m)} ${Y(foot + (y - foot) * m)}`, jib = (x, y) => `${X(-0.485 * L + (x + 0.485 * L) * q)} ${Y(F * 1.3 + (y - F * 1.3) * q)}`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Side view of the boat, ${n(L)} metres long, mast ${n(M)} metres above the water, draft ${n(D)} metres"><rect width="${W}" height="${H}" fill="#F4F9FC"/><rect y="${base}" width="${W}" height="${H - base}" fill="#CBEAF6"/>
<g stroke="#000" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
<path d="M${X(-0.09 * L)} ${Y(-0.05 * L)}L${X(-0.06 * L)} ${Y(-D)}L${X(0.09 * L)} ${Y(-D)}L${X(0.1 * L)} ${Y(-0.05 * L)}Z" fill="#8FA3AD"/><path d="M${X(0.36 * L)} ${Y(0)}L${X(0.375 * L)} ${Y(-0.72 * D)}L${X(0.42 * L)} ${Y(-0.72 * D)}L${X(0.43 * L)} ${Y(0)}Z" fill="#8FA3AD"/>
<path d="M${X(-b)} ${Y(F * 1.12)}Q${X(-0.44 * L)} ${Y(-0.01 * L)} ${X(-0.3 * L)} ${Y(-0.035 * L)}Q${X(0.05 * L)} ${Y(-0.075 * L)} ${X(0.44 * L)} ${Y(0)}L${X(b)} ${Y(F * 0.86)}Q${X(0)} ${Y(F * 0.84)} ${X(-b)} ${Y(F * 1.12)}Z" fill="#fff"/><path d="M${X(-0.18 * L)} ${Y(F * 0.94)}L${X(-0.1 * L)} ${Y(F * 1.5)}L${X(0.2 * L)} ${Y(F * 1.42)}L${X(0.26 * L)} ${Y(F * 0.87)}" fill="#fff"/>
${d.none ? '' : `<path d="M${main(mast + 0.012 * L, top * 0.985)}Q${main(0.27 * L, top * 0.52)} ${main(0.4 * L, deck + 0.13 * L)}L${main(mast + 0.012 * L, foot)}Z" fill="#fff"/>`}<path d="M${X(-0.485 * L)} ${Y(F * 1.3)}L${X(mast - 0.012 * L)} ${Y(top * 0.93)}" stroke-width="${d.none ? 3.4 : q < 0.8 ? 2.8 : q < 1 ? 2.2 : 1.3}"/>${d.none ? '' : `<path d="M${jib(-0.485 * L, F * 1.3)}L${jib(mast - 0.012 * L, top * 0.93)}Q${jib(0.01 * L, top * 0.4)} ${jib(0.05 * L, deck + 0.05 * L)}Z" fill="#FFF4B8"/>`}<path d="M${X(mast)} ${Y(foot - 0.012 * L)}L${X(0.41 * L)} ${Y(deck + 0.118 * L)}" stroke-width="${d.none ? 5 : m < 0.8 ? 4.4 : m < 1 ? 3.4 : 1.6}"/>
<path d="M${X(mast)} ${Y(deck)}V${Y(top)}" stroke-width="2"/><path d="M${X(mast)} ${Y(top)}L${X(b * 0.98)} ${Y(F * 0.86)}" stroke-width=".7" fill="none"/></g>
<g stroke="#C2007B" stroke-width="1" fill="none"><path d="M${X(b + 1.1)} ${Y(0)}V${Y(M)}M${X(b + 0.6)} ${Y(M)}H${X(b + 1.6)}M${X(b + 0.6)} ${Y(0)}H${X(b + 1.6)}M${X(-b - 1.1)} ${Y(0)}V${Y(-D)}M${X(-b - 1.6)} ${Y(0)}H${X(-b - 0.6)}M${X(-b - 1.6)} ${Y(-D)}H${X(-b - 0.6)}"/></g>
<g font-family="Schibsted Grotesk, sans-serif" font-size="13" font-weight="600"><text x="${+X(b + 1.1) + 8}" y="${+Y(M / 2) + 4}">${n(M)} m</text><text x="${+X(-b - 1.1) - 8}" y="${+Y(-D / 2) + 4}" text-anchor="end">${n(D)} m</text></g></svg>`;
  }
  // The same for a motor ship
  function ship(d) {
    const L = d.length, M = d.mast, D = d.draft, big = d.ship === 'tanker', W = 336, H = d.height || 178, sea = 30, k = Math.min((H - sea - 12) / M, (sea - 8) / D, 218 / L), base = H - sea, cx = W / 2, X = v => (cx + v * L * k).toFixed(1), Y = v => (base - v * k).toFixed(1), n = v => String(+(+v).toFixed(1)), F = big ? d.free || 0.045 * L : 0.085 * L, up = big ? Math.max(0, (d.full || D) - D) : 0, b = 0.5;      // up: an empty tanker lies so much higher, and shows the red paint
    const body = big ? `M${X(-b)} ${Y(F * 1.36)}L${X(-0.475)} ${Y(up)}L${X(0.47)} ${Y(up)}L${X(b)} ${Y(Math.max(up, F * 0.5))}V${Y(F)}H${X(-0.40)}L${X(-0.42)} ${Y(F * 1.30)}Z` : `M${X(-b)} ${Y(F * 1.75)}L${X(-0.42)} ${Y(0)}H${X(0.48)}L${X(b)} ${Y(F * 1.02)}Q${X(0.05)} ${Y(F * 0.72)} ${X(-b)} ${Y(F * 1.75)}Z`, under = big ? `M${X(-0.475)} ${Y(up)}L${X(-0.475)} ${Y(0)}Q${X(-0.52)} ${Y(-D * 0.5)} ${X(-0.45)} ${Y(-D)}H${X(0.40)}Q${X(0.44)} ${Y(-D * 0.4)} ${X(0.47)} ${Y(0)}L${X(0.47)} ${Y(up)}Z` : `M${X(-0.42)} ${Y(0)}Q${X(-0.36)} ${Y(-D * 0.9)} ${X(-0.25)} ${Y(-D)}H${X(0.36)}L${X(0.48)} ${Y(0)}Z`;
    const box = (a, c, low, high, f = '#fff') => `<path d="M${X(a)} ${Y(low)}V${Y(high)}H${X(c)}V${Y(low)}Z" fill="${f}"/>`, top = big ? F + 0.11 * L : 0.36 * L;
    const above = big ? box(0.335, 0.405, F, top) + box(0.325, 0.40, top, top + 0.016 * L) + box(0.415, 0.45, F, F + 0.08 * L, d.color || '#C2007B') + `<path d="M${X(-0.40)} ${Y(F * 1.16)}H${X(0.32)}M${X(-0.03)} ${Y(F)}V${Y(F + 0.055 * L)}L${X(0.05)} ${Y(F + 0.075 * L)}M${X(0.365)} ${Y(top + 0.016 * L)}V${Y(M)}M${X(-0.455)} ${Y(F * 1.3)}V${Y(F + 0.075 * L)}" fill="none"/>` : box(-0.20, 0.06, F * 0.9, 0.235 * L) + box(-0.19, 0.03, 0.235 * L, top) + `<path d="M${X(-0.17)} ${Y(top * 0.93)}H${X(0.01)}V${Y(top * 0.77)}H${X(-0.18)}Z" fill="#1F3A4D"/><path d="M${X(-0.06)} ${Y(top)}V${Y(M)}M${X(0.34)} ${Y(F)}V${Y(0.34 * L)}L${X(0.12)} ${Y(0.27 * L)}" fill="none"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Side view of the ship, ${n(L)} metres long, ${n(M)} metres high above the water, draft ${n(D)} metres"><rect width="${W}" height="${H}" fill="#F4F9FC"/><rect y="${base}" width="${W}" height="${H - base}" fill="#CBEAF6"/>
<g stroke="#000" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round">${above}<path d="${body}" fill="${big ? '#2B3A45' : d.color || '#C2007B'}"/><path d="${under}" fill="#9C4A3A"/></g>
<g stroke="#C2007B" stroke-width="1" fill="none"><path d="M${+X(b) + 14} ${Y(0)}V${Y(M)}m-4 0h8M${+X(b) + 10} ${Y(0)}h8M${+X(-b) - 14} ${Y(0)}V${Y(-D)}m-4 0h8M${+X(-b) - 18} ${Y(0)}h8"/></g>
<g font-family="Schibsted Grotesk, sans-serif" font-size="13" font-weight="600"><text x="${Math.min(W - 42, +X(b) + 20)}" y="${+Y(M / 2) + 4}">${n(M)} m</text><text x="${Math.max(38, +X(-b) - 24)}" y="${+Y(-D / 2) + 5}" text-anchor="end">${n(D)} m</text><text x="${W - 8}" y="${H - 9}" text-anchor="end" fill="#3F5563" font-weight="500">${n(L)} m long</text></g></svg>`;
  }
  // the sign for a stay in harbour: a moon for a night, an anchor for a stop by day
  function harbour(x, px, py, r, c, night) {
    x.beginPath(); if (night) { x.arc(px, py, r, 0.6, 5.2); x.quadraticCurveTo(px - 0.35 * r, py + 0.05 * r, px + r * Math.cos(0.6), py + r * Math.sin(0.6)); x.fillStyle = c; x.fill(); return; }
    x.arc(px, py - 0.72 * r, 0.24 * r, 0, 7); x.moveTo(px, py - 0.48 * r); x.lineTo(px, py + 0.92 * r); x.moveTo(px - 0.42 * r, py - 0.2 * r); x.lineTo(px + 0.42 * r, py - 0.2 * r); x.moveTo(px + 0.8 * r, py + 0.28 * r); x.arc(px, py + 0.12 * r, 0.81 * r, 0.2, Math.PI - 0.2); x.strokeStyle = c; x.lineWidth = Math.max(1.3, 0.24 * r); x.lineCap = 'round'; x.stroke();
  }
  return { above, wind, side, boom, harbour };
})();
