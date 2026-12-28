/* The world on the page: pieces of the coast for the map, the wind for the whole world, and the list of ports.
 * The finer pieces come from the web page of the app, also when it runs from a folder on a PC (base). Without internet the coarse coast is still there. */
function makeWorld(use) {
  'use strict';
  const { PLANE, LAND, base, bytes, unzip } = use, D = window.WORLD, unpack = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  let index = null, heard = () => {}, offline = false, busy = 0; const kept = new Map(), queue = [];

  // One piece as the map draws it: rings of points in the square world of web maps, as steps from the piece's north-west corner, and which edges are only the border of the piece
  function shape(level, i, j, piece) {
    const L = LAND.LEVELS[level], x0 = (i * L.w) / 360, y0 = PLANE.mercY(Math.min(85.05, -90 + (j + 1) * L.h)), n = 512, Y = new Float64Array(n + 1); for (let k = 0; k <= n; k++) Y[k] = PLANE.mercY(-90 + j * L.h + k / n * L.h) - y0;
    const turn = level ? l => { const f = l / L.Q * n, k = Math.min(n - 1, f | 0); return Y[k] + (Y[k + 1] - Y[k]) * (f - k); } : l => PLANE.mercY(-90 + l / L.Q * 180) - y0, side = v => v === 0 || v === L.Q, W = L.w / 360 / L.Q;
    const ring = r => {
      const m = r.length / 2, p = new Float32Array(r.length), box = [1e9, 1e9, -1e9, -1e9]; let cut = null;
      for (let k = 0; k < m; k++) { const x = r[2 * k] * W, y = turn(r[2 * k + 1]); p[2 * k] = x; p[2 * k + 1] = y; if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x > box[2]) box[2] = x; if (y > box[3]) box[3] = y; }
      for (let k = 0; k < m; k++) { const q = (k + 1) % m; if (r[2 * k] === r[2 * q] && side(r[2 * k]) || r[2 * k + 1] === r[2 * q + 1] && side(r[2 * k + 1])) (cut || (cut = new Uint8Array(m)))[k] = 1; } return { p, box, cut };
    };
    // Where land runs on in the next piece: lines along the border. The rings also run back and forth along it over water; there the two cancel out
    const seams = l => { const e = [[], [], [], []], out = []; for (const r of l) for (let k = 0, m = r.length / 2; k < m; k++) { const q = (k + 1) % m; if (r[2 * k] === r[2 * q] && side(r[2 * k])) e[r[2 * k] ? 1 : 0].push(r[2 * k + 1], r[2 * q + 1]); else if (r[2 * k + 1] === r[2 * q + 1] && side(r[2 * k + 1])) e[r[2 * k + 1] ? 3 : 2].push(r[2 * k], r[2 * q]); } e.forEach((v, n) => { v.sort((a, b) => a - b); for (let k = 0; k + 1 < v.length; k += 2) if (v[k] !== v[k + 1]) out.push(n < 2 ? [n * L.Q * W, turn(v[k]), n * L.Q * W, turn(v[k + 1])] : [v[k] * W, turn((n - 2) * L.Q), v[k + 1] * W, turn((n - 2) * L.Q)]); }); return out; };
    return { x0, y0, w: L.w / 360, h: Y[0], land: piece.land.map(ring), water: piece.water.map(ring), landSeams: seams(piece.land), waterSeams: seams(piece.water) };
  }
  const zero = unpack(bytes(D.coast)).then(b => { kept.set('0', shape(0, 0, 0, LAND.decode(b))); return LAND.decode(b); }), ready = Promise.all([unpack(bytes(D.index)).then(b => { index = b; }), zero.then(z => { mask = coarse(z); })]);
  // land or sea in squares of a quarter of a degree
  let mask = null; function coarse(z) { const w = 1440, h = 720, g = new Uint8Array(w * h).fill(1); LAND.paint(g, w, h, [{ level: 0, i: 0, j: 0, kind: 2, piece: z }], (lon, lat, o) => { o[0] = (lon + 180) * 4; o[1] = (90 - lat) * 4; }, false); return g; }
  const sea = (lat, lon) => !mask || mask[Math.max(0, Math.min(719, (90 - lat) * 4 | 0)) * 1440 + ((((lon + 180) % 360) + 360) % 360 * 4 | 0) % 1440] === 1;

  function next() {
    while (busy < 8 && queue.length) {
      const [id, level, i, j] = queue.pop(), z = kept.get(id); if (!z || z.done || z.busy) continue; z.busy = true; busy++;      // the last one asked for is the one in view
      fetch(base + 'coast/' + id + '.bin').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(unpack).then(b => { z.shape = shape(level, i, j, LAND.decode(b)); z.done = true; offline = false; heard(level, i, j); }).catch(() => { kept.delete(id); if (!offline) { offline = true; setTimeout(() => { offline = false; heard(-1); }, 15000); heard(-2); } }).finally(() => { busy--; next(); });
    }
  }
  /* A piece for the map: 0 sea, 1 land all over, a shape, or null while it is on its way. */
  function piece(level, i, j) {
    if (!level) return kept.get('0') || null; if (!index) return null; const k = LAND.kind(index, level, i, j); if (k < 2) return k; const id = level + '/' + i + '_' + j; let z = kept.get(id);
    if (!z) { if (offline) return null; if (kept.size > 420) for (const [q, v] of kept) { if (q !== '0' && v.done && kept.size > 320) kept.delete(q); } z = {}; kept.set(id, z); queue.push([id, level, i, j]); if (queue.length > 120) { const [old] = queue.shift(); const q = kept.get(old); if (q && !q.busy) kept.delete(old); } next(); }
    else if (z.done) { kept.delete(id); kept.set(id, z); return z.shape; } return null;
  }

  /* ---------- wind for the whole map ---------- */
  let wind = null; async function overview() {
    try {
      const r = await fetch(base + 'wind/index.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); const T = await r.json(), b = await fetch(`${base}wind/${T.run}/all.bin`).then(q => { if (!q.ok) throw new Error(q.status); return q.arrayBuffer(); }).then(unpack), w = 120, h = 61, one = w * h;
      for (let p = 0; p + one <= b.length; p += one) { for (let k = 1; k < w; k++) b[p + k] += b[p + k - 1]; for (let y = 1; y < h; y++) { const q = p + y * w; b[q] += b[q - w]; for (let k = 1; k < w; k++) b[q + k] += b[q + k - 1] + b[q + k - w] - b[q + k - w - 1]; } }
      const v = new Int8Array(b.buffer, b.byteOffset, b.length), H = T.hours.s, D = T.daily, nH = H.length, nD = D.length, start = Date.parse(T.start), read = (base0, n, hours, unit) => (lat, lon, ms) => {
        const t = (ms - start) / 36e5; if (!n || t < hours[0] - 6 || t > hours[n - 1] + 3) return null; let k = 0; while (k < n - 2 && hours[k + 1] <= t) k++; const f = Math.max(0, Math.min(1, (t - hours[k]) / (hours[k + 1] - hours[k]))), gx = (((lon + 180) % 360) + 360) % 360 / 3, gy = Math.max(0, Math.min(59.999, (lat + 90) / 3)), i = gx | 0, j = gy | 0, a = gx - i, c = gy - j, i2 = (i + 1) % w, out = [0, 0];
        for (let q = 0; q < 2; q++) for (let z = 0; z < 2; z++) { const p = base0 + (q * n + k + z) * one, s = z ? f : 1 - f; out[q] += s * unit * ((1 - c) * ((1 - a) * v[p + j * w + i] + a * v[p + j * w + i2]) + c * ((1 - a) * v[p + (j + 1) * w + i] + a * v[p + (j + 1) * w + i2])); } return out;
      };
      wind = { run: T.run, start, wind: read(0, nH, H, T.wind * 1.943844), current: read(2 * nH * one, nD, D, T.stream * 1.943844) }; heard(0);
    } catch (e) { console.info('No wind for the whole world: ' + e.message); } return wind;
  }

  /* ---------- ports ---------- */
  // { name, also, cc, lat, lon, kind: 0 town with a port, 1 harbour, 2 marina, 3 town up a river, rank: 0 to 15, zone }
  let ports = [], names = null; const cells = new Map(), plain = s => s.toLowerCase().replace(/[øö]/g, 'o').replace(/[æä]/g, 'a').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/þ/g, 'th').replace(/ð/g, 'd').replace(/œ/g, 'oe').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\baa/g, 'a').replace(/[^a-z0-9]+/g, ' ').trim();
  // the ways somebody may type a name: Nuku'alofa or Nukualofa, Saint-Malo or St Malo, Lübeck or Luebeck
  function forms(s) {
    const f = new Set([plain(s)]), mark = /['’ʻʼ`´]/g, saint = /\b(saint|sainte|sankt)\b/gi; if (mark.test(s)) f.add(plain(s.replace(mark, ''))); if (saint.test(s)) f.add(plain(s.replace(saint, 'st'))); else if (/\bst\b/i.test(s)) f.add(plain(s.replace(/\bst\b/gi, 'saint')));
    if (/[äöüøæå]/i.test(s)) f.add(plain(s.toLowerCase().replace(/[öø]/g, 'oe').replace(/[äæ]/g, 'ae').replace(/ü/g, 'ue').replace(/å/g, 'aa'))); return [...f];
  }
  async function readPorts(P) {
    const b = await unzip(P.data), n = P.n; let p = 0; const num = () => { let v = 0, s = 0, c; do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128); return v % 2 ? -(v + 1) / 2 : v / 2; }, la = new Int32Array(n), lo = new Int32Array(n); let a = 0, c = 0;
    for (let k = 0; k < n; k++) { a += num(); c += num(); la[k] = a; lo[k] = c; } const kind = p, land = p + n, zone = p + 2 * n, text = new TextDecoder().decode(b.subarray(p + 4 * n)).split('\n');
    ports = Array.from({ length: n }, (_, k) => { const [name, also] = text[k].split('\t'); return { name, also: also || '', cc: P.land[b[land + k]], lat: la[k] / 1e4, lon: lo[k] / 1e4, kind: b[kind + k] & 3, rank: b[kind + k] >> 2, zone: P.zones[b[zone + 2 * k] + 256 * b[zone + 2 * k + 1]] }; });
    ports.forEach((q, k) => { const id = Math.floor(q.lat) * 1000 + Math.floor(q.lon); if (!cells.has(id)) cells.set(id, []); cells.get(id).push(q); }); names = ports.map(q => ' ' + [...forms(q.name), ...(q.also ? forms(q.also) : [])].join(' | ')); return ports;
  }
  // ports in a box, the most important first
  function inBox(S, W, N, Ea, least = 0) { const out = []; if ((N - S) * (Ea - W) > 1500) { for (const q of ports) if (q.rank >= least && q.lat >= S && q.lat <= N) { let l = q.lon; while (l < W) l += 360; while (l > W + 360) l -= 360; if (l <= Ea) out.push(q); } } else for (let j = Math.floor(S); j <= Math.floor(N); j++) for (let i = Math.floor(W); i <= Math.floor(Ea); i++) for (const q of cells.get(j * 1000 + ((i + 180) % 360 + 360) % 360 - 180) || []) if (q.rank >= least && q.lat >= S && q.lat <= N) out.push(q); return out.sort((a, b) => b.rank - a.rank); }
  function nearest(lat, lon, far = 60000) { let best = null, bd = far; const d = far / 111195, c = Math.max(0.1, Math.cos(lat * Math.PI / 180)); for (const q of inBox(lat - d, lon - d / c, lat + d, lon + d / c)) { const m = PLANE.apart(lat, lon, q.lat, q.lon); if (m < bd) { bd = m; best = q; } } return best && { port: best, metres: bd }; }
  const lands = (() => { try { const f = new Intl.DisplayNames(['en'], { type: 'region' }); return c => { try { return c ? f.of(c) : ''; } catch { return c; } }; } catch { return c => c; } })();
  /* The best matches for what somebody types: whole names first, then beginnings, then words inside the name; the more important and the nearer ones first. */
  function search(text, near, most = 8) {
    const q = plain(text); if (!q || !names) return []; const words = q.split(' '), last = words.length > 1 ? plain(lands('')) : '', out = [];
    for (let k = 0; k < ports.length; k++) {
      const s = names[k]; let at = s.indexOf(' ' + q), rest = ''; if (at < 0 && words.length > 1) { const cut = words.slice(0, -1).join(' '); at = s.indexOf(' ' + cut); rest = words[words.length - 1]; if (at >= 0 && !(s.includes(' ' + rest) || plain(lands(ports[k].cc)).split(' ').some(w => w.startsWith(rest)) || ports[k].cc.toLowerCase() === rest)) at = -1; }
      if (at < 0) continue; const p = ports[k], e = at + 1 + (rest ? q.length - rest.length - 1 : q.length), whole = e >= s.length || s[e] === ' ' && s[e + 1] === '|', first = at === 0 || s[at - 1] === '|', km = near ? PLANE.apart(near.lat, near.lon, p.lat, p.lon) / 1000 : 5000; out.push([(whole && first ? 9 : first ? 4 : 0) + p.rank * 0.62 - Math.log2(1 + km / 40) * 0.85 - (p.kind === 3 ? 1 : 0) + last.length * 0, p]);
    }
    return out.sort((a, b) => b[0] - a[0]).slice(0, most).map(z => z[1]);
  }
  return { base, ready, piece, sea, overview, get wind() { return wind; }, get offline() { return offline; }, on: f => { heard = f; }, readPorts, get ports() { return ports; }, inBox, nearest, search, land: lands, plain, seas: D.seas, islands: D.islands, doors: D.doors };
}
if (typeof module !== 'undefined') module.exports = makeWorld;
