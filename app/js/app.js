/* Ties the page together: trip choices, background workers, results.
 *
 * A trip is worked out in a region (R): the detailed chart between Bergen and Haugesund (HOME), or water anywhere else in the world, made for the trip by js/region.js.
 * Everything about a region follows it: the flat map in metres (plane), depths, forecast (src), other versions of it (many), dark hours, clock.
 * Times are hours since the forecast of the region began. */
(async function () {
  'use strict';
  const $ = id => document.getElementById(id), P = window.PLACES, E = makeEngine(), touch = matchMedia('(pointer: coarse)').matches;      // phones and tablets have less memory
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
  function region(ends, tell) {
    if (!drawer) {
      const file = URL.createObjectURL(new Blob([`(() => { const PLANE = (${makePlane})((${geoCode})()), E = (${makeEngine})(); (${regionMain})(PLANE, (${makeLand})(PLANE), E); })()`], { type: 'text/javascript' })); drawer = new Worker(file);
      drawer.onmessage = e => { const d = e.data, z = drawing.get(d.id); if (!z) return; if (d.tell) { z.tell(d.tell, d.f); return; } drawing.delete(d.id); if (d.error) z.no(new Error(d.error)); else z.ok(d); }; drawer.onerror = e => { for (const z of drawing.values()) z.no(new Error(e.message)); drawing.clear(); drawer = null; };
      drawer.postMessage({ cmd: 'init', base: world.base, index: bytes(window.WORLD.index), coast: bytes(window.WORLD.coast), doors: window.WORLD.doors, home: { spec: homePlane.spec, chart: { w: C.w, h: C.h, cell: C.cell }, depth: homeDepth } });
    }
    return new Promise((ok, no) => { const id = ++tasks; drawing.set(id, { ok, no, tell }); drawer.postMessage({ cmd: 'region', id, ends, most: touch ? 9e6 : 19.5e6 }); });
  }
  /* The region for a trip: the detailed chart when both ends lie on it, otherwise one made for the trip. */
  async function regionFor(a, b, tell) {
    if (inside(a) && inside(b)) return HOME; const key = [a, b].map(e => e.lat.toFixed(4) + ',' + e.lon.toFixed(4)).sort().join(' '), known = made.find(z => z.key === key && Date.now() - z.born < 36e5); if (known) return known;
    const d = await region([[a.lat, a.lon], [b.lat, b.lon]], tell), plane = PLANE.make(d.spec), w = d.weather, wx = E.makeWeather(w.wind, w.current, w.gust, w.wave), X = d.w * d.cell, Y = d.h * d.cell, mid = plane.toLL(X / 2, Y / 2), near = [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]].some(([u, v]) => { const [x, y] = plane.toXY(...homePlane.toLL(u * C.w * C.cell, v * C.h * C.cell)); return x > 0 && y > 0 && x < X && y < Y; });
    const N = { key, born: Date.now(), plane, chart: { w: d.w, h: d.h, cell: d.cell, islands: d.islands, lines: d.lines, world: true }, depth: d.depth, metres: d.metres, way: d.way, zone: a.zone || (world.nearest(a.lat, a.lon, 4e5) || { port: { zone: '' } }).port.zone || '', dark: SUN.dark(w.start, 0, w.hours + 30, ...mid),
      many: { ...madeUp(), nx: 2, ny: 2 }, places: near ? { ...passage(q => plane.toXY(...homePlane.toLL(...xy(q)))), sounds: [] } : { airGap: P.airGap, fairways: [], bridges: [], passages: [], sounds: [] },
      src: { kind: 'world', start: w.start, hours: w.hours, tide: [], streams: [], gustKind: 'met', waveKind: 'met', wx, fetched: w.made, run: w.run, streamsToo: w.streams } };
    made.unshift(N); if (made.length > (touch ? 1 : 2)) made.pop(); return N;
  }
  // from here on everything is about this region
  function enter(N) {
    if (N === R && team.length) return; R = N; src = N.src; many = N.many; dark = N.dark; F = words(N.zone); for (const m of team) m.w.terminate(); team.length = 0; queue = []; turnsLeft = []; asked.clear(); S.routes = []; S.results = []; S.best = -1; hire(); map.setRegion(N); about();
  }

  /* ---------- clock and words ---------- */
  // the clock of the place where the trip starts
  const words = zone => { const fmt = o => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone || undefined, hourCycle: 'h23', ...o }); } catch { return new Intl.DateTimeFormat('en-GB', { hourCycle: 'h23', ...o }); } }; return { t: fmt({ hour: '2-digit', minute: '2-digit' }), d: fmt({ weekday: 'short', day: 'numeric' }), w: fmt({ weekday: 'short' }), full: fmt({ weekday: 'short', day: 'numeric', month: 'short' }), year: fmt({ day: 'numeric', month: 'long', year: 'numeric' }) }; };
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
  const S = { mode: null, t0: 0, starts: [], results: [], best: -1, worst: -1, safe: -1, routes: [], sel: 0, time: 0, t1: 1, tick: 0, job: 0, scanJob: 0, planJob: 0, sureJob: 0, regionJob: 0, later: 0, refit: true, ends: [null, null], names: ['', ''], zones: store.get('zones', []).filter(z => z && z.r > 0 && Number.isFinite(z.lat + z.lon)) };
  for (const k of ['count', 'apart', 'limit', 'gust', 'wave', 'zigzag', 'longest', 'night']) $(k).value = store.get(k, $(k).value);
  $('tide').checked = store.get('tide', true);
  const boat = makeBoat({ E, store, changed: () => { margin(); again(); } });
  // out in the world, where the app knows only the coast? On the start screen that depends on the two ports
  const far = () => { const [a, b] = S.ends; return !R.home || document.body.classList.contains('first') && !!a && !!b && !(inside(a) && inside(b)); };
  function margin() { const b = boat.params(); if (far()) { $('margin').textContent = `Routes keep about ${b.room > 150 ? b.room : 150} m from land where there is room. Outside the chart between Bergen and Haugesund the app knows no depths, rocks, bridges or local rules. Planning aid only: check the official chart and notices before you sail.`; return; } $('margin').textContent = `Routes keep ${b.room > 150 ? `${b.room} m from water charted under ${b.draft > 4 ? 10 : 5} m where there is room, about 150 m where there is less` : `about 150 m from water charted under ${b.draft > 4 ? 10 : 5} m`}, and 40 m in the main fairways. Other boats and local rules are not included. Planning aid only: check the official chart and notices before you sail.`; }
  const val = k => { const e = $(k), v = parseFloat(e.value); return Math.max(+e.min, Math.min(+e.max, Number.isFinite(v) ? v : +e.defaultValue)); };
  const here = e => R.plane.toXY(e.lat, e.lon);                          // a place on the flat map of the region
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
  function setEnd(i, q) { S.ends[i] = q; S.names[i] = q.name; fields[i].show(); S.refit = true; store.set('trip', S.ends); if (q.name !== MINE) store.set('recent', [q, ...store.get('recent', []).filter(r => r.name !== q.name || Math.abs(r.lat - q.lat) > 0.05)].slice(0, 8)); if (S.ends[0] && S.ends[1]) { firstWords(); if (map) map.setEnds(S.ends, S.names); } }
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

  /* ---------- background workers ---------- */
  let queue = [], turnsLeft = [];
  const code = URL.createObjectURL(new Blob([`(${workerMain})((${makeEngine})())`], { type: 'text/javascript' })), team = [];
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
    if (d.cmd === 'routes') { if (d.job === S.job) gotRoutes(d); next(m); return; }
    if (d.id) { m.busy = false; const f = asked.get(d.id); asked.delete(d.id); if (f) f(d); next(m); return; }
    if (d.cmd === 'scan') { m.busy = false; if (d.job === S.scanJob) gotStart(d.i, d.r); next(m); return; }
    if (d.cmd === 'version') { m.busy = false; if (d.job === S.sureJob) gotVersion(d.m, d.r); next(m); return; }
    if (d.cmd === 'error') { m.busy = false; if (d.job === S.job || d.job === S.scanJob) fail(d.text); next(m); }
  }
  const asked = new Map(); let ticket = 0; const question = q => new Promise(ok => { const id = ++ticket; asked.set(id, ok); queue.push({ ...q, id }); });      // a question to any worker that is free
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
    team[0].w.postMessage({ cmd: 'routes', job: S.job, p: params(t0) });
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
    r.dark = (r.legs || [r]).reduce((h, q) => h + SUN.share(dark, q.arrive - q.hours, q.arrive), 0);
    r.next = [...r.turns, ...r.power.flatMap(q => [[q.on, 'engine on'], [q.off, 'engine off']]), ...r.trims.map(z => [z.t, z.next]), ...(r.stays || []).map(z => [z.from, 'harbour'])].sort((a, b) => a[0] - b[0]);
  }
  const amount = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, count = r => [r.tacks ? amount(r.tacks, 'tack') : '', r.gybes ? amount(r.gybes, 'gybe') : ''].filter(Boolean).join(' and ');
  function empty(ends) { S.routes = []; $('strip').classList.add('idle'); map.setRoutes([], ends); for (const b of [...$('list').tBodies]) b.remove(); $('detail').innerHTML = ''; boat.live(null); $('few').hidden = true; }
  // the best route alone, on the map only, while the others are still being worked out
  function glimpse(d) {
    const r = d.route; empty(d.ends); r.color = COLORS[0]; r.tags = []; turns(r); map.setTime(S.time = S.t0 + r.hours * 0.45); map.setRoutes([r], d.ends); if (S.refit || !map.fine(map.area)) trip(); $('few').hidden = false; $('few').textContent = `The best route is on the map: ${dur(r.hours)}. Looking for others.`;
  }
  function gotRoutes(d) {
    $('bar').hidden = true; $('list').style.opacity = 1; const rs = d.routes;
    // without the engine the stream in a narrow sound can be too strong: then the first hour that works
    if (!rs.length && (!boat.params().engine || circles().some(z => z.kind === 'engine')) && S.later < 8 && S.t0 < src.hours - 14) { S.later++; $('whenText').textContent = `At ${hhmm(S.t0)} the stream is too strong to sail against. Trying an hour later.`; plan(Math.floor(S.t0 + 1e-6) + 1); return; }
    if (S.later && rs.length) $('whenText').textContent = `Starts at ${when(S.t0)}. Before that the stream in a narrow sound is too strong to sail against, or the boat cannot get through an engine-off circle under sail.`.replace(circles().some(z => z.kind === 'engine') ? '' : ', or the boat cannot get through an engine-off circle under sail', '');
    if (!rs.length) { empty(d.ends); fail(S.zones.length && circles().length ? 'No way through was found. One of your circles may be in the way: make it smaller, move it, or try another hour.' : boat.params().engine ? 'No way through was found. Move the start or finish to open water, or lower the mast height if a bridge is in the way.' : 'No way through was found under sail at this hour. The stream in a narrow sound may be too strong: try another hour, or give the boat an engine speed.'); return; }
    const common = rs.length > 1 ? rs[0].via.filter(v => rs.every(r => r.via.includes(v))) : [], used = new Map();
    rs.forEach((r, i) => { r.color = COLORS[i]; const n = r.via.filter(v => !common.includes(v)); r.name = n.length ? join(n) : r.via.length ? join(r.via) : 'Direct'; const k = used.get(r.name) || 0; used.set(r.name, k + 1); if (k) r.name += k > 1 ? ', third variant' : ', further out'; });
    $('strip').classList.remove('idle'); S.routes = rs; S.sel = 0; S.t0 = rs[0].log[0][0]; S.t1 = Math.max(...rs.map(r => r.arrive)); S.time = Math.min(S.t1, S.t0 + rs[0].hours * 0.45); for (const r of rs) turns(r); { const beat = rs[0].log.filter(p => p[11] < 2 && p[6] < 60); if (beat.length > 8) S.time = beat.reduce((a, p) => Math.abs(p[0] - S.time) < Math.abs(a[0] - S.time) ? p : a)[0] + 0.02; }      // into the wind: show the boat while it tacks
    rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; });
    if (!R.home) sideNames(rs); map.setRoutes(rs, d.ends); if (S.refit || !map.fine(map.area)) { S.refit = false; trip(); }
    R.moved = d.ends.map((q, k) => PLANE.apart(...R.plane.toLL(...q), S.ends[k].lat, S.ends[k].lon) / 1852); const n = Math.round(val('count')); $('few').hidden = rs.length >= n; $('few').textContent = `${rs.length > 1 ? `Only ${rs.length} routes are` : 'No other route is'} at least ${val('apart')} % different without being much slower or windier. Lower the percentage to see more.`;
    // the close look at one start hour now and then finds something better than the quick one did: then the table says the same as the list
    const i = S.mode === 'best' && S.best >= 0 ? S.starts.indexOf(S.t0) : -1, q = rs[0], old = i >= 0 && S.results[i]; if (old) {
      const f = q.hours / old.hours, z = old.sure; S.results[i] = { ...old, ...Object.fromEntries(['hours', 'cost', 'points', 'strain', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'maxWind', 'maxGust', 'maxWave', 'tacks', 'gybes'].map(k => [k, q[k]])), sure: z && { ...z, low: z.low * f, allow: z.allow * f } };
      if (Math.abs(q.hours - old.hours) > 1 / 120) { verdict(); drawDay(); }
    }
    listRoutes(); pick(0); assess();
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
  function listRoutes() {
    const nightly = !!S.routes[0].legs; $('colTime').textContent = nightly ? 'Under way' : 'Time'; $('colLast').textContent = nightly ? 'In the dark' : R.home ? 'Tide' : 'Current';
    for (const b of [...$('list').tBodies]) b.remove(); $('list').insertAdjacentHTML('beforeend', S.routes.map((r, i) => {
      const tide = Math.round((r.noCurrent - r.hours) * 60), over = r.windyHours > 0.08 || r.gustyHours > 0.08, best = !i && S.routes.length > 1, last = r.legs ? r.dark > 1 / 60 ? brief(r.dark) : 'none' : $('tide').checked ? (tide > 0 ? `saves ${tide} min` : tide < 0 ? `costs ${-tide} min` : 'no change') : 'off';
      return `<tbody data-i="${i}" class="${best ? 'best' : ''}" style="--c:${r.color}"><tr><td rowspan="2"><span class="no">${i + 1}</span></td><td class="t">${dur(r.hours).replace(/(h \d+) min$/, r.hours < 24 ? '$1<span class="min"> min</span>' : '$1').replace(' days ', ' d ')}</td><td>${hhmm(r.arrive)}${!r.legs && F.w.format(at(r.arrive)) === F.w.format(at(S.t0)) ? '' : ` <small>${F.w.format(at(r.arrive))}</small>`}</td><td><span class="${over ? 'over' : ''}">${Math.round(r.maxWind)} kn</span></td><td>${r.tacks + r.gybes}</td><td>${last}</td></tr><tr><td colspan="5">${best ? `<span class="tag">Best ${r.legs ? 'plan' : 'choice'}</span> ` : ''}<span class="name" role="button" tabindex="0">${html(r.legs ? `${r.name}. Leaves ${[r.start, ...r.stays.map(z => z.to)].map(when).join(', ').replace(/, ([^,]*)$/, ' and $1')}` : r.name)}</span></td></tr></tbody>`;
    }).join(''));
  }
  function pick(i) {
    S.sel = i; map.select(i); for (const b of $('list').tBodies) { const on = +b.dataset.i === i; b.classList.toggle('on', on); b.querySelector('.name').setAttribute('aria-pressed', on); }
    const r = S.routes[i], b = S.routes[0], lim = val('limit') || val('gust') || val('wave'), out = []; if (r.legs) { S.t0 = r.start; S.t1 = r.arrive; if (S.time <= S.t0 || S.time >= S.t1) S.time = S.t0 + r.legs[0].hours * 0.6; }
    const windy = q => q.overHours > 0.08 ? `${dur(q.overHours)} above your limits` : 'nothing above your limits', part = (h, k, u) => h > 0.08 ? ` (${dur(h)} above your ${val(k)}${u})` : '';
    const some = h => h > 1 / 60 ? dur(h) : 'nothing', shade = q => q.dark > 1 / 60 ? `${dur(q.dark)} in the dark` : 'daylight all the way';
    if (r.legs) {
      const m = r.hours - b.hours, d = r.dark - b.dark, l = r.arrive - b.arrive, more = (h, a, c) => `${dur(Math.abs(h))} ${h > 0 ? a : c}`;
      out.push(i === 0 ? `<b>Why this one:</b> ${lim ? windy(b) + ', ' : ''}${shade(b)} and ${dur(b.hours)} under way.${S.routes.length > 1 ? ' Weighed together this is the best of the plans.' : ''}` : `<b>Against the best plan:</b> ${[Math.abs(m) < 1 / 60 ? 'as long under way' : more(m, 'longer under way', 'shorter under way'), Math.abs(d) < 1 / 12 ? '' : more(d, 'more in the dark', 'less in the dark'), `arrives ${Math.abs(l) < 1 / 12 ? 'at the same time' : more(l, 'later', 'earlier')}`].filter(Boolean).join(', ')}${lim ? ', with ' + windy(r) : ''}.`);
      const place = k => html(k < 0 ? S.names[0] === 'My point' ? 'the start' : S.names[0] : k < r.stays.length ? r.stays[k].name : S.names[1] === 'My point' ? 'the finish' : S.names[1]);
      out.push(...r.legs.map((q, k) => `<b>${big(when(q.arrive - q.hours)).replace(/^(\S+) (\S+)$/, '$2 $1')} to ${hhmm(q.arrive)}:</b> ${place(k - 1)} to ${place(k)}, ${q.nm.toFixed(0)} nautical miles, wind to ${Math.round(q.maxWind)} kn, ${q.tacks + q.gybes ? count(q) : 'no turns'}.`));
    } else if (S.routes.length > 1) {
      const mins = q => Math.round(q.hours * 60), quick = S.routes.reduce((a, c) => mins(c) < mins(a) ? c : a, b), swings = q => q.tacks + q.gybes;
      if (i === 0) out.push(quick === b ? `<b>Why this one:</b> it is the quickest of the ${S.routes.length}${lim ? ', with ' + windy(b) : ''}.` : `<b>Why this one:</b> route ${S.routes.indexOf(quick) + 1} is ${dur((mins(b) - mins(quick)) / 60)} quicker, but ${quick.overHours > b.overHours + 0.08 ? `has ${windy(quick)}. This one has ${b.overHours > 0.08 ? dur(b.overHours) : 'nothing'}` : lim && quick.strain > b.strain * 1.05 + 0.02 ? 'goes further above your limits' : swings(quick) > swings(b) ? 'has more turns in tight water' : R.home ? 'passes closer to the shallows' : 'passes closer to land'}.`);
      else { const m = (mins(r) - mins(b)) / 60; out.push(`<b>Against the best choice:</b> ${!m ? 'the same time' : dur(Math.abs(m)) + (m > 0 ? ' longer' : ' quicker')}${lim ? ', with ' + windy(r) : ''}.`); }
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
    out.push(`${r.nm.toFixed(0)} nautical miles${n ? ' with ' + count(r) : ', no turns'}, ${r.upwind > 0.05 ? dur(r.upwind) + ' close to the wind' : 'no sailing close to the wind'}.${n && each ? ` ${n === 1 ? 'That turn costs' : r.gybes && r.tacks ? 'The turns cost' : r.tacks ? 'The tacks cost' : 'The gybes cost'} ${n * each < 60 ? n * each + ' s' : dur(n * each / 3600)}${n === 1 ? '' : ' in all'}.` : ''}`);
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
    $('detail').innerHTML = out.map(t => `<p>${t}</p>`).join('') + '<button type="button" id="gpx">Save route as GPX</button>';
    $('gpx').onclick = () => saveGpx(r); strip(); setTime(S.time); sureText();
    const water = k => src.tide.filter(e => e[2] === k && (r.legs || [{ arrive: S.t1, hours: S.t1 - S.t0 }]).some(q => e[0] >= q.arrive - q.hours && e[0] <= q.arrive)).map(e => hhmm(e[0])).join(', '), hi = water(1), lo = water(0); $('windHead').textContent = `Wind, knots (thin line: gusts${r.dark > 1 / 60 ? ', shaded: dark' : ''})`; $('curHead').textContent = 'Current, knots' + (hi ? `  ▲ high water ${hi}` : '') + (lo ? `  ▼ low water ${lo}` : '');
  }
  // when the route goes through a narrow sound, what the stream does there, and when it turns: [hour, text]
  function sound(r, z) {
    const near = r.log.filter(p => TIDE.near(z.line, p[1], p[2])[0] < 700); if (near.length < 4) return null; const p = near.reduce((a, q) => Math.abs(q[0] - (near[0][0] + near[near.length - 1][0]) / 2) < Math.abs(a[0] - (near[0][0] + near[near.length - 1][0]) / 2) ? q : a), push = near.reduce((a, q) => a + q[9], 0) / near.length, turn = TIDE.stream(z, p[0])[1], say = r.stays && r.stays.length ? when : hhmm;
    return [p[0], `<b>${html(z.name)}</b> about ${say(p[0])}: ${Math.abs(push) < 0.2 ? 'hardly any stream' : `the stream is ${Math.abs(push).toFixed(1)} kn ${push > 0 ? 'with' : 'against'} you`}${turn === null ? ', and does not turn that day.' : `. It turns about ${say(turn)}.`}`];
  }
  function saveGpx(r) {
    const one = (q, from, to, start) => {
      let n = 0; const own = r.turns.filter(z => z[0] >= start - 1e-6 && z[0] <= q.arrive + 1e-6), word = k => { const a = q.modes[k - 1], b = q.modes[k]; return a === b ? '' : b === 2 ? ' engine on' : a === 2 ? ' engine off' : a === undefined || b === undefined ? '' : ' ' + own[n++][1]; };
      const pts = q.points.map(([x, y], k) => { const [a, b] = latlon(x, y); return `    <rtept lat="${a.toFixed(6)}" lon="${b.toFixed(6)}"><name>${String(k + 1).padStart(2, '0')}${word(k)}</name></rtept>`; }).join('\n');
      return `  <rte>\n    <name>${html(`${from} to ${to}`)}${r.legs ? '' : ': ' + html(r.name)}</name>\n    <desc>Planning aid, not for navigation. Start ${at(start).toISOString()}</desc>\n${pts}\n  </rte>\n`;
    };
    const stops = [S.names[0], ...(r.stays || []).map(z => z.name), S.names[1]], body = (r.legs || [r]).map((q, k) => one(q, stops[k], stops[k + 1], q.arrive - q.hours)).join('');
    const f = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Sail Route Planner" xmlns="http://www.topografix.com/GPX/1/1">\n${body}</gpx>\n`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f], { type: 'application/gpx+xml' })); a.download = 'route.gpx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- best start within 24 hours ---------- */
  let hoverDay = -1;
  function scan() {
    const t = nowH(); S.starts = [t]; for (let h = Math.floor(t) + 1; h <= t + 24; h++) S.starts.push(h);
    S.results = S.starts.map(() => null); S.best = S.worst = S.safe = -1; S.chosen = null; S.scanJob = ++S.tick; S.job = S.sureJob = 0; turnsLeft = []; S.scanParams = S.starts.map(params); queue = S.scanParams.map((p, i) => ({ cmd: 'scan', job: S.scanJob, i, p }));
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
    const R = S.results, ok = R.map((r, i) => r ? i : -1).filter(i => i >= 0), sure = ok.every(i => R[i].sure !== undefined) && ok.filter(i => R[i].sure), low = (a, f) => a.reduce((p, q) => f(R[q]) < f(R[p]) - 1e-9 ? q : p);
    S.best = low(ok, r => r.hours); S.worst = low(ok, r => -r.hours); S.safe = sure && sure.length ? low(sure, r => r.sure.bad) : -1; const same = S.safe === S.best;
    const rows = [[same ? 'Quickest and safest' : 'Quickest', S.best], same || S.safe < 0 ? null : [S.safe === S.worst ? 'Safest and slowest' : 'Safest', S.safe], S.worst === S.safe ? null : ['Slowest', S.worst]].filter(Boolean), B = R[S.best], W = R[S.worst], lim = val('limit') || val('gust') || val('wave');
    $('compare').tBodies[0].innerHTML = rows.map(([n, i]) => { const r = R[i]; return `<tr data-i="${i}" class="${i === S.best ? 'quick' : i === S.safe ? 'safe' : ''}"><th scope="row">${n}</th><td><button type="button">${when(S.starts[i])}</button></td><td>${brief(r.hours)}</td><td>${r.sure ? brief(r.sure.allow) : r.sure === null ? '?' : '...'}</td><td>${lim ? r.overHours > 0.08 ? brief(r.overHours) : 'none' : 'no limits'}</td></tr>`; }).join('');
    $('saves').textContent = `The quickest start saves ${dur(W.hours - B.hours)}${W.tacks - B.tacks > 1 ? ` and ${W.tacks - B.tacks} tacks` : ''} against the slowest.`; $('compare').hidden = $('saves').hidden = false;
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
    $('bar').hidden = true; $('list').style.opacity = 1; S.routes = rs; S.sel = 0; rs.forEach((r, i) => { r.color = COLORS[i]; turns(r); }); if (straight) turns(straight); const b = rs[0]; S.t0 = b.start; S.t1 = b.arrive; S.time = b.start + b.legs[0].hours * 0.55;
    { const beat = b.legs[0].log.filter(p => p[11] < 2 && p[6] < 60); if (beat.length > 8) S.time = beat.reduce((a, p) => Math.abs(p[0] - S.time) < Math.abs(a[0] - S.time) ? p : a)[0] + 0.02; }
    $('strip').classList.remove('idle'); rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; }); const ends = [b.legs[0].ends[0], b.legs[b.legs.length - 1].ends[1]];
    map.setRoutes(rs, ends); R.moved = null; if (S.refit || !map.fine(map.area)) { S.refit = false; trip(); }
    const n = Math.round(val('count')); $('few').hidden = rs.length >= n; $('few').textContent = rs.length > 1 ? `Only ${rs.length} plans were found for this trip.` : 'There is no other plan for this trip.';
    const same = straight && !b.stays.length && Math.abs(b.start - nowH()) < 0.2; $('whenText').textContent = same ? 'Starting now, without a stop, is the best plan.' : `Start ${when(b.start)}, ${b.stays.length ? b.stays.map(z => `${z.night > 1 ? `spend ${z.night} nights` : z.night ? 'spend the night' : 'wait'} in ${z.name} until ${when(z.to)}`).join(', then ') : 'without a stop'}. You arrive ${when(b.arrive)}.`;
    if (!same && straight) {
      const lim = val('limit') || val('gust') || val('wave'), over = r => lim ? r.overHours > 0.08 ? brief(r.overHours) : 'none' : 'no limits', row = (n, f) => `<tr><th scope="row">${n}</th><td>${f(b)}</td><td>${f(straight)}</td></tr>`; $('versusNow').textContent = `Start now, ${when(straight.arrive - straight.hours)}`;
      $('versus').tBodies[0].innerHTML = row('Under way', r => brief(r.hours)) + row('Turns', r => r.tacks + r.gybes) + row('Above limits', over) + row('In the dark', r => r.dark > 1 / 60 ? brief(r.dark) : 'none') + row('Arrives', r => when(r.arrive));
    }
    $('versus').hidden = same || !straight; listRoutes(); pick(0); assess();
  }

  /* ---------- how sure: the same trips in the other versions of the forecast ---------- */
  const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y), q = p * (s.length - 1), i = q | 0; return s[i] + (s[Math.min(s.length - 1, i + 1)] - s[i]) * (q - i); };
  function assess() {
    if (!many || !S.routes.length) { sureText(); return; }
    const item = (r, p, q = r) => ({ r, p, points: q.points, hours: q.hours, strain: q.strain, over: q.overHours }), day = S.mode === 'best' ? S.results.map((r, i) => r && r.sure === undefined ? item(r, S.scanParams[i]) : null).filter(Boolean) : [];
    S.sureItems = [...day, ...S.routes.flatMap(r => r.legs ? r.legs.map(q => item(r, q.p, q)) : [item(r, params(S.t0))])]; S.sureJob = ++S.tick; S.sureGot = new Map(); turnsLeft = [-1, ...Array(many.members).keys()]; staff(day.length ? 6 : 3); sureText();
  }
  function gotVersion(m, r) {
    S.sureGot.set(m, r); if (S.sureGot.size <= many.members) { sureText(); return; }
    const main = S.sureGot.get(-1), N = many.members, own = new Map(); S.sureItems.forEach((z, i) => own.set(z.r, [...(own.get(z.r) || []), i]));
    for (const [r, list] of own) {
      const runs = Array.from({ length: N }, (_, m) => {                                      // the whole trip in one version: [hours, extra hours above the limits, strain]
        const got = S.sureGot.get(m), sum = [0, 0, 0]; for (const i of list) { const z = got[i], b = main[i], q = S.sureItems[i]; if (!z || !b) return null; sum[0] += q.hours * z[0] / b[0]; sum[1] += q.over + z[1] - b[1]; sum[2] += q.strain + z[2] - b[2]; } return sum;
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

  async function begin(mode) {
    S.mode = mode; S.later = S.planJob = S.job = S.scanJob = S.sureJob = 0; queue = []; turnsLeft = []; for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode); const nightly = mode === 'nights', job = S.regionJob = ++S.tick, [a, b] = S.ends;
    document.body.classList.remove('first'); $('nightRow').hidden = $('planBox').hidden = !nightly; $('apartBox').hidden = nightly; $('versus').hidden = true;
    if (PLANE.apart(a.lat, a.lon, b.lat, b.lon) < 200) { empty(); fail('Start and finish are the same place. Choose another.'); return; }
    if (!(inside(a) && inside(b))) { $('fault').hidden = $('dayBox').hidden = true; $('bar').hidden = false; $('bar').firstChild.style.width = '3%'; $('list').style.opacity = .45; $('whenText').textContent = 'Getting the coast and the wind for this trip.'; }
    let N; try { N = await regionFor(a, b, (t, f) => { if (job === S.regionJob) { $('whenText').textContent = t + '.'; $('bar').firstChild.style.width = Math.round(3 + 55 * f) + '%'; } }); }
    catch (e) { if (job === S.regionJob) { empty(); $('whenText').textContent = ''; fail(e.message); } return; }
    if (job !== S.regionJob) return; enter(N); map.setEnds(S.ends, S.names);
    if (nightly) { $('dayBox').hidden = true; nights().catch(e => { console.error(e); fail('The plans could not be worked out: ' + e.message); }); } else if (mode === 'best') scan(); else { $('dayBox').hidden = true; const t = nowH(); $('whenText').textContent = `Starts at ${hhmm(t)}, ${F.full.format(at(t))}${src.kind === 'archive' ? ' 2015 (sample day, same clock time as now)' : ''}.`; plan(t); }
  }

  /* ---------- time ---------- */
  function strip() { if (S.routes.length) CHARTS.strip($('lines'), { log: S.routes[S.sel].log, power: S.routes[S.sel].power, sails: S.routes[S.sel].sails, stays: S.routes[S.sel].stays, dark, t0: S.t0, t1: S.t1, limit: val('limit'), tide: src.tide, hhmm, day, slim: document.body.classList.contains('wide') }, S.time); }
  function setTime(t) {
    if (!S.routes.length) return; S.time = t = Math.max(S.t0, Math.min(S.t1, t)); map.setTime(t); strip();
    const r = S.routes[S.sel], b = map.at(r, t), p = b.p; $('time').textContent = hhmm(t); $('since').innerHTML = `${F.full.format(at(t))}<br>${dur(t - S.t0)} out`;
    $('scrub').value = Math.round((t - S.t0) / (S.t1 - S.t0) * 1000); $('scrub').setAttribute('aria-valuetext', when(t));
    const h = map.helm(r, t), push = p[9], beat = p[11] < 2 && p[6] < 60 && r.turns.some(q => q[1] === 'tack' && Math.abs(q[0] - t) < 1), c = Math.round(trueDir(h.x, h.y, h.heading)) % 360, next = r.next.find(q => q[0] > t), wait = next ? next[0] - t : 0, stay = p[11] === 4 ? r.stays.find(z => t < z.to) : null; boat.live(b.done ? null : stay ? { ...h, until: `${html(stay.name)} until ${when(stay.to)}` } : h, p[4], beat);
    const up = p[11] < 2 && boat.up(h) ? `<dt>Sails</dt><dd>${h.half && h.reef < 2 ? boat.up(h).replace('foresail half in', '½ foresail').replace(/^all sail up, /, '') : `${boat.up(h)}, ${Math.round(E.felt(p))} kn felt`}</dd>` : p[11] === 3 ? '<dt>Sails</dt><dd>down</dd>' : '';
    $('now').innerHTML = b.done ? `<dt>${r.legs ? 'Plan' : 'Route'} ${S.sel + 1}</dt><dd>Arrived ${when(r.arrive)}</dd>` : stay ? `<dt>Harbour</dt><dd>${html(stay.name)}</dd><dt>Came in</dt><dd>${when(stay.from)}</dd><dt>Leaves</dt><dd>${when(stay.to)}</dd>` : `<dt>Heading</dt><dd>${String(c).padStart(3, '0')}°, ${Math.round(h.twa)}° off the wind</dd><dt>Boat speed</dt><dd>${h.stw.toFixed(1)} kn${p[11] === 3 ? ', engine' : ''}</dd><dt>Over ground</dt><dd>${p[8].toFixed(1)} kn</dd><dt>Wind</dt><dd>${Math.round(p[4])} kn from ${point(trueDir(p[1], p[2], p[5]))}</dd><dt>Gusts</dt><dd>${Math.round(p[13])} kn, waves ${p[14].toFixed(1)} m</dd>${up}<dt>Current</dt><dd>${p[10].toFixed(1)} kn${p[10] < 0.05 ? '' : Math.abs(push) < 0.05 ? ', across' : push > 0 ? `, ${push.toFixed(1)} with you` : `, ${(-push).toFixed(1)} against`}</dd><dt>Next</dt><dd>${next ? wait < 1 / 60 ? next[1] + ' now' : `${next[1]} in ${dur(wait)}` : 'arrival in ' + dur(r.arrive - t)}</dd>`;
  }
  let playing = 0; function play(on) { if (!!playing === on) return; $('playIcon').setAttribute('d', on ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 4l13 8-13 8z'); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) { cancelAnimationFrame(playing); playing = 0; return; } if (S.time >= S.t1 - 0.02) S.time = S.t0; let last = performance.now(); const step = n => { const stay = S.routes[S.sel] && (S.routes[S.sel].stays || []).find(z => S.time >= z.from && S.time < z.to); setTime(Math.min(S.time + (n - last) / (stay ? 100 : 1500), stay ? stay.to : 1e9)); last = n; if (S.time >= S.t1) { playing = 1; play(false); } else playing = requestAnimationFrame(step); }; playing = requestAnimationFrame(step); }
  $('play').onclick = () => play(!playing);
  const slide = e => { const c = $('lines'); if (c.time) { play(false); setTime(c.time(e.clientX - c.getBoundingClientRect().left)); } }, scrub = $('scrub');
  scrub.addEventListener('pointerdown', e => { e.preventDefault(); scrub.focus({ focusVisible: false }); scrub.setPointerCapture(e.pointerId); slide(e); });
  scrub.addEventListener('pointermove', e => { if (scrub.hasPointerCapture(e.pointerId)) slide(e); });
  scrub.addEventListener('keydown', e => { const d = { ArrowLeft: -1 / 12, ArrowRight: 1 / 12, ArrowDown: -1 / 12, ArrowUp: 1 / 12, PageDown: -1, PageUp: 1, Home: -999, End: 999 }[e.key]; if (d) { e.preventDefault(); play(false); setTime(S.time + d); } });

  /* ---------- chart ---------- */
  map = makeMap($('base'), $('over'), E, { PLANE, LAND: LANDS, world, home: { ...HOME, coast }, places: P, hhmm, covers: () => [...document.querySelectorAll('#tools .set, .view, #credit')].map(e => e.getBoundingClientRect()) });
  const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 6000); }, hush = () => { $('toast').hidden = true; };
  const DEEP = ['Land', 'Under 5 m', '5 to 10 m', '10 to 20 m', '20 to 50 m', '50 to 100 m', '100 to 200 m', 'Over 200 m'];
  // what is known about a place: depth, wind, current. p: [lat, lon]
  function known([a, b]) {
    const [x, y] = R.plane.toXY(a, b), c = R.chart, k = x > 0 && y > 0 && x < c.w * c.cell && y < c.h * c.cell ? map.wet(x, y) : -1, t = S.time;
    if (k < 0) { const w = world.wind && src.kind !== 'archive' && world.sea(a, b) ? world.wind.wind(a, b, src.start + t * 36e5) : null; return w ? `wind ${Math.round(Math.hypot(...w))} kn from ${point(Math.atan2(-w[0], -w[1]) * 180 / Math.PI)}` : ''; }
    if (!k) return 'Land'; const [u, v] = E.read(src.wx.wind, x, y, t), [cu, cv] = E.read(src.wx.current, x, y, t), q = Math.hypot(cu, cv);
    return `${R.home ? DEEP[k] + ', ' : ''}wind ${Math.round(Math.hypot(u, v))} kn from ${point(trueDir(x, y, Math.atan2(-u, -v) * 180 / Math.PI))}, gusts ${Math.round(E.scalar(src.wx.gust, x, y, t))}, waves ${E.scalar(src.wx.wave, x, y, t).toFixed(1)} m, ${q < 0.05 ? 'no current' : `current ${q.toFixed(1)} kn towards ${point(trueDir(x, y, Math.atan2(cu, cv) * 180 / Math.PI))}`}`;
  }
  map.on('point', p => { $('point').textContent = p ? `${GEO.text(...p)}  ${big(known(p) || ' ').trim()}` : ''; });
  map.on('hover', i => { for (const b of $('list').tBodies) b.classList.toggle('hot', +b.dataset.i === i); });
  map.on('pick', i => { if (S.routes[i]) pick(i); });
  map.on('end', (i, q) => { setEnd(i, pointAt(q)); S.refit = false; if (S.mode) begin(S.mode); });
  map.on('offline', kind => {
    if (kind === 'coast') { toast('The finer coast comes from the internet, and there is no connection just now.'); return; }
    map.show[kind] = false; document.querySelector(`[data-show=${kind}]`).setAttribute('aria-pressed', false); map.refresh(); toast(`${kind === 'marks' ? 'The sea marks need' : 'The official sea chart needs'} an internet connection. Showing the app's own map.`);
  });
  // waits for a click on the map
  function aim(t, f) { shut(); toast(t); clearTimeout(toast.t); document.body.classList.add('aiming'); map.arm(q => { document.body.classList.remove('aiming'); hush(); f(q); }); $('chart').scrollIntoView({ block: 'nearest' }); }
  const noAim = () => { if (map.armed) { map.arm(null); document.body.classList.remove('aiming'); hush(); } };

  /* ---------- a click on the map: what can be done there ---------- */
  const shut = () => { $('menu').hidden = true; };
  function openAt(x, y) { const m = $('menu'), c = $('chart').getBoundingClientRect(); m.hidden = false; const w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.max(8, Math.min(c.width - w - 8, x + 14)) + 'px'; m.style.top = Math.max(8, Math.min(c.height - h - 8, y + 14 + h > c.height ? y - h - 14 : y + 14)) + 'px'; }
  map.on('tap', q => {
    const m = $('menu'), e = q.port ? place(q.port) : pointAt(q), t = known([q.lat, q.lon]); m.innerHTML = `<h2>${html(q.port ? e.name : e.name === MINE ? GEO.text(q.lat, q.lon) : `Near ${e.name}`)}</h2><p>${html(q.port ? [q.port.also, KINDS[q.port.kind] ? big(KINDS[q.port.kind]) : '', world.land(q.port.cc)].filter(Boolean).join(', ') : t ? big(t) : ' ')}</p><div class="pair"><button type="button" data-do="0">Start here</button><button type="button" data-do="1">Finish here</button></div><div class="pair"><button type="button" data-do="engine"><i class="engine"></i>Engine off here</button><button type="button" data-do="out"><i class="out"></i>Keep out of here</button></div>`;
    m.onclick = z => { const b = z.target.closest('[data-do]'); if (!b) return; shut(); const k = b.dataset.do; if (k === '0' || k === '1') { setEnd(+k, e); S.refit = !!S.mode; again(); } else addZone(k, q); }; openAt(q.x, q.y);
  });
  map.on('down', shut); map.on('view', shut);

  /* ---------- the person's own circles ---------- */
  const ZONE = { engine: 'Engine off', out: 'Keep out' }, NICE = [0.1, 0.2, 0.3, 0.5, 1, 2, 3, 5, 10, 20, 30, 50, 100, 200], miles = z => { const n = z.r / 1852; return +(n < 1 ? n.toFixed(2) : n < 20 ? n.toFixed(1) : n.toFixed(0)); };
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
    const m = $('menu'); m.innerHTML = `<h2>${ZONE[z.kind]}</h2><p>${z.kind === 'engine' ? 'The boat only sails in this circle.' : 'No route goes into this circle.'} Radius ${miles(z)} nautical miles.</p><div class="pair"><button type="button" data-do="turn">Make it “${ZONE[z.kind === 'engine' ? 'out' : 'engine'].toLowerCase()}”</button><button type="button" data-do="drop">Remove</button></div>`;
    m.onclick = e => { const b = e.target.closest('[data-do]'); if (!b) return; shut(); if (b.dataset.do === 'drop') { S.zones.splice(S.zones.indexOf(z), 1); map.setZones(S.zones); } else { z.kind = z.kind === 'engine' ? 'out' : 'engine'; map.setZones(S.zones, z); } keepZones(); listZones(); again(); }; openAt(...p);
  });

  for (const b of document.querySelectorAll('[data-show]')) b.onclick = () => { const k = b.dataset.show; map.show[k] = !map.show[k]; b.setAttribute('aria-pressed', map.show[k]); map.refresh(); };
  const phone = () => innerWidth <= 860, top = () => $('tools').offsetHeight + 16;
  function trip() { const p = map.area; map.fit(p.length ? p : S.ends.map(e => [e.lat, e.lon]), phone() ? 26 : 54, [top(), 0, phone() ? 52 : 40, 0]); }
  $('in').onclick = () => map.zoom(1.5); $('out').onclick = () => map.zoom(1 / 1.5); $('fit').onclick = trip; $('all').onclick = map.whole;
  const panels = () => { const w = document.body.classList.contains('wide'), b = document.body.classList.contains('noboat'); $('wide').setAttribute('aria-pressed', w); $('wide').textContent = w ? 'Show the panels' : 'Only the map'; $('boatOn').setAttribute('aria-pressed', !w && !b); $('boatOn').hidden = w; strip(); };
  $('wide').onclick = () => { document.body.classList.toggle('wide'); panels(); };
  $('boatOn').onclick = () => { document.body.classList.toggle('noboat'); store.set('noboat', document.body.classList.contains('noboat')); panels(); };
  document.body.classList.toggle('noboat', store.get('noboat', innerWidth < 1400)); panels(); addEventListener('keydown', e => { if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return; if (map.armed) noAim(); else if (!$('menu').hidden) shut(); else if (document.body.classList.contains('wide')) $('wide').click(); });
  const row = e => e.target.closest('tbody[data-i]');
  $('list').addEventListener('click', e => { const r = row(e); if (r) pick(+r.dataset.i); }); $('list').addEventListener('keydown', e => { const r = row(e); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(+r.dataset.i); } }); $('list').addEventListener('pointerover', e => { const r = row(e); map.hover(r ? +r.dataset.i : -1); }); $('list').addEventListener('pointerleave', () => map.hover(-1));

  /* ---------- controls ---------- */
  let wait; const again = () => { clearTimeout(wait); if (!S.mode) { S.refit = false; trip(); return; } wait = setTimeout(() => begin(S.mode), 350); };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => begin(b.dataset.mode);
  $('swap').onclick = () => { const [a, b] = S.ends; setEnd(0, b); setEnd(1, a); again(); };
  for (const k of ['count', 'apart']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); if (S.mode === 'nights') return again(); if (S.mode === 'best' && S.best < 0) return; clearTimeout(wait); wait = setTimeout(() => plan(S.t0), 200); };
  for (const k of ['limit', 'gust', 'wave', 'zigzag']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); again(); };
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
    margin(); $('tideText').textContent = R.home ? 'Use in the calculation' : 'Use the sea current (no tide)'; $('credit').textContent = 'Coast © OpenStreetMap, depths © Kartverket. Not for navigation.';
  }

  await world.ready; if (window.PORTS) await world.readPorts(window.PORTS);
  { const old = store.get('trip', null), good = e => e && typeof e.name === 'string' && Number.isFinite(e.lat + e.lon), own = n => homes.find(h => h.name === n); setEnd(0, old && good(old[0]) ? old[0] : own(P.from)); setEnd(1, old && good(old[1]) ? old[1] : own(P.to)); }
  hire(); map.setRegion(HOME); map.setEnds(S.ends, S.names); map.setZones(S.zones); listZones(); about(); S.time = nowH(); map.setTime(S.time); await document.fonts.load('700 14px "Schibsted Grotesk"').catch(() => {}); trip(); map.refresh();
  $('loading').remove(); firstWords();
  world.overview().then(() => map.refresh()); await ready;
  window.ROUTE_APP = { S, team, world, HOME, get R() { return R; }, get src() { return src; }, get many() { return many; }, map, setTime, setEnd, pointAt, begin, boat, trip };                  // for the tests
})().catch(err => { const l = document.getElementById('loading'); if (l) l.innerHTML = '<p>The app could not start: ' + String(err.message).replace(/</g, '&lt;') + (location.protocol === 'file:' ? '<br>Use Microsoft Edge or Chrome, and unzip the whole folder first.</p>' : '<br>Reload the page. If that does not help, update your browser or try Chrome or Edge.</p>'); else console.error(err); });
