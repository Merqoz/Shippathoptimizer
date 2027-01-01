/* Lights and marks to look at. By day: lighthouses, lamps on poles, perches, cairns and buoys where they really stand. In the dark: their lights, each with its own rhythm and with the
 * colour of the sector that the boat is in, and their gleam on the water. Which light is seen from where is the engine's work (engine/marks.js). */
(function (SIM) {
  'use strict';
  const { RAD, clamp } = SIM, TONE = { R: [1, 0.06, 0.03], G: [0.03, 1, 0.34], W: [1, 0.94, 0.78], Y: [1, 0.62, 0.08], O: [1, 0.40, 0.06], U: [0.15, 0.42, 1], V: [0.72, 0.2, 1] };
  const PAINT = { R: '#C6281C', G: '#0B8646', W: '#F2F3F0', Y: '#F3C11D', B: '#1D2124', O: '#E8701A', U: '#2A6FDB', E: '#8F999E', N: '#7A4B2A', V: '#8E3BB8' }, IRON = '#2B3034', STONE = '#8C8A84';
  // how far away each kind is drawn, in metres
  const SEEN = { tower: 15000, platform: 15000, house: 6500, beacon: 5000, cairn: 4200, pole: 3600, hib: 3600, pile: 3400, pillar: 4000, float: 6000, can: 3200, cone: 3200, ball: 3200, barrel: 2600, spar: 2800, perch: 2600 };

  /* ---------- how they are built ----------
   * H: height of the lamp or the top above the foot. Bands of colour go from the top down */
  function build(S, m, H) {
    const bands = (y0, y1, r0, r1, paint, n = 10) => { const c = paint || 'B', k = c.length; for (let i = 0; i < k; i++) { const a = 1 - (i + 1) / k, b = 1 - i / k, at = f => y0 + (y1 - y0) * f, r = f => r0 + (r1 - r0) * f; S.pole([0, at(a), 0], [0, at(b), 0], r(a), PAINT[c[i]] || IRON, n, r(b)); } };
    const cone = (y, up, r = 0.42, h = 0.75) => S.pole([0, up ? y : y + h, 0], [0, up ? y + h : y, 0], r, PAINT.B, 9, 0.02), ball = (y, r, c) => { for (let k = 0; k < 4; k++) { const a = -1 + k / 2, b = a + 0.5; S.pole([0, y + a * r, 0], [0, y + b * r, 0], Math.sqrt(Math.max(0, 1 - a * a)) * r + 0.01, c, 10, Math.sqrt(Math.max(0, 1 - b * b)) * r + 0.01); } };
    const crown = y => { if (m.side === 'north') { cone(y + 0.1, 1); cone(y + 1.0, 1); } else if (m.side === 'south') { cone(y + 0.1, 0); cone(y + 1.0, 0); } else if (m.side === 'east') { cone(y + 0.1, 0); cone(y + 1.0, 1); } else if (m.side === 'west') { cone(y + 0.1, 1); cone(y + 1.0, 0); } else if (m.side === 'danger') { ball(y + 0.45, 0.33, PAINT.B); ball(y + 1.25, 0.33, PAINT.B); } else if (m.side === 'safe') ball(y + 0.45, 0.36, PAINT.R); };
    const lamp = (y, r = 0.2) => { S.pole([0, y - 0.3, 0], [0, y - 0.18, 0], r * 1.3, IRON, 8); S.panes(0, y - 0.18, 0, r * 1.5, 0.36, r * 1.5, { out: 0 }); S.pole([0, y + 0.18, 0], [0, y + 0.3, 0], r * 1.4, IRON, 8, r * 0.6); }, lit = m.light && LIGHTS.lit(m), paint = m.colours || { port: 'R', stbd: 'G', north: 'BY', south: 'YB', east: 'BYB', west: 'YBY', danger: 'BRB', safe: 'RW', special: 'Y' }[m.side] || '';
    // a pointer at the top: a board that is broad behind and sharp in front. The mark is turned so that it shows the right way
    const pointer = (y, long, c) => { S.box(0, y, -long * 0.12, 0.10, 0.5, long * 0.72, c); S.plate([[0.06, y, -long * 0.48], [0.06, y + 0.25, -long], [0.06, y + 0.5, -long * 0.48]], c); S.plate([[-0.06, y + 0.5, -long * 0.48], [-0.06, y + 0.25, -long], [-0.06, y, -long * 0.48]], c); };
    if (m.kind === 'tower') {
      const r = clamp(H * 0.13, 1.5, 3.6), t = r * 0.74, body = Math.max(1.5, H - 1.9); S.pole([0, -4, 0], [0, 0.4, 0], r * 1.25, STONE, 14, r * 1.18); bands(0, body, r, t, m.colours || 'W', 16); S.pole([0, body, 0], [0, body + 0.28, 0], t + 0.75, IRON, 16); S.pole([0, body + 0.28, 0], [0, body + 0.7, 0], t * 0.86, PAINT.W, 14); S.panes(0, body + 0.7, 0, t * 1.35, 2.2, t * 1.35, { out: 0 }); S.pole([0, body + 2.9, 0], [0, body + 4.4, 0], t * 1.12, '#A3261C', 14, 0.12);
      for (let k = 0; k < 10; k++) { const a = k / 10 * 2 * Math.PI, x = Math.cos(a) * (t + 0.68), z = Math.sin(a) * (t + 0.68); S.pole([x, body + 0.28, z], [x, body + 1.3, z], 0.035, IRON, 4); } S.pole([0, body + 1.28, 0], [0, body + 1.33, 0], t + 0.71, IRON, 16, t + 0.71);
      S.box(r + 4.6, -0.5, 1.5, 7, 3.6, 5.2, PAINT.W); S.box(r + 4.6, 3.1, 1.5, 7.6, 2.2, 5.8, '#7C2A22', { fore: 2.7, aft: 2.7 }); S.panes(r + 4.6, 1.2, 1.5, 5.4, 1, 5.2, { out: 0.03 });
    } else if (m.kind === 'house') {
      const low = Math.max(0, H - 2.4); if (low > 1.2) { S.pole([0, -4, 0], [0, low, 0], 0.95, STONE, 12, 0.85); S.pole([0, low, 0], [0, low + 0.2, 0], 1.9, '#A9AAA5', 12); } else S.box(0, -4, 0, 3.4, 4 + low, 3.4, STONE); S.box(0, low + 0.2, 0, 2.3, 2.3, 2.3, m.colours ? PAINT[m.colours[0]] : PAINT.W); S.box(0, low + 2.5, 0, 2.8, 1.2, 2.8, '#A3261C', { fore: 1.35, aft: 1.35, side: 1.35 }); S.panes(0, low + 1.5, 0, 2.3, 0.75, 2.3, { out: 0.04 });
    } else if (m.kind === 'platform') {
      for (const x of [-22, 22]) for (const z of [-22, 22]) S.pole([x, -6, z], [x, 20, z], 2.2, '#D9A514', 10); S.box(0, 20, 0, 62, 5, 62, '#8E979C'); S.box(-12, 25, 6, 30, 14, 40, '#C9CED0'); S.panes(-12, 28, 6, 30, 1.6, 40); S.pole([20, 25, -20], [20, 68, -20], 3.2, '#B84A2B', 6, 0.7); S.box(8, 25, 22, 22, 5, 14, '#B7BDC0'); S.pole([30, 25, 24], [46, 52, 34], 0.8, '#D9A514', 6, 0.4);
    } else if (m.kind === 'pole' || m.kind === 'hib' || m.kind === 'more') {
      S.pole([0, -4, 0], [0, H - 0.3, 0], m.kind === 'hib' ? 0.20 : 0.13, '#5E666B', 8); lamp(H, 0.24); if (m.kind === 'hib') { const c = m.light && m.light.colours[0]; bands(H - 2.1, H - 0.6, 0.52, 0.52, c === 'R' ? 'WRW' : c === 'G' ? 'WGW' : 'WBW', 12); } else { S.pole([0, H - 1.4, 0], [0, H - 1.32, 0], 0.55, '#5E666B', 8); S.box(0.34, H - 1.2, 0, 0.05, 0.6, 0.6, '#1B2A3C'); }
    } else if (m.kind === 'perch') {
      S.pole([0, -4, 0], [0, H, 0], 0.09, IRON, 7); if (m.dir >= 0) pointer(H - 0.55, 1.5, m.top === 'white' ? PAINT.W : IRON); else if (m.top === 'ball') ball(H + 0.2, 0.3, IRON); if (m.colours) S.pole([0, H - 1.25, 0], [0, H - 0.75, 0], 0.14, PAINT[m.colours[0]] || PAINT.W, 8); if (m.side) crown(H); if (lit) lamp(H + 0.3);
    } else if (m.kind === 'cairn') { for (const [y, r, q, c] of [[-1, 1.7, 1.4, '#34383A'], [0.9, 1.4, 1.1, PAINT.W], [1.9, 1.1, 0.75, '#34383A'], [3, 0.75, 0.3, '#34383A']]) S.pole([0, y, 0], [0, y === 3 ? 3.5 : y + (y < 0 ? 1.9 : y < 1 ? 1 : 1.1), 0], r, c, 9, q); if (m.dir >= 0) pointer(2.9, 2.6, PAINT.W); }
    else if (m.kind === 'beacon') { S.box(0, -3, 0, 3, 3, 3, STONE); const c = m.colours && /^(north|east|south|west|danger|port|stbd|safe|special)$/.test(m.side) ? paint : 'BWB'; bands(0, H, 1.35, 0.7, c, 6); crown(H); if (!m.side) { S.box(0, H, 0, 2.4, 0.35, 0.2, IRON); S.box(0, H + 0.9, 0, 1.8, 0.3, 0.2, IRON); S.pole([0, H, 0], [0, H + 1.4, 0], 0.09, IRON, 6); } if (m.dir >= 0) pointer(H - 0.4, 2.6, PAINT.W); if (lit) lamp(H + 0.4, 0.3); }
    else if (m.kind === 'pile') { S.pole([0, -4, 0], [0, H - 0.2, 0], 0.17, m.side === 'port' || m.side === 'stbd' ? PAINT[paint[0]] || IRON : IRON, 8); if (m.side === 'port') bands(H - 1.5, H - 0.4, 0.55, 0.55, paint); else if (m.side === 'stbd') S.pole([0, H - 1.6, 0], [0, H - 0.4, 0], 0.65, PAINT[paint[0]] || PAINT.G, 10, 0.05); else { bands(1.5, H - 0.3, 0.24, 0.24, paint); crown(H - 0.2); } if (lit) lamp(H + (m.side === 'port' || m.side === 'stbd' ? 0.1 : 2), 0.22); }
    // and those that float
    else if (m.kind === 'spar') { bands(-1.6, H, 0.27, 0.23, paint || 'Y'); crown(H); if (lit) lamp(H + (/north|east|south|west|danger/.test(m.side) ? 2.1 : 0.3)); }
    else if (m.kind === 'can' || m.kind === 'barrel') { bands(-0.5, 1.5, 1, 1, paint || 'R', 14); if (lit) { S.pole([0, 1.5, 0], [0, H - 0.3, 0], 0.12, IRON, 6); lamp(H); } }
    else if (m.kind === 'cone') { S.pole([0, -0.5, 0], [0, 0.4, 0], 1.05, PAINT[(paint || 'G')[0]] || PAINT.G, 14); S.pole([0, 0.4, 0], [0, 2.3, 0], 1.05, PAINT[(paint || 'G')[0]] || PAINT.G, 14, 0.08); if (lit) { S.pole([0, 2.2, 0], [0, H - 0.3, 0], 0.1, IRON, 6); lamp(H); } }
    else if (m.kind === 'ball') { ball(0.5, 1.1, PAINT[paint[0]] || PAINT.R); S.pole([0, 1.4, 0], [0, H - 0.3, 0], 0.1, IRON, 6); if (lit) lamp(H); else crown(H - 0.8); }
    else if (m.kind === 'float') { S.pole([0, -0.8, 0], [0, 1.2, 0], 3.2, PAINT[paint[0]] || PAINT.R, 18, 3.4); S.pole([0, 1.2, 0], [0, 1.5, 0], 3.4, '#6E767A', 18, 3.1); bands(1.5, H - 0.8, 0.9, 0.45, paint || 'R', 8); lamp(H, 0.36); }
    else { S.pole([0, -0.7, 0], [0, 0.55, 0], 1.25, PAINT[(paint || 'Y').slice(-1)] || PAINT.Y, 16, 1.15); bands(0.55, H - 0.9, 0.55, 0.26, paint || 'Y', 8); const cardinal = /north|east|south|west|danger|safe/.test(m.side); if (lit) lamp(H - 0.6); if (cardinal) crown(H - 0.2); else if (m.side === 'port') S.box(0, H - 0.2, 0, 0.6, 0.6, 0.6, PAINT[paint[0]] || PAINT.R); else if (m.side === 'stbd') S.pole([0, H - 0.2, 0], [0, H + 0.5, 0], 0.4, PAINT[paint[0]] || PAINT.G, 9, 0.03); }
  }
  // how high the top or the lamp stands over the water when the list does not say it
  const HIGH = { tower: 18, house: 7, pole: 6, hib: 7, more: 6, perch: 4.4, cairn: 3.4, beacon: 7, pile: 5, platform: 40, spar: 3.2, can: 2.6, cone: 3.2, ball: 3, barrel: 2, pillar: 4.6, float: 9 };

  SIM.makeLights = function (THREE, yard, sea, waves, ground, marks) {
    const root = new THREE.Group(), out = [0, 0, 0], v = new THREE.Vector3(), paint = yard.mat('#fff', { vertexColors: true, roughness: 0.62, side: THREE.DoubleSide }), glass = yard.mat('#4B6470', { roughness: 0.15, metalness: 0.2, side: THREE.DoubleSide });
    // marks that have a floodlight on them: their own colours shine in the dark
    const flood = yard.mat('#fff', { vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, emissive: '#FFF0D2', emissiveIntensity: 0 }), was = flood.onBeforeCompile; flood.onBeforeCompile = s => { was(s); s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;'); }; flood.customProgramCacheKey = () => 'hazy flood';

    /* ---- the marks near by, as models. A few new ones for each picture, so that nothing stands still */
    const here = new Map(); let since = 9, want = [];
    const foot = m => { if (m.foot === undefined) { m.high = HIGH[m.kind] || 6; m.lamp = m.light && m.light.h > 0 ? m.light.h : m.high; const g = m.floats ? 0 : ground.at(m.x, m.y); m.foot = g > 0.2 ? g : 0; if (m.kind === 'perch' || m.kind === 'cairn') m.lamp = m.foot + m.high; if (m.lamp < m.foot + 1.4) m.lamp = m.foot + Math.min(m.high, 5); if (m.kind === 'tower' && m.lamp - m.foot < 7) m.foot = m.lamp - 7; if (m.lamp - m.foot > 34 && m.kind !== 'platform') m.foot = m.lamp - (m.kind === 'tower' ? 26 : 9); } return m; };      // the land of the picture is not exact: a mark stands on it as well as it can
    function model(m) {
      const S = SIM.shape(THREE); foot(m); build(S, m, m.floats ? m.lamp : m.lamp - m.foot); if (!m.floats && !m.foot) { const r = /^(perch|pole|pile|more)$/.test(m.kind) ? 0.14 : m.kind === 'hib' ? 0.22 : m.kind === 'platform' ? 0 : m.kind === 'tower' ? 3 : 1.45; if (r) S.pole([0, -ground.deep - 2, 0], [0, -0.9, 0], r * 1.25, r < 1 ? IRON : STONE, 12, r); }      // what stands in the water goes on down to the bottom
      const { solid, glass: panes } = S.done(), g = new THREE.Group(), o = new THREE.Mesh(solid, m.light && m.light.flood || m.kind === 'hib' ? flood : paint); g.add(o); if (panes) g.add(new THREE.Mesh(panes, glass)); g.rotation.order = 'YXZ'; if (m.dir >= 0) g.rotation.y = -(m.dir - (m.turn || 0)) * RAD; else g.rotation.y = (m.id * 2.4) % 6.28; root.add(g); return g;
    }

    /* ---- the lights: a bright dot with a halo. The depth of each is taken a little nearer, so that rough land right beside the lamp does not hide it, but a hill in front does */
    const MOST = 360, lp = new Float32Array(MOST * 3), lc = new Float32Array(MOST * 3), ls = new Float32Array(MOST * 2), lg = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', lp, 3], ['tone', lc, 3], ['size', ls, 2]]) lg.setAttribute(n, new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage));
    const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uDot: { value: 1 }, uDark: { value: 0 } },
      vertexShader: 'attribute vec3 tone; attribute vec2 size; varying vec3 vC; varying float vR; uniform float uDot; void main() { vC = tone; vR = size.y; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float l = length(p.xyz), pull = min(170.0, l * 0.25); vec4 q = projectionMatrix * vec4(p.xyz * (1.0 - pull / max(l, 1.0)), 1.0); gl_Position.z = q.z / q.w * gl_Position.w; gl_PointSize = uDot * size.x; }',
      fragmentShader: 'precision highp float; varying vec3 vC; varying float vR; uniform float uDark; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, core = smoothstep(vR * 1.25, vR * 0.6, d), halo = pow(max(0.0, 1.0 - d), 3.2) * 0.20; if (core + halo < 0.004) discard; vec3 c = mix(vC, vec3(1.0), 0.45 * smoothstep(vR * 0.8, 0.0, d)); gl_FragColor = vec4((c * core + vC * halo) * uDark, 1.0); }' });
    const dots = new THREE.Points(lg, lm); dots.frustumCulled = false; dots.renderOrder = 6; root.add(dots);

    /* ---- which lamps can be seen: over the horizon, within reach, and no hill between. Some are asked again for each picture, so each about once a second */
    let turn = 0; const open = (q, x, y, eye) => { const m = foot(q.m), dx = m.x - x, dy = m.y - y, d = Math.hypot(dx, dy), n = Math.min(46, Math.ceil(d / 90)), top = m.lamp + (q.k ? -1.5 : 0); for (let i = 1; i < n; i++) { const f = i / n, a = f * d; if (a < 60 || d - a < 170) continue; if (ground.at(x + dx * f, y + dy * f) > eye + (top - eye) * f + 0.6) return false; } return true; };
    const lamps = marks.lamps, GLEAMS = sea.LAMPS || 0, seen = [];

    return {
      root, seen, get models() { return here.size; },
      renew(x0, y0, x1, y1) { for (const m of marks.all) if (!m.floats && m.x > x0 && m.x < x1 && m.y > y0 && m.y < y1) { m.foot = undefined; const g = here.get(m); if (g) { root.remove(g); for (const o of g.children) o.geometry.dispose(); here.delete(m); } } },
      /* lift: how far everything that stands on the ground is lifted, because the water is lower than on the chart. b: the boat that is looked at. ox, oy: the middle of the picture. night: 0 to 1. second: real seconds, for the rhythm of the lights. crew: the six boats */
      update(b, ox, oy, cam, night, second, dt, crew = [], lift = 0) {
        const e = cam.position, ex = e.x + ox, ey = e.z + oy, dark = night > 0.10; flood.emissiveIntensity = 0.75 * clamp(night * 1.5, 0, 1);
        since += dt; if (since > 0.5) { since = 0; want = marks.near(ex, ey, 15000).filter(m => m.kind !== 'more').map(m => [Math.hypot(m.x - ex, m.y - ey) / (SEEN[m.kind] || 3000), m]).filter(q => q[0] < 1).sort((p, q) => p[0] - q[0]).slice(0, 110).map(q => q[1]); const keep = new Set(want); for (const [m, g] of here) if (!keep.has(m)) { root.remove(g); for (const o of g.children) o.geometry.dispose(); here.delete(m); } }
        let fresh = 0; for (const m of want) { let g = here.get(m); if (!g) { if (++fresh > 5) break; g = model(m); here.set(m, g); } const x = m.x - ox, y = m.y - oy; if (m.floats) { waves.at(x, y, out, 3); m.rise = m.rise === undefined ? out[0] : m.rise + (out[0] - m.rise) * Math.min(1, dt * 3); g.position.set(x, m.rise, y); g.rotation.x = clamp(-out[2] * 0.9, -0.35, 0.35); g.rotation.z = clamp(out[1] * 0.9, -0.35, 0.35); } else g.position.set(x, m.foot + lift, y); }

        // the lights
        seen.length = 0; let n = 0; if (dark) {
          const eye = Math.max(1.8, e.y), step = Math.max(6, Math.ceil(lamps.length / 50)); for (let k = 0; k < Math.min(step, lamps.length); k++) { const q = lamps[turn++ % lamps.length], d = Math.hypot(q.m.x - ex, q.m.y - ey); q.open = d < q.carries * 1.05 && open(q, ex, ey, eye - lift); q.asked = true; }
          for (const q of lamps) {
            if (Math.abs(q.m.x - b.x) > q.carries || Math.abs(q.m.y - b.y) > q.carries) continue; if (!q.asked) { q.asked = true; q.open = open(q, ex, ey, eye - lift); } if (!q.open) continue; const z = marks.look(q, b.x, b.y, eye, second, q.m.floats ? 0 : lift); if (!z.c || z.power < 0) continue; z.lamp = q; seen.push(z);
          }
          seen.sort((p, q) => q.power - p.power); const at = z => { const m = z.lamp.m; return [m.x - ox, (m.floats ? m.rise || 0 : lift) + m.lamp - (z.lamp.k ? 1.5 * z.lamp.k : 0), m.y - oy]; };
          for (const z of seen) { if (n >= MOST) break; if (z.lit < 0.02) continue; const [x, y, w] = at(z), t = TONE[z.c] || TONE.W, core = clamp(2 + 1.5 * z.power, 2, 9), size = clamp(core * 2.6 + 9 * z.power, 6, 78) * (0.7 + 0.3 * z.lit), k = z.lit * clamp(0.45 + 0.4 * z.power, 0, 1); lp[3 * n] = x; lp[3 * n + 1] = y; lp[3 * n + 2] = w; lc[3 * n] = t[0] * k; lc[3 * n + 1] = t[1] * k; lc[3 * n + 2] = t[2] * k; ls[2 * n] = size; ls[2 * n + 1] = core / size; n++; }
          // the lamps of the six boats: red, green and white ones, each only from its own side (view/yacht.js), so that in the dark they tell how a boat lies
          for (const c of crew) { if (!c.yacht.root.visible || Math.hypot(c.boat.x - ex, c.boat.y - ey) > 7000) continue; c.yacht.root.updateMatrixWorld(true); for (const [o, tone, miles] of c.yacht.lamps) { if (!o.visible || n >= MOST) continue; v.setFromMatrixPosition(o.matrixWorld); const nm = Math.max(0.02, v.distanceTo(e) / 1852), power = 2 * Math.log10(miles / nm) + (miles - nm) * 0.131; if (power < 0) continue; const t = TONE[tone], core = clamp(1.8 + 0.95 * power, 2, 6.5), size = clamp(core * 2.4 + 5 * power, 6, 34), k = clamp(0.45 + 0.4 * power, 0, 1); lp.set([v.x, v.y, v.z], 3 * n); lc.set([t[0] * k, t[1] * k, t[2] * k], 3 * n); ls.set([size, core / size], 2 * n); n++; } }
          // their gleam on the water: the strongest ones that are not too far away
          let g = 0; if (GLEAMS) { for (const z of seen) { if (g >= GLEAMS) break; if (z.far > 7000 || z.power < 1.5) continue; const [x, y, w] = at(z), t = TONE[z.c] || TONE.W, k = z.lit * clamp(0.42 * (z.power - 1.4), 0, 1.1) * night; sea.uniforms.uLamp.value[g].set(x, y, w, Math.max(60, z.far) ** 2); sea.uniforms.uLampCol.value[g].set(t[0] * k, t[1] * k, t[2] * k); g++; } sea.uniforms.uLamps.value = g; }
        } else if (GLEAMS) sea.uniforms.uLamps.value = 0;
        dots.visible = n > 0; lg.setDrawRange(0, n); if (n) lg.attributes.position.needsUpdate = lg.attributes.tone.needsUpdate = lg.attributes.size.needsUpdate = true; lm.uniforms.uDark.value = clamp((night - 0.10) * 2, 0, 1); lm.uniforms.uDot.value = Math.min(devicePixelRatio || 1, 2);
      }
    };
  };
})(window.SIM = window.SIM || {});
