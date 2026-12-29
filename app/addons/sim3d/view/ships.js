/* The other ships to look at: car ferry, cargo ship, tanker, express boat, passenger boat, fishing boat, motor boat and sailing boats, their wakes, and their lights in the dark.
 * All are built here out of plates and boxes, without any real shipping line's colours. The engine (engine/traffic.js) says where they are. */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM;

  /* A shape made of plates: positions, normals and a colour for each corner. Windows are a shape of their own, so that they can glow at night.
   * x: to starboard, y: up from the water line, z: aft. The bow is at -L/2 */
  function shape(THREE) {
    const solid = { p: [], n: [], c: [] }, glass = { p: [], n: [], c: [] }, tint = new THREE.Color(), u = new THREE.Vector3(), v = new THREE.Vector3();
    const S = {
      plate(q, color, to = solid) { u.set(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]); v.set(q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]); u.cross(v).normalize(); tint.set(color); for (let k = 1; k + 1 < q.length; k++) for (const e of [q[0], q[k], q[k + 1]]) { to.p.push(...e); to.n.push(u.x, u.y, u.z); to.c.push(tint.r, tint.g, tint.b); } },
      // a box: middle x, bottom y, middle z, width, height, length. fore, aft: how far the top leans back at the front and at the back
      box(x, y, z, w, h, d, color, { fore = 0, aft = 0, side = 0, to = solid } = {}) {
        const a = x - w / 2, b = x + w / 2, f = z - d / 2, g = z + d / 2, t = y + h, [A, B, C, D] = [[a, y, f], [b, y, f], [b, y, g], [a, y, g]], [E, F, G, H] = [[a + side, t, f + fore], [b - side, t, f + fore], [b - side, t, g - aft], [a + side, t, g - aft]]; S.plate([B, A, E, F], color, to); S.plate([D, C, G, H], color, to); S.plate([A, D, H, E], color, to); S.plate([C, B, F, G], color, to); S.plate([E, H, G, F], color, to);
      },
      // a row of windows round a box
      panes(x, y, z, w, h, d, { fore = 0, aft = 0, out = 0.06, side = 0 } = {}) { S.box(x, y, z + (fore - aft) / 2, w + 2 * out - 2 * side, h, d + 2 * out - fore - aft, '#fff', { to: glass }); },
      // a round pole from a to b
      pole(a, b, r, color, n = 8, r2 = r) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), e = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s = new THREE.Vector3().crossVectors(e, d).normalize(), t = new THREE.Vector3().crossVectors(d, s), at = (q, k, R) => { const w = k * 2 * Math.PI / n; return [q[0] + (s.x * Math.cos(w) + t.x * Math.sin(w)) * R, q[1] + (s.y * Math.cos(w) + t.y * Math.sin(w)) * R, q[2] + (s.z * Math.cos(w) + t.z * Math.sin(w)) * R]; }; for (let k = 0; k < n; k++) S.plate([at(a, k, r), at(a, k + 1, r), at(b, k + 1, r2), at(b, k, r2)], color); S.plate(Array.from({ length: n }, (_, k) => at(b, k, r2)), color); },
      /* a hull. wide(s): half the width at s (0 bow, 1 stern), rail(s): height of the deck, lean: how far the stem leans forward. x: to the side, for a catamaran */
      hull(L, wide, rail, { lean = 0, x = 0, deep = 1.4, paint, boot = '#7E2A20', deck = '#8C8F8C', line = 0.35, flare = 0.1 }) {
        const n = 26, rows = [], z = (s, y) => (s - 0.5) * L - lean * Math.pow(1 - s, 5) * clamp(y / rail(0), -0.4, 1), row = s => { const w = wide(s), f = 1 - flare * (1 + 2 * Math.pow(1 - s, 3)); return [[w * f * 0.72, -deep], [w * f, line], [w * f, line], [w, rail(s)]].map(([a, y]) => [a, y, z(s, y)]); }; for (let i = 0; i <= n; i++) rows.push(row(Math.pow(i / n, 1.25)));
        for (const side of [1, -1]) { const g = new THREE.BufferGeometry(), p = [], id = []; for (const r of rows) for (const [a, y, b] of r) p.push(x + a * side, y, b); for (let i = 0; i < n; i++) for (const k of [0, 2]) { const a = i * 4 + k, q = [a, a + 1, a + 4, a + 4, a + 1, a + 5]; id.push(...(side > 0 ? q.reverse() : q)); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); const N = g.attributes.normal.array; for (const k of id) { solid.p.push(p[3 * k], p[3 * k + 1], p[3 * k + 2]); solid.n.push(N[3 * k], N[3 * k + 1], N[3 * k + 2]); tint.set(k % 4 < 2 ? boot : paint); solid.c.push(tint.r, tint.g, tint.b); } }
        const e = rows[n], m = q => [2 * x - q[0], q[1], q[2]], shift = q => [x + q[0], q[1], q[2]]; S.plate([m(shift(e[2])), shift(e[2]), shift(e[3]), m(shift(e[3]))], paint); S.plate([m(shift(e[0])), shift(e[0]), shift(e[1]), m(shift(e[1]))], boot); for (let i = 0; i < n; i++) { const a = shift(rows[i][3]), b = shift(rows[i + 1][3]); for (const q of [a, b]) q[1] -= 0.02; S.plate([m(a), m(b), b, a], deck); }
      },
      done() { const make = q => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(q.c, 3)); g.computeBoundingSphere(); return g; }; return { solid: make(solid), glass: glass.p.length ? make(glass) : null }; }
    }; return S;
  }

  // how high the signs stand over them
  SIM.TOPS = { ferry: 25, cargo: 22, tanker: 35, fast: 11, boat: 10, fishing: 12, motor: 3.5, sail: 17 };
  const WHITE = '#F1F3F2', GREY = '#A9B0B3';
  // f(s) for a ship with a long straight middle: sharp for "bow" of the length, a little narrower at the stern
  const full = (B, bow, stern, end = 0.8) => s => B / 2 * Math.max(0.02, s < bow ? Math.pow(Math.sin(s / bow * Math.PI / 2), 0.8) : s > 1 - stern ? 1 - (1 - end) * Math.pow((s - 1 + stern) / stern, 2) : 1), sheer = (F, up, aft = 0) => s => F + up * Math.pow(Math.max(0, 1 - s / 0.24), 1.6) + aft * Math.pow(Math.max(0, (s - 0.75) / 0.25), 2);

  /* Each kind: what it is built like at the length L and width B, its colours by "tone" (0, 1, 2), and where its lights are: head: masthead lights, high: side lights, aft: the stern light */
  const KINDS = {
    ferry(S, L, B, tone) {
      const band = ['#0E7C86', '#B4452C', '#3C6E2F'][tone], navy = ['#1D3A55', '#22313D', '#203A33'][tone], w = s => B / 2 * (1 - 0.42 * Math.pow(Math.abs(2 * s - 1), 5)); S.hull(L, w, () => 2.7, { paint: navy, deck: '#5B6164', flare: 0.05, lean: 2 });
      S.box(0, 2.7, 0, B - 2.6, 4.9, 0.90 * L, '#171D21'); for (const q of [-1, 1]) { const x = q * (B / 2 - 0.45); S.box(x, 2.7, 0, 0.6, 1.5, 0.86 * L, WHITE); S.box(x, 6.3, 0, 0.6, 1.4, 0.86 * L, WHITE); for (let k = -5; k <= 5; k++) S.box(x, 4.2, k * 0.085 * L, 0.55, 2.1, k % 5 ? 1.5 : 5, WHITE); }
      for (const q of [-1, 1]) { S.box(0, 2.7, q * 0.452 * L, B * 0.62, 1.1, 1.2, navy); S.box(0, 7.1, q * 0.44 * L, B - 1.2, 0.8, 0.10 * L, WHITE); }
      S.box(0, 7.7, 0, B - 0.4, 0.55, 0.80 * L, band); S.box(0, 8.25, 0, B - 1.4, 2.9, 0.70 * L, WHITE); S.panes(0, 9.2, 0, B - 1.4, 1.2, 0.66 * L); S.box(0, 11.15, 0, B - 1, 0.25, 0.74 * L, GREY); S.box(0, 11.4, 0, B - 5.5, 2.6, 0.30 * L, WHITE); S.panes(0, 12.2, 0, B - 5.5, 1.1, 0.28 * L);
      S.box(0, 14, 0, B - 1.6, 0.3, 0.13 * L, GREY); S.box(0, 14.3, 0, B - 6, 2.7, 0.10 * L, WHITE, { fore: 0.5, aft: 0.5 }); S.panes(0, 15.1, 0, B - 6, 1.2, 0.10 * L, { fore: 0.55, aft: 0.55, out: 0.12 }); for (const q of [-1, 1]) { S.box(q * 2.2, 11.4, q * 0.21 * L, 2.6, 4.6, 4.5, band, { fore: 0.6, aft: 0.6 }); S.box(q * 2.2, 16, q * 0.21 * L, 2, 0.6, 3.2, '#1B2126'); for (const e of [-1, 1]) S.box(q * (B / 2 - 1.7), 11.5, e * 0.26 * L, 2, 2, 6.5, '#E2561B', { fore: 0.8, aft: 0.8, side: 0.3 }); }
      S.pole([0, 17, 0], [0, 24, 0], 0.22, WHITE); S.box(0, 21.5, 0, 3.4, 0.25, 0.35, GREY); return { head: [[0, 24.2, 0]], high: [B / 2 - 1, 14.6, 0], aft: [0, 5, 0.47 * L] };
    },
    cargo(S, L, B, tone) {
      const paint = ['#22303B', '#1F4D3E', '#6E2320'][tone], lid = ['#7F8D93', '#B9A77C', '#58705F'][tone], F = 4.3; S.hull(L, full(B, 0.24, 0.2), sheer(F, 3.4, 0.9), { paint, deck: '#7A4B3C', lean: 4, deep: 2 });
      S.box(0, F, -0.07 * L, B * 0.74, 1.3, 0.56 * L, '#5E6A70'); for (let k = 0; k < 6; k++) S.box(0, F + 1.3, (-0.303 + k * 0.0933) * L, B * 0.76, 0.75, 0.088 * L, k % 2 ? lid : '#6C7A80');
      for (const z of [-0.17, 0.085]) { S.pole([B * 0.42, F, z * L], [B * 0.42, F + 8, z * L], 0.75, '#D8A414'); S.box(B * 0.42, F + 7.2, z * L, 2.3, 2.2, 2.2, '#D8A414'); S.pole([B * 0.42, F + 8.8, z * L], [B * 0.34, F + 10, (z + 0.17) * L], 0.42, '#D8A414', 6, 0.25); }
      const z = 0.345 * L; S.box(0, F + 0.6, z, B * 0.94, 2.9, 0.19 * L, WHITE); S.panes(0, F + 1.7, z, B * 0.94, 0.85, 0.17 * L); S.box(0, F + 3.5, z, B * 0.86, 2.7, 0.155 * L, WHITE); S.panes(0, F + 4.5, z, B * 0.86, 0.85, 0.14 * L); S.box(0, F + 6.2, z, B * 0.80, 2.7, 0.13 * L, WHITE); S.panes(0, F + 7.2, z, B * 0.80, 0.85, 0.12 * L);
      S.box(0, F + 8.9, z - 0.01 * L, B * 1.02, 0.3, 0.10 * L, GREY); S.box(0, F + 9.2, z - 0.012 * L, B * 0.72, 2.6, 0.085 * L, WHITE, { fore: 0.5 }); S.panes(0, F + 9.95, z - 0.012 * L, B * 0.72, 1.2, 0.085 * L, { fore: 0.5, out: 0.1 }); S.box(0, F + 6.2, z + 0.098 * L, B * 0.30, 6.4, 0.055 * L, ['#C6472C', '#1C4E7A', '#D8A414'][tone], { aft: 0.6 }); S.box(0, F + 12.6, z + 0.098 * L, B * 0.26, 0.7, 0.045 * L, '#1B2126');
      S.pole([0, F + 2.6, -0.43 * L], [0, F + 11, -0.43 * L], 0.24, WHITE); S.pole([0, F + 11.8, z], [0, F + 17, z], 0.24, WHITE); S.box(0, F + 14.6, z, 3, 0.25, 0.35, GREY); return { head: [[0, F + 11.2, -0.43 * L], [0, F + 17.2, z]], high: [B * 0.51, F + 9.4, z], aft: [0, F + 2, 0.5 * L] };
    },
    tanker(S, L, B, tone) {
      const paint = ['#1E2A35', '#7C2A22', '#2B5A72'][tone], F = 6.2; S.hull(L, full(B, 0.17, 0.2), sheer(F, 3.2, 0), { paint, deck: '#8A4336', lean: 5, deep: 2.4 }); for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) S.pole([x, F + 1.7, -0.36 * L], [x, F + 1.7, 0.27 * L], 0.36, x ? '#B9BEC0' : '#D8C27A', 6); for (let k = -4; k < 4; k++) S.box(0, F, k * 0.08 * L, 8, 1.4, 0.5, '#6E767A');
      S.box(0, F, -0.04 * L, B * 0.92, 2.6, 0.035 * L, '#7F888C'); S.pole([B * 0.18, F, -0.02 * L], [B * 0.18, F + 11, -0.02 * L], 0.7, '#D9DEDF'); S.pole([B * 0.18, F + 11, -0.02 * L], [B * 0.18, F + 14, 0.10 * L], 0.4, '#D9DEDF', 6, 0.25); const z = 0.375 * L; let y = F; for (const [w, h, d] of [[0.92, 3, 0.135], [0.80, 2.9, 0.115], [0.76, 2.9, 0.105], [0.72, 2.9, 0.098], [0.70, 2.9, 0.092]]) { S.box(0, y, z, B * w, h, d * L, WHITE); S.panes(0, y + 1.1, z, B * w, 0.95, d * 0.93 * L); y += h; }
      S.box(0, y, z - 0.01 * L, B * 1.0, 0.35, 0.065 * L, GREY); S.box(0, y + 0.35, z - 0.012 * L, B * 0.60, 2.9, 0.058 * L, WHITE, { fore: 0.6 }); S.panes(0, y + 1.2, z - 0.012 * L, B * 0.60, 1.3, 0.058 * L, { fore: 0.6, out: 0.12 }); S.box(0, F + 2, z + 0.086 * L, B * 0.30, 15.5, 0.045 * L, ['#C2952B', '#24527A', '#A53A2A'][tone], { aft: 0.8 }); S.box(0, F + 17.5, z + 0.086 * L, B * 0.26, 0.9, 0.036 * L, '#1B2126');
      S.pole([0, F + 2.4, -0.45 * L], [0, F + 14, -0.45 * L], 0.32, WHITE); S.pole([0, y + 3.2, z], [0, y + 10, z], 0.32, WHITE); S.box(0, y + 7, z, 4.4, 0.35, 0.45, GREY); return { head: [[0, F + 14.3, -0.45 * L], [0, y + 10.3, z]], high: [B * 0.5, y + 0.8, z], aft: [0, F + 1.5, 0.5 * L] };
    },
    fast(S, L, B, tone) {
      const band = ['#C8372D', '#1F5F9E', '#0E7C86'][tone]; for (const q of [-1, 1]) S.hull(L, s => 1.35 * Math.max(0.03, s < 0.34 ? Math.pow(s / 0.34, 0.85) : 1), sheer(2.4, 0.7), { x: q * (B / 2 - 1.45), paint: WHITE, boot: '#20303C', deck: GREY, lean: 2, deep: 1, flare: 0.12 });
      S.box(0, 1.9, 0.02 * L, B * 0.72, 0.7, 0.84 * L, WHITE); S.box(0, 2.45, 0.06 * L, B, 0.45, 0.82 * L, band); S.box(0, 2.9, 0.07 * L, B * 0.95, 2.5, 0.74 * L, WHITE, { fore: 3.4, aft: 0.4, side: 0.25 }); S.panes(0, 3.6, 0.07 * L, B * 0.95, 1.15, 0.74 * L, { fore: 2.3, aft: 0.6, side: 0.1, out: 0.05 });
      S.box(0, 5.4, 0, B * 0.60, 2, 0.24 * L, WHITE, { fore: 2, aft: 0.6, side: 0.2 }); S.panes(0, 6.05, 0, B * 0.60, 0.95, 0.24 * L, { fore: 1.5, aft: 0.5, side: 0.12, out: 0.05 }); S.box(0, 5.4, 0.30 * L, B * 0.5, 1.1, 0.10 * L, band); S.pole([0, 7.3, 0.03 * L], [0, 10.6, 0.05 * L], 0.12, WHITE); S.box(0, 9, 0.045 * L, 2.4, 0.18, 0.25, GREY); return { head: [[0, 10.8, 0.05 * L]], high: [B * 0.42, 5.8, -0.04 * L], aft: [0, 4, 0.47 * L] };
    },
    boat(S, L, B, tone) {
      const paint = ['#23415E', '#7C2A22', '#2D5A3C'][tone], F = 1.8; S.hull(L, full(B, 0.34, 0.2), sheer(F, 1.3), { paint, deck: '#9C8A6A', lean: 1.6, deep: 1 }); S.box(0, F, 0.04 * L, B * 0.80, 2.3, 0.60 * L, WHITE, { fore: 0.5 }); S.panes(0, F + 0.85, 0.04 * L, B * 0.80, 0.95, 0.56 * L, { fore: 0.3 }); S.box(0, F + 2.3, 0.04 * L, B * 0.86, 0.15, 0.64 * L, GREY); S.box(0, F + 2.45, -0.10 * L, B * 0.56, 2.1, 0.17 * L, WHITE, { fore: 0.4 }); S.panes(0, F + 3.15, -0.10 * L, B * 0.56, 0.95, 0.17 * L, { fore: 0.35 }); S.box(0, F + 2.45, 0.16 * L, 1.3, 1.6, 1.8, paint, { aft: 0.3 }); S.pole([0, F + 4.5, -0.07 * L], [0, F + 8, -0.07 * L], 0.09, WHITE); return { head: [[0, F + 8.2, -0.07 * L]], high: [B * 0.32, F + 3.6, -0.12 * L], aft: [0, F + 0.8, 0.49 * L] };
    },
    fishing(S, L, B, tone) {
      const paint = ['#1F5F93', '#A3322A', '#2B6B4A'][tone], F = 2; S.hull(L, full(B, 0.36, 0.25, 0.86), sheer(F, 2.6, 0.5), { paint, deck: '#6E675C', lean: 1.8, deep: 1.4, flare: 0.14 }); S.box(0, F, -0.12 * L, B * 0.74, 2.5, 0.30 * L, WHITE, { fore: 0.3 }); S.panes(0, F + 1.1, -0.12 * L, B * 0.74, 0.65, 0.20 * L); S.box(0, F + 2.5, -0.15 * L, B * 0.60, 2.2, 0.19 * L, WHITE, { fore: 0.35 }); S.panes(0, F + 3.2, -0.15 * L, B * 0.60, 1, 0.19 * L, { fore: 0.35, out: 0.08 }); S.box(0, F + 4.7, -0.15 * L, B * 0.66, 0.15, 0.21 * L, paint);
      S.pole([0, F + 2.4, 0.03 * L], [0, F + 9.5, 0.03 * L], 0.16, '#E3C23B'); S.pole([0, F + 3.4, 0.05 * L], [0, F + 8, 0.36 * L], 0.12, '#E3C23B', 6); for (const q of [-1, 1]) S.pole([q * B * 0.40, F, 0.44 * L], [q * B * 0.40, F + 4.4, 0.44 * L], 0.14, '#E3C23B'); S.pole([-B * 0.40, F + 4.4, 0.44 * L], [B * 0.40, F + 4.4, 0.44 * L], 0.14, '#E3C23B'); S.pole([-B * 0.26, F + 1.2, 0.33 * L], [B * 0.26, F + 1.2, 0.33 * L], 0.95, '#D9571F', 10); S.box(-B * 0.24, F, 0.17 * L, 1.5, 1, 2.2, '#2F6FA8'); S.box(B * 0.24, F, 0.19 * L, 1.5, 0.8, 1.8, '#E8E3D2'); S.pole([0, F + 4.8, -0.17 * L], [0, F + 8.2, -0.17 * L], 0.08, WHITE); return { head: [[0, F + 9.7, 0.03 * L]], high: [B * 0.33, F + 4.1, -0.15 * L], aft: [0, F + 1, 0.5 * L] };
    },
    motor(S, L, B, tone) {
      const band = ['#1F3F66', '#B22A2A', '#1E6A5A'][tone], F = 0.95; S.hull(L, full(B, 0.46, 0.15, 0.9), sheer(F, 0.5), { paint: WHITE, boot: band, deck: '#E6E2D6', lean: 0.8, deep: 0.6, line: 0.16, flare: 0.13 }); S.box(0, F, -0.03 * L, B * 0.72, 0.75, 0.42 * L, WHITE, { fore: 1, side: 0.1 }); S.box(0, F + 0.72, 0.0, B * 0.66, 0.62, 0.30 * L, '#fff', { fore: 0.8, aft: 0.15, side: 0.14, to: undefined }); S.panes(0, F + 0.76, 0.0, B * 0.66, 0.5, 0.30 * L, { fore: 0.7, aft: 0.12, side: 0.06, out: 0.03 }); S.box(0, F + 1.34, 0.03 * L, B * 0.60, 0.09, 0.27 * L, WHITE); for (const q of [-1, 1]) { S.pole([q * 0.4, F, 0.24 * L], [q * 0.4, F + 0.85, 0.24 * L], 0.2, q > 0 ? '#D92B2B' : '#F2B705', 7); S.pole([q * 0.4, F + 0.85, 0.24 * L], [q * 0.4, F + 1.12, 0.24 * L], 0.12, '#D9A98A', 7); } S.box(0, 0.2, 0.5 * L, 0.7, 1.2, 0.6, '#22292E'); return { head: [[0, F + 2, 0.05 * L]], high: [B * 0.3, F + 0.7, -0.2 * L], aft: [0, F + 0.5, 0.5 * L] };
    },
    // a sailing boat far away. Near by, a real one takes her place
    sail(S, L, B, tone) {
      const paint = [WHITE, '#1F3F66', '#7C2A22'][tone], F = 0.105 * L, M = 1.5 * L; S.hull(L, full(B, 0.55, 0.3, 0.75), sheer(F, 0.3), { paint, boot: '#17364F', deck: '#C9A878', lean: 0.6, deep: 0.5, line: 0.1 }); S.box(0, F, -0.03 * L, B * 0.5, 0.45, 0.32 * L, WHITE, { fore: 0.5 }); S.pole([0, F, -0.08 * L], [0, M, -0.08 * L], 0.07, GREY, 5); const a = 0.3; for (const [f, q] of [[1, 0], [-1, 1]]) { const T = [0, M * 0.96, -0.08 * L], m = [[0, F + 1.1, -0.07 * L], [a * L * 0.42, F + 1.2, 0.27 * L], T], j = [[0, F + 0.4, -0.47 * L], [a * L * 0.28, F + 0.7, -0.10 * L], [0, M * 0.90, -0.09 * L]]; for (const e of [m, j]) S.plate(q ? e.slice().reverse() : e, '#FAFAF6'); } return { head: [], high: [0.2, F + 0.6, -0.45 * L], aft: [0, F + 0.4, 0.48 * L] };
    }
  };

  // spec: { length, mast, draft } of your boat: other sailing boats near by are built like her
  SIM.makeShips = function (THREE, yard, air, sea, waves, spec) {
    const root = new THREE.Group(), paint = yard.mat('#fff', { vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), glass = yard.mat('#1A2934', { roughness: 0.12, metalness: 0.25, emissive: '#FFD58C', emissiveIntensity: 0, side: THREE.DoubleSide }), rope = yard.rope, built = new Map(), out = [0, 0, 0], wakes = [], yachts = []; let trawl = null;
    const model = (type, tone) => { const key = type + tone; if (!built.has(key)) { const { length: L, beam: B } = SIM.SHIPS[type], S = shape(THREE), lamps = KINDS[type](S, L, B, tone); built.set(key, { ...S.done(), lamps, L, B }); } return built.get(key); };
    function make(z) {
      const tone = Math.floor(z.seed * 3) % 3, m = model(z.type, tone), g = new THREE.Group(), body = new THREE.Mesh(m.solid, paint); g.add(body); if (m.glass) g.add(new THREE.Mesh(m.glass, glass)); g.scale.set(z.beam / m.B, (z.beam / m.B + z.length / m.L) / 2, z.length / m.L); g.rotation.order = 'YXZ'; root.add(g); z.view = { g, m, tone, rise: 0, tilt: 0, roll: 0 };
      if (z.kind === 'fishing') { if (!trawl) { trawl = new THREE.BufferGeometry(); trawl.setAttribute('position', new THREE.Float32BufferAttribute([-2.6, 6.2, 9, -7, -0.5, 58, 2.6, 6.2, 9, 7, -0.5, 58], 3)); } g.add(new THREE.LineSegments(trawl, rope)); }
    }

    /* ---- lights: a red one to port, a green one to starboard, a white one astern and one or two white ones high up. Each is seen only from its own side, so in the dark they tell how a ship lies */
    const MOST = 420, lp = new Float32Array(MOST * 3), lc = new Float32Array(MOST * 3), lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage)); lg.setAttribute('color', new THREE.BufferAttribute(lc, 3).setUsage(THREE.DynamicDrawUsage));
    const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uDot: { value: 1 }, uDark: { value: 0 } }, vertexShader: 'attribute vec3 color; varying vec3 vC; uniform float uDot; void main() { vC = color; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = uDot * clamp(1400.0 / -p.z + 6.0, 7.0, 30.0); }', fragmentShader: 'precision highp float; varying vec3 vC; uniform float uDark; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, a = smoothstep(0.45, 0.10, d) + 0.35 * smoothstep(1.0, 0.0, d) * smoothstep(1.0, 0.2, d); if (a < 0.01) discard; gl_FragColor = vec4(vC * a * uDark, 1.0); }' }), lamps = new THREE.Points(lg, lm); lamps.frustumCulled = false; lamps.renderOrder = 6; root.add(lamps);
    const RED = [1, 0.10, 0.06], GREEN = [0.05, 1, 0.35], PALE = [1, 0.93, 0.76];

    return {
      root, get count() { return built.size; },
      /* ships: from the engine. boats: the six of the trip. ox, oy: the middle of the picture. night: 0 to 1 */
      update(ships, boats, ox, oy, cam, night, dt, clock) {
        const eye = cam.position, seen = []; glass.emissiveIntensity = 0.95 * clamp(night * 1.6, 0, 1); let n = 0;
        const lamp = (x, y, z, c) => { if (n >= MOST) return; lp[3 * n] = x; lp[3 * n + 1] = y; lp[3 * n + 2] = z; lc[3 * n] = c[0]; lc[3 * n + 1] = c[1]; lc[3 * n + 2] = c[2]; n++; }, dark = night > 0.12;
        for (const z of ships) {
          const x = z.x - ox, y = z.y - oy, far = Math.hypot(x - eye.x, y - eye.z), show = !z.away && far < 17000; z.far = far; if (!show) { if (z.view) z.view.g.visible = false; continue; } if (!z.view) make(z); const { g, m } = z.view, a = z.head * RAD, soft = clamp(26 / z.length, 0.05, 1); g.visible = true; seen.push(z);
          waves.at(x, y, out, Math.max(12, z.length)); const s = Math.sin(a), c = -Math.cos(a), v = z.view, k = Math.min(1, dt * 1.6), fast = z.type === 'motor' ? clamp(z.u / 9, 0, 1) : 0; v.rise += (out[0] * soft - v.rise) * k; v.tilt += (Math.atan(out[1] * s + out[2] * c) * soft - v.tilt) * k; v.roll += (Math.atan(-out[1] * c + out[2] * s) * soft - v.roll) * k;
          g.position.set(x, v.rise + fast * 0.25, y); g.rotation.set(v.tilt + fast * 0.075, -a, -v.roll * 0.7 - z.rate * RAD * (z.type === 'motor' || z.type === 'fast' ? 1.6 : 0.6)); if (z.type === 'sail') { g.scale.x = Math.abs(g.scale.x) * (z.side ? -1 : 1); g.rotation.z += (z.side ? 1 : -1) * 0.24 * Math.sin(Math.min(150, Math.abs(z.twa)) * RAD); }
          if (dark && far < 12000) {
            const sc = g.scale, at = ([p, q, r]) => { const u = p * sc.x, w = r * sc.z; return [x + u * Math.cos(a) - w * Math.sin(a), v.rise + q * sc.y, y + u * Math.sin(a) + w * Math.cos(a)]; }, look = SIM.wrap(Math.atan2(eye.x - x, y - eye.z) / RAD - z.head), L = m.lamps, [hx, hy, hz] = L.high; if (Math.abs(look) < 113 && !(z.kind === 'sail')) for (const p of L.head) lamp(...at(p), PALE); if (look > -1 && look < 113) lamp(...at([Math.abs(hx), hy, hz]), GREEN); if (look < 1 && look > -113) lamp(...at([-Math.abs(hx), hy, hz]), RED); if (Math.abs(look) > 112) lamp(...at(L.aft), PALE);
            if (z.kind === 'fishing') { const [p, q, r] = L.head[0]; lamp(...at([p, q - 0.8, r]), GREEN); lamp(...at([p, q - 1.9, r]), PALE); }      // green over white: she is trawling
          }
        }
        if (dark) for (const c of boats) { if (!c.yacht.root.visible) continue; const b = c.boat, a = b.head * RAD, x = b.x - ox, y = b.y - oy, far = Math.hypot(x - eye.x, y - eye.z), L = spec.length, at = (p, q, r) => [x + p * Math.cos(a) - r * Math.sin(a), b.rise + q, y + p * Math.sin(a) + r * Math.cos(a)], look = SIM.wrap(Math.atan2(eye.x - x, y - eye.z) / RAD - b.head); if (far < 110) continue; if (look > -1 && look < 113) lamp(...at(0.25, 0.14 * L, -0.46 * L), GREEN); if (look < 1 && look > -113) lamp(...at(-0.25, 0.14 * L, -0.46 * L), RED); if (Math.abs(look) > 112) lamp(...at(0, 0.12 * L, 0.48 * L), PALE); if (b.engine && Math.abs(look) < 113) lamp(...at(0, 0.62 * spec.mast, 0), PALE); }
        lamps.visible = n > 0; lg.setDrawRange(0, n); lg.attributes.position.needsUpdate = lg.attributes.color.needsUpdate = true; lm.uniforms.uDark.value = clamp((night - 0.12) * 2.2, 0, 1); lm.uniforms.uDot.value = Math.min(devicePixelRatio || 1, 2);

        // wakes for those near by
        seen.sort((a, b) => a.far - b.far); const near = seen.filter(z => z.far < 3600 && z.u > 1).slice(0, 8); for (const w of wakes) if (w.z && !near.includes(w.z)) { w.z.wake = null; w.z = null; w.w.mesh.visible = false; }
        for (const z of near) { if (!z.wake) { let w = wakes.find(q => !q.z); if (!w) { if (wakes.length > 7) continue; w = { w: SIM.makeWake(THREE, air, sea, 1, { gap: 4.6, long: 330 }) }; root.add(w.w.mesh); wakes.push(w); } w.w.clear(); w.z = z; z.wake = w; } const a = z.head * RAD, q = z.length * 0.46; z.wake.w.update(z.x + Math.sin(a) * q, z.y - Math.cos(a) * q, z.head, z.u, ox, oy, z.beam * (z.type === 'sail' ? 0.9 : 1.15)); }

        // sailing boats near by are real ones, with sails that are trimmed
        const close = seen.filter(z => z.type === 'sail' && z.far < 1500).slice(0, 3); for (const y of yachts) if (y.z && !close.includes(y.z)) { y.z.real = null; y.z = null; y.y.root.visible = false; }
        for (const z of close) {
          if (!z.real) { let y = yachts.find(q => !q.z); if (!y) { if (yachts.length > 2) continue; y = { y: SIM.makeYacht(yard, { length: spec.length, mast: spec.mast, draft: spec.draft }, { color: ['#1F3F66', '#7C2A22', '#2B6B4A'][yachts.length], number: 0, ghost: false }), b: { pitch: 0, heel: 0, blade: 0, luff: 0, sheet: 20, reef: 0, engine: false, moored: false, side: 1, awa: 60, aws: 12, head: 0 } }; root.add(y.y.root); yachts.push(y); } y.z = z; z.real = y; y.b.heel = 0; }
          const { b, y } = z.real, x = Math.abs(z.twa), lean = clamp(19 * Math.pow(z.tws / 15, 1.4) * Math.sin(Math.min(160, x) * RAD), 0, 26); Object.assign(b, { head: z.head, side: z.side, awa: z.twa * 0.8, aws: z.tws + 3, reef: z.tws > 25 ? 2 : z.tws > 18 ? 1 : 0, pitch: z.view.tilt / RAD }); b.heel += ((z.side ? -lean : lean) - b.heel) * Math.min(1, dt / 1.5); b.sheet += (clamp(x < 30 ? 9 : 9.6 + (x * 0.8 - 30) * 0.52, 4, 84) - b.sheet) * Math.min(1, dt / 1.6); z.view.g.visible = false; y.root.visible = true; y.update(b, z.x - ox, z.y - oy, z.view.rise, dt, clock, z.far, night);
        }
      }
    };
  };
})(window.SIM = window.SIM || {});
