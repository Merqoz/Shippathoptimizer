/* Light and air: where the sun is, the colours of the sky, clouds and haze. The sea, the land and the sky dome all use the same few lines of shader code from here,
 * so the water mirrors the sky that you see above it, and the coast fades into the same haze. */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM;

  // height and direction of the sun in degrees, for a time in milliseconds since 1970
  function sunAt(ms, lat, lon) {
    const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * d) * RAD, ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l)), H = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra, p = lat * RAD;
    return { high: Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / RAD, from: (Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(H)) / RAD + 360) % 360 };
  }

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

  SIM.AIR = `
    uniform vec3 uSun, uSunLight, uZenith, uHorizon, uGlow, uCloudLit, uCloudDark; uniform float uCover, uSee, uClock, uStars; uniform vec2 uCloudWay; uniform sampler2D uNoise;
    vec3 skyBase(vec3 d) { float y = max(d.y, 0.0), s = max(dot(d, uSun), 0.0); vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-3.6 * y)); return c + uGlow * (0.30 * pow(s, 5.0) + 0.55 * pow(s, 40.0) + 1.6 * pow(s, 420.0)) * (1.0 - 0.45 * y); }
    vec4 cloudAt(vec3 d) {                                          // rgb: light, a: how much they cover
      float y = d.y; if (y < 0.015) return vec4(0.0); vec2 p = d.xz / (y + 0.10); p = p * 0.10 + uCloudWay;
      float a = texture2D(uNoise, p).r, b = texture2D(uNoise, p * 2.7 + 0.31).g, c = texture2D(uNoise, p * 7.1 + 0.77).r, n = a * 0.60 + b * 0.27 + c * 0.13, m = smoothstep(1.0 - uCover, 1.0 - uCover + 0.24, n);
      vec2 q = p + normalize(uSun.xz + 1e-4) * 0.022; float thick = texture2D(uNoise, q).r * 0.65 + texture2D(uNoise, q * 2.7 + 0.31).g * 0.35, light = clamp(0.95 - 1.5 * (thick - (1.0 - uCover)) , 0.0, 1.0); float s = max(dot(d, uSun), 0.0);
      vec3 l = mix(uCloudDark, uCloudLit, light) + uGlow * pow(s, 9.0) * 0.6 * (1.0 - 0.7 * m); return vec4(l, m * smoothstep(0.015, 0.14, y)); }
    vec3 skyAt(vec3 d) { vec3 c = skyBase(d); vec4 k = cloudAt(d); return mix(c, k.rgb, k.a * 0.93); }
    vec3 haze(vec3 c, vec3 d, float far) { float f = 1.0 - exp(-pow(far / uSee, 1.25)); return mix(c, skyBase(normalize(vec3(d.x, 0.035, d.z))), f); }`;

  // colours for a height of the sun: [height, zenith, horizon, glow, sunlight, cloud lit, cloud dark]
  const DAY = [
    [-12, [.0035, .0065, .016], [.011, .017, .031], [.0, .0, .0], [.055, .07, .10], [.026, .032, .046], [.010, .013, .020]],
    [-5, [.022, .040, .090], [.15, .12, .13], [.20, .09, .04], [.045, .05, .07], [.13, .10, .11], [.045, .045, .06]],
    [0, [.075, .13, .26], [.62, .42, .30], [.95, .42, .14], [.75, .33, .13], [.85, .52, .36], [.24, .20, .22]],
    [6, [.11, .22, .44], [.72, .66, .58], [.90, .56, .26], [2.1, 1.35, .74], [1.25, 1.02, .82], [.42, .42, .46]],
    [16, [.10, .24, .52], [.66, .76, .86], [.62, .52, .38], [3.1, 2.55, 1.95], [1.55, 1.46, 1.34], [.55, .60, .66]],
    [40, [.085, .22, .53], [.60, .76, .92], [.45, .44, .40], [3.9, 3.6, 3.15], [1.85, 1.83, 1.78], [.66, .72, .80]]
  ];
  SIM.makeAir = function (THREE) {
    const u = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uCover: { value: 0.5 }, uSee: { value: 24000 }, uClock: { value: 0 }, uStars: { value: 0 }, uCloudWay: { value: new THREE.Vector2() }, uNoise: { value: noiseTexture(THREE) } }; for (const k of ['uSunLight', 'uZenith', 'uHorizon', 'uGlow', 'uCloudLit', 'uCloudDark']) u[k] = { value: new THREE.Vector3() };
    const air = { uniforms: u, high: 30, from: 180, night: 0, dim: 1 };
    // high: height of the sun, from: where it stands. wind: strong wind brings more cloud
    air.set = (high, from, wind) => {
      air.high = high; air.from = from; let i = 0; while (i < DAY.length - 2 && DAY[i + 1][0] < high) i++; const [a, b] = [DAY[i], DAY[i + 1]], f = clamp((high - a[0]) / (b[0] - a[0]), 0, 1), grey = clamp((wind - 17) / 30, 0, 0.42) * clamp((high + 3) / 8, 0, 1);
      ['uZenith', 'uHorizon', 'uGlow', 'uSunLight', 'uCloudLit', 'uCloudDark'].forEach((n, k) => { const v = [0, 1, 2].map(c => a[k + 1][c] + (b[k + 1][c] - a[k + 1][c]) * f), m = (v[0] + v[1] + v[2]) / 3, g = n === 'uSunLight' || n === 'uGlow' ? 0 : grey; u[n].value.set(...v.map(c => (c + (m - c) * g) * (n === 'uSunLight' ? 1 - 0.45 * grey : 1))); });
      air.night = clamp((-3 - high) / 5, 0, 1); u.uStars.value = air.night; u.uCover.value = clamp(0.36 + (wind - 8) * 0.009, 0.32, 0.62); u.uSee.value = high < -3 ? 15000 : 27000 - 9000 * grey;
      const moon = air.night > 0.5, h = (moon ? 34 : Math.max(high, 1.2)) * RAD, w = (moon ? 205 : from) * RAD; u.uSun.value.set(Math.sin(w) * Math.cos(h), Math.sin(h), -Math.cos(w) * Math.cos(h)).normalize();      // at night the moon gives the light
    };
    // the dome over everything
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: u, vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 vD; ${SIM.AIR}
        float dot3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() { vec3 d = normalize(vD); vec3 c = skyBase(d); float s = dot(d, uSun); vec4 k = cloudAt(d);
          if (uStars > 0.01 && d.y > 0.0) { vec3 q = floor(d * 230.0); float h = dot3(q); vec3 f = fract(d * 230.0) - 0.5; c += step(0.9975, h) * smoothstep(0.30, 0.0, length(f)) * (0.15 + 0.85 * fract(h * 917.0)) * uStars * smoothstep(0.02, 0.25, d.y) * 0.9; }
          c += uSunLight * (uStars > 0.5 ? 7.0 * smoothstep(0.99988, 0.99992, s) : 14.0 * smoothstep(0.99985, 0.99995, s)); c = mix(c, k.rgb, k.a * 0.93); gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` })); dome.frustumCulled = false; dome.renderOrder = -10; air.dome = dome; return air;
  };
  SIM.sunAt = sunAt;
})(window.SIM = window.SIM || {});
