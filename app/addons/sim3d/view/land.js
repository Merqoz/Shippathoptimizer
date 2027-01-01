/* The land: the coast is the coast of the planner's chart. Inside the detailed chart the heights come from data/heights.js (Copernicus, 50 m squares), and forest and towns from data/cover.js
 * (ESA WorldCover, 50 m squares). Elsewhere in the world the chart knows only where land is, so there the hills and the woods are made up.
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

  // what grows and stands on the land, see world/cover.py: for squares of 50 m how much is forest and how much is built on, each from 0 to 7
  SIM.readCover = async function (C) { const s = atob(C.data), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return { w: C.w, h: C.h, cell: C.cell, data: new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) }; };

  // range: how far the sea can fall below the coast line of the chart, which is drawn at high water. The ground goes on that far under it
  // relief: real heights from the internet, see view/relief.js
  SIM.makeGround = function (world, heights, towns = [], range = 1.5, cover = null, relief = null) {
    // 0.15 in a town to 1 from about 3 km away. Only for made-up hills
    const cells = new Map(), C = 4000; if (!cover) for (const t of towns) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = (Math.floor(t.x / C) + i) + ' ' + (Math.floor(t.y / C) + j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
    let last = '', list = null; const near = (x, y) => { const k = Math.floor(x / C) + ' ' + Math.floor(y / C); if (k !== last) { last = k; list = cells.get(k); } if (!list) return 9e9; let d = 9e9; for (const t of list) d = Math.min(d, Math.hypot(t.x - x, t.y - y) - 90 * (t.rank || 0)); return d; }, calm = (x, y) => clamp(0.15 + (near(x, y) - 500) / 2600, 0.15, 1);
    const { chart } = world, { w, h, cell, depth } = chart, bumps = SIM.patches(29), rough = (x, y) => SIM.readPatch(bumps, x, y);
    // share of land around a place: 1 inland, 0 at sea, the coast lies at one half
    const landAt = (x, y) => { const u = x / cell - 0.5, v = y / cell - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, at = (a, b) => a < 0 || b < 0 || a >= w || b >= h ? depth[clamp(b, 0, h - 1) * w + clamp(a, 0, w - 1)] === 0 : depth[b * w + a] === 0; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g; };
    const hill = heights ? (x, y) => { const c = heights.cell, u = clamp(x / c - 0.5, 0, heights.w - 1.001), v = clamp(y / c - 0.5, 0, heights.h - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * heights.w + i, d = heights.data; return ((d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + heights.w] * (1 - f) + d[k + heights.w + 1] * f) * g) * heights.step; }
      : (x, y) => {
        if (relief) { const v = relief.at(x, y); if (v === v) return Math.max(0, v); }              // otherwise made up: low at the water, higher from some hundred metres inland, hills where there is land all around, and gentle round a harbour
        let near = 0, inland = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { near += landAt(x + a * 260, y + b * 260) / 4; inland += (landAt(x + a * 800, y + b * 800) + landAt(x + a * 2600, y + b * 2600)) / 8; } const shore = clamp(near * 2 - 1, 0, 1), deep = clamp(inland * 2 - 1, 0, 1);
        return Math.max(0, 5 + 4 * rough(x / 110 + 3, y / 110) + shore * (24 + 18 * rough(x / 420, y / 420)) * (0.5 + 0.5 * calm(x, y)) + deep * deep * (3 - 2 * deep) * 165 * (0.55 + 0.6 * rough(x / 1900 + 7, y / 1900)) * calm(x, y));
      };
    // one of the two numbers of the land cover, smoothly between the squares: 0 to 1
    const part = (x, y, shift) => { const c = cover.cell, u = clamp(x / c - 0.5, 0, cover.w - 1.001), v = clamp(y / c - 0.5, 0, cover.h - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * cover.w + i, d = cover.data, a = d[k] >> shift & 7, b = d[k + 1] >> shift & 7, e = d[k + cover.w] >> shift & 7, q = d[k + cover.w + 1] >> shift & 7; return ((a * (1 - f) + b * f) * (1 - g) + (e * (1 - f) + q * f) * g) / 7; };
    const town = cover ? (x, y) => part(x, y, 3) : (x, y) => clamp(0.9 - near(x, y) / 420, 0, 0.9), wood = cover ? (x, y) => part(x, y, 0) : (x, y) => clamp(0.48 + 0.9 * rough(x / 430 + 5, y / 430) + 0.5 * rough(x / 130, y / 130 + 9) - town(x, y) * 2, 0, 1);
    /* The coast line of the chart is made of squares. Here it is bent by some metres, the same way in the shader of the sea (RAGGED). The pattern comes again after 3200 m */
    const span = Math.max(1, cell / 25), deep = Math.max(3.5 * Math.min(4, span), range + 2), bend = 9 * Math.min(3, span), fine = 4 * Math.min(2, span);
    return { landAt, hill, wood, town, real: !!heights, covered: !!cover, deep, bumps, bend, fine, cell,
      // height above the coast line of the chart in metres; below zero in the sea
      at(x, y) {
        const px = x + bend * rough(x / 50 + 11, y / 50) + fine * rough(x / 12.5, y / 12.5 + 5), py = y + bend * rough(x / 50, y / 50 + 23) + fine * rough(x / 12.5 + 9, y / 12.5), m = landAt(px, py); if (m <= 0) return -deep - 0.5; if (m <= 0.5) return (m - 0.5) * 2 * deep;
        const up = clamp((m - 0.5) * 2, 0, 1), shore = up * 3.5 * Math.min(4, span), flat = 1 - 0.85 * Math.min(1, town(x, y) * 1.6), ridge = 1 - Math.abs(rough(x / 33 + 7, y / 33)) * 2, knob = 1 - Math.abs(rough(x / 11.5, y / 11.5 + 3)) * 2;      // bare rock: backs and knobs, less where houses stand
        return shore + up * (Math.max(0, hill(x, y) - 1) + 0.6) + flat * Math.min(1, up * 2.2) * (1.5 * (rough(x / 23, y / 23) + 0.6 * rough(x / 9, y / 9)) + 1.9 * (ridge * Math.abs(ridge) - 0.1) + 0.75 * (knob * Math.abs(knob) - 0.1));
      } };
  };

  /* lift, range: uniforms: how far the land stands out of the water more than on the chart just now, and how far the sea can fall. tropic: 0 in the north to 1 where no winter comes.
   * The land is cut into squares of 3200 m. Near the camera these are cut into four, and again, down to 400 m with a point every 6 m. */
  SIM.makeLand = function (THREE, air, ground, chart, reach, month, tide, { finest = 400, warm = 0 } = {}) {
    const winter = [0.95, 0.95, 0.9, 0.7, 0.4, 0.1, 0, 0, 0.05, 0.25, 0.6, 0.9][month] * (1 - warm), u = { ...air.uniforms, uTide: tide, uSnow: { value: [330, 350, 420, 620, 900, 1250, 1600, 1700, 1500, 1050, 650, 380][month] + 3000 * warm }, uWinter: { value: winter } };
    const material = new THREE.ShaderMaterial({ uniforms: u,
      vertexShader: 'attribute vec2 kind; varying vec3 vW, vN; varying vec2 vT, vK; varying float vH; void main() { vec4 q = modelMatrix * vec4(position, 1.0); vW = q.xyz; vH = position.y; vN = normal; vT = position.xz + modelMatrix[3].xz; vK = kind; gl_Position = projectionMatrix * viewMatrix * q; }',
      fragmentShader: `precision highp float; varying vec3 vW, vN; varying vec2 vT, vK; varying float vH; uniform float uSnow, uWinter; uniform vec4 uTide; ${SIM.AIR}
        void main() {
          vec3 see = vW - cameraPosition; float far = length(see), h = vH; vec4 a = texture2D(uNoise, vT / 320.0), b = texture2D(uNoise, vT / 64.0), c = texture2D(uNoise, vT / 12.5), d = texture2D(uNoise, vT / 3.125);
          vec3 N = normalize(vN); float steep = 1.0 - N.y, close = 1.0 - smoothstep(60.0, 900.0, far); vec2 bump = (a.ba - 0.5) * 0.30 + (b.ba - 0.5) * 0.45 + ((c.ba - 0.5) * 0.75 + (d.ba - 0.5) * 0.55) * close; N = normalize(N + vec3(bump.x, 0.0, bump.y) * (0.45 + 1.2 * steep));
          vec4 w = texture2D(uNoise, vT / 1600.0 + 0.13); float grain = c.r * 0.55 + d.g * 0.45, fine = mix(0.5, grain, close * 0.8 + 0.2);
          // the rock of the coast: grey, with cracks that hold dark water and a little moss, and pale where it is dry
          float crack = smoothstep(0.07, 0.0, abs(c.g * 0.6 + d.r * 0.4 - 0.5)) * close; vec3 rock = mix(vec3(0.120, 0.117, 0.112), vec3(0.285, 0.275, 0.258), b.r * 0.45 + fine * 0.55) * (1.0 - 0.28 * crack), wet = vec3(0.045, 0.042, 0.035), heath = mix(vec3(0.070, 0.054, 0.027), vec3(0.150, 0.124, 0.066), b.g * 0.6 + fine * 0.4), green = mix(vec3(0.034, 0.055, 0.016), vec3(0.082, 0.108, 0.034), b.g * 0.6 + fine * 0.4);
          vec3 pine = mix(vec3(0.0110, 0.021, 0.0105), vec3(0.036, 0.055, 0.022), fine * 0.7 + b.g * 0.3), leaf = mix(mix(vec3(0.020, 0.036, 0.010), vec3(0.052, 0.080, 0.022), fine), mix(vec3(0.030, 0.023, 0.018), vec3(0.072, 0.056, 0.046), fine), uWinter), wood = mix(pine, leaf, smoothstep(0.46, 0.64, a.g * 0.6 + b.r * 0.4));
          vec3 grass = mix(green, heath, clamp(uWinter * 0.72 + 0.35 * (w.g - 0.5) + smoothstep(90.0, 380.0, h) * 0.35 - vK.y * 0.6, 0.0, 1.0)), col = mix(rock, grass, smoothstep(0.24, 0.62, a.g * 0.30 + b.r * 0.38 + fine * 0.32) * smoothstep(0.44, 0.17, steep) * smoothstep(1.4, 6.5, h + 4.0 * (fine - 0.5)));
          float trees = smoothstep(0.34, 0.62, vK.x + 0.55 * (b.g * 0.55 + fine * 0.45 - 0.5)) * smoothstep(2.0, 5.0, h + 2.0 * (b.r - 0.5)) * smoothstep(0.70, 0.45, steep); col = mix(col, wood, trees * 0.94); col = mix(col, rock * 0.95, smoothstep(0.34, 0.60, steep + (fine - 0.5) * 0.22) * (1.0 - 0.75 * trees));
          // towns: gardens and roads, and from far away, where no single houses are drawn, a speckle of roofs and walls
          col = mix(col, mix(vec3(0.105, 0.104, 0.102), col, 0.55 + 0.45 * smoothstep(0.35, 0.60, b.r)), vK.y * 0.7 * (1.0 - trees)); float speck = texture2D(uNoise, vT / 41.0 + 0.2).r, built = vK.y * smoothstep(3000.0, 7000.0, far); col = mix(col, mix(vec3(0.10, 0.10, 0.105), mix(vec3(0.36, 0.35, 0.33), vec3(0.24, 0.075, 0.05), step(0.55, fract(speck * 7.0))), smoothstep(0.42, 0.60, c.g * 0.6 + speck * 0.4)), clamp(built * 1.1, 0.0, 0.8));
          // between high and low water: black lichen above the line of high water, then grey barnacles, then brown seaweed. Wet where the sea has just been
          float q = (h + 0.35 * (c.r - 0.5) + 0.20 * (d.g - 0.5)) / max(uTide.y, 0.25), up = h + uTide.x; vec3 black = vec3(0.016, 0.016, 0.015), shells = mix(vec3(0.13, 0.125, 0.11), vec3(0.24, 0.235, 0.21), d.g), weed = mix(vec3(0.030, 0.022, 0.006), vec3(0.085, 0.062, 0.016), d.g * 0.7 + c.b * 0.3);
          vec3 belt = mix(weed, shells, smoothstep(-0.62, -0.42, q)); belt = mix(belt, black, smoothstep(-0.16, -0.02, q)); col = mix(belt, col, smoothstep(0.18, 0.62, q * 0.6 + 0.35 * (c.r - 0.5) + 0.10)); col = mix(col, vec3(0.20, 0.135, 0.030), 0.55 * smoothstep(0.55, 0.9, q) * smoothstep(1.7, 1.1, q) * smoothstep(0.52, 0.66, c.g) * close);
          float damp = smoothstep(uTide.z + 0.30, 0.0, up + 0.3 * (c.r - 0.5)); col *= 1.0 - 0.45 * damp; float snow = smoothstep(uSnow - 130.0, uSnow + 170.0, h + 200.0 * (w.r - 0.5) + 130.0 * (a.r - 0.5) + 60.0 * (b.r - 0.5)) * smoothstep(0.62, 0.36, steep) * (1.0 - 0.55 * trees); col = mix(col, vec3(0.80, 0.84, 0.90), snow);
          float sun = max(dot(N, uSun), 0.0) * sunny(vW) * (1.0 - 0.45 * trees * (1.0 - fine)), sky = 0.5 + 0.5 * N.y; vec3 light = uSunLight * sun * 1.05 + mix(uHorizon * 0.42, uZenith * 1.2 + uHorizon * 0.60, sky) * (1.0 - 0.35 * trees * (1.0 - c.g)); vec3 o = col * light; if (damp > 0.01) { vec3 v = -see / far, r = reflect(-v, normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.25))); r.y = abs(r.y); o += damp * (0.02 + 0.5 * pow(1.0 - max(dot(N, v), 0.0), 5.0)) * skyBase(r); }
          gl_FragColor = vec4(haze(o, see / far, far), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });

    const root = new THREE.Group(), areas = new Map(), nets = {}, W = chart.w * chart.cell, H = chart.h * chart.cell, coarse = Math.max(1, chart.cell / 25), least = Math.max(finest, Math.min(1600, 400 * 2 ** Math.round(Math.log2(Math.max(1, coarse / 2))))), CANOPY = 7.5;
    // the triangles of a piece with n squares along a side, and a skirt that hides the gaps between fine and coarse pieces
    function net(n) { if (nets[n]) return nets[n]; const m = n + 1, idx = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * m + i; if ((i + j) % 2) idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); else idx.push(a, a + m, a + m + 1, a, a + m + 1, a + 1); } const rim = []; for (let i = 0; i < n; i++) rim.push(i); for (let j = 0; j < n; j++) rim.push(j * m + n); for (let i = n; i > 0; i--) rim.push(n * m + i); for (let j = n; j > 0; j--) rim.push(j * m); const base = m * m; rim.forEach((a, k) => { const b = rim[(k + 1) % rim.length], c = base + k, d = base + (k + 1) % rim.length; idx.push(a, b, c, b, d, c); }); return nets[n] = { idx: new THREE.BufferAttribute(new Uint32Array(idx), 1), rim }; }
    const anyLand = (x, y, size) => { const c = chart.cell, step = Math.max(1, Math.round(50 / c)), pad = Math.ceil(ground.bend * 1.5 / c) + 1; for (let j = Math.floor(y / c) - pad; j <= (y + size) / c + pad; j += step) for (let i = Math.floor(x / c) - pad; i <= (x + size) / c + pad; i += step) if (i >= 0 && j >= 0 && i < chart.w && j < chart.h && !chart.depth[j * chart.w + i]) return true; return false; };
    function build(x0, y0, size, n) {
      if (!anyLand(x0, y0, size)) return null; const s = size / n, m = n + 1, k = n + 3, e = new Float32Array(k * k), tall = s > 20 ? CANOPY : 0; let top = -99; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const x = x0 + (i - 1) * s, y = y0 + (j - 1) * s; let v = ground.at(x, y); if (tall && v > 3) v += tall * clamp(ground.wood(x, y) * 2 - 0.6, 0, 1); e[j * k + i] = v; if (v > top) top = v; } if (top < -ground.deep) return null;      // far away the tops of the trees are the ground; near the camera real trees stand on it (view/trees.js)
      const { idx, rim } = net(n), pos = new Float32Array((m * m + rim.length) * 3), nor = new Float32Array(pos.length), kind = new Uint8Array((m * m + rim.length) * 2); let p = 0; for (let j = 0, z = 0; j < m; j++) for (let i = 0; i < m; i++, p += 3, z += 2) { const q = (j + 1) * k + i + 1, dx = e[q - 1] - e[q + 1], dy = e[q - k] - e[q + k], l = Math.hypot(dx, 2 * s, dy), x = x0 + i * s, y = y0 + j * s; pos[p] = i * s; pos[p + 1] = e[q]; pos[p + 2] = j * s; nor[p] = dx / l; nor[p + 1] = 2 * s / l; nor[p + 2] = dy / l; if (e[q] > 0) { kind[z] = ground.wood(x, y) * 255; kind[z + 1] = ground.town(x, y) * 255; } }
      rim.forEach((a, i) => { pos[p] = pos[3 * a]; pos[p + 1] = pos[3 * a + 1] - s * 0.7 - 4; pos[p + 2] = pos[3 * a + 2]; nor[p] = nor[3 * a]; nor[p + 1] = nor[3 * a + 1]; nor[p + 2] = nor[3 * a + 2]; kind[2 * (m * m + i)] = kind[2 * a]; kind[2 * (m * m + i) + 1] = kind[2 * a + 1]; p += 3; });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('kind', new THREE.BufferAttribute(kind, 2, true)); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, top / 2, size / 2), Math.hypot(size * 0.75, top)); const o = new THREE.Mesh(g, material); o.matrixAutoUpdate = false; return o;
    }
    const grain = (size, d) => { const n = size < PIECE ? 64 : d < 7200 ? 64 : d < 15000 ? 24 : 10; return coarse > 2 ? clamp(Math.round(size / chart.cell * 2.5), 8, n) : n; };
    // the pieces that one square of 3200 m should be made of, seen from x, y
    function want(x0, y0, size, x, y, smallest, out) { const d = Math.hypot(Math.max(0, x0 - x, x - x0 - size), Math.max(0, y0 - y, y - y0 - size)); if (size > smallest && d < size * 1.15) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) want(x0 + i * size / 2, y0 + j * size / 2, size / 2, x, y, smallest, out); else out.push([x0, y0, size, grain(size, d), d]); return out; }
    let ox = 0, oy = 0, renewed = 0; const put = (o, x, y) => { o.position.set(x - ox, 0, y - oy); o.updateMatrix(); }, drop = z => { if (z.mesh) { root.remove(z.mesh); z.mesh.geometry.dispose(); } };
    return { root, material, get pieces() { let n = 0; for (const A of areas.values()) n += A.have.size; return n; },
      // the heights of this part have changed: its pieces are built again. The old ones stay until then
      renew(x0, y0, x1, y1) { let n = 0; for (const A of areas.values()) for (const [k, z] of [...A.have]) { const s = +k.split(',')[2]; if (z.x < x1 && z.x + s > x0 && z.y < y1 && z.y + s > y0) { A.have.delete(k); A.have.set(`old ${++renewed}`, z); n++; } } return n; },
      origin(x, y) { ox = x; oy = y; for (const A of areas.values()) for (const z of A.have.values()) if (z.mesh) put(z.mesh, z.x, z.y); },
      /* Builds what is missing around a place, the nearest first, at most for "ms" milliseconds. An area changes over when all its new pieces are there. quick: no fine pieces, because the clock runs fast. Gives how many are still to do. */
      update(x, y, ms, quick) {
        const until = performance.now() + ms, R = Math.ceil(reach / PIECE), cx = Math.floor(x / PIECE), cy = Math.floor(y / PIECE), todo = [], smallest = quick ? Math.max(1600, least) : least;
        for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const tx = cx + i, ty = cy + j; if (tx < 0 || ty < 0 || tx * PIECE >= W || ty * PIECE >= H) continue; const d = Math.hypot((tx + 0.5) * PIECE - x, (ty + 0.5) * PIECE - y); if (d > reach) continue; const key = tx + ' ' + ty; let A = areas.get(key); if (!A) areas.set(key, A = { tx, ty, have: new Map(), empty: !anyLand(tx * PIECE, ty * PIECE, PIECE) }); if (A.empty) continue; A.want = want(tx * PIECE, ty * PIECE, PIECE, x, y, smallest, []); let open = 0; for (const q of A.want) { const k = q.slice(0, 4).join(); if (!A.have.has(k)) { open++; todo.push([q[4], q, k, A]); } } A.open = open; if (!open && A.have.size > A.want.length) A.clean = true; }
        todo.sort((a, b) => a[0] - b[0]); let k = 0; for (; k < todo.length; k++) { if (k && performance.now() > until) break; const [, [x0, y0, size, n], key, A] = todo[k], o = build(x0, y0, size, n); if (o) { put(o, x0, y0); o.visible = !A.ready; root.add(o); } A.have.set(key, { mesh: o, x: x0, y: y0 }); if (!--A.open) A.clean = true; }
        for (const [key, A] of areas) { if (A.clean) { A.clean = false; A.ready = true; const keep = new Set(A.want.map(q => q.slice(0, 4).join())); for (const [q, z] of A.have) if (!keep.has(q)) { drop(z); A.have.delete(q); } else if (z.mesh) z.mesh.visible = true; } if (Math.hypot((A.tx + 0.5) * PIECE - x, (A.ty + 0.5) * PIECE - y) > reach * 1.25) { for (const z of A.have.values()) drop(z); areas.delete(key); } }
        return todo.length - k;
      } };
  };

  /* A picture of the surroundings for the shader of the sea: red is how far it is to the land, green how high the land is, blue which squares are land. */
  SIM.makeShore = function (THREE, world, ground) {
    const n = 1024, step = Math.max(25, world.chart.cell / 2), size = n * step, data = new Uint8Array(n * n * 4), t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat), C = world.chart; t.magFilter = t.minFilter = THREE.LinearFilter; let x0 = 1e9, y0 = 1e9;
    return { texture: t, size, get corner() { return [x0, y0]; }, update(x, y) { if (Math.abs(x - x0 - size / 2) < size * 0.22 && Math.abs(y - y0 - size / 2) < size * 0.22) return false; x0 = Math.round((x - size / 2) / step) * step; y0 = Math.round((y - size / 2) / step) * step; for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p += 4) { const u = x0 + (i + 0.5) * step, v = y0 + (j + 0.5) * step, d = u < 0 || v < 0 || u >= C.w * C.cell || v >= C.h * C.cell ? 510 : world.toLand(u, v); data[p] = d >= 510 ? 255 : d / 2; data[p + 1] = d > 0 ? 0 : 255 * Math.sqrt(clamp(ground.hill(u, v) + 3, 0, 1600) / 1600); data[p + 2] = d > 0 || C.cell !== step ? 0 : 255; } t.needsUpdate = true; return true; } };
  };
})(window.SIM = window.SIM || {});
