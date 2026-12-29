// The rules for who gives way: a table of cases that everybody at sea knows, and both ships must always come to the same answer.
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, fs.existsSync(path.join(__dirname, '../app')) ? '../app' : '.', 'addons/sim3d/engine'); for (const f of ['world.js', 'rules.js']) require(path.join(dir, f));
const S = global.SIM, R = Math.PI / 180; let bad = 0; const say = (ok, t) => { if (!ok) bad++; console.log((ok ? 'ok    ' : 'WRONG ') + t); };
// a ship at a place in metres (north is up here), on a course, with a speed in knots
const ship = (e, n, head, kn, o = {}) => ({ x: e, y: -n, head, vx: Math.sin(head * R) * kn * 0.5144, vy: -Math.cos(head * R) * kn * 0.5144, length: 11, kind: 'power', ...o }), sail = (e, n, h, kn, side, o) => ship(e, n, h, kn, { kind: 'sail', side, ...o }), ferry = (e, n, h, kn = 14) => ship(e, n, h, kn, { length: 110, trade: true });
const north = [0, -15], open = { wind: north }, narrow = { wind: north, tight: true, norway: true }, abroad = { wind: north, tight: true };       // the wind blows from the north
for (const [text, a, b, w, first, rule] of [
  ['you sail, a ferry crosses in open water: she keeps clear', sail(0, 0, 90, 6, 0), ferry(1500, -1500, 0), open, 'keep', 18],
  ['the same in a narrow sound in Norway: you keep clear', sail(0, 0, 90, 6, 0), ferry(1500, -1500, 0), narrow, 'give', 44],
  ['a big ship in a narrow channel abroad: you keep clear', sail(0, 0, 90, 6, 0), ship(1500, -1500, 0, 12, { length: 120, trade: true }), abroad, 'give', 9],
  ['a small fishing boat under way in a narrow channel abroad: she keeps clear', sail(0, 0, 90, 6, 0), ship(1500, -1500, 0, 9, { length: 15, trade: true }), abroad, 'keep', 18],
  ['you sail, she is fishing: you keep clear', sail(0, 0, 90, 6, 0), ship(1500, 0, 270, 3, { length: 25, kind: 'fishing', trade: true }), open, 'give', 18],
  ['wind from port against wind from starboard: port keeps clear', sail(0, 0, 60, 6, 0), sail(500, 0, 300, 6, 1), open, 'give', 12],
  ['wind from starboard: you hold your course', sail(0, 0, 300, 6, 1), sail(-500, 0, 60, 6, 0), open, 'keep', 12],
  ['same side, you are to windward: you keep clear', sail(0, 200, 90, 6, 0), sail(300, 0, 70, 6, 0), open, 'give', 12],
  ['same side, you are to leeward: you hold your course', sail(300, 0, 70, 6, 0), sail(0, 200, 90, 6, 0), open, 'keep', 12],
  ['you overtake a slow motor boat under sail: you keep clear', sail(0, 0, 90, 7, 0), ship(400, 30, 90, 4), open, 'give', 13],
  ['a ferry overtakes you in open water: she keeps clear', sail(0, 0, 90, 5, 0), ferry(-800, 0, 90), open, 'keep', 13],
  ['a ferry overtakes you in a narrow sound in Norway: you go to the side, she passes with care', sail(0, 0, 90, 5, 0), ferry(-800, 0, 90), narrow, 'both', 44],
  ['a small motor boat overtakes you there: she keeps clear', sail(0, 0, 90, 5, 0), ship(-300, 0, 90, 15), narrow, 'keep', 13],
  ['both under engine, head-on: both turn to starboard', ship(0, 0, 0, 6), ship(20, 1500, 180, 8), open, 'both', 14],
  ['both under engine, she comes from starboard: you keep clear', ship(0, 0, 0, 6), ship(900, 900, 270, 6), open, 'give', 15],
  ['both under engine, she comes from port: you hold your course', ship(0, 0, 0, 6), ship(-900, 900, 90, 6), open, 'keep', 15],
  ['your engine is on, a sailing boat crosses: you keep clear', ship(0, 0, 0, 6), sail(-900, 900, 90, 6, 0), open, 'give', 18]
]) { const d = S.duty(a, b, w), e = S.duty(b, a, w), opposite = { give: 'keep', keep: 'give', both: 'both' }[first]; say(d.first === first && d.rule === rule && e.first === opposite && e.rule === rule, `${text}  (${d.first}, rule ${d.rule}; she: ${e.first})`); }
// any two ships anywhere: the two answers must fit together
const rnd = S.random(4), pick = l => l[rnd() * l.length | 0]; let clash = 0, n = 0, rules = {}; for (let k = 0; k < 200000; k++) {
  const one = () => { const kind = pick(['sail', 'power', 'power', 'fishing']); return ship((rnd() - 0.5) * 4000, (rnd() - 0.5) * 4000, rnd() * 360, rnd() * 25, { kind, side: rnd() * 2 | 0, length: pick([8, 12, 22, 60, 120, 200]), trade: kind !== 'sail' && rnd() < 0.6 }); }, a = one(), b = one(), w = { wind: [rnd() * 30 - 15, rnd() * 30 - 15], tight: rnd() < 0.5, norway: rnd() < 0.5 }, d = S.duty(a, b, w), e = S.duty(b, a, w); n++; rules[d.rule] = (rules[d.rule] || 0) + 1; if (d.rule !== e.rule || !({ give: 'keep', keep: 'give', both: 'both' }[d.first] === e.first)) { clash++; if (clash < 4) console.log(d, e, a, b); }
} say(!clash, `${n} pairs of ships by chance: both always come to the same answer (${clash} do not). How often each rule: ${JSON.stringify(rules)}`);
console.log(bad ? bad + ' WRONG' : 'all as it should be'); process.exitCode = bad ? 1 : 0;
