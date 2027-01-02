/* Ties the page together: trip choices, background workers, results.
 *
 * A trip is worked out in a region (R): the detailed chart between Bergen and Haugesund (HOME), or water anywhere else in the world, made for the trip by js/region.js.
 * Everything about a region follows it: the flat map in metres (plane), depths, forecast (src), other versions of it (many), dark hours, clock.
 * Times are hours since the forecast of the region began. */
(async function () {
  'use strict';
  const $ = id => document.getElementById(id), P = window.PLACES, E = makeEngine(), SHIPS = makeShips(), OIL = makeOil(), touch = matchMedia('(pointer: coarse)').matches;      // phones and tablets have less memory
  const COLORS = ['#C2007B', '#3E7FE0', '#0F7A3E', '#D07A00', '#5B3FA8', '#5A5F66'];
  const html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem('route.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('route.' + k, JSON.stringify(v)); } catch { /* private window: settings just last until it closes */ } } };

  /* ---------- data ---------- */
  const bytes = b64 => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
  const unzip = async b64 => new Uint8Array(await new Response(new Blob([bytes(b64)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const C = window.CHART, homeChart = { w: C.w, h: C.h, cell: C.cell, west: C.west, north: C.north, islands: C.islands }, xy = p => [p[0] - C.west, C.north - p[1]];
  const homeDepth = E.unpackDepth(await unzip(C.depth), C.w, C.h), PLANE = makePlane(GEO), LANDS = makeLand(PLANE), homePlane = PLANE.utm(C.west, C.north);

  function land(b, step) {
    let p = 0; const num = () => { let v = 0, s = 0, c; do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128); return v % 2 ? -(v + 1) / 2 : v / 2; };
    const out = []; for (let n = num(); n > 0; n--) {
      const rings = [], box = [1e9, 1e9, -1e9, -1e9]; for (let r = num(); r > 0; r--) {
        const k = num(), a = new Float32Array(k * 2); let x = 0, y = 0;
        for (let i = 0; i < k; i++) { x += num(); y += num(); const u = x * step, v = y * step; a[2 * i] = u; a[2 * i + 1] = v; box[0] = Math.min(box[0], u); box[1] = Math.min(box[1], v); box[2] = Math.max(box[2], u); box[3] = Math.max(box[3], v); }
        rings.push(a);
      }
      out.push({ box, rings });
    } return out;
  }
  const coast = land(await unzip(C.coast), 5);

  // Everything about one forecast: wind and current, the tide in the narrow sounds, gusts and waves.
  const GRID = { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 }, SEA = { ...homeChart, depth: homeDepth }, sounds = P.streams.map(z => ({ ...z, line: z.line.map(xy) }));
  function weather(kind, f, table, waves, more) {
    const streams = TIDE.correct(f.current, table, sounds, P.springTide), sea = SEASTATE.make(SEA, f.wind, E.read, GRID, f.gust, waves);
    return { kind, start: f.start, hours: f.hours, tide: table || [], streams, gustKind: sea.gust.kind, waveKind: sea.wave.kind, wx: E.makeWeather(f.wind, f.current, sea.gust, sea.wave), ...more };
  }
  const world = makeWorld({ PLANE, LAND: LANDS, bytes, unzip, base: location.protocol === 'file:' ? 'https://merqoz.github.io/Shippathoptimizer/world/' : new URL('world/', location.href).href });
  const marks = makeMarks({ PLANE, base: world.base, near: window.MARKS });
  let src, trouble = ''; const L = window.LIVE, web = location.protocol !== 'file:';      // web: opened as a page, not from a folder with Start.bat
  if (web) { const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'app.webmanifest'; document.head.append(l); }      // lets a phone put it on the home screen
  if (L && (L.detail || L.wind)) {
    try {
      let f = null, fine = false; if (L.detail) f = await DETAIL.forecast(L.detail, C, unzip), fine = true; else f = GRIB.forecast(bytes(L.wind), bytes(L.current), C);
      const age = (Date.now() - f.start) / 36e5; if (age < -1 || f.hours - age < 30) throw new Error('The downloaded forecast is out of date.');
      let waves = null; if (L.waves) try { waves = GRIB.waves(bytes(L.waves), C, f.start, f.hours, GRID); } catch (err) { console.info(err.message); }
      src = weather('live', f, TIDE.parse(L.tide, f.start), waves, { fetched: L.fetched, fine });
    } catch (err) { trouble = /^The |^Wind /.test(err.message) ? err.message : web ? 'The forecast on this page is damaged. A new one comes in some hours.' : 'The downloaded file is damaged. Delete app\\data\\live.js and run Start.bat again.'; }
  } else if (L && L.error) trouble = L.error;
  if (!src) {                                                          // the sample day is only fetched when it is needed
    if (!window.ARCHIVE) await new Promise((ok, no) => { const t = document.createElement('script'); t.src = 'data/forecast-archive.js'; t.onload = ok; t.onerror = () => no(new Error('The sample forecast is missing.')); document.head.append(t); });
    const A = window.ARCHIVE, ints = async o => { const b = await unzip(o.data); return new Int16Array(b.buffer, b.byteOffset, b.length / 2); };
    const wind = E.unpackField(A.wind, await ints(A.wind), A.hours), current = E.unpackField(A.current, await ints(A.current), A.hours), bits = await unzip(A.current.have);
    current.have = Uint8Array.from({ length: current.nx * current.ny }, (_, i) => bits[i >> 3] >> (7 - (i & 7)) & 1);
    src = weather('archive', { start: Date.parse(A.start), hours: A.hours, wind, current }, TIDE.check(A.tide), null, {});
  }

  // Versions of the wind forecast, to see how sure an answer is. Where there is only one forecast: typical mistakes instead, up to about
  // 3 hours early or late, 20 % weaker or stronger and 20 degrees to either side.
  function madeUp() {
    let z = 7; const rnd = () => (z = z * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()), list = [];
    for (let i = 0; i < 15; i++) { const a = { shift: 1.5 * g(), k: 0.1 * g(), turn: 10 * g() }; list.push(a, { shift: -a.shift, k: -a.k, turn: -a.turn }); }
    return { kind: 'made', members: 30, nx: 32, ny: 64, step: 2500, x0: 0, y0: 0, list };
  }
  async function readMany(M) {
    if (!M || !M.u) throw new Error(M && M.error || 'The versions were not downloaded.');
    const start = HOME.src.start; if (M.times[0] > start / 36e5 + 6 || M.times[M.times.length - 1] < start / 36e5 + 24) throw new Error('The versions are out of date.');
    return DETAIL.versions(M, C, unzip, start);
  }
  let many = src.kind === 'live' ? null : madeUp();                       // the real ones are a large file, so the app opens first and fetches them afterwards

  /* ---------- regions ---------- */
  const passage = q => ({ airGap: P.airGap, fairways: P.fairways.map(f => [f[1], f[2].map(q)]), bridges: P.bridges.map(b => [b[0], b[1], q(b[2]), q(b[3])]), passages: P.passages.map(p => [p[0], q(p[1]), q(p[2])]), sounds: sounds.filter(z => z.kn >= 2).map(z => [900, z.line]) });
  const HOME = { home: true, plane: homePlane, chart: homeChart, depth: homeDepth, src, many, zone: 'Europe/Oslo', places: passage(xy), dark: SUN.dark(src.start, 0, src.hours + 30, 60, 5.2) };      // dark: hours too dark to see well, for the middle of the chart
  let R = HOME, dark = HOME.dark; const made = [];                       // made: the last regions, for going back to one
  // does the detailed chart hold this place, with a little room to spare?
  const inside = (e, room = 600) => { const [x, y] = homePlane.toXY(e.lat, e.lon); return x > room && y > room && x < C.w * C.cell - room && y < C.h * C.cell - room; };

  let drawer = null, tasks = 0; const drawing = new Map();               // the worker that makes regions, started when it is needed
  function region(ends, tell, through) {
    if (!drawer) {
      const file = URL.createObjectURL(new Blob([`(() => { const PLANE = (${makePlane})((${geoCode})()), E = (${makeEngine})(); (${regionMain})(PLANE, (${makeLand})(PLANE), E); })()`], { type: 'text/javascript' })); drawer = new Worker(file);
      drawer.onmessage = e => { const d = e.data, z = drawing.get(d.id); if (!z) return; if (d.tell) { z.tell(d.tell, d.f); return; } drawing.delete(d.id); if (d.error) z.no(new Error(d.error)); else z.ok(d); }; drawer.onerror = e => { for (const z of drawing.values()) z.no(new Error(e.message)); drawing.clear(); drawer = null; };
      drawer.postMessage({ cmd: 'init', base: world.base, index: bytes(window.WORLD.index), coast: bytes(window.WORLD.coast), doors: window.WORLD.doors, home: { spec: homePlane.spec, chart: { w: C.w, h: C.h, cell: C.cell }, depth: homeDepth } });
    }
    return new Promise((ok, no) => { const id = ++tasks; drawing.set(id, { ok, no, tell }); drawer.postMessage({ cmd: 'region', id, ends, through, most: touch ? 9e6 : 19.5e6 }); });
  }
  const holds = (N, e) => { if (N.home) return inside(e); const [x, y] = N.plane.toXY(e.lat, e.lon), c = N.chart, m = 12 * c.cell; return x > m && y > m && x < c.w * c.cell - m && y < c.h * c.cell - m; };
  /* The region for a trip: the detailed chart when the ends and the points between them lie on it, otherwise one made for the trip. */
  async function regionFor(a, b, tell, stops = []) {
    if ([a, b, ...stops].every(e => inside(e))) return HOME; const key = [a, b].map(e => e.lat.toFixed(4) + ',' + e.lon.toFixed(4)).sort().join(' '), known = made.find(z => z.key === key && Date.now() - z.born < 36e5 && stops.every(e => holds(z, e))); if (known) return known;
    const d = await region([[a.lat, a.lon], [b.lat, b.lon]], tell, stops.map(e => [e.lat, e.lon])), plane = PLANE.make(d.spec), w = d.weather, wx = E.makeWeather(w.wind, w.current, w.gust, w.wave), X = d.w * d.cell, Y = d.h * d.cell, mid = plane.toLL(X / 2, Y / 2), near = [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]].some(([u, v]) => { const [x, y] = plane.toXY(...homePlane.toLL(u * C.w * C.cell, v * C.h * C.cell)); return x > 0 && y > 0 && x < X && y < Y; });
    const N = { key, born: Date.now(), plane, chart: { w: d.w, h: d.h, cell: d.cell, islands: d.islands, lines: d.lines, world: true }, depth: d.depth, metres: d.metres, way: d.way, zone: a.zone || (world.nearest(a.lat, a.lon, 4e5) || { port: { zone: '' } }).port.zone || '', dark: SUN.dark(w.start, 0, w.hours + 30, ...mid),
      many: { ...madeUp(), nx: 2, ny: 2 }, places: near ? { ...passage(q => plane.toXY(...homePlane.toLL(...xy(q)))), sounds: [] } : { airGap: P.airGap, fairways: [], bridges: [], passages: [], sounds: [] },
      src: { kind: 'world', start: w.start, hours: w.hours, tide: [], streams: [], gustKind: 'met', waveKind: 'met', wx, fetched: w.made, run: w.run, streamsToo: w.streams } };
    made.unshift(N); if (made.length > (touch ? 1 : 2)) made.pop(); return N;
  }
  // from here on everything is about this region
  function enter(N) {
    if (N === R && team.length) return; R = N; src = N.src; many = N.many; dark = N.dark; F = words(N.zone); for (const m of team) m.w.terminate(); team.length = 0; queue = []; turnsLeft = []; asked.clear(); S.routes = []; S.first = null; S.results = []; S.best = -1; hire(); map.setRegion(N); about(); S.time = nowH(); strip(); setTime(S.time);
  }

  /* ---------- clock and words ---------- */
  // the clock of the place where the trip starts. Some browsers write a comma after the day of the week: that goes
  const plain = f => ({ format: d => f.format(d).replace(/,/g, '') }), words = zone => { const fmt = o => { try { return plain(new Intl.DateTimeFormat('en-GB', { timeZone: zone || undefined, hourCycle: 'h23', ...o })); } catch { return plain(new Intl.DateTimeFormat('en-GB', { hourCycle: 'h23', ...o })); } }; return { t: fmt({ hour: '2-digit', minute: '2-digit' }), d: fmt({ weekday: 'short', day: 'numeric' }), w: fmt({ weekday: 'short' }), full: fmt({ weekday: 'short', day: 'numeric', month: 'short' }), year: fmt({ day: 'numeric', month: 'long', year: 'numeric' }) }; };
  let F = words(HOME.zone);
  const at = t => new Date(Math.round((src.start + t * 36e5) / 6e4) * 6e4), hhmm = t => F.t.format(at(t)), day = t => F.d.format(at(t)), when = t => hhmm(t) + ' ' + F.w.format(at(t));
  const dur = h => { const m = Math.round(h * 60); return h >= 71.5 ? `${Math.floor((h + 0.5) / 24)} days ${Math.floor((h + 0.5) % 24)} h` : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m + ' min'; };
  const clock = t => { const [h, m] = hhmm(t).split(':').map(Number); return h + m / 60; };
  const brief = h => dur(h).replace(/^(\d+ h \d+) min$/, '$1').replace(' days ', ' d ');                      // for the narrow table: 8 h 47
  const WINDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'], point = d => WINDS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
  const latlon = (x, y) => R.plane.toLL(x, y), trueDir = (x, y, d) => (d + R.plane.turn(x, y) + 720) % 360;
  const join = a => a.map((s, i) => i && /^(East|West|Outside|North|South) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s).join(', ');
  function nowH() {
    if (src.kind !== 'archive') return Math.max(0, Math.floor((Date.now() - src.start) / 6e4) / 60);
    const [h, m] = F.t.format(new Date()).split(':').map(Number), t = h + m / 60 - 1; return t < 0 ? t + 24 : t;      // same clock time on the sample day
  }

  /* ---------- state and settings ---------- */
  const RULES = ['auto', 'sail', 'engine'], good = e => !!e && Number.isFinite(e.lat + e.lon), mineFrom = m => m && Array.isArray(m.stops) && m.stops.every(good) && Array.isArray(m.rules) && m.rules.length === m.stops.length + 1 && m.rules.every(r => RULES.includes(r)) ? { stops: m.stops.map(z => ({ lat: z.lat, lon: z.lon, name: String(z.name || '').slice(0, 40), stay: Math.max(0, Math.min(72, +z.stay || 0)) })), rules: m.rules.slice(), way: Array.isArray(m.way) && m.way.length > 1 ? m.way : null, base: +m.base || 0, straight: !!m.straight } : { stops: [], rules: ['auto'], way: null };
  const S = { span: 'trip', at: null, first: null, hour: 0, mine: mineFrom(store.get('mine', null)), own: null, ownJob: 0, ownFault: null, past: [], mode: null, t0: 0, starts: [], results: [], best: -1, worst: -1, safe: -1, routes: [], sel: 0, time: 0, t1: 1, tick: 0, job: 0, scanJob: 0, planJob: 0, sureJob: 0, regionJob: 0, later: 0, refit: true, ends: [null, null], names: ['', ''], zones: store.get('zones', []).filter(z => z && z.r > 0 && Number.isFinite(z.lat + z.lon)) };
  for (const k of ['count', 'apart', 'zigzag', 'longest', 'night']) $(k).value = store.get(k, $(k).value);
  $('tide').checked = store.get('tide', true);
  const boat = makeBoat({ E, store, SHIPS, changed: (other, oil) => { if (oil) return refuel(); margin(); if (other) { limits(); seen(); keyed(); } again(); } }), seen = () => { const z = boat.ship(); map.setShip(z && { type: z.type, slim: z.length / z.beam }); };      // other: another type of boat
  // each kind of boat keeps its own limits for the weather. A large ship has none, but a small fishing boat does not go out in everything
  const LIMITS = { fishing: { limit: 30, gust: 42, wave: 3 } }, limitKey = k => boat.ship() ? k + '-' + boat.kind() : k, limits = () => { const own = LIMITS[boat.kind()]; for (const k of ['limit', 'gust', 'wave']) $(k).value = store.get(limitKey(k), own ? own[k] : +$(k).defaultValue); }; limits();
  // out in the world, where the app knows only the coast? On the start screen that depends on the two ports
  const far = () => { const [a, b] = S.ends; return !R.home || document.body.classList.contains('first') && !!a && !!b && !(inside(a) && inside(b)); };
  const needs = draft => draft > 8.5 ? 20 : draft > 4 ? 10 : 5;             // metres on the chart that a draught asks for, as in js/worker.js
  function margin() { const b = boat.params(); if (far()) { $('margin').textContent = `Routes keep about ${b.room > 150 ? b.room : 150} m from land where there is room. Outside the chart between Bergen and Haugesund the app knows no depths, rocks, bridges or local rules. Planning aid only: check the official chart and notices before you sail.`; return; } $('margin').textContent = `Routes keep ${b.room > 150 ? `${b.room} m from water charted under ${needs(b.draft)} m where there is room, about 150 m where there is less` : `about 150 m from water charted under ${needs(b.draft)} m`}, and 40 m in the main fairways. Other boats and local rules are not included. Planning aid only: check the official chart and notices before you sail.`; }
  const val = k => { const z = boat.ship(); if (z && (k === 'zigzag' || z.large && /^(limit|gust|wave)$/.test(k))) return 0; const e = $(k), v = parseFloat(e.value); return Math.max(+e.min, Math.min(+e.max, Number.isFinite(v) ? v : +e.defaultValue)); };
  const here = e => R.plane.toXY(e.lat, e.lon);                          // a place on the flat map of the region
  const within = e => { const [x, y] = here(e), c = R.chart; return x > 0 && y > 0 && x < c.w * c.cell && y < c.h * c.cell; };      // does this region hold the place?
  // the person's circles that lie in this region
  const circles = () => { const c = R.chart, far = Math.hypot(c.w, c.h) * c.cell, mid = R.plane.toLL(c.w * c.cell / 2, c.h * c.cell / 2); return S.zones.filter(z => PLANE.apart(...mid, z.lat, z.lon) < far + z.r).map(z => { const [x, y] = here(z); return { x: Math.round(x), y: Math.round(y), r: z.r, kind: z.kind }; }); };
  const params = t0 => ({ from: here(S.ends[0]), to: here(S.ends[1]), zones: circles(), t0, limit: val('limit'), gust: val('gust'), wave: val('wave'), zigzag: val('zigzag'), tide: $('tide').checked, count: Math.round(val('count')), apart: val('apart'), dock: S.names.map(n => n !== 'My point'), ...boat.params() });

  /* ---------- choosing places ---------- */
  const MINE = 'My point', KINDS = ['', 'harbour', 'marina', 'up a river'], place = p => ({ name: p.name, cc: p.cc, lat: p.lat, lon: p.lon, zone: p.zone, kind: p.kind }), text = e => e.name === MINE ? GEO.text(e.lat, e.lon) : e.name;
  const homes = P.harbours.map(h => { const [lat, lon] = homePlane.toLL(...xy(h.slice(1))); return { name: h[0], cc: 'NO', lat, lon, zone: 'Europe/Oslo', kind: 0 }; });
  // a place on the map as an end of the trip: the port there, or just the point
  const pointAt = q => { const near = q.port ? { port: q.port } : world.nearest(q.lat, q.lon, 350); return near && (q.port || near.metres < 350) ? place(near.port) : { name: MINE, lat: q.lat, lon: q.lon, zone: (world.nearest(q.lat, q.lon, 4e5) || { port: {} }).port.zone || '' }; };
  // 59.42 5.25, or 59°25.4N 5°14.7E
  function position(s) {
    let m = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([EWØV])?\s*$/i.exec(s), a, b; const f = t => parseFloat(t.replace(',', '.'));
    if (m) { a = f(m[1]) * (/s/i.test(m[2] || '') ? -1 : 1); b = f(m[3]) * (/[wv]/i.test(m[4] || '') ? -1 : 1); }
    else { m = /^\s*(\d{1,2})\s*°\s*(\d{1,2}(?:[.,]\d+)?)\s*['′]?\s*([NS])[\s,;]*(\d{1,3})\s*°\s*(\d{1,2}(?:[.,]\d+)?)\s*['′]?\s*([EWØV])\s*$/i.exec(s); if (!m) return null; a = (+m[1] + f(m[2]) / 60) * (/s/i.test(m[3]) ? -1 : 1); b = (+m[4] + f(m[5]) / 60) * (/[wv]/i.test(m[6]) ? -1 : 1); }
    return Math.abs(a) <= 85 && Math.abs(b) <= 180 ? { lat: a, lon: b } : null;
  }
  function setEnd(i, q, drag) { const was = S.ends[i]; S.ends[i] = q; S.names[i] = q.name; if (was) fitMine(drag ? 0 : PLANE.apart(was.lat, was.lon, q.lat, q.lon)); fields[i].show(); S.refit = true; store.set('trip', S.ends); if (q.name !== MINE) store.set('recent', [q, ...store.get('recent', []).filter(r => r.name !== q.name || Math.abs(r.lat - q.lat) > 0.05)].slice(0, 8)); if (S.ends[0] && S.ends[1]) { firstWords(); if (map) map.setEnds(S.ends, S.names); } }
  // the start screen: the time of a start now, by the clock of the place where the trip starts
  function firstWords() {
    const [a, b] = S.ends, sample = HOME.src.kind !== 'live' && inside(a) && inside(b), f = words(a.zone || HOME.zone), now = new Date(), t = f.t.format(now);
    if (document.body.classList.contains('first')) about();
    $('firstNow').textContent = sample ? `${t}, on a sample day from 2015 as long as today's forecast is missing` : `${t}, ${f.full.format(now)}${t !== hhmmHere(now) ? `, the time in ${zoneName(a.zone)}` : ''}`;
  }
  const hhmmHere = d => new Intl.DateTimeFormat('en-GB', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d), zoneName = z => String(z || '').replace(/_/g, ' ').replace(/^.*\//, '');

  /* A field where one types the name of a port, with the best matches under it. */
  function field(i) {
    const box = $(i ? 'to' : 'from'), list = $(i ? 'toList' : 'fromList'), land = box.parentElement.querySelector('.land'); let items = [], on = -1, typed = false;
    const close = () => { list.hidden = true; box.setAttribute('aria-expanded', false); box.removeAttribute('aria-activedescendant'); on = -1; }, mark = k => { on = k; [...list.children].forEach((l, n) => l.setAttribute('aria-selected', n === k)); if (k >= 0) { box.setAttribute('aria-activedescendant', list.children[k].id); list.children[k].scrollIntoView({ block: 'nearest' }); } };
    const show = () => { const e = S.ends[i]; if (!e) return; box.value = text(e); land.textContent = e.name === MINE ? 'Point on the map' : [e.kind ? KINDS[e.kind] : '', world.land(e.cc)].filter(Boolean).join(', '); box.classList.toggle('long', box.value.length > 19); };
    function open() {
      const word = typed ? box.value : '', at = position(word), near = S.ends[1 - i] || null; items = at ? [{ ...at, name: MINE }] : word.trim() ? world.search(word, near) : store.get('recent', homes.slice().reverse()).slice(0, 6);
      list.innerHTML = items.map((p, k) => `<li role="option" id="${box.id}-${k}" data-k="${k}"><b>${html(p.name === MINE ? GEO.text(p.lat, p.lon) : p.name)}</b> <span>${html(p.name === MINE ? 'this position' : [p.also && !world.plain(p.name).includes(world.plain(word)) ? p.also : '', p.kind ? KINDS[p.kind] : '', world.land(p.cc)].filter(Boolean).join(', '))}</span></li>`).join('') + (word.trim() && !items.length ? '<li class="none" role="presentation">No port with that name. Try another spelling, or click on the map.</li>' : '') + `<li role="option" id="${box.id}-map" data-k="map" class="map"><b>Choose on the map</b></li>`;
      list.hidden = false; box.setAttribute('aria-expanded', true); mark(word.trim() && items.length ? 0 : -1);
    }
    function choose(k) {
      close(); typed = false; if (k === 'map') { show(); box.blur(); aim(i ? 'Click on the map where the trip ends.' : 'Click on the map where the trip starts.', q => { setEnd(i, pointAt(q)); again(); }); return; }
      const p = items[k]; if (!p) { show(); return; } setEnd(i, p.name === MINE ? pointAt(p) : place(p)); box.blur(); again();
    }
    box.addEventListener('focus', () => { typed = false; box.select(); open(); }); box.addEventListener('input', () => { typed = true; open(); }); box.addEventListener('blur', () => { close(); typed = false; show(); });
    box.addEventListener('keydown', e => { const n = list.children.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) open(); else { let k = on; do k = (k + (e.key === 'ArrowDown' ? 1 : n - 1) + (k < 0 && e.key === 'ArrowUp' ? 1 : 0)) % n; while (!list.children[k].dataset.k); mark(k); } } else if (e.key === 'Enter') { e.preventDefault(); if (!list.hidden && on >= 0) { const k = list.children[on].dataset.k; choose(k === 'map' ? k : +k); } } else if (e.key === 'Escape') { e.stopPropagation(); box.blur(); } });
    list.addEventListener('pointerdown', e => { e.preventDefault(); }); list.addEventListener('click', e => { const l = e.target.closest('li[data-k]'); if (l) choose(l.dataset.k === 'map' ? 'map' : +l.dataset.k); }); list.addEventListener('pointermove', e => { const l = e.target.closest('li[data-k]'); if (l) { const k = [...list.children].indexOf(l); if (k !== on) mark(k); } });
    return { show };
  }
  let map = null; const fields = [field(0), field(1)];

  // a short message on the map. back: with a button that takes the last change back
  const hush = () => { $('toast').hidden = true; }, toast = (t, back) => { const e = $('toast'); e.textContent = t; if (back) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo'; b.onclick = back; e.append(' ', b); } e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(hush, 6000); };

  /* ---------- background workers ---------- */
  let queue = [], turnsLeft = [];
  const code = URL.createObjectURL(new Blob([`(${workerMain})((${makeEngine})(), (${makeShips})())`], { type: 'text/javascript' })), team = [];
  function hire() {
    const w = new Worker(code), m = { w, busy: false, ready: false }; team.push(m);
    w.onmessage = e => heard(m, e.data); w.onerror = e => fail('The route engine stopped: ' + e.message);
    if (!R.packed) R.packed = LANDS.pack(R.depth); w.postMessage({ cmd: 'init', chart: { ...R.chart, depth: R.packed }, places: R.places, wx: src.wx, ...boat.params() }); w.postMessage({ cmd: 'many', many }); return m;
  }
  let begun; const ready = new Promise(r => { begun = r; });
  function heard(m, d) {
    if (!team.includes(m)) return;                                       // from a region that has been left
    if (d.cmd === 'ready') { m.ready = true; begun(); next(m); return; }
    if (d.cmd === 'progress') { if (d.job === S.job) $('bar').firstChild.style.width = Math.round(d.f * 100) + '%'; return; }
    if (d.cmd === 'first') { if (d.job === S.job) glimpse(d); return; }
    if (d.cmd === 'routes') { m.busy = false; if (d.job === S.job) gotRoutes(d); next(m); return; }
    if (d.id) { m.busy = false; const f = asked.get(d.id); asked.delete(d.id); if (f) f(d); next(m); return; }
    if (d.cmd === 'scan') { m.busy = false; if (d.job === S.scanJob) gotStart(d.i, d.r); next(m); return; }
    if (d.cmd === 'version') { m.busy = false; if (d.job === S.sureJob) gotVersion(d.m, d.r); next(m); return; }
    if (d.cmd === 'error') { m.busy = false; if (d.job === S.job || d.job === S.scanJob) fail(d.text); next(m); }
  }
  const asked = new Map(); let ticket = 0; const question = (q, first) => new Promise(ok => { const id = ++ticket; asked.set(id, ok); if (first) queue.unshift({ ...q, id }); else queue.push({ ...q, id }); });      // a question to any worker that is free
  function next(m) {                                                    // start hours and legs first, then the versions of the forecast
    if (!m.ready || m.busy) return;
    if (queue.length) { m.busy = true; m.w.postMessage(queue.shift()); }
    else if (turnsLeft.length) { m.busy = true; m.w.postMessage({ cmd: 'version', job: S.sureJob, m: turnsLeft.shift(), items: S.sureItems.map(z => ({ p: z.p, points: z.points })) }); }
  }
  const staff = most => { const want = Math.max(2, Math.min(touch ? 3 : 6, most, (navigator.hardwareConcurrency || 4) - 1)); while (team.length < want) hire(); team.forEach(next); };
  function fail(t) { $('bar').hidden = true; $('list').style.opacity = 1; $('fault').hidden = false; $('fault').textContent = t; }

  /* ---------- five routes for one start time ---------- */
  function plan(t0) {
    S.t0 = t0; S.job = ++S.tick; S.sureJob = 0; turnsLeft = []; $('fault').hidden = true; $('bar').hidden = false; $('bar').firstChild.style.width = '4%'; $('list').style.opacity = .45;
    team[0].busy = true; team[0].w.postMessage({ cmd: 'routes', job: S.job, p: params(t0) }); planOwn();
  }
  function spots(r, others) {                                         // places for the route's number: far from the other routes and from the boat
    const near = [map.at(r, S.time), map.at(S.routes[0], S.time)], out = [], c = []; for (let k = 0; k < r.log.length; k += 3) {
      const [, x, y] = r.log[k], far = o => { let d = 4e7; for (let j = 0; j < o.log.length; j += 5) d = Math.min(d, (o.log[j][1] - x) ** 2 + (o.log[j][2] - y) ** 2); return d; }; c.push([x, y, Math.min(...others.map(far)) + (r === S.routes[0] ? 0 : 0.1 * far(S.routes[0]))]);      // best where it is alone, else where it has left the best route
    }
    c.sort((a, b) => b[2] - a[2]); const own = c.filter(p => p[2] > c[0][2] / 3), clear = d => own.filter(p => near.every(b => (p[0] - b.x) ** 2 + (p[1] - b.y) ** 2 > d * d));
    for (const p of [...clear(12000), ...own, ...c]) if (out.length < 60 && out.every(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 > 1e6)) out.push(p); return out;
  }
  // what happens on the way: [hour, 'tack', 'gybe', 'engine on', 'engine off', a change of sails, or a night in harbour]
  const REEF = ['full sail', 'first reef', 'second reef'], big = t => t[0].toUpperCase() + t.slice(1), sailWord = z => z.half && z.reef < 2 ? (z.reef ? REEF[z.reef] : 'full mainsail') + ' and half foresail' : REEF[z.reef];
  function turns(r) {
    r.turns = []; for (let k = 1; k < r.log.length - 1; k++) { const p = r.log[k - 1], q = r.log[k]; if (p[11] !== q[11] && p[11] < 2 && q[11] < 2) r.turns.push([q[0], q[6] < 90 ? 'tack' : 'gybe']); }
    // where the sails change under way. The reef they go up with is told by the sign where the engine stops
    r.trims = []; r.sails.forEach((z, k) => {
      const was = k && Math.abs(r.sails[k - 1].t1 - z.t0) < 1e-6 ? r.sails[k - 1] : null, stop = r.power.find(q => Math.abs(q.off - z.t0) < 0.1); if (!was) { if (stop && (z.reef || z.half)) stop.then = sailWord(z); return; }
      const half = q => q.half && q.reef < 2, reef = z.reef < was.reef && z.reef ? 'Back to first reef' : big(REEF[z.reef]), text = z.reef !== was.reef ? half(z) ? (z.reef ? reef : 'Full mainsail') + ', ½ foresail' : reef : half(z) ? '½ foresail' : 'Full foresail', { x, y } = map.at(r, z.t0); r.trims.push({ t: z.t0, x, y, text, next: (z.reef !== was.reef ? reef : text).toLowerCase(), reef: z.reef, half: z.half });
    });
    r.dark = (r.legs || r.own && r.own.legs || [r]).reduce((h, q) => h + SUN.share(dark, q.arrive - q.hours, q.arrive), 0);
    r.next = [...r.turns, ...r.power.flatMap(q => [[q.on, 'engine on'], [q.off, 'engine off']]), ...r.trims.map(z => [z.t, z.next]), ...(r.oils || []).map(z => [z.t, z.kind === 'heavy' ? 'change to heavy oil' : 'change to gas oil']), ...(r.stays || []).map(z => [z.from, 'harbour'])].sort((a, b) => a[0] - b[0]);
  }
  const amount = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, count = r => [r.tacks ? amount(r.tacks, 'tack') : '', r.gybes ? amount(r.gybes, 'gybe') : ''].filter(Boolean).join(' and ');
  function empty(ends) { S.routes = []; S.first = null; map.setRoutes([], ends); for (const b of [...$('list').tBodies]) b.remove(); $('detail').innerHTML = ''; tellAddons(); boat.live(null); $('few').hidden = true; strip(); setTime(S.time); }
  // the route that the timeline and the boat belong to. S.first: the best one, while the others are still being worked out
  const shown = () => S.routes[S.sel] || S.first;
  // the hour that is shown first: almost half way, and on a trip into the wind the boat while it tacks
  function firstHour(r) { const t = S.t0 + r.hours * 0.45, beat = r.log.filter(p => p[11] < 2 && p[6] < 60); return beat.length > 8 ? beat.reduce((a, p) => Math.abs(p[0] - t) < Math.abs(a[0] - t) ? p : a)[0] + 0.02 : t; }
  // the best route alone, on the map and the timeline, while the others are still being worked out
  function glimpse(d) {
    const r = d.route; empty(d.ends); bare(r); r.color = COLORS[0]; r.tags = []; turns(r); map.setRoutes([r], d.ends); S.first = r; S.t1 = r.arrive; S.time = S.hour = firstHour(r); strip(); setTime(S.time); if (S.refit || !map.fine(map.area)) trip(); $('few').hidden = false; $('few').textContent = `The best route is on the map: ${dur(r.hours)}. Looking for others.`;
  }
  // a motor ship has her engine on all the way: no signs for that, and no sails
  const legsOf = r => r.own ? r.own.legs : r.legs || [r], bare = r => { if (boat.ship()) { r.power = []; r.sails = []; for (const q of legsOf(r)) { q.power = []; q.sails = []; } } };
  /* What a large ship burns along a leg, and where she changes: heavy oil in open water, gas oil near land (js/oil.js) */
  function oiled(q) {
    const o = boat.oil(); if (!o) return null; if (!R.off) R.off = OIL.offing(R.chart, R.depth); const p = OIL.plan(q.points, { ...o, off: R.off, place: latlon, ms: src.start + (q.arrive - q.hours) * 36e5 }), L = q.log, sum = [0]; for (let i = 1; i < L.length; i++) sum.push(sum[i - 1] + Math.hypot(L[i][1] - L[i - 1][1], L[i][2] - L[i - 1][2])); const whole = sum[sum.length - 1] || 1, long = p.list.length ? p.list[p.list.length - 1].to : 1;
    const when2 = s => { const d = s / long * whole; let i = 1; while (i + 1 < sum.length && sum[i] < d) i++; const f = Math.max(0, Math.min(1, (d - sum[i - 1]) / (sum[i] - sum[i - 1] || 1))); return L[i - 1][0] + (L[i][0] - L[i - 1][0]) * f; }; for (const z of p.list) { z.t0 = when2(z.from); z.t1 = when2(z.to); z.line = q.points; } return p;
  }
  /* What a ship needs for a route, and what current, wind and waves have to do with it */
  function work(r) {
    const z = boat.ship(), still = !$('tide').checked, legs = legsOf(r), oil = legs.map(oiled), all = legs.map((q, k) => z.compare(E, q.points, src.wx, q.arrive - q.hours, still, oil[k] && oil[k].at)), most = /^(most|side|drift|rudder|away)$/; const o = all[0]; for (const q of all.slice(1)) for (const k in o) for (const n in o[k]) if (typeof o[k][n] === 'number') o[k][n] = most.test(n) ? Math.max(o[k][n], q[k][n]) : n === 'slow' ? Math.min(o[k][n], q[k][n]) : o[k][n] + q[k][n]; else if (n === 'parts') for (const m in o[k][n]) o[k][n][m] += q[k][n][m];
    { let gone = 0; for (const p of oil) if (p && p.list.length) { for (const z of p.list) z.after = gone; gone += p.list[p.list.length - 1].to; } } r.oil = oil[0] ? { spans: oil.flatMap(p => p.list), open: oil.reduce((a, p) => a + p.open, 0), off: Math.max(...oil.map(p => p.off)) / 1852, areas: [...new Set(oil.flatMap(p => p.areas))] } : null; r.oils = []; if (r.oil) r.oil.spans.forEach((q, k, l) => { if (k && l[k - 1].kind !== q.kind) r.oils.push({ t: q.t0, x: q.x, y: q.y, kind: q.kind, text: `${q.kind === 'heavy' ? 'Heavy oil' : 'Gas oil'} from ${r.hours > 20 ? when(q.t0) : hhmm(q.t0)}` }); }); return o;
  }
  const need = r => { if (!r.work) { r.work = work(r); turns(r); } return r.work; }, powerOf = e => boat.ship().large ? `${(e / 1000).toFixed(1)} MWh` : `${Math.round(e)} kWh`, fuelOf = kg => boat.ship().large ? `${(kg / 1000).toFixed(kg < 9950 ? 2 : 1)} t` : `${Math.round(kg / SHIPS.FUEL.gas.density)} l`;
  // the person chose another oil: the routes stay, and what they burn is counted again
  function refuel() { if (!S.routes.length) return; for (const r of S.routes) r.work = null; listRoutes(); pick(S.sel); if (S.mode === 'best' && S.best >= 0) verdict(); strip(); setTime(S.time); }
  const burnt = () => !boat.ship() ? 'Turns' : boat.ship().large ? 'Oil' : 'Fuel', barrels = kg => { const n = kg / 1000 * SHIPS.FUEL.heavy.barrels; return `${n < 9.5 ? n.toFixed(1) : Math.round(n)} barrels`; };
  // the oil of a trip in words: how much of each kind and where, or why there is no heavy oil
  function oils(r) {
    const o = r.oil, w = need(r).now, b = boat.oil(); if (!o) return ''; const gas = w.fuel - w.heavy, drop = k => `<i class="oildrop ${k}"></i>`, miles = n => `${n < 10 ? n.toFixed(1) : Math.round(n)} nautical miles`;
    if (w.heavy > 0) return `<p class="oils">${drop('heavy')}<b>Heavy oil: ${fuelOf(w.heavy)}</b> (${barrels(w.heavy)}) on ${miles(w.far)} of open water.${gas > 0.5 ? `<br>${drop('gas')}<b>Gas oil: ${fuelOf(gas)}</b> on the ${miles(w.nm - w.far)} ${o.areas.length ? 'near land and in emission control areas' : 'nearer to land'}.` : ''}</p>`;
    const why = b.rule === 'never' ? '' : o.areas.length && o.open > 10 ? ` The open water on this trip belongs to the emission control area of ${join(o.areas).replace(/, ([^,]*)$/, ' and $1')}, and there she may not burn heavy oil without a scrubber.` : o.open > 0.5 ? ` Only ${miles(o.open)} are in open water. That is too short to change to heavy oil, which takes about an hour.` : ` She is never more than ${miles(o.off)} from land, and open water begins at ${b.miles}.`;
    return `<p class="oils">${drop('gas')}<b>Gas oil: ${fuelOf(gas)}</b>, no heavy oil.${why}</p>`;
  }
  // what the wind does to a ship on a trip
  const tonnes = kn => { const t = kn / 9.81; return t < 0.995 ? `${Math.round(t * 100) * 10} kg` : `${t < 9.95 ? t.toFixed(1) : Math.round(t)} tonnes`; };
  function blown(w) { const o = w.now, a = o.back > 1 / 30, b = o.helps > 1 / 30; return `<b>Wind on the ship:</b> ${a || b ? `it ${[a ? `holds her back for ${dur(o.back)}` : '', b ? `pushes her on for ${dur(o.helps)}` : ''].filter(Boolean).join(' and ')}` : 'it hardly matters for her speed'}. From the side it pushes with up to ${tonnes(o.side)}${o.away < 0.5 ? '' : `. Left alone she would drift up to ${Math.round(o.away)} m a minute, so she points ${o.drift.toFixed(1)}° into the wind to stay on the line`}.`; }
  // what a start at another hour burns, before its route has been looked at closely: the usual power for so many hours, with the share of heavy oil that its way through the water has
  const burned = q => { if (q.kg === undefined || q.kgFor !== JSON.stringify(boat.oil())) { const z = boat.ship(), o = boat.oil(); let f = 0; if (o && q.points) { if (!R.off) R.off = OIL.offing(R.chart, R.depth); const p = OIL.plan(q.points, { ...o, off: R.off, place: latlon, ms: src.start }); f = p.list.reduce((a, k) => a + (k.kind === 'heavy' ? k.to - k.from : 0), 0) / Math.max(1, p.list.length ? p.list[p.list.length - 1].to : 1); } q.kgFor = JSON.stringify(o); q.kg = q.hours * (f * z.burn(z.usual, 'heavy') + (1 - f) * z.burn(z.usual)); } return q.kg; };
  function costs(r) {
    const z = boat.ship(), w = need(r), power = powerOf, whole = q => q.kwh + q.own, sign = (v, f, small) => Math.abs(v) < small ? `<td>0</td>` : `<td class="${v > 0 ? 'more' : 'less'}">${v > 0 ? '+' : '−'}${f(Math.abs(v))}</td>`, row = (n, q, c = '') => `<tr${c}><th scope="row">${n}</th><td>${dur(q.hours)}</td><td>${power(whole(q))}</td><td>${fuelOf(q.fuel)}</td></tr>`, more = (n, q) => `<tr><th scope="row">${n}</th>${sign(q.hours * 60, v => Math.round(v) + ' min', 0.5)}${sign(q.kwh, power, z.large ? 50 : 0.5)}${sign(q.fuel, fuelOf, z.large ? 5 : 0.43)}</tr>`, sum = whole(w.now), part = v => `${Math.round(v / sum * 100)} %`;
    return `<table class="cost"><caption>What the weather does to this trip</caption><thead><tr><td></td><th scope="col">Time</th><th scope="col">Energy</th><th scope="col">${z.large ? 'Oil' : 'Fuel'}</th></tr></thead><tbody>${row('Calm day, no current', w.calm)}${more('Current', w.current)}${more('Wind', w.wind)}${more('Waves', w.waves)}${row('This trip', Math.abs(r.hours - w.now.hours) < 0.05 ? { ...w.now, hours: r.hours } : w.now, ' class="sum"')}${row(`The same at ${z.speed} kn`, w.held)}</tbody></table>${oils(r)}<p>${blown(w)}</p><p>The engine gives ${z.large ? (z.usual / 1000).toFixed(1) + ' MW' : Math.round(z.usual) + ' kW'} all the way. ${w.now.parts.air < -0.005 * sum ? `The wind saves ${part(-w.now.parts.air)} of the energy` : `${part(w.now.parts.air)} of the energy goes against the wind`}, ${part(w.now.parts.sea)} ${w.now.parts.air < -0.005 * sum ? 'goes ' : ''}against the waves and ${part(w.now.own)} is for the ship herself. ${z.large ? (w.now.co2 / 1000).toFixed(1) + ' t' : Math.round(w.now.co2) + ' kg'} of CO₂.${w.held.most > z.max * 0.999 ? ` Even with all her power she cannot hold ${z.speed} kn everywhere.` : ''}</p>`;
  }
  function gotRoutes(d) {
    $('bar').hidden = true; $('list').style.opacity = 1; const rs = d.routes; rs.forEach(bare);
    // without the engine the stream in a narrow sound can be too strong: then the first hour that works
    if (!rs.length && (!boat.params().engine || circles().some(z => z.kind === 'engine')) && S.later < 8 && S.t0 < src.hours - 14) { S.later++; $('whenText').textContent = `At ${hhmm(S.t0)} the stream is too strong to sail against. Trying an hour later.`; plan(Math.floor(S.t0 + 1e-6) + 1); return; }
    if (S.later && rs.length) $('whenText').textContent = `Starts at ${when(S.t0)}. Before that the stream in a narrow sound is too strong to sail against, or the boat cannot get through an engine-off circle under sail.`.replace(circles().some(z => z.kind === 'engine') ? '' : ', or the boat cannot get through an engine-off circle under sail', '');
    if (!rs.length) { empty(d.ends); fail(S.zones.length && circles().length ? 'No way through was found. One of your circles may be in the way: make it smaller, move it, or try another hour.' : boat.params().engine ? 'No way through was found. Move the start or finish to open water, or lower the mast height if a bridge is in the way.' : 'No way through was found under sail at this hour. The stream in a narrow sound may be too strong: try another hour, or give the boat an engine speed.'); return; }
    const common = rs.length > 1 ? rs[0].via.filter(v => rs.every(r => r.via.includes(v))) : [], used = new Map();
    rs.forEach((r, i) => { r.color = COLORS[i]; const n = r.via.filter(v => !common.includes(v)); r.name = n.length ? join(n) : r.via.length ? join(r.via) : 'Direct'; const k = used.get(r.name) || 0; used.set(r.name, k + 1); if (k) r.name += k > 1 ? ', third variant' : ', further out'; });
    S.routes = rs; S.sel = 0; S.t0 = rs[0].log[0][0]; S.t1 = Math.max(...rs.map(r => r.arrive)); for (const r of rs) turns(r); if (!S.first || S.time === S.hour) S.time = firstHour(rs[0]); S.first = null;      // an hour that the person chose meanwhile stays
    rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; });
    if (!R.home) sideNames(rs); map.setRoutes(rs, d.ends); if (S.refit || !map.fine(map.area)) { S.refit = false; trip(); }
    R.moved = d.ends.map((q, k) => PLANE.apart(...R.plane.toLL(...q), S.ends[k].lat, S.ends[k].lon) / 1852); const n = Math.round(val('count')); $('few').hidden = rs.length >= n; $('few').textContent = `${rs.length > 1 ? `Only ${rs.length} routes are` : 'No other route is'} at least ${val('apart')} % different without being much slower or windier. Lower the percentage to see more.`;
    // the close look at one start hour now and then finds something better than the quick one did: then the table says the same as the list
    const i = S.mode === 'best' && !mine() && S.best >= 0 ? S.starts.indexOf(S.t0) : -1, q = rs[0], old = i >= 0 && S.results[i]; if (old) {
      const f = q.hours / old.hours, z = old.sure; old.kg = undefined; S.results[i] = { ...old, ...Object.fromEntries(['hours', 'cost', 'points', 'strain', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'maxWind', 'maxGust', 'maxWave', 'tacks', 'gybes'].map(k => [k, q[k]])), sure: z && { ...z, low: z.low * f, allow: z.allow * f } };
      if (Math.abs(q.hours - old.hours) > 1 / 120) { verdict(); drawDay(); }
    }
    if (S.own) withOwn(); else { listRoutes(); pick(0); assess(); }
  }
  /* Names for routes out in the world: the side of an island on which they pass, a port that they pass, or how they differ from the best one. */
  function sideNames(rs) {
    if (rs[0].legs) return; const c = R.chart, S1 = Math.max(1, c.cell / 25), long = rs[0].nm * 1852, WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], way = (x, y, dx, dy) => WAYS[Math.round(((trueDir(x, y, Math.atan2(dx, -dy) * 180 / Math.PI) % 360) + 360) % 360 / 45) % 8], used = new Map();
    const near = (pts, x, y) => { let b = null, bd = 1e18; for (let k = 1; k < pts.length; k++) { const [xa, ya] = pts[k - 1], [xb, yb] = pts[k], ex = xb - xa, ey = yb - ya, l = ex * ex + ey * ey || 1, f = Math.max(0, Math.min(1, ((x - xa) * ex + (y - ya) * ey) / l)), p = [xa + f * ex, ya + f * ey], d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; b = p; } } return [b, Math.sqrt(bd)]; };
    const isle = z => { const [lat, lon] = latlon(z[0], z[1]), r = Math.max(4, 1.3 * Math.sqrt(z[2] / Math.PI)); let b = null, bd = r; for (const q of world.islands) if (!q[5]) { const d = PLANE.apart(lat, lon, q[1], q[2]) / 1000; if (d < bd) { bd = d; b = q; } } return b; };
    const beside = (r, o) => { for (const i of E.between(r.points, o.points, c.islands, S1 * S1).slice(0, 40)) { const z = c.islands[i], q = isle(z); if (!q) continue; const [x, y] = R.plane.toXY(q[1], q[2]), [p] = near(r.points, x, y); return [q[0], `${big(way(x, y, p[0] - x, p[1] - y))} of ${q[0]}`]; } return null; };
    const off = (r, o) => { let far = 0, at = null, sx = 0, sy = 0; const step = Math.max(1, r.log.length / 60 | 0); for (let k = 0; k < r.log.length; k += step) { const [, x, y] = r.log[k], [p, d] = near(o.points, x, y); sx += x - p[0]; sy += y - p[1]; if (d > far) { far = d; at = [x, y]; } } return { far, at, sx, sy }; };
    rs.forEach((r, i) => {
      const others = i ? [rs[0]] : rs.slice(1); let n = null; for (const o of others) { const q = beside(r, o); if (q) { n = q[1]; break; } }
      if (!n && i) { const q = off(r, rs[0]), port = q.at && world.inBox(...(() => { const [a, b] = latlon(...q.at), d = Math.max(9, long / 60000) / 111, e = d / Math.max(0.1, Math.cos(a * Math.PI / 180)); return [a - d, b - e, a + d, b + e]; })(), 2).find(p => p.kind === 0); if (port && q.far > 3000 && !S.names.includes(port.name)) n = `Past ${port.name}`; else if (q.at && q.sx * q.sx + q.sy * q.sy > 0) n = `Further ${way(...q.at, q.sx, q.sy)}`; }
      if (!n && !i && others.length) { let sx = 0, sy = 0, at = null; for (const o of others) { const q = off(r, o); at = at || q.at; sx += q.sx; sy += q.sy; } if (at && Math.hypot(sx, sy) / others.length / 60 > 0.012 * long) n = `Further ${way(...at, sx, sy)}`; }
      r.name = n || (r.nm <= 1.05 * Math.min(...rs.map(z => z.nm)) ? 'The short way' : 'The middle way'); const k = used.get(r.name) || 0; used.set(r.name, k + 1); if (k) r.name += k > 1 ? ', third variant' : ', second variant';
    });
  }
  const STAR = '<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M10 1.8l2.5 5.3 5.8.7-4.3 4 1.1 5.7-5.1-2.8-5.1 2.8L6 11.8l-4.3-4 5.8-.7z" fill="#fff"/></svg>';
  // " by Mosterhamn (2 h) and Point 2"
  const byWay = () => { const l = S.mine.stops.filter(z => !S.mine.straight || z.stay || !POINT.test(z.name)).map(z => z.name + (z.stay ? ` (stay ${dur(z.stay).replace(/ 0 min$/, '')})` : '')); return l.length ? ' by ' + l.join(', ').replace(/, ([^,]*)$/, ' and $1') : ''; };
  const addons = [], tellAddons = () => { for (const f of addons) try { f(S.routes.length > 0); } catch (e) { console.error(e); } };
  function listRoutes() {
    const nightly = !!S.routes[0].legs, apps = S.routes.filter(r => !r.own).length; $('list').classList.toggle('days', S.routes.some(r => r.legs || F.w.format(at(r.arrive)) !== F.w.format(at(S.t0)))); $('colTime').textContent = nightly ? 'Under way' : 'Time'; $('colLast').textContent = nightly ? 'In the dark' : R.home ? 'Tide' : 'Current'; $('colTurns').textContent = burnt(); $('colTurns').title = boat.ship() ? `${burnt()} for the whole trip` : 'Tacks and gybes';
    for (const b of [...$('list').tBodies]) b.remove(); $('list').insertAdjacentHTML('beforeend', S.routes.map((r, i) => [r, i]).sort((a, b) => !!b[0].own - !!a[0].own || a[1] - b[1]).map(([r, i]) => {      // the person's own route on top
      const tide = Math.round((r.noCurrent - r.hours) * 60), over = r.windyHours > 0.08 || r.gustyHours > 0.08, best = !i && apps > 1, last = r.legs ? r.dark > 1 / 60 ? brief(r.dark) : 'none' : $('tide').checked ? (tide > 0 ? `saves ${tide} min` : tide < 0 ? `costs ${-tide} min` : 'no change') : 'off';
      return `<tbody data-i="${i}" class="${best ? 'best' : ''}" style="--c:${r.color}"><tr><td rowspan="2"><span class="no">${r.own ? STAR : i + 1}</span></td><td class="t">${dur(r.hours).replace(/(h \d+) min$/, r.hours < 24 ? '$1<span class="min"> min</span>' : '$1').replace(' days ', ' d ')}</td><td>${hhmm(r.arrive)}${!r.legs && F.w.format(at(r.arrive)) === F.w.format(at(S.t0)) ? '' : ` <small>${F.w.format(at(r.arrive))}</small>`}</td><td><span class="${over ? 'over' : ''}">${Math.round(r.maxWind)} kn</span></td><td>${boat.ship() ? fuelOf(need(r).now.fuel) : r.tacks + r.gybes}</td><td>${last}</td></tr><tr><td colspan="5">${best ? `<span class="tag">Best ${r.legs ? 'plan' : 'choice'}</span> ` : ''}<span class="name" role="button" tabindex="0">${html(r.own ? r.name + byWay() : r.legs ? `${r.name}. Leaves ${[r.start, ...r.stays.map(z => z.to)].map(when).join(', ').replace(/, ([^,]*)$/, ' and $1')}` : r.name)}</span></td></tr></tbody>`;
    }).join(''));
  }
  function pick(i) {
    S.sel = i; map.select(i); for (const b of $('list').tBodies) { const on = +b.dataset.i === i; b.classList.toggle('on', on); b.querySelector('.name').setAttribute('aria-pressed', on); }
    const r = S.routes[i], b = S.routes[0], apps = S.routes.filter(q => !q.own), lim = val('limit') || val('gust') || val('wave'), out = []; if (r.legs) { S.t0 = r.start; S.t1 = r.arrive; if (S.time <= S.t0 || S.time >= S.t1) S.time = S.t0 + r.legs[0].hours * 0.6; }
    const windy = q => q.overHours > 0.08 ? `${dur(q.overHours)} above your limits` : 'nothing above your limits', part = (h, k, u) => h > 0.08 ? ` (${dur(h)} above your ${val(k)}${u})` : '';
    const some = h => h > 1 / 60 ? dur(h) : 'nothing', shade = q => q.dark > 1 / 60 ? `${dur(q.dark)} in the dark` : 'daylight all the way';
    if (r.legs) {
      const m = r.hours - b.hours, d = r.dark - b.dark, l = r.arrive - b.arrive, more = (h, a, c) => `${dur(Math.abs(h))} ${h > 0 ? a : c}`;
      out.push(i === 0 ? `<b>Why this one:</b> ${lim ? windy(b) + ', ' : ''}${shade(b)} and ${dur(b.hours)} under way.${S.routes.length > 1 ? ' Weighed together this is the best of the plans.' : ''}` : `<b>Against the best plan:</b> ${[Math.abs(m) < 1 / 60 ? 'as long under way' : more(m, 'longer under way', 'shorter under way'), Math.abs(d) < 1 / 12 ? '' : more(d, 'more in the dark', 'less in the dark'), `arrives ${Math.abs(l) < 1 / 12 ? 'at the same time' : more(l, 'later', 'earlier')}`].filter(Boolean).join(', ')}${lim ? ', with ' + windy(r) : ''}.`);
      const place = k => html(k < 0 ? S.names[0] === 'My point' ? 'the start' : S.names[0] : k < r.stays.length ? r.stays[k].name : S.names[1] === 'My point' ? 'the finish' : S.names[1]);
      out.push(...r.legs.map((q, k) => `<b>${big(when(q.arrive - q.hours)).replace(/^(\S+) (\S+)$/, '$2 $1')} to ${hhmm(q.arrive)}:</b> ${place(k - 1)} to ${place(k)}, ${q.nm.toFixed(0)} nautical miles, wind to ${Math.round(q.maxWind)} kn, ${boat.ship() ? `${fuelOf(need(q).now.fuel)} of ${burnt().toLowerCase()}` : q.tacks + q.gybes ? count(q) : 'no turns'}.`));
    } else if (S.routes.length > 1) {
      const mins = q => Math.round(q.hours * 60), quick = apps.reduce((a, c) => mins(c) < mins(a) ? c : a, b), swings = q => q.tacks + q.gybes;
      if (i === 0) out.push(quick === b ? `<b>Why this one:</b> it is the quickest ${apps.length > 1 ? `of the ${apps.length}` : 'way that the app found'}${lim ? ', with ' + windy(b) : ''}.` : `<b>Why this one:</b> route ${S.routes.indexOf(quick) + 1} is ${dur((mins(b) - mins(quick)) / 60)} quicker, but ${quick.overHours > b.overHours + 0.08 ? `has ${windy(quick)}. This one has ${b.overHours > 0.08 ? dur(b.overHours) : 'nothing'}` : lim && quick.strain > b.strain * 1.05 + 0.02 ? 'goes further above your limits' : swings(quick) > swings(b) ? 'has more turns in tight water' : R.home ? 'passes closer to the shallows' : 'passes closer to land'}.`);
      else { const m = (mins(r) - mins(b)) / 60; out.push(`<b>Against the best choice:</b> ${!m ? 'the same time' : dur(Math.abs(m)) + (m > 0 ? ' longer' : ' quicker')}${lim ? ', with ' + windy(r) : ''}.`); }
    }
    if (boat.ship()) {
      const least = S.routes.reduce((a, q) => need(q).now.fuel < need(a).now.fuel ? q : a), save = need(r).now.fuel - need(least).now.fuel; if (S.routes.length > 1) out.push(least === r ? `It also needs the least ${burnt().toLowerCase()}.` : save > need(r).now.fuel * 0.005 ? `Route ${S.routes.indexOf(least) + 1} needs ${fuelOf(save)} less.` : `The ${burnt().toLowerCase()} is nearly the same on all of them.`);
      out.push(costs(r)); if (R.home) { const l = [0, 1].filter(k => R.moved && R.moved[k] > 0.25); if (l.length) out.push(`<span class="soft">She ${l.map(k => `${k ? 'stops' : 'starts'} ${R.moved[k].toFixed(1)} nautical miles from ${S.ends[k].name === MINE ? 'your point' : html(S.ends[k].name)}`).join(' and ')}: closer in the chart has less than the ${needs(boat.params().draft)} m that her draught asks for.</span>`); }
    }
    if (!R.home) {
      const e = S.ends, moved = [0, 1].map(k => R.moved && R.moved[k] > 0.6 ? e[k].kind === 3 ? `${html(e[k].name)} lies up a river that the app does not know. The trip ${k ? 'ends' : 'starts'} at the nearest sea, ${R.moved[k].toFixed(0)} nautical miles away.` : `The trip ${k ? 'ends' : 'starts'} ${R.moved[k].toFixed(1)} nautical miles from ${e[k].name === MINE ? 'your point' : html(e[k].name)}, at the nearest open water on this chart.` : '').filter(Boolean).join(' ');
      out.unshift(`<span class="note"><b>No depths and no tide on this trip.</b> The app knows only the coast here. It keeps away from land, but not from shallows, rocks and bridges, and the times leave out the tidal stream. ${R.chart.cell >= 75 ? `The trip is long, so it is worked out on squares of ${R.chart.cell} m, and narrow water is only roughly right. ` : ''}${R.chart.cell > 400 ? 'The smallest islands are missing on such a long trip. ' : ''}Check the official chart and the tide tables.</span>`); if (moved) out.push(`<span class="soft">${moved}</span>`);
    }
    out.push('<span id="sure"></span>');
    out.push(`<b>Weather:</b> wind to ${Math.round(r.maxWind)} kn${part(r.windyHours, 'limit', '')}, gusts to ${Math.round(r.maxGust)} kn${part(r.gustyHours, 'gust', '')}, waves to ${r.maxWave.toFixed(1)} m${part(r.roughHours, 'wave', '')}.${src.gustKind === 'met' && src.waveKind === 'met' ? '' : ` The ${src.gustKind === 'met' ? 'waves are' : src.waveKind === 'met' ? 'gusts are' : 'gusts and waves are'} estimated.`}`);
    { const light = []; let t = S.t0; for (const [a, c] of [...dark, [1e9, 1e9]]) { if (a > t && t < r.arrive) light.push(`${hhmm(t)} to ${a > src.hours + 29 ? '' : hhmm(a)}`.trim() + (r.arrive - S.t0 > 20 ? ' ' + F.w.format(at(t)) : '')); t = Math.max(t, c); } out.push(`<b>Daylight:</b> ${r.dark > 1 / 60 ? dur(r.dark) + ' in the dark' : 'light all the way'}${light.length && r.dark > 1 / 60 ? `. You can see well from ${light.join(' and from ')}` : ''}.`); }
    const flow = $('tide').checked && R.home ? src.streams.map(z => sound(r, z)).filter(Boolean).sort((a, b) => a[0] - b[0]) : []; if (flow.length) out.push(flow.map(f => f[1]).join(' '));
    const n = r.tacks + r.gybes, each = boat.params().tack;
    if (boat.ship()) out.push(`${r.nm.toFixed(0)} nautical miles.`); else out.push(`${r.nm.toFixed(0)} nautical miles${n ? ' with ' + count(r) : ', no turns'}, ${r.upwind > 0.05 ? dur(r.upwind) + ' close to the wind' : 'no sailing close to the wind'}.${n && each ? ` ${n === 1 ? 'That turn costs' : r.gybes && r.tacks ? 'The turns cost' : r.tacks ? 'The tacks cost' : 'The gybes cost'} ${n * each < 60 ? n * each + ' s' : dur(n * each / 3600)}${n === 1 ? '' : ' in all'}.` : ''}`);
    const legs = r.legs || [r], begins = q => q.arrive - q.hours, byLeg = f => legs.map(q => [q, f(q)]).filter(z => z[1]).map(([q, t]) => r.legs && r.stays.length ? `${F.w.format(at(begins(q)))} ${t}` : t).join('. '), of = (q, t) => t >= begins(q) - 1e-6 && t < q.arrive - 1e-6;
    if (r.sails.length) {
      const most = Math.max(...r.sails.map(z => z.most)), plain = r.sails.every(z => !z.reef && !z.half), spells = q => { const l = []; for (const z of r.sails) if (of(q, z.t0)) { const e = l[l.length - 1]; if (e && e.w === sailWord(z)) e.to = z.t1; else l.push({ w: sailWord(z), to: z.t1 }); } return l.map(z => `${z.w} to ${hhmm(z.to)}`).join(', '); };
      out.push(`<b>Sails:</b> ${plain ? 'full sail all the way' : byLeg(spells)}. The wind felt on board goes up to ${Math.round(most)} kn.`); if (boat.params().reef2 && most > boat.params().reef2 + 6) out.push(`<span class="note">${Math.round(most)} kn on board is more than two reefs are meant for on most cruising boats.</span>`);
    }
    if (r.power.length) {
      const near = (p, t) => Math.abs(p - t) < 1e-6, name = n => n === 'My point' ? '' : html(n), run = q => {
        const k = legs.findIndex(l => near(begins(l), q.on)), m = legs.findIndex(l => near(l.arrive, q.off)), from = k < 0 ? null : k ? r.stays[k - 1].name : S.names[0], to = m < 0 ? null : m < legs.length - 1 ? r.stays[m].name : S.names[1];
        const why = q.open > 0.1 && (q.open > 0.5 * (q.off - q.on) || !q.through.length) ? q.push < -0.6 && q.wind > 8 ? 'against the stream' : q.wind < 13 ? 'in weak wind' : '' : '';
        const l = [from ? name(from) ? `out of ${name(from)}` : 'from the start' : '', q.through.length ? `through ${html(join(q.through))}` : '', why || (from || to || q.through.length ? '' : 'in narrow water'), to ? name(to) ? `into ${name(to)}` : 'to the finish' : ''].filter(Boolean);
        return `${hhmm(q.on)} to ${hhmm(q.off)} ${l.length > 2 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join(' and ')}`;
      };
      out.push(`<b>Engine on</b>${r.power.length > 1 ? ` for ${dur(r.power.reduce((h, q) => h + q.off - q.on, 0))} in all:` : ''} ${byLeg(q => r.power.filter(z => of(q, z.on)).map(run).join(', '))}. The line is dashed there, and the rules for motor boats apply.`);
    }
    if (r.calm > 0.1) out.push(`<span class="note">${dur(r.calm)} with almost no wind, making under 1.5 kn. Set “Engine below” in the boat panel to use the engine there.</span>`);
    if (r.under.length) out.push('Passes under ' + r.under.map(n => `${html(n)} (${P.bridges.find(z => z[0] === n)[1]} m)`).join(', ') + '.');
    if (r.stays) for (const z of r.stays) out.push(`<span class="soft">Check that ${html(z.name)} has room for you. The app does not know that.</span>`);
    if (r.arrive > src.hours - 1) out.push(`<span class="note">The forecast ends at ${when(src.hours - 1)}${r.arrive - src.hours > 24 ? `, ${F.full.format(at(src.hours - 1))}. The rest of the trip, ${dur(r.arrive - src.hours + 1)}, uses the wind of that last hour, so it is only a rough guess` : ". After that the last hour's wind and current are used"}.</span>`);
    for (const n of P.notices) if (r.via.includes(n.passage)) out.push(`<span class="note" style="display:block">${html(n.text)} <a href="${html(n.link)}" target="_blank" rel="noopener">${html(n.link.replace(/^https:\/\/|\/$/g, ''))}</a></span>`);
    $('detail').innerHTML = out.map(t => t.startsWith('<table') ? t : `<p>${t}</p>`).join('') + '<button type="button" id="gpx">Save route as GPX</button>';
    $('gpx').onclick = () => saveGpx(r); strip(); setTime(S.time); sureText(); tellAddons();
  }
  // when the route goes through a narrow sound, what the stream does there, and when it turns: [hour, text]
  function sound(r, z) {
    const near = r.log.filter(p => TIDE.near(z.line, p[1], p[2])[0] < 700); if (near.length < 4) return null; const p = near.reduce((a, q) => Math.abs(q[0] - (near[0][0] + near[near.length - 1][0]) / 2) < Math.abs(a[0] - (near[0][0] + near[near.length - 1][0]) / 2) ? q : a), push = near.reduce((a, q) => a + q[9], 0) / near.length, turn = TIDE.stream(z, p[0])[1], say = r.stays && r.stays.length ? when : hhmm;
    return [p[0], `<b>${html(z.name)}</b> about ${say(p[0])}: ${Math.abs(push) < 0.2 ? 'hardly any stream' : `the stream is ${Math.abs(push).toFixed(1)} kn ${push > 0 ? 'with' : 'against'} you`}${turn === null ? ', and does not turn that day.' : `. It turns about ${say(turn)}.`}`];
  }
  function saveGpx(r) {
    const one = (q, from, to, start) => {
      let n = 0; const own = r.turns.filter(z => z[0] >= start - 1e-6 && z[0] <= q.arrive + 1e-6), word = k => { const a = q.modes[k - 1], b = q.modes[k]; return a === b ? '' : b === 2 ? ' engine on' : a === 2 ? ' engine off' : a === undefined || b === undefined ? '' : own[n] ? ' ' + own[n++][1] : ''; }, named = k => { const i = r.own ? r.cuts.indexOf(k) : -1; return i < 0 ? '' : ' ' + html(r.own.stops[i].name); };
      const pts = q.points.map(([x, y], k) => { const [a, b] = latlon(x, y); return `    <rtept lat="${a.toFixed(6)}" lon="${b.toFixed(6)}"><name>${String(k + 1).padStart(2, '0')}${named(k)}${word(k)}</name></rtept>`; }).join('\n');
      return `  <rte>\n    <name>${html(`${from} to ${to}`)}${r.legs ? '' : ': ' + html(r.name)}</name>\n    <desc>Planning aid, not for navigation. Start ${at(start).toISOString()}</desc>\n${pts}\n  </rte>\n`;
    };
    const stops = [S.names[0], ...(r.legs ? r.stays : []).map(z => z.name), S.names[1]], body = (r.legs || [r]).map((q, k) => one(q, stops[k], stops[k + 1], q.arrive - q.hours)).join('');
    const f = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Sail Route Planner" xmlns="http://www.topografix.com/GPX/1/1">\n${body}</gpx>\n`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f], { type: 'application/gpx+xml' })); a.download = 'route.gpx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- the person's own route: through their points, with sail or engine between them ----------
   * S.mine: { stops: [{ lat, lon, name, stay: hours }], rules: one for each stretch, way: the line that was pulled, base: hours on it, straight }. Away from the points the route stays
   * beside that line, unless they cost much more there than they need to. A point from a click on the map has no line. straight: drawn by hand, the boat sails straight from point to point */
  const RULE = { auto: 'App decides', sail: 'Sail only', engine: 'Engine' }, OWN = '#1B1F23', POINT = /^Point \d+$/;
  const mine = () => !!S.mine.straight || S.mine.stops.length > 0 || S.mine.rules.some(r => r !== 'auto'), ownParams = t0 => ({ ...params(t0), stops: S.mine.stops.map(z => { const [x, y] = here(z); return { x, y, stay: z.stay || 0 }; }), rules: S.mine.rules.slice(), way: S.mine.way ? S.mine.way.map(p => R.plane.toXY(...p)) : null, base: S.mine.way ? S.mine.base || 0 : 0, straight: !!S.mine.straight });
  const endName = k => S.names[k] === MINE ? k ? 'the finish' : 'the start' : S.names[k], spotName = k => k < 0 ? endName(0) : k < S.mine.stops.length ? S.mine.stops[k].name : endName(1), lineOf = r => r.points.map(p => latlon(...p));
  function planOwn() {
    S.own = null; S.ownFault = null; S.ownJob = 0; if (!mine() || S.mode === 'nights' || !S.mode) { listWay(); return; }
    if (S.mine.rules.includes('engine') && !boat.params().engine) { S.ownFault = { text: 'Your boat has no engine speed. Set it under “My boat”.' }; listWay(); return; }
    const job = S.ownJob = ++S.tick; listWay(); staff(2); question({ cmd: 'own', p: ownParams(S.t0) }, true).then(d => {
      if (job !== S.ownJob) return; S.ownJob = 0;
      if (!d.legs) { const k = d.stuck; S.ownFault = k === undefined ? { text: d.text || 'This route could not be worked out.' } : { leg: k, text: d.text || (S.mine.rules[k] === 'sail' ? 'No way under sail at this hour: the stream is too strong.' : 'No way through was found here.') }; dropOwn(); listWay(); return; }
      S.own = whole(d); listWay(); if ($('bar').hidden && S.routes.length && !S.routes[0].legs) withOwn();
    }); team.forEach(next);
  }
  // one route out of its stretches
  function whole(d) {
    const L = d.legs, Z = S.mine.stops, sum = k => L.reduce((h, r) => h + r[k], 0), most = k => Math.max(...L.map(r => r[k])), all = k => [...new Set(L.flatMap(r => r[k]))], log = [], stays = [], power = [], sails = [], cuts = [], points = [], modes = [];
    L.forEach((r, i) => {
      const wait = i < Z.length && Z[i].stay || 0, part = r.log.map(p => p.slice()), through = i && !(Z[i - 1].stay > 0);
      if (i < Z.length) { if (wait) { const e = part[part.length - 1]; e[7] = e[8] = e[9] = 0; e[11] = 4; stays.push({ name: Z[i].name, from: r.arrive, to: r.arrive + wait, night: nightsIn(r.arrive, r.arrive + wait), x: e[1], y: e[2] }); } else part.pop(); }
      log.push(...part); points.push(...(i ? r.points.slice(1) : r.points)); modes.push(...r.modes); if (i < Z.length) cuts.push(points.length - 1);
      // what goes on past a point is one spell, not two
      for (const q of r.power) { const z = power[power.length - 1]; if (through && z && Math.abs(z.off - q.on) < 1e-6) { z.off = q.off; z.to = q.to; z.asked = z.asked || q.asked; for (const k of ['open', 'wind', 'push']) z[k] = k === 'open' ? z[k] + q[k] : q[k] || z[k]; z.through = [...new Set([...z.through, ...q.through])]; } else power.push({ ...q }); }
      for (const q of r.sails) { const z = sails[sails.length - 1]; if (through && z && q.t0 - z.t1 < 0.05) { z.t1 = q.t0; if (z.reef === q.reef && z.half === q.half) { z.t1 = q.t1; z.most = Math.max(z.most, q.most); continue; } } sails.push({ ...q }); }
    });
    const o = { log, stays, power, sails, cuts, points, modes, start: S.t0, arrive: L[L.length - 1].arrive, via: all('via'), under: all('under'), name: S.mine.straight ? 'Your drawn route' : 'Your route', color: OWN };
    for (const k of ['hours', 'noCurrent', 'nm', 'tacks', 'gybes', 'upwind', 'calm', 'engine', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'strain']) o[k] = sum(k); for (const k of ['maxWind', 'maxGust', 'maxWave']) o[k] = most(k);
    o.own = { legs: L, stops: Z.map((z, k) => ({ name: z.name, t: L[k].arrive, off: Math.hypot(d.stops[k][0] - here(z)[0], d.stops[k][1] - here(z)[1]) / 1852 })) }; return o;
  }
  function withOwn() {
    const first = !S.routes.some(q => q.own), rs = [...S.routes.filter(q => !q.own), S.own], keep = S.time; bare(S.own); turns(S.own); S.routes = rs; S.t1 = Math.max(...rs.map(q => q.arrive)); if (!first) S.time = Math.max(S.t0, Math.min(S.t1, keep));
    rs.forEach((q, i) => { q.tags = rs.length > 1 ? spots(q, rs.filter((_, k) => k !== i)) : []; }); map.setRoutes(rs); $('list').style.opacity = 1; listRoutes(); pick(rs.length - 1); assess();
  }
  function dropOwn() { if (!S.routes.some(q => q.own)) return; S.routes = S.routes.filter(q => !q.own); S.t1 = Math.max(...S.routes.map(q => q.arrive)); map.setRoutes(S.routes); listRoutes(); pick(0); assess(); }

  // every change of it goes through here, so that it can be undone
  function change(f, word) { S.past.push(JSON.stringify(S.mine)); if (S.past.length > 40) S.past.shift(); f(S.mine); settle(word); }
  function undo() { const z = S.past.pop(); if (z) { S.mine = JSON.parse(z); settle(''); } hush(); }
  const settleQuietly = () => { store.set('mine', S.mine); showStops(); listWay(); };
  const showStops = () => { const on = S.mode !== 'nights'; map.ruled = on && !!S.mine.straight; map.setStops(on ? S.mine.stops : []); };
  function settle(word) { S.mine.stops.forEach((z, k) => { if (POINT.test(z.name) || !z.name) z.name = `Point ${k + 1}`; }); store.set('mine', S.mine); showStops(); listWay(); if (word) toast(word, undo); rework(); }
  function rework() {
    if (!S.mode || S.mode === 'nights') return; if (!S.mine.stops.every(z => holds(R, z))) { begin(S.mode); return; }      // a point outside the chart of this trip
    if (S.mode === 'best' && S.best >= 0) { scan(); planOwn(); return; } if (mine()) planOwn(); else { S.own = null; S.ownJob = 0; S.ownFault = null; dropOwn(); listWay(); }
  }
  // on which stretch of the person's route does a new point belong?
  function stretch(q) {
    const r = S.own || S.routes.find(z => z.own), [x, y] = here(q); if (r && r.own.legs.length === S.mine.rules.length) { let b = 0, bd = Infinity; r.own.legs.forEach((l, k) => { const d = E.distTo(l.points, x, y); if (d < bd - 1) { bd = d; b = k; } }); return b; }
    const w = [S.ends[0], ...S.mine.stops, S.ends[1]], d = (a, b) => PLANE.apart(a.lat, a.lon, b.lat, b.lon); let b = 0, bd = Infinity; for (let k = 0; k + 1 < w.length; k++) { const z = d(w[k], q) + d(q, w[k + 1]) - d(w[k], w[k + 1]); if (z < bd) { bd = z; b = k; } } return b;
  }
  // on: { i: the route that was pulled, leg }. Without it the point comes from a click on the map
  function addStop(q, on) {
    const e = pointAt(q), z = { lat: e.lat, lon: e.lon, name: e.name === MINE ? '' : e.name, stay: 0, port: e.name !== MINE }, r = on ? S.routes[on.i] || S.first : null, again = r && !r.own && S.mine.stops.length > 0;
    change(m => {
      if (r && !r.own || !mine()) { m.stops = [z]; m.rules = ['auto', 'auto']; m.way = r && !r.legs ? lineOf(r) : null; m.base = r ? r.hours : 0; m.straight = false; }
      else { const k = r ? on.leg : stretch(z); m.stops.splice(k, 0, z); m.rules.splice(k, 0, m.rules[k]); }
    }, again ? `Your route now follows route ${on.i + 1}.` : 'Point added. Drag it to move it.');
  }
  const dropStop = k => change(m => { m.stops.splice(k, 1); const [a] = m.rules.splice(k, 1); if (a !== m.rules[k]) m.rules[k] = 'auto'; if (!m.stops.length) { m.straight = false; if (m.rules[0] === 'auto') m.way = null; } }, 'Point removed.');
  const setRule = (k, v) => change(m => { m.rules[k] = v; if (!m.stops.length && v === 'auto') m.way = null; }, '');
  // points that make no sense for new ends of the trip are taken out
  function fitMine(moved) { const m = S.mine, [a, b] = S.ends; m.way = null; if (!m.stops.length && !m.straight || !a || !b) return; const w = [a, ...m.stops, b], old = m.straight && moved > Math.max(15e3, 0.15 * PLANE.apart(a.lat, a.lon, b.lat, b.lon)); let s = 0; for (let k = 1; k < w.length; k++) s += PLANE.apart(w[k - 1].lat, w[k - 1].lon, w[k].lat, w[k].lon); if (!old && s < 2.5 * PLANE.apart(a.lat, a.lon, b.lat, b.lon) + 60e3) return; S.past.push(JSON.stringify(m)); S.mine = { stops: [], rules: ['auto'], way: null }; store.set('mine', S.mine); if (map) map.setStops([]); listWay(); toast(old ? 'Your drawn route belongs to the old trip, so it was taken out.' : 'Your points lie far from this trip, so they were taken out.', undo); }

  /* ----- straight lines by hand ----- */
  // the course (true) and the distance in nautical miles from one place to another, and the place that lies so far off on that course
  const pos = e => [e.lat, e.lon], bearing = (a, b) => { let x = PLANE.mercX(b[1]) - PLANE.mercX(a[1]); x -= Math.round(x); return (Math.atan2(x, PLANE.mercY(a[0]) - PLANE.mercY(b[0])) * 180 / Math.PI + 360) % 360; }, off = (a, b) => PLANE.apart(...a, ...b) / 1852;
  function ahead([lat, lon], course, nm) { const D = Math.PI / 180, d = nm * 1852 / 6371009 / D, c = course * D, la = Math.max(-84, Math.min(84, lat + d * Math.cos(c))), q = Math.abs(la - lat) > 1e-6 ? (la - lat) * D / ((PLANE.mercY(lat) - PLANE.mercY(la)) * 2 * Math.PI) : Math.cos(lat * D); return [la, ((lon + d * Math.sin(c) / q + 540) % 360) - 180]; }
  // what lies in the way of a straight line: 'out' (a circle to keep out of), 'bar' (a low bridge), 'land', 'shoal' (water that is too shallow), or nothing. Only for places on the chart that is loaded
  function look(a, b) {
    const b0 = boat.params(), near = Math.max(300, 12 * R.chart.cell), [p, q] = [a, b].map(z => R.plane.toXY(...z)), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, end = z => S.ends.some(e => e && Math.abs(e.lat - z[0]) + Math.abs(e.lon - z[1]) < 1e-9), cut = (u, v, z) => { const f = end(z) ? Math.min(0.45, near / L) : 0; return [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f]; };      // quays and piers beside the port do not count
    const u = E.under(R.depth, R.chart, cut(p, q, a), cut(q, p, b), R.home && b0.draft > 4 ? 3 : 2, circles().filter(z => z.kind === 'out').map(z => [z.x, z.y, z.r]), R.places.bridges.filter(z => b0.mast + R.places.airGap > z[1]).map(z => [...z[2], ...z[3]])); return u.out >= 0 ? 'out' : u.bar >= 0 ? 'bar' : u.land ? 'land' : u.shoal ? 'shoal' : '';
  }
  const DEEPER = () => needs(boat.params().draft), obstacle = q => q.out ? 'Your line goes into a circle to keep out of. The app goes round it.' : q.bar ? `${q.bar} is too low for your mast. The app finds another way.` : q.land ? 'Your line crosses land. The app goes round it.' : q.shoal > 60 ? `${(q.shoal / 1852).toFixed(1)} nm in water under ${DEEPER()} m. Check the official chart.` : '';

  /* Drawing: each click on the map puts a corner, and the boat goes straight from corner to corner. pen: the corners so far; late: something else was changed meanwhile */
  let pen = null;
  function draw() {
    if (pen) { stopPen(); return; } shut(); noAim(); hush(); play(false); pen = { stops: [], late: false }; document.body.classList.add('drawing'); $('pen').hidden = false; $('penType').reset(); map.ruled = false; map.draw(true); penned(); $('chart').scrollIntoView({ block: 'nearest' });
    const c = $('chart'), hidden = S.ends.some(e => { const [x, y] = map.spot(e.lat, e.lon); return x < 20 || y < $('tools').offsetHeight + 40 || x > c.clientWidth - 20 || y > c.clientHeight - 20; }); if (hidden) trip();
    // the lines begin and end where the app can start and finish, a little off the quay
    const seats = () => { question({ cmd: 'ends', p: params(S.t0 || nowH()) }, true).then(d => { if (pen && d.ends) { pen.ends = d.ends.map(q => latlon(...q)); map.setEnds(d.ends.map(([x, y]) => ({ x, y })), S.names); penned(); } }); team.forEach(next); };
    // a trip that leaves the chart that is loaded: its coast is fetched meanwhile, so that lines over land turn red
    if (S.ends.every(e => holds(R, e))) seats(); else { const job = S.regionJob = ++S.tick; regionFor(...S.ends, () => {}).then(N => { if (pen && job === S.regionJob) { enter(N); map.setEnds(S.ends, S.names); penned(); seats(); } }).catch(() => {}); }
  }
  const penFrom = () => pen.stops.length ? pos(pen.stops[pen.stops.length - 1]) : pen.ends ? pen.ends[0] : pos(S.ends[0]);
  // what the bar says
  function penned() {
    const p = [pen.ends ? pen.ends[0] : pos(S.ends[0]), ...pen.stops.map(pos)], n = pen.stops.length, nm = p.reduce((s, q, k) => s + (k ? off(p[k - 1], q) : 0), 0), bad = p.map((q, k) => k ? look(p[k - 1], q) : ''), red = bad.some(z => z && z !== 'shoal');
    map.setStops(pen.stops.map((z, k) => ({ ...z, name: z.name || `Point ${k + 1}` }))); $('penBack').disabled = !n; $('penText').innerHTML = n ? `<b>${amount(n, 'corner')}, ${nm < 10 ? nm.toFixed(1) : nm.toFixed(0)} nm.</b> Go on, or ${touch ? 'tap' : 'click'} the finish.` : `<b>${touch ? 'Tap' : 'Click'} where you want to turn.</b> At the end, ${touch ? 'tap' : 'click'} the finish.`;
    $('penWarn').hidden = !bad.some(Boolean); $('penWarn').textContent = red ? 'Red: land, a low bridge or your own circle. The app goes round there.' : `Amber: water under ${DEEPER()} m. Check the official chart there.`;
  }
  // the pen is put down. keep: what was drawn becomes the person's route. Says whether something else was changed meanwhile
  function cap(keep) {
    if (!pen) return false; const { stops, late } = pen; pen = null; document.body.classList.remove('drawing'); $('pen').hidden = true; map.draw(false); if (!S.mode) map.setEnds(S.ends, S.names);
    if (keep) { S.past.push(JSON.stringify(S.mine)); S.mine = { stops, rules: Array(stops.length + 1).fill('auto'), way: null, base: 0, straight: true }; S.mine.stops.forEach((z, k) => { z.name = z.name || `Point ${k + 1}`; }); store.set('mine', S.mine); } showStops(); listWay(); return late;
  }
  function drawn() { if (!pen) return; const late = cap(true); if (phone()) setTimeout(() => $('chart').scrollIntoView({ block: 'start' }), 60); if (!S.mode || S.mode === 'nights' || late) begin(S.mode && S.mode !== 'nights' ? S.mode : 'now'); else { settle(''); toast('Your route is drawn. Drag a corner to move it.', undo); } }
  const stopPen = () => { if (cap()) again(); }, penBack = () => { if (pen && pen.stops.length) { pen.stops.pop(); penned(); } };
  $('draw').onclick = draw; $('penBack').onclick = penBack; $('penNo').onclick = stopPen; $('penDone').onclick = drawn;
  $('penType').onsubmit = e => {
    e.preventDefault(); if (!pen) return; const c = parseFloat($('penCourse').value), d = parseFloat($('penMiles').value); if (!(c >= 0 && c <= 360 && d > 0)) return; const [lat, lon] = ahead(penFrom(), c, d); pen.stops.push({ lat, lon, name: '', stay: 0 }); penned();
    const [x, y] = map.spot(lat, lon), w = $('chart').clientWidth, h = $('chart').clientHeight; if (x < 30 || y < $('pen').offsetHeight + 70 || x > w - 30 || y > h - 30) map.fit([...S.ends, ...pen.stops].map(pos), phone() ? 26 : 54, [$('tools').offsetHeight + 30, 0, 30, 0]); $('penCourse').select();
  };
  for (const b of document.querySelectorAll('[data-line]')) b.onclick = () => { const v = b.dataset.line === 'straight'; if (v !== !!S.mine.straight) change(m => { m.straight = v; m.way = null; m.base = 0; }, ''); };

  // the list between "From" and "To"
  function listWay() {
    const m = S.mine, box = $('way'), n = m.stops.length, r = S.own || (S.ownJob ? null : S.routes.find(q => q.own)), fresh = r && !S.ownFault && S.mode !== 'nights' && r.own.legs.length === n + 1, turning = !!m.straight && S.mode !== 'nights', key = JSON.stringify([m.stops.map(z => [z.name, z.stay]), m.rules, S.names, turning]); box.hidden = !n && !m.straight && (!S.mode || S.mode === 'nights'); box.classList.toggle('many', n > 4);
    $('tripHint').textContent = S.mode === 'nights' && mine() ? 'Your own points are not used in plans with night stops.' : S.mode && S.mode !== 'nights' ? turning ? 'Drag the corners on the map, or pull the line to add one.' : 'Pull the route line on the map to add your own points.' : 'Type the name of any port, or click anywhere on the map.';
    $('draw').lastElementChild.textContent = pen ? 'Stop drawing' : m.straight ? 'Draw it again' : 'Draw your own route'; $('between').hidden = !!pen || !(n || m.straight) || S.mode === 'nights'; for (const b of document.querySelectorAll('[data-line]')) b.setAttribute('aria-pressed', (b.dataset.line === 'straight') === !!m.straight);
    if (box.dataset.key !== key) {
      box.dataset.key = key; const leg = k => `<li class="leg" data-k="${k}"><select class="sailing" aria-label="Sail or engine from ${html(spotName(k - 1))} to ${html(spotName(k))}">${RULES.map(v => `<option value="${v}"${v === m.rules[k] ? ' selected' : ''}>${RULE[v]}</option>`).join('')}</select>${turning && k < n ? `<div class="turn" title="Type another course or distance to move ${html(spotName(k))}"><input type="number" class="course" min="0" max="360" step="any" aria-label="Course to ${html(spotName(k))} in degrees">°<input type="number" class="miles" min="0.02" max="2000" step="any" aria-label="Nautical miles to ${html(spotName(k))}">nm</div>` : ''}<span></span><em></em></li>`;
      const stop = (z, k) => `<li class="stop" data-k="${k}"><button type="button" class="find" title="Show it on the map" aria-label="Show ${html(z.name)} on the map"><i class="point"></i></button><input type="text" class="title" maxlength="40" autocomplete="off" spellcheck="false" value="${html(z.name)}" aria-label="Name of point ${k + 1}"><label title="How long you stop there. 0 = only pass by.">stay <input type="number" min="0" max="72" step="0.5" value="${z.stay || 0}" aria-label="Hours to stay at ${html(z.name)}"> h</label><button type="button" class="drop" title="Remove" aria-label="Remove ${html(z.name)}">×</button><small></small></li>`;
      box.innerHTML = leg(0) + m.stops.map((z, k) => stop(z, k) + leg(k + 1)).join('');
    }
    const ends = [S.ends[0], ...m.stops, S.ends[1]];
    for (const l of box.children) {
      const k = +l.dataset.k, bad = S.ownFault && S.ownFault.leg === k; if (l.className.startsWith('leg')) {
        const q = fresh ? r.own.legs[k] : null, [a, b] = q && q.line ? q.line.map(p => latlon(...p)) : [ends[k], ends[k + 1]].map(e => e ? pos(e) : [0, 0]), c = turning ? Math.round(bearing(a, b)) % 360 : 0, d = turning ? off(a, b) : 0, far = d < 10 ? d.toFixed(1) : d.toFixed(0);
        l.className = `leg ${m.rules[k]}${bad ? ' bad' : ''}`; if (turning && k < n) { const [e, f] = l.querySelectorAll('.turn input'); if (document.activeElement !== e) e.value = String(c).padStart(3, '0'); if (document.activeElement !== f) f.value = far; }
        const time = q ? brief(q.hours) : S.ownJob ? 'working it out' : ''; l.querySelector('span').textContent = bad ? S.ownFault.text : turning ? k < n ? time : `${String(c).padStart(3, '0')}°  ${far} nm  ${time}`.trim() : q ? `${time}, ${q.nm < 10 ? q.nm.toFixed(1) : q.nm.toFixed(0)} nm` : time; l.querySelector('em').textContent = q && q.look && !bad ? obstacle(q.look) : '';
      } else { const q = fresh ? r.own.stops[k] : null; l.querySelector('small').textContent = q ? `${when(q.t)}${q.off > 0.12 ? `. The route passes ${q.off.toFixed(1)} nm away: ${turning ? 'the boat cannot get there' : 'it is too shallow or too near land there'}` : ''}` : ''; }
    }
    $('wayFault').hidden = !(S.ownFault && S.ownFault.leg === undefined); $('wayFault').textContent = S.ownFault && S.ownFault.leg === undefined ? S.ownFault.text : '';
  }
  $('way').addEventListener('change', e => { const l = e.target.closest('li'), k = l && +l.dataset.k; if (!l) return; if (e.target.tagName === 'SELECT') setRule(k, e.target.value); else if (e.target.closest('.turn')) steer(k, l); else if (e.target.type === 'number') { const v = Math.max(0, Math.min(72, parseFloat(e.target.value) || 0)); e.target.value = v; change(m => { m.stops[k].stay = v; }, ''); } else rename(k, e.target.value); });
  $('way').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
  $('way').addEventListener('click', e => { const l = e.target.closest('li.stop'), k = l && +l.dataset.k; if (!l) return; if (e.target.closest('.drop')) dropStop(k); else if (e.target.closest('.find')) { const z = S.mine.stops[k]; map.fit([[z.lat, z.lon]], 60, undefined, Math.max(0.012, map.metre(z.lat))); } });
  // another course or distance on a straight line moves the point at its end
  function steer(k, l) {
    const [c, d] = [...l.querySelectorAll('.turn input')].map(e => parseFloat(e.value)); if (!(c >= 0 && c <= 360 && d > 0)) { listWay(); return; } const r = S.own || S.routes.find(q => q.own), g = r && r.own.legs[k], from = g && g.line && r.own.legs.length === S.mine.rules.length ? latlon(...g.line[0]) : pos(k ? S.mine.stops[k - 1] : S.ends[0]), [lat, lon] = ahead(from, c, d);
    change(m => { const z = m.stops[k]; if (z.port) { z.name = ''; delete z.port; } Object.assign(z, { lat, lon }); }, 'Point moved.');
  }
  // a new name changes nothing in the calculation
  function rename(k, v) { S.mine.stops[k].name = v.trim().slice(0, 40) || `Point ${k + 1}`; store.set('mine', S.mine); const r = S.routes.find(q => q.own) || S.own; if (r && r.own.stops[k]) { r.own.stops[k].name = S.mine.stops[k].name; let n = 0; S.mine.stops.forEach((z, i) => { if (z.stay > 0 && r.stays[n]) { if (i === k) r.stays[n].name = z.name; n++; } }); } showStops(); listWay(); if (S.routes.some(q => q.own)) { listRoutes(); pick(S.sel); } }

  /* ---------- best start within 24 hours ---------- */
  let hoverDay = -1;
  function scan() {
    const t = nowH(); S.starts = [t]; for (let h = Math.floor(t) + 1; h <= t + 24; h++) S.starts.push(h);
    S.results = S.starts.map(() => null); S.best = S.worst = S.safe = -1; S.chosen = null; S.scanJob = ++S.tick; S.job = S.sureJob = 0; turnsLeft = []; S.scanParams = S.starts.map(t => mine() ? ownParams(t) : params(t)); queue = S.scanParams.map((p, i) => ({ cmd: 'scan', job: S.scanJob, i, p }));
    $('fault').hidden = true; $('compare').hidden = $('saves').hidden = true; $('dayBox').hidden = false; $('list').style.opacity = .45; scanText(); drawDay();
    staff(6);
  }
  const scanText = () => { const n = S.results.filter(r => r !== null).length; if (n < S.starts.length) $('whenText').textContent = `Checking each start hour: ${n} of ${S.starts.length} done.`; };
  function gotStart(i, r) {
    S.results[i] = r || undefined; scanText(); const done = S.results.every(r => r !== null);
    if (done) {
      const ok = S.results.map((r, i) => r ? i : -1).filter(i => i >= 0); if (!ok.length) { drawDay(); fail('No way through was found at any hour. Move the start or finish to open water.'); return; }
      verdict(); choose(S.best);
    }
    drawDay();
  }
  function verdict() {
    const z = boat.ship(), kgOf = burned, R = S.results, ok = R.map((r, i) => r ? i : -1).filter(i => i >= 0), sure = ok.every(i => R[i].sure !== undefined) && ok.filter(i => R[i].sure), low = (a, f) => a.reduce((p, q) => f(R[q]) < f(R[p]) - 1e-9 ? q : p);
    S.best = low(ok, r => r.hours); S.worst = low(ok, r => -r.hours); S.safe = sure && sure.length ? low(sure, r => r.sure.bad) : -1; const same = S.safe === S.best;
    const rows = [[same ? 'Quickest and safest' : 'Quickest', S.best], same || S.safe < 0 ? null : [S.safe === S.worst ? 'Safest and slowest' : 'Safest', S.safe], S.worst === S.safe ? null : ['Slowest', S.worst]].filter(Boolean), B = R[S.best], W = R[S.worst], lim = val('limit') || val('gust') || val('wave');
    $('compare').tBodies[0].innerHTML = rows.map(([n, i]) => { const r = R[i]; return `<tr data-i="${i}" class="${i === S.best ? 'quick' : i === S.safe ? 'safe' : ''}"><th scope="row">${n}</th><td><button type="button">${when(S.starts[i])}</button></td><td>${brief(r.hours)}</td><td>${r.sure ? brief(r.sure.allow) : r.sure === null ? '?' : '...'}</td><td>${z ? fuelOf(kgOf(r)) : lim ? r.overHours > 0.08 ? brief(r.overHours) : 'none' : 'no limits'}</td></tr>`; }).join(''); $('compareLast').textContent = z ? burnt() : 'Above limits';
    $('saves').textContent = `The quickest start saves ${dur(W.hours - B.hours)}${z ? `, ${powerOf((W.hours - B.hours) * (z.usual + z.own))} and ${fuelOf(kgOf(W) - kgOf(B))} of ${z.large ? 'oil' : 'fuel'}` : W.tacks - B.tacks > 1 ? ` and ${W.tacks - B.tacks} tacks` : ''} against the slowest.`; $('compare').hidden = $('saves').hidden = false;
    $('dayKey').textContent = [ok.some(i => R[i].sure) ? 'Grey band: 8 of 10 versions of the forecast.' : '', lim && ok.some(i => R[i].overHours > 0.5) ? 'Hollow dots: more than half an hour above your limits.' : '', SUN.share(dark, S.starts[0], S.starts[0] + 24) > 0.2 ? 'Shaded: dark.' : '', ok.length < R.length ? 'No dot: no way through at that hour.' : ''].filter(Boolean).join(' ');
  }
  $('compare').addEventListener('click', e => { const t = e.target.closest('tr[data-i]'); if (t) choose(+t.dataset.i); });
  function choose(i) { S.later = 0; S.chosen = S.starts[i]; $('whenText').textContent = i === S.best || i === S.safe ? `The routes start at the ${i === S.best ? 'quickest' : 'safest'} time. Click another hour to compare.` : `The routes start at ${when(S.starts[i])}. The quickest time is ${when(S.starts[S.best])}.`; drawDay(); plan(S.starts[i]); }
  const drawDay = () => { if (!$('dayBox').hidden) CHARTS.day($('day'), { starts: S.starts, results: S.results, best: S.best, worst: S.worst, safe: S.safe, chosen: S.chosen, dark, hhmm }, hoverDay); };
  $('day').addEventListener('pointermove', e => {
    const c = $('day'); if (!c.hit) return; const [i, x, y] = c.hit(e.clientX - c.getBoundingClientRect().left); hoverDay = i; drawDay(); const t = $('dayTip'); if (i < 0) { t.hidden = true; return; }
    const r = S.results[i]; t.hidden = false; t.textContent = `Start ${hhmm(S.starts[i])}: ${dur(r.hours)}${r.sure ? `, allow for ${dur(r.sure.allow)}` : ''}, wind to ${Math.round(r.maxWind)} kn`; t.style.left = Math.max(150, Math.min(c.clientWidth - 150, x)) + 'px'; t.style.top = y + 'px';
  });
  $('day').addEventListener('pointerleave', () => { hoverDay = -1; $('dayTip').hidden = true; drawDay(); });
  $('day').addEventListener('click', () => { if (hoverDay >= 0 && S.best >= 0) choose(hoverDay); });

  /* ---------- plans with nights in harbour ---------- */
  const nightsIn = (a, b) => { let n = 0; for (let t = Math.ceil(a); t < b; t++) if (Math.round(clock(t)) === 3) n++; return n; };
  function planName(stays) {
    if (!stays.length) return 'No stop'; const n = stays.map(z => z.night);
    return stays.length === 2 && n[0] === 1 && n[1] === 1 ? `Nights in ${stays[0].name} and ${stays[1].name}` : stays.map((z, i) => `${n[i] ? n[i] > 1 ? n[i] + ' nights' : i ? 'night' : 'Night' : i ? 'stop' : 'Stop'} in ${z.name}`).join(', ');
  }
  // one route out of the legs, with the boat lying still in between
  function joined(z) {
    const L = z.legs, sum = k => L.reduce((h, r) => h + r[k], 0), most = k => Math.max(...L.map(r => r[k])), all = k => [...new Set(L.flatMap(r => r[k]))], log = [], stays = [];
    L.forEach((r, i) => { const part = r.log.map(p => p.slice()); if (i < L.length - 1) { const e = part[part.length - 1]; e[7] = e[8] = e[9] = 0; e[11] = 4; stays.push({ name: z.stops[i], from: r.arrive, to: z.times[i + 1], night: nightsIn(r.arrive, z.times[i + 1]), x: e[1], y: e[2] }); } log.push(...part); });
    const o = { legs: L, stays, log, start: z.times[0], arrive: z.arrive, points: L.flatMap((r, i) => i ? r.points.slice(1) : r.points), modes: L.flatMap(r => r.modes), power: L.flatMap(r => r.power.map(q => ({ ...q }))), sails: L.flatMap(r => r.sails), via: all('via'), under: all('under'), name: planName(stays) };
    for (const k of ['hours', 'nm', 'tacks', 'gybes', 'upwind', 'calm', 'engine', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'strain']) o[k] = sum(k); for (const k of ['maxWind', 'maxGust', 'maxWave']) o[k] = most(k); return o;
  }
  // ports along the way for trips out in the world: near the shortest way by water, not too close together, the more important ones first
  function onTheWay() {
    const c = R.chart, X = c.w * c.cell, Y = c.h * c.cell, way = R.way.map(p => R.plane.toXY(...p)), corner = [[0, 0], [X, 0], [0, Y], [X, Y], [X / 2, 0], [X / 2, Y]].map(q => R.plane.toLL(...q)), lon0 = corner[0][1], lons = corner.map(q => q[1] - lon0 > 180 ? q[1] - 360 : lon0 - q[1] > 180 ? q[1] + 360 : q[1]), lats = corner.map(q => q[0]), wide = Math.max(9000, 0.1 * R.metres), gap = Math.max(5000, R.metres / 26), out = [];
    const list = world.inBox(Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)).filter(p => p.kind < 3 && !(p.kind === 1 && /terminal|cargo|container|oil|refinery|ferry|naval|shipyard/i.test(p.name))).map(p => { const [x, y] = here(p); let d = 1e18; for (let k = 0; k < way.length; k += Math.max(1, way.length / 400 | 0)) d = Math.min(d, (way[k][0] - x) ** 2 + (way[k][1] - y) ** 2); return { p, x, y, d: Math.sqrt(d), v: (p.kind === 2 ? 2.5 : p.rank) - Math.sqrt(d) / wide * 3 }; }).filter(q => q.d < wide && q.x > 0 && q.y > 0 && q.x < X && q.y < Y).sort((a, b) => b.v - a.v);
    for (const q of list) if (out.length < 34 && out.every(o => Math.hypot(o.x - q.x, o.y - q.y) > gap && o.p.name !== q.p.name)) out.push(q); return out.map(q => place(q.p));
  }
  async function nights() {
    const job = S.planJob = ++S.tick, alive = () => S.planJob === job, now = nowH(), last = Math.min(src.hours - 1, now + (R.home ? 999 : Math.max(96, 0.55 * R.metres / 1852))), share = SUN.share, ends = S.ends.map(here), names = S.names.slice(), trip = t => ({ ...params(t), from: ends[0], to: ends[1] });      // the trip as it was asked for
    S.job = S.sureJob = 0; turnsLeft = [];
    $('fault').hidden = true; $('bar').hidden = false; $('bar').firstChild.style.width = '2%'; $('list').style.opacity = .45; $('whenText').textContent = 'Looking for harbours on the way.'; staff(6);
    let done = 0, all = 2, word = ''; const tell = () => { $('bar').firstChild.style.width = Math.round((word === 'plans' ? 60 : 4) + (word === 'plans' ? 40 : 56) * done / all) + '%'; if (word) $('whenText').textContent = word === 'plans' ? `Working out the best plans: ${done} of ${all} legs done.` : `Comparing harbours and start hours: ${done} of ${all} done.`; };
    const go = q => { const a = question(q); team.forEach(next); return a.then(d => { if (alive()) { done++; tell(); if (d.cmd === 'error') console.info(d.text); } return d; }); }, stage = (w, n) => { word = w; done = 0; all = n; tell(); };
    const quays = (R.home ? homes : onTheWay()).filter(h => !names.includes(h.name)).map(h => ({ name: h.name, pos: here(h), lat: h.lat, lon: h.lon })), pos = n => n === 'start' ? ends[0] : n === 'finish' ? ends[1] : quays.find(z => z.name === n).pos;
    // the harbours that are little of a detour
    const look = await go({ cmd: 'reach', p: trip(now), places: [...quays.map(z => z.pos), ends[1]] }), there = look.r; if (!alive()) return; const direct = there && there[quays.length];
    if (!direct) { empty(); $('whenText').textContent = ''; fail(look.text || 'No way through was found at this hour. The stream in a narrow sound may be too strong: give the boat an engine speed, or try “Best time”.'); return; }
    const on = (await go({ cmd: 'reach', back: true, p: trip(now + direct[0]), places: quays.map(z => z.pos) })).r; if (!alive()) return;
    const way = NIGHTS.onTheWay(there.slice(0, -1), on || [], direct[0]).map(i => ({ ...quays[i], there: there[i][0], on: on[i][0] })), known = new Map(), add = (a, b, t, leg) => { const k = a + '>' + b; if (!known.has(k)) known.set(k, []); known.get(k).push([t, leg]); };
    // quick times from each place at every second hour
    const tasks = [now, ...NIGHTS.hours(now + 0.5, last - 0.6 * direct[0], clock)].map(t => ['start', t, way]); way.forEach((z, k) => { for (const t of NIGHTS.hours(now + 0.8 * z.there + NIGHTS.STAY, last - 0.7 * z.on, clock, 4, 18)) tasks.push([z.name, t, way.slice(k + 1)]); });
    stage('harbours', tasks.length); await Promise.all(tasks.map(([a, t, to]) => go({ cmd: 'reach', p: { ...trip(t), from: pos(a) }, places: [...to.map(z => z.pos), ends[1]] }).then(d => (d.r || []).forEach((q, i) => { if (q) add(a, i < to.length ? to[i].name : 'finish', t, { hours: q[0], cost: q[1], strain: q[3] }); })))); if (!alive()) return;
    const rule = { dark, night: val('night'), longest: val('longest'), now, last }, want = Math.round(val('count')), top = NIGHTS.choose(NIGHTS.sets(way.map(z => z.name)), (a, b) => known.get(a + '>' + b) || [], rule, share).slice(0, want + 1);
    // the best of them for real, an hour earlier and later too
    const exact = new Map(), legs = [], need = (a, b, t) => { const k = a + '>' + b; if (!exact.has(k)) exact.set(k, new Map()); if (t < now - 1e-6 || t > last || exact.get(k).has(t)) return; exact.get(k).set(t, null); legs.push([a, b, t]); };
    for (const z of top) { const w = ['start', ...z.stops, 'finish']; z.times.forEach((t, k) => { for (const d of Math.abs(t - now) < 1e-6 && t % 1 ? [0] : [-1, 0, 1]) need(w[k], w[k + 1], t + d); }); } need('start', 'finish', now);
    stage('plans', legs.length); await Promise.all(legs.map(([a, b, t]) => { const p = { ...trip(t), from: pos(a), to: pos(b), dock: [a !== 'start' || names[0] !== 'My point', b !== 'finish' || names[1] !== 'My point'] }; return go({ cmd: 'leg', p }).then(d => { if (d.r) exact.get(a + '>' + b).set(t, { ...d.r, p, ends: d.ends }); }); })); if (!alive()) return;
    const plans = NIGHTS.choose(top.map(z => z.stops), (a, b) => [...exact.get(a + '>' + b) || []].filter(z => z[1]), rule, share).slice(0, want);
    if (!plans.length) { empty(); $('whenText').textContent = ''; fail(`${last < src.hours - 1 ? 'The app looks ahead to' : 'The forecast ends at'} ${when(last)}, and this trip takes longer than that. Choose a shorter trip, or “Start now”.`); return; }
    gotPlans(plans.map(joined), exact.get('start>finish').get(now));
  }
  function gotPlans(rs, straight) {
    $('bar').hidden = true; $('list').style.opacity = 1; S.routes = rs; S.sel = 0; rs.forEach(bare); rs.forEach((r, i) => { r.color = COLORS[i]; turns(r); }); if (straight) turns(straight); const b = rs[0]; S.t0 = b.start; S.t1 = b.arrive; S.time = b.start + b.legs[0].hours * 0.55;
    { const beat = b.legs[0].log.filter(p => p[11] < 2 && p[6] < 60); if (beat.length > 8) S.time = beat.reduce((a, p) => Math.abs(p[0] - S.time) < Math.abs(a[0] - S.time) ? p : a)[0] + 0.02; }
    rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; }); const ends = [b.legs[0].ends[0], b.legs[b.legs.length - 1].ends[1]];
    map.setRoutes(rs, ends); R.moved = null; if (S.refit || !map.fine(map.area)) { S.refit = false; trip(); }
    const n = Math.round(val('count')); $('few').hidden = rs.length >= n; $('few').textContent = rs.length > 1 ? `Only ${rs.length} plans were found for this trip.` : 'There is no other plan for this trip.';
    const same = straight && !b.stays.length && Math.abs(b.start - nowH()) < 0.2; $('whenText').textContent = same ? 'Starting now, without a stop, is the best plan.' : `Start ${when(b.start)}, ${b.stays.length ? b.stays.map(z => `${z.night > 1 ? `spend ${z.night} nights` : z.night ? 'spend the night' : 'wait'} in ${z.name} until ${when(z.to)}`).join(', then ') : 'without a stop'}. You arrive ${when(b.arrive)}.`;
    if (!same && straight) {
      const lim = val('limit') || val('gust') || val('wave'), over = r => lim ? r.overHours > 0.08 ? brief(r.overHours) : 'none' : 'no limits', row = (n, f) => `<tr><th scope="row">${n}</th><td>${f(b)}</td><td>${f(straight)}</td></tr>`; $('versusNow').textContent = `Start now, ${when(straight.arrive - straight.hours)}`;
      $('versus').tBodies[0].innerHTML = row('Under way', r => brief(r.hours)) + (boat.ship() ? row(burnt(), r => fuelOf(need(r).now.fuel)) : row('Turns', r => r.tacks + r.gybes) + row('Above limits', over)) + row('In the dark', r => r.dark > 1 / 60 ? brief(r.dark) : 'none') + row('Arrives', r => when(r.arrive));
    }
    $('versus').hidden = same || !straight; listRoutes(); pick(0); assess();
  }

  /* ---------- how sure: the same trips in the other versions of the forecast ---------- */
  const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y), q = p * (s.length - 1), i = q | 0; return s[i] + (s[Math.min(s.length - 1, i + 1)] - s[i]) * (q - i); };
  function assess() {
    if (!many || !S.routes.length) { sureText(); return; }
    const item = (r, p, q = r) => ({ r, p, points: q.points, hours: q.hours, strain: q.strain, over: q.overHours }), day = S.mode === 'best' ? S.results.map((r, i) => r && r.sure === undefined ? item(r, S.scanParams[i]) : null).filter(Boolean) : [];
    S.sureItems = [...day, ...S.routes.flatMap(r => r.legs || r.own ? (r.legs || r.own.legs).map(q => item(r, q.p, q)) : [item(r, params(S.t0))])]; S.sureJob = ++S.tick; S.sureGot = new Map(); turnsLeft = [-1, ...Array(many.members).keys()]; staff(day.length ? 6 : 3); sureText();
  }
  function gotVersion(m, r) {
    S.sureGot.set(m, r); if (S.sureGot.size <= many.members) { sureText(); return; }
    const main = S.sureGot.get(-1), N = many.members, own = new Map(); S.sureItems.forEach((z, i) => own.set(z.r, [...(own.get(z.r) || []), i]));
    for (const [r, list] of own) {
      const runs = Array.from({ length: N }, (_, m) => {                                      // the whole trip in one version: [hours, extra hours above the limits, strain]
        const got = S.sureGot.get(m), sum = [0, 0, 0]; for (const i of list) { const z = got[i], b = main[i], q = S.sureItems[i]; if (!b) { sum[0] += q.hours; sum[1] += q.over; sum[2] += q.strain; continue; } if (!z) return null; sum[0] += q.hours * z[0] / b[0]; sum[1] += q.over + z[1] - b[1]; sum[2] += q.strain + z[2] - b[2]; } return sum;
      }).filter(Boolean); if (runs.length < 0.8 * N) { r.sure = null; continue; }
      const h = runs.map(z => z[0]);                                                         // safest: strong wind counts three times as much as in the choice of route
      r.sure = { low: quant(h, 0.1), allow: quant(h, 0.9), bad: quant(runs.map(z => z[0] + 3 * Math.max(0, z[2])), 0.9), over: runs.filter(z => z[1] > 0.25).length + N - runs.length, n: N, kind: many.kind };
    }
    S.sureJob = 0; if (S.mode === 'best' && S.best >= 0) { verdict(); drawDay(); } sureText();
  }
  function sureText() {
    const e = $('sure'), r = S.routes[S.sel]; if (!e || !r) return; const z = r.sure, lim = val('limit') || val('gust') || val('wave'), made = many && many.kind === 'made';
    e.innerHTML = '<b>How sure:</b> ' + (z ? `8 of 10 versions of the forecast give ${dur(z.low)} to ${dur(z.allow)}. Allow for ${dur(z.allow)}.${lim ? ` ${z.over ? z.over === z.n ? `All ${z.n}` : `${z.over} of ${z.n}` : `None of ${z.n}`} go above your limits for more than 15 minutes.` : ''}${made ? ` <span class="soft">${src.kind === 'live' ? 'MET Norway\'s 30 versions could not be used' : src.kind === 'world' ? 'For the whole world there is one forecast here' : 'The sample day has only one forecast'}, so these are 30 made-up ones with typical mistakes.</span>` : ''}`
      : z === null ? 'the current is so strong that some versions of the forecast give no way through under sail.' : S.sureJob ? `checking ${many.members} versions of the forecast, ${S.sureGot.size} done.` : many ? 'checking the versions of the forecast.' : web ? 'getting 30 versions of the forecast.' : 'waiting for 30 versions of the forecast. They come within a few minutes.');
  }
  // On a PC, start.ps1 may still be downloading the 30 versions while the app is open: look for them every few seconds.
  if (!HOME.many) { let tries = 0; const look = () => { const t = document.createElement('script'); t.src = 'data/many.js?' + (++tries); t.onload = t.onerror = async () => {
    t.remove(); if (window.MANY && window.MANY.wait && tries < 120) { setTimeout(look, 4000); return; }
    let got; try { got = await readMany(window.MANY); } catch (err) { console.info(err.message); got = madeUp(); }
    HOME.many = got; window.MANY = null; if (R !== HOME) return; many = got; for (const m of team) m.w.postMessage({ cmd: 'many', many }); if ($('bar').hidden && !queue.length) assess(); }; document.head.append(t); }; setTimeout(look, 300); }

  // the first button says when the trip starts, if that is not now
  const startWord = () => { $('nowWord').textContent = S.at === null ? 'Start now' : `Start ${hhmm((S.at - src.start) / 36e5)}`; $('nowWord').title = S.at === null ? '' : 'Click to start now instead'; };
  async function begin(mode) {
    if (pen) cap(pen.stops.length > 0);
    if (mode === 'nights' && boat.ship() && boat.ship().large) mode = 'now';      // she sails day and night
    S.mode = mode; S.later = S.planJob = S.job = S.scanJob = S.sureJob = 0; queue = []; turnsLeft = []; for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode); const nightly = mode === 'nights', job = S.regionJob = ++S.tick, [a, b] = S.ends;
    document.body.classList.remove('first'); listWay(); showStops(); $('colTurns').textContent = burnt(); const via = nightly ? [] : S.mine.stops; $('nightRow').hidden = $('planBox').hidden = !nightly; $('apartBox').hidden = nightly; $('versus').hidden = true;
    if (PLANE.apart(a.lat, a.lon, b.lat, b.lon) < 200) { empty(); fail('Start and finish are the same place. Choose another.'); return; }
    if (![a, b, ...via].every(e => inside(e))) { $('fault').hidden = $('dayBox').hidden = true; $('bar').hidden = false; $('bar').firstChild.style.width = '3%'; $('list').style.opacity = .45; $('whenText').textContent = 'Getting the coast and the wind for this trip.'; }
    let N; try { N = await regionFor(a, b, (t, f) => { if (job === S.regionJob) { $('whenText').textContent = t + '.'; $('bar').firstChild.style.width = Math.round(3 + 55 * f) + '%'; } }, via); }
    catch (e) { if (job === S.regionJob) { empty(); $('whenText').textContent = ''; fail(e.message); } return; }
    if (job !== S.regionJob) return; enter(N); map.setEnds(S.ends, S.names);
    if (nightly) { $('dayBox').hidden = true; nights().catch(e => { console.error(e); fail('The plans could not be worked out: ' + e.message); }); } else if (mode === 'best') scan(); else { $('dayBox').hidden = true; const own = S.at === null ? -1 : (S.at - src.start) / 36e5, now = nowH(), t = own > now - 0.1 && own < src.hours - 2 ? own : now; if (t === now) S.at = null; listWay(); startWord(); $('whenText').textContent = `Starts at ${hhmm(t)}, ${F.full.format(at(t))}${src.kind === 'archive' ? S.at === null ? ' 2015 (sample day, same clock time as now)' : ' 2015 (sample day)' : ''}.`; plan(t); }
  }

  /* ---------- time ---------- */
  let board = null;                                                    // what the timeline shows: its first and last hour (a, b) and where each hour lies (X, back)
  // the weather where the boat is at an hour: on the way along the chosen route, before and after it in harbour. Without a route: at the port where the trip starts
  function weatherAt(t) {
    const r = shown(); if (r && t >= S.t0 - 1e-6 && t <= r.arrive + 1e-6) {
      const { p, i, f } = map.at(r, t), q = r.log[Math.min(r.log.length - 1, i + 1)], mix = k => p[k] + (q[k] - p[k]) * f, moored = p[11] === 4;
      if (!moored) { const near = Math.abs(((q[5] - p[5] + 540) % 360) - 180); return { wind: mix(4), from: trueDir(p[1], p[2], near < 60 ? p[5] + (((q[5] - p[5] + 540) % 360) - 180) * f : p[5]), gust: mix(13), wave: mix(14), current: mix(10), push: mix(9), gain: boat.ship() ? boat.ship().at(mix(4), p[6], mix(14)) - boat.ship().at(0, p[6], mix(14)) : null }; } return skyAt([p[1], p[2]], t);
    }
    if (r) { const e = r.log[t < S.t0 ? 0 : r.log.length - 1]; return skyAt([e[1], e[2]], t); } const e = S.ends[0]; if (!e) return null; if (within(e)) return skyAt(here(e), t);
    const W = world.wind, ms = src.start + t * 36e5, v = W && W.wind(e.lat, e.lon, ms), c = v && W.current(e.lat, e.lon, ms); return v ? { wind: Math.hypot(...v), from: (Math.atan2(-v[0], -v[1]) * 180 / Math.PI + 360) % 360, gust: W.gust(e.lat, e.lon, ms), wave: null, current: c && Math.hypot(...c), push: null } : null;
  }
  function skyAt([x, y], t) { const [u, v] = E.read(src.wx.wind, x, y, t), [a, b] = E.read(src.wx.current, x, y, t); return { wind: Math.hypot(u, v), from: trueDir(x, y, Math.atan2(-u, -v) * 180 / Math.PI), gust: E.scalar(src.wx.gust, x, y, t), wave: E.scalar(src.wx.wave, x, y, t), current: Math.hypot(a, b), push: null }; }
  const LONG = z => ({ wide: plain(new Intl.DateTimeFormat('en-GB', { timeZone: z || undefined, weekday: 'long', day: 'numeric', month: 'long' })), mid: plain(new Intl.DateTimeFormat('en-GB', { timeZone: z || undefined, weekday: 'long', day: 'numeric' })) }); let named = {}; const dates = () => { const z = R.zone || ''; if (named.z !== z) { try { named = { z, ...LONG(z) }; } catch { named = { z, ...LONG('') }; } } return named; };
  function strip() {
    const r = shown(), all = !r || S.span === 'all', now = src.kind === 'world' || src.kind === 'live' ? nowH() : null, t0 = nowH(), a = all ? Math.min(t0, r ? S.t0 : t0) : S.t0, b = all ? Math.max(src.hours - 1, r ? S.t1 : 0) : S.t1, slim = document.body.classList.contains('wide'), e = S.ends[0], blind = !r && !(e && within(e)), blank = !!e && blind && src.kind === 'archive', note = r ? '' : !e ? 'Choose where to start, and see the weather there hour by hour.' : blank ? `The weather in ${endName(0)} comes with the trip.` : blind && !world.wind ? 'Getting the wind for the whole world.' : '';
    if (blind && e && !blank) world.closer(e.lat, e.lon, e.lat, e.lon, true);
    const d = { a, b, all, note, blank, until: src.hours - 1, color: r ? r.color : '', at: weatherAt, has: blind && e ? ['gust', 'current'] : ['gust', 'wave', 'current'], start: r ? S.t0 : null, end: r ? r.arrive : null, ship: !!boat.ship() && !!r, oil: r && r.oil ? r.oil.spans : null, power: r ? r.power : [], sails: r ? r.sails : [], stays: r ? r.stays : [], folds: r && !all && r.legs ? r.stays : [], stops: r && r.own ? r.own.stops : [], dark, tide: R.home && !blind ? src.tide : [], limit: { wind: val('limit'), gust: val('gust'), wave: val('wave') }, now, clock, hhmm, date: t => [dates().wide.format(at(t)), dates().mid.format(at(t)), F.d.format(at(t)), F.w.format(at(t))], slim, low: innerHeight < 740 && innerWidth > 860 };
    $('tracks').style.height = TIMELINE.height(d) + 'px'; $('tracks').title = d.until < b - 0.5 ? 'Striped: after the end of the forecast. The app goes on with the last wind it knows.' : ''; const z = TIMELINE.draw($('lines'), d); $('clock').style.visibility = $('facts2').style.visibility = $('hand').style.visibility = blank ? 'hidden' : ''; $('scrub').disabled = blank; if (!z) return; board = { ...z, a, b }; for (const q of document.querySelectorAll('[data-span]')) q.setAttribute('aria-pressed', q.dataset.span === (all ? 'all' : 'trip')); $('span').hidden = !r; hand();
  }
  function hand() { const h = $('hand'); if (!board) { h.hidden = true; return; } h.hidden = false; const x = Math.max(board.left, Math.min(board.right, board.X(S.time))); h.style.transform = `translateX(${x.toFixed(1)}px)`; h.style.height = board.bottom - 17 + 'px'; h.style.setProperty('--c', shown() ? shown().color : '#C2007B'); h.firstChild.textContent = hhmm(S.time); h.firstChild.style.marginLeft = x - board.left < 14 ? '14px' : board.right - x < 14 ? '-14px' : '0'; }
  function setTime(t) {
    if (!board) return; S.time = t = Math.max(board.a, Math.min(board.b, t)); map.setTime(t); hand(); const r = shown(), facts = l => { $('now').innerHTML = [t > src.hours - 0.5 ? ['Forecast', 'ended ' + F.d.format(at(src.hours - 1))] : null, ...l].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''); }, before = r && t < S.t0 - 1e-3, after = r && t > r.arrive + 1e-3;
    $('time').textContent = hhmm(t); $('since').innerHTML = `${F.full.format(at(t))}<br>${!r ? 'forecast' : before ? `${dur(S.t0 - t)} before` : after ? 'arrived' : `${dur(t - S.t0)} out`}`; $('scrub').value = Math.round((t - board.a) / (board.b - board.a) * 1000); $('scrub').setAttribute('aria-valuetext', when(t));
    // another hour to start, chosen on the timeline
    const s = Math.round(t * 12) / 12, free = (r ? !r.legs && S.span === 'all' && Math.abs(s - S.t0) > 0.2 : S.ends[0] && S.ends[1] && !S.mode && s > nowH() + 0.2) && s > nowH() - 0.02 && s < src.hours - 4; $('startAt').hidden = !free; if (free) { $('startAt').textContent = `Start at ${hhmm(s)} ${F.w.format(at(s))}`; $('startAt').dataset.t = s; }
    const w = !r || before || after ? weatherAt(t) : null, sky = w ? [['Wind', `${Math.round(w.wind)} kn from ${point(w.from)}`], w.gust == null ? null : ['Gusts', `${Math.round(w.gust)} kn`], w.wave == null ? null : ['Waves', `${w.wave.toFixed(1)} m`]] : [];
    boat.blow(null); if (!r) { facts([['Place', html(endName(0).replace(/^the /, 'The '))], ...sky]); return; }
    if (before || after) { boat.live(null); facts([[before ? 'In harbour' : 'Arrived', `${html(big(endName(before ? 0 : 1)))}, ${before ? 'leaves' : ''} ${when(before ? S.t0 : r.arrive)}`.replace(',  ', ', ')], ...sky]); return; }
    const b = map.at(r, t), p = b.p, h = map.helm(r, t), push = p[9], beat = p[11] < 2 && p[6] < 60 && r.turns.some(q => q[1] === 'tack' && Math.abs(q[0] - t) < 1), c = Math.round(trueDir(h.x, h.y, h.heading)) % 360, next = r.next.find(q => q[0] > t), wait = next ? next[0] - t : 0, stay = p[11] === 4 ? r.stays.find(z => t < z.to) : null; boat.blow(b.done || stay ? null : { wind: p[4], angle: h.twa, port: h.port, high: p[14] || 0, hhmm: hhmm(t) }); boat.live(b.done ? null : stay ? { ...h, until: `${html(stay.name)} until ${when(stay.to)}` } : h, p[4], beat);
    if (b.done) { facts([['Arrived', `${html(big(endName(1)))}, ${when(r.arrive)}`]]); return; } if (stay) { const q = weatherAt(t); facts([['In harbour', html(stay.name)], ['Leaves', when(stay.to)], ['Wind', `${Math.round(q.wind)} kn from ${point(q.from)}`]]); return; }
    const up = p[11] < 2 && boat.up(h) ? h.half && h.reef < 2 ? boat.up(h).replace('foresail half in', '½ foresail').replace(/^all sail up, /, '') : boat.up(h) : '';
    facts([['Heading', `${String(c).padStart(3, '0')}°`], ['Off the wind', `${Math.round(h.twa)}°`], ['Boat speed', `${h.stw.toFixed(1)} kn${p[11] === 3 && !boat.ship() ? ', engine' : ''}`], ['Over ground', `${p[8].toFixed(1)} kn`], ['Wind', `${Math.round(p[4])} kn from ${point(trueDir(p[1], p[2], p[5]))}`], ['Current', `${p[10].toFixed(1)} kn${p[10] < 0.05 ? '' : Math.abs(push) < 0.05 ? ', across' : push > 0 ? `, ${push.toFixed(1)} with you` : `, ${(-push).toFixed(1)} against`}`], ['Next', next ? wait < 1 / 60 ? next[1] + ' now' : `${next[1]} in ${dur(wait)}` : 'arrival in ' + dur(r.arrive - t)], up ? ['Sails', up] : null]);
  }
  // from one end of the timeline to the other in half a minute at most; quicker through a stay in harbour
  let playing = 0; function play(on) { if (!!playing === on) return; $('playIcon').setAttribute('d', on ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 4l13 8-13 8z'); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) { cancelAnimationFrame(playing); playing = 0; return; } if (!board) return; if (S.time >= board.b - 0.02) S.time = board.a; let last = performance.now(); const step = n => { const r = shown(), stay = r && (r.stays || []).find(z => S.time >= z.from && S.time < z.to), hour = Math.max(90, Math.min(1500, 26000 / (board.b - board.a))); if (n - last > 30) { setTime(Math.min(S.time + (n - last) / (stay ? Math.min(100, hour) : hour), stay ? stay.to : 1e9)); last = n; } if (S.time >= board.b - 1e-6) { playing = 1; play(false); } else playing = requestAnimationFrame(step); }; playing = requestAnimationFrame(step); }
  $('play').onclick = () => play(!playing);
  const slide = e => { if (board) { play(false); setTime(board.back(e.clientX - $('lines').getBoundingClientRect().left)); } }, scrub = $('scrub');
  scrub.addEventListener('pointerdown', e => { e.preventDefault(); scrub.focus({ focusVisible: false }); scrub.setPointerCapture(e.pointerId); slide(e); });
  scrub.addEventListener('pointermove', e => { if (scrub.hasPointerCapture(e.pointerId)) slide(e); });
  scrub.addEventListener('keydown', e => { const d = { ArrowLeft: -1 / 12, ArrowRight: 1 / 12, ArrowDown: -1 / 12, ArrowUp: 1 / 12, PageDown: -1, PageUp: 1, Home: -999, End: 999 }[e.key]; if (d) { e.preventDefault(); play(false); setTime(S.time + d); } });
  for (const b of document.querySelectorAll('[data-span]')) b.onclick = () => { play(false); S.span = b.dataset.span; strip(); setTime(S.time); };
  $('startAt').onclick = () => { S.at = src.start + $('startAt').dataset.t * 36e5; S.span = 'trip'; S.refit = true; begin('now'); };

  /* ---------- chart ---------- */
  const limitOf = k => ({ wind: val('limit'), gust: val('gust'), wave: val('wave') }[k] || 0);
  map = makeMap($('base'), $('over'), E, { flow: $('flow'), ground: $('land'), limit: limitOf, look, busy: () => !$('bar').hidden || queue.length > 0, PLANE, LAND: LANDS, world, marks, home: { ...HOME, coast }, places: P, hhmm, covers: () => [...document.querySelectorAll('#tools .set, .view, #credit, #key:not([hidden])')].map(e => e.getBoundingClientRect()) }); seen();
  const DEEP = ['Land', 'Under 5 m', '5 to 10 m', '10 to 20 m', '20 to 50 m', '50 to 100 m', '100 to 200 m', 'Over 200 m'];
  // what is known about a place: depth, wind, current. p: [lat, lon]
  function known([a, b]) {
    const [x, y] = R.plane.toXY(a, b), c = R.chart, k = x > 0 && y > 0 && x < c.w * c.cell && y < c.h * c.cell ? map.wet(x, y) : -1, t = S.time;
    if (k < 0) { const W = src.kind !== 'archive' && world.sea(a, b) ? world.wind : null, ms = src.start + t * 36e5, w = W && W.wind(a, b, ms), g = w && W.gust(a, b, ms), h = w && world.open(a, b) > 0.4 ? W.wave(a, b, ms) : null, c = w && W.current(a, b, ms), q = c ? Math.hypot(...c) : 0; return w ? `wind ${Math.round(Math.hypot(...w))} kn from ${point(Math.atan2(-w[0], -w[1]) * 180 / Math.PI)}${g === null ? '' : `, gusts ${Math.round(g)}`}${h === null ? '' : `, waves ${h.toFixed(1)} m`}${q < 0.05 ? '' : `, current ${q.toFixed(1)} kn towards ${point(Math.atan2(c[0], c[1]) * 180 / Math.PI)}`}` : ''; }
    if (!k) return 'Land'; const [u, v] = E.read(src.wx.wind, x, y, t), [cu, cv] = E.read(src.wx.current, x, y, t), q = Math.hypot(cu, cv);
    return `${R.home ? DEEP[k] + ', ' : ''}wind ${Math.round(Math.hypot(u, v))} kn from ${point(trueDir(x, y, Math.atan2(-u, -v) * 180 / Math.PI))}, gusts ${Math.round(E.scalar(src.wx.gust, x, y, t))}, waves ${E.scalar(src.wx.wave, x, y, t).toFixed(1)} m, ${q < 0.05 ? 'no current' : `current ${q.toFixed(1)} kn towards ${point(trueDir(x, y, Math.atan2(cu, cv) * 180 / Math.PI))}`}`;
  }
  map.on('point', p => { $('point').firstChild.textContent = p ? `${GEO.text(...p)}  ${big(known(p) || ' ').trim()}` : ''; });
  map.on('hover', i => { for (const b of $('list').tBodies) b.classList.toggle('hot', +b.dataset.i === i); });
  map.on('pick', i => { if (S.routes[i]) pick(i); });
  map.on('end', (i, q) => { setEnd(i, pointAt(q), true); S.refit = false; if (S.mode) begin(S.mode); });
  map.on('offline', kind => {
    if (kind !== 'official') { toast(`${kind === 'marks' ? 'The sea marks of this part of the map come' : 'The finer coast comes'} from the internet, and there is no connection just now.`); return; }
    map.show[kind] = false; document.querySelector(`[data-show=${kind}]`).setAttribute('aria-pressed', false); map.refresh(); keyed(); toast('The official sea chart needs an internet connection. Showing the app\'s own map.');
  });
  // waits for a click on the map
  function aim(t, f) { shut(); toast(t); clearTimeout(toast.t); document.body.classList.add('aiming'); map.arm(q => { document.body.classList.remove('aiming'); hush(); f(q); }); $('chart').scrollIntoView({ block: 'nearest' }); }
  const noAim = () => { if (map.armed) { map.arm(null); document.body.classList.remove('aiming'); hush(); } };

  /* ---------- a click on the map: what can be done there ---------- */
  const shut = () => { $('menu').hidden = true; map.beam(null); };
  function openAt(x, y) { const m = $('menu'), c = $('chart').getBoundingClientRect(); m.hidden = false; const w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.max(8, Math.min(c.width - w - 8, x + 14)) + 'px'; m.style.top = Math.max(8, Math.min(c.height - h - 8, y + 14 + h > c.height ? y - h - 14 : y + 14)) + 'px'; }
  // a light or another mark: what it is, what it does, and how it looks from the boat at the hour on the timeline
  function aboutMark(m) {
    const [what, tells] = LIGHTS.mark(m), lit = m.light && LIGHTS.lit(m) ? [m.light, ...(m.more || [])] : [], r = shown(), out = [`<h2>${html(m.name || what)}</h2><p>${html([m.name ? what + '.' : '', tells].filter(Boolean).join(' ') || ' ')}</p>`];
    for (const l of lit) { const f = Math.max(0, ...l.far); out.push(`<p class="light"><b>${html(LIGHTS.text(l))}</b>${html([LIGHTS.words(l), l.h ? `${Math.round(l.h)} m above the sea` : '', f ? `seen up to ${Math.round(f) || 1} nautical miles away` : ''].filter(Boolean).join(', '))}.${l.cut.length > 1 ? ` The map shows from where you see it ${LIGHTS.colours(l).replace(' and ', ' or ')}.` : LIGHTS.unsure(l) ? ' The list does not say from where each colour is seen.' : ''}</p>`); }
    if (m.light && m.light.racon) out.push(`<p>Racon${m.light.racon === '?' ? '' : ` ${m.light.racon}`}: it also answers on the radar.</p>`);
    if (lit.length && r && S.time >= S.t0 - 1e-6 && S.time <= r.arrive + 1e-6) { const b = map.at(r, S.time), [la, lo] = R.plane.toLL(b.x, b.y), k = Math.cos(la * Math.PI / 180), nm = PLANE.apart(la, lo, m.lat, m.lon) / 1852, l = m.light, c = LIGHTS.seen(l, Math.atan2((((m.lon - lo + 540) % 360) - 180) * k, m.lat - la) * 180 / Math.PI), far = c ? Math.min(LIGHTS.range(l, c), LIGHTS.horizon(l.h || 4, 2.5)) : 0; if (nm < 30) out.push(`<p>From your boat at ${hhmm(S.time)}: ${nm.toFixed(1)} nm away, ${!c ? 'and it does not shine that way' : nm > far ? 'too far to see its light' : `and it looks <b>${LIGHTS.tone(l, c)}</b>${dark.some(([a, b]) => S.time >= a && S.time <= b) ? '' : ' when it is dark'}`}.</p>`); }
    return out.join('');
  }
  map.on('tap', q => {
    const m = $('menu'), e = q.port ? place(q.port) : pointAt(q), t = known([q.lat, q.lon]); map.beam(q.mark && q.mark.light && LIGHTS.lit(q.mark) ? q.mark : null); m.innerHTML = `${q.mark ? aboutMark(q.mark) : `<h2>${html(q.port ? e.name : e.name === MINE ? GEO.text(q.lat, q.lon) : `Near ${e.name}`)}</h2><p>${html(q.port ? [q.port.also, KINDS[q.port.kind] ? big(KINDS[q.port.kind]) : '', world.land(q.port.cc)].filter(Boolean).join(', ') : t ? big(t) : ' ')}</p>`}<div class="pair"><button type="button" data-do="0">Start here</button><button type="button" data-do="1">Finish here</button></div>${S.mode === 'nights' ? '' : '<div class="pair one"><button type="button" data-do="via"><i class="point"></i>Sail by here</button></div>'}<p class="what">Draw a circle here</p><div class="trio">${Object.entries(ZONE).map(([k, w]) => `<button type="button" data-do="${k}"><i class="${k}"></i>${w}</button>`).join('')}</div>`;
    m.onclick = z => { const b = z.target.closest('[data-do]'); if (!b) return; shut(); const k = b.dataset.do; if (k === '0' || k === '1') { setEnd(+k, e); S.refit = !!S.mode; again(); } else if (k === 'via') addStop(q); else addZone(k, q); }; openAt(q.x, q.y);
  });
  map.on('down', shut); map.on('view', shut);
  // the line of a route: pulled, or clicked for what can be done between two points
  map.on('pull', (on, q) => addStop(q, on));
  map.on('line', (on, q) => {
    const r = S.routes[on.i] || S.first; if (!r) return; const own = r.own, k = own ? on.leg : 0, leg = own ? own.legs[k] : r, m = $('menu'), now = own ? S.mine.rules[k] : 'auto'; if (r.legs || own && own.legs.length !== S.mine.rules.length) return;
    m.innerHTML = `<h2>${html(big(own ? spotName(k - 1) : endName(0)))} to ${html(own ? spotName(k) : endName(1))}</h2><p>${dur(leg.hours)}, ${leg.nm.toFixed(leg.nm < 10 ? 1 : 0)} nautical miles${boat.ship() ? '' : leg.engine > 0.02 ? `, engine on for ${dur(leg.engine)}` : ', no engine'}.</p><div class="trio sailing" role="group" aria-label="Sail or engine on this stretch">${RULES.map(v => `<button type="button" data-do="${v}" aria-pressed="${v === now}">${RULE[v]}</button>`).join('')}</div><div class="pair one"><button type="button" data-do="add"><i class="point"></i>Add a point here</button></div>`;
    m.onclick = z => { const b = z.target.closest('[data-do]'), v = b && b.dataset.do; if (!b) return; shut(); if (v === 'add') addStop(q, on); else if (v !== now) change(s => { if (!own) { s.stops = []; s.rules = [v]; s.way = lineOf(r); s.base = r.hours; s.straight = false; } else { s.rules[k] = v; if (!s.stops.length && v === 'auto') s.way = null; } }, ''); }; openAt(q.x, q.y);
  });
  map.on('draw', (what, q) => { if (!pen) return; if (what === 'done') drawn(); else if (what === 'back') penBack(); else { const e = q.port ? place(q.port) : { ...q, name: MINE }; pen.stops.push({ lat: e.lat, lon: e.lon, name: e.name === MINE ? '' : e.name, stay: 0, ...(e.name === MINE ? {} : { port: true }) }); penned(); } });
  map.on('stop', (k, how, q) => {
    if (pen) { if (how === 'done' && pen.stops[k]) { const e = q.port ? place(q.port) : { ...q, name: MINE }; pen.stops[k] = { lat: e.lat, lon: e.lon, name: e.name === MINE ? '' : e.name, stay: 0, ...(e.name === MINE ? {} : { port: true }) }; } penned(); return; }
    const z = S.mine.stops[k]; if (!z) return; if (how === 'done') { const e = pointAt(q); change(m => { const s = m.stops[k], auto = POINT.test(s.name) || s.port; Object.assign(s, { lat: e.lat, lon: e.lon }); if (e.name !== MINE) { s.name = e.name; s.port = true; } else if (auto) { s.name = ''; delete s.port; } }, 'Point moved.'); return; }
    const m = $('menu'), r = S.routes.find(g => g.own), at = r && r.own.stops[k]; m.innerHTML = `<h2>${html(z.name)}</h2><p>${at ? `You pass it ${when(at.t)}. ` : ''}Drag it on the map to move it.</p><label class="entry">Name <input type="text" maxlength="40" value="${html(z.name)}"></label><label class="entry">Stay <span><input type="number" min="0" max="72" step="0.5" value="${z.stay || 0}"> hours</span></label><div class="pair one"><button type="button" data-do="drop">Remove the point</button></div>`;
    m.onclick = e => { if (e.target.closest('[data-do=drop]')) { shut(); dropStop(k); } }; m.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.target.blur(); shut(); } };
    const [name, stay] = m.querySelectorAll('input'); name.onchange = () => { rename(k, name.value); m.querySelector('h2').textContent = z.name; }; stay.onchange = () => { const v = Math.max(0, Math.min(72, parseFloat(stay.value) || 0)); stay.value = v; change(s => { s.stops[k].stay = v; }, ''); }; openAt(q.x, q.y);
  });
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && (pen || S.past.length)) { e.preventDefault(); if (pen) penBack(); else undo(); } });

  /* ---------- the person's own circles ---------- */
  const ZONE = { motor: 'Engine on', engine: 'Engine off', out: 'Keep out' }, ZONED = { motor: 'The engine is on in this circle.', engine: 'The boat only sails in this circle.', out: 'No route goes into this circle.' }, NICE = [0.1, 0.2, 0.3, 0.5, 1, 2, 3, 5, 10, 20, 30, 50, 100, 200], miles = z => { const n = z.r / 1852; return +(n < 1 ? n.toFixed(2) : n < 20 ? n.toFixed(1) : n.toFixed(0)); };
  const keepZones = () => store.set('zones', S.zones.map(({ kind, lat, lon, r }) => ({ kind, lat, lon, r })));
  function addZone(kind, q) { const want = 58 / map.metre(q.lat) / 1852, r = NICE.reduce((a, n) => Math.abs(Math.log(n / want)) < Math.abs(Math.log(a / want)) ? n : a) * 1852, z = { kind, lat: q.lat, lon: q.lon, r }; S.zones.push(z); map.setZones(S.zones, z); keepZones(); listZones(); again(); toast('Drag the handle on its edge to change the size, or the middle to move it.'); }
  function listZones() {
    $('zones').innerHTML = S.zones.map((z, i) => `<li data-i="${i}" class="${z.kind}"><button type="button" class="find" title="Show it on the map" aria-label="Show circle ${i + 1} on the map"><i class="${z.kind}"></i></button><select aria-label="What circle ${i + 1} is for">${Object.entries(ZONE).map(([k, t]) => `<option value="${k}"${k === z.kind ? ' selected' : ''}>${t}</option>`).join('')}</select><span><input type="number" min="0.03" max="999" step="any" value="${miles(z)}" aria-label="Radius in nautical miles"> nm</span><button type="button" class="drop">Remove</button></li>`).join(''); $('noZones').hidden = S.zones.length > 0;
  }
  $('zones').addEventListener('change', e => { const l = e.target.closest('li'), z = l && S.zones[+l.dataset.i]; if (!z) return; if (e.target.tagName === 'SELECT') z.kind = e.target.value; else { const v = parseFloat(e.target.value); if (v > 0) z.r = Math.max(50, Math.min(999, v) * 1852); } map.setZones(S.zones, z); keepZones(); listZones(); again(); });
  $('zones').addEventListener('click', e => { const l = e.target.closest('li'), z = l && S.zones[+l.dataset.i]; if (!z) return; if (e.target.closest('.drop')) { S.zones.splice(+l.dataset.i, 1); map.setZones(S.zones); keepZones(); listZones(); again(); } else if (e.target.closest('.find')) { const d = z.r / 111195 * 2.2, c = Math.max(0.1, Math.cos(z.lat * Math.PI / 180)); map.pick(z); map.fit([[z.lat - d, z.lon - d / c], [z.lat + d, z.lon + d / c]], 20); } });
  for (const b of document.querySelectorAll('[data-add]')) b.onclick = () => aim(`Click on the map where the middle of the circle is (${ZONE[b.dataset.add].toLowerCase()}).`, q => addZone(b.dataset.add, q));
  map.on('zone', (z, how, p) => {
    if (how === 'drag') { const l = $('zones').children[S.zones.indexOf(z)]; if (l) l.querySelector('input').value = miles(z); return; } if (how === 'done') { keepZones(); listZones(); again(); return; }
    [...$('zones').children].forEach((l, i) => l.classList.toggle('on', S.zones[i] === z)); if (!z || !p) { shut(); return; }
    const m = $('menu'); m.innerHTML = `<h2>${ZONE[z.kind]}</h2><p>${ZONED[z.kind]} Radius ${miles(z)} nautical miles.</p><div class="trio" role="group" aria-label="What the circle is for">${Object.entries(ZONE).map(([k, t]) => `<button type="button" data-do="${k}" aria-pressed="${k === z.kind}"><i class="${k}"></i>${t}</button>`).join('')}</div><div class="pair one"><button type="button" data-do="drop">Remove the circle</button></div>`;
    m.onclick = e => { const b = e.target.closest('[data-do]'); if (!b) return; shut(); if (b.dataset.do === 'drop') { S.zones.splice(S.zones.indexOf(z), 1); map.setZones(S.zones); } else { if (z.kind === b.dataset.do) return; z.kind = b.dataset.do; map.setZones(S.zones, z); } keepZones(); listZones(); again(); }; openAt(...p);
  });

  for (const b of document.querySelectorAll('[data-show]')) b.onclick = () => { const k = b.dataset.show; map.show[k] = !map.show[k]; b.setAttribute('aria-pressed', map.show[k]); map.refresh(); keyed(); };
  // one kind of weather at a time. A second click takes the colours away
  const layered = document.querySelectorAll('[data-layer]'), keyed = () => { const k = map.show.official ? null : map.show.layer; $('key').hidden = !k; if (k) $('key').innerHTML = SKY.key(k, limitOf(k)); };
  function layer(k) { map.layer(k); store.set('layer', k); for (const b of layered) b.setAttribute('aria-pressed', b.dataset.layer === k); keyed(); }
  for (const b of layered) b.onclick = () => layer(map.show.layer === b.dataset.layer ? null : b.dataset.layer); layer(store.get('layer', 'wind'));
  const phone = () => innerWidth <= 860, top = () => $('tools').offsetHeight + (pen ? 66 : 16);
  // in a narrow window the panel with the boat lies over the map: then the trip gets the room beside it, if there is enough
  const beside = () => { const c = document.body.classList; return !phone() && innerWidth <= 1240 && !c.contains('wide') && !c.contains('noboat') && $('chart').clientWidth > 336 + 240 ? 336 : 0; };
  function trip() {
    const p = map.area, all = S.ends.map(e => [e.lat, e.lon]), go = low => map.fit(p.length ? p : all, phone() ? 26 : 54, [top(), beside(), low, 0]); go(phone() ? pen ? 30 : 88 : 40);
    if (phone() || $('key').hidden) return; const k = $('key').getBoundingClientRect(), c = $('chart').getBoundingClientRect(); if (all.some(q => { const [x, y] = map.spot(...q); return x > k.left - c.left - 100 && y > k.top - c.top - 18; })) go(112);      // no port under the key to the colours
  }
  $('in').onclick = () => map.zoom(1.5); $('out').onclick = () => map.zoom(1 / 1.5); $('fit').onclick = trip; $('all').onclick = map.whole;
  const panels = () => { const w = document.body.classList.contains('wide'), b = document.body.classList.contains('noboat'); $('wide').setAttribute('aria-pressed', w); $('wide').lastElementChild.textContent = w ? 'Show the panels' : 'Only the map'; $('boatOn').setAttribute('aria-pressed', !w && !b); $('boatOn').hidden = w; strip(); };
  $('wide').onclick = () => { document.body.classList.toggle('wide'); panels(); };
  $('boatOn').onclick = () => { document.body.classList.toggle('noboat'); store.set('noboat', document.body.classList.contains('noboat')); panels(); };
  document.body.classList.toggle('noboat', store.get('noboat', innerWidth < 1400)); panels(); addEventListener('keydown', e => { if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return; if (pen) { if (pen.stops.length) penBack(); else stopPen(); } else if (map.armed) noAim(); else if (!$('menu').hidden) shut(); else if (document.body.classList.contains('wide')) $('wide').click(); });
  const row = e => e.target.closest('tbody[data-i]');
  $('list').addEventListener('click', e => { const r = row(e); if (r) pick(+r.dataset.i); }); $('list').addEventListener('keydown', e => { const r = row(e); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(+r.dataset.i); } }); $('list').addEventListener('pointerover', e => { const r = row(e); map.hover(r ? +r.dataset.i : -1); }); $('list').addEventListener('pointerleave', () => map.hover(-1));

  /* ---------- add-ons ----------
   * Programs in the folder "addons" may read the trip that is on the screen: PLANNER.trip(). They are told when the routes change: PLANNER.onRoutes(there => ...).
   * They change nothing in here, and the planner works just as well without them. addons/sim3d/README.md says what a trip holds. */
  // the ports on the chart of the trip
  function harboursOn(c) { const W = c.w * c.cell, H = c.h * c.cell, rim = [[0, 0], [W, 0], [0, H], [W, H], [W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]].map(([x, y]) => R.plane.toLL(x, y)), mid = R.plane.toLL(W / 2, H / 2)[1], lon = rim.map(p => mid + ((p[1] - mid + 540) % 360) - 180); return world.inBox(Math.min(...rim.map(p => p[0])), Math.min(...lon), Math.max(...rim.map(p => p[0])), Math.max(...lon)).slice(0, 900).map(p => { const [x, y] = R.plane.toXY(p.lat, p.lon); return { x, y, rank: p.rank }; }).filter(p => p.x > 0 && p.y > 0 && p.x < W && p.y < H); }
  window.PLANNER = {
    onRoutes(f) { addons.push(f); f(S.routes.length > 0); },
    // lights, buoys and marks around the routes of a trip. A promise, because some of them may still have to come from the internet
    marks: trip => marks.around(R.plane, trip.routes.map(r => r.points)).catch(e => { console.info('No sea marks: ' + e.message); return []; }),
    trip() {
      const r = S.routes[S.sel]; if (!r) return null; const b = boat.params(), c = R.chart, wx = src.wx, one = q => ({ title: q.name || (q.via || []).slice(0, 3).join(', ') || 'The planned route', points: q.points, modes: q.modes, hours: q.hours, nm: q.nm, tacks: q.tacks, gybes: q.gybes, color: q.color, own: !!q.own, oil: q.oil ? q.oil.spans.map(z => ({ to: z.to + z.after, kind: z.kind })) : null, sailOnly: !!q.own && S.mine.rules.includes('sail') }), names = S.names.map((n, i) => n === MINE ? i ? 'the finish' : 'the start' : n);
      // a plan with nights in harbour: only the leg that the time on the timeline lies in
      let k = -1; if (r.legs) { k = r.legs.findIndex(q => S.time <= q.arrive); if (k < 0) k = r.legs.length - 1; } const leg = k < 0 ? null : r.legs[k];
      return { from: leg && k ? r.stays[k - 1].name : names[0], to: leg && k < r.stays.length ? r.stays[k].name : names[1], start: src.start, t0: leg ? leg.arrive - leg.hours : r.log[0][0], zone: R.zone, plane: R.plane.spec, world: !R.home, sample: src.kind === 'archive',
        chart: { w: c.w, h: c.h, cell: c.cell, depth: R.depth, world: !!c.world }, weather: { wind: wx.wind, current: $('tide').checked ? wx.current : wx.still, gust: wx.gust, wave: wx.wave },
        boat: { name: boat.name(), length: +$('length').value, mast: b.mast, draft: b.draft, engine: b.engine, least: b.least, tack: b.tack, reef1: b.reef1, reef2: b.reef2, percent: b.percent, polar: b.polar, kind: boat.kind(), ship: b.ship && { ...b.ship, name: SHIPS.TYPES[b.ship.type].name } }, routes: leg ? [{ ...one(leg), color: r.color }] : S.routes.map(one), selected: leg ? 0 : S.sel, quiet: circles().filter(z => z.kind === 'engine').map(z => ({ x: z.x, y: z.y, r: z.r })), towns: harboursOn(c) };
    }
  };

  /* ---------- controls ---------- */
  let wait; const again = () => { clearTimeout(wait); if (pen) { pen.late = true; pen.ends = null; map.setEnds(S.ends, S.names); penned(); return; } if (!S.mode) { S.refit = false; strip(); setTime(S.time); trip(); return; } wait = setTimeout(() => begin(S.mode), 350); };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { S.at = null; S.refit = true; startWord(); begin(b.dataset.mode); };
  $('swap').onclick = () => { const [a, b] = S.ends, m = S.mine; S.ends = [b, a]; S.names = [b.name, a.name]; m.stops.reverse(); m.rules.reverse(); if (m.way) m.way.reverse(); const way = m.way; S.past = S.past.map(t => { const z = JSON.parse(t); z.stops.reverse(); z.rules.reverse(); if (z.way) z.way.reverse(); return JSON.stringify(z); }); setEnd(0, b); setEnd(1, a); m.way = way; settleQuietly(); again(); };
  for (const k of ['count', 'apart']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); if (S.mode === 'nights') return again(); if (S.mode === 'best' && S.best < 0) return; clearTimeout(wait); wait = setTimeout(() => plan(S.t0), 200); };
  for (const k of ['limit', 'gust', 'wave']) $(k).onchange = () => { $(k).value = val(k); store.set(limitKey(k), val(k)); keyed(); again(); }; $('zigzag').onchange = () => { $('zigzag').value = val('zigzag'); store.set('zigzag', val('zigzag')); again(); };
  for (const k of ['longest', 'night']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); again(); };
  $('tide').onchange = () => { store.set('tide', $('tide').checked); again(); };
  new ResizeObserver(() => { strip(); drawDay(); }).observe($('tracks'));

  /* ---------- where the data comes from ---------- */
  function about() {
    const est = [src.gustKind === 'met' ? '' : 'gusts', src.waveKind === 'met' ? '' : 'waves'].filter(Boolean).join(' and '), old = src.kind !== 'archive' ? Math.round((Date.now() - Date.parse(src.fetched)) / 36e5) : 0, stale = old > (src.kind === 'world' ? 30 : 9), got = Date.parse(src.fetched) ? `${F.t.format(new Date(src.fetched))}, ${F.full.format(new Date(src.fetched))}` : '', zone = zoneName(R.zone || Intl.DateTimeFormat().resolvedOptions().timeZone);
    $('source').innerHTML = (R.home && far() ? '<p>This trip leaves the detailed chart, the frame between Bergen and Haugesund. It uses the forecast of ECMWF for the whole world, ten days ahead.</p>'
      : src.kind === 'world'
      ? `<p${stale ? ' class="old"' : ''}>${stale ? `<b>This forecast is ${old} hours old.</b> ` : ''}Wind, gusts, waves${src.streamsToo ? ' and sea currents (without the tide)' : ''}: © ECMWF, the forecast for the whole world, a point every 28 km and every 3 hours, from ${when(0)} to ${F.full.format(at(src.hours))}. ${got ? `Fetched ${got}. ` : ''}Near land and in fjords the real wind can be quite different.</p><p>Times on this trip are the local time in ${html(zone)}.</p>`
      : src.kind === 'live'
      ? `<p${stale ? ' class="old"' : ''}>${stale ? `<b>This forecast is ${old} hours old.</b> ` : ''}${src.fine ? 'Wind every kilometre, current with tide every 800 m' : 'Wind and current with tide, the simpler forecast'}: MET Norway, from ${when(0)} to ${when(src.hours - 1)}. ${got ? `Downloaded ${got}. ` : ''}${est ? `The ${est} are estimated. ` : ''}${web ? stale ? 'This page should get a new one about every three hours. Something may have stopped it.' : 'This page gets a new forecast about every three hours. Reload it to see the newest.' : 'Close the app and run Start.bat again for a newer forecast.'}</p>`
      : `<p class="old"><b>Sample forecast.</b> This is MET Norway's real wind and current for 16 to 18 November 2015. The gusts and waves are estimated. ${trouble ? 'Today\'s forecast could not be used: ' + html(trouble) : web ? 'Today\'s forecast has not reached this page yet. Reload it in a while.' : 'Run Start.bat while online to get today\'s forecast.'}</p>`)
      + (far() ? '' : src.tide.length ? '<p>High and low water in Bergen: Kartverket. The stream in the narrow sounds follows the pilot book, Den norske los.</p>' : '<p class="old">No tide table was found, so the stream in the narrow sounds is only as good as the forecast.</p>') + '<p id="margin"></p>';
    margin(); $('tideText').textContent = R.home ? 'Use in the calculation' : 'Use the sea current (no tide)';
  }

  await world.ready; if (window.PORTS) await world.readPorts(window.PORTS);
  { const old = store.get('trip', null), good = e => e && typeof e.name === 'string' && Number.isFinite(e.lat + e.lon), own = n => homes.find(h => h.name === n); setEnd(0, old && good(old[0]) ? old[0] : own(P.from)); setEnd(1, old && good(old[1]) ? old[1] : own(P.to)); }
  hire(); map.setRegion(HOME); map.setEnds(S.ends, S.names); map.setZones(S.zones); map.setStops(S.mine.stops); listZones(); listWay(); about(); S.time = nowH(); strip(); setTime(S.time); await document.fonts.load('700 14px "Schibsted Grotesk"').catch(() => {}); trip(); map.refresh();
  $('loading').remove(); firstWords();
  { const fresh = () => { map.refresh(); if (!S.routes.length) { strip(); setTime(S.time); } }; let soon = 0; world.onWeather(() => { if (!soon) soon = setTimeout(() => { soon = 0; fresh(); }, 60); }); strip(); world.overview().then(fresh); } await ready;
  window.ROUTE_APP = { S, team, world, HOME, get R() { return R; }, get src() { return src; }, get many() { return many; }, map, setTime, setEnd, pointAt, begin, boat, trip };                  // for the tests
})().catch(err => { const l = document.getElementById('loading'); if (l) l.innerHTML = '<p>The app could not start: ' + String(err.message).replace(/</g, '&lt;') + (location.protocol === 'file:' ? '<br>Use Microsoft Edge or Chrome, and unzip the whole folder first.</p>' : '<br>Reload the page. If that does not help, update your browser or try Chrome or Edge.</p>'); else console.error(err); });
