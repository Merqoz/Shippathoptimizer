/* Three places to look from: behind the boat, on deck beside the wheel, and straight from above with north up. Drag to look around, scroll or pinch to come closer. */
(function (SIM) {
  'use strict';
  const { RAD, clamp, wrap } = SIM;

  SIM.makeEye = function (THREE, canvas, waves) {
    let own = false, slope = null;                                            // own: you have turned the camera yourself. slope: the tilt it moves to by itself
    let HOME; const level = () => eye.dark || innerWidth < 860 || innerHeight < 760 ? 6.5 : 13,      /* lower in a small window, so that the buttons do not cover the horizon, and in the dark, when the lights are what there is to see */
      camera = new THREE.PerspectiveCamera(50, 1, 0.5, 70000), out = [0, 0, 0], eye = { camera, way: 'behind', turn: 24, tilt: 13, far: 30, up: 600, look: 0, nod: -4, head: null, calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
    HOME = [30, 9, 2600]; eye.tilt = level(); eye.dim = dark => { if (dark === eye.dark) return; const first = eye.dark === undefined; eye.dark = dark; if (first) eye.tilt = level(); else if (!own) slope = level(); };
    const hands = new Map(); let pinch = 0; const near = f => { if (eye.way === 'above') eye.up = clamp(eye.up * f, 120, 40000); else if (eye.way === 'behind') eye.far = clamp(eye.far * f, HOME[1], HOME[2]); else camera.fov = clamp(camera.fov * Math.sqrt(f), 22, 75); camera.updateProjectionMatrix(); };
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); hands.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; canvas.classList.add('hold'); });
    canvas.addEventListener('pointermove', e => {
      const p = hands.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; eye.goal = null;
      if (hands.size === 2) { const [a, b] = [...hands.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) near(pinch / d); pinch = d; return; }
      const k = 0.24; if (eye.way === 'behind') { own = true; slope = null; eye.turn = wrap(eye.turn - dx * k); eye.tilt = clamp(eye.tilt + dy * k * 0.7, -3, 86); } else if (eye.way === 'deck') { eye.look = wrap(eye.look - dx * k * 0.7); eye.nod = clamp(eye.nod + dy * k * 0.5, -50, 70); }
    });
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { hands.delete(e.pointerId); pinch = 0; if (!hands.size) canvas.classList.remove('hold'); });
    canvas.addEventListener('wheel', e => { e.preventDefault(); near(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)); }, { passive: false }); canvas.addEventListener('dblclick', () => { own = false; slope = null; Object.assign(eye, { turn: 24, tilt: level(), far: HOME[0], look: 0, nod: -4 }); camera.fov = 50; camera.updateProjectionMatrix(); });
    eye.zoom = near; eye.fit = L => { HOME = [L * (L > 60 ? 1.45 : 2.5), L * 0.7, Math.max(2600, L * 30)]; eye.far = HOME[0]; };      // for a ship of another length
    // turns to something that lies "side" degrees from the bow, to starboard positive. A little beside it, so that the mast is not in the way
    eye.goal = null; eye.face = side => { eye.goal = eye.way === 'deck' ? -side : (camera.aspect < 0.8 ? 5 : 13) - side; if (eye.way === 'above') eye.goal = null; };

    const at = new THREE.Vector3(), from = new THREE.Vector3(), v = new THREE.Vector3(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'); let rise = 0, lean = 0, over = 0;
    eye.floor = null;      // (x, z) => how high the land is there, in the picture. With it the camera climbs over a hill that stands between it and the boat
    // b: the boat of the engine, x, y, z: her place in the picture, yacht: her model
    eye.update = (dt, b, x, y, z, yacht) => {
      if (eye.goal !== null) { const k = eye.way === 'deck' ? 'look' : 'turn', d = wrap(eye.goal - eye[k]); eye[k] = wrap(eye[k] + d * Math.min(1, dt / 0.3)); if (Math.abs(d) < 0.4) eye.goal = null; }
      if (slope !== null) { eye.tilt += (slope - eye.tilt) * Math.min(1, dt / 0.6); if (Math.abs(slope - eye.tilt) < 0.1) slope = null; }
      if (eye.head === null) { eye.head = b.head; rise = z; } eye.head = eye.head + wrap(b.head - eye.head) * Math.min(1, dt / 1.1); rise += (z - rise) * Math.min(1, dt / 1.3); const M = yacht.spec.mast;
      if (eye.way === 'deck') { v.set(...yacht.eye); yacht.root.updateMatrixWorld(true); yacht.root.localToWorld(v); camera.position.copy(v); lean += (b.heel - lean) * Math.min(1, dt / 0.5); e1.set((eye.nod + b.pitch * (eye.calm ? 0 : 0.45)) * RAD, (-b.head + eye.look) * RAD, -lean * (eye.calm ? 0 : 0.35) * RAD); camera.quaternion.setFromEuler(e1); camera.near = 0.18; }
      else if (eye.way === 'above') { camera.position.set(x, eye.up, y); e1.set(-Math.PI / 2, 0, 0); camera.quaternion.setFromEuler(e1); camera.near = Math.max(1, eye.up * 0.2); }
      else {
        const a = (eye.head + 180 - eye.turn) * RAD, d = eye.far; at.set(x, rise + M * 0.30 * clamp(d / 26, 0.35, 1), y);
        if (eye.floor) { let need = eye.tilt; const c = Math.cos((eye.tilt + over) * RAD); for (let k = 1; k < 9; k++) { const q = d * c * k / 8, h = eye.floor(at.x + Math.sin(a) * q, at.z - Math.cos(a) * q); if (h > -0.5) need = Math.max(need, Math.atan2(h + 1.5 + 0.03 * q - at.y, q) / RAD); } over += (Math.min(78, need) - eye.tilt - over) * Math.min(1, dt / 0.3); if (over < 0.02) over = 0; }
        const t = (eye.tilt + over) * RAD; from.set(at.x + Math.sin(a) * Math.cos(t) * d, at.y + Math.sin(t) * d, at.z - Math.cos(a) * Math.cos(t) * d);
        waves.at(from.x, from.z, out, 4); from.y = Math.max(from.y, out[0] + 0.9 + d * 0.012, eye.floor ? eye.floor(from.x, from.z) + 1.5 : -99); camera.position.copy(from); camera.up.set(0, 1, 0); camera.lookAt(at); camera.near = clamp(d * 0.06, 0.4, 60);
      }
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    };
    // low: how many pixels at the bottom are covered by the instruments. The picture moves up by half of that
    eye.size = (w, h, low = 0) => { camera.aspect = w / h; if (low) camera.setViewOffset(w, h, 0, Math.round(low * 0.5), w, h); else camera.clearViewOffset(); camera.updateProjectionMatrix(); };
    return eye;
  };
})(window.SIM = window.SIM || {});
