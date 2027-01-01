// For now only: what does each part of the picture cost on a real graphics card? node parts.js <app folder> <words for the browser ...>
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), [app, ...more] = process.argv.slice(2), PORT = 9351, wait = ms => new Promise(r => setTimeout(r, ms)), home = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-'));
const program = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(f => fs.existsSync(f)), FAST = Number(process.env.PICTURES || 80), WARM = Number(process.env.WARM || 8), [FW, FH] = (process.env.SIZE || '1920x1080').split('x').map(Number); let b;
setTimeout(() => { console.log('stopped'); if (b) b.kill(); process.exit(1); }, 900000);
(async () => {
  b = spawn(program, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + home, '--no-first-run', '--window-size=1920,1180', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []), ...more, 'about:blank'], { stdio: 'ignore' });
  let tab; for (let i = 0; i < 80 && !tab; i++) { await wait(500); try { tab = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch { /* not yet */ } }
  const ws = new WebSocket(tab.webSocketDebuggerUrl), open = new Map(); let id = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); ws.onmessage = m => { const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } };
  const send = (method, params = {}) => new Promise(ok => { open.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), ask = async code => { const r = (await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true })).result; return r.exceptionDetails ? 'FAULT ' + (r.result.description || '').slice(0, 200) : r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  // counts the time the page itself works for each picture
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "(() => { const r = window.requestAnimationFrame.bind(window); window.JS = [0, 0]; window.requestAnimationFrame = f => r(t => { const a = performance.now(); f(t); window.JS[0] += performance.now() - a; window.JS[1]++; }); })()" });
  await send('Page.navigate', { url: url.pathToFileURL(path.resolve(app, 'addons/sim3d/index.html')).href }); for (let i = 0; i < 600 && !(await ask('!!window.SIM_APP')); i++) await wait(300);
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await size(FW, FH); await wait(1500);
  const time = async (n = FAST) => { const r = await ask(`new Promise(ok => { const r = window.requestAnimationFrame; let n = 0, t; const J = window.JS; const f = () => { if (!n++) { t = performance.now(); J[0] = J[1] = 0; } if (n > ${n}) ok([((performance.now() - t) / ${n}).toFixed(1), (J[0] / ${n}).toFixed(1)]); else r(f); }; r(f); })`); return r; };
  const tell = async (name, n) => { const r = await time(n); console.log(name.padEnd(44), 'picture', String(r[0]).padStart(6), 'ms, the page itself', String(r[1]).padStart(5), 'ms'); return r; };
  await ask('void (SIM_APP.S.heavy = -1e9)'); await time(WARM * 5); console.log(await ask("(() => { const g = SIM_APP.gl.getContext(), i = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(i.UNMASKED_RENDERER_WEBGL) + ', timer ' + !!g.getExtension('EXT_disjoint_timer_query_webgl2') + ', draw calls ' + SIM_APP.gl.info.render.calls; })()"));
  const isNew = await ask('!!SIM_APP.glow');
  const all = async where => {
    await tell(where + ', everything'); if (!isNew) return;
    const PARTS = {
      'mirror picture not drawn': ['window.k1 = SIM_APP.mirror.render; SIM_APP.mirror.render = () => 0', 'SIM_APP.mirror.render = window.k1'],
      'small waves stand still': ['window.k2 = SIM_APP.ripples.update; SIM_APP.ripples.update = () => 0', 'SIM_APP.ripples.update = window.k2'],
      'clouds not renewed': ['window.k3 = SIM_APP.air.draw; SIM_APP.air.draw = () => 0', 'SIM_APP.air.draw = window.k3'],
      'light from around not renewed': ['window.k4 = SIM_APP.air.around; window.k5 = SIM_APP.air.around(); SIM_APP.air.around = () => window.k5', 'SIM_APP.air.around = window.k4'],
      'shadows not renewed': ['SIM_APP.gl.shadowMap.autoUpdate = false', 'SIM_APP.gl.shadowMap.autoUpdate = true'],
      'no glow': ['window.k6 = SIM_APP.glow.render; SIM_APP.glow.render = (s, c) => { const g = SIM_APP.gl; g.setRenderTarget(SIM_APP.glow.picture); g.render(s, c); g.setRenderTarget(null); }', 'SIM_APP.glow.render = window.k6'],
      'no trees': ['SIM_APP.scene.remove(SIM_APP.trees.root)', 'SIM_APP.scene.add(SIM_APP.trees.root)'],
      'no land': ['SIM_APP.scene.remove(SIM_APP.land.root)', 'SIM_APP.scene.add(SIM_APP.land.root)'],
      'no sea': ['SIM_APP.scene.remove(SIM_APP.sea.mesh)', 'SIM_APP.scene.add(SIM_APP.sea.mesh)'],
      'no sky': ['SIM_APP.scene.remove(SIM_APP.air.dome)', 'SIM_APP.scene.add(SIM_APP.air.dome)'],
      'no ghost boats': ['for (const c of SIM_APP.fleet.crew) if (c.ghost) SIM_APP.scene.remove(c.yacht.root)', 'for (const c of SIM_APP.fleet.crew) if (c.ghost) SIM_APP.scene.add(c.yacht.root)'],
      'no boats at all': ['for (const c of SIM_APP.fleet.crew) SIM_APP.scene.remove(c.yacht.root)', 'for (const c of SIM_APP.fleet.crew) SIM_APP.scene.add(c.yacht.root)'],
      'no signs': ["document.getElementById('guide').click()", "document.getElementById('guide').click()"],
    };
    for (const [name, [off, on]] of Object.entries(PARTS)) { const f = await ask(`(() => { ${off}; })()`); if (f) console.log(f); await time(WARM); await tell('  ' + name); await ask(`(() => { ${on}; })()`); await time(WARM); }
    await tell(where + ', everything again');
  };
  await all('at the start'); for (const [w, h] of (FW > 1000 ? [[1280, 720], [2560, 1440], [1920, 1080]] : [[FW, FH]])) { await size(w, h); await wait(800); await time(WARM); await tell(`at the start, ${w} x ${h}`); }
  await ask(`(() => { const A = SIM_APP, f = A.fleet, w = f.world, b = f.you.boat, P = f.you.route.points, q = P[Math.floor(P.length * 0.55)]; A.take(false); A.S.paused = true; let best = null; for (let r = 25; r < 4000 && !best; r += 25) for (let k = 0; k < 72 && !best; k++) { const a = k / 36 * Math.PI, u = q[0] + Math.cos(a) * r, v = q[1] + Math.sin(a) * r; if (w.toLand(u, v) <= 0) best = [u, v, a]; }
    const [u, v, a] = best; let k = 0; while (w.toLand(u - Math.cos(a) * k, v - Math.sin(a) * k) < 45 && k < 900) k += 5; b.x = u - Math.cos(a) * k; b.y = v - Math.sin(a) * k; b.head = (Math.atan2(Math.cos(a), -Math.sin(a)) * 180 / Math.PI + 320) % 360; })()`); await time(WARM * 30); await all('close to land');
  if (isNew) { for (const n of [2, 0]) { await ask(`void SIM_APP.glow.smooth(${n})`); await time(WARM); await tell(`close to land, edges smoothed ${n} times`); } await ask("(() => { SIM_APP.sea.flat(); SIM_APP.mirror.off(); })()"); await time(WARM * 3); await tell('  and the sea without the mirror'); await ask('void SIM_APP.trees.fewer()'); await time(WARM * 3); await tell('  and fewer trees'); await ask('void SIM_APP.sea.less()'); await time(WARM * 3); await tell('  and the sea without small waves'); }
})().catch(e => { console.log('Problem', e.message); }).finally(async () => { if (b) b.kill(); await wait(500); process.exit(); });
