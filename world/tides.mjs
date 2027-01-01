/* The tide stations of the world for the simulator: node tides.mjs <out folder>      (first: npm install @neaps/tide-database@0.10.20260924)
 *
 * Source: the Neaps tide database (MIT), which collects the tides that the authorities and universities have measured: TICON-4 (CC BY 4.0), NOAA (free), Kartverket (CC BY 4.0) and
 * the Canadian Hydrographic Service. Stations that may not be used for everything are left out.
 *
 * tides.js: window.TIDES = { names, data }. data: gzip, base64, JSON: [[name, country, latitude, longitude, [highest tide, mean high water of spring tides, mean high water, lowest tide, zero of the chart: cm from mean sea level],
 * the name of the chart's zero, [part, height in mm, place in its swing in tenths of a degree (Greenwich), ...]], ...]. "names" are the parts of the tide (M2, S2 ...). Very small parts are left out: under 3 mm, or under a thousandth of the whole tide. */
import { stations } from '@neaps/tide-database'; import fs from 'node:fs'; import zlib from 'node:zlib';
const names = [], id = n => { let i = names.indexOf(n); if (i < 0) i = names.push(n) - 1; return i; }, out = [];
// Kartverket counts the yearly swing from the day when the sun is nearest, and the daily one from midnight
const SAME = { SA_KV: ['SA', 283.2], S1_KV: ['S1', 180], LAM2: ['LAMBDA2', 0], RHO: ['RHO1', 0] }, NOT = /_KV$|^ALP1$|^BET1$/;
for (const s of stations) {
  if (s.kind !== 'tide' || s.type === 'subordinate' || !s.license.commercial_use) continue; const d = s.datums || {}, msl = d.MSL; if (msl === undefined || d.HAT === undefined || d.LAT === undefined) continue;
  const parts = s.harmonic_constituents.map(c => SAME[c.name] ? { ...c, name: SAME[c.name][0], phase: c.phase + SAME[c.name][1] } : c).filter(c => !NOT.test(c.name) && Number.isFinite(c.phase)).sort((a, b) => b.amplitude - a.amplitude), least = Math.max(0.003, parts.reduce((n, c) => n + c.amplitude, 0) * 0.001); while (parts.length && parts[parts.length - 1].amplitude < least) parts.pop(); if (!parts.length) continue;
  const cm = v => Math.round((v - msl) * 100), springs = d.MHWS ?? d.MHHW ?? d.MHW ?? d.HAT, high = d.MHW ?? springs, zero = d[s.chart_datum] ?? d.CD ?? d.LAT; if (d.HAT - d.LAT > 20 || cm(d.HAT) < 0 || cm(d.LAT) > 0) { console.log('odd, left out', s.name, s.country, JSON.stringify(d)); continue; }
  out.push([s.name, s.country_code, +s.latitude.toFixed(4), +s.longitude.toFixed(4), [cm(d.HAT), cm(springs), cm(high), cm(d.LAT), cm(zero)], s.chart_datum === 'LAT' ? '' : s.chart_datum || '', parts.flatMap(c => [id(c.name.toUpperCase()), Math.round(c.amplitude * 1000), Math.round(((c.phase % 360) + 360) % 360 * 10) % 3600])]);
}
out.sort((a, b) => b[2] - a[2] || a[3] - b[3]); const raw = JSON.stringify(out), data = zlib.gzipSync(raw, { level: 9 }).toString('base64');
fs.writeFileSync(process.argv[2] + '/tides.js', `// Tide stations of the world: how the sea rises and falls there. Source: Neaps tide database (MIT) with TICON-4 (CC BY 4.0), NOAA, Kartverket (CC BY 4.0) and the Canadian Hydrographic Service. Made by world/tides.mjs\nwindow.TIDES={names:${JSON.stringify(names)},data:"${data}"};\n`);
console.log(out.length, 'stations,', names.length, 'parts,', Math.round(out.reduce((n, s) => n + s[6].length / 3, 0) / out.length * 10) / 10, 'on average,', raw.length >> 10, 'kB, packed', data.length >> 10, 'kB'); console.log(names.join(' '));
