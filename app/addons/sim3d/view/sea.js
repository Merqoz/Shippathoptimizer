/* The sea: a round net of points around the camera, fine near you and coarse at the horizon. The waves are exactly those of the engine (engine/waves.js).
 * Dark patches are the gusts of the engine. White tops come with the wind, foam where the water meets the shore, and the hills mirror in it. */
(function (SIM) {
  'use strict';
  const N = 20, LINES = 22, BOATS = 6, LAMPS = 7;

  // the surface at a place, for everything that floats: the sea itself, wakes and the line of the route
  SIM.WAVES = `
    uniform vec4 uW[${N}]; uniform vec2 uWs[${N}];                // direction and shortness, height, place in the swing | sharpness, length
    vec3 onSea(vec2 p, float gap) { vec3 q = vec3(p.x, 0.0, p.y); for (int i = 0; i < ${N}; i++) { float f = 1.0 - smoothstep(0.12, 0.42, gap / uWs[i].y); if (f <= 0.0) continue; float th = dot(uW[i].xy, p) - uW[i].w, a = uW[i].z * f; q.y += a * cos(th); q.xz -= uWs[i].x * a * normalize(uW[i].xy + 1e-9) * sin(th); } return q; }`;

  SIM.makeSea = function (THREE, air, waves, fine) {
    const u = {
      ...air.uniforms, uW: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uWs: { value: Array.from({ length: N }, () => new THREE.Vector2(0, 1)) }, uCentre: { value: new THREE.Vector2() }, uSize: { value: 1 }, uPix: { value: 0.001 },
      uGust: { value: null }, uGustA: { value: new THREE.Vector4() }, uGustB: { value: new THREE.Vector4() }, uWind: { value: new THREE.Vector4(1, 0, 10, 0.3) },                    // way the wind blows (x, z), knots, how much stronger the gusts are
      uShore: { value: null }, uShoreAt: { value: new THREE.Vector4(0, 0, 1, 0) }, uHigh: { value: 0.3 }, uLandCol: { value: new THREE.Vector3(.05, .06, .04) },
      uLine: { value: Array.from({ length: LINES }, () => new THREE.Vector4()) }, uLineCol: { value: Array.from({ length: LINES }, () => new THREE.Vector4()) }, uLines: { value: 0 },      // the routes, painted on the water: ends of a stretch | colour, metres from the start (below 0: a ghost's route)
      uBoat: { value: Array.from({ length: BOATS }, () => new THREE.Vector4()) }, uBoatV: { value: new Float32Array(BOATS) }, uHull: { value: new THREE.Vector2(5, 1.6) }, uRise: { value: 0 },      // place, sine and cosine of the heading | speed in m/s, below 0: not there
      uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uLampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }, uLamps: { value: 0 }      // lights of lighthouses and lanterns that gleam in the water: place, how far away squared | colour
    };
    // the net: rings that grow by the same share each time
    const around = fine ? 300 : 168, rings = fine ? 330 : 200, grow = Math.pow(46000 / 0.7, 1 / (rings - 1)), pos = new Float32Array((around * rings + 1) * 3), idx = []; let r = 0.7;
    for (let k = 0, p = 3; k < rings; k++, r *= grow) for (let i = 0; i < around; i++, p += 3) { const a = (i + (k % 2) * 0.5) / around * 2 * Math.PI; pos[p] = Math.sin(a) * r; pos[p + 2] = Math.cos(a) * r; }
    for (let i = 0; i < around; i++) idx.push(0, 1 + i, 1 + (i + 1) % around);
    for (let k = 0; k + 1 < rings; k++) for (let i = 0; i < around; i++) { const a = 1 + k * around, b = a + around, j = (i + 1) % around; if (k % 2) idx.push(a + i, b + i, b + j, a + i, b + j, a + j); else idx.push(a + i, b + i, a + j, a + j, b + i, b + j); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: u, side: THREE.DoubleSide,
      vertexShader: `uniform vec2 uCentre; uniform float uSize; varying vec3 vW; varying vec2 vP; ${SIM.WAVES}
        void main() { vec2 p = uCentre + position.xz * uSize; float r = length(position.xz) * uSize; vP = p; vW = onSea(p, r * ${(grow - 1).toFixed(5)}); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: `precision highp float; varying vec3 vW; varying vec2 vP; ${SIM.AIR}
        uniform vec4 uW[${N}]; uniform vec2 uWs[${N}]; uniform float uPix, uHigh; uniform sampler2D uGust, uShore; uniform vec4 uGustA, uGustB, uWind, uShoreAt; uniform vec3 uLandCol;
        uniform vec4 uLine[${LINES}], uLineCol[${LINES}], uBoat[${BOATS}]; uniform float uBoatV[${BOATS}]; uniform int uLines; uniform vec2 uHull; uniform float uRise; uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampCol[${LAMPS}]; uniform int uLamps;
        float patchAt(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(uGust, (i + f + 0.5) / 64.0).r * 2.0 - 1.0; }
        vec2 shoreAt(vec2 p) { vec2 q = (p - uShoreAt.xy) / uShoreAt.z; if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec2(1.0, 0.0); return texture2D(uShore, q).rg; }
        void main() {
          float churn = 0.0, under = 0.0; for (int i = 0; i < ${BOATS}; i++) { float v = uBoatV[i]; if (v < 0.0) continue; vec2 d = vW.xz - uBoat[i].xy; if (dot(d, d) > 900.0) continue; float a = dot(d, vec2(uBoat[i].z, -uBoat[i].w)) / uHull.x, r = abs(dot(d, vec2(uBoat[i].w, uBoat[i].z))), w = uHull.y * (a > -0.24 ? 1.0 - pow(max(a + 0.24, 0.0) / 1.24, 2.1) : 1.0 - 0.24 * pow((-a - 0.24) / 0.76, 2.0));
            if (i == 0 && abs(a) < 0.95 && r < w * 0.9 && vW.y > uRise + 0.32) discard; float go = clamp(v / 3.2, 0.0, 1.3), e = r - w; if (a < 1.02 && a > -1.05) { churn = max(churn, smoothstep(0.42 + 0.35 * go, 0.0, e) * go * 0.95); under = max(under, smoothstep(1.3, 0.0, e)); }
            float back = (1.0 - a) * uHull.x; if (back > 0.0 && back < 26.0) { float arm = r - uHull.y * 0.30 - back * 0.27; churn = max(churn, smoothstep(0.32 + back * 0.022, 0.0, abs(arm)) * go * go * 0.42 * (1.0 - back / 26.0)); } }
          vec3 see = cameraPosition - vW; float far = length(see); vec3 V = see / far; float px = far * uPix / max(abs(V.y), 0.05);
          vec2 lean = vec2(0.0); float fold = 0.0, cap = 0.0, lost = 0.0;
          for (int i = 0; i < ${N}; i++) { float f = 1.0 - smoothstep(0.14, 0.60, px / uWs[i].y); vec2 k = uW[i].xy; float ka = length(k) * uW[i].z; lost += ka * ka * 0.5 * (1.0 - f * f); if (f <= 0.0) continue; float th = dot(k, vP) - uW[i].w; lean -= k * uW[i].z * f * sin(th); float up = uWs[i].x * ka * f * cos(th); fold += up; cap += up * smoothstep(5.0, 11.0, uWs[i].y); }
          float gust = 0.62 * patchAt(vP * uGustA.z + uGustA.xy) + 0.38 * patchAt(vP * uGustB.z + uGustB.xy), wind = uWind.z * (1.0 + uWind.w * gust), puff = smoothstep(0.15, 0.8, gust);
          vec2 way = uWind.xy, side = vec2(-way.y, way.x); vec2 s = shoreAt(vP); float land = s.r * 510.0;
          // small ripples, which make the sea rough in the gusts
          float rough = clamp(0.020 + 0.0072 * wind, 0.02, 0.26) * (1.0 + 0.45 * puff); vec2 a1 = texture2D(uNoise, vP / 6.4 - way * uClock * 0.115).ba - 0.5, a2 = texture2D(uNoise, vP.yx / 16.0 + side * 0.3 - way.yx * uClock * 0.07).ba - 0.5, a3 = texture2D(uNoise, vP / 64.0 - way * uClock * 0.022 + 0.37).ba - 0.5;
          float n1 = 1.0 - smoothstep(0.004, 0.028, px / 6.4), n2 = 1.0 - smoothstep(0.004, 0.028, px / 16.0), n3 = 1.0 - smoothstep(0.004, 0.030, px / 64.0); lean += (a1 * n1 * 1.3 + a2 * n2 * 1.3 + a3 * n3 * 1.2) * rough * 2.0; lost += rough * rough * (0.05 + 0.30 * (1.0 - n1) + 0.30 * (1.0 - n2) + 0.25 * (1.0 - n3));
          vec3 N = normalize(vec3(-lean.x, 1.0 - 0.7 * fold, -lean.y)); float see0 = max(dot(N, V), 0.02), sig = sqrt(lost);
          float F = 0.02 + 0.98 * pow(1.0 - see0, 5.0 * exp(-2.69 * sig)) / (1.0 + 22.7 * pow(sig, 1.5));
          vec3 R = reflect(-V, N); R.y = abs(R.y) + sig * 0.35; R = normalize(R); vec3 mirror = skyAt(R);
          #ifdef HILLS
          { float t = 60.0; for (int i = 0; i < 7; i++) { vec3 q = vW + R * t; float h = shoreAt(q.xz).g; h = h * h * 1600.0; if (h > q.y && h > 1.0) { vec3 c = uLandCol * (0.5 + 0.5 * smoothstep(0.0, 400.0, h)); mirror = mix(mirror, haze(c, R, t + far), 0.88 * smoothstep(0.0, 14.0 + t * 0.03, h - q.y) * (1.0 - smoothstep(0.02, 0.20, sig))); break; } t *= 2.0; } }
          #endif
          // light that comes back out of the water: green where the sun shines through the tops
          float top = clamp(vW.y / max(uHigh, 0.25) * 0.8 + 0.35, 0.0, 1.4), through = pow(max(dot(V.xz, -normalize(uSun.xz + 1e-4)), 0.0), 3.0) * (1.0 - V.y); vec3 light = uSunLight * max(uSun.y, 0.05) * 0.32 + (uZenith + uHorizon) * 0.5;
          vec3 deep = mix(vec3(0.007, 0.046, 0.066), vec3(0.009, 0.054, 0.070), puff * 0.5), green = vec3(0.020, 0.125, 0.115); vec3 body = light * (deep * (1.0 + 1.1 * smoothstep(0.60, 1.0, V.y)) + green * (0.10 + 0.55 * top * top * (0.25 + through)) * clamp(uHigh, 0.15, 1.0)); body *= 1.0 + 2.6 * clamp(dot(lean, normalize(uSun.xz + 1e-4)), -0.22, 0.30) * smoothstep(0.55, 0.95, V.y); float shallow = exp(-land / 26.0); body = mix(body, light * vec3(0.06, 0.17, 0.15), shallow * 0.75);
          vec3 c = mix(body, mirror, F) * (1.0 - 0.16 * puff * (1.0 - F));
          // the glitter of the sun or the moon
          vec3 H = normalize(V + uSun); float nh = max(dot(N, H), 0.001), s2 = 0.0009 + lost * 1.25, t2 = (1.0 - nh * nh) / (nh * nh), D = exp(-t2 / (2.0 * s2)) / (6.2832 * s2 * nh * nh * nh * nh), Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0); c += uSunLight * min(D * Fh * 0.25 / max(see0, 0.12), 26.0) * step(0.0, uSun.y) * (1.0 - smoothstep(0.80, 0.98, V.y));
          for (int i = 0; i < ${LAMPS}; i++) { if (i >= uLamps) break; vec3 D2 = uLamp[i].xyz - vW; float q = dot(D2, D2), h1 = max(dot(N, normalize(V + D2 / sqrt(q))), 0.001), w2 = 0.0008 + lost * 0.5, e2 = (1.0 - h1 * h1) / (h1 * h1); c += uLampCol[i] * min(uLamp[i].w / (q + 900.0), 4.0) * min(exp(-e2 / (2.0 * w2)) / (6.2832 * w2) * F * 0.014 / max(see0, 0.12), 1.25); }
          // foam
          float lace = texture2D(uNoise, vP / 12.8 - way * uClock * 0.012).r * 0.55 + texture2D(uNoise, vP / 3.2 + 0.4).g * 0.45, blow = clamp((wind - 11.0) / 26.0, 0.0, 1.0), soft = smoothstep(0.10, 0.9, px);
          // some of the tops break: the patches run along with the waves. What they leave behind stays in place and dissolves
          vec2 rp = vP - way * uClock * 5.0; float run = texture2D(uNoise, rp / vec2(64.0, 51.2)).g * 0.5 + texture2D(uNoise, vec2(rp.x * 0.6 + rp.y * 0.8, rp.y * 0.6 - rp.x * 0.8) / 83.0).r * 0.5, edge = mix(0.74, 0.32, sqrt(blow)) - 0.10 * gust, breaks = blow > 0.0 ? smoothstep(edge, edge + 0.14, cap + (run - 0.5) * 0.95) : 0.0, rest = blow * smoothstep(0.62, 0.86, texture2D(uNoise, vec2(vP.x * 0.8 - vP.y * 0.6, vP.x * 0.6 + vP.y * 0.8) / 71.0 + 0.6).r * 0.45 + run * 0.55 + 0.25 * cap);
          float white = breaks * mix(smoothstep(0.26, 0.52, lace), 0.75, soft) + rest * smoothstep(0.50, 0.70, lace) * 0.45 * (1.0 - smoothstep(0.06, 0.35, px));
          float streak = texture2D(uNoise, vec2(dot(vP, way) / 160.0, dot(vP, side) / 9.143)).r; white += smoothstep(0.70, 0.95, streak) * smoothstep(26.0, 42.0, wind) * 0.5 * lace * (1.0 - smoothstep(0.12, 0.45, px)); white = mix(white, blow * blow * 0.08, smoothstep(0.8, 5.0, px));
          float swash = 9.0 + 5.0 * sin(uClock * 0.7 + 9.0 * texture2D(uNoise, vP / 128.0).r) + 14.0 * min(uHigh, 1.5); white = max(white, smoothstep(swash, swash * 0.25, land) * smoothstep(0.30, 0.62, lace) * 0.85 * step(0.5, uShoreAt.w)); 
          c *= 1.0 - 0.38 * under; white = max(white, churn * smoothstep(0.22, 0.60, lace + 0.25 * churn));
          for (int i = 0; i < ${LINES}; i++) { if (i >= uLines) break; vec4 q = uLine[i]; vec2 e = q.zw - q.xy, d = vP - q.xy; float l = dot(e, e), f = clamp(dot(d, e) / l, 0.0, 1.0), r = length(d - e * f), at = uLineCol[i].w, mine = step(0.0, at), w = mix(0.45, 0.85, mine) + 0.9 * far * uPix; float on = smoothstep(w, w * 0.6, r); if (on <= 0.0) continue;
            float m = abs(at) + f * sqrt(l), arrow = mix(1.0, 0.55 + 0.45 * step(0.5, fract((m + r * 1.5 - uClock * 7.0) / 26.0)), (1.0 - smoothstep(1.5, 5.0, px)) * mine); c = mix(c, uLineCol[i].rgb * (0.30 + 0.70 * min(light.g * 1.6, 1.3)), on * arrow * mix(0.36, 0.66, mine) * (1.0 - smoothstep(4000.0, 9000.0, far))); }
          c = mix(c, light * 1.35 * vec3(0.92, 0.96, 1.0), clamp(white, 0.0, 1.0) * 0.9);
          gl_FragColor = vec4(haze(c, -V, far), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }); m.defines = fine ? { HILLS: 1 } : {};
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -2;
    const patch = new THREE.DataTexture(new Uint8Array(SIM.NOISE * SIM.NOISE), SIM.NOISE, SIM.NOISE, THREE.RedFormat); patch.wrapS = patch.wrapT = THREE.RepeatWrapping; patch.magFilter = patch.minFilter = THREE.LinearFilter; u.uGust.value = patch;
    const sea = { LINES, BOATS, LAMPS, mesh, uniforms: u, waves: { uW: u.uW, uWs: u.uWs } };
    sea.gusts = noise => { for (let i = 0; i < noise.length; i++) patch.image.data[i] = Math.round((noise[i] + 1) * 127.5); patch.needsUpdate = true; };
    // world: the engine's world, ox, oy: where the middle of the picture lies on the chart
    sea.update = (camera, world, wind, more, ox, oy, clock, pix) => {
      for (let i = 0; i < N; i++) { u.uW.value[i].set(waves.kx[i], waves.ky[i], waves.amp[i], waves.phase[i]); u.uWs.value[i].set(waves.sharp[i], waves.len[i]); }
      u.uCentre.value.set(camera.position.x, camera.position.z); u.uSize.value = Math.max(1, camera.position.y / 9); u.uPix.value = pix; u.uClock.value = clock % 3200; u.uHigh.value = waves.high; const s = Math.hypot(wind[0], wind[1]) || 1; u.uWind.value.set(wind[0] / s, -wind[1] / s, s, more);
      const fit = (v, l, add) => ((v / l + add) % SIM.NOISE + SIM.NOISE) % SIM.NOISE, [a, b] = world.drift; u.uGustA.value.set(fit(ox - a, world.SMALL, 0), fit(oy - b, world.SMALL, 0), 1 / world.SMALL, 0); u.uGustB.value.set(fit(ox - a, world.LARGE, 17.3), fit(oy - b, world.LARGE, 5.1), 1 / world.LARGE, 0);
    };
    return sea;
  };
})(window.SIM = window.SIM || {});
