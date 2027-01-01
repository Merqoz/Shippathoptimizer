/* The last step of each picture. It is first drawn with its full range of light, from the dark hull of a boat at night to the sun itself. Here very bright places get a soft glow, as in an eye or a lens,
 * and the light is brought into the range of the screen. */
(function (SIM) {
  'use strict';

  SIM.makeGlow = function (THREE, gl, air) {
    const { pass, half } = air, LEVELS = 6, steps = []; let pic = null, w = 0, h = 0, soft = 4;
    const u1 = { tIn: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, u2 = { tIn: { value: null }, uTexel: { value: new THREE.Vector2() }, uPart: { value: 1 } }, u3 = { tPic: { value: null }, tGlow: { value: null }, uGlow: { value: 0.04 }, uSeed: { value: 0 } };
    // half the size, smoothed over thirteen places. In the first step single bright dots count less, so that they do not flicker
    const down = pass.mat(`uniform sampler2D tIn; uniform vec2 uTexel; uniform float uFirst; vec3 at(float x, float y) { return min(texture2D(tIn, vUv + vec2(x, y) * uTexel).rgb, vec3(90.0)); } float less(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * uFirst); }
      void main() { vec3 a = at(-2., 2.), b = at(0., 2.), c = at(2., 2.), d = at(-2., 0.), e = at(0., 0.), f = at(2., 0.), g = at(-2., -2.), h = at(0., -2.), i = at(2., -2.), j = (at(-1., 1.) + at(1., 1.) + at(-1., -1.) + at(1., -1.)) * 0.25, p = (a + b + d + e) * 0.25, q = (b + c + e + f) * 0.25, r = (d + e + g + h) * 0.25, s = (e + f + h + i) * 0.25;
        float wj = 0.5 * less(j), wp = 0.125 * less(p), wq = 0.125 * less(q), wr = 0.125 * less(r), ws = 0.125 * less(s); gl_FragColor = vec4((j * wj + p * wp + q * wq + r * wr + s * ws) / (wj + wp + wq + wr + ws), 1.0); }`, u1);
    const up = pass.mat('uniform sampler2D tIn; uniform vec2 uTexel; uniform float uPart; vec3 at(float x, float y) { return texture2D(tIn, vUv + vec2(x, y) * uTexel).rgb; } void main() { gl_FragColor = vec4((at(0., 0.) * 4.0 + (at(1., 0.) + at(-1., 0.) + at(0., 1.) + at(0., -1.)) * 2.0 + at(1., 1.) + at(-1., 1.) + at(1., -1.) + at(-1., -1.)) / 16.0 * uPart, 1.0); }', u2, { blending: THREE.AdditiveBlending });
    const show = pass.mat(`uniform sampler2D tPic, tGlow; uniform float uGlow, uSeed; void main() { vec2 q = vUv - 0.5; vec3 c = mix(texture2D(tPic, vUv).rgb, texture2D(tGlow, vUv).rgb, uGlow) * (1.0 - 0.22 * dot(q, q)); gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed, vec2(0.06711056, 0.00583715)))); gl_FragColor.rgb += (n - 0.5) / 255.0; }`, u3, { toneMapped: true });      // a little noise, so that no steps show in the evening sky
    const G = {
      /* samples: how smooth the edges are drawn */
      size(x, y, samples) { samples = Math.min(samples, soft); if (x === w && y === h && samples === soft && pic) return; w = x; h = y; soft = samples; if (pic) pic.dispose(); for (const t of steps.splice(0)) t.dispose(); pic = new THREE.WebGLRenderTarget(w, h, { ...half, depthBuffer: true, samples, minFilter: THREE.LinearFilter }); let a = w, b = h; for (let i = 0; i < LEVELS; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); steps.push(new THREE.WebGLRenderTarget(a, b, { ...half, minFilter: THREE.LinearFilter })); } },
      smooth(n) { if (soft <= n) return false; G.size(w, h, n); }, get picture() { return pic; },
      render(scene, camera, share = 0.04) {
        gl.setRenderTarget(pic); gl.render(scene, camera); gl.setRenderTarget(null); let from = pic; steps.forEach((t, i) => { u1.tIn.value = from.texture; u1.uTexel.value.set(1 / from.width, 1 / from.height); u1.uFirst.value = i ? 0 : 1; pass.run(down, t); from = t; });
        for (let i = LEVELS - 1; i > 0; i--) { u2.tIn.value = steps[i].texture; u2.uTexel.value.set(1 / steps[i].width, 1 / steps[i].height); u2.uPart.value = 0.85; pass.run(up, steps[i - 1]); }
        u3.tPic.value = pic.texture; u3.tGlow.value = steps[0].texture; u3.uGlow.value = share / 3.4; u3.uSeed.value = (u3.uSeed.value + 5.588238) % 64; pass.run(show, null);      // 3.4: the steps on top of each other are so much brighter than the picture
      }
    }; return G;
  };
})(window.SIM = window.SIM || {});
