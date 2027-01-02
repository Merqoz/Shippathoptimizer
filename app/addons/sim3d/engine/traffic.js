/* The other ships: car ferries on their real lines, cargo ships in the fairways, fast boats, fishing boats, motor boats and other sailing boats. No graphics in here.
 *
 *   const traffic = SIM.makeTraffic(world, trip, E, { boats, lines, seed });    traffic.step(dt, t)    traffic.ships    boat.meets
 *
 * Each ship follows her lane, and keeps to the right in it. When she and another ship come too close, rules.js says who keeps clear. The one who must turns early, or slows down; the
 * other one holds her course, and acts only when nothing happens. The six boats of the trip are treated the same way: boat.meets tells their helmsmen, or you, about every ship that matters.
 *
 * lines: ferry lines [{ points: [[x, y], ...], car, speed (kn, 0 = not known), name }] on the map of the trip. */
(function (SIM) {
  'use strict';
  const { RAD, DEG, MS, wrap, clamp } = SIM;

  /* What sails about. speed in knots, turn in degrees a second at most, gain: how fast she changes speed (m/s in a second) */
  const TYPES = {
    ferry: { what: 'Car ferry', length: 105, beam: 17, speed: 13, turn: 2, gain: 0.12, trade: true }, fast: { what: 'Express boat', length: 34, beam: 10, speed: 30, turn: 3.2, gain: 0.5, trade: true },
    boat: { what: 'Passenger boat', length: 22, beam: 6, speed: 12, turn: 5, gain: 0.3, trade: true }, cargo: { what: 'Cargo ship', length: 95, beam: 15, speed: 11.5, turn: 1.1, gain: 0.04, trade: true }, tanker: { what: 'Tanker', length: 180, beam: 29, speed: 12.5, turn: 0.6, gain: 0.025, trade: true },
    fishing: { what: 'Fishing boat', length: 21, beam: 7, speed: 9, turn: 4, gain: 0.2, trade: true }, motor: { what: 'Motor boat', length: 10, beam: 3.4, speed: 19, turn: 11, gain: 0.8 }, sail: { what: 'Sailing boat', length: 11, beam: 3.5, speed: 6, turn: 8, gain: 0.12, kind: 'sail' }
  };

  /* Ways by water for ships, from one place to all others: rather in the middle than along the shore. Squares of "step" metres, the queue as lists of 50 m each.
   * clear(x, y): metres of deep water around a place, keep: how much of it a ship needs, near(x, y): only here. Gives { to(place): [[x, y], ...] or null, cost(place) } */
  SIM.waterways = function (world, a, clear, keep = 120, near = null) {
    const { w, h, cell } = world.chart, X = w * cell, Y = h * cell, step = Math.max(150, cell * 2, Math.sqrt(X * Y / 160000)), n = Math.ceil(X / step), m = Math.ceil(Y / step), far = new Float32Array(n * m).fill(Infinity), from = new Int32Array(n * m).fill(-1), room = new Float32Array(n * m).fill(-1), mid = i => [(i % n + 0.5) * step, (Math.floor(i / n) + 0.5) * step], deep = i => { if (room[i] < 0) { const p = mid(i); room[i] = near && !near(...p) ? 0 : clear(...p); } return room[i]; };
    // the nearest square with enough water
    const seat = ([x, y]) => { const p = clamp(Math.floor(x / step), 0, n - 1), q = clamp(Math.floor(y / step), 0, m - 1); let best = -1, bd = Infinity; for (let r = 0; r < 40 && (r - 1) ** 2 <= bd; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r || p + i < 0 || q + j < 0 || p + i >= n || q + j >= m) continue; const k = (q + j) * n + p + i, d = i * i + j * j; if (d < bd && deep(k) >= keep) { bd = d; best = k; } } return best; };
    const s = seat(a); if (s < 0) return { to: () => null, cost: () => Infinity }; const lists = [[s]]; far[s] = 0;
    for (let k = 0; k < lists.length; k++) { const l = lists[k]; if (!l) continue; for (let q = 0; q < l.length; q++) { const i = l[q], d = far[i]; if (Math.floor(d / 50) !== k) continue; const c = i % n, r = Math.floor(i / n); for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v || c + u < 0 || r + v < 0 || c + u >= n || r + v >= m) continue; const j = i + u + v * n, z = deep(j); if (z < keep) continue; const e = d + step * (u && v ? 1.4142 : 1) * (1 + 1.6 * Math.max(0, 1 - z / 700)); if (e < far[j] - 0.01) { far[j] = e; from[j] = i; const g = Math.floor(e / 50); (lists[g] || (lists[g] = [])).push(j); } } } lists[k] = null; }
    const open = SIM.openLine(world, clear);
    return { cost: b => { const t = seat(b); return t < 0 ? Infinity : far[t]; }, to(b) { const t = seat(b); if (t < 0 || t === s || far[t] === Infinity) return null; const path = []; for (let i = t; i >= 0; i = from[i]) path.push(mid(i)); path.reverse(); const out = [path[0]]; for (let i = 0; i < path.length - 1;) { let k = Math.min(path.length - 1, i + 60); while (k > i + 1 && !open(path[i], path[k], Math.min(keep * 0.9, clear(...path[i]), clear(...path[k])))) k--; out.push(path[k]); i = k; } return out; } };
  };
  // is there deep water, at least "least" metres to each side, all along a straight line?
  SIM.openLine = (world, clear) => ([ax, ay], [bx, by], least) => { const L = Math.hypot(bx - ax, by - ay), q = Math.ceil(L / Math.max(40, world.chart.cell)); for (let k = 1; k < q; k++) if (clear(ax + (bx - ax) * k / q, ay + (by - ay) * k / q) < least) return false; return true; };

  /* The real ferry lines out of data/ferries.js (made by world/ferries.py), those that touch the map of the trip. plane: { toXY(lat, lon) }, X, Y: the size of the map in metres */
  SIM.readFerries = async function (F, plane, X, Y) {
    const open = async s => { const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }, b = await open(F.data), names = new TextDecoder().decode(await open(F.names)).split('\n'), out = [];
    let p = 0, la = 0, lo = 0; const num = () => { let v = 0, s = 0, c; do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128); return v; }, fold = () => { const v = num(); return v & 1 ? -(v + 1) / 2 : v / 2; };
    // where the map lies, a little wider: most lines are far away from it
    const mid = plane.toLL(X / 2, Y / 2), high = Y / 2 / 111195 + 0.3, wide = X / 2 / 111195 / Math.max(0.1, Math.cos((Math.abs(mid[0]) + high) * RAD)) + 0.3;
    for (let k = 0; k < F.n; k++) {
      const car = num() === 1, speed = num() / 2, n = num(), pts = []; let a = la, c = lo, near = false; for (let i = 0; i < n; i++) { a += fold(); c += fold(); if (!i) { la = a; lo = c; } const q = [a / 1e4, c / 1e4]; pts.push(q); if (Math.abs(q[0] - mid[0]) < high && Math.abs(wrap(q[1] - mid[1])) < wide) near = true; }
      if (!near) continue; const points = pts.map(q => plane.toXY(...q)), [u, v] = [points[0], points[n - 1]], at = (q, w) => Math.hypot(q[0] - w[0], q[1] - w[1]) < 350; if (!points.some(([x, y]) => x > 0 && y > 0 && x < X && y < Y)) continue;
      // the same line is often there several times, for each way and each day of the week
      const twin = out.find(l => { const s = l.points[0], e = l.points[l.points.length - 1]; return at(u, s) && at(v, e) || at(u, e) && at(v, s); }); if (twin) { twin.car = twin.car || car; twin.name = twin.name || names[k]; twin.speed = twin.speed || speed; continue; } out.push({ points, car, speed, name: names[k].replace(/\s+[-–]\s+/g, '–') });
    } return out;
  };

  // a lane: its points with the metres along it. at(s): [x, y, course]
  function laneOf(points, more) {
    const P = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1), sum = [0]; for (let k = 1; k < P.length; k++) sum.push(sum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
    return { points: P, sum, length: sum[sum.length - 1], ...more, at(s) { let a = 0, b = P.length - 2; s = clamp(s, 0, sum[sum.length - 1]); while (a < b) { const m = a + b + 1 >> 1; if (sum[m] <= s) a = m; else b = m - 1; } const f = (s - sum[a]) / (sum[a + 1] - sum[a]), [x, y] = P[a], [u, v] = P[a + 1]; return [x + (u - x) * f, y + (v - y) * f, Math.atan2(u - x, y - v) * DEG]; } };
  }

  // ships turn slowly: the corners of a lane are cut in three rounds, where there is water enough
  function round(P, clear, least) {
    for (let k = 0; k < 3; k++) { const out = [P[0]]; for (let i = 1; i + 1 < P.length; i++) { const [a, b, c] = [P[i - 1], P[i], P[i + 1]], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), fa = Math.min(0.3, 700 / la), fc = Math.min(0.3, 700 / lc), p = [b[0] + (a[0] - b[0]) * fa, b[1] + (a[1] - b[1]) * fa], q = [b[0] + (c[0] - b[0]) * fc, b[1] + (c[1] - b[1]) * fc], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (clear(...m) < Math.min(least, clear(...b) * 0.9)) out.push(b); else out.push(p, q); } out.push(P[P.length - 1]); P = out; } return P;
  }

  /* A lane has two sides: ships keep to the right, so those that go the other way sail on the other side of the line. off(x, y): metres from the middle. Gives [there, back]; there.other is back.
   * The sides are smooth lines of their own, so that nobody has to turn sharply inside a bend */
  function sides(points, more, off) {
    const mid = laneOf(points), step = clamp(mid.length / 60, 20, 150), n = Math.max(2, Math.round(mid.length / step)), one = (way, ends) => {
      const at = i => { const s = clamp(way ? n - i : i, 0, n) / n * mid.length, [x, y] = mid.at(s); return [x, y]; }, P = Array.from({ length: n + 1 }, (_, i) => at(i)); let W = P.map(([x, y], i) => off(x, y) * Math.min(1, Math.min(i, n - i) * step / 1300)); const soft = (a, k) => { for (let q = 0; q < k; q++) a = a.map((v, i) => i && i < a.length - 1 ? Array.isArray(v) ? [(a[i - 1][0] + 2 * v[0] + a[i + 1][0]) / 4, (a[i - 1][1] + 2 * v[1] + a[i + 1][1]) / 4] : (a[i - 1] + 2 * v + a[i + 1]) / 4 : v); return a; }; W = soft(W, 14);
      const w = Math.max(1, Math.round(500 / step)), Q = soft(P.map(([x, y], i) => { const a = P[Math.max(0, i - w)], b = P[Math.min(n, i + w)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [x - (b[1] - a[1]) / L * W[i], y + (b[0] - a[0]) / L * W[i]]; }), 6), out = [Q[0]];
      for (let i = 1; i <= n; i++) { const a = P[Math.max(0, i - w)], b = P[Math.min(n, i + w)], l = out[out.length - 1]; if (i === n || (Q[i][0] - l[0]) * (b[0] - a[0]) + (Q[i][1] - l[1]) * (b[1] - a[1]) > 0.3 * step * Math.hypot(b[0] - a[0], b[1] - a[1])) out.push(Q[i]); } return laneOf(out, { ...more, ends });
    }, e = more.ends || ['turn', 'turn'], there = one(false, e), back = one(true, [e[1], e[0]]); there.other = back; back.other = there; there.middle = back.middle = mid; return [there, back];
  }

  SIM.makeTraffic = function (world, trip, E, o = {}) {
    const rnd = SIM.random(o.seed || 11), pick = l => l[Math.floor(rnd() * l.length)], chart = world.chart, X = chart.w * chart.cell, Y = chart.h * chart.cell, coarse = Math.max(1, chart.cell / 25), boats = o.boats || [], pol = o.pol, ships = [], lanes = [], news = [], shipDeep = world.toDeep, inside = (x, y, m = 0) => x > m && y > m && x < X - m && y < Y - m;
    const routes = trip.routes.map(r => laneOf(r.points)), course = routes[trip.selected || 0], marks = routes.flatMap(r => { const out = []; for (let s = 0; s <= r.length; s += Math.max(600, r.length / 200)) out.push(r.at(s)); return out; }), beside = (x, y) => { let d = Infinity; for (const m of marks) { const q = (m[0] - x) ** 2 + (m[1] - y) ** 2; if (q < d) d = q; } return Math.sqrt(d); };      // metres to the nearest of the routes
    // would a ship that starts here run into another one within some minutes?
    const crowded = (z, x, y, c) => { const a = c * RAD, me = { x, y, vx: Math.sin(a) * z.cruise, vy: -Math.cos(a) * z.cruise }; return boats.some(b => Math.hypot(b.x - x, b.y - y) < 900) || ships.some(q => { const d = Math.hypot(q.x - x, q.y - y), h = q.head * RAD; if (d < 700 || d > 5000) return d < 700; const n = SIM.nearest(me, { x: q.x, y: q.y, vx: Math.sin(h) * q.u, vy: -Math.cos(h) * q.u }); return n.tcpa > 0 && n.tcpa < 280 && n.cpa < 160; }); };
    const add = (type, lane, s, way, more = {}) => { if (way < 0) { s = lane.other.length * (1 - s / lane.length); lane = lane.other; } const T = TYPES[type], k = 0.88 + 0.24 * rnd(), z = { id: ships.length, type, what: T.what, name: T.what, kind: T.kind || 'power', trade: !!T.trade, length: T.length * k, beam: T.beam * k, turn: T.turn, gain: T.gain, cruise: T.speed * (0.9 + 0.2 * rnd()) * MS, lane, s, x: 0, y: 0, head: 0, u: 0, vx: 0, vy: 0, side: 0, rate: 0, wait: 0, meets: [], signal: null, dodge: null, lean: null, own: '', away: 0, tail: null, wind: null, wind0: null, tackAt: -1e9, board: 0, twa: 0, tws: 0, seed: rnd(), near: true, line: '', ...more }; let [x, y, c] = lane.at(s); for (let k = 1; k < 30 && crowded(z, x, y, c); k++) { z.s = s = (s + lane.length * 0.137) % lane.length; [x, y, c] = lane.at(s); }      // nobody starts on top of somebody else
      Object.assign(z, { x, y, head: (c + 360) % 360, u: z.cruise }); ships.push(z); return z; };

    /* ---------- lanes ---------- */
    // ferries on their real lines, where one of the routes passes within some miles
    const reach = Math.max(9000, 40 * chart.cell); let small = 0; for (const l of (o.lines || []).slice().sort((a, b) => b.car - a.car || !!b.name - !!a.name)) {      // car ferries first
      if (!l.points.some(p => inside(...p)) || ships.length > 44 || !l.car && (small > 9 || rnd() < (l.name ? 0.3 : 0.7))) continue; const [lane] = sides(l.points, { quay: true, name: l.name, ends: ['quay', 'quay'] }, (x, y) => clamp((world.toLand(x, y) - 60) / 4, 0, 80)); if (lane.length < 900 || lane.length > 9e5) continue;
      const step = Math.max(400, lane.length / 80); let d = Infinity, wet = 0, all = 0; for (let s = 0; s <= lane.length; s += step) { const [x, y] = lane.at(s); all++; if (!inside(x, y)) continue; if (world.toLand(x, y) > 0) wet++; d = Math.min(d, beside(x, y)); } if (d > reach || wet < 0.5 * all) continue; lanes.push(lane); if (!l.car) small++;
      const type = l.car ? 'ferry' : l.speed > 21 || !l.speed && lane.length > 15000 ? 'fast' : 'boat', size = type === 'ferry' ? clamp(48 + lane.length / 170, 52, lane.length > 90000 ? 190 : 130) : TYPES[type].length, n = lane.length > 5500 && l.car ? 2 : 1;
      for (let k = 0; k < n; k++) add(type, lane, lane.length * (n > 1 ? 0.05 + 0.9 * rnd() : rnd()), k % 2 ? -1 : 1, { length: size, beam: type === 'ferry' ? 11 + size * 0.055 : TYPES[type].beam, cruise: (l.speed ? clamp(l.speed * 1.12, 6, l.car ? 22 : 34) : type === 'ferry' ? clamp(9.5 + lane.length / 3500, 9.5, 19) : TYPES[type].speed) * MS, name: l.name || TYPES[type].what, line: l.name });
    }
    /* Fairways: from the edge of the chart past the start and the finish and on to another edge, ships both ways. One takes the shortest way, one goes along your route.
     * gates: places at the edge with deep water. A ship that leaves the chart there comes back at the other end */
    const ends = [course.at(0), course.at(course.length)], gates = [], openLine = SIM.openLine(world, shipDeep), fill = (lane, gap, type) => { const n = clamp(Math.round(lane.length / gap), 1, 13); for (let k = 0; k < 2 * n; k++) add(type(), lane, lane.length * (Math.floor(k / 2) + 0.15 + 0.7 * rnd()) / n, k % 2 ? -1 : 1); };
    { const m = 420, side = Math.max(2500, (X + Y) / 60); for (let d = side / 2; d < X; d += side) gates.push([d, m], [d, Y - m]); for (let d = side / 2; d < Y; d += side) gates.push([m, d], [X - m, d]); } const doors = gates.filter(p => shipDeep(...p) > 220 * Math.sqrt(coarse));
    const dense = (P, d) => { const l = laneOf(P), out = []; for (let s = 0; s < l.length; s += d) out.push(l.at(s).slice(0, 2)); out.push(P[P.length - 1].slice(0, 2)); return out; };
    // two ways that meet in a harbour are joined outside it: a, up to the first place from which b can be reached in a straight line, and on along b
    const join = (a, b) => { const A = dense(a, 300), B = dense(b, 300); for (let i = 0; i < A.length; i++) for (let j = B.length - 1; j >= 0; j--) if (Math.hypot(A[i][0] - B[j][0], A[i][1] - B[j][1]) < 900 && openLine(A[i], B[j], Math.min(90, shipDeep(...A[i]) * 0.9, shipDeep(...B[j]) * 0.9))) return [...A.slice(0, i + 1), ...B.slice(j)]; return [...A, ...B.slice(1)]; };
    const thin = P => { const out = [P[0]]; for (let i = 0; i < P.length - 1;) { let k = Math.min(P.length - 1, i + 40); while (k > i + 1 && !openLine(P[i], P[k], Math.min(110, shipDeep(...P[i]) * 0.9, shipDeep(...P[k]) * 0.9))) k--; out.push(P[k]); i = k; } return out; };
    { let S = null, F = null, keep = 0; for (keep of [120, 80, 50, 30]) { S = SIM.waterways(world, ends[0], shipDeep, keep); if (S.cost(ends[1]) < Infinity) break; S = null; } if (S) {
      F = SIM.waterways(world, ends[1], shipDeep, keep); const whole = S.cost(ends[1]), best = (A, B) => doors.reduce((g, p) => { const c = A.cost(p) + (B.cost(p) < 0.92 * whole ? whole : 0); return c < g[0] ? [c, p] : g; }, [Infinity, null])[1], g0 = best(S, F), g1 = best(F, S), along = laneOf(course.points), line = [], main = S.to(ends[1]);
      const mine = SIM.waterways(world, ends[0], shipDeep, keep, (x, y) => { for (let s = 0; s <= along.length; s += Math.max(900, along.length / 200)) { const [a, b] = along.at(s); if ((a - x) ** 2 + (b - y) ** 2 < 2600 * 2600 * coarse) return true; } return false; }).to(ends[1]);
      for (const way of [main, mine]) { if (!way || line.length && !dense(way, 1500).some(p => dense(line[0], 700).every(q => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1800))) continue; let P = way; const a = g0 && S.to(g0), b = g1 && F.to(g1); if (a) P = join(a.reverse(), P); if (b) P = join(P, b); line.push(P); const R = round(thin(P), shipDeep, 90); if (R.length < 2 || laneOf(R).length < 2500) continue; const [lane] = sides(R, { main: true, ends: [a ? 'edge' : 'stop', b ? 'edge' : 'stop'] }, (x, y) => clamp((shipDeep(x, y) + 15) / 2.7, 26, 280)); lanes.push(lane); fill(lane, line.length > 1 ? 15000 : 17000, () => rnd() < 0.66 ? 'cargo' : pick(['fishing', 'fishing', 'boat', 'fast'])); }
    } }
    // ways across the route, straight over open water: to the edge of the chart, or to a place that lies well off all routes
    const across = clamp(Math.round(course.length / 11000), 3, 12); for (let k = 0, tries = 0; k < across && tries < 260; tries++) {
      const r = pick(routes), [x, y, c] = r.at(r.length * ((k + rnd()) / across)), a = (c + 90 + (rnd() - 0.5) * 100) * RAD, far = Math.min(30000, 0.5 * (X + Y)), limit = 170 * Math.sqrt(coarse); if (shipDeep(x, y) < limit) continue;
      const run = q => { let d = 0; for (;;) { const u = x + Math.sin(a) * q * (d + 200), v = y - Math.cos(a) * q * (d + 200); if (!inside(u, v, 300)) return [d, 'edge']; if (d >= far || shipDeep(u, v) < limit) return [d, 'stop']; d += 200; } }, one = run(1), two = run(-1), at = (d, q) => [x + Math.sin(a) * q * d, y - Math.cos(a) * q * d];
      if (one[0] + two[0] < (tries < 160 ? 7000 : 4000) || [[one, 1], [two, -1]].some(([[d, kind], q]) => d < 1300 || kind === 'stop' && beside(...at(d, q)) < 750)) continue; k++; const [lane] = sides([at(two[0], -1), [x, y], at(one[0], 1)], { cross: true, ends: [two[1], one[1]] }, (x, y) => clamp((shipDeep(x, y) - 60) / 3, 0, 180)); lanes.push(lane); const big = lane.length > 22000 && shipDeep(x, y) > 1200;
      add(big && rnd() < 0.5 ? 'tanker' : pick(['cargo', 'cargo', 'fishing', 'boat']), lane, lane.length * rnd(), rnd() < 0.5 ? 1 : -1); if (lane.length > 15000) add(pick(['cargo', 'fishing']), lane, lane.length * rnd(), rnd() < 0.5 ? 1 : -1);
    }
    // small boats: they go from place to place beside the routes
    const spot = (r, wide, least) => { for (let k = 0; k < 60; k++) { const [x, y] = r.at(r.length * rnd()), a = rnd() * 6.283, d = wide * Math.sqrt(rnd()), p = [x + Math.sin(a) * d, y - Math.cos(a) * d]; if (inside(...p, 400) && world.toShoal(...p) > least && beside(...p) > 150) return p; } return null; };
    const free = (a, b, least) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 60); for (let k = 0; k <= n; k++) if (world.toShoal(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) < least) return false; return true; };
    const roam = (type, count, wide, least, long, more) => { for (let k = 0, tries = 0; k < count && tries < count * 40; tries++) { const a = spot(pick(routes), wide, least), b = a && spot({ at: () => a, length: 1 }, long, least); if (!b || Math.hypot(a[0] - b[0], a[1] - b[1]) < long * 0.3 || !free(a, b, least * 0.7)) continue; k++; const [lane] = sides([a, b], { roam: true }, () => 0); add(type, lane, lane.length * rnd(), 1, more); } };
    const few = clamp(course.length / 90000, 0.5, 2.2); roam('fishing', Math.round(4 * few), 4500 * Math.sqrt(coarse), 380, 3200, { kind: 'fishing', cruise: 3.1 * MS, name: 'Fishing boat, fishing' }); roam('motor', Math.round(6 * few), 2500 * Math.sqrt(coarse), 110, 6000); roam('sail', Math.round(7 * few), 3000 * Math.sqrt(coarse), 160, 7000);

    /* ---------- one ship, one step ---------- */
    const deepFor = z => z.length > 40 ? shipDeep : world.toShoal, open = (z, d, least) => { const k = d * RAD, L = Math.max(60, z.u * 25 + z.length); for (const m of [0.6, 1.3, 2.4]) if (deepFor(z)(z.x + Math.sin(k) * L * m, z.y - Math.cos(k) * L * m) < least) return false; return true; };
    // where her lane takes her: the course of the lane where she will be in some seconds, and a little towards the lane when she is beside it. Before a quay she slows down
    function lead(z, dt) {
      const l = z.lane, [ax, ay, c] = l.at(z.s), h = c * RAD, along = (z.x - ax) * Math.sin(h) - (z.y - ay) * Math.cos(h), side = (z.x - ax) * Math.cos(h) + (z.y - ay) * Math.sin(h), v = Math.max(z.u, 0.5 * z.cruise); let e = side;
      if (along > -5 && Math.abs(side) < 90) z.s = Math.min(l.length, z.s + clamp(along, 0, z.u * dt * 3 + 25));
      else { let bd = Math.hypot(z.x - ax, z.y - ay) - 1, bs = z.s; for (let k = 1; k <= 10; k++) { const s = z.s + v * 9 * k, [p, q] = l.at(s), d = Math.hypot(z.x - p, z.y - q); if (d < bd) { bd = d; bs = s; } } z.s = Math.min(l.length, bs); const [p, q, g] = l.at(z.s), w = g * RAD; e = (z.x - p) * Math.cos(w) + (z.y - q) * Math.sin(w); }      // round a bend, or on the way back to the lane: the nearest place on it
      const end = l.length - z.s, lag = v * (4 + z.length / 14), soft = Math.max(60, 1.5 * z.length + v * 7); let kn = z.cruise;
      if (l.quay) kn = Math.min(kn, Math.sqrt(1.4 + 2 * z.gain * 0.75 * Math.max(0, end - z.length * 0.4))); else if (l.ends[1] === 'stop') kn = Math.min(kn, Math.sqrt(0.6 + 2 * z.gain * 0.75 * Math.max(0, end - 150))); return [l.at(z.s + lag)[2] - Math.atan(e / soft) * DEG, kn, end];
    }
    const start = (z, lane, s) => { const [x, y, c] = lane.at(s); return Object.assign(z, { lane, s, x, y, head: (c + 360) % 360, dodge: null }); };
    function move(z, dt, t) {
      // out of the chart. After a while she, or another one like her, comes in at the other end
      if (z.away) { z.away -= dt; if (z.away > 0) return; const [x, y] = z.lane.at(160); if (boats.some(b => Math.hypot(b.x - x, b.y - y) < 3500) || ships.some(q => q !== z && Math.hypot(q.x - x, q.y - y) < 1200)) { z.away = 90; return; } start(z, z.lane, 160); z.away = 0; z.u = z.cruise; return; }
      // at the quay, or lying still at the end of her way: then she turns when no boat is near. A car ferry has two bows
      if (z.wait > 0) { z.wait -= dt; z.u = z.vx = z.vy = 0; if (z.wait <= 0) { if (!z.lane.quay && boats.some(b => Math.hypot(b.x - z.x, b.y - z.y) < 2500)) { z.wait = 60; return; } const { x, y } = z; start(z, z.lane.other, 0); if (!z.lane.quay) Object.assign(z, { x, y }); z.kind = z.own; } return; }
      let [want, kn, end] = lead(z, dt); const last = z.lane.ends[1]; if (end < (last === 'quay' ? 25 : last === 'stop' ? 170 : 150)) {
        if (last === 'turn') { if (!open(z, z.head, 60) || boats.every(b => Math.hypot(b.x - z.x, b.y - z.y) > 500)) { z.lane = z.lane.other; z.s = 0; } }      // small boats turn round, but not just beside one of the six: then she goes straight on for a while
         else if (last === 'edge') { Object.assign(z, { away: 120 + 600 * z.seed, x: -1e7, y: -1e7, u: 0, vx: 0, vy: 0, dodge: null, near: false }); return; }
        else { z.wait = last === 'quay' ? 200 + 500 * z.seed : 900 + 900 * z.seed; z.u = z.vx = z.vy = 0; z.own = z.kind; if (last === 'stop') z.kind = 'stuck'; z.dodge = null; return; }
      }
      if (z.kind === 'sail') [want, kn] = under(z, want, t); if (z.tail) { const u = z.tail.u, gap = z.tail.s - z.s - (z.length + z.tail.length) / 2 - 260; kn = Math.min(kn, gap > 0 ? Math.sqrt(u * u + 2.2 * z.gain * gap) : Math.max(0, u + gap * 0.012)); }      // she could still stop when the ship ahead stops
      if (z.dodge) { want = z.dodge.d; kn = Math.min(kn, z.dodge.f * z.cruise); }
      const rate = clamp(wrap(want - z.head) * 0.12, -z.turn, z.turn); z.rate += (rate - z.rate) * Math.min(1, dt / (0.6 + z.length / 45)); z.head = (z.head + z.rate * dt + 360) % 360; z.u += clamp(kn - z.u, -z.gain * 1.6 * dt, z.gain * dt); const a = z.head * RAD; z.vx = Math.sin(a) * z.u; z.vy = -Math.cos(a) * z.u; z.x += z.vx * dt; z.y += z.vy * dt;
    }
    // another sailing boat: not closer to the wind than 45 degrees. Against the wind she tacks every five minutes or so
    function under(z, want, t) {
      const [u, v] = z.wind || (z.wind = world.wind(z.x, z.y, t, true)), from = Math.atan2(-u, -v) * DEG, a = wrap(from - want), best = SIM.bestAngle(pol, Math.hypot(u, v)) + 3; let d = want; if (Math.abs(a) < best) { if (t * 3600 - z.tackAt > 240 + 200 * z.seed) { z.tackAt = t * 3600; z.board = a > 0 ? 1 : 0; if (rnd() < 0.5) z.board = 1 - z.board; } d = from - (z.board ? 1 : -1) * best; if (!open(z, d, 90)) { z.board = 1 - z.board; z.tackAt = t * 3600; d = from - (z.board ? 1 : -1) * best; } }
      const rel = wrap(from - z.head); z.side = rel > 0 ? 1 : 0; z.twa = rel; z.tws = Math.hypot(u, v); z.cruise = Math.max(0.6, SIM.polarSpeed(pol, z.tws, Math.max(38, Math.abs(rel)))) * MS; return [d, z.cruise];
    }

    /* ---------- who meets whom ---------- */
    const deals = new Map(), norway = o.norway === undefined ? trip.zone === 'Europe/Oslo' : o.norway, RANGE = 7500;
    const crew = boats.map((b, i) => ({ id: -1 - i, b, x: 0, y: 0, vx: 0, vy: 0, head: 0, length: b.spec.length, kind: 'sail', side: 0, meets: b.meets = [], trade: !!b.spec.shape, near: true }));      // trade: a ship at work, not a pleasure boat
    function sees(a, b, dist) { if (dist < 500) return true; const n = Math.min(14, Math.ceil(dist / 260)); for (let k = 1; k < n; k++) if (world.toLand(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n) <= 0) return false; return true; }
    const roomAt = z => clamp((Math.min(world.toLand(z.x, z.y), 2500) - 120) / 900, 0, 1), busy = (x, y) => { for (const l of lanes) if (l.quay) for (const p of [l.points[0], l.points[l.points.length - 1]]) if (Math.abs(p[0] - x) < 1100 && Math.abs(p[1] - y) < 1100) return true; return false; };
    // two ships that both follow their lanes round a bend may point at each other for a while, and still pass each on her own side
    function apart(a, b, tcpa) {
      if (a.b || b.b || a.lane.roam || b.lane.roam || a.wait > 0 || b.wait > 0 || a.dodge || b.dodge) return false; const T = Math.min(420, tcpa + 90), va = Math.max(a.u, 0.7 * a.cruise), vb = Math.max(b.u, 0.7 * b.cruise); let low = Infinity, turn = 0; for (let k = 0; k <= 28; k++) { const s = T * k / 28, p = a.lane.at(a.s + va * s), q = b.lane.at(b.s + vb * s), d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < low) { low = d; turn = Math.abs(wrap(p[2] - q[2])); } }
      return low > (turn > 145 || turn < 25 ? (a.beam + b.beam) / 2 + 28 : (a.length + b.length) / 2 + 40);
    }
    let turnsOf = 0; function look(t) {
      const all = turnsOf++ % 4 === 0;      // ships far from all boats look about only every fourth time
      const act = []; for (const c of crew) { const b = c.b; c.meets.length = 0; if (b.moored) continue; const [cu, cv] = b.current, a = b.cog * RAD, v = b.sog * MS; Object.assign(c, { x: b.x, y: b.y, head: b.head, kind: b.engine ? 'power' : 'sail', side: b.side, vx: Math.sin(a) * v, vy: -Math.cos(a) * v }); act.push(c); }
      for (const z of ships) { z.wind = null; z.tail = null; z.near = false; for (const c of crew) if (Math.abs(c.x - z.x) < 16000 && Math.abs(c.y - z.y) < 16000) z.near = true; if (z.near || all) z.meets.length = 0; if ((z.near || all) && !z.away && !(z.wait > 0 && z.lane.quay)) act.push(z); }
      act.sort((a, b) => a.x - b.x); for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length && act[j].x - act[i].x < RANGE; j++) {
        const first = act[i].id < act[j].id, a = first ? act[i] : act[j], b = first ? act[j] : act[i], dy = b.y - a.y; if (dy > RANGE || dy < -RANGE || a.b && b.b || !a.near && !b.near && !all) continue; const key = a.id * 1000 + b.id;
        // two ships in the same lane, nearly as fast as each other: the one behind stays behind
        if (a.lane && a.lane === b.lane && !a.lane.roam) { const [f, g] = a.s < b.s ? [a, b] : [b, a]; if (f.cruise < 1.3 * g.cruise && g.s - f.s < 1500 && !(f.wait > 0) && !(g.wait > 0)) { if (!f.tail || g.s < f.tail.s) f.tail = g; if (g.s - f.s > (f.length + g.length) / 2 + 130) { deals.delete(key); continue; } } }
        const n = SIM.nearest(a, b); let deal = deals.get(key); if (!deal && n.dist > 480 && (n.tcpa < -5 || n.tcpa > 720)) continue;
        const room = Math.min(roomAt(a), roomAt(b)), full = SIM.space(a, b, room), space = deal && deal.rule === 13 ? Math.max(0.6 * full, 18 + (a.length + b.length) / 2) : full, danger = n.tcpa > 0 && n.tcpa < 600 && n.cpa < space;
        if (!deal) { if (!danger || !sees(a, b, n.dist) || n.dist < 4500 && apart(a, b, n.tcpa)) continue; const tight = room < 0.34 || busy(a.x, a.y), d = SIM.duty(a, b, { tight, norway, wind: world.wind(a.x, a.y, t, true) }); deals.set(key, deal = { ...d, tight, since: t }); }
        else if (n.dist > 1.25 * space && (n.tcpa < -8 || n.cpa > 1.7 * space && n.tcpa > 0) && (deal.rule !== 13 || n.dist > 2.2 * space) || n.dist > RANGE * 0.95) { deals.delete(key); continue; }
        // the engine was started or stopped, or she went about: another rule may count now
        if (deal.rule !== 13 && (deal.ka !== a.kind || deal.kb !== b.kind || a.kind === 'sail' && b.kind === 'sail' && (deal.sa !== a.side || deal.sb !== b.side))) { if (deal.ka) Object.assign(deal, SIM.duty(a, b, { tight: deal.tight, norway, wind: world.wind(a.x, a.y, t, true) })); Object.assign(deal, { ka: a.kind, kb: b.kind, sa: a.side, sb: b.side }); }
        const stands = deal.first === 'keep' ? a : b, gives = stands === a ? b : a, large = deal.first !== 'both' && stands.length > 80 && gives.length < 30; if (n.tcpa > 0 && n.tcpa < (large ? 22 : Math.max(55, 25 + Math.max(a.length, b.length) * 0.5)) && n.cpa < 0.6 * space) deal.last = true;      // a large ship cannot dodge a small boat in the last minutes: the small one has time
        const other = { give: 'keep', keep: 'give', both: 'both' }[deal.first], tell = (me, her, act) => me.meets.push({ ship: her, act, rule: deal.rule, how: deal.how, cpa: n.cpa, tcpa: n.tcpa, dist: n.dist, space, danger, last: !!deal.last, tight: deal.tight }); tell(a, b, deal.first); tell(b, a, other);
      }
    }
    // those that a ship must keep clear of now: by the rules, or because the other one does nothing
    const avoid = SIM.avoid = (meets, me) => { const out = []; for (const m of meets) { const s = m.ship, must = m.act !== 'keep' || m.last; if (!must) continue; out.push({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, head: s.head, space: m.space, ahead: m.act === 'give' && m.rule !== 13 ? false : undefined, port: m.rule === 14 || m.act === 'keep' && SIM.bearing(me, s) < 0 }); } return out; };
    // a ship chooses her course and speed. The first turn is told with the horn: one short for starboard, two for port, five when she doubts that the other one keeps clear
    const TURNS = [0, 8, -8, 16, -16, 26, -26, 38, -38, 52, -52, 70, -70, 90], SLOW = [1, 0.62, 0.3, 0.08];
    function decide(z, t) {
      const list = avoid(z.meets, z), was = z.dodge, horn = n => { if (z.kind !== 'power' || z.length < 12) return; z.signal = { n, at: t }; news.push([z, n]); }; if (z.meets.some(m => m.act === 'keep' && m.last) && (!z.signal || t - z.signal.at > 0.025)) horn(5); if (!list.length) { z.dodge = null; return; }
      const [want] = lead(z, 0), from = z.kind === 'sail' ? Math.atan2(-z.wind0[0], -z.wind0[1]) * DEG : 0, tries = [], least = z.length > 40 ? 70 : 45;
      for (const q of TURNS) { const d = want + q; if (z.kind === 'sail' && Math.abs(wrap(from - d)) < 40) continue; if (q && !open(z, d, least * Math.min(1, deepFor(z)(z.x, z.y) / least))) continue; const a = d * RAD; for (const f of SLOW) { const v = f * z.cruise, turn = wrap(d - z.head), late = Math.abs(turn) / z.turn / 2 + 1.5 + z.length / 45, slow = Math.max(0, z.u - v) / (z.gain * 1.6) / 2, vx = Math.sin(a) * v, vy = -Math.cos(a) * v, ux = Math.sin(a) * z.u, uy = -Math.cos(a) * z.u, cost = Math.abs(q) * (q < 0 ? 1.25 : 1) + (1 - f) * (z.length > 60 ? 70 : 46) + (!was ? 0 : Math.abs(wrap(was.d - d)) < 9 ? was.f === f ? -16 : -6 : 0) + (z.lean && t - z.lean[1] < 0.03 && z.lean[0] * q < 0 ? 26 : 0); tries.push({ vx, vy, dx: (z.vx - ux) * late + (ux - vx) * slow, dy: (z.vy - uy) * late + (uy - vy) * slow, cost, turn, d, f, q }); } }
      if (!tries.length) { z.dodge = { d: z.head, f: 0.08 }; return; } const { best } = SIM.clearest(z, tries, list, 600); if (!best.q && best.f === 1) { z.dodge = null; return; } if (!was && Math.abs(best.q) > 7 && !(z.lean && t - z.lean[1] < 0.03)) horn(best.q > 0 ? 1 : 2); if (best.q) z.lean = [Math.sign(best.q), t]; z.dodge = best;
    }

    let clock = 0, slow = 0; const traffic = { ships, lanes, news, deals, get crew() { return crew; }, avoid,
      step(dt, t) {
        for (const z of ships) if (z.near) move(z, dt, t); slow += dt; if (slow > 4) { for (const z of ships) if (!z.near) { const n = Math.ceil(slow / 4); for (let k = 0; k < n; k++) move(z, slow / n, t); } slow = 0; }
        clock += dt; if (clock < 1) return; clock = 0; look(t); for (const z of ships) if ((z.near || turnsOf % 4 === 1) && !z.away && !(z.wait > 0) && (z.meets.length || z.dodge)) { if (z.kind === 'sail') z.wind0 = world.wind(z.x, z.y, t, true); decide(z, t); }
      },
      // the hull of a ship against a boat: how far apart they are, below 0 when they touch
      gap(z, b) { const a = z.head * RAD, dx = b.x - z.x, dy = b.y - z.y, s = clamp(dx * Math.sin(a) - dy * Math.cos(a), -z.length / 2, z.length / 2); return Math.hypot(dx - Math.sin(a) * s, dy + Math.cos(a) * s) - z.beam / 2 - 0.16 * (b.spec ? b.spec.length : b.length) * 1.5; }
    };
    look(trip.t0); return traffic;
  };
  Object.assign(SIM, { SHIPS: TYPES, laneOf });
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
