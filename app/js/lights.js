/* Lights at sea: what a light does second by second, which colour is seen from where, and how it is written on a chart. No drawing in here: the map and the simulator both use it.
 *
 * A light: { h: height above the sea in metres, beat: { letters, group, period, turns: [light, dark, light ...] in seconds }, colours: 'WRG', far: [nautical miles for each colour],
 *            cut: [{ c: colour, from, to }], main: a lighthouse, flood: a lamp lights up the mark itself, racon: its Morse letter }
 * Sectors are bearings from the boat towards the light, clockwise, as in the list of lights. No sectors: it shines all round. */
const LIGHTS = (() => {
  'use strict';
  const NAME = { W: 'white', R: 'red', G: 'green', Y: 'yellow', U: 'blue', O: 'orange', V: 'violet', B: 'black', E: 'grey', N: 'brown' }, turn = a => ((a % 360) + 360) % 360, width = c => turn(c.to - c.from) || 360;

  // the sector that a bearing towards the light lies in, or null
  const sector = (l, bearing) => l.cut.find(c => turn(bearing - c.from) < width(c)) || null;
  // the colour on this bearing: a letter, or nothing where the light does not shine. "second": for the few lights that change colour
  function seen(l, bearing, second = 0) {
    if (l.cut.length) { const c = sector(l, bearing); return c ? c.c : ''; } if (l.beat.letters !== 'Al' || l.colours.length < 2) return l.colours[0] || 'W'; const n = l.colours.length, P = l.beat.period || 4 * n; return l.colours[Math.min(n - 1, Math.floor(((second % P) + P) % P / (P / n)))];
  }
  // several colours, but the list does not say from where each is seen. Then the answer above is only the first of them
  const unsure = l => l.colours.length > 1 && !l.cut.length && l.beat.letters !== 'Al', tone = (l, c) => unsure(l) ? [...l.colours].map(k => NAME[k] || k).join(' or ') : NAME[c] || c;
  // how bright it is at this second: 0 dark, 1 full
  function bright(l, second) {
    const t = l.beat.turns; if (!t.length) return 1; const low = l.beat.letters === 'FFl' ? 0.3 : 0; let P = 0; for (const v of t) P += v; let s = ((second % P) + P) % P;
    for (let k = 0; k < t.length; k++) { if (s < t[k]) { if (k % 2) return low; const edge = Math.min(0.07, t[k] / 4); return low + (1 - low) * Math.min(1, s / edge + 0.15, (t[k] - s) / edge + 0.15); } s -= t[k]; } return low;
  }
  // nautical miles in clear weather, and how far away it stands above the horizon for an eye some metres above the water
  const range = (l, c) => l.far[l.colours.indexOf(c)] || Math.max(0, ...l.far) || (l.main ? 15 : 4), horizon = (h, eye) => 2.08 * (Math.sqrt(Math.max(0, h)) + Math.sqrt(Math.max(0, eye)));

  /* ---------- how it is written ---------- */
  const short = v => String(+v.toFixed(1)), steady = l => !l.beat.turns.length;
  // Oc(3) WRG 10s: the letters of a sea chart
  function beat(l) { const { letters, group, period } = l.beat, [a, b] = letters.split('+'); return [`${a}${group ? `(${group})` : ''}${b ? '+' + b : ''}`, l.colours, !period || steady(l) && a !== 'Al' || !group && /^(Q|VQ|UQ)$/.test(letters) ? '' : `${short(period)}s`].filter(Boolean).join(' '); }
  // the same with height and range: Oc(3) WRG 10s 22m 13-9M
  function text(l) { const f = l.far.filter(v => v > 0).map(v => Math.max(1, Math.round(v))), hi = Math.max(...f), lo = Math.min(...f); return [beat(l), l.h > 0 ? `${Math.round(l.h)}m` : '', !f.length ? '' : hi === lo ? `${hi}M` : `${hi}${l.colours.length > 2 ? '-' : '/'}${lo}M`].filter(Boolean).join(' '); }

  const COUNT = ['', 'once', 'twice', '3 times', '4 times', '5 times', '6 times', '7 times', '8 times', '9 times'], MORSE = { A: 'short, long', B: 'long, three short', C: 'long, short, long, short', D: 'long, two short', K: 'long, short, long', N: 'long, short', U: 'two short, long', Q: 'two long, short, long' };
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1], colours = l => list([...l.colours].map(c => NAME[c] || c)), secs = v => v === 1 ? 'second' : `${short(v)} seconds`;
  // what it does, in plain words
  function words(l) {
    const { letters, group, period, turns } = l.beat, n = (group.match(/\d+/g) || []).reduce((a, b) => a + +b, 0) || 1, each = period ? ` every ${secs(period)}` : '', kind = letters.split('+')[0];
    if (letters === 'Al') return `Changes between ${colours(l)}${each}`; if (!turns.length) return letters === 'F' ? 'Shines all the time' : ''; if (kind === 'Iso') return `On and off, ${secs(turns[0])} each`; if (kind === 'Oc') return `Goes dark ${n > 9 ? n + ' times' : COUNT[n]}${each}`; if (kind === 'Mo') return `Flashes the Morse letter ${group}${MORSE[group] ? ` (${MORSE[group]})` : ''}${each}`; if (kind === 'FFl') return `Shines all the time, with ${n > 1 ? n + ' flashes' : 'a flash'}${each}`;
    if (/^I?(V|U)?Q$/.test(kind)) { const q = kind.replace('I', ''), pace = q === 'Q' ? 'quick' : 'very quick'; return group || letters.includes('LFl') ? `${n} ${pace} flashes${letters.includes('LFl') ? ' and a long one' : ''}${each}` : q === 'Q' ? 'Quick flashes, one every second' : q === 'VQ' ? 'Very quick flashes, two every second' : 'Flickers very quickly'; }
    return `${n > 1 ? `${n} flashes` : kind === 'LFl' ? 'A long flash' : 'A flash'}${each}`;
  }

  /* ---------- what a mark is ---------- */
  const POINT = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], big = s => s && s[0].toUpperCase() + s.slice(1), lit = m => !!m.light && !(m.light.colours === 'Y' && !m.light.far[0] && m.light.flood), buoy = m => ['spar', 'cone', 'can', 'pillar', 'ball', 'barrel', 'float'].includes(m.kind);
  // [what it is, what it tells]
  function mark(m) {
    const b = buoy(m), thing = b ? m.kind === 'spar' ? 'spar buoy' : m.kind === 'float' ? 'large buoy' : 'buoy' : m.kind === 'perch' ? 'perch' : m.kind === 'cairn' ? 'cairn' : 'beacon', paint = m.colours && b || m.side === 'port' || m.side === 'stbd' ? list([...new Set(m.colours || '')].map(c => NAME[c]).filter(Boolean)) : '';
    if (m.kind === 'tower') return ['Lighthouse', '']; if (m.kind === 'platform') return ['Platform', 'Keep at least 500 m away.']; if (m.kind === 'hib') return [lit(m) ? 'Light on a floodlit pole' : 'Floodlit mark', '']; if (m.light && !b && !m.side && (m.kind === 'house' || m.kind === 'pole' || m.kind === 'more')) return ['Light', ''];
    const S = { port: ['port', 'Leave it on your port side when you come in from the sea.'], stbd: ['starboard', 'Leave it on your starboard side when you come in from the sea.'], north: ['north', 'Pass north of it.'], east: ['east', 'Pass east of it.'], south: ['south', 'Pass south of it.'], west: ['west', 'Pass west of it.'], danger: ['', 'It stands on a danger. Keep clear of it.'], safe: ['', 'Safe water all round it.'], special: ['special', ''] }[m.side];
    if (S) return [big(`${/^(north|east|south|west)$/.test(m.side) ? S[0] + ' mark' : S[0]}${paint && S[0].length && !/^(north|east|south|west)$/.test(m.side) ? ', ' + paint + ',' : ''} ${/^(north|east|south|west)$/.test(m.side) ? `(${thing})` : m.side === 'danger' ? 'danger ' + thing : m.side === 'safe' ? 'safe water ' + thing : thing}`.trim().replace(/^(port|starboard|special), (.+?), (.*)$/, '$1 $3, $2')), S[1]];
    if (m.kind === 'perch' || m.kind === 'cairn' || m.kind === 'beacon') return [big(thing), m.dir >= 0 ? `The pointer shows where the safe water is: pass ${POINT[Math.round(m.dir / 45) % 8]} of it.` : 'It stands on a rock or in shallow water. Keep clear of it.'];
    return [big(paint ? `${paint} ${thing}` : thing), ''];
  }
  return { seen, sector, unsure, tone, bright, range, horizon, beat, text, words, mark, colours, lit, buoy, NAME, turn, width };
})();
if (typeof module !== 'undefined') module.exports = LIGHTS;
