const L = require('./load.js'), { E, chart, wx, polar, at } = L, fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '../app/data/places.js'), 'utf8'));
const P = window.PLACES, xy = p => at(p[0], p[1]);
L.graph = mast => E.buildGraph(chart, { minClass: 2, keepOff: 150, fairwayKeepOff: 40, spacing: 12, fairways: P.fairways.map(f => [f[1], f[2].map(xy)]), bars: P.bridges.filter(b => mast + 1.5 > b[1]).map(b => [...xy(b[2]), ...xy(b[3])]), sounds: P.streams.filter(s => s.kn >= 2).map(s => [900, s.line.map(xy)]) });
L.passages = P.passages.map(p => [p[0], xy(p[1]), xy(p[2])]); L.P = P; L.xy = xy;
// the weather as the app uses it: stream in the narrow sounds from the pilot book, gusts and waves estimated
L.rich = () => { const T = require('../app/js/tide.js'), S = require('../app/js/sea.js'), c = { ...wx.current, u: wx.current.u.slice(), v: wx.current.v.slice() }; T.correct(c, T.check(window.ARCHIVE.tide), P.streams.map(s => ({ ...s, line: s.line.map(xy) })), P.springTide); const q = S.make(chart, wx.wind, E.read, { nx: 77, ny: 158, step: 1000, x0: 0, y0: 0 }, null, null); return E.makeWeather(wx.wind, c, q.gust, q.wave); };
module.exports = L;
