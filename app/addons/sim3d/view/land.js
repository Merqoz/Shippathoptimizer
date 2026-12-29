/* The land: the coast is the coast of the planner's chart, the heights come from data/heights.js (Copernicus, 50 m squares) inside the detailed chart.
 * Elsewhere in the world the chart knows only where land is, so there the hills are made up.
 *
 * makeGround gives the height of the ground at any place. makeLand draws it in square pieces of 3200 m, fine near the camera and coarse far away. */
(function (SIM) {
  'use strict';
  const { clamp, mix } = SIM, PIECE = 3200;

  // the packed heights, see world/heights.py in the repository
  SIM.readHeights = async function (H) {
    const s = atob(H.data), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); const b = new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), { w, h } = H, out = new Uint16Array(w * h);
    for (let i = 0, p = 0; i < out.length; i++) { let v = 0, sh = 0, c; do { c = b[p++]; v |= (c & 127) << sh; sh += 7; } while (c & 128); const x = i % w, d = v & 1 ? -(v + 1) / 2 : v / 2; out[i] = d + (x ? out[i - 1] : 0) + (i >= w ? out[i - w] : 0) - (x && i >= w ? out[i - w - 1] : 0); }
    return { w, h, cell: H.cell, step: H.step, data: out };
  };

  SIM.makeGround = function (world, heights, towns = []) {
    // 0.15 in a town to 1 from about 3 km away. Only for made-up hills
    const cells = new Map(), C = 4000; if (!heights) for (const t of towns) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = (Math.floor(t.x / C) + i) + ' ' + (Math.floor(t.y / C) + j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
    let last = '', list = null; const calm = (x, y) => { const k = Math.floor(x / C) + ' ' + Math.floor(y / C); if (k !== last) { last = k; list = cells.get(k); } if (!list) return 1; let d = 9e9; for (const t of list) d = Math.min(d, Math.hypot(t.x - x, t.y - y) - 90 * (t.rank || 0)); return clamp(0.15 + (d - 500) / 2600, 0.15, 1); };
    const { chart } = world, { w, h, cell, depth } = chart, bumps = SIM.patches(29), rough = (x, y) => SIM.readPatch(bumps, x, y);
    // share of land around a place: 1 inland, 0 at sea, the coast lies at one half
    const landAt = (x, y) => { const u = x / cell - 0.5, v = y / cell - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, at = (a, b) => a < 0 || b < 0 || a >= w || b >= h ? depth[clamp(b, 0, h - 1) * w + clamp(a, 0, w - 1)] === 0 : depth[b * w + a] === 0; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g; };
    const hill = heights ? (x, y) => { const c = heights.cell, u = clamp(x / c - 0.5, 0, heights.w - 1.001), v = clamp(y / c - 0.5, 0, heights.h - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * heights.w + i, d = heights.data; return ((d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + heights.w] * (1 - f) + d[k + heights.w + 1] * f) * g) * heights.step; }
      : (x, y) => {                                                                            // made up: low at the water, higher from some hundred metres inland, hills where there is land all around, and gentle round a harbour
        let near = 0, inland = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { near += landAt(x + a * 260, y + b * 260) / 4; inland += (landAt(x + a * 800, y + b * 800) + landAt(x + a * 2600, y + b * 2600)) / 8; } const shore = clamp(near * 2 - 1, 0, 1), deep = clamp(inland * 2 - 1, 0, 1);
        return Math.max(0, 5 + 4 * rough(x / 110 + 3, y / 110) + shore * (24 + 18 * rough(x / 420, y / 420)) * (0.5 + 0.5 * calm(x, y)) + deep * deep * (3 - 2 * deep) * 165 * (0.55 + 0.6 * rough(x / 1900 + 7, y / 1900)) * calm(x, y));
      };
    const span = Math.max(1, cell / 25);
    return { landAt, hill, real: !!heights,
      // height above the water in metres; below zero in the sea
      at(x, y) { const m = landAt(x, y); if (m <= 0) return -4; const shore = (m - 0.5) * 7 * Math.min(4, span), up = clamp((m - 0.5) * 2, 0, 1); if (up <= 0) return shore; return shore + up * (Math.max(0, hill(x, y) - 1) + 1.6 * (rough(x / 23, y / 23) + 0.6 * rough(x / 9, y / 9)) * Math.min(1, up * 1.5) + 0.6); } };
  };

  SIM.makeLand = function (THREE, air, ground, chart, reach, month) {
    const winter = [0.95, 0.95, 0.9, 0.7, 0.4, 0.1, 0, 0, 0.05, 0.25, 0.6, 0.9][month], u = { ...air.uniforms, uSnow: { value: [330, 350, 420, 620, 900, 1250, 1600, 1700, 1500, 1050, 650, 380][month] }, uWinter: { value: winter } };
    const material = new THREE.ShaderMaterial({ uniforms: u,
      vertexShader: 'varying vec3 vW, vN; varying vec2 vT; void main() { vec4 q = modelMatrix * vec4(position, 1.0); vW = q.xyz; vN = normal; vT = position.xz; gl_Position = projectionMatrix * viewMatrix * q; }',
      fragmentShader: `precision highp float; varying vec3 vW, vN; varying vec2 vT; uniform float uSnow, uWinter; ${SIM.AIR}
        void main() {
          vec3 see = vW - cameraPosition; float far = length(see), h = vW.y; vec4 a = texture2D(uNoise, vT / 320.0), b = texture2D(uNoise, vT / 64.0), c = texture2D(uNoise, vT / 12.5), d = texture2D(uNoise, vT / 3.125);
          vec3 N = normalize(vN); float steep = 1.0 - N.y, close = 1.0 - smoothstep(60.0, 900.0, far); vec2 bump = (a.ba - 0.5) * 0.35 + (b.ba - 0.5) * 0.45 + ((c.ba - 0.5) * 0.7 + (d.ba - 0.5) * 0.5) * close; N = normalize(N + vec3(bump.x, 0.0, bump.y) * (0.45 + 1.2 * steep));
          vec4 w = texture2D(uNoise, vT / 1600.0 + 0.13); float grain = c.r * 0.55 + d.g * 0.45, fine = mix(0.5, grain, close * 0.8 + 0.2);
          vec3 rock = mix(vec3(0.115, 0.112, 0.108), vec3(0.27, 0.26, 0.245), b.r * 0.45 + fine * 0.55), wet = vec3(0.045, 0.042, 0.035), heath = mix(vec3(0.070, 0.054, 0.027), vec3(0.150, 0.124, 0.066), b.g * 0.6 + fine * 0.4), green = mix(vec3(0.034, 0.055, 0.016), vec3(0.082, 0.108, 0.034), b.g * 0.6 + fine * 0.4), wood = mix(vec3(0.010, 0.019, 0.010), vec3(0.030, 0.045, 0.019), fine);
          vec3 grass = mix(green, heath, clamp(uWinter * 0.72 + 0.35 * (w.g - 0.5) + smoothstep(120.0, 420.0, h) * 0.3, 0.0, 1.0)), col = mix(rock, grass, smoothstep(0.20, 0.62, a.g * 0.35 + b.r * 0.35 + fine * 0.30) * smoothstep(0.46, 0.18, steep) * smoothstep(1.4, 6.5, h + 4.0 * (fine - 0.5)));
          float trees = smoothstep(0.36, 0.66, w.r * 0.35 + a.r * 0.30 + b.g * 0.20 + fine * 0.15) * smoothstep(4.0, 18.0, h + 8.0 * (b.r - 0.5)) * smoothstep(430.0, 230.0, h + 160.0 * (a.g - 0.5)) * smoothstep(0.56, 0.30, steep); col = mix(col, wood, trees * 0.92); col = mix(col, rock * 0.92, smoothstep(0.34, 0.62, steep + (fine - 0.5) * 0.20));
          col = mix(wet, col, smoothstep(0.35, 1.7, h + 0.9 * (c.r - 0.5))); float snow = smoothstep(uSnow - 130.0, uSnow + 170.0, h + 200.0 * (w.r - 0.5) + 130.0 * (a.r - 0.5) + 60.0 * (b.r - 0.5)) * smoothstep(0.62, 0.36, steep) * (1.0 - 0.55 * trees); col = mix(col, vec3(0.80, 0.84, 0.90), snow);
          float sun = max(dot(N, uSun), 0.0), sky = 0.5 + 0.5 * N.y; vec3 light = uSunLight * sun * 0.95 + mix(uHorizon * 0.35, uZenith * 1.1 + uHorizon * 0.45, sky) * (1.0 - 0.35 * trees * (1.0 - c.g)); vec3 o = col * light;
          gl_FragColor = vec4(haze(o, see / far, far), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });

    const root = new THREE.Group(), have = new Map(), nets = {}, W = chart.w * chart.cell, H = chart.h * chart.cell, coarse = Math.max(1, chart.cell / 25);
    // the triangles of a piece with n squares along a side, and a skirt that hides the gaps between fine and coarse pieces
    function net(n) { if (nets[n]) return nets[n]; const m = n + 1, idx = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * m + i; if ((i + j) % 2) idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); else idx.push(a, a + m, a + m + 1, a, a + m + 1, a + 1); } const rim = []; for (let i = 0; i < n; i++) rim.push(i); for (let j = 0; j < n; j++) rim.push(j * m + n); for (let i = n; i > 0; i--) rim.push(n * m + i); for (let j = n; j > 0; j--) rim.push(j * m); const base = m * m; rim.forEach((a, k) => { const b = rim[(k + 1) % rim.length], c = base + k, d = base + (k + 1) % rim.length; idx.push(a, b, c, b, d, c); }); return nets[n] = { idx: new THREE.BufferAttribute(new Uint32Array(idx), 1), rim }; }
    const anyLand = (x, y) => { const c = chart.cell, step = Math.max(1, Math.round(50 / c)); for (let j = Math.floor(y / c) - 1; j <= (y + PIECE) / c + 1; j += step) for (let i = Math.floor(x / c) - 1; i <= (x + PIECE) / c + 1; i += step) if (i >= 0 && j >= 0 && i < chart.w && j < chart.h && !chart.depth[j * chart.w + i]) return true; return false; };
    function build(tx, ty, n) {
      const x0 = tx * PIECE, y0 = ty * PIECE; if (!anyLand(x0, y0)) return null; const s = PIECE / n, m = n + 1, k = n + 3, e = new Float32Array(k * k); let top = -9; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const v = ground.at(x0 + (i - 1) * s, y0 + (j - 1) * s); e[j * k + i] = v; if (v > top) top = v; } if (top < 0) return null;
      const { idx, rim } = net(n), pos = new Float32Array((m * m + rim.length) * 3), nor = new Float32Array(pos.length); let p = 0; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++, p += 3) { const q = (j + 1) * k + i + 1, dx = e[q - 1] - e[q + 1], dy = e[q - k] - e[q + k], l = Math.hypot(dx, 2 * s, dy); pos[p] = i * s; pos[p + 1] = e[q]; pos[p + 2] = j * s; nor[p] = dx / l; nor[p + 1] = 2 * s / l; nor[p + 2] = dy / l; }
      rim.forEach(a => { pos[p] = pos[3 * a]; pos[p + 1] = pos[3 * a + 1] - s * 0.7 - 4; pos[p + 2] = pos[3 * a + 2]; nor[p] = nor[3 * a]; nor[p + 1] = nor[3 * a + 1]; nor[p + 2] = nor[3 * a + 2]; p += 3; });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(PIECE / 2, top / 2, PIECE / 2), Math.hypot(PIECE * 0.75, top)); const o = new THREE.Mesh(g, material); o.matrixAutoUpdate = false; return o;
    }
    const detail = (d, near) => { const n = d < (near ? 3400 : 2600) ? 128 : d < 7200 ? 64 : d < 15000 ? 16 : 8; return coarse > 2 ? Math.min(n, Math.max(8, Math.round(PIECE / chart.cell * 2))) : n; };
    let ox = 0, oy = 0; const put = (o, tx, ty) => { o.position.set(tx * PIECE - ox, 0, ty * PIECE - oy); o.updateMatrix(); o.updateMatrixWorld(true); };
    return { root, material, get pieces() { return have.size; },
      origin(x, y) { ox = x; oy = y; for (const z of have.values()) if (z.mesh) put(z.mesh, z.tx, z.ty); },
      /* Builds what is missing around a place, the nearest first, at most for "ms" milliseconds. Gives how many are still to do. */
      update(x, y, ms) {
        const until = performance.now() + ms, R = Math.ceil(reach / PIECE), cx = Math.floor(x / PIECE), cy = Math.floor(y / PIECE), todo = [];
        for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const tx = cx + i, ty = cy + j; if (tx < 0 || ty < 0 || tx * PIECE >= W || ty * PIECE >= H) continue; const d = Math.hypot((tx + 0.5) * PIECE - x, (ty + 0.5) * PIECE - y); if (d > reach) continue; const key = tx + ' ' + ty, z = have.get(key), n = detail(d, z && z.n === 128); if (!z || z.mesh !== null && z.n !== n && !(z.n > n && d < 1.15 * (z.n === 64 ? 7200 : 15000))) todo.push([d, tx, ty, n, key]); }
        todo.sort((a, b) => a[0] - b[0]); let k = 0; for (; k < todo.length; k++) { if (k && performance.now() > until) break; const [, tx, ty, n, key] = todo[k], old = have.get(key), o = build(tx, ty, n); if (old && old.mesh) { root.remove(old.mesh); old.mesh.geometry.dispose(); } if (o) { put(o, tx, ty); root.add(o); } have.set(key, { mesh: o, n, tx, ty }); }
        if (have.size > 2600 || k === todo.length) for (const [key, z] of have) if (Math.hypot((z.tx + 0.5) * PIECE - x, (z.ty + 0.5) * PIECE - y) > reach * 1.25) { if (z.mesh) { root.remove(z.mesh); z.mesh.geometry.dispose(); } have.delete(key); }
        return todo.length - k;
      } };
  };

  /* A picture of the surroundings for the shader of the sea: red is how far it is to the land, green how high the land is. */
  SIM.makeShore = function (THREE, world, ground) {
    const n = 1024, step = Math.max(25, world.chart.cell / 2), size = n * step, data = new Uint8Array(n * n * 2), t = new THREE.DataTexture(data, n, n, THREE.RGFormat); t.magFilter = t.minFilter = THREE.LinearFilter; let x0 = 1e9, y0 = 1e9;
    return { texture: t, size, get corner() { return [x0, y0]; }, update(x, y) { if (Math.abs(x - x0 - size / 2) < size * 0.22 && Math.abs(y - y0 - size / 2) < size * 0.22) return false; x0 = Math.round((x - size / 2) / step) * step; y0 = Math.round((y - size / 2) / step) * step; for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p += 2) { const u = x0 + (i + 0.5) * step, v = y0 + (j + 0.5) * step, d = world.toLand(u, v); data[p] = d >= 510 ? 255 : d / 2; data[p + 1] = d > 0 ? 0 : 255 * Math.sqrt(clamp(ground.hill(u, v) + 3, 0, 1600) / 1600); } t.needsUpdate = true; return true; } };
  };
})(window.SIM = window.SIM || {});
