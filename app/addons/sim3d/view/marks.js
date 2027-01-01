/* What helps you to see where to go and what the wind does: wakes behind the boats, buoys where the route turns, streaks in the wind, and small signs over the boats. */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM;

  /* ---------- the wake: a band behind the boat that lies on the waves and fades ---------- */
  SIM.makeWake = function (THREE, air, sea, width, { gap = 1.9, long = 80 } = {}) {
    const R = 56, C = 5, n = R * C, pos = new Float32Array(n * 3), info = new Float32Array(n * 2), idx = []; for (let r = 0; r + 1 < R; r++) for (let c = 0; c + 1 < C; c++) { const a = r * C + c; idx.push(a, a + C, a + 1, a + 1, a + C, a + C + 1); }
    const g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), I = new THREE.BufferAttribute(info, 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', P); g.setAttribute('info', I); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, uniforms: { ...air.uniforms, ...sea.waves, uOff: { value: new THREE.Vector2() } },
      vertexShader: `attribute vec2 info; varying vec2 vI, vP; varying vec3 vW; uniform vec2 uOff; ${SIM.WAVES} void main() { vec2 p = position.xz + uOff; vec3 q = onSea(p, 1.0); q.y += 0.07; vI = info; vP = p; vW = q; gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0); }`,
      fragmentShader: `precision highp float; varying vec2 vI, vP; varying vec3 vW; ${SIM.AIR} void main() { float age = vI.y, side = abs(vI.x); vec3 see = vW - cameraPosition; float far = length(see); float lace = texture2D(uNoise, vec2(vP.x * 0.8 - vP.y * 0.6, vP.x * 0.6 + vP.y * 0.8) / 17.3).r * 0.34 + texture2D(uNoise, vP / 4.1 + 0.3).g * 0.38 + texture2D(uNoise, vec2(vP.x * 0.6 + vP.y * 0.8, vP.y * 0.6 - vP.x * 0.8) / 1.15).r * 0.28;
        float mid = smoothstep(0.95, 0.15, side) * pow(1.0 - age, 1.6), o = mid * smoothstep(0.34 + 0.34 * age, 0.66 + 0.14 * age, lace + 0.16 * (1.0 - age) * (1.0 - side)) * 0.85; vec3 light = uSunLight * max(uSun.y, 0.05) * 0.32 + (uZenith + uHorizon) * 0.5; if (o < 0.01) discard;
        gl_FragColor = vec4(haze(light * 1.3 * vec3(0.92, 0.97, 1.0), see / far, far), clamp(o, 0.0, 0.88));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -1; const trail = [];
    return { mesh, clear() { trail.length = 0; },
      // x, y: the stern on the chart; ox, oy: the middle of the picture; speed in m/s
      update(x, y, head, speed, ox, oy, w0 = width) {
        const last = trail[0]; if (last && Math.hypot(x - last[0], y - last[1]) > 137 * gap) trail.length = 0; if (!trail.length || Math.hypot(x - trail[0][0], y - trail[0][1]) > gap) trail.unshift([x, y, speed]); if (trail.length > R - 1) trail.length = R - 1; mesh.visible = trail.length > 2; if (!mesh.visible) return;
        const bx = trail[0][0], by = trail[0][1]; m.uniforms.uOff.value.set(bx - ox, by - oy); let run = 0; for (let r = 0; r < R; r++) { const q = r ? trail[Math.min(trail.length - 1, r - 1)] : [x, y, speed], w = r ? trail[Math.min(trail.length - 1, r)] : trail[0], dx = q[0] - w[0], dy = q[1] - w[1], l = Math.hypot(dx, dy); if (l > 0.01 && r < trail.length) { run += l; } const ux = l > 0.05 ? dx / l : Math.sin(head * RAD), uy = l > 0.05 ? dy / l : -Math.cos(head * RAD), wide = w0 * (0.42 + 0.95 * run / long), age = r >= trail.length ? 1 : clamp(run / long + (1 - clamp(q[2] / 1.6, 0, 1)), 0, 1); for (let c = 0; c < C; c++) { const s = c / (C - 1) * 2 - 1, k = r * C + c; pos[3 * k] = q[0] - bx - uy * wide * s; pos[3 * k + 2] = q[1] - by + ux * wide * s; info[2 * k] = s; info[2 * k + 1] = age; } }
        P.needsUpdate = I.needsUpdate = true;
      } };
  };

  /* ---------- streaks that fly with the wind near you ---------- */
  SIM.makeStreaks = function (THREE, air, count) {
    const g = new THREE.InstancedBufferGeometry(), at = new Float32Array(count * 4), r = SIM.random(5); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); for (let i = 0; i < at.length; i++) at[i] = r(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(at, 4)); g.instanceCount = count;
    const u = { ...air.uniforms, uGo: { value: new THREE.Vector2() }, uWay: { value: new THREE.Vector3(1, 0, 1) }, uMid: { value: new THREE.Vector3() }, uThin: { value: 0.02 } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u, vertexShader: `attribute vec4 seed; uniform vec2 uGo; uniform vec3 uWay, uMid; uniform float uThin; varying float vA; void main() { const float S = 180.0; vec2 p = mod(seed.xy * S + uGo * (0.8 + 0.4 * seed.w) - uMid.xz + S * 0.5, S) - S * 0.5; float h = 1.2 + seed.z * seed.z * 17.0; vec3 a = vec3(p.x + uMid.x, h, p.y + uMid.z), way = vec3(uWay.x, 0.0, uWay.y); a += way * position.x * (2.0 + 9.0 * uWay.z); vec3 see = normalize(cameraPosition - a), up = normalize(cross(way, see)); float far = distance(cameraPosition, a); a += up * position.y * max(0.010, far * uThin * 0.45); vA = position.x * smoothstep(S * 0.5, S * 0.30, length(p)) * smoothstep(5.0, 16.0, far) * (0.25 + 0.75 * seed.w); gl_Position = projectionMatrix * viewMatrix * vec4(a, 1.0); }`,
      fragmentShader: `precision highp float; varying float vA; ${SIM.AIR} void main() { gl_FragColor = vec4(uHorizon * 0.9 + uSunLight * 0.25 + 0.05 * (1.0 - 0.9 * uStars), vA * 0.42 * (1.0 - 0.5 * uStars));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }), mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; let gx = 0, gy = 0;
    return { mesh, update(wind, dt, mid, pix) { const s = Math.hypot(wind[0], wind[1]) || 1, v = s * SIM.MS * 0.9; gx = (gx + wind[0] / s * v * dt) % 1800; gy = (gy - wind[1] / s * v * dt) % 1800; u.uGo.value.set(gx, gy); u.uWay.value.set(wind[0] / s, -wind[1] / s, clamp(s / 30, 0.05, 1.2)); u.uMid.value.copy(mid); u.uThin.value = pix * 1.4; } };
  };

  /* ---------- buoys where your route turns ---------- */
  SIM.makeBuoys = function (THREE, yard, count = 6) {
    const root = new THREE.Group(), out = [0, 0, 0], all = Array.from({ length: count }, () => { const g = new THREE.Group(), a = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 1.1, 18), yard.mat('#C2007B', { roughness: 0.5 })), b = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.42, 2.7, 12), yard.mat('#C2007B', { roughness: 0.5 })), c = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), yard.mat('#FFFFFF', { emissive: '#FF9BD6', emissiveIntensity: 0.7 })); a.position.y = 0.2; b.position.y = 2.0; c.position.y = 3.55; g.add(a, b, c); g.visible = false; root.add(g); return g; });
    return { root, all, update(points, ox, oy, waves) { all.forEach((g, i) => { const p = points[i]; g.visible = !!p; if (!p) return; const x = p[0] - ox, y = p[1] - oy; waves.at(x, y, out, 3); g.position.set(x, out[0], y); g.rotation.set(-out[2] * 0.8, 0, out[1] * 0.8); }); } };
  };
})(window.SIM = window.SIM || {});
