/* Foam on the sea: where waves break, along the hulls and in their wakes.
 *
 * Two square maps lie on the water round the camera, a fine one and a wide one, and wrap round at their edges. For each picture the graphics card asks at every place: does a wave break here now,
 * does a hull plough through? What was there before stays and dissolves, so a wave that has run on leaves its foam behind, as in nature. How much of the sea is white follows the wind
 * (E. Monahan and I. O'Muircheartaigh, 1980: a share of 0.00000384 times the wind in m/s to the power of 3.41). Which waves break, follows from how sharp their tops are just now.
 *
 * The maps hold: red, foam of this moment; green, what is left of it; blue, water full of air bubbles behind a hull. */
(function (SIM) {
  'use strict';
  const WAVES = 20, TRACKS = 30, NEAR = 128, WIDE = 768, { clamp } = SIM, frac = v => v - Math.floor(v);

  // the height that only a share w of all places with a normal spread reaches (P. Acklam's formula for the tail)
  const rare = w => { const q = Math.sqrt(-2 * Math.log(clamp(w, 1e-9, 0.4))); return q - (2.515517 + 0.802853 * q + 0.010328 * q * q) / (1 + 1.432788 * q + 0.189269 * q * q + 0.001308 * q * q * q); };
  SIM.whiteShare = knots => Math.min(0.3, 3.84e-6 * Math.pow(knots * SIM.MS, 3.41));

  SIM.makeFoam = function (THREE, gl, air, sea, waves, fine) {
    const { pass, half } = air, n = fine ? 512 : 320;

    /* ---------- the pattern: a web of threads round bubbles. The number says how long the foam lasts at that place: the threads are the last that is left ---------- */
    const web = new THREE.WebGLRenderTarget(fine ? 1024 : 512, fine ? 1024 : 512, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); web.texture.anisotropy = 4;
    { const m = pass.mat(`
        uvec2 mixed(uvec2 q) { q = q * 1664525U + 1013904223U; q.x += q.y * 1664525U; q.y += q.x * 1664525U; q ^= q >> 16U; q.x += q.y * 1664525U; q.y += q.x * 1664525U; return q ^ (q >> 16U); }
        vec2 h2(vec2 p) { return vec2(mixed(uvec2(ivec2(p) + 4096))) / 4294967295.0; }
        vec2 cells(vec2 p, float n) { vec2 q = p * n, i = floor(q), f = q - i; float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 e = vec2(x, y), r = e + 0.12 + 0.76 * h2(mod(i + e, n) + n * 7.0) - f; float d = dot(r, r); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return sqrt(vec2(a, b)); }
        float soft(vec2 p, float n) { vec2 q = p * n, i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(mod(i, n)).x, h2(mod(i + vec2(1, 0), n)).x, f.x), mix(h2(mod(i + vec2(0, 1), n)).x, h2(mod(i + 1.0, n)).x, f.x), f.y); }
        float thread(vec2 p, float n, float w) { vec2 c = cells(p, n); return 1.0 - smoothstep(0.0, w, c.y - c.x); }
        void main() { vec2 p = vUv, bend = vec2(soft(p, 7.0) + 0.5 * soft(p, 17.0), soft(p + 0.37, 7.0) + 0.5 * soft(p + 0.37, 17.0)) - 0.75; p += bend * 0.075; float big = soft(p, 5.0) * 0.55 + soft(p, 11.0) * 0.45, t = thread(p, 9.0, 0.30) * 0.50 + thread(p + 0.21, 19.0, 0.38) * 0.44 + thread(p + 0.53, 43.0, 0.5) * 0.26, h = clamp(t * 0.78 + (big - 0.5) * 0.85 + 0.12, 0.0, 1.0);
          float fizz = 1.0 - cells(p + 0.11, 90.0).x; gl_FragColor = vec4(h, big, clamp(fizz * 0.6 + 0.4 * soft(p, 61.0), 0.0, 1.0), 1.0); }`); pass.run(m, web); m.dispose(); }

    /* ---------- the two maps ---------- */
    const map = m => { const t = () => new THREE.WebGLRenderTarget(n, n, { ...half, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); return { size: m, now: t(), then: t(), at: null }; }, maps = [map(NEAR), map(WIDE)];
    const u = { tOld: { value: null }, uNoise: air.uniforms.uNoise, uClock: air.uniforms.uClock, uW: sea.waves.uW, uWs: sea.waves.uWs, uMid: { value: new THREE.Vector2() }, uF0: { value: new THREE.Vector2() }, uF1: { value: new THREE.Vector2() }, uMove: { value: new THREE.Vector2() }, uSize: { value: NEAR }, uDot: { value: 1 }, uFade: { value: new THREE.Vector3(1, 1, 1) }, uBreak: { value: new THREE.Vector2(9, 1) }, uWay: { value: new THREE.Vector2(1, 0) }, uTrack: { value: Array.from({ length: TRACKS }, () => new THREE.Vector4()) }, uKind: { value: Array.from({ length: TRACKS }, () => new THREE.Vector4()) }, uTracks: { value: 0 } };
    const grow = pass.mat(`uniform sampler2D tOld, uNoise; uniform vec2 uMid, uF0, uF1, uMove, uBreak, uWay; uniform vec3 uFade; uniform float uSize, uDot, uClock; uniform vec4 uW[${WAVES}]; uniform vec2 uWs[${WAVES}]; uniform vec4 uTrack[${TRACKS}], uKind[${TRACKS}]; uniform int uTracks;
      vec2 from(vec2 f) { return (fract(vUv - f + 0.5) - 0.5) * uSize; }
      void main() {
        vec2 d1 = from(uF1), d0 = from(uF0), p = uMid + d1, off = abs(uMove + d1 - d0); vec3 was = max(off.x, off.y) > uSize * 0.5 ? vec3(0.0) : texelFetch(tOld, ivec2(gl_FragCoord.xy), 0).rgb * uFade;
        // the tops of the long waves. Groups of them run along, so the same top does not break everywhere
        float top = 0.0; for (int i = 0; i < ${WAVES}; i++) { float keep = smoothstep(2.4, 6.0, uWs[i].y) * (1.0 - smoothstep(0.12, 0.42, uDot / uWs[i].y)); if (keep <= 0.0) continue; vec2 k = uW[i].xy; top += uWs[i].x * length(k) * uW[i].z * keep * cos(dot(k, p) - uW[i].w - 0.30); }
        vec2 r = p - uWay * uClock * 4.0; r = vec2(dot(r, uWay), dot(r, vec2(-uWay.y, uWay.x))); float luck = textureLod(uNoise, r / vec2(51.2, 128.0), 0.0).g * 0.5 + textureLod(uNoise, r / vec2(14.2, 42.7) + 0.4, 0.0).r * 0.5 - 0.5;
        float now = smoothstep(uBreak.x, uBreak.x + uBreak.y, top + luck * 0.20) * (0.80 + 0.20 * smoothstep(0.35, 0.65, luck + 0.5));
        // along the tracks of the hulls. Kind: half the width, how much foam, how much air in the water, how soft the edge is
        float foam = 0.0, airy = 0.0; for (int i = 0; i < ${TRACKS}; i++) { if (i >= uTracks) break; vec4 t = uTrack[i], k = uKind[i]; vec2 e = t.zw - t.xy, q = p - t.xy; float l = length(q - e * clamp(dot(q, e) / max(dot(e, e), 1e-6), 0.0, 1.0)), wide = max(k.x, uDot * 0.7); if (l > wide * 1.3) continue; float in1 = smoothstep(wide * 1.25, wide * (1.0 - k.w), l) * min(1.0, k.x / wide); foam = max(foam, in1 * k.y * (0.72 + 0.56 * (luck + 0.5))); airy = max(airy, in1 * k.z); }
        gl_FragColor = vec4(max(was.r, max(now, foam)), max(was.g, max(max(was.r, now), foam) * 0.86), max(was.b, airy), 1.0);
      }`, u);

    const s = sea.uniforms; Object.assign(s, { uWeb: { value: web.texture }, uFoam1: { value: maps[0].now.texture }, uFoam2: { value: maps[1].now.texture }, uFoamO: { value: new THREE.Vector4() }, uShare: { value: 0 }, uSpeck: { value: 1 } }); sea.mesh.material.defines.FOAM = `vec2(${NEAR}.0, ${WIDE}.0)`; sea.mesh.material.defines.FOAMDOT = `vec2(${(NEAR / n).toFixed(4)}, ${(WIDE / n).toFixed(4)})`; sea.mesh.material.needsUpdate = true;
    // beyond the wide map the white tops are specks of noise that run with the waves. How high the noise gets at which share of the places
    const grain = air.uniforms.uNoise.value.image.data, spread = new Float32Array(6000), rnd = SIM.random(9); for (let i = 0; i < spread.length; i++) spread[i] = (grain[4 * (rnd() * 65536 | 0) + 1] + grain[4 * (rnd() * 65536 | 0)]) / 510; spread.sort();
    const left = new Map(), p = [0, 0]; let turn = 0, owed = 0, owedFast = 0;
    return {
      maps, web, share: 0,
      /* beat: seconds that the waves have run, run: seconds that the boats have sailed. x, y: the camera in the picture; ox, oy: where the middle of the picture lies on the chart.
       * hulls: [{ key, x, y, head, v (m/s), long, wide, wash (0 to 1: how much she churns up), dive (m/s: how fast the bow dips into the sea) }] in metres on the chart */
      update(beat, run, x, y, ox, oy, wind, hulls) {
        const say = s.uFoamO.value; say.set(frac(ox / NEAR), frac(oy / NEAR), frac(ox / WIDE), frac(oy / WIDE));
        // a stretch of track for each hull: her wake, and the foam that the bow throws to both sides
        const T = u.uTrack.value, K = u.uKind.value; let m = 0; const add = (key, px, py, half, foam, airy, soft) => { waves.under(px - ox, py - oy, p); const qx = p[0] + ox, qy = p[1] + oy, old = left.get(key); left.set(key, [qx, qy, turn]); if (!old || foam + airy < 0.02 || m >= TRACKS || Math.hypot(qx - old[0], qy - old[1]) > 90 + 400 * run) return; T[m].set(old[0] - ox, old[1] - oy, qx - ox, qy - oy); K[m++].set(half, Math.min(1, foam), Math.min(1, airy), soft); };
        for (const h of hulls) { const a = h.head * SIM.RAD, fx = Math.sin(a), fy = -Math.cos(a), sx = -fy, sy = fx, go = clamp(h.v / 3.4, 0, 1.5), throws = clamp((h.v - 1.1) / 3.2, 0, 1) * 0.50 + clamp(h.dive * 0.42, 0, 0.9) * clamp(h.v / 2, 0, 1), bow = h.long * 0.40; add(h.key + 'w', h.x - fx * h.long * 0.485, h.y - fy * h.long * 0.485, h.wide * 0.36, go * (0.34 + 0.55 * h.wash), go * (0.45 + 0.55 * h.wash), 0.75); for (const k of [-1, 1]) add(h.key + k, h.x + fx * bow + sx * k * h.wide * 0.40, h.y + fy * bow + sy * k * h.wide * 0.40, Math.max(0.22, h.wide * 0.085) * (1 + throws), throws, throws * 0.4, 0.6); }
        if (turn % 120 === 0) for (const [k, v] of left) if (turn - v[2] > 60) left.delete(k); turn++; u.uTracks.value = m; const w = Math.hypot(wind[0], wind[1]); u.uWay.value.set(wind[0] / (w || 1), -wind[1] / (w || 1)); this.share = s.uShare.value = SIM.whiteShare(w); s.uSpeck.value = spread[Math.floor(spread.length * (1 - Math.min(0.5, this.share * 1.2)) - 1e-6)];
        maps.forEach((q, i) => {
          const dot = q.size / n, cx = x + ox, cy = y + oy, f = [frac(cx / q.size), frac(cy / q.size)], old = q.at || [1e9, 1e9, 0, 0]; let sq = 0.20 * 0.20 * 0.0115; for (let k = 0; k < waves.n; k++) { const l = waves.len[k], keep = smooth(2.4, 6, l) * (1 - smooth(0.12, 0.42, dot / l)); sq += (waves.sharp[k] * waves.k[k] * waves.amp[k] * keep) ** 2 / 2; }
          const sigma = Math.sqrt(sq); u.uBreak.value.set(Math.max(sigma * rare(this.share * 1.25), 0.045), sigma * 0.85 + 1e-4); u.uSize.value = q.size; u.uDot.value = dot; u.uMid.value.set(x, y); u.uF0.value.set(old[2], old[3]); u.uF1.value.set(...f); u.uMove.value.set(clamp(cx - old[0], -1e6, 1e6), clamp(cy - old[1], -1e6, 1e6)); u.uFade.value.set(Math.exp(-beat / 1.5), Math.exp(-beat / 5.5), Math.exp(-run / 34)); q.at = [cx, cy, ...f];
          u.tOld.value = q.now.texture; pass.run(grow, q.then); [q.now, q.then] = [q.then, q.now]; (i ? s.uFoam2 : s.uFoam1).value = q.now.texture;
        });
      }
    };
    function smooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  };

  // how the water reads the maps
  SIM.FOAM = `
    #ifdef FOAM
    uniform sampler2D uWeb, uFoam1, uFoam2; uniform vec4 uFoamO; uniform float uShare, uSpeck;
    vec3 foamAt(vec2 p, vec2 way, float px) { vec2 d = abs(p - cameraPosition.xz); float e = max(d.x, d.y); vec3 c = vec3(0.0); if (e < FOAM.y * 0.5) c = textureLod(uFoam2, p / FOAM.y + uFoamO.zw, clamp(log2(px / FOAMDOT.y), 0.0, 6.0)).rgb * smoothstep(0.5, 0.36, e / FOAM.y); { float out1 = smoothstep(0.34, 0.48, e / FOAM.y); if (out1 > 0.0) { vec2 r = p - way * uClock * 6.0; r = vec2(dot(r, way), dot(r, vec2(-way.y, way.x))); float k = textureLod(uNoise, r / vec2(97.0, 211.0), clamp(log2(px * 1.8), 0.0, 7.0)).g * 0.5 + textureLod(uNoise, r / vec2(31.0, 83.0) + 0.4, clamp(log2(px * 5.0), 0.0, 7.0)).r * 0.5; c.r = max(c.r, out1 * 0.9 * smoothstep(uSpeck, uSpeck + 0.06, k)); } } float n = smoothstep(0.5, 0.34, e / FOAM.x); if (n > 0.0) c = mix(c, textureLod(uFoam1, p / FOAM.x + uFoamO.xy, clamp(log2(px / FOAMDOT.x), 0.0, 6.0)).rgb, n); return c; }
    // how much of a dot is covered when the foam is so dense (0 to 1). x: covered, y: light and dark in it
    vec2 webAt(vec2 p, float dense, float px) { vec2 q = vec2(p.x * 0.819 - p.y * 0.574, p.x * 0.574 + p.y * 0.819); vec3 a = texture2D(uWeb, p / 3.7).rgb, b = texture2D(uWeb, q / 1.37 + 0.3).rgb, e = texture2D(uWeb, q / 23.0).rgb; float wide = smoothstep(0.05, 0.40, px), h = mix(a.r * 0.66 + b.r * 0.34, e.r * 0.72 + e.g * 0.28, wide), t = (1.0 - dense) * 0.92, c = smoothstep(t, t + 0.09 + 0.10 * dense + 0.12 * wide, h); return vec2(max(mix(c, smoothstep(0.05, 0.95, dense) * 0.85, smoothstep(1.2, 5.0, px)), uShare * 1.4 * smoothstep(2.0, 9.0, px)), mix(0.84 + 0.26 * b.b + 0.10 * (a.g - 0.5), 1.0, smoothstep(0.02, 0.20, px))); }
    #endif
  `;
})(window.SIM = window.SIM || {});
