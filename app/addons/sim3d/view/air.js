/* Light and air: sky, clouds, sun, moon, stars and haze. Where they stand and how the air colours their light comes from engine/heaven.js.
 *
 * The sky is drawn into round pictures of all that is above the horizon, by the graphics card: one of clear air, and one with clouds that have depth. The dome over everything, the mirror
 * in the water and the haze before the hills all read from these, so they always fit together. The picture with clouds is renewed a strip at a time, so it costs little. */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM, W = SIM.AIRWORK, TILE = 51.2;                    // TILE: kilometres after which the pattern of the clouds comes again

  /* A square of noise that fits together at the edges, for clouds, foam, rock and ripples. r, g: soft patches; b, a: which way small ripples lean. */
  function noiseTexture(THREE) {
    const n = 256, r = SIM.random(11), out = new Uint8Array(n * n * 4);
    const layer = (cells, grid) => (x, y) => { const u = x / n * cells, v = y / n * cells, i = u | 0, j = v | 0; let f = u - i, g = v - j; f = f * f * f * (f * (f * 6 - 15) + 10); g = g * g * g * (g * (g * 6 - 15) + 10); const a = j * cells + i, b = j * cells + (i + 1) % cells, c = (j + 1) % cells * cells + i, d = (j + 1) % cells * cells + (i + 1) % cells; return (grid[a] * (1 - f) + grid[b] * f) * (1 - g) + (grid[c] * (1 - f) + grid[d] * f) * g; };
    const sum = (from, count, less) => { const l = []; let amp = 1, all = 0; for (let k = 0; k < count; k++) { const c = from << k; l.push([layer(c, Float32Array.from({ length: c * c }, r)), amp]); all += amp; amp *= less; } return (x, y) => l.reduce((s, [f, a]) => s + f(x, y) * a, 0) / all; };
    const A = sum(4, 6, 0.55), B = sum(8, 5, 0.6), C = sum(12, 4, 0.62), H = new Float32Array(n * n), R = new Float32Array(n * n), G = new Float32Array(n * n); const span = a => { let lo = 9, hi = -9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo); };
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { R[i] = A(x, y); G[i] = B(x, y); H[i] = C(x, y); } span(R); span(G); span(H);
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const e = H[y * n + (x + 1) % n] - H[y * n + (x + n - 1) % n], f = H[(y + 1) % n * n + x] - H[(y + n - 1) % n * n + x]; out[4 * i] = R[i] * 255; out[4 * i + 1] = G[i] * 255; out[4 * i + 2] = clamp(127.5 - e * 620, 0, 255); out[4 * i + 3] = clamp(127.5 - f * 620, 0, 255); }
    const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
  }

  // draws one picture into another: a triangle over all of it, and a few lines of shader code
  SIM.makePass = function (THREE, gl) {
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); const mesh = new THREE.Mesh(tri), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); mesh.frustumCulled = false;
    return { mat: (fragmentShader, uniforms = {}, more = {}) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'precision highp float; varying vec2 vUv; ' + fragmentShader, ...more }),
      run(material, target, layer = 0) { const was = gl.getRenderTarget(), auto = gl.autoClear; gl.autoClear = false; mesh.material = material; gl.setRenderTarget(target, layer); gl.render(mesh, cam); gl.setRenderTarget(was); gl.autoClear = auto; } };
  };
  // numbers with 16 bits, which every graphics card can smooth between
  const F32 = new Float32Array(1), I32 = new Int32Array(F32.buffer); SIM.half = v => { F32[0] = v; const x = I32[0], s = x >> 16 & 0x8000, e = (x >> 23 & 255) - 112, m = x & 0x7fffff; return e <= 0 ? e < -10 ? s : s | (m | 0x800000) >> (14 - e) : e >= 31 ? s | 0x7bff : s | e << 10 | m >> 13; };
  function table(THREE, a, w, h) { const o = new Uint16Array(w * h * 4); for (let i = 0; i < w * h; i++) { for (let k = 0; k < 3; k++) o[4 * i + k] = SIM.half(a[3 * i + k]); o[4 * i + 3] = 0x3c00; } const t = new THREE.DataTexture(o, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }

  /* What every material may use. skyBase: clear air, skyAt: with clouds, skySoft: a blurred part of the sky, haze: what the air does to something far away, sunny: 1 in the sun, less in the shadow of a cloud */
  SIM.AIR = `
    uniform vec3 uSun, uSunLight, uZenith, uHorizon; uniform float uCover, uSee, uClock, uStars, uSkyMix, uShade; uniform vec2 uCloudAt; uniform sampler2D uNoise, uAirMap, uSkyA, uSkyB;
    vec2 skyUv(vec3 d) { float y = max(d.y, 0.0); vec2 h = d.xz; if (d.y < 0.0) h *= 1.0 / max(length(h), 1e-4); return h / (1.0 + y) * 0.4925 + 0.5; }
    vec3 skyBase(vec3 d) { return textureLod(uAirMap, skyUv(d), 0.0).rgb; }
    vec4 skyFull(vec3 d) { vec2 q = skyUv(d); return mix(textureLod(uSkyA, q, 0.0), textureLod(uSkyB, q, 0.0), uSkyMix); }
    vec3 skyAt(vec3 d) { return skyFull(d).rgb; }
    vec3 skySoft(vec3 d, float blur) { vec2 q = skyUv(d); return mix(textureLod(uSkyA, q, blur), textureLod(uSkyB, q, blur), uSkyMix).rgb; }
    vec3 haze(vec3 c, vec3 d, float far) { vec3 f = exp(-pow(far / uSee, 1.15) * vec3(0.78, 1.0, 1.34)), h = normalize(vec3(d.x, 0.03, d.z)); return c * f + mix(skyBase(h), skySoft(h, 4.0), 0.35) * (1.0 - f); }
    float coverAt(vec2 km) { vec2 q = km / ${TILE.toFixed(1)} + uCloudAt; float n = textureLod(uNoise, q, 0.0).r * 0.50 + textureLod(uNoise, q * 3.0 + 0.31, 0.0).g * 0.33 + textureLod(uNoise, q * 9.0 + 0.77, 0.0).r * 0.17; return clamp((n - 1.0 + uCover) / 0.26, 0.0, 1.0); }
    float sunny(vec3 p) { if (uShade <= 0.0) return 1.0; vec2 q = (p.xz + uSun.xz / max(uSun.y, 0.16) * 1300.0) / 1000.0; return 1.0 - uShade * smoothstep(0.10, 0.75, coverAt(q)); }`;

  const SKY_LIGHT = `
    uniform sampler2D tLight, tMore; uniform vec3 uA, uB, uToA, uToB, uFloorZ, uFloorH; uniform float uHazy;
    float uOf(float m) { return 0.5 + 0.5 * sign(m) * sqrt(abs(m)); }
    vec3 lampAt(float h, float m) { float r = 6360.0 + h, b = r * m; if (m < 0.0 && b * b > h * (2.0 * 6360.0 + h)) return vec3(0.0); return textureLod(tLight, vec2((uOf(m) * ${W.LW - 1}.0 + 0.5) / ${W.LW}.0, (sqrt(h / 100.0) * ${W.LH - 1}.0 + 0.5) / ${W.LH}.0), 0.0).rgb; }
    vec3 moreAt(float h, float m) { return textureLod(tMore, vec2((uOf(m) * ${W.MW - 1}.0 + 0.5) / ${W.MW}.0, (sqrt(h / 100.0) * ${W.MH - 1}.0 + 0.5) / ${W.MH}.0), 0.0).rgb; }
    float ray(float c) { return 0.0596831 * (1.0 + c * c); } float mie(float c) { float q = 1.64 - 1.6 * c; return 0.1193662 * 0.36 * (1.0 + c * c) / (2.64 * q * sqrt(q)); }
    vec3 air(vec3 d) {
      float y = max(d.y, 0.002), b = 6360.02 * y, l = -b + sqrt(b * b + (6460.0 - 6360.02) * (6460.0 + 6360.02)), was = 0.0, ca = dot(d, uToA), cb = dot(d, uToB); vec2 pr = vec2(ray(ca), ray(cb)), pm = vec2(mie(ca), mie(cb)); vec3 T = vec3(1.0), L = vec3(0.0);
      for (int k = 0; k < 24; k++) { float f = float(k + 1) / 24.0, e = l * f * f, x = (was + e) * 0.5, dt = e - was; was = e; vec3 p = vec3(d.x * x, y * x + 0.02, d.z * x); float h = max(p.y + dot(p.xz, p.xz) / (2.0 * (6360.0 + p.y)), 0.0); vec3 n = normalize(vec3(p.x, 6360.0 + p.y, p.z)); float R = exp(-h / 8.0), M = exp(-h / 1.2) * uHazy, O = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
        vec3 a = R * vec3(5.802e-3, 13.558e-3, 33.1e-3), ex = a + M * 4.44e-3 + O * vec3(0.650e-3, 1.881e-3, 0.085e-3); float m = M * 3.996e-3, ma = dot(n, uToA), mb = dot(n, uToB); vec3 s = exp(-ex * dt), g = (1.0 - s) / max(ex, vec3(1e-7));
        L += T * g * (uA * ((a * pr.x + m * pm.x) * lampAt(h, ma) + (a + m) * moreAt(h, ma)) + uB * ((a * pr.y + m * pm.y) * lampAt(h, mb) + (a + m) * moreAt(h, mb))); T *= s; }
      return L + mix(uFloorH, uFloorZ, 1.0 - exp(-3.6 * y));
    }
    vec3 wayOf(vec2 uv) { vec2 v = (uv - 0.5) / 0.4925; v /= max(1.0, length(v)); float q = dot(v, v); return vec3(2.0 * v.x, 1.0 - q, 2.0 * v.y) / (1.0 + q); }`;

  /* Clouds: a layer between 900 and 2500 metres with flat bottoms and round tops, and thin streaks far above. For each direction the light is followed through the layer, and from every place in
   * a cloud some steps towards the sun, so that one side is bright and the other in shadow. */
  const CLOUDS = `
    uniform highp sampler3D tPuff; uniform sampler2D tOld; uniform vec3 uLampC, uBelow; uniform vec2 uEye; uniform float uKeep, uTurn;
    float shell(float y, float h) { float b = 6360.0 * y; return -b + sqrt(b * b + h * (2.0 * 6360.0 + h)); }
    float body(vec3 p, float z, float cover) { float top = mix(0.30, 1.0, cover), form = smoothstep(0.0, 0.09, z) * smoothstep(top, top * 0.45, z) * cover; if (form < 0.02) return 0.0; float n = textureLod(tPuff, vec3(p.x, p.y * 1.25, p.z) / 3.2 + vec3(uCloudAt.x * 16.0, 0.0, uCloudAt.y * 16.0), 0.0).r; return clamp((n - 1.0 + form) / form, 0.0, 1.0) * smoothstep(0.02, 0.20, form); }
    float torn(vec3 p, float z, float d) { float n = textureLod(tPuff, p / 0.80 + vec3(uCloudAt.x * 64.0, uClock * 0.0006, uCloudAt.y * 64.0), 0.0).g; return clamp((d - n * 0.42 * (1.0 - d)) / 0.80, 0.0, 1.0); }
    float fwd(float c, float g) { float q = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (q * sqrt(q)); }
    vec4 clouds(vec3 d, vec3 back, float jit) {
      float t0 = shell(d.y, 0.90), t1 = shell(d.y, 2.50); if (t0 > 95.0) return vec4(0.0, 0.0, 0.0, 1.0); float span = min(t1 - t0, 16.0), far = 0.0, all = 0.0, T = 1.0, c = dot(d, uSun), gap = span / float(STEPS); vec3 L = vec3(0.0); float pa = 0.35 * fwd(c, 0.72) + 0.65 * fwd(c, -0.12), pb = fwd(c, 0.35);
      for (int i = 0; i < STEPS; i++) {
        float t = t0 + (float(i) + jit) * gap; vec3 p = d * t; float h = p.y + dot(p.xz, p.xz) / 12720.0, z = (h - 0.90) / 1.60; if (z <= 0.0 || z >= 1.0) continue; float cover = coverAt(p.xz + uEye); if (cover < 0.01) continue; vec3 q = vec3(p.x + uEye.x, h, p.z + uEye.y); float s = body(q, z, cover); if (s < 0.01) continue; if (t < 34.0) s = torn(q, z, s); if (s < 0.008) continue;
        float tau = 0.0, l = 0.0, step1 = 0.07; for (int k = 0; k < 5; k++) { l += step1 * 0.5; vec3 e = q + uSun * l; float ze = (e.y - 0.90) / 1.60; if (ze < 1.0 && ze > 0.0) tau += body(e, ze, coverAt(e.xz)) * step1; l += step1 * 0.5; step1 *= 1.75; } tau *= 26.0;
        vec3 sun = uLampC * (0.62 * exp(-tau) * pa + 0.34 * exp(-tau * 0.28) * pb + 0.20 * exp(-tau * 0.07)), sky = mix(uBelow, uZenith * 1.5 + uHorizon * 0.55, smoothstep(0.0, 0.85, z)) * (0.55 + 0.45 * exp(-s * 2.0));
        float ex = s * 26.0, tr = exp(-ex * gap); L += T * (1.0 - tr) * (sun + sky); far += T * (1.0 - tr) * t; all += T * (1.0 - tr); T *= tr; if (T < 0.012) { T = 0.0; break; }
      }
      if (all > 0.0) { far /= all; float f = exp(-pow(far / 46.0, 1.3)) * smoothstep(0.004, 0.03, d.y); L = L * f; T = 1.0 - (1.0 - T) * f; } return vec4(L, T);
    }
    void main() {
      vec3 d = wayOf(vUv); vec3 c = air(d); float T = 1.0; if (d.y > 0.004) {
        // streaks of ice, eight kilometres up
        vec2 p = d.xz * shell(d.y, 8.0), q = ((p + uEye) / 51.2 + uCloudAt) * vec2(1.0, 4.0); float e = textureLod(uNoise, q, 0.0).r * 0.6 + textureLod(uNoise, q * 3.0 + 0.2, 0.0).g * 0.4, thin = smoothstep(0.52, 0.95, e) * 0.50 * smoothstep(0.01, 0.10, d.y) * exp(-length(p) / 130.0); c = mix(c, uLampC * (0.42 + 0.16 * fwd(dot(d, uSun), 0.6)) + uHorizon * 0.42, thin); T *= 1.0 - thin * 0.8;
        float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453 + uTurn * 0.618034); vec4 k = clouds(d, c, jit); c = c * k.a + k.rgb; T *= k.a; }
      vec4 o = vec4(c, T); if (uKeep > 0.0) o = mix(o, texture2D(tOld, vUv), uKeep); gl_FragColor = o;
    }`;

  // the sky as it is drawn for a height of the sun: how bright it looks to eyes that have got used to the light
  const BRIGHT = [[-18, 0], [-12, .005], [-8, .026], [-5, .070], [-2.5, .17], [0, .30], [3, .41], [7, .47], [14, .50], [25, .52], [60, .56]], curve = h => { let i = 0; while (i < BRIGHT.length - 2 && BRIGHT[i + 1][0] < h) i++; const [a, b] = [BRIGHT[i], BRIGHT[i + 1]], f = clamp((h - a[0]) / (b[0] - a[0]), 0, 1); return a[1] + (b[1] - a[1]) * f; };
  const way = (high, from) => { const h = high * RAD, w = from * RAD; return [Math.sin(w) * Math.cos(h), Math.sin(h), -Math.cos(w) * Math.cos(h)]; }, lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  SIM.makeAir = function (THREE, gl, fine, stars) {
    const pass = SIM.makePass(THREE, gl), T1 = W.tables(1), V = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), noise = noiseTexture(THREE), SIZE = fine ? 1024 : 512, half = { type: gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, magFilter: THREE.LinearFilter };
    const map = n => { const t = new THREE.WebGLRenderTarget(n, n, { ...half, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); t.scissorTest = false; return t; }, clear = new THREE.WebGLRenderTarget(192, 192, { ...half, minFilter: THREE.LinearFilter }), maps = [map(SIZE), map(SIZE), map(SIZE)];
    // puffs: a cube of noise that fits together at all sides. red: large and round, green: small
    const cube = new THREE.WebGL3DRenderTarget(64, 64, 64, { depthBuffer: false }); Object.assign(cube.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    { const m = pass.mat(`uniform float uZ; vec3 h3(vec3 p) { uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673U, 3812015801U, 2798796415U); uint n = (q.x ^ q.y ^ q.z) * 1597334673U; return vec3(n * uvec3(1U, 16807U, 48271U) >> 8U) / 16777215.0; }
        float cells(vec3 p, float n) { vec3 q = p * n, i = floor(q), f = q - i; float d = 9.0; for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 e = vec3(x, y, z), r = e + h3(mod(i + e, n)) - f; d = min(d, dot(r, r)); } return 1.0 - min(sqrt(d), 1.0); }
        float soft(vec3 p, float n) { vec3 q = p * n, i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); float s = 0.0; for (int k = 0; k < 8; k++) { vec3 e = vec3(k & 1, k >> 1 & 1, k >> 2 & 1), g = h3(mod(i + e, n)) * 2.0 - 1.0, w = mix(1.0 - f, f, e); s += dot(g, q - i - e) * w.x * w.y * w.z; } return s; }
        void main() { vec3 p = vec3(vUv, uZ); float a = soft(p, 4.0) + 0.5 * soft(p, 8.0) + 0.25 * soft(p, 16.0), w = cells(p, 4.0) * 0.55 + cells(p, 8.0) * 0.28 + cells(p, 16.0) * 0.17, s = clamp(0.5 + a * 0.62, 0.0, 1.0); gl_FragColor = vec4(clamp((mix(s, w, 0.55) - 0.18) / 0.62, 0.0, 1.0), 1.0 - (cells(p, 4.0) * 0.45 + cells(p, 9.0) * 0.33 + cells(p, 18.0) * 0.22), 0.0, 1.0); }`, { uZ: { value: 0 } }); for (let z = 0; z < 64; z++) { m.uniforms.uZ.value = (z + 0.5) / 64; pass.run(m, cube, z); } m.dispose(); }

    const u = { uSun: V(0, 1, 0), uSunLight: V(), uZenith: V(), uHorizon: V(), uCover: { value: 0.5 }, uSee: { value: 24000 }, uClock: { value: 0 }, uStars: { value: 0 }, uShade: { value: 0 }, uCloudAt: { value: new THREE.Vector2() }, uNoise: { value: noise }, uAirMap: { value: clear.texture }, uSkyA: { value: maps[0].texture }, uSkyB: { value: maps[1].texture }, uSkyMix: { value: 1 } };
    const own = { tLight: { value: table(THREE, T1.light, W.LW, W.LH) }, tMore: { value: table(THREE, T1.more, W.MW, W.MH) }, uA: V(), uB: V(), uToA: V(0, 1, 0), uToB: V(0, 1, 0), uFloorZ: V(), uFloorH: V(), uHazy: { value: 1.6 } }, sky = { ...own, tPuff: { value: cube.texture }, tOld: { value: null }, uLampC: V(), uBelow: V(), uEye: { value: new THREE.Vector2() }, uKeep: { value: 0 }, uTurn: { value: 0 }, uSun: u.uSun, uZenith: u.uZenith, uHorizon: u.uHorizon, uCover: u.uCover, uCloudAt: u.uCloudAt, uNoise: u.uNoise, uClock: u.uClock };
    const cover = 'uniform vec3 uSun, uZenith, uHorizon; uniform float uCover, uClock; uniform vec2 uCloudAt; uniform sampler2D uNoise; ' + SIM.AIR.match(/float coverAt[^\n]*/)[0], mAir = pass.mat(SKY_LIGHT + ' void main() { gl_FragColor = vec4(air(wayOf(vUv)), 1.0); }', own), mSky = pass.mat(cover + SKY_LIGHT + CLOUDS, sky, { defines: { STEPS: fine ? 44 : 26 } });
    const air = { uniforms: u, high: 30, from: 180, night: 0, lamp: 'sun', exposure: 0.92, moon: null, pass, half }; let strip = 0, round = 0, cur = 1, old = 0, work = 2, shown = null, blend = 1, moved = 9, place = [0, 0]; const STRIPS = 20;

    /* sun: { high, from } as it is shown, moon: { high, from, lit }, wind: strong wind brings more cloud. */
    air.set = (sun, moon, wind) => {
      const grey = clamp((wind - 17) / 30, 0, 0.42), key = [sun.high.toFixed(2), sun.from.toFixed(1), moon.high.toFixed(1), moon.from.toFixed(1), moon.lit.toFixed(2), wind.toFixed(0)].join(); if (key === shown) return; const jump = Math.abs(sun.high - air.high) + Math.abs(SIM.wrap(sun.from - air.from)) * 0.3; moved = Math.max(moved, jump); shown = key; air.high = sun.high; air.from = sun.from; air.moon = moon;
      const S = way(sun.high, sun.from), M = way(moon.high, moon.from), night = clamp((-3.5 - sun.high) / 6, 0, 1), up = clamp((moon.high + 1) / 7, 0, 1), shine = Math.pow(moon.lit, 1.35) * up * clamp((-4 - sun.high) / 5, 0, 1); air.night = clamp((-3 - sun.high) / 5, 0, 1);
      // how bright the sky is on average, seen from eight sides
      let mean = 0; const look = [[4, 0], [4, 60], [4, 120], [4, 180], [25, 20], [25, 110], [25, 180], [70, 90]].map(([h, a]) => way(h, sun.from + a)); for (const d of look) mean += lum(W.glow(T1, d, S, 14)) / look.length; const K = sun.high < -17 ? 0 : curve(sun.high) / Math.max(mean, 1e-9), Km = 0.62 * shine;      // the moon gives light from the same side of the scale, with eyes that are used to the dark
      const floorZ = [.0050, .0088, .0190], floorH = [.0160, .0235, .0370], f = clamp((2 - sun.high) / 12, 0, 1), sum = d => { const a = K ? W.glow(T1, d, S) : [0, 0, 0], b = Km ? W.glow(T1, d, M) : [0, 0, 0], q = 1 - Math.exp(-3.6 * d[1]); return [0, 1, 2].map(k => a[k] * K + b[k] * Km * [.86, .95, 1.1][k] + f * (floorH[k] + (floorZ[k] - floorH[k]) * q)); };
      const zen = sum(way(80, sun.from + 90)), hor = [45, 110, 180, 250, 315].map(a => sum(way(5, sun.from + a))).reduce((a, b) => a.map((v, k) => v + b[k] / 5), [0, 0, 0]), dull = c => { const m = lum(c); return c.map(v => v + (m * 1.05 - v) * grey * 1.1); }; u.uZenith.value.set(...dull(zen)); u.uHorizon.value.set(...dull(hor));
      const beam = W.beam(T1, sun.high), cloudy = W.through(1.7, S[1], 1), moonlit = sun.high < -2.2; air.lamp = !moonlit ? 'sun' : shine > 0.01 ? 'moon' : 'none'; const B = !moonlit ? beam.map(v => v * K / Math.PI * 0.74 * (1 - 0.35 * grey)) : air.lamp === 'moon' ? W.beam(T1, Math.max(moon.high, 1)).map((v, k) => v * shine * [.066, .079, .104][k]) : [.004, .0055, .008]; u.uSunLight.value.set(...B); u.uSun.value.set(...(!moonlit ? way(Math.max(sun.high, 0.6), sun.from) : air.lamp === 'moon' ? way(Math.max(moon.high, 2), moon.from) : [0.1, 0.99, 0.1])).normalize();
      own.uA.value.setScalar(K); own.uB.value.set(.86 * Km, .95 * Km, 1.1 * Km); own.uToA.value.set(...S); own.uToB.value.set(...M); own.uFloorZ.value.set(...floorZ.map(v => v * f)); own.uFloorH.value.set(...floorH.map(v => v * f)); own.uHazy.value = 1.5 + 2.2 * grey; const C = moonlit && sun.high < -7 ? B.map(v => v * 1.15) : cloudy.map(v => v * Math.min(K, 30) / Math.PI * (1 - 0.35 * grey) * clamp((sun.high + 3.2) / 2.5, 0, 1)); sky.uLampC.value.set(...C); sky.uBelow.value.set(...[0, 1, 2].map(k => u.uHorizon.value.toArray()[k] * 0.50 + B[k] * 0.02));
      u.uStars.value = clamp((-5 - sun.high) / 8, 0, 1); u.uCover.value = clamp(0.40 + (wind - 8) * 0.010, 0.34, 0.70); u.uSee.value = (sun.high < -3 ? 17000 : 30000) - 11000 * grey; u.uShade.value = (air.lamp === 'sun' ? 0.72 * clamp((sun.high - 2) / 9, 0, 1) : air.lamp === 'moon' ? 0.45 : 0); air.exposure = 0.92 + 1.45 * night + (1 - shine) * 0.85 * night;
    };
    /* Renews the pictures of the sky: a strip for each picture on the screen, all of it when the light has jumped, or when you look from another boat far away */
    air.draw = (real, eye) => {
      sky.uEye.value.set(eye.x / 1000, eye.z / 1000);
      if (!shown) return; if (moved > 0.02) pass.run(mAir, clear); const c = u.uCloudAt.value, jump = Math.max(...[c.x - place[0], c.y - place[1]].map(v => Math.abs(v - Math.round(v)))) > 0.02, first = round < 3, all = moved > 2.5 || first || jump; place = [c.x, c.y]; if (all) strip = 0; const many = all ? STRIPS * (first ? 3 - round : 1) : moved > 0.15 ? 5 : 1; moved = 0;
      for (let k = 0; k < many; k++) {
        const t = maps[work], a = Math.floor(strip * SIZE / STRIPS), b = Math.floor((strip + 1) * SIZE / STRIPS); sky.tOld.value = maps[cur].texture; sky.uKeep.value = first ? round / (round + 1) : all || many > 1 ? 0 : 0.6; sky.uTurn.value = round % 16; t.scissorTest = true; t.scissor.set(0, a, SIZE, b - a); t.texture.generateMipmaps = strip === STRIPS - 1; pass.run(mSky, t);
        if (++strip === STRIPS) { strip = 0; round++; [old, cur, work] = [cur, work, old]; u.uSkyA.value = maps[old].texture; u.uSkyB.value = maps[cur].texture; blend = all ? 1 : 0; }
      }
      blend = Math.min(1, blend + Math.max(1 / STRIPS, real * 0.5)); u.uSkyMix.value = blend;
    };

    /* ---------- the dome over everything, with the sun and the moon ---------- */
    const du = { ...u, uSol: V(0, -1, 0), uMoon: V(0, -1, 0), uPole: V(0, 1, 0), uMoonUp: { value: 0 }, uSolUp: { value: 0 }, uTurnE: { value: new THREE.Matrix3() }, uMilk: { value: 0 } };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: du, vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `precision highp float; varying vec3 vD; uniform vec3 uSol, uMoon, uPole; uniform float uMoonUp, uSolUp, uMilk; uniform mat3 uTurnE; ${SIM.AIR}
        float sea(vec2 p, float x, float y, float r, float w) { vec2 q = p - vec2(x, y); q.x /= w; return smoothstep(r * 1.15, r * 0.72, length(q)); }
        void main() { vec3 d = normalize(vD); vec4 k = skyFull(d); vec3 c = k.rgb; float open = k.a * k.a * smoothstep(-0.004, 0.004, d.y);
          // the band of the Milky Way
          if (uMilk > 0.01 && d.y > 0.0) { vec3 e = uTurnE * d; float b = dot(e, vec3(-0.8676661, -0.1980764, 0.4559838)), g = dot(e, vec3(-0.0548756, -0.8734371, -0.4838350)), l = atan(dot(e, vec3(0.4941094, -0.4448296, 0.7469822)), g) / 6.2831853; float n = textureLod(uNoise, vec2(l * 3.0, b * 1.1), 0.0).r * 0.6 + textureLod(uNoise, vec2(l * 9.0, b * 3.3) + 0.3, 0.0).g * 0.4, dust = smoothstep(0.35, 0.75, textureLod(uNoise, vec2(l * 6.0 + 0.5, b * 4.0), 0.0).r) * exp(-b * b * 260.0);
            c += vec3(0.0105, 0.0110, 0.0130) * exp(-b * b * (26.0 + 30.0 * n)) * (0.35 + 0.65 * smoothstep(-0.6, 1.0, g)) * (0.35 + 1.1 * n) * (1.0 - 0.75 * dust) * uMilk * open * smoothstep(0.02, 0.35, d.y); }
          // the sun: dim at the rim
          float s = dot(d, uSol), r = acos(clamp(s, -1.0, 1.0)) / 0.0060; if (r < 1.25 && uSolUp > 0.0) c += uSunLight * 46.0 * smoothstep(1.06, 0.94, r) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - r * r))) * open * uSolUp;
          // the moon, a little larger than in nature. The sun lights her from where it stands, also when it is under the horizon
          float m = dot(d, uMoon); if (m > 0.9998 && uMoonUp > 0.0) { vec3 q = (d - uMoon * m) / 0.0075; float q2 = dot(q, q); if (q2 < 1.1) { vec3 n = normalize(q - uMoon * sqrt(max(0.0, 1.0 - q2))), up = normalize(uPole - uMoon * dot(uPole, uMoon)), right = cross(uMoon, up); vec2 p = vec2(dot(q, right), dot(q, up)); p += (textureLod(uNoise, p * 0.21 + 0.4, 1.0).ba - 0.5) * 0.16;
            float dark = max(max(max(sea(p, .82, .29, .10, 1.), sea(p, .42, .46, .17, 1.)), max(sea(p, .50, .14, .21, 1.1), sea(p, .73, -.10, .15, .8))), max(max(max(sea(p, -.23, .53, .29, 1.), sea(p, -.70, .20, .34, .62)), max(sea(p, -.58, -.41, .12, 1.), sea(p, -.24, -.36, .18, 1.1))), max(sea(p, .52, -.26, .08, 1.), max(sea(p, -.38, -.15, .12, 1.), sea(p, 0., .83, .07, 5.)))));
            float lit = smoothstep(-0.02, 0.22, dot(n, uSol)); c += vec3(1.0, 0.97, 0.90) * (1.0 - 0.42 * dark) * (0.90 + 0.2 * textureLod(uNoise, p * 0.5, 1.0).r) * (lit + 0.010 * uMilk) * smoothstep(1.03, 0.90, sqrt(q2)) * uMoonUp * open; } }
          if (d.y < 0.0) c = mix(c, vec3(0.012, 0.050, 0.065) * (uSunLight * max(uSun.y, 0.05) * 0.4 + uHorizon) + uHorizon * 0.10, smoothstep(0.0, -0.10, d.y));      // the sea, for what mirrors in the hull of a boat
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` })); dome.frustumCulled = false; dome.renderOrder = 9;      // last, so that only the sky that is not hidden is worked out

    /* ---------- the stars ---------- */
    const bytes = atob(stars || ''), n = bytes.length / 6, pos = new Float32Array((n + 4) * 3), tone = new Float32Array((n + 4) * 4), b = i => bytes.charCodeAt(i), unit = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
    for (let i = 0; i < n; i++) { const o = i * 6, d = b(o + 2) | b(o + 3) << 8, v = b(o + 5) / 100 - 0.4, mag = b(o + 4) / 38 - 1.5; pos.set(unit((b(o) | b(o + 1) << 8) / 182, (d > 32767 ? d - 65536 : d) / 364), i * 3); tone.set([clamp(0.72 + 0.42 * v, 0.62, 1.1), clamp(0.92 - 0.10 * Math.abs(v - 0.3), 0.6, 1), clamp(1.18 - 0.48 * v, 0.35, 1.15), mag], i * 4); }
    const sg = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3), Q = new THREE.BufferAttribute(tone, 4); sg.setAttribute('position', P); sg.setAttribute('tone', Q);
    const su = { ...u, uTurnE: du.uTurnE, uLimit: { value: 5 }, uDot: { value: 1 } }, points = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: su,
      vertexShader: `attribute vec4 tone; varying vec3 vC; uniform mat3 uTurnE; uniform float uLimit, uDot; ${SIM.AIR} void main() { vec3 d = position * uTurnE; float y = d.y, seen = smoothstep(uLimit + 0.4, uLimit - 1.6, tone.w); if (y < 0.004 || seen <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        float thick = 1.0 / (y + 0.06), flux = pow(10.0, -0.4 * (tone.w - 1.0 + 0.22 * (thick - 1.0))), wink = 1.0 + 0.42 * min(1.0, 0.10 * thick) * sin(uClock * (7.0 + 5.0 * fract(tone.w * 91.7)) + position.x * 900.0), open = skyFull(d).a; float size = clamp(1.5 + 1.25 * pow(flux, 0.42), 1.5, 5.5); vC = tone.rgb * clamp(pow(flux, 0.62) * 0.95, 0.05, 3.2) * wink * seen * open * open * mix(vec3(1.0, 0.62, 0.36), vec3(1.0), smoothstep(0.0, 0.16, y)); vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(d, 1.0); gl_Position = p.xyww; gl_PointSize = size * uDot; }`,
      fragmentShader: 'precision highp float; varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, a = exp(-d * d * 4.5) * smoothstep(1.0, 0.7, d); if (a < 0.01) discard; gl_FragColor = vec4(vC * a, 1.0); }' })); points.frustumCulled = false; points.renderOrder = -9; points.visible = false;
    let starred = -1e9; air.stars = (ms, lat, lon) => {          // the sky turns with the earth
      const s = du.uSol.value.set(...way(air.high, air.from)), m = air.moon; du.uMoon.value.set(...way(m.high, m.from)); du.uSolUp.value = air.high > -1.2 ? 1 : 0; du.uMoonUp.value = m.high > -1 ? 0.40 + 0.45 * air.night : 0; du.uPole.value.set(0, Math.sin(lat * RAD), -Math.cos(lat * RAD)); const night = u.uStars.value; points.visible = night > 0.01; du.uMilk.value = clamp((-9 - air.high) / 5, 0, 1) * (1 - 0.8 * clamp(m.high / 20, 0, 1) * m.lit);
      // equatorial axes to the picture: x east, y up, z south
      const t = SIM.sidereal(ms, lon) * RAD, p = lat * RAD, ct = Math.cos(t), st = Math.sin(t), cp = Math.cos(p), sp = Math.sin(p); du.uTurnE.value.set(-st, cp * ct, sp * ct, ct, cp * st, sp * st, 0, sp, -cp); su.uLimit.value = -1.5 + 6.9 * night - 1.5 * clamp(m.high / 15, 0, 1) * m.lit * night; su.uDot.value = Math.min(gl.getPixelRatio(), 2);
      if (Math.abs(ms - starred) > 36e5) { starred = ms; SIM.planets(ms).forEach((q, i) => { pos.set(unit(q.ra, q.dec), (n + i) * 3); tone.set([...q.tone, q.mag], (n + i) * 4); }); P.needsUpdate = Q.needsUpdate = true; } return s;
    };
    air.dome = new THREE.Group(); air.dome.add(dome, points);

    /* All that is round a boat, as light: what its paint, steel and windows mirror. Drawn again when the light has changed, and once more when the sky has been renewed after that. Gives a texture for scene.environment */
    let maker = null, round0 = null, lit = null, again = 0; air.around = () => {
      const now = [air.high, air.from, round > 2 ? 1 : 0]; if (lit && Math.abs(now[0] - lit[0]) < (Math.abs(now[0]) < 8 ? 0.6 : 2) && Math.abs(SIM.wrap(now[1] - lit[1])) < 8 && now[2] === lit[2]) { if (!again || round < again) return round0 && round0.texture; again = 0; } else again = round + 1; lit = now; maker = maker || new THREE.PMREMGenerator(gl); const s = new THREE.Scene(), d = new THREE.Mesh(dome.geometry, dome.material), up = du.uSolUp.value, was = round0; d.scale.setScalar(5); d.frustumCulled = false; s.add(d); du.uSolUp.value = 0; round0 = maker.fromScene(s, 0.02, 0.1, 50, { size: 64 }); du.uSolUp.value = up; if (was) was.dispose(); return round0.texture;
    };
    // the same as "sunny" in the shader, for one place: 1 in the sun, less in the shadow of a cloud
    const grain = noise.image.data, pick = (x, y, k) => { const u = ((x % 1) + 1) % 1 * 256 - 0.5, v = ((y % 1) + 1) % 1 * 256 - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, at = (a, b) => grain[(((b + 256) % 256) * 256 + (a + 256) % 256) * 4 + k] / 255; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g; };
    air.sunny = (x, z) => { const s = u.uSun.value, k = 1.3 / Math.max(s.y, 0.16), p = (x / 1000 + s.x * k) / TILE + u.uCloudAt.value.x, q = (z / 1000 + s.z * k) / TILE + u.uCloudAt.value.y, n = pick(p, q, 0) * 0.50 + pick(p * 3 + 0.31, q * 3 + 0.31, 1) * 0.33 + pick(p * 9 + 0.77, q * 9 + 0.77, 0) * 0.17, c = clamp((n - 1 + u.uCover.value) / 0.26, 0, 1), t = clamp((c - 0.10) / 0.65, 0, 1); return 1 - u.uShade.value * t * t * (3 - 2 * t); };
    return air;
  };
})(window.SIM = window.SIM || {});
