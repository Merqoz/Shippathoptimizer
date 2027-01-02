// How does a graphics card take the simulator? Opens the sample trip in a real browser and tells: which card, faults in the drawing programs, time for each picture.
// Takes three pictures: at the start, close to land, and at night. Nothing to install.
//   node tests/look.js <folder for the pictures> [edge, chrome, firefox or safari] [--ship=tanker or --ship=fishing] [more options for the browser ...]
// Edge and Chrome open the page from the folder, like Start.bat. Firefox and Safari get it from a small web server here, and need their own helper program (geckodriver, safaridriver).
const { spawn } = require('child_process'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), url = require('url');
const [out, which = 'edge', ...all] = process.argv.slice(2), ship = (all.find(m => m.startsWith('--ship=')) || '').slice(7), more = all.filter(m => !m.startsWith('--ship=')), query = ship ? '?ship=' + ship : '', app = path.join(__dirname, '../app'), wait = ms => new Promise(r => setTimeout(r, ms)), home = fs.mkdtempSync(path.join(os.tmpdir(), 'look-')), faults = [], PORT = 9341;
const first = list => list.find(f => f && fs.existsSync(f)), root = process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [];
const PROGRAM = {
  edge: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'],
  chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'],
  firefox: [process.env.GECKOWEBDRIVER && path.join(process.env.GECKOWEBDRIVER, 'geckodriver.exe'), process.env.GECKOWEBDRIVER && path.join(process.env.GECKOWEBDRIVER, 'geckodriver'), '/usr/local/bin/geckodriver', '/opt/homebrew/bin/geckodriver', '/usr/bin/geckodriver'],
  safari: ['/usr/bin/safaridriver'],
};
let program; const stop = () => { if (program) program.kill(); };
setTimeout(() => { console.log('stopped after 14 minutes'); stop(); process.exit(1); }, 840000);

// Edge and Chrome: through their own debugging port
async function chromium(file) {
  program = spawn(file, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + home, '--no-first-run', '--window-size=1280,760', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...root, ...more, 'about:blank'], { stdio: 'ignore' });
  let tab; for (let i = 0; i < 80 && !tab; i++) { await wait(500); try { tab = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch { /* not yet */ } }
  const ws = new WebSocket(tab.webSocketDebuggerUrl), open = new Map(); let id = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') faults.push(((d.params.exceptionDetails.exception || {}).description || d.params.exceptionDetails.text).slice(0, 500));
    if (d.method === 'Runtime.consoleAPICalled' && /error|warning/.test(d.params.type)) { const t = d.params.args.map(a => a.value || a.description || '').join(' '); if (!/ERR_|Failed to load|stall due to ReadPixels/.test(t)) faults.push(d.params.type + ': ' + t.slice(0, 1800)); }
  };
  const send = (method, params = {}) => new Promise(ok => { open.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }); await send('Runtime.enable'); await send('Page.enable');
  return {
    go: () => send('Page.navigate', { url: url.pathToFileURL(path.join(app, 'addons/sim3d/index.html')).href + query }),
    ask: async code => { const r = (await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true })).result; return r && r.result ? r.result.value ?? (r.exceptionDetails && r.result.description) : undefined; },
    shot: async () => { const r = await send('Page.captureScreenshot', { format: 'png' }); return r.result && r.result.data; }, name: async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).Browser, end: stop,
  };
}

// Firefox and Safari: through the helper program that each of them has for tests
async function other(file) {
  const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }, server = http.createServer((q, r) => fs.readFile(path.join(app, decodeURIComponent(q.url.split('?')[0])), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(q.url.split('?')[0])] || 'application/octet-stream' }); r.end(d); }));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); program = spawn(file, ['--port', String(PORT)], { stdio: 'ignore' }); await wait(2500);
  const call = async (method, where, body) => { const r = await (await fetch(`http://127.0.0.1:${PORT}${where}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json(); if (r.value && r.value.error) throw new Error(r.value.error + ': ' + String(r.value.message).slice(0, 300)); return r.value; };
  const first = which === 'firefox' ? { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless', '--width=1280', '--height=760', ...more], prefs: { 'webgl.force-enabled': true, 'webgl.disable-fail-if-major-performance-caveat': true } } } : { browserName: 'safari' };
  const s = await call('POST', '/session', { capabilities: { alwaysMatch: first } }), at = '/session/' + s.sessionId; await call('POST', at + '/timeouts', { script: 300000, pageLoad: 300000 }); await call('POST', at + '/window/rect', { x: 0, y: 0, width: 1280, height: 860 }).catch(() => 0);
  return {
    go: () => call('POST', at + '/url', { url: `http://127.0.0.1:${server.address().port}/addons/sim3d/index.html${query}` }),
    ask: code => call('POST', at + '/execute/async', { script: 'const ok = arguments[arguments.length - 1]; Promise.resolve().then(() => (0, eval)(arguments[0])).then(v => ok(v === undefined ? null : v), e => ok("" + e));', args: [code] }),
    shot: () => call('GET', at + '/screenshot'), name: async () => `${s.capabilities.browserName} ${s.capabilities.browserVersion}`, end: async () => { await call('DELETE', at).catch(() => 0); stop(); server.close(); },
  };
}

(async () => {
  const file = first(PROGRAM[which]); if (!file) throw new Error(which + ' was not found here'); const b = await (/edge|chrome/.test(which) ? chromium : other)(file), t0 = Date.now(); console.log(which, await b.name(), ship, more.join(' ')); await b.go();
  const until = async (code, seconds) => { const t = Date.now(); while (!(await b.ask(code).catch(() => false))) { if (Date.now() - t > seconds * 1000) return console.log('waited too long for', code); await wait(300); } }, shot = async name => { const d = await b.shot(); if (d) fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(d, 'base64')); };
  await until("!!window.SIM_APP || (document.getElementById('loading') || { textContent: '' }).textContent.includes('cannot start')", 300); console.log('ready after', ((Date.now() - t0) / 1000).toFixed(1), 's'); if (!(await b.ask('!!window.SIM_APP'))) { console.log('the page says:', await b.ask("document.body.innerText.slice(0, 400)"), faults.join('\n')); return b.end(); }
  // time between two pictures, when the browser draws as fast as it may (often no faster than 60 a second)
  const pace = n => b.ask(`new Promise(ok => { let n = 0, t; const f = () => { if (!n++) t = performance.now(); if (n > ${n}) ok(((performance.now() - t) / ${n}).toFixed(1)); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
  // every drawing program: did the card's own compiler take it?
  const bad = () => b.ask("(() => { const g = SIM_APP.gl.getContext(), P = SIM_APP.gl.info.programs, no = P.filter(p => !g.getProgramParameter(p.program, g.LINK_STATUS)); return `${P.length} drawing programs, ${no.length} with faults${no.map(p => ' | ' + p.name + ': ' + (g.getProgramInfoLog(p.program) || '').slice(0, 900)).join('')}, last fault of the card ${g.getError()}`; })()");
  console.log(await b.ask("(() => { const g = SIM_APP.gl.getContext(), i = g.getExtension('WEBGL_debug_renderer_info'), q = SIM_APP.glow && SIM_APP.glow.picture; return `card: ${g.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : g.RENDERER)}, glow ${!!SIM_APP.glow}, mirror ${!!SIM_APP.mirror}, ripples ${!!SIM_APP.ripples}, picture ${q ? [q.width, q.height, q.samples].join(' x ') : innerWidth + ' x ' + innerHeight}`; })()"));
  const quick = Number(await pace(6)) < 200, n = quick ? 120 : 6; await b.ask('void (SIM_APP.S.heavy = -1e9)'); console.log('at the start', await pace(n), 'ms for each picture'); await shot('1-start');
  // close to land, where there is most to draw
  await b.ask(`(() => { const A = SIM_APP, f = A.fleet, w = f.world, b = f.you.boat, P = f.you.route.points, q = P[Math.floor(P.length * 0.55)]; A.take(false); A.S.paused = true; let best = null; for (let r = 25; r < 4000 && !best; r += 25) for (let k = 0; k < 72 && !best; k++) { const a = k / 36 * Math.PI, u = q[0] + Math.cos(a) * r, v = q[1] + Math.sin(a) * r; if (w.toLand(u, v) <= 0) best = [u, v, a]; }
    const [u, v, a] = best; let k = 0; while (w.toLand(u - Math.cos(a) * k, v - Math.sin(a) * k) < 45 && k < 900) k += 5; b.x = u - Math.cos(a) * k; b.y = v - Math.sin(a) * k; b.head = (Math.atan2(Math.cos(a), -Math.sin(a)) * 180 / Math.PI + 320) % 360; })()`); await pace(quick ? 400 : 14); console.log('close to land', await pace(n), 'ms for each picture'); await shot('2-land');
  await b.ask("document.querySelector('[data-light=night]').click()"); await b.ask('void (SIM_APP.S.sun = null)'); await pace(quick ? 400 : 26); console.log('at night', await pace(n), 'ms for each picture'); await shot('3-night');
  console.log(await bad()); console.log('messages of the page:', faults.length ? faults.join('\n') : 'none'); await b.end();
})().catch(e => { console.log('Problem', e.message, faults.join('\n')); process.exitCode = 1; }).finally(async () => { stop(); await wait(800); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* later */ } process.exit(); });
