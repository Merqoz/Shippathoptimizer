// Opens the app in a real browser, presses "Start now" and tells what the page says. Nothing to install: it talks to Edge or Chrome through their own debugging port.
// node tests/open.js [address] [browser program]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), PORT = 9333;
const page = process.argv[2] || url.pathToFileURL(path.join(__dirname, '../app/index.html')).href, program = [process.argv[3], 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(f => f && fs.existsSync(f));
const say = (a, b) => console.log('  ' + a.padEnd(10) + String(b).replace(/\s*\n\s*/g, ' | ')), wait = ms => new Promise(r => setTimeout(r, ms)), home = fs.mkdtempSync(path.join(os.tmpdir(), 'sail-')), errors = [];
let browser;
async function main() {
  if (!program) throw new Error('No Edge or Chrome found.');
  browser = spawn(program, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + home, '--no-first-run', '--window-size=1480,905', ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []), page], { stdio: 'ignore' });
  const get = async what => (await fetch(`http://127.0.0.1:${PORT}/json${what}`)).json(); let tab; for (let i = 0; i < 80 && !tab; i++) { await wait(500); try { tab = (await get('')).find(t => t.type === 'page' && t.url.startsWith(page.slice(0, 8))); } catch { } } if (!tab) throw new Error('The browser did not open the page.');
  say('Browser', (await get('/version')).Browser);
  const ws = new WebSocket(tab.webSocketDebuggerUrl), open = new Map(); let id = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('No contact with the page.')); });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(((d.params.exceptionDetails.exception || {}).description || d.params.exceptionDetails.text).split('\n')[0]); };
  const send = (method, params = {}) => new Promise(ok => { open.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), ask = async code => { const r = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  const until = async (code, seconds, what) => { const t = Date.now(); while (!(await ask(code))) { if (Date.now() - t > seconds * 1000) throw new Error(`${what} took longer than ${seconds} seconds. The page says: ${await ask('document.body.innerText.slice(0, 300)')}`); await wait(200); } return ((Date.now() - t) / 1000).toFixed(1) + ' seconds'; };
  await send('Runtime.enable'); const text = i => ask(`document.getElementById('${i}').innerText`);
  say('Opened', 'after ' + await until("!!window.ROUTE_APP && !document.getElementById('loading')", 90, 'Opening the app')); say('Forecast', await ask("(s => `${s.kind}, ${s.hours} hours, wind and current ${s.fine ? 'detailed' : 'simple'}, gusts ${s.gustKind}, waves ${s.waveKind}, tide table ${s.tide.length}`)(ROUTE_APP.src)"));
  await ask("document.querySelector('#firstChoice [data-mode=now]').click()"); say('Routes', 'after ' + await until("ROUTE_APP.S.routes.length > 0 && document.getElementById('bar').hidden", 180, 'Finding the routes')); say('', await text('whenText')); say('', (await text('list')).replace(/\s*\n\s*/g, ' ').slice(0, 330));
  say('How sure', 'after ' + await until('ROUTE_APP.S.routes[0].sure !== undefined', 180, 'Checking the versions') + ', versions: ' + await ask('ROUTE_APP.many.kind')); say('', await text('sure')); say('Says', await text('source'));
  // the same out in the world. The finer coast and the wind come from the web page, also when the app runs from a folder
  await ask("(() => { const A = ROUTE_APP, f = q => { const p = A.world.search(q, null, 1)[0]; return { name: p.name, cc: p.cc, lat: p.lat, lon: p.lon, zone: p.zone, kind: p.kind }; }; A.setEnd(0, f('Stavanger')); A.setEnd(1, f('Lerwick')); A.begin('now'); })()"); await wait(1500);
  say('World', 'Stavanger to Lerwick after ' + await until("!ROUTE_APP.R.home && ROUTE_APP.S.routes.length > 0 && document.getElementById('bar').hidden || !document.getElementById('fault').hidden", 240, 'A trip out in the world')); say('', await ask("document.getElementById('fault').hidden") ? (await text('list')).replace(/\s*\n\s*/g, ' ').slice(0, 300) : await text('fault')); say('', (await text('source')).slice(0, 260));
  say('Errors', errors.length ? errors.join(' | ') : 'none');
}
main().catch(e => { say('Problem', e.message); process.exitCode = 1; }).finally(async () => { if (browser) browser.kill(); await wait(800); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { } process.exit(); });
