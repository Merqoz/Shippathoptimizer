/* The height of the water. No graphics in here.
 *
 * They are worked out from the nearest tide stations (data/tides.js): how high the sun and the moon lift the sea there. This works everywhere and without the internet. Between Bergen and Haugesund the
 * file also holds Kartverket's tide zones, one place for every 6 km: which station counts there, how much later the tide comes and how much higher or lower it goes.
 * In Norway Kartverket's service is asked as well, for at most three places on the route: measured heights up to now, and after that the forecast, which also holds what wind and air pressure do to the sea.
 * The difference between the two changes slowly from place to place, so it is laid over the whole route. The service is free and for everybody: ask it little, and one question at a time.
 *
 * Heights are in metres above the zero of the chart at the place. The depths in the chart are counted from that zero, so this is what you may add to them. */
(function (SIM) {
  'use strict';
  const H = 36e5, STEP = 6e5, EARTH = 111195, { RAD, clamp, wrap } = SIM, ASK = 'https://vannstand.kartverket.no/tideapi.php', NORWAY = (lat, lon) => lat > 57.8 && lat < 71.5 && lon > 4 && lon < 31.5 && (lat > 59 || lon < 11.3) && (lat > 63 || lon < 12.6);

  SIM.readTides = async T => { const s = atob(T.data), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return { names: T.names, zones: T.zones || [], list: JSON.parse(await new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).text()) }; };

  // metres between two places on the globe
  const apart = (a, b, c, d) => { const x = wrap(d - b) * Math.cos((a + c) / 2 * RAD), y = c - a; return Math.hypot(x, y) * EARTH; };

  /* How far it is by water from one place to another, in metres. The tide follows the water: on the other side of a headland it can be quite different.
   * Worked out on a net of squares around the route: the chart where it reaches, and outside of it a rough map of the world, if there is one. Land can be crossed, but it counts six times, because a rough map closes narrow sounds.
   * rough(grid, w, h, where): paints land (0) into the squares; where(longitude, latitude, out) gives the square. */
  async function byWater(chart, toLL, toXY, here, reach, rough) {
    const lat = here.map(p => p[0]), lon = here.map(p => here[0][1] + wrap(p[1] - here[0][1])), mid = (Math.min(...lat) + Math.max(...lat)) / 2, k = Math.max(0.08, Math.cos(mid * RAD)), pad = reach / EARTH, S = Math.max(-89, Math.min(...lat) - pad), N = Math.min(89, Math.max(...lat) + pad), W = Math.min(...lon) - pad / k, E = Math.max(...lon) + pad / k;
    const c = Math.max(150, Math.max((E - W) * k, N - S) * EARTH / 420), w = Math.ceil((E - W) * k * EARTH / c) + 1, h = Math.ceil((N - S) * EARTH / c) + 1, wet = new Uint8Array(w * h).fill(1), at = (la, lo) => [(wrap(lo - W - 180) + 180) * k * EARTH / c, (N - la) * EARTH / c];
    if (rough) for (const turn of [-360, 0, 360]) if (W < 180 + turn && E > -180 + turn) await rough(wet, w, h, (lo, la, o) => { o[0] = (lo + turn - W) * k * EARTH / c; o[1] = (N - la) * EARTH / c; });
    // the chart knows better. A square is open when any water runs through it
    const reachOf = Math.max(1, Math.round(c / chart.cell)), every = Math.max(1, Math.floor(reachOf / 8)); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const [x, y] = toXY(N - (j + 0.5) * c / EARTH, W + (i + 0.5) * c / EARTH / k), a = Math.floor(x / chart.cell - reachOf / 2), b = Math.floor(y / chart.cell - reachOf / 2); if (!(a > -reachOf && b > -reachOf && a < chart.w && b < chart.h)) continue; let any = 0, all = 0; for (let v = Math.max(0, b); v < Math.min(chart.h, b + reachOf) && !any; v += every) for (let u = Math.max(0, a); u < Math.min(chart.w, a + reachOf); u += every) { all++; if (chart.depth[v * chart.w + u]) { any = 1; break; } } if (all) wet[j * w + i] = any; }
    const BUCKETS = 48, seen = new Map(), spot = (x, y) => at(...toLL(x, y));
    /* from one place: a function that gives the way by water to any place on the flat map */
    return (la, lo) => {
      const [px, py] = at(la, lo), d = new Int32Array(w * h).fill(1e9), ring = Array.from({ length: BUCKETS }, () => []), i0 = clamp(Math.floor(px), 0, w - 1), j0 = clamp(Math.floor(py), 0, h - 1), out = Math.hypot(px - clamp(px, 0, w), py - clamp(py, 0, h)) * c, [X, Y] = toXY(la, lo);
      // begin in the nearest water
      let bi = i0, bj = j0; if (!wet[j0 * w + i0]) { let best = 1e9; const R = 10; for (let q = Math.max(0, j0 - R); q <= Math.min(h - 1, j0 + R); q++) for (let p = Math.max(0, i0 - R); p <= Math.min(w - 1, i0 + R); p++) if (wet[q * w + p]) { const e = Math.hypot(p - i0, q - j0); if (e < best) { best = e; bi = p; bj = q; } } }
      d[bj * w + bi] = 0; ring[0].push(bj * w + bi); for (let t = 0, idle = 0; idle < BUCKETS; t++) { const l = ring[t % BUCKETS]; if (!l.length) { idle++; continue; } idle = 0; ring[t % BUCKETS] = []; for (const m of l) { if (d[m] !== t) continue; const a = m % w, b = m / w | 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { if (!p && !q || a + p < 0 || b + q < 0 || a + p >= w || b + q >= h) continue; const z = m + q * w + p, n = t + (p && q ? 7 : 5) * (wet[z] ? 1 : 6); if (n < d[z]) { d[z] = n; ring[n % BUCKETS].push(z); } } } }
      return (x, y) => {
        const [u, v] = spot(x, y), i = clamp(Math.floor(u - 0.5), 0, w - 2), j = clamp(Math.floor(v - 0.5), 0, h - 2), f = clamp(u - 0.5 - i, 0, 1), g = clamp(v - 0.5 - j, 0, 1); let sum = 0, all = 0; for (const [p, q, s] of [[0, 0, (1 - f) * (1 - g)], [1, 0, f * (1 - g)], [0, 1, (1 - f) * g], [1, 1, f * g]]) { const m = (j + q) * w + i + p, a = s * (wet[m] ? 1 : 0.02) + 1e-6; sum += a * d[m]; all += a; }
        const straight = Math.hypot(x - X, y - Y); return Math.max(straight, out + sum / all * c / 5 * 0.96 - c);
      };
    };
  }

  // a smooth line through values an hour apart, read every ten minutes
  const smooth = (v, n) => { const o = new Float32Array(n), at = i => v[clamp(i, 0, v.length - 1)]; for (let k = 0; k < n; k++) { const i = Math.floor(k / 6), f = k / 6 - i, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); o[k] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); } return o; };

  /* Kartverket's heights for one place: { series (every ten minutes from "from"), name, until } or null. text: the answer of the service.
   * The table of the tide reaches as far as you like, the forecast some days. What wind and air pressure do after that is not known, so it fades away. */
  SIM.readLevels = function (text, from, n) {
    const hours = Math.ceil(n / 6) + 2, part = {}, get = k => { const a = new Float64Array(hours).fill(NaN); let many = 0; if (part[k]) for (const q of part[k].matchAll(/value="([-\d.]+)" time="([^"]+)"/g)) { const i = Math.round((Date.parse(q[2]) - from) / H); if (i >= 0 && i < hours) { a[i] = q[1] / 100; many++; } } return [a, many]; };
    for (const m of text.matchAll(/<data type="(\w+)"[^>]*>([\s\S]*?)<\/data>/g)) part[m[1]] = m[2]; const [tide] = get('prediction'), [seen, a] = get('observation'), [ahead, b] = get('forecast'); let hole = 0; for (let i = 0; i < hours; i++) if (Number.isNaN(tide[i])) { if (i > hours - 5 && i) tide[i] = tide[i - 1]; else if (++hole > 2 || !i) return null; else tide[i] = tide[i - 1]; }
    const push = new Float64Array(hours), known = i => !Number.isNaN(seen[i]) ? seen[i] - tide[i] : !Number.isNaN(ahead[i]) ? ahead[i] - tide[i] : NaN; let last = -1; for (let i = 0; i < hours; i++) { const v = known(i); if (Number.isNaN(v)) continue; for (let k = last + 1; k < i; k++) push[k] = last < 0 ? v * Math.exp((k - i) / 18) : push[last] + (v - push[last]) * (k - last) / (i - last); push[i] = v; last = i; } if (last >= 0) for (let k = last + 1; k < hours; k++) push[k] = push[last] * Math.exp((last - k) / 18);
    return { series: smooth(tide.map((v, i) => v + push[i]), n), name: (text.match(/<location name="([^"]*)"/) || [])[1], blown: a + b > 0, until: last < 0 ? 0 : from + last * H };
  };

  /* tides: from readTides, predictor: lib/neaps.js, chart, toLL, toXY: from metres to latitude and longitude and back, points: the places of the route, from, to: milliseconds.
   * ask(address): gives the text of a web page; leave it out to use the tide stations alone. rough: see byWater.
   * The height is worked out for stops along the route, some kilometres apart, and mixed between them. */
  SIM.makeTide = async function ({ tides, predictor, chart, toLL, toXY, points, from, to, ask, rough }) {
    from = Math.floor(from / H) * H - 9 * H; const n = Math.ceil((to - from) / STEP) + 6 * 20; let run = 0; const along = points.map((p, i) => i ? run += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), spot = s => { let i = 0; while (i < along.length - 2 && along[i + 1] < s) i++; const f = clamp((s - along[i]) / (along[i + 1] - along[i] || 1), 0, 1); return [points[i][0] + (points[i + 1][0] - points[i][0]) * f, points[i][1] + (points[i + 1][1] - points[i][1]) * f]; };
    const many = points.length < 2 || !run ? 1 : clamp(Math.ceil(run / 6000) + 1, 2, 24), at0 = Array.from({ length: many }, (_, i) => many < 2 ? points[0] : spot(run * i / (many - 1))), coast = chart.world ? 'mhws' : 'mhw';
    // a place with a known tide: a station, or a place in one of Kartverket's zones (late: minutes, k: how much higher, counted from the lowest tide)
    const places = [...tides.list.map((s, i) => ({ i, late: 0, k: 1, lat: s[2], lon: s[3] })), ...tides.zones.map(z => ({ i: z[0], late: z[1], k: z[2], lat: z[3], lon: z[4], zone: true }))], close = (lat, lon) => places.map(p => [apart(lat, lon, p.lat, p.lon), p]).filter(q => q[0] < 9e5).sort((a, b) => a[0] - b[0]).slice(0, 8);
    const here = at0.map(p => toLL(...p)), lists = here.map(p => close(...p)), reach = clamp(Math.max(0, ...lists.map(l => l.length ? l[Math.min(3, l.length - 1)][0] : 0)) * 1.25 + 2e4, 6e4, 9e5), way = await byWater(chart, toLL, toXY, here, reach, rough);
    function know(p) {
      if (p.series) return p; const s = tides.list[p.i], q = s[6], parts = []; for (let k = 0; k < q.length; k += 3) parts.push({ name: tides.names[q[k]], amplitude: q[k + 1] / 1000, phase: q[k + 2] / 10 }); const [hat, mhws, mhw, lat, zero] = s[4].map(v => v / 100), low = lat - zero, up = v => low + p.k * (v - zero - low), t = from - p.late * 6e4, v = predictor.createTidePredictor(parts).getTimelinePrediction({ start: new Date(t), end: new Date(t + n * STEP), timeFidelity: STEP / 1000 });
      return Object.assign(p, { name: s[0], series: Float32Array.from({ length: n }, (_, i) => up(v[i].level)), msl: up(0), mhw: up(mhw), mhws: up(mhws), low, hat: up(hat), zero: s[5] });
    }
    const weigh = (d, more, power) => { let all = 0; const w = d.map(m => { const v = 1 / Math.pow(m / 1000 + more, power); all += v; return v; }); return w.map(v => v / all); }, sum = (list, w, k) => list.reduce((a, s, i) => a + s[k] * w[i], 0);
    function stop(x, y, lat, lon, list) {
      if (!list.length) return null; const d = way(lat, lon), near = list.map(([, p]) => [d(...toXY(p.lat, p.lon)), know(p)]).sort((a, b) => a[0] - b[0]).slice(0, 4), w = weigh(near.map(q => q[0]), 1.5, 2.6), l = near.map(q => q[1]), series = new Float32Array(n); l.forEach((p, i) => { for (let k = 0; k < n; k++) series[k] += w[i] * p.series[k]; });
      return { x, y, lat, lon, d, series, msl: sum(l, w, 'msl'), high: sum(l, w, coast), low: sum(l, w, 'low'), hat: sum(l, w, 'hat'), name: l[0].name, zone: !!l[0].zone, zero: l[0].zero, far: near[0][0], from: near };
    }
    const stops = at0.map((p, i) => stop(...p, ...here[i], lists[i])).filter(Boolean), live = []; if (!stops.length) return null;
    if (ask) {
      const inside = stops.filter(s => NORWAY(s.lat, s.lon)), pick = inside.length > 2 && run > 4e4 ? [inside[0], inside[inside.length - 1], inside[inside.length >> 1]] : inside.length > 1 && run > 1.2e4 ? [inside[0], inside[inside.length - 1]] : inside.slice(0, 1), time = t => new Date(t).toISOString().slice(0, 16);
      for (const s of pick) try { const r = SIM.readLevels(await ask(`${ASK}?lat=${s.lat.toFixed(4)}&lon=${s.lon.toFixed(4)}&fromtime=${time(from)}&totime=${time(from + n * STEP + 2 * H)}&datatype=all&refcode=cd&place=&file=&lang=en&interval=60&dst=0&tzone=0&tide_request=locationdata`), from, n); if (r) live.push({ ...r, d: s.d, more: r.series.map((v, k) => v - s.series[k]) }); } catch { break; }
    }
    let seat = null; const at = (x, y) => {
      if (seat && Math.hypot(x - seat.x, y - seat.y) < 60) return seat; if (Math.min(...stops.map(s => Math.hypot(s.x - x, s.y - y))) > 12000) { const [lat, lon] = toLL(x, y), s = stop(x, y, lat, lon, close(lat, lon)); if (s) stops.push(s); }      // you sail somewhere else
      const w = weigh(stops.map(s => s.d(x, y)), 0.8, 3), v = live.length ? weigh(live.map(s => s.d(x, y)), 4, 2) : [], big = stops[w.indexOf(Math.max(...w))]; return seat = { x, y, w, v, msl: sum(stops, w, 'msl'), high: sum(stops, w, 'high'), low: sum(stops, w, 'low'), hat: sum(stops, w, 'hat'), main: big, call: live.length ? live[v.indexOf(Math.max(...v))] : null };
    };
    const read = (s, ms) => { const k = clamp((ms - from) / STEP, 0, n - 1.001), i = Math.floor(k), f = k - i; let a = 0; for (let q = 0; q < s.w.length; q++) a += s.w[q] * (stops[q].series[i] * (1 - f) + stops[q].series[i + 1] * f); for (let q = 0; q < s.v.length; q++) a += s.v[q] * (live[q].more[i] * (1 - f) + live[q].more[i + 1] * f); return a; };
    return {
      stops, live, from, until: from + (n - 1) * STEP,
      /* level: now. high: the coast line of the chart lies at this height (mean high water). low, hat: the lowest and the highest that sun and moon can bring. msl: the middle */
      at(x, y, ms) { const s = at(x, y); return { level: read(s, ms), high: s.high, low: s.low, hat: s.hat, msl: s.msl }; },
      // everything for the card: the curve from "back" hours ago to "on" hours ahead, and the times of high and low water
      card(x, y, ms, back = 6, on = 18) {
        const s = at(x, y), a = Math.max(from, ms - back * H), b = Math.min(from + (n - 1) * STEP, ms + on * H), line = [], turns = []; for (let t = Math.ceil(a / STEP) * STEP; t <= b; t += STEP) line.push([t, read(s, t)]);
        for (let i = 3; i + 3 < line.length; i++) { const v = line[i][1]; let top = true, low = true; for (let k = 1; k <= 9; k++) for (const q of [line[i - k], line[i + k]]) { if (!q) continue; if (q[1] > v || q[1] === v && q[0] < line[i][0]) top = false; if (q[1] < v || q[1] === v && q[0] < line[i][0]) low = false; } if (top || low) { const p = line[i - 1][1], r = line[i + 1][1], c = p - 2 * v + r, m = c ? clamp((p - r) / (2 * c), -0.5, 0.5) : 0; turns.push([line[i][0] + m * STEP, v - (p - r) * m / 4, top]); } }
        const now = read(s, ms), c = s.call, m = s.main; return { now, rise: (read(s, ms + 6e5) - read(s, ms - 6e5)) * 3, line, turns, next: turns.filter(q => q[0] > ms + 6e4), msl: s.msl, low: s.low, hat: s.hat, name: c ? c.name : m.name, live: !!c, blown: !!c && c.blown && ms < c.until + 9 * H, zone: m.zone, far: m.far + Math.hypot(m.x - x, m.y - y) * (m.zone ? 0 : 1), zero: m.zero || '' };
      }
    };
  };
})(typeof window === 'undefined' ? (global.SIM = global.SIM || {}) : (window.SIM = window.SIM || {}));
