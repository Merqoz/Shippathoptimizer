/* What mirrors in the water: the scene is drawn once more, as seen from under the surface, into a picture of half the size. The sea lays this picture over the mirrored sky and breaks it with its waves. */
(function (SIM) {
  'use strict';

  SIM.makeMirror = function (THREE, gl, air) {
    const { half } = air, cam = new THREE.PerspectiveCamera(), p = new THREE.Vector3(), q = new THREE.Quaternion(), look = new THREE.Vector3(), up = new THREE.Vector3(), rim = new THREE.Plane(), edge = new THREE.Vector4(), c = new THREE.Vector4(), to = new THREE.Matrix4(), HALF = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), none = new THREE.Color(0); let pic = null;
    return { matrix: to, get texture() { return pic && pic.texture; }, off() { if (pic) pic.dispose(); pic = null; },
      size(w, h) { const a = Math.max(2, w >> 1), b = Math.max(2, h >> 1); if (pic && pic.width === a && pic.height === b) return; if (pic) pic.dispose(); pic = new THREE.WebGLRenderTarget(a, b, { ...half, depthBuffer: true, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); },
      /* hide: what does not mirror. lowest: how far under the surface things may still be drawn, because waves lift them into sight */
      render(scene, eye, hide, lowest = 0.25) {
        eye.updateMatrixWorld(); p.setFromMatrixPosition(eye.matrixWorld); eye.getWorldQuaternion(q); look.set(0, 0, -1).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q); cam.position.set(p.x, -p.y, p.z); cam.up.set(up.x, -up.y, up.z); cam.near = eye.near; cam.far = eye.far; look.add(p); look.y = -look.y; cam.lookAt(look); cam.updateMatrixWorld(); cam.projectionMatrix.copy(eye.projectionMatrix); cam.projectionMatrix.elements[9] *= -1;      // the picture is moved up a little to make room for the instruments: the mirror moves the other way
        to.copy(HALF).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
        // the near side of the view is laid into the surface of the water, so that nothing from under it is drawn (after E. Lengyel)
        rim.normal.set(0, 1, 0); rim.constant = lowest; rim.applyMatrix4(cam.matrixWorldInverse); c.set(rim.normal.x, rim.normal.y, rim.normal.z, rim.constant); const m = cam.projectionMatrix.elements; edge.set((Math.sign(c.x) + m[8]) / m[0], (Math.sign(c.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]); c.multiplyScalar(2 / c.dot(edge)); m[2] = c.x; m[6] = c.y; m[10] = c.z + 1; m[14] = c.w;
        const was = hide.map(o => o.visible), old = gl.getRenderTarget(), shade = gl.shadowMap.autoUpdate; for (const o of hide) o.visible = false; gl.shadowMap.autoUpdate = false; const a = gl.getClearAlpha(); gl.getClearColor(none); gl.setClearColor(0, 0); gl.setRenderTarget(pic); gl.clear(); gl.render(scene, cam); gl.setRenderTarget(old); gl.setClearColor(none, a); gl.shadowMap.autoUpdate = shade; hide.forEach((o, i) => { o.visible = was[i]; });
      } };
  };
})(window.SIM = window.SIM || {});
