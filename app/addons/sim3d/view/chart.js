/* The small map in the corner: land and shallow water from the chart, the routes, and where everybody is. A click changes between "around you" and "the whole trip". */
(function (SIM) {
  'use strict';
  const LAND = [253, 243, 183], SHOAL = [158, 214, 236], DEEP = [250, 253, 255];

  // marks: the lights and buoys of the engine, symbol: how the planner draws one on a chart
  SIM.makeChart = function (canvas, fleet, marks = null, symbol = null) {
    const x = canvas.getContext('2d'), { chart } = fleet.world, all = fleet.crew.flatMap(c => c.route.points), box = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))]; let whole = false, wide = 9000, land = null, key = '';
    const map = { flip() { whole = !whole; key = ''; }, zoom(f) { wide = Math.max(1500, Math.min(60000, wide * f)); key = ''; }, get whole() { return whole; },
      draw(t) {
        const d = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); key = ''; }
        const you = fleet.you.boat, W = canvas.width, H = canvas.height, m = whole ? Math.max((box[2] - box[0]) / (w - 44), (box[3] - box[1]) / (h - 44)) : wide / Math.min(w, h), cx = whole ? (box[0] + box[2]) / 2 : you.x, cy = whole ? (box[1] + box[3]) / 2 : you.y, k = m / d, left = cx - W / 2 * k, top = cy - H / 2 * k;
        const now = [Math.round(left / k), Math.round(top / k), k].join(); if (now !== key) { key = now; if (!land || land.width !== W || land.height !== H) land = x.createImageData(W, H); const a = land.data; for (let j = 0, p = 0; j < H; j++) { const r = Math.floor((top + j * k) / chart.cell); for (let i = 0; i < W; i++, p += 4) { const c = Math.floor((left + i * k) / chart.cell), z = c < 0 || r < 0 || c >= chart.w || r >= chart.h ? 9 : chart.depth[r * chart.w + c], q = z === 0 ? LAND : z === 1 && !chart.world ? SHOAL : DEEP; a[p] = q[0]; a[p + 1] = q[1]; a[p + 2] = q[2]; a[p + 3] = 255; } } }
        x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(land, 0, 0); x.setTransform(d, 0, 0, d, 0, 0); const at = (u, v) => [(u - left) / m, (v - top) / m]; x.lineJoin = x.lineCap = 'round';
        if (marks && symbol) for (const z of marks.all) { if (z.wide < m || z.kind === 'more') continue; const [u, v] = at(z.x, z.y); if (u > -14 && v > -14 && u < w + 14 && v < h + 14) symbol(x, z, u, v, m, d); }
        const path = (pts, color, width, dash = []) => { x.beginPath(); pts.forEach((p, i) => { const q = at(p[0], p[1]); if (i) x.lineTo(...q); else x.moveTo(...q); }); x.setLineDash(dash); x.strokeStyle = color; x.lineWidth = width; x.stroke(); x.setLineDash([]); };
        for (const c of fleet.crew.slice(1).reverse()) path(c.route.points, c.color, 1.4); path(fleet.you.route.points, '#fff', 5); path(fleet.you.route.points, fleet.you.color, 2.4); { const h = fleet.you.helm; if (h.round) path(h.route.points.slice(0, h.round + 1), fleet.you.color, 2, [3, 5]); } if (fleet.you.track.length > 1) path([...fleet.you.track, [you.x, you.y]], '#000', 1.3);
        // other ships: an arrow with a line to where the ship will be in six minutes. Red: you keep clear of her, green: she keeps clear of you
        if (fleet.busy) for (const z of fleet.traffic.ships) { if (z.away) continue; const [u, v] = at(z.x, z.y); if (u < -20 || v < -20 || u > w + 20 || v > h + 20) continue; const n = you.meets && you.meets.find(q => q.ship === z && q.danger), s = z.length > 40 ? 6 : 4, c = n ? SIM.DUTY[n.act] : '#5C6770'; if (!whole && z.u > 0.5) { x.beginPath(); x.moveTo(u, v); x.lineTo(u + z.vx * 360 / m, v + z.vy * 360 / m); x.strokeStyle = c; x.lineWidth = n ? 1.6 : 0.9; x.stroke(); } x.save(); x.translate(u, v); x.rotate(z.head * Math.PI / 180); x.beginPath(); x.moveTo(0, -1.35 * s); x.lineTo(0.62 * s, s); x.lineTo(-0.62 * s, s); x.closePath(); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = c; x.fill(); x.restore(); }
        for (const c of fleet.crew.slice(1).reverse()) { const [u, v] = at(c.boat.x, c.boat.y); x.beginPath(); x.arc(u, v, 6.5, 0, 7); x.fillStyle = c.color; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#fff'; x.font = '700 9.5px "Schibsted Grotesk", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(c.number, u, v + 0.5); }
        { const [u, v] = at(you.x, you.y); x.save(); x.translate(u, v); x.rotate(you.head * Math.PI / 180); x.beginPath(); x.moveTo(0, -11); x.lineTo(6.5, 8); x.lineTo(0, 4.5); x.lineTo(-6.5, 8); x.closePath(); x.lineWidth = 3.5; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#000'; x.fill(); x.restore(); }
        // a ruler of one to three marks
        const nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find(n => n * 1852 / m > 38) || 100, len = nice * 1852 / m; x.fillStyle = 'rgba(255,255,255,.88)'; x.fillRect(8, h - 26, len + 12, 20); x.fillStyle = '#000'; x.fillRect(14, h - 11, len, 2); x.font = '600 11px "Schibsted Grotesk", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText(nice + ' nm', 14, h - 14);
      } };
    return map;
  };
})(window.SIM = window.SIM || {});
