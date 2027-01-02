/* The boat panel: photo, details, polar diagram, and adding a polar from a CSV file or from a picture of the graph. Everything stays on this computer. */
function makeBoat(use) {
  'use strict';
  const { E, store, changed, SHIPS } = use;
  const $ = id => document.getElementById(id), html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), num = (e, d) => { const v = parseFloat(e.value); return Math.max(+e.min, Math.min(+e.max, Number.isFinite(v) ? v : d)); };
  const PICTURE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|heic|heif|tiff?)$/i, isPicture = f => /^image\//.test(f.type) || PICTURE.test(f.name || '');
  const polars = [...window.POLARS, ...store.get('boats', [])], own = window.POLARS.length; let which = Math.min(polars.length - 1, store.get('boat', 0)), polar, now = null; try { polar = E.parsePolar(polars[which].csv); } catch { which = 0; polar = E.parsePolar(polars[0].csv); }

  /* ---------- details ---------- */
  const HOW = ['tack', 'engine', 'least', 'reef1', 'reef2', 'room'], facts = { name: '', type: '', notes: '', length: 10.7, draft: 1.9, tack: 60, engine: 5.5, least: 3, reef1: 18, reef2: 24, room: 300, ...store.get('facts', {}) }; for (const k of ['name', 'type', 'notes', 'length', 'draft', ...HOW]) $(k).value = facts[k];
  $('mast').value = store.get('mast', 17); $('percent').value = store.get('percent', 85);
  const val = k => num($(k), +$(k).defaultValue);

  /* ---------- the type of boat: a sailboat, or a motor ship with her own numbers (js/ship.js). Each type remembers what was typed for it ---------- */
  const SAIL = { least: { length: [4, 60], draft: [0.3, 8], mast: [5, 60], engine: [0, 15] }, tanker: { length: [60, 340], beam: [10, 62], draft: [3, 23], mast: [15, 75], engine: [6, 20] }, fishing: { length: [7, 40], beam: [2.4, 12], draft: [1, 6.5], mast: [4, 25], engine: [4, 14] } };
  $('engineBox').dataset.sail = $('engineBox').title; let kind = store.get('kind', 'sail'), made = null; if (!SHIPS.TYPES[kind]) kind = 'sail'; const isShip = () => kind !== 'sail', KEEP = { length: 'length', beam: 'beam', draft: 'draft', mast: 'height', engine: 'speed' };
  function dress() {
    document.body.classList.toggle('ship', isShip()); document.body.classList.toggle('large', isShip() && !!SHIPS.TYPES[kind].large); for (const b of document.querySelectorAll('#kind button')) b.setAttribute('aria-pressed', b.dataset.kind === kind); const T = SHIPS.TYPES[kind], own = isShip() ? { name: '', type: T.what, notes: '', room: T.large ? 500 : 300, ...T, ...store.get('ship-' + kind, {}) } : null;
    for (const [k, [lo, hi]] of Object.entries(SAIL[isShip() ? kind : 'least'])) { $(k).min = lo; $(k).max = hi; } $('mastName').textContent = isShip() ? 'Height' : 'Mast height'; $('engineName').textContent = isShip() ? 'Cruise speed' : 'Engine speed'; $('engineBox').title = isShip() ? 'What she sails on a calm day. The engine gives the power for that speed all the way, so wind and waves from ahead make her slower.' : $('engineBox').dataset.sail; $('name').placeholder = isShip() ? 'Name of the ship' : 'Name of your boat'; $('type').placeholder = isShip() ? 'Type' : 'Type, for example Bavaria 36'; $('notes').placeholder = isShip() ? 'Notes: cargo, call sign, pilot' : 'Notes: sail number, call sign, sails, engine';
    if (own) { for (const k in KEEP) $(k).value = own[KEEP[k]]; for (const k of ['name', 'notes', 'room']) $(k).value = own[k]; $('type').value = own.kindOf === undefined ? T.what : own.kindOf; } else { for (const k of ['name', 'type', 'notes', 'length', 'draft', ...HOW]) $(k).value = facts[k]; $('mast').value = store.get('mast', 17); } made = null; if (isShip()) curve();
  }
  // the ship as the calculation wants her. Her engine and what stands above the water follow from her size
  const spec = () => ({ type: kind, length: val('length'), beam: val('beam'), draft: val('draft'), height: val('mast'), speed: val('engine') }), ship = () => { if (!isShip()) return null; const key = JSON.stringify(spec()); if (!made || made.key !== key) { made = SHIPS.make(spec()); made.key = key; } return made; };
  // the power that each speed takes: on a calm day, and in wind and sea from ahead
  function curve() {
    const z = ship(), W = 320, H = 168, l = 40, b = 26, top = Math.min(z.max * 1.06, z.power(z.speed * 1.28)), v0 = Math.max(1, z.speed * 0.45), v1 = z.speed * 1.22, X = v => l + (v - v0) / (v1 - v0) * (W - l - 8), Y = p => H - b - p / top * (H - b - 10), mega = z.max > 2000, kw = p => mega ? (p / 1000).toFixed(1) : Math.round(p / 10) * 10, hard = z.large ? [25, 2.5] : [20, 1.5], line = (...w) => { const p = []; for (let v = v0; v <= v1; v += (v1 - v0) / 60) { const q = z.power(v, ...w); if (q > top) break; p.push(`${X(v).toFixed(1)} ${Y(q).toFixed(1)}`); } return 'M' + p.join('L'); }, step = mega ? 2000 * Math.ceil(top / 2000 / 5) : 50 * Math.ceil(top / 250), marks = []; for (let p = step; p < top; p += step) marks.push(p); const ticks = []; for (let v = Math.ceil(v0 / 2) * 2; v < v1; v += 2) ticks.push(v);
    $('curve').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Power of the engine for each speed, on a calm day and in wind and waves from ahead"><g stroke="#DDE2E6">${marks.map(p => `<path d="M${l} ${Y(p).toFixed(1)}H${W - 8}"/>`).join('')}</g><g font-family="Schibsted Grotesk, sans-serif" font-size="11.5" fill="#5C6770">${marks.map(p => `<text x="${l - 6}" y="${(Y(p) + 4).toFixed(1)}" text-anchor="end">${kw(p)}</text>`).join('')}${ticks.map(v => `<text x="${X(v).toFixed(1)}" y="${H - 11}" text-anchor="middle">${v}</text>`).join('')}<text x="${W - 8}" y="${H - 0.5}" text-anchor="end">knots</text><text x="2" y="9">${mega ? 'MW' : 'kW'}</text></g><path d="M${l} ${Y(0)}H${W - 8}" stroke="#000"/>
${z.max < top ? `<path d="M${l} ${Y(z.max).toFixed(1)}H${W - 8}" stroke="#B23A00" stroke-dasharray="4 3"/><text x="${l + 4}" y="${(Y(z.max) + 13).toFixed(1)}" font-size="11.5" font-family="Schibsted Grotesk, sans-serif" fill="#B23A00">all that the engine has</text>` : ''}<path d="${line(...[hard[0], 0, hard[1]])}" fill="none" stroke="#B23A00" stroke-width="2"/><path d="${line()}" fill="none" stroke="#00688A" stroke-width="2.4"/><circle cx="${X(z.speed).toFixed(1)}" cy="${Y(z.usual).toFixed(1)}" r="4.5" fill="#C2007B" stroke="#fff" stroke-width="1.5"/></svg>`;
    const burn = z.burn(z.usual), slow = z.speedAt(z.usual, hard[0], 0, hard[1]); $('curveText').innerHTML = `<b style="color:#00688A">Calm day:</b> ${z.speed} kn takes ${mega ? (z.usual / 1000).toFixed(1) + ' MW' : Math.round(z.usual) + ' kW'} of ${mega ? (z.max / 1000).toFixed(1) + ' MW' : Math.round(z.max) + ' kW'} and burns ${burn > 400 ? (burn / 1000).toFixed(2) + ' tonnes' : Math.round(burn / SHIPS.FUEL.density) + ' litres'} of fuel an hour.${z.usual >= z.max * 0.999 ? ' That is all her engine can give.' : ''}<br><b style="color:#B23A00">${hard[0]} kn and ${hard[1]} m from ahead:</b> the same power gives ${slow.toFixed(1)} kn.`;
  }
  for (const b of document.querySelectorAll('#kind button')) b.onclick = () => { if (kind === b.dataset.kind) return; kind = b.dataset.kind; store.set('kind', kind); dress(); picture(); changed(true); };

  const save = () => {
    if (isShip()) { const o = { name: $('name').value, kindOf: $('type').value, notes: $('notes').value, room: val('room') }; for (const k in KEEP) o[KEEP[k]] = val(k); store.set('ship-' + kind, o); if (made === null || made.key !== JSON.stringify(spec())) curve(); return; }
    for (const k of ['name', 'type', 'notes']) facts[k] = $(k).value; for (const k of ['length', 'draft', ...HOW]) facts[k] = val(k); store.set('facts', facts); };
  for (const k of ['name', 'type', 'notes']) $(k).oninput = save;
  for (const k of ['length', 'beam', 'draft', 'mast']) $(k).onchange = () => { $(k).value = val(k); save(); if (!isShip()) store.set('mast', val('mast')); picture(); if (k !== 'length' || isShip()) changed(); };
  for (const k of HOW) $(k).onchange = () => { $(k).value = val(k); save(); changed(); };
  $('percent').onchange = () => { $('percent').value = val('percent'); store.set('percent', val('percent')); draw(); changed(); };

  /* ---------- photo, or a drawing to scale while there is none, with as much sail as is up at the hour on the time scale ---------- */
  const photos = () => isShip() ? 'photo-' + kind : 'photo', photo = () => store.get(photos(), null); let sails = {}; function picture() {
    const p = photo(), pic = $('pic'); $('noPhoto').hidden = !p; $('addPhoto').textContent = p ? 'Change photo' : 'Add a photo'; if (p) { pic.innerHTML = '<img alt="Your boat">'; pic.firstChild.src = p; } else pic.innerHTML = BOATS.side({ length: val('length'), mast: val('mast'), draft: val('draft'), height: pic.clientHeight || 140, ship: isShip() && kind, ...sails });
  }
  { let was = 0; new ResizeObserver(() => { const h = $('pic').clientHeight; if (h !== was) { was = h; if (!photo()) picture(); } }).observe($('pic')); }
  const load = f => new Promise((ok, no) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This picture could not be opened. Save it as JPG or PNG and try again.')); i.src = u; });
  function paint(i, most) { const w = i.naturalWidth || i.width || 1200, h = i.naturalHeight || i.height || 900, k = Math.min(1, most / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return c; }
  async function setPhoto(f) { try { store.set(photos(), paint(await load(f), 1000).toDataURL('image/jpeg', 0.84)); picture(); note(''); } catch (e) { note(e.message); } }
  $('addPhoto').onclick = () => $('photoFile').click(); $('photoFile').onchange = () => { const f = $('photoFile').files[0]; $('photoFile').value = ''; if (f) setPhoto(f); }; $('noPhoto').onclick = () => { store.set(photos(), null); picture(); }; dress();

  /* ---------- polar ---------- */
  const note = t => { $('polarNote').textContent = t; };
  function list() { $('polar').innerHTML = polars.map((b, i) => `<option value="${i}">${html(b.name)}</option>`).join(''); $('polar').value = which; $('drop').hidden = which < own; }
  function choose(i, quiet) { which = i; polar = E.parsePolar(polars[i].csv); store.set('boat', i); list(); draw(); if (!quiet) changed(); }
  function add(name, csv) {
    E.parsePolar(csv); const old = polars.findIndex((b, i) => i >= own && b.name === name); if (old >= 0) polars[old] = { name, csv }; else polars.push({ name, csv }); store.set('boats', polars.slice(own)); choose(old >= 0 ? old : polars.length - 1);
    note(`Using ${name}: ${polar.tws.length} wind speeds from ${polar.tws[0]} to ${polar.tws[polar.tws.length - 1]} kn, top speed ${Math.max(...polar.v.flat()).toFixed(1)} kn.`);
  }
  $('polar').onchange = () => { note(''); choose(+$('polar').value); };
  $('drop').onclick = () => { polars.splice(which, 1); store.set('boats', polars.slice(own)); note('Removed.'); choose(0); };
  $('csv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([POLAR.csv(polar)], { type: 'text/csv' })); a.download = polars[which].name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  function draw() { POLAR.rose($('rose'), polar, val('percent'), now); }
  const point = a => a < 50 ? 'close-hauled' : a < 80 ? 'close reach' : a < 100 ? 'beam reach' : a < 150 ? 'broad reach' : 'running before the wind';
  const up = b => !b || !val('reef1') ? '' : ['all sail up', 'first reef', 'second reef'][b.reef || 0] + (b.half && b.reef !== 2 ? ', foresail half in' : '');
  function live(b, wind, beating) {
    now = b && b.side < 4 ? { twa: b.twa, side: b.side, port: b.port, tws: wind, stw: b.stw } : null; draw();
    const z = !b ? {} : b.side > 2 ? { none: true } : { reef: b.reef || 0, half: !!b.half }; if (JSON.stringify(z) !== JSON.stringify(sails)) { sails = z; if (!photo()) picture(); }
    $('roseText').innerHTML = !b ? '' : b.side === 4 ? `<b>In harbour</b><br>${b.until}` : b.side === 3 ? `<b>Under engine</b><br>${b.stw.toFixed(1)} kn, sails down` : `<b>${beating ? 'Tacking towards the wind' : point(b.twa)[0].toUpperCase() + point(b.twa).slice(1)}</b>${up(b) ? ', ' + up(b) : ''}<br>${b.stw.toFixed(1)} kn, wind ${Math.round(b.twa)}° on the ${b.side ? 'starboard' : 'port'} side`;
  }
  new ResizeObserver(draw).observe($('rose'));

  /* large view with the numbers */
  let turn = null; const table = () => { $('bigTable').innerHTML = `<thead><tr><th scope="col">Wind angle</th>${polar.tws.map(t => `<th scope="col">${t} kn</th>`).join('')}</tr></thead><tbody>${polar.twa.map((a, i) => `<tr><th scope="row">${a}°</th>${polar.v[i].map(v => `<td>${v.toFixed(1)}</td>`).join('')}</tr>`).join('')}</tbody>`; };
  $('big').onclick = $('rose').onclick = () => { $('bigName').textContent = polars[which].name; table(); $('polarView').showModal(); turn = null; POLAR.large($('bigRose'), polar, 100, null); $('bigText').textContent = 'Point at the graph to read the speeds.'; };
  $('bigRose').onpointermove = e => { const r = $('bigRose').getBoundingClientRect(), a = $('bigRose').angle && $('bigRose').angle(e.clientX - r.left, e.clientY - r.top); if (a === turn) return; turn = a; POLAR.large($('bigRose'), polar, 100, a); $('bigText').textContent = a === null ? 'Point at the graph to read the speeds.' : `${a}° to the wind: ` + polar.tws.map((t, i) => `${POLAR.speed(polar, t, a).toFixed(1)}${i ? '' : ' kn'} in ${t}${i ? '' : ' kn of wind'}`).join(', ') + '.'; };
  $('bigClose').onclick = () => $('polarView').close();

  /* ---------- a file or picture arrives: button, drop or paste ---------- */
  async function take(f, as) {
    if (isPicture(f)) { if (as === 'photo') return setPhoto(f); if (as === 'polar') return graph(f); $('whatPic').src = URL.createObjectURL(f); $('what').showModal(); $('whatGraph').onclick = () => { $('what').close(); graph(f); }; $('whatPhoto').onclick = () => { $('what').close(); setPhoto(f); }; return; }
    if (/\.pdf$/i.test(f.name)) return note('PDF files cannot be read directly. Open the PDF, press Windows + Shift + S, mark the graph, then come back here and press Ctrl+V.');
    if (/\.(xlsx?|ods|numbers)$/i.test(f.name)) return note('Save the sheet as a CSV file first, then add it here.');
    try { add((f.name || 'My polar').replace(/\.[^.]+$/, ''), await f.text()); } catch (e) { note(`${f.name} could not be used. ${e.message} The file typical-35ft.csv in the polars folder shows a layout that works.`); }
  }
  $('load').onclick = () => $('file').click(); $('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) take(f, 'polar'); };
  $('whatNo').onclick = () => $('what').close();
  document.addEventListener('paste', e => { const f = [...(e.clipboardData && e.clipboardData.files || [])][0]; if (f && !document.querySelector('dialog[open]')) { e.preventDefault(); take(f); } });
  let deep = 0; const files = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files'), away = () => { deep = 0; $('dropHere').hidden = true; };
  addEventListener('dragenter', e => { if (files(e)) { e.preventDefault(); deep++; if (!document.querySelector('dialog[open]')) $('dropHere').hidden = false; } }); addEventListener('dragover', e => { if (files(e)) e.preventDefault(); }); addEventListener('dragleave', e => { if (files(e) && --deep <= 0) away(); });
  addEventListener('drop', e => { if (!files(e)) return; e.preventDefault(); const z = e.target.closest && e.target.closest('[data-drop]'), f = e.dataTransfer.files[0]; away(); if (f && !document.querySelector('dialog[open]')) take(f, z ? z.dataset.drop : undefined); });

  /* ---------- reading a graph: the picture with what was found drawn on top, open for correction ---------- */
  const COLORS = ['#C2007B', '#0067C5', '#0F7A3E', '#D07A00', '#5B3FA8', '#00808A', '#B3401F', '#4B5563', '#8A6D00', '#D6408F']; let G = null;
  const resize = (c, k, x0 = 0, y0 = 0, w = c.width, h = c.height) => { const b = document.createElement('canvas'), x = b.getContext('2d', { willReadFrequently: true }); b.width = Math.round(w * k); b.height = Math.round(h * k); x.imageSmoothingQuality = 'high'; x.drawImage(c, x0, y0, w, h, 0, 0, b.width, b.height); return b; };
  // cut away empty margins, so the graph itself is as large as possible
  function tight(c) {
    const { ink } = GRAPH.ground(c.getContext('2d').getImageData(0, 0, c.width, c.height)), w = c.width, h = c.height, row = new Uint32Array(h), col = new Uint32Array(w); for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) if (ink[p] > 45) { row[y]++; col[x]++; }
    const ends = a => { let i = 0, j = a.length - 1; while (i < j && a[i] < 2) i++; while (j > i && a[j] < 2) j--; return [i, j]; }, [y0, y1] = ends(row), [x0, x1] = ends(col), m = Math.round(0.03 * Math.max(x1 - x0, y1 - y0)) + 8, a = Math.max(0, x0 - m), b = Math.max(0, y0 - m), W = Math.min(w, x1 + m) - a, H = Math.min(h, y1 + m) - b; return W > 120 && H > 120 && W * H < 0.92 * w * h ? resize(c, 1, a, b, W, H) : c;
  }
  async function graph(f) {
    let c; try { c = tight(paint(await load(f), 2600)); if (Math.max(c.width, c.height) > 1500) c = resize(c, 1500 / Math.max(c.width, c.height)); } catch (e) { return note(e.message); }
    const me = G = { pic: c, fix: {}, gone: [], typed: {}, q: null }; $('graphUnit').value = 'kn'; $('graphHalf').hidden = true; $('graphName').value = !f.name || /^image\.\w+$/i.test(f.name) ? 'My polar' : f.name.replace(/\.[^.]+$/, ''); $('graphText').textContent = 'Reading the graph. This takes a few seconds.'; $('graphLines').innerHTML = ''; $('graphUse').disabled = true; $('graph').showModal(); sketch();
    // a small picture is read twice, as it is and enlarged, unless the first try leaves no doubt
    const sure = q => !q.lines.length ? 0 : (q.sureSpeed ? 2.5 : 0) + (q.sureSpeed ? 1.5 : 0.6) * q.lines.filter(l => l.sure).length / q.lines.length + (q.lines.length > 1 && q.lines.length < 13 ? 1 : 0) + Math.min(1, q.merit / 3) * 0.5; let best = null;
    for (const k of Math.max(c.width, c.height) < 900 ? [1, 2] : [1]) {
      await new Promise(r => setTimeout(r, 60)); if (G !== me) return; let pic = k > 1 ? resize(c, k) : c, img = pic.getContext('2d').getImageData(0, 0, pic.width, pic.height); const flat = GRAPH.straighten(img);
      if (flat) { pic = document.createElement('canvas'); pic.width = flat.width; pic.height = flat.height; pic.getContext('2d').putImageData(new ImageData(flat.data, flat.width, flat.height), 0, 0); img = flat; }
      const q = GRAPH.read(img), v = sure(q); if (!best || v > best.v + 0.15) best = { pic, img, q, v }; if (v > 4.7) break;
    }
    me.pic = best.pic; me.img = best.img; read(best.q);
  }
  function read(first) {
    if (!G) return; const q = first || GRAPH.read(G.img, G.fix), at90 = l => l.r[Math.min(l.r.length - 1, Math.max(0, Math.round((100 - l.from) * 2)))]; const asked = l => { const p = (G.fix.add || []).length && GRAPH.path(q, l); return !!p && G.fix.add.some(([x, y]) => p.some(([a, b]) => Math.hypot(a - x, b - y) < 6)); }, same = (r, l) => Math.abs(r - at90(l)) < 0.012 * q.ring + 1.5; for (const l of q.lines) if (asked(l)) G.gone = G.gone.filter(r => !same(r, l)); q.lines = q.lines.filter(l => !G.gone.some(r => same(r, l))); q.lines.forEach(l => { l.key = at90(l); const t = Object.keys(G.typed).find(k => Math.abs(k - l.key) < 0.01 * q.ring + 1); if (t !== undefined) { l.wind = G.typed[t]; l.sure = true; } }); G.q = q;
    if (first || !G.fix.speed) $('graphSpeed').value = q.speed; $('graphSpeed').classList.toggle('check', !q.sureSpeed && !G.fix.speed); $('graphHalf').hidden = !q.both; $('graphSide').value = q.side; rows(); sketch();
  }
  function rows() {
    const q = G.q, kn = +$('graphSpeed').value / q.ring; say();
    $('graphLines').innerHTML = q.lines.map((l, i) => `<li><i style="background:${COLORS[i % COLORS.length]}">${i + 1}</i><label>wind <input type="number" min="1" max="70" step="1" value="${l.wind}" data-line="${i}" class="${l.sure ? '' : 'check'}"></label><span>up to ${(Math.max(...l.r) * kn).toFixed(1)} kn</span><button type="button" data-gone="${i}" aria-label="Remove line ${i + 1}">Remove</button></li>`).join('');
  }
  function say() {
    const q = G.q, n = q.lines.length, begin = Math.min(...q.lines.map(l => l.from)), hid = q.lines.map((l, i) => l.from > begin + 9 ? i + 1 : 0).filter(Boolean), unsure = q.lines.filter(l => !l.sure).length; $('graphUse').disabled = !n;
    $('graphText').textContent = q.problem === 'none' ? 'No polar graph was found in this picture. If there is one, drag the cross to its centre and the ring to one of its circles.' : !n ? 'No speed lines were found. Drag the cross to the centre of the graph and the ring to one of its circles, or click on a line.' : n > 16 ? `Found ${n} lines, which is a lot. Is the cross on the centre of the graph? Drag it there if not, and remove the lines that are wrong.` : `Found ${n} ${n === 1 ? 'line' : 'lines'}. Compare them with your graph, then check the numbers${unsure || !q.sureSpeed && !G.fix.speed ? '. Yellow ones could not be read from the picture' : ''}.${hid.length ? ` ${hid.length > 3 ? 'Several lines are' : hid.length > 1 ? 'Lines ' + hid.slice(0, -1).join(', ') + ' and ' + hid[hid.length - 1] + ' are' : 'Line ' + hid[0] + ' is'} hidden close to the wind; that part follows the lines beside ${hid.length > 1 ? 'them' : 'it'}.` : ''}${new Set(q.lines.map(l => l.wind)).size < n ? ' Lines with the same wind speed are joined: the faster one counts.' : ''}`;
  }
  $('graphLines').oninput = e => { const i = e.target.dataset.line; if (i === undefined) return; const l = G.q.lines[i]; l.wind = +e.target.value; l.sure = true; e.target.classList.remove('check'); G.typed[l.key] = l.wind; say(); };
  $('graphLines').onclick = e => { const i = e.target.dataset.gone; if (i === undefined) return; const l = G.q.lines[i], p = GRAPH.path(G.q, l); G.gone.push(l.key); G.fix.add = (G.fix.add || []).filter(([x, y]) => !p.some(([a, b]) => Math.hypot(a - x, b - y) < 6)); G.q.lines.splice(i, 1); rows(); sketch(); };
  $('graphSide').onchange = () => { G.fix.side = +$('graphSide').value; G.gone = []; G.typed = {}; G.fix.add = []; $('graphText').textContent = 'Reading again'; setTimeout(() => read(false), 20); };
  $('graphSpeed').oninput = () => { G.fix.speed = +$('graphSpeed').value || undefined; $('graphSpeed').classList.remove('check'); rows(); };
  function sketch() {
    const c = $('graphPic'), box = c.parentElement.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), k = Math.min(box.width / G.pic.width, box.height / G.pic.height), w = G.pic.width * k, h = G.pic.height * k; c.style.width = w + 'px'; c.style.height = h + 'px'; c.width = w * d; c.height = h * d; G.k = k; const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(G.pic, 0, 0, w, h);
    const q = G.q; if (!q) return; x.fillStyle = 'rgba(255,255,255,.42)'; x.fillRect(0, 0, w, h); x.lineJoin = x.lineCap = 'round';
    q.lines.forEach((l, i) => { const p = GRAPH.path(q, l); x.beginPath(); p.forEach(([a, b], j) => { if (j) x.lineTo(a * k, b * k); else x.moveTo(a * k, b * k); }); x.strokeStyle = '#fff'; x.lineWidth = 4.5; x.stroke(); x.strokeStyle = COLORS[i % COLORS.length]; x.lineWidth = 2.5; x.stroke(); });
    q.lines.forEach((l, i) => { const p = GRAPH.path(q, l), [a, b] = p[Math.min(p.length - 1, Math.round(p.length * (0.42 + 0.075 * (i % 6))))]; x.beginPath(); x.arc(a * k, b * k, 9, 0, 7); x.fillStyle = COLORS[i % COLORS.length]; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#fff'; x.font = '700 11px "Schibsted Grotesk", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(i + 1, a * k, b * k + 0.5); });
    const a = q.cx * k, b = q.cy * k, r = q.ring * k; x.lineWidth = 2; x.setLineDash([7, 5]); x.strokeStyle = '#C2007B'; x.beginPath(); x.arc(a, b, r, 0, 7); x.stroke(); x.setLineDash([]); x.beginPath(); x.moveTo(a - 12, b); x.lineTo(a + 12, b); x.moveTo(a, b - 12); x.lineTo(a, b + 12); x.lineWidth = 3; x.stroke();
    // three things to take hold of: the centre, the ring, and straight into the wind
    const e = [a + q.side * r * Math.SQRT1_2, b - r * Math.SQRT1_2], o = q.tilt * Math.PI / 180, z = [a + Math.sin(o) * r, b - Math.cos(o) * r]; x.setLineDash([7, 5]); x.lineWidth = 2; x.beginPath(); x.moveTo(a, b); x.lineTo(...z); x.stroke(); x.setLineDash([]);
    for (const [u, v] of [[a, b], e, z]) { x.beginPath(); x.arc(u, v, 7, 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 3; x.stroke(); } G.handle = e; G.zero = z;
    x.font = '700 13px "Schibsted Grotesk", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'middle'; x.lineWidth = 4; x.strokeStyle = '#fff'; x.strokeText('0°', z[0] + 12, z[1] + 1); x.fillStyle = '#C2007B'; x.fillText('0°', z[0] + 12, z[1] + 1);
  }
  let grip = null; const spot = e => { const r = $('graphPic').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  $('graphPic').onpointerdown = e => { if (!G || !G.q) return; const [x, y] = spot(e), q = G.q, a = q.cx * G.k, b = q.cy * G.k; grip = Math.hypot(x - a, y - b) < 16 ? 'centre' : Math.hypot(x - G.zero[0], y - G.zero[1]) < 16 ? 'zero' : Math.hypot(x - G.handle[0], y - G.handle[1]) < 16 || Math.abs(Math.hypot(x - a, y - b) - q.ring * G.k) < 6 ? 'ring' : 'click'; $('graphPic').setPointerCapture(e.pointerId); };
  $('graphPic').onpointermove = e => { if (!G || !G.q) return; const [x, y] = spot(e), q = G.q; if (grip === 'centre') { q.cx = x / G.k; q.cy = y / G.k; q.lines = []; sketch(); } else if (grip === 'ring') { q.ring = Math.max(20, Math.hypot(x / G.k - q.cx, y / G.k - q.cy)); sketch(); } else if (grip === 'zero') { const t = Math.atan2(x / G.k - q.cx, q.cy - y / G.k) * 180 / Math.PI; q.tilt = Math.abs(t) < 0.4 ? 0 : t; q.lines = []; sketch(); } else $('graphPic').style.cursor = [[q.cx * G.k, q.cy * G.k], G.handle, G.zero].some(p => Math.hypot(x - p[0], y - p[1]) < 16) ? 'grab' : 'crosshair'; };
  $('graphPic').onpointerup = e => { if (!G || !G.q || !grip) return; const [x, y] = spot(e), q = G.q; G.fix.cx = q.cx; G.fix.cy = q.cy; G.fix.free = grip === 'centre'; if (grip === 'click') G.fix.add = [...(G.fix.add || []), [x / G.k, y / G.k]]; else if (grip === 'zero') G.fix.tilt = q.tilt; else if (grip === 'ring') { const near = (q.rings || []).map(r => [Math.abs(r - q.ring), r]).sort((a, b) => a[0] - b[0])[0]; G.fix.ring = near && near[0] * G.k < 9 ? near[1] : q.ring; G.fix.speed = undefined; } grip = null; $('graphText').textContent = 'Reading again'; setTimeout(() => read(false), 20); };
  $('graphUse').onclick = () => {
    const q = { ...G.q, speed: +$('graphSpeed').value }, w = $('graphUnit').value === 'ms' ? 1.943844 : 1; q.lines = q.lines.map(l => ({ ...l, wind: Math.round(l.wind * w * 10) / 10 })); if (!(q.speed > 0) || q.lines.some(l => !(l.wind > 0))) { $('graphText').textContent = 'Fill in the speed of the ring and the wind of every line first.'; return; }
    try { add($('graphName').value.trim() || 'My polar', POLAR.csv(GRAPH.table(q))); $('graph').close(); } catch (e) { $('graphText').textContent = e.message; }
  };
  $('graphNo').onclick = () => $('graph').close(); $('graph').addEventListener('close', () => { G = null; $('graphLines').innerHTML = ''; }); addEventListener('resize', () => { if (G) sketch(); });

  list(); picture();
  return { reading: () => G, ship, kind: () => kind, params: () => isShip() ? { polar, percent: 85, mast: val('mast'), draft: val('draft'), tack: 1, engine: val('engine'), least: 0, reef1: 0, reef2: 0, room: val('room'), ship: spec() } : { polar, percent: val('percent'), mast: val('mast'), draft: val('draft'), tack: val('tack'), engine: val('engine'), least: val('least'), reef1: val('reef1'), reef2: val('reef2'), room: val('room') }, live, up, name: () => $('name').value, take, draw };
}
