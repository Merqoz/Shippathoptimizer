/* Houses round the harbours, with light in the windows and on the quays when it is dark. The ports are real (the planner's list), their houses are made up: more for a town than for a village,
 * on land near the shore and not on steep ground. Their light is weak and steady, so that the lights that you steer by stand out. */
(function (SIM) {
  'use strict';
  const { clamp } = SIM, COUNT = [7, 10, 22, 36, 62, 110, 170, 260, 400, 620, 900, 1200], FAR = 13000;

  // towns: [{ x, y, rank }], rank: how important the port is, 0 to 15
  SIM.makeTowns = function (THREE, yard, air, ground, towns = []) {
    const root = new THREE.Group(), walls = yard.mat('#fff', { vertexColors: true, roughness: 0.85 }), all = towns.map((t, i) => ({ ...t, i, o: null }));
    // a house of 1 by 1 by 1 with a gable roof; the walls take the colour of each house, the roof is dark
    const house = (() => { const p = [], n = [], c = [], put = (q, k) => { const u = new THREE.Vector3().subVectors(new THREE.Vector3(...q[1]), new THREE.Vector3(...q[0])), v = new THREE.Vector3().subVectors(new THREE.Vector3(...q[2]), new THREE.Vector3(...q[0])), m = u.cross(v).normalize(); for (let i = 1; i + 1 < q.length; i++) for (const e of [q[0], q[i], q[i + 1]]) { p.push(...e); n.push(m.x, m.y, m.z); c.push(k, k, k); } }, W = 1, R = 0.24;
      put([[-.5, -.6, .5], [.5, -.6, .5], [.5, .6, .5], [0, 1, .5], [-.5, .6, .5]], W); put([[.5, -.6, -.5], [-.5, -.6, -.5], [-.5, .6, -.5], [0, 1, -.5], [.5, .6, -.5]], W); put([[.5, -.6, .5], [.5, -.6, -.5], [.5, .6, -.5], [.5, .6, .5]], W); put([[-.5, -.6, -.5], [-.5, -.6, .5], [-.5, .6, .5], [-.5, .6, -.5]], W); put([[.56, .55, .54], [.56, .55, -.54], [0, 1.03, -.54], [0, 1.03, .54]], R); put([[-.56, .55, -.54], [-.56, .55, .54], [0, 1.03, .54], [0, 1.03, -.54]], R);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g; })();
    const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uDot: { value: 1 }, uDark: { value: 0 } },
      vertexShader: 'attribute vec4 tone; varying vec3 vC; uniform float uDot; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); float far = length(p.xyz); vC = tone.rgb * clamp(1500.0 / far, 0.16, 1.0) * smoothstep(13500.0, 9000.0, far); gl_Position = projectionMatrix * p; gl_PointSize = uDot * clamp(tone.a * 420.0 / far, 1.4, 9.0); }',
      fragmentShader: 'precision highp float; varying vec3 vC; uniform float uDark; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, a = smoothstep(1.0, 0.25, d); if (a < 0.02) discard; gl_FragColor = vec4(vC * a * uDark, 1.0); }' });
    // windows on all sides, dark by day. In the dark about half of them are lit, others in each house
    const panes = (() => { const p = [], pick = [], put = (f, w, h) => { const k = Math.random(), q = [[-w, -h], [w, -h], [w, h], [-w, h]]; for (const i of [0, 1, 2, 0, 2, 3]) { p.push(...f(q[i][0], q[i][1])); pick.push(k); } }; for (const s of [1, -1]) { for (const x of [-0.27, 0.27]) for (const y of [-0.08, 0.34]) put((a, b) => [(x + a) * s, y + b, 0.507 * s], 0.10, 0.085); for (const z of [-0.33, 0, 0.33]) for (const y of [-0.08, 0.34]) put((a, b) => [0.507 * s, y + b, -(z + a) * s], 0.07, 0.085); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('pick', new THREE.Float32BufferAttribute(pick, 1)); return g; })();
    const pm = new THREE.ShaderMaterial({ uniforms: { ...air.uniforms, uDark: lm.uniforms.uDark }, vertexShader: 'attribute float pick; varying float vK; varying vec3 vC, vW; void main() { vK = fract(pick * 7.31 + instanceColor.r * 13.7 + float(gl_InstanceID) * 0.618); vC = mix(vec3(1.0, 0.60, 0.24), vec3(1.0, 0.86, 0.62), fract(vK * 5.7)); vec4 q = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }',
      fragmentShader: `precision highp float; varying float vK; varying vec3 vC, vW; uniform float uDark; ${SIM.AIR} void main() { vec3 e = vW - cameraPosition; float l = length(e); vec3 c = haze(vec3(0.045, 0.058, 0.068) * (uZenith * 2.0 + uHorizon + uSunLight * 0.12), e / l, l); if (vK < 0.52) c = mix(c, vC * (0.45 + 1.1 * vK), uDark); gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    // the same lamps in the water: a streak where the water mirrors them, between the lamp and the eye
    const wm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uDot: lm.uniforms.uDot, uDark: lm.uniforms.uDark, uTime: { value: 0 } },
      vertexShader: 'attribute vec4 tone; varying vec3 vC; varying float vS; uniform float uDot; void main() { vec3 a = (modelMatrix * vec4(position, 1.0)).xyz, e = cameraPosition; float h = max(a.y, 1.0), far = distance(a, e); vec3 p = mix(a, e, h / (h + max(e.y, 1.0))); p.y = 0.35; vC = tone.rgb * clamp(900.0 / far, 0.0, 1.0) * smoothstep(4500.0, 1500.0, far); vS = fract(position.x * 0.37); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); gl_PointSize = far > 4500.0 ? 0.0 : uDot * clamp(15000.0 / far, 10.0, 64.0); }',
      fragmentShader: 'precision highp float; varying vec3 vC; varying float vS; uniform float uDark, uTime; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float w = sin(p.y * 21.0 + uTime * 2.3 + vS * 40.0) * 0.5 + sin(p.y * 37.0 - uTime * 3.1 + vS * 90.0) * 0.5, a = smoothstep(0.20, 0.02, abs(p.x + 0.07 * w)) * (1.0 - p.y * p.y) * (0.45 + 0.55 * w); if (a < 0.02) discard; gl_FragColor = vec4(vC * a * 0.42 * uDark, 1.0); }' });
    const PAINT = ['#EDEDE8', '#EDEDE8', '#F4F3EE', '#E6E2D6', '#9E3B2E', '#8C2F27', '#D6A24C', '#C9B27A', '#7F8E97', '#5F7A6B', '#B9C4CB'], GLOW = [[1, .66, .30], [1, .72, .38], [1, .80, .52], [1, .90, .74], [1, .56, .20]];

    function build(t) {
      const n = COUNT[clamp(Math.round(t.rank || 0), 0, 11)], rnd = SIM.random(Math.round(t.x * 7 + t.y * 13) | 0), R = 60 + 36 * Math.sqrt(n), spots = [], main = rnd() * 3.14; for (let k = 0; k < n * 9 && spots.length < n; k++) {
        const a = rnd() * 6.283, r = R * Math.pow(rnd(), 0.72), x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r, h = ground.at(x, y); if (h < 1.6 || h > 130) continue; if (Math.abs(ground.at(x + 14, y) - h) > 6 || Math.abs(ground.at(x, y + 14) - h) > 6) continue; if (spots.some(q => Math.abs(q[0] - x) < 11 && Math.abs(q[1] - y) < 11)) continue; spots.push([x, y, h, r / R]);
      }
      const o = new THREE.Group(); t.o = o; root.add(o); if (!spots.length) return;
      const m = new THREE.InstancedMesh(house, walls, spots.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3(), color = new THREE.Color(), pos = [], tone = [];
      spots.forEach(([x, y, h, f], i) => {
        const big = t.rank >= 6 && f < 0.45 && rnd() < 0.5, w = (big ? 13 : 7.5) * (0.8 + 0.5 * rnd()), long = (big ? 20 : 10.5) * (0.8 + 0.5 * rnd()), high = (big ? 12 : 6.2) * (0.8 + 0.45 * rnd()), turn = main + (rnd() < 0.5 ? 1.571 : 0) + 0.25 * (rnd() - 0.5); q.setFromAxisAngle(up, turn); M.compose(at.set(x - t.x, h + high * 0.42, y - t.y), q, size.set(w, high, long)); m.setMatrixAt(i, M); m.setColorAt(i, color.set(PAINT[Math.floor(rnd() * PAINT.length)]));
        for (let k = 0, all = big ? 4 : 1 + (rnd() < 0.35); k < all; k++) { if (rnd() < 0.25) continue; const side = rnd() * 6.283, c = GLOW[Math.floor(rnd() * GLOW.length)], b = 0.25 + 0.65 * rnd() * rnd(); pos.push(x - t.x + Math.cos(side) * w * 0.62, h + high * (0.25 + 0.65 * rnd()), y - t.y + Math.sin(side) * w * 0.62); tone.push(c[0] * b, c[1] * b, c[2] * b, 1.6 + rnd()); }
      });
      // lamps on the quays and in the streets
      for (let k = 0, all = 0; k < n * 4 && all < n * 0.55; k++) { const a = rnd() * 6.283, r = R * Math.pow(rnd(), 0.8), x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r, h = ground.at(x, y); if (h < 1.2 || h > 90) continue; const c = GLOW[1 + Math.floor(rnd() * 4)], b = 0.7 + 0.3 * rnd(); pos.push(x - t.x, h + 5.5, y - t.y); tone.push(c[0] * b, c[1] * b, c[2] * b, 3); all++; }
      const w = new THREE.InstancedMesh(panes, pm, spots.length); w.instanceMatrix = m.instanceMatrix; w.instanceColor = m.instanceColor; w.name = 'panes'; w.frustumCulled = false;
      m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); o.add(m, w); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 4)); const l = new THREE.Points(g, lm); l.renderOrder = 5; l.name = 'glow'; const z = new THREE.Points(g, wm); z.renderOrder = 4; z.name = 'glow'; z.frustumCulled = l.frustumCulled = false; o.add(l, z);
    }
    return { root, all,
      // x, y: where the camera stands on the chart. One new place for each picture, the nearest first
      update(x, y, ox, oy, night, clock) {
        let next = null, bd = FAR; for (const t of all) { const d = Math.hypot(t.x - x, t.y - y), show = d < FAR; if (t.o) { t.o.visible = show; if (show) { t.o.position.set(t.x - ox, 0, t.y - oy); t.o.children.forEach(c => { c.visible = c.name === 'glow' ? night > 0.12 : c.name === 'panes' ? d < 2600 : d < 9000 && night < 0.98 || d < 2600; }); } } else if (d < bd) { bd = d; next = t; } } if (next) { build(next); next.o.position.set(next.x - ox, 0, next.y - oy); } wm.uniforms.uTime.value = clock % 628; lm.uniforms.uDark.value = clamp((night - 0.12) * 1.8, 0, 1); lm.uniforms.uDot.value = Math.min(devicePixelRatio || 1, 2);
      } };
  };
})(window.SIM = window.SIM || {});
