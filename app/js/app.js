/* Ties the page together: trip choices, background workers, results. Times are hours since the forecast began; people see Norwegian clock time. */
(async function () {
  'use strict';
  const $ = id => document.getElementById(id), P = window.PLACES, E = makeEngine();
  const COLORS = ['#C2007B', '#3E7FE0', '#0F7A3E', '#D07A00', '#5B3FA8', '#5A5F66'];
  const html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem('route.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('route.' + k, JSON.stringify(v)); } catch { /* private window: settings just last until it closes */ } } };

  /* ---------- data ---------- */
  const bytes = b64 => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
  const unzip = async b64 => new Uint8Array(await new Response(new Blob([bytes(b64)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const C = window.CHART, chart = { w: C.w, h: C.h, cell: C.cell, west: C.west, north: C.north, islands: C.islands }, xy = p => [p[0] - C.west, C.north - p[1]];
  const packed = await unzip(C.depth), depth = E.unpackDepth(packed, C.w, C.h);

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
  const coast = land(await unzip(C.coast), 5), around = land(await unzip(window.AROUND.coast), window.AROUND.step);

  // Everything about one forecast: wind and current, the tide in the narrow sounds, gusts and waves.
  const GRID = { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 }, SEA = { ...chart, depth }, sounds = P.streams.map(z => ({ ...z, line: z.line.map(xy) }));
  function weather(kind, f, table, waves, more) {
    const streams = TIDE.correct(f.current, table, sounds, P.springTide), sea = SEASTATE.make(SEA, f.wind, E.read, GRID, f.gust, waves);
    return { kind, start: f.start, hours: f.hours, tide: table || [], streams, gustKind: sea.gust.kind, waveKind: sea.wave.kind, wx: E.makeWeather(f.wind, f.current, sea.gust, sea.wave), ...more };
  }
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
    if (M.times[0] > src.start / 36e5 + 6 || M.times[M.times.length - 1] < src.start / 36e5 + 24) throw new Error('The versions are out of date.');
    return DETAIL.versions(M, C, unzip, src.start);
  }
  let many = src.kind === 'live' ? null : madeUp();                       // the real ones are a large file, so the app opens first and fetches them afterwards

  /* ---------- clock and words ---------- */
  const dark = SUN.dark(src.start, 0, src.hours + 30, 60, 5.2);                  // hours too dark to see well, for the middle of the chart
  const fmt = o => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hourCycle: 'h23', ...o });
  const F = { t: fmt({ hour: '2-digit', minute: '2-digit' }), d: fmt({ weekday: 'short', day: 'numeric' }), w: fmt({ weekday: 'short' }), full: fmt({ weekday: 'short', day: 'numeric', month: 'short' }), year: fmt({ day: 'numeric', month: 'long', year: 'numeric' }) };
  const at = t => new Date(Math.round((src.start + t * 36e5) / 6e4) * 6e4), hhmm = t => F.t.format(at(t)), day = t => F.d.format(at(t)), when = t => hhmm(t) + ' ' + F.w.format(at(t));
  const dur = h => { const m = Math.round(h * 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m + ' min'; };
  const clock = t => { const [h, m] = hhmm(t).split(':').map(Number); return h + m / 60; };
  const brief = h => dur(h).replace(/^(\d+ h \d+) min$/, '$1');                      // for the narrow table: 8 h 47
  const WINDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'], point = d => WINDS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
  const latlon = (x, y) => GEO.toLatLon(C.west + x, C.north - y), trueDir = (x, y, d) => { const [a, b] = latlon(x, y); return (d + GEO.convergence(a, b) * 180 / Math.PI + 360) % 360; };
  const join = a => a.map((s, i) => i && /^(East|West|Outside|North|South) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s).join(', ');
  function nowH() {
    if (src.kind === 'live') return Math.max(0, Math.floor((Date.now() - src.start) / 6e4) / 60);
    const [h, m] = F.t.format(new Date()).split(':').map(Number), t = h + m / 60 - 1; return t < 0 ? t + 24 : t;      // same clock time on the sample day
  }

  /* ---------- state and settings ---------- */
  const S = { mode: null, t0: 0, starts: [], results: [], best: -1, worst: -1, safe: -1, routes: [], sel: 0, time: 0, t1: 1, tick: 0, job: 0, scanJob: 0, planJob: 0, sureJob: 0, later: 0, refit: true, ends: [null, null], names: ['', ''] };
  for (const k of ['count', 'apart', 'limit', 'gust', 'wave', 'zigzag', 'longest', 'night']) $(k).value = store.get(k, $(k).value);
  $('tide').checked = store.get('tide', true);
  const boat = makeBoat({ E, store, changed: () => { margin(); again(); } });
  function margin() { const b = boat.params(); $('margin').textContent = `Routes keep ${b.room > 150 ? `${b.room} m from water charted under ${b.draft > 4 ? 10 : 5} m where there is room, about 150 m where there is less` : `about 150 m from water charted under ${b.draft > 4 ? 10 : 5} m`}, and 40 m in the main fairways. Other boats and local rules are not included. Planning aid only: check the official chart and notices before you sail.`; }
  const val = k => { const e = $(k), v = parseFloat(e.value); return Math.max(+e.min, Math.min(+e.max, Number.isFinite(v) ? v : +e.defaultValue)); };
  const params = t0 => ({ from: S.ends[0], to: S.ends[1], t0, limit: val('limit'), gust: val('gust'), wave: val('wave'), zigzag: val('zigzag'), tide: $('tide').checked, count: Math.round(val('count')), apart: val('apart'), dock: S.names.map(n => n !== 'My point'), ...boat.params() });

  const lists = [$('from'), $('to')];
  lists.forEach((l, i) => { l.innerHTML = P.harbours.map(h => `<option>${html(h[0])}</option>`).join('') + '<option value="*" hidden>My point</option>'; });
  function setEnd(i, name, pos) { S.names[i] = name || 'My point'; S.ends[i] = pos || xy(P.harbours.find(h => h[0] === name).slice(1)); lists[i].value = name || '*'; S.refit = true; if (map) map.setEnds(S.ends.map((e, k) => e || S.ends[1 - k] || pos || xy(P.harbours[0].slice(1))), S.names); }
  let map = null; setEnd(0, P.from); setEnd(1, P.to);

  /* ---------- background workers ---------- */
  let queue = [], turnsLeft = [];
  const places = { airGap: P.airGap, fairways: P.fairways.map(f => [f[1], f[2].map(xy)]), bridges: P.bridges.map(b => [b[0], b[1], xy(b[2]), xy(b[3])]), passages: P.passages.map(p => [p[0], xy(p[1]), xy(p[2])]), sounds: sounds.filter(z => z.kn >= 2).map(z => [900, z.line]) };
  const code = URL.createObjectURL(new Blob([`(${workerMain})((${makeEngine})())`], { type: 'text/javascript' })), team = [];
  const touch = matchMedia('(pointer: coarse)').matches;                 // phones and tablets have less memory
  function hire() {
    const w = new Worker(code), m = { w, busy: false, ready: false }; team.push(m);
    w.onmessage = e => heard(m, e.data); w.onerror = e => fail('The route engine stopped: ' + e.message);
    w.postMessage({ cmd: 'init', chart: { ...chart, depth: packed }, places, wx: src.wx, ...boat.params() }); w.postMessage({ cmd: 'many', many }); return m;
  }
  let begun; const ready = new Promise(r => { begun = r; });
  function heard(m, d) {
    if (d.cmd === 'ready') { m.ready = true; begun(); next(m); return; }
    if (d.cmd === 'progress') { if (d.job === S.job) $('bar').firstChild.style.width = Math.round(d.f * 100) + '%'; return; }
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
  function gotRoutes(d) {
    $('bar').hidden = true; $('list').style.opacity = 1; const rs = d.routes;
    // without the engine the stream in a narrow sound can be too strong: then the first hour that works
    if (!rs.length && !boat.params().engine && S.later < 8 && S.t0 < src.hours - 14) { S.later++; $('whenText').textContent = `At ${hhmm(S.t0)} the stream is too strong to sail against. Trying an hour later.`; plan(Math.floor(S.t0 + 1e-6) + 1); return; }
    if (S.later && rs.length) $('whenText').textContent = `Starts at ${when(S.t0)}. Before that the stream in a narrow sound is too strong to sail against without the engine.`;
    if (!rs.length) { empty(d.ends); fail(boat.params().engine ? 'No way through was found. Move the start or finish to open water, or lower the mast height if a bridge is in the way.' : 'No way through was found under sail at this hour. The stream in a narrow sound may be too strong: try another hour, or give the boat an engine speed.'); return; }
    const common = rs.length > 1 ? rs[0].via.filter(v => rs.every(r => r.via.includes(v))) : [], used = new Map();
    rs.forEach((r, i) => { r.color = COLORS[i]; const n = r.via.filter(v => !common.includes(v)); r.name = n.length ? join(n) : r.via.length ? join(r.via) : 'Direct'; const k = used.get(r.name) || 0; used.set(r.name, k + 1); if (k) r.name += k > 1 ? ', third variant' : ', further out'; });
    $('strip').classList.remove('idle'); S.routes = rs; S.sel = 0; S.t0 = rs[0].log[0][0]; S.t1 = Math.max(...rs.map(r => r.arrive)); S.time = Math.min(S.t1, S.t0 + rs[0].hours * 0.45); for (const r of rs) turns(r); { const beat = rs[0].log.filter(p => p[11] < 2 && p[6] < 60); if (beat.length > 8) S.time = beat.reduce((a, p) => Math.abs(p[0] - S.time) < Math.abs(a[0] - S.time) ? p : a)[0] + 0.02; }      // into the wind: show the boat while it tacks
    rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; });
    map.setRoutes(rs, d.ends); const all = rs.flatMap(r => r.points); if (S.refit || !map.fine(all)) { S.refit = false; frame(all); }
    const n = Math.round(val('count')); $('few').hidden = rs.length >= n; $('few').textContent = `${rs.length > 1 ? `Only ${rs.length} routes are` : 'No other route is'} at least ${val('apart')} % different without being much slower or windier. Lower the percentage to see more.`;
    // the close look at one start hour now and then finds something better than the quick one did: then the table says the same as the list
    const i = S.mode === 'best' && S.best >= 0 ? S.starts.indexOf(S.t0) : -1, q = rs[0], old = i >= 0 && S.results[i]; if (old) {
      const f = q.hours / old.hours, z = old.sure; S.results[i] = { ...old, ...Object.fromEntries(['hours', 'cost', 'points', 'strain', 'windyHours', 'gustyHours', 'roughHours', 'overHours', 'maxWind', 'maxGust', 'maxWave', 'tacks', 'gybes'].map(k => [k, q[k]])), sure: z && { ...z, low: z.low * f, allow: z.allow * f } };
      if (Math.abs(q.hours - old.hours) > 1 / 120) { verdict(); drawDay(); }
    }
    listRoutes(); pick(0); assess();
  }
  function listRoutes() {
    const nightly = !!S.routes[0].legs; $('colTime').textContent = nightly ? 'Under way' : 'Time'; $('colLast').textContent = nightly ? 'In the dark' : 'Tide';
    for (const b of [...$('list').tBodies]) b.remove(); $('list').insertAdjacentHTML('beforeend', S.routes.map((r, i) => {
      const tide = Math.round((r.noCurrent - r.hours) * 60), over = r.windyHours > 0.08 || r.gustyHours > 0.08, best = !i && S.routes.length > 1, last = r.legs ? r.dark > 1 / 60 ? brief(r.dark) : 'none' : $('tide').checked ? (tide > 0 ? `saves ${tide} min` : tide < 0 ? `costs ${-tide} min` : 'no change') : 'off';
      return `<tbody data-i="${i}" class="${best ? 'best' : ''}" style="--c:${r.color}"><tr><td rowspan="2"><span class="no">${i + 1}</span></td><td class="t">${dur(r.hours).replace(/(h \d+) min$/, '$1<span class="min"> min</span>')}</td><td>${hhmm(r.arrive)}${!r.legs && F.w.format(at(r.arrive)) === F.w.format(at(S.t0)) ? '' : ` <small>${F.w.format(at(r.arrive))}</small>`}</td><td><span class="${over ? 'over' : ''}">${Math.round(r.maxWind)} kn</span></td><td>${r.tacks + r.gybes}</td><td>${last}</td></tr><tr><td colspan="5">${best ? `<span class="tag">Best ${r.legs ? 'plan' : 'choice'}</span> ` : ''}<span class="name" role="button" tabindex="0">${html(r.legs ? `${r.name}. Leaves ${[r.start, ...r.stays.map(z => z.to)].map(when).join(', ').replace(/, ([^,]*)$/, ' and $1')}` : r.name)}</span></td></tr></tbody>`;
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
      const quick = S.routes.reduce((a, c) => c.hours < a.hours - 1 / 60 ? c : a, b);
      if (i === 0) out.push(quick === b ? `<b>Why this one:</b> it is the quickest of the ${S.routes.length}${lim ? ', with ' + windy(b) : ''}.` : `<b>Why this one:</b> route ${S.routes.indexOf(quick) + 1} is ${dur(b.hours - quick.hours)} quicker, but has ${windy(quick)}. This one has ${b.overHours > 0.08 ? dur(b.overHours) : 'nothing'}.`);
      else { const m = r.hours - b.hours; out.push(`<b>Against the best choice:</b> ${Math.abs(m) < 1 / 60 ? 'the same time' : dur(Math.abs(m)) + (m > 0 ? ' longer' : ' quicker')}${lim ? ', with ' + windy(r) : ''}.`); }
    }
    out.push('<span id="sure"></span>');
    out.push(`<b>Weather:</b> wind to ${Math.round(r.maxWind)} kn${part(r.windyHours, 'limit', '')}, gusts to ${Math.round(r.maxGust)} kn${part(r.gustyHours, 'gust', '')}, waves to ${r.maxWave.toFixed(1)} m${part(r.roughHours, 'wave', '')}.${src.gustKind === 'met' && src.waveKind === 'met' ? '' : ` The ${src.gustKind === 'met' ? 'waves are' : src.waveKind === 'met' ? 'gusts are' : 'gusts and waves are'} estimated.`}`);
    { const light = []; let t = S.t0; for (const [a, c] of [...dark, [1e9, 1e9]]) { if (a > t && t < r.arrive) light.push(`${hhmm(t)} to ${a > src.hours + 29 ? '' : hhmm(a)}`.trim() + (r.arrive - S.t0 > 20 ? ' ' + F.w.format(at(t)) : '')); t = Math.max(t, c); } out.push(`<b>Daylight:</b> ${r.dark > 1 / 60 ? dur(r.dark) + ' in the dark' : 'light all the way'}${light.length && r.dark > 1 / 60 ? `. You can see well from ${light.join(' and from ')}` : ''}.`); }
    const flow = $('tide').checked ? src.streams.map(z => sound(r, z)).filter(Boolean).sort((a, b) => a[0] - b[0]) : []; if (flow.length) out.push(flow.map(f => f[1]).join(' '));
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
    if (r.arrive > src.hours - 1) out.push(`<span class="note">The forecast ends at ${when(src.hours - 1)}. After that the last hour's wind and current are used.</span>`);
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
  async function nights() {
    const job = S.planJob = ++S.tick, alive = () => S.planJob === job, now = nowH(), last = src.hours - 1, share = SUN.share, ends = S.ends.slice(), names = S.names.slice(), trip = t => ({ ...params(t), from: ends[0], to: ends[1] });      // the trip as it was asked for
    S.job = S.sureJob = 0; turnsLeft = [];
    $('fault').hidden = true; $('bar').hidden = false; $('bar').firstChild.style.width = '2%'; $('list').style.opacity = .45; $('whenText').textContent = 'Looking for harbours on the way.'; staff(6);
    let done = 0, all = 2, word = ''; const tell = () => { $('bar').firstChild.style.width = Math.round((word === 'plans' ? 60 : 4) + (word === 'plans' ? 40 : 56) * done / all) + '%'; if (word) $('whenText').textContent = word === 'plans' ? `Working out the best plans: ${done} of ${all} legs done.` : `Comparing harbours and start hours: ${done} of ${all} done.`; };
    const go = q => { const a = question(q); team.forEach(next); return a.then(d => { if (alive()) { done++; tell(); if (d.cmd === 'error') console.info(d.text); } return d; }); }, stage = (w, n) => { word = w; done = 0; all = n; tell(); };
    const quays = P.harbours.filter(h => !names.includes(h[0])).map(h => ({ name: h[0], pos: xy(h.slice(1)) })), pos = n => n === 'start' ? ends[0] : n === 'finish' ? ends[1] : quays.find(z => z.name === n).pos;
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
    if (!plans.length) { empty(); $('whenText').textContent = ''; fail(`The forecast ends at ${when(last)}, and this trip takes longer than that. Choose a shorter trip, or “Start now”.`); return; }
    gotPlans(plans.map(joined), exact.get('start>finish').get(now));
  }
  function gotPlans(rs, straight) {
    $('bar').hidden = true; $('list').style.opacity = 1; S.routes = rs; S.sel = 0; rs.forEach((r, i) => { r.color = COLORS[i]; turns(r); }); if (straight) turns(straight); const b = rs[0]; S.t0 = b.start; S.t1 = b.arrive; S.time = b.start + b.legs[0].hours * 0.55;
    { const beat = b.legs[0].log.filter(p => p[11] < 2 && p[6] < 60); if (beat.length > 8) S.time = beat.reduce((a, p) => Math.abs(p[0] - S.time) < Math.abs(a[0] - S.time) ? p : a)[0] + 0.02; }
    $('strip').classList.remove('idle'); rs.forEach((r, i) => { r.tags = rs.length > 1 ? spots(r, rs.filter((_, k) => k !== i)) : []; }); const ends = [b.legs[0].ends[0], b.legs[b.legs.length - 1].ends[1]];
    map.setRoutes(rs, ends); const all = rs.flatMap(r => r.points); if (S.refit || !map.fine(all)) { S.refit = false; frame(all); }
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
    e.innerHTML = '<b>How sure:</b> ' + (z ? `8 of 10 versions of the forecast give ${dur(z.low)} to ${dur(z.allow)}. Allow for ${dur(z.allow)}.${lim ? ` ${z.over ? z.over === z.n ? `All ${z.n}` : `${z.over} of ${z.n}` : `None of ${z.n}`} go above your limits for more than 15 minutes.` : ''}${made ? ` <span class="soft">${src.kind === 'live' ? 'MET Norway\'s 30 versions could not be used' : 'The sample day has only one forecast'}, so these are 30 made-up ones with typical mistakes.</span>` : ''}`
      : z === null ? 'the current is so strong that some versions of the forecast give no way through under sail.' : S.sureJob ? `checking ${many.members} versions of the forecast, ${S.sureGot.size} done.` : many ? 'checking the versions of the forecast.' : web ? 'getting 30 versions of the forecast.' : 'waiting for 30 versions of the forecast. They come within a few minutes.');
  }
  // On a PC, start.ps1 may still be downloading the 30 versions while the app is open: look for them every few seconds.
  if (!many) { let tries = 0; const look = () => { const t = document.createElement('script'); t.src = 'data/many.js?' + (++tries); t.onload = t.onerror = async () => {
    t.remove(); if (window.MANY && window.MANY.wait && tries < 120) { setTimeout(look, 4000); return; }
    try { many = await readMany(window.MANY); } catch (err) { console.info(err.message); many = madeUp(); }
    window.MANY = null; for (const m of team) m.w.postMessage({ cmd: 'many', many }); if ($('bar').hidden && !queue.length) assess(); }; document.head.append(t); }; setTimeout(look, 300); }

  function begin(mode) {
    S.mode = mode; S.later = S.planJob = 0; queue = []; for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode); const nightly = mode === 'nights';
    $('nightRow').hidden = $('planBox').hidden = !nightly; $('apartBox').hidden = nightly; $('versus').hidden = true;
    if (S.names[0] === S.names[1] && S.names[0] !== 'My point') { empty(); fail('Start and finish are the same place. Choose another.'); return; }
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
  map = makeMap($('base'), $('over'), E, { chart, depth, coast, around, names: window.AROUND.names, places: P, hhmm, sampleWx: () => src.wx, covers: () => [...document.querySelectorAll('#tools .set, .view, #credit')].map(e => e.getBoundingClientRect()) });
  const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 6000); };
  const DEEP = ['Land', 'Under 5 m', '5 to 10 m', '10 to 20 m', '20 to 50 m', '50 to 100 m', '100 to 200 m', 'Over 200 m'];
  map.on('point', p => {
    const [x, y] = p || [-1, -1]; if (x < 0 || y < 0 || x >= C.w * C.cell || y >= C.h * C.cell) { $('point').textContent = ''; return; }
    const k = map.wet(x, y), [a, b] = latlon(x, y), [u, v] = E.read(src.wx.wind, x, y, S.time), s = Math.hypot(u, v); let t = `${GEO.text(a, b)}  ${DEEP[k]}`; if (k) t += `, wind ${Math.round(s)} kn from ${point(trueDir(x, y, Math.atan2(-u, -v) * 180 / Math.PI))}`;
    if (k) { t += `, gusts ${Math.round(E.scalar(src.wx.gust, x, y, S.time))}, waves ${E.scalar(src.wx.wave, x, y, S.time).toFixed(1)} m`; const [cu, cv] = E.read(src.wx.current, x, y, S.time), c = Math.hypot(cu, cv); t += ', ' + (c < 0.05 ? 'no current' : `current ${c.toFixed(1)} kn towards ${point(trueDir(x, y, Math.atan2(cu, cv) * 180 / Math.PI))}`); }
    $('point').textContent = t;
  });
  map.on('hover', i => { for (const b of $('list').tBodies) b.classList.toggle('hot', +b.dataset.i === i); });
  map.on('pick', i => pick(i));
  map.on('end', (i, p) => { setEnd(i, null, p); S.refit = false; begin(S.mode || 'now'); });
  map.on('offline', () => { map.show.tiles = false; document.querySelector('[data-show=tiles]').setAttribute('aria-pressed', false); map.refresh(); toast('The official sea chart needs an internet connection. Showing the built-in chart.'); });
  for (const b of document.querySelectorAll('[data-show]')) b.onclick = () => { const k = b.dataset.show; map.show[k] = !map.show[k]; b.setAttribute('aria-pressed', map.show[k]); map.refresh(); };
  // the whole chart is on screen from the start; short trips get a closer look
  const phone = () => innerWidth <= 860, top = () => $('tools').offsetHeight + 16, whole = () => map.fit(map.area, phone() ? 8 : 14, [top(), 0, phone() ? 58 : 40, 0]), trip = () => map.fit(S.routes.length ? S.routes.flatMap(r => r.points) : S.ends, phone() ? 24 : 46, [phone() ? top() : 36, 0, phone() ? 52 : 24, 0]);
  function frame(pts) { const y = pts.map(p => p[1]); if (Math.max(...y) - Math.min(...y) > 0.4 * C.h * C.cell) whole(); else trip(); }
  $('in').onclick = () => map.zoom(1.5); $('out').onclick = () => map.zoom(1 / 1.5); $('fit').onclick = trip; $('all').onclick = whole;
  const panels = () => { const w = document.body.classList.contains('wide'), b = document.body.classList.contains('noboat'); $('wide').setAttribute('aria-pressed', w); $('wide').textContent = w ? 'Show the panels' : 'Only the map'; $('boatOn').setAttribute('aria-pressed', !w && !b); $('boatOn').hidden = w; strip(); };
  $('wide').onclick = () => { document.body.classList.toggle('wide'); panels(); };
  $('boatOn').onclick = () => { document.body.classList.toggle('noboat'); store.set('noboat', document.body.classList.contains('noboat')); panels(); };
  document.body.classList.toggle('noboat', store.get('noboat', innerWidth < 1240)); panels(); addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('wide') && !document.querySelector('dialog[open]')) $('wide').click(); });
  const row = e => e.target.closest('tbody[data-i]');
  $('list').addEventListener('click', e => { const r = row(e); if (r) pick(+r.dataset.i); }); $('list').addEventListener('keydown', e => { const r = row(e); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(+r.dataset.i); } }); $('list').addEventListener('pointerover', e => { const r = row(e); map.hover(r ? +r.dataset.i : -1); }); $('list').addEventListener('pointerleave', () => map.hover(-1));

  /* ---------- controls ---------- */
  let wait; const again = () => { clearTimeout(wait); wait = setTimeout(() => begin(S.mode || 'now'), 350); };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => begin(b.dataset.mode);
  lists.forEach((l, i) => { l.onchange = () => { setEnd(i, l.value); again(); }; });
  $('swap').onclick = () => { const [a, b] = [0, 1].map(i => [S.names[i] === 'My point' ? null : S.names[i], S.ends[i]]); setEnd(0, ...b); setEnd(1, ...a); again(); };
  for (const k of ['count', 'apart']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); if (S.mode === 'nights') return again(); if (S.mode === 'best' && S.best < 0) return; clearTimeout(wait); wait = setTimeout(() => plan(S.t0), 200); };
  for (const k of ['limit', 'gust', 'wave', 'zigzag']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); again(); };
  for (const k of ['longest', 'night']) $(k).onchange = () => { $(k).value = val(k); store.set(k, val(k)); again(); };
  $('tide').onchange = () => { store.set('tide', $('tide').checked); again(); };
  new ResizeObserver(() => { strip(); drawDay(); }).observe($('tracks'));

  /* ---------- where the data comes from ---------- */
  const est = [src.gustKind === 'met' ? '' : 'gusts', src.waveKind === 'met' ? '' : 'waves'].filter(Boolean).join(' and ');
  const old = src.kind === 'live' ? Math.round((Date.now() - Date.parse(src.fetched)) / 36e5) : 0, stale = old > 9;
  $('source').innerHTML = (src.kind === 'live'
    ? `<p${stale ? ' class="old"' : ''}>${stale ? `<b>This forecast is ${old} hours old.</b> ` : ''}${src.fine ? 'Wind every kilometre, current with tide every 800 m' : 'Wind and current with tide, the simpler forecast'}: MET Norway, from ${when(0)} to ${when(src.hours - 1)}. ${Date.parse(src.fetched) ? `Downloaded ${F.t.format(new Date(src.fetched))}, ${F.full.format(new Date(src.fetched))}. ` : ''}${est ? `The ${est} are estimated. ` : ''}${web ? stale ? 'This page should get a new one about every three hours. Something may have stopped it.' : 'This page gets a new forecast about every three hours. Reload it to see the newest.' : 'Close the app and run Start.bat again for a newer forecast.'}</p>`
    : `<p class="old"><b>Sample forecast.</b> This is MET Norway's real wind and current for 16 to 18 November 2015. The gusts and waves are estimated. ${trouble ? 'Today\'s forecast could not be used: ' + html(trouble) : web ? 'Today\'s forecast has not reached this page yet. Reload it in a while.' : 'Run Start.bat while online to get today\'s forecast.'}</p>`)
    + (src.tide.length ? '<p>High and low water in Bergen: Kartverket. The stream in the narrow sounds follows the pilot book, Den norske los.</p>' : '<p class="old">No tide table was found, so the stream in the narrow sounds is only as good as the forecast.</p>') + '<p id="margin"></p>';
  margin();

  hire(); await ready; await document.fonts.load('700 14px "Schibsted Grotesk"').catch(() => {}); map.refresh(); whole(); map.setEnds(S.ends, S.names);
  $('loading').remove();
  $('askTrip').textContent = `${S.names[0]} to ${S.names[1]}. You can change the trip afterwards.`; const t = nowH();
  $('askNow').textContent = src.kind === 'live' ? `${hhmm(t)}, ${F.full.format(at(t))}` : `${hhmm(t)} on the sample day, 16 November 2015`;
  $('askNote').textContent = src.kind === 'live' ? '' : 'Today\'s forecast is not loaded, so the app shows a real one from 2015.';
  const ask = $('ask'); let picked = 'now'; for (const b of document.querySelectorAll('[data-ask]')) b.onclick = () => { picked = b.dataset.ask; ask.close(); };
  ask.addEventListener('close', () => { if (!S.mode) begin(picked); }); ask.showModal();
  window.ROUTE_APP = { S, team, src, get many() { return many; }, map, setTime, boat, whole, trip };                  // for the tests
})().catch(err => { const l = document.getElementById('loading'); if (l) l.innerHTML = '<p>The app could not start: ' + String(err.message).replace(/</g, '&lt;') + (location.protocol === 'file:' ? '<br>Use Microsoft Edge or Chrome, and unzip the whole folder first.</p>' : '<br>Reload the page. If that does not help, update your browser or try Chrome or Edge.</p>'); else console.error(err); });
