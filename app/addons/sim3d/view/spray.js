/* Spray: when the bow dips into a wave, water flies up on both sides, and the wind takes it along. Each drop that is drawn stands for a small cloud of them. How hard the bow dips comes from the engine (boat.dive). */
(function (SIM) {
  'use strict';
  const MOST = 1600, { RAD, clamp } = SIM;

  SIM.makeSpray = function (THREE, air) {
    const at = new Float64Array(MOST * 3), go = new Float32Array(MOST * 3), life = new Float32Array(MOST), long = new Float32Array(MOST), wide = new Float32Array(MOST), pos = new Float32Array(MOST * 3), look = new Float32Array(MOST * 3), r = SIM.random(77); let next = 0, alive = 0;
    const g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), Q = new THREE.BufferAttribute(look, 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', P); g.setAttribute('look', Q); g.setDrawRange(0, 0);
    const u = { ...air.uniforms, uTall: { value: 900 } }, m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: 'attribute vec3 look; varying vec3 vL; varying vec3 vW; uniform float uTall; void main() { vL = look; vW = position; vec4 p = projectionMatrix * viewMatrix * vec4(position, 1.0); gl_Position = p; gl_PointSize = clamp(look.x * uTall / p.w, 1.0, 220.0); }',
      fragmentShader: `precision highp float; varying vec3 vL, vW; ${SIM.AIR} void main() { vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0; vec2 s = q * 0.45 + vL.z; float n = texture2D(uNoise, s).g * 0.45 + texture2D(uNoise, s * 4.3 + 0.2).g * 0.55, a = smoothstep(1.0, 0.35, d) * smoothstep(0.50, 0.66, n + 0.20 * (1.0 - d)) * vL.y; if (a < 0.01) discard; vec3 see = vW - cameraPosition; float far = length(see); vec3 light = uSunLight * (0.46 + 0.40 * pow(max(dot(see / far, uSun), 0.0), 3.0)) + (uZenith + uHorizon) * 0.72; gl_FragColor = vec4(haze(light * vec3(0.95, 0.98, 1.0), see / far, far), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }), mesh = new THREE.Points(g, m); mesh.frustumCulled = false; mesh.renderOrder = 6;
    const drop = (x, y, z, a, b, c, size, time) => { const i = next; next = (next + 1) % MOST; at[3 * i] = x; at[3 * i + 1] = y; at[3 * i + 2] = z; go[3 * i] = a; go[3 * i + 1] = b; go[3 * i + 2] = c; life[i] = long[i] = time; wide[i] = size; };
    return {
      mesh, get alive() { return alive; },
      /* hulls: as in view/foam.js, and rise (m), where the boat floats. wind: east and north in knots. tall: dots of the screen for one metre at one metre distance */
      update(dt, hulls, wind, ox, oy, tall) {
        u.uTall.value = tall; const wx = wind[0] * SIM.MS, wy = -wind[1] * SIM.MS;
        if (dt > 0) for (const h of hulls) {
          const size = Math.sqrt(h.long / 10.7), hard = h.dive / size - 0.85; if (hard <= 0 || h.v < 0.8) continue; const a = h.head * RAD, fx = Math.sin(a), fy = -Math.cos(a), strong = Math.min(3, hard) * (0.45 + Math.min(1, h.v / 4)), n = strong * dt * 420 * Math.min(2.2, size); let count = Math.floor(n) + (r() < n % 1 ? 1 : 0);
          while (count--) { const side = r() < 0.5 ? -1 : 1, back = Math.pow(r(), 1.6) * 0.20, x0 = h.x + fx * h.long * (0.47 - back) - fy * side * h.wide * (0.04 + 1.3 * back), y0 = h.y + fy * h.long * (0.47 - back) + fx * side * h.wide * (0.04 + 1.3 * back), out = (0.9 + 2.1 * r()) * (0.7 + 0.35 * strong) * size, ahead = h.v * (0.55 + 0.4 * r()), up = (1.2 + 2.3 * r()) * (0.55 + 0.40 * strong) * size; drop(x0, h.rise + 0.25 * size * r(), y0, -fy * side * out + fx * ahead, up, fx * side * out + fy * ahead, (0.10 + 0.42 * r() * r()) * size * (0.7 + 0.25 * strong), 0.7 + 0.9 * r() * Math.sqrt(size)); }
        }
        alive = 0; const calm = Math.exp(-dt / 1.1); for (let i = 0; i < MOST; i++) { if (life[i] <= 0) continue; life[i] -= dt; if (life[i] <= 0) continue; go[3 * i] = wx + (go[3 * i] - wx) * calm; go[3 * i + 2] = wy + (go[3 * i + 2] - wy) * calm; go[3 * i + 1] -= 9.81 * 0.72 * dt; at[3 * i] += go[3 * i] * dt; at[3 * i + 1] += go[3 * i + 1] * dt; at[3 * i + 2] += go[3 * i + 2] * dt; const f = 1 - life[i] / long[i], k = 3 * alive++; pos[k] = at[3 * i] - ox; pos[k + 1] = at[3 * i + 1]; pos[k + 2] = at[3 * i + 2] - oy; look[k] = wide[i] * (0.7 + 1.7 * f); look[k + 1] = 0.95 * Math.min(1, f * 9) * Math.pow(1 - f, 1.1); look[k + 2] = i * 0.37 % 1; }
        g.setDrawRange(0, alive); mesh.visible = alive > 0; if (alive) P.needsUpdate = Q.needsUpdate = true;
      }
    };
  };
})(window.SIM = window.SIM || {});
