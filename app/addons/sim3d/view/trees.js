/* Trees along the shores near the camera: pines and spruces, and birches that are bare in winter. They stand where the land cover says that there is forest (ground.wood), close together at the
 * edge of the water and further apart inland, where nobody sees the trunks. Further away the land itself is painted and raised as forest (view/land.js). */
(function (SIM) {
  'use strict';
  const { clamp } = SIM, CELL = 64;

  SIM.makeTrees = function (THREE, air, ground, chart, month, { reach = 950, most = 9000, warm = 0 } = {}) {
    let some = most;
    const root = new THREE.Group(), W = chart.w * chart.cell, H = chart.h * chart.cell, winter = [1, 1, .95, .7, .25, 0, 0, 0, .05, .35, .85, 1][month] * (1 - warm);
    /* Four trees are drawn with many small strokes, side by side in one picture: spruce, pine, and two birches, with leaves or bare. Each tree is a flat piece that turns to the eye */
    const PX = 256, PY = 512, picture = (() => {
      const c = document.createElement('canvas'); c.width = PX * 4; c.height = PY; const x = c.getContext('2d'), r = SIM.random(77), line = (pts, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(pts[0], pts[1]); if (pts.length > 4) x.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]); else x.lineTo(pts[2], pts[3]); x.stroke(); }, hsl = (h, q, l) => `hsl(${h} ${q}% ${l}%)`; x.lineCap = 'round';
      // spruce: whorls of hanging branches, long below and short at the top
      { const m = PX / 2; line([m, PY - 2, m, 12], 7, '#3A2C22'); for (let i = 0; i < 150; i++) { const f = i / 150, y = PY * (0.955 - 0.93 * f), L = 108 * Math.pow(1 - f, 0.82) * (0.72 + 0.4 * r()) + 3; for (const side of r() < 0.5 ? [-1, 1] : [1, -1]) { const tip = m + side * L, ty = y + L * (0.16 + 0.16 * r()); line([m, y, m + side * L * 0.5, y - L * 0.02, tip, ty], 2.2, '#2B2A1E'); for (let k = 0; k < 9 + L * 0.30; k++) { const q = Math.pow(r(), 0.8), u = m + side * L * q, v = y + (ty - y) * q * q; line([u, v - 2, u + side * (2 + 5 * r()), v + 5 + 11 * r() * (0.4 + q)], 1.5 + 1.3 * r(), hsl(96 + 34 * r(), 26 + 14 * r(), 9 + 9 * r() + 9 * q * f + 5 * f)); } } } }
      // pine: a bare red trunk, and a crown of round tufts
      { const o = PX, m = o + PX / 2, bend = y => m + 9 * Math.sin(y / 120); for (let y = PY; y > 60; y -= 8) line([bend(y), y, bend(y - 8), y - 8], 10 - 6 * (1 - y / PY), y < PY * 0.6 ? '#7A4A2C' : '#4B382C'); const tufts = Array.from({ length: 64 }, () => { const f = Math.pow(r(), 0.8), y = PY * (0.03 + 0.60 * f), w = 30 + 88 * Math.sin(Math.PI * Math.min(1, 0.16 + 0.80 * f)); return [bend(y) + (r() * 2 - 1) * w, y, 17 + 15 * r()]; }).sort((a, b) => b[1] - a[1]); for (const [u, v, R] of tufts) { line([bend(v + 24), v + 24, (bend(v) + u) / 2, v + 14, u, v], 3, '#5E3E28'); } for (const [u, v, R] of tufts) for (let k = 0; k < 120; k++) { const t = r() * 6.283, q = Math.sqrt(r()) * R, e = u + Math.cos(t) * q * 1.3, g = v + Math.sin(t) * q * 0.62; if (e < o + 3 || e > o + PX - 3) continue; line([e, g, e + Math.cos(t) * 5, g + Math.sin(t) * 3 - 3 * r()], 1.3 + r(), hsl(92 + 36 * r(), 22 + 14 * r(), 11 + 8 * r() + 11 * clamp(-Math.sin(t) * q / R + 0.2, 0, 1))); } }
      // birches: fine branches that hang at the ends
      const birch = (o, leaves) => { const m = o + PX / 2; line([m, PY, m - 6, PY * 0.55, m + 3, PY * 0.10], 7, leaves ? '#A7A299' : '#8B857C'); for (let k = 0; k < 26; k++) { const y = PY * (0.30 + 0.68 * r()); line([m - 5 + 2 * r(), y, m + 3 * r(), y + 1], 2, '#3B3733'); } const twig = (u, v, t, L, w, deep) => { const e = u + Math.cos(t) * L, g = v + Math.sin(t) * L; if (e < o + 4 || e > o + PX - 4 || g < 4) return; line([u, v, e, g], Math.max(w, leaves ? 0.6 : 1.5), deep < 2 ? '#6E675F' : hsl(18 + 16 * r(), 9, 20 + 11 * r())); if (leaves && deep > 1) for (let k = 0; k < 8; k++) { const q = r(), a = u + (e - u) * q + 12 * (r() - 0.5), b = v + (g - v) * q + 12 * (r() - 0.5); x.fillStyle = hsl(80 + 26 * r(), 26 + 14 * r(), 13 + 10 * r() + 7 * (1 - b / PY)); x.beginPath(); x.ellipse(a, b, 2.1 + 1.6 * r(), 1.5 + r(), r() * 3, 0, 7); x.fill(); } if (deep < (leaves ? 5 : 6)) for (let k = 0; k < (deep < 3 ? 3 : 2); k++) twig(e, g, t + (r() - 0.5) * 1.25 + 0.10 * (deep - 1) * Math.sign(Math.cos(t)), L * (0.62 + 0.2 * r()), w * 0.62, deep + 1); }; for (let k = 0; k < 15; k++) { const f = k / 15, side = k % 2 ? 1 : -1; twig(m - 4 + 6 * f, PY * (0.70 - 0.58 * f), -Math.PI / 2 + side * (1.05 - 0.55 * f) * (0.8 + 0.4 * r()), 62 * (1 - 0.55 * f), 3.4 - 2 * f, 1); } }; birch(PX * 2, true); birch(PX * 3, false);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.anisotropy = 4; return t;
    })();
    const u = { ...air.uniforms, uReach: { value: reach }, uBlow: { value: new THREE.Vector3(1, 0, 0) }, uBare: { value: winter }, uPic: { value: picture }, uFlat: { value: 0 } };
    const material = new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, alphaToCoverage: true,
      vertexShader: `attribute vec4 at, look; varying vec2 vQ; varying vec3 vL, vS, vE; varying float vFar; uniform float uReach; uniform vec3 uBlow; ${SIM.AIR}
        void main() {
          vec3 base = (modelMatrix * vec4(at.xyz, 1.0)).xyz, to = cameraPosition - base; float far = length(to.xz), grown = smoothstep(uReach, uReach * 0.84, far); vec2 h = to.xz / max(far, 0.01); vec3 right = vec3(-h.y, 0.0, h.x); float mirror = fract(at.w * 3.7) < 0.5 ? 1.0 : -1.0, high = look.x * grown, wide = look.y * grown;
          float sway = uBlow.z * (0.6 + 0.4 * sin(uClock * (1.3 + 0.5 * fract(at.w * 7.0)) + base.x * 0.05 + base.z * 0.04)) * position.y * position.y * high * 0.022; vec3 w = base + right * (position.x * wide) + vec3(uBlow.x * sway, position.y * high, uBlow.y * sway);
          vQ = vec2((position.x * mirror + 0.5 + look.z) / 4.0, position.y); vec3 n = normalize(right * position.x * 1.7 + vec3(h.x, 0.0, h.y) * 0.55 + vec3(0.0, position.y * 0.7 - 0.1, 0.0)); float inside = mix(0.55, 1.0, position.y); vE = w - cameraPosition; vFar = length(vE);
          vL = (uSunLight * max(dot(n, uSun) * 0.62 + 0.38, 0.0) * 1.15 * sunny(base) * inside + (uZenith * 1.15 + uHorizon * 0.5) * (0.55 + 0.45 * n.y) * inside * 1.1) * (0.80 + 0.45 * look.w); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `precision highp float; varying vec2 vQ; varying vec3 vL, vE; varying float vFar; uniform sampler2D uPic; uniform float uFlat; ${SIM.AIR}
        void main() { vec4 t = texture2D(uPic, vQ); vec2 d = fwidth(vQ) * vec2(1024.0, 512.0); float lod = max(0.0, log2(max(d.x, d.y))), a = t.a * (1.0 + 0.30 * lod), edge = clamp((a - 0.42) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0); if (uFlat > 0.5 ? a < 0.42 : edge < 0.02) discard;
          vec3 c = haze(t.rgb / max(t.a, 0.02) * vL, vE / vFar, vFar); gl_FragColor = vec4(c, uFlat > 0.5 ? 1.0 : edge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); const P1 = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage), P2 = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('at', P1); g.setAttribute('look', P2); g.instanceCount = 0; const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; root.add(mesh);

    // the trees of one square of 64 m, the same every time. Numbers for each: x, y, height of the ground, turn, height, width, which of the four pictures, tone
    const kept = new Map(), EMPTY = new Float32Array(0);
    function grow(i, j) {
      const key = i * 1e5 + j, old = kept.get(key); if (old) return old; const x0 = i * CELL, y0 = j * CELL, rnd = SIM.random(i * 73856093 ^ j * 19349663), out = []; let some = 0; for (const [a, b] of [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]]) some = Math.max(some, ground.wood(x0 + a * CELL, y0 + b * CELL));
      if (some > 0.08) { let sea = false; for (let a = -1; a <= 2 && !sea; a++) for (let b = -1; b <= 2; b++) if (ground.landAt(x0 + a * CELL * 0.75, y0 + b * CELL * 0.75) < 0.5) { sea = true; break; } const n = sea ? 115 : 34;
        for (let k = 0; k < n; k++) { const x = x0 + rnd() * CELL, y = y0 + rnd() * CELL, kind = rnd(), tone = rnd(), big = rnd(), turn = rnd() * 6.2832, w = ground.wood(x, y); if (rnd() > w * 1.35 - 0.16) continue; const h = ground.at(x, y); if (h < 2.2 || h > 420) continue; if (Math.abs(ground.at(x + 5, y) - h) > 6 || ground.town(x, y) > 0.75 && rnd() < 0.8) continue; const birch = rnd() < 0.36 + 0.3 * ground.town(x, y) ? 1 : 0, tall = (birch ? 6.5 : 8.5) * (0.62 + 0.75 * big) * clamp(0.45 + (h - 2) / 9, 0.45, 1) * (0.7 + 0.3 * w); const which = birch ? (rnd() < winter ? 3 : 2) : kind > 0.55 ? 0 : 1; out.push(x, y, h - 0.35, turn, tall * (which ? 1 : 1.15), tall * [0.50, 0.58, 0.60, 0.60][which], which, tone); } }
      const t = out.length ? new Float32Array(out) : EMPTY; if (kept.size > 6000) kept.clear(); kept.set(key, t); return t;
    }
    let cx = 1e9, cy = 1e9, row = null;
    return { root, uniforms: u, get count() { return g.instanceCount; }, again() { kept.clear(); cx = 1e9; row = null; }, fewer() { if (some < most) return false; some = Math.round(most / 3); reach = Math.round(reach * 0.6); u.uReach.value = reach; cx = 1e9; row = null; },
      // x, y: where the camera stands on the chart. lift: as in view/land.js. ms: how long it may work on new squares
      update(x, y, ox, oy, lift, wind, ms = 3) {
        root.position.set(-ox, lift, -oy); const s = Math.hypot(wind[0], wind[1]) || 1; u.uBlow.value.set(wind[0] / s, -wind[1] / s, clamp(s / 22, 0, 2));
        if (!row && Math.hypot(x - cx, y - cy) > 45) { cx = x; cy = y; const R = Math.ceil(reach / CELL), a = Math.floor(x / CELL), b = Math.floor(y / CELL); row = []; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j) * CELL; if (d < reach + CELL && (a + i) >= 0 && (b + j) >= 0 && (a + i) * CELL < W && (b + j) * CELL < H) row.push([d, a + i, b + j]); } row.sort((p, q) => p[0] - q[0]); row.at = 0; }
        if (!row) return; const until = performance.now() + ms; while (row.at < row.length) { const [, i, j] = row[row.at++]; grow(i, j); if (performance.now() > until) return; }
        let n = 0; const A = P1.array, B = P2.array; for (const [, i, j] of row) { const t = kept.get(i * 1e5 + j); if (!t) continue; for (let k = 0; k < t.length && n < some; k += 8, n++) { const o = n * 4; A[o] = t[k]; A[o + 1] = t[k + 2]; A[o + 2] = t[k + 1]; A[o + 3] = t[k + 3]; B[o] = t[k + 4]; B[o + 1] = t[k + 5]; B[o + 2] = t[k + 6]; B[o + 3] = t[k + 7]; } }
        g.instanceCount = n; P1.needsUpdate = P2.needsUpdate = true; row = null;
      } };
  };
})(window.SIM = window.SIM || {});
