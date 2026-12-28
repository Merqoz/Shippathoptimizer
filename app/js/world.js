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

  /* ---------- the weather for the whole map ----------
   * First a coarse one: a point every 3 degrees. Where the map is nearer, pieces of 10 x 10 degrees take its place, with a point every half or quarter of a degree. */
  let wind = null, table = null, far = null, news = () => {}, loading = 0; const near = new Array(648).fill(null), asked = new Set(), line = [], KN = 1.943844, between = (v, a, b) => Math.max(a, Math.min(b, v));
  // whole numbers out of the differences in the file, for fields of w x h points
  function undo(b, w, h) { const one = w * h; for (let p = 0; p + one <= b.length; p += one) { for (let k = 1; k < w; k++) b[p + k] += b[p + k - 1]; for (let y = 1; y < h; y++) { const q = p + y * w; b[q] += b[q - w]; for (let k = 1; k < w; k++) b[q + k] += b[q + k - 1] + b[q + k - w] - b[q + k - w - 1]; } } return b; }
  // where the fields begin: wind to the east and to the north, currents (once a day), gusts, waves
  function source(b, w, h, hours, F) { undo(b, w, h); const have = n => (n + hours.length) * w * h <= b.length ? n : -1; return { b, v: new Int8Array(b.buffer, b.byteOffset, b.length), w, h, one: w * h, hours, n: hours.length, stream: F[0], gust: have(F[1]), wave: have(F[2]), ms: NaN, ok: false, k: 0, f: 0, kd: 0, fd: 0 }; }
  // the two hours of the forecast around a moment, and how far between them
  function when(P, ms) {
    if (P.ms === ms) return P.ok; P.ms = ms; const t = (ms - table.from) / 36e5, find = l => { let k = 0; while (k < l.length - 2 && l[k + 1] <= t) k++; return [k, l.length > 1 ? between((t - l[k]) / (l[k + 1] - l[k]), 0, 1) : 0]; };
    [P.k, P.f] = find(P.hours); if (table.daily.length) [P.kd, P.fd] = find(table.daily); return P.ok = t >= P.hours[0] - 6 && t <= P.hours[P.n - 1] + 3;
  }
  // the finest source for a place, and its four neighbours there with their weights
  let o0 = 0, o1 = 0, o2 = 0, o3 = 0, w0 = 0, w1 = 0, w2 = 0, w3 = 0; function seat(lat, lon, ms) {
    const x = ((lon + 180) % 360 + 360) % 360, y = between(lat + 90, 0, 179.999), i = x / 10 | 0, j = y / 10 | 0; let P = near[j * 36 + i], gx, gy, c, e;
    if (P && when(P, ms)) { gx = (x - 10 * i) / 10 * (P.w - 1); gy = (y - 10 * j) / 10 * (P.h - 1); c = Math.min(P.w - 2, gx | 0); e = c + 1; } else if (far && when(far, ms)) { P = far; gx = x / 3; gy = Math.min(59.999, y / 3); c = Math.min(P.w - 1, gx | 0); e = (c + 1) % P.w; } else return null;
    const r = Math.min(P.h - 2, gy | 0), a = gx - c, d = gy - r; o0 = r * P.w + c; o1 = r * P.w + e; o2 = o0 + P.w; o3 = o1 + P.w; w0 = (1 - a) * (1 - d); w1 = a * (1 - d); w2 = (1 - a) * d; w3 = a * d; return P;
  }
  const mix = (a, p, one, f) => { const s = a[p + o0] * w0 + a[p + o1] * w1 + a[p + o2] * w2 + a[p + o3] * w3; if (!f) return s; p += one; return s * (1 - f) + (a[p + o0] * w0 + a[p + o1] * w1 + a[p + o2] * w2 + a[p + o3] * w3) * f; };
  // in knots, to the east and to the north; the waves in metres as they are out at sea. ms: the moment
  const SKY = {
    wind(lat, lon, ms) { const P = seat(lat, lon, ms), q = table.wind * KN; return P && [mix(P.v, P.k * P.one, P.one, P.f) * q, mix(P.v, (P.n + P.k) * P.one, P.one, P.f) * q]; },
    current(lat, lon, ms) { const n = table.daily.length, P = n ? seat(lat, lon, ms) : null, q = table.stream * KN; return P && [mix(P.v, (P.stream + P.kd) * P.one, P.one, P.fd) * q, mix(P.v, (P.stream + n + P.kd) * P.one, P.one, P.fd) * q]; },
    gust(lat, lon, ms) { const P = seat(lat, lon, ms); return !P || P.gust < 0 ? null : Math.max(mix(P.b, (P.gust + P.k) * P.one, P.one, P.f) * table.gust * KN, Math.hypot(mix(P.v, P.k * P.one, P.one, P.f), mix(P.v, (P.n + P.k) * P.one, P.one, P.f)) * table.wind * KN); },
    wave(lat, lon, ms) { const P = seat(lat, lon, ms); return !P || P.wave < 0 ? null : mix(P.b, (P.wave + P.k) * P.one, P.one, P.f) * table.wave; }
  };
  async function overview() {
    try {
      const r = await fetch(base + 'wind/index.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); const T = await r.json(), b = await fetch(`${base}wind/${T.run}/all.bin`).then(q => { if (!q.ok) throw new Error(q.status); return q.arrayBuffer(); }).then(unpack), n = T.hours.s.length, d = T.daily.length;
      T.from = Date.parse(T.start); table = T; far = source(b, 120, 61, T.hours.s, [2 * n, 2 * n + 2 * d, 3 * n + 2 * d]); wind = { run: T.run, start: T.from, ...SKY }; await ready; heard(0);
    } catch (e) { console.info('No wind for the whole world: ' + e.message); } return wind;
  }
  /* Gets the pieces for a part of the world, as far as they are not here yet. fine: the quarter degrees, where there is coast */
  function closer(S, W, N, E, fine) {
    if (!table || !index) return; const want = []; for (let j = Math.max(1, Math.floor((S + 90) / 10)); j <= Math.min(16, Math.floor((N + 90) / 10)); j++) for (let c = Math.floor((W + 180) / 10); c <= Math.floor((E + 180) / 10); c++) {
      const i = (c % 36 + 36) % 36, land = LAND.kind(index, 1, i, j), at = j * 36 + i, kind = fine && land === 2 ? 'f' : 's', had = near[at]; if (land === 1 || had && (had.kind === 'f' || kind === 's') || asked.has(kind + at) || asked.has('f' + at)) continue; want.push([kind, i, j, at]);
    }
    if (want.length > 32) return; for (const z of want) { asked.add(z[0] + z[3]); line.push(z); } load();
  }
  function load() {
    while (loading < 4 && line.length) {
      const [kind, i, j, at] = line.shift(); loading++; fetch(`${base}wind/${table.run}/${kind}/${i}_${j}.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(unpack).then(b => {
        const n = kind === 'f' ? 41 : 21, h = table.hours[kind].length; if (near[at] && near[at].kind === 'f') return; near[at] = { ...source(b, n, n, table.hours[kind], [5 * h, 2 * h, 3 * h]), kind }; const all = near.map((P, k) => P && P.kind === 'f' ? k : -1).filter(k => k >= 0 && k !== at); if (all.length > 40) { const k = all[Math.random() * all.length | 0]; near[k] = null; asked.delete('f' + k); asked.delete('s' + k); } news();
      }).catch(() => { setTimeout(() => asked.delete(kind + at), 20000); }).finally(() => { loading--; load(); });
    }
  }
  // how open the water is around a place: 1 far out at sea, 0 among islands and in fjords
  let wide = null; function open(lat, lon) {
    if (!mask) return 1; if (!wide) { const w = 1440, h = 720, R = 2, a = new Float32Array(w * h); wide = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -R; d <= R; d++) s += mask[y * w + (x + d + w) % w]; a[y * w + x] = s; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -R; d <= R; d++) s += a[between(y + d, 0, h - 1) * w + x]; wide[y * w + x] = s / ((2 * R + 1) ** 2); } }
    const x = (((lon + 180) % 360 + 360) % 360) * 4 - 0.5, y = between((90 - lat) * 4 - 0.5, 0, 718.999), i = Math.floor(x), j = y | 0, a = x - i, d = y - j, g = (u, v) => wide[v * 1440 + (u + 1440) % 1440]; return between((((1 - a) * g(i, j) + a * g(i + 1, j)) * (1 - d) + ((1 - a) * g(i, j + 1) + a * g(i + 1, j + 1)) * d - 0.5) / 0.35, 0, 1);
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
  return { base, ready, piece, sea, open, overview, closer, get wind() { return wind; }, get offline() { return offline; }, on: f => { heard = f; }, onWeather: f => { news = f; }, readPorts, get ports() { return ports; }, inBox, nearest, search, land: lands, plain, seas: D.seas, islands: D.islands, doors: D.doors };
}
if (typeof module !== 'undefined') module.exports = makeWorld;
