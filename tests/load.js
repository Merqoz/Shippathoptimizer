// Loads the app's data files in Node the way the app does
const fs = require('fs'), zlib = require('zlib'), path = require('path'), A = path.join(__dirname, '../app');
global.window = global;
eval(fs.readFileSync(A + '/data/chart.js', 'utf8')); eval(fs.readFileSync(A + '/data/forecast-archive.js', 'utf8').replace(/ARCHIVE\./g, 'window.ARCHIVE.'));
const E = require(A + '/js/engine.js')();
const un = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
const chart = { ...CHART, depth: E.unpackDepth(un(CHART.depth), CHART.w, CHART.h) };
const f = o => { const b = un(o.data); return E.unpackField(o, new Int16Array(b.buffer, b.byteOffset, b.length / 2), ARCHIVE.hours); };
const wx = E.makeWeather(f(ARCHIVE.wind), f(ARCHIVE.current));
const polar = E.parsePolar(fs.readFileSync(A + '/polars/typical-35ft.csv', 'utf8'));
const at = (e, n) => [e - CHART.west, CHART.north - n];
module.exports = { E, chart, wx, polar, at };
