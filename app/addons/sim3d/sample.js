/* A trip to sail when the simulator is opened on its own, without the planner: Haugesund to Bergen on the sample day. It reads the planner's own chart and sample forecast. */
(function (SIM) {
  'use strict';
  const bytes = s => { s = atob(s); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }, unzip = async s => new Uint8Array(await new Response(new Blob([bytes(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  SIM.load = src => new Promise((ok, no) => { const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = () => no(new Error('A file of the app is missing: ' + src.split('/').pop())); document.head.append(t); });

  SIM.sampleTrip = async function (E) {
    for (const f of ['data/places.js', 'data/polars.js', 'data/chart.js', 'data/forecast-archive.js', 'js/tide.js', 'js/sea.js']) await SIM.load('../../' + f); await SIM.load('data/sample.js');
    const C = window.CHART, A = window.ARCHIVE, P = window.PLACES, S = window.SAMPLE, xy = p => [p[0] - C.west, C.north - p[1]], chart = { w: C.w, h: C.h, cell: C.cell, depth: E.unpackDepth(await unzip(C.depth), C.w, C.h) }, ints = async o => { const b = await unzip(o.data); return new Int16Array(b.buffer, b.byteOffset, b.length / 2); };
    const wind = E.unpackField(A.wind, await ints(A.wind), A.hours), current = E.unpackField(A.current, await ints(A.current), A.hours), bits = await unzip(A.current.have); current.have = Uint8Array.from({ length: current.nx * current.ny }, (_, i) => bits[i >> 3] >> (7 - (i & 7)) & 1);
    TIDE.correct(current, TIDE.check(A.tide), P.streams.map(z => ({ ...z, line: z.line.map(xy) })), P.springTide); const sea = SEASTATE.make({ ...chart, west: C.west, north: C.north }, wind, E.read, { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 }, null, null), colors = ['#C2007B', '#3E7FE0', '#0F7A3E', '#D07A00', '#5B3FA8'];
    await SIM.load('../../data/marks.js'); const plane = makePlane(GEO).make(['utm', C.west, C.north]), marks = await makeMarks({ PLANE: makePlane(GEO), base: '', near: window.MARKS }).around(plane, S.routes.map(r => r.points), 10);
    // ?ship=tanker or ?ship=fishing in the address: the same trip with a motor ship
    const kind = (location.search.match(/[?&]ship=(tanker|fishing)\b/) || [])[1];
    return { sample: true, from: S.from, to: S.to, start: Date.parse(A.start), t0: S.t0, zone: 'Europe/Oslo', plane: ['utm', C.west, C.north], chart, weather: { wind, current, gust: sea.gust, wave: sea.wave }, boat: { name: '', length: 10.7, mast: 17, draft: 1.9, engine: 5.5, tack: 60, reef1: 18, reef2: 24, percent: 85, polar: E.parsePolar(window.POLARS[0].csv), ship: kind && { type: kind } }, selected: 0, routes: S.routes.map((r, i) => ({ ...r, color: colors[i], ...(kind ? { hours: r.nm / (kind === 'tanker' ? 14 : 9) } : {}) })), marks, towns: P.labels.filter(q => q[3] === 't').map(q => { const end = q[0] === S.from ? 0 : q[0] === S.to ? S.routes[0].points.length - 1 : -1, [x, y] = end < 0 ? xy([q[1], q[2]]) : S.routes[0].points[end]; return { x, y, rank: { Bergen: 11, Haugesund: 9, Leirvik: 7 }[q[0]] || 3 }; }) };
  };
})(window.SIM = window.SIM || {});
