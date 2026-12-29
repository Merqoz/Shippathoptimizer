"""Ferry lines of Europe for the other ships in the simulator: ferries.py <out folder>

From OpenStreetMap (c) OpenStreetMap contributors, by the Overpass API. Runs on GitHub, see .github/workflows/ferries.yml.

ferries.js: window.FERRIES = { n, source, date, data, names }. data: gzip, base64, numbers of 7 bits in a byte, the 8th bit when more follow. For each line, in the order of its first point:
1 when it carries cars, else 0; speed in half knots (0 = not known); number of points; then latitude and longitude of each point in 1/10000 degree, as the difference from the point
before (the first one from the first point of the line before), folded (0, -1, 1, -2 ... become 0, 1, 2, 3 ...). names: gzip, base64, one name in a line of its own."""
import base64, gzip, json, math, re, socket, sys, time, urllib.parse, urllib.request

OUT = sys.argv[1]; HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
# asked for in small parts, first the one that the detailed chart lies in. Hardly any ferry sails where the last list has no box
PARTS = [(59, 4, 61, 7)] + [(a, o, a + 3, o + 6) for a in range(57, 72, 3) for o in range(4 if a < 63 else 10, 32 if a > 66 else 28, 6)] + [(a, o, a + 4, o + 6) for a in range(49, 57, 4) for o in range(-12, 24, 6)] + [(a, o, a + 5, o + 7) for a in range(34, 49, 5) for o in range(-10, 39, 7)] + [(62, -25, 67, -13), (61, -8, 63, -6), (57, -8, 61, 0), (27, -19, 34, -12)]
old = socket.getaddrinfo; socket.getaddrinfo = lambda h, p, *a, **k: [x for x in old(h, p, *a, **k) if x[0] == socket.AF_INET] or old(h, p, *a, **k)      # the machines at GitHub have no IPv6


def ask(box):
    q = f'[out:json][timeout:120];way["route"="ferry"]({",".join(map(str, box))});out tags geom qt;'
    for k in range(5):
        host = HOSTS[k % len(HOSTS)]
        try:
            with urllib.request.urlopen(urllib.request.Request(host, urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'SailRoutePlanner (github.com/Merqoz/Shippathoptimizer)'}), timeout=150) as r: d = json.load(r)
            if d.get('remark'): raise ValueError(d['remark'][:200])
            print(box, len(d['elements']), 'from', host, flush=True); return d['elements']
        except Exception as e: print('  no answer:', host, repr(e)[:160], flush=True); time.sleep(6 * (k + 1))
    print('LEFT OUT', box, flush=True); return None


def apart(a, b): p, q = math.sin(math.radians(b[0] - a[0]) / 2), math.sin(math.radians(b[1] - a[1]) / 2); return 12742018 * math.asin(math.sqrt(p * p + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * q * q))


# fewer points: none of those left out lies further than "off" metres from the line
def slim(p, off):
    keep = {0, len(p) - 1}; todo = [(0, len(p) - 1)]; k = math.cos(math.radians(p[0][0])); xy = [(q[1] * k * 111195, q[0] * 111195) for q in p]
    while todo:
        a, b = todo.pop(); far, at = off, -1; ex, ey = xy[b][0] - xy[a][0], xy[b][1] - xy[a][1]; l = ex * ex + ey * ey or 1
        for i in range(a + 1, b):
            f = max(0, min(1, ((xy[i][0] - xy[a][0]) * ex + (xy[i][1] - xy[a][1]) * ey) / l)); d = math.hypot(xy[i][0] - xy[a][0] - f * ex, xy[i][1] - xy[a][1] - f * ey)
            if d > far: far, at = d, i
        if at > 0: keep.add(at); todo += [(a, at), (at, b)]
    return [p[i] for i in sorted(keep)]


def hours(s):
    m = re.match(r'^\s*(?:(\d+):)?(\d+):(\d+)\s*$', s or '')
    if m: a, b, c = m.groups(); return (int(a) * 60 + int(b) + int(c) / 60) / 60 if a else int(b) + int(c) / 60
    m = re.match(r'^PT(?:(\d+)H)?(?:(\d+)M)?$', s or ''); return (int(m[1] or 0) + int(m[2] or 0) / 60) if m else 0


# one way each. Those of a line in several pieces are put together where they meet end to end, so that a ferry does not turn round in open sea
ways = {}; began = time.time(); missing = []
for box in PARTS:
    got = ask(box) if time.time() - began < 1900 else None
    if got is None:
        missing.append(box)
        if box == PARTS[0]: sys.exit('no lines for the detailed chart')
        continue
    for e in got:
        if e['type'] == 'way' and len(e.get('geometry') or []) > 1: ways[e['id']] = e
    time.sleep(2)
print('parts left out:', missing)
print(len(ways), 'ways', flush=True); lines = []
for e in ways.values():
    t = e.get('tags') or {}; p = [(g['lat'], g['lon']) for g in e['geometry'] if g]
    if t.get('access') in ('private', 'no') or t.get('disused') == 'yes' or len(p) < 2 or max(abs(a[1] - b[1]) for a, b in zip(p, p[1:])) > 180: continue
    lines.append({'p': p, 'car': int(any(t.get(k) in ('yes', 'designated', 'permissive') for k in ('motor_vehicle', 'motorcar', 'hgv'))), 'name': re.sub(r'\s+', ' ', t.get('name') or t.get('name:en') or '').strip(), 'h': hours(t.get('duration')), 'tagged': bool(t.get('route'))})
key = lambda q: (round(q[0], 5), round(q[1], 5)); ends = {}
for i, l in enumerate(lines):
    for q in (l['p'][0], l['p'][-1]): ends.setdefault(key(q), []).append(i)
gone = set()
for i, l in enumerate(lines):
    if i in gone: continue
    for side in (-1, 0):
        while True:
            at = key(l['p'][side]); near = [j for j in ends.get(at, []) if j != i and j not in gone]
            if len(ends.get(at, [])) != 2 or len(near) != 1 or key(l['p'][0]) == key(l['p'][-1]): break
            m = lines[near[0]]; q = m['p'] if key(m['p'][0]) == at else m['p'][::-1]
            if key(q[0]) != at or (m['name'] and l['name'] and m['name'] != l['name']): break
            l['p'] = l['p'] + q[1:] if side else q[::-1][:-1] + l['p']; l['car'] |= m['car']; l['h'] = l['h'] or 0 if l['name'] else m['h']; l['name'] = l['name'] or m['name']; gone.add(near[0]); ends[key(l['p'][side])] = [i if j == near[0] else j for j in ends.get(key(l['p'][side]), [])]
rows = []
for i, l in enumerate(lines):
    if i in gone: continue
    long = sum(apart(a, b) for a, b in zip(l['p'], l['p'][1:]))
    if long < 700: continue
    v = long / 1852 / l['h'] if l['h'] > 0.02 else 0; q = slim(l['p'], 25 if long < 60000 else 80); rows.append((q, l['car'], round(2 * v) if 4 <= v <= 42 else 0, l['name'][:60], long))
rows.sort(key=lambda r: (round(r[0][0][0] / 2), r[0][0][1])); b = bytearray()


def num(v):
    while v > 127: b.append(v & 127 | 128); v >>= 7
    b.append(v)


fold = lambda v: -2 * v - 1 if v < 0 else 2 * v; la = lo = 0
for q, car, v, _, _ in rows:
    num(car); num(v); num(len(q)); a, c = la, lo
    for k, (x, y) in enumerate(q):
        x, y = round(x * 1e4), round(y * 1e4); num(fold(x - a)); num(fold(y - c)); a, c = x, y
        if not k: la, lo = x, y
pack = lambda s: base64.b64encode(gzip.compress(bytes(s), 9, mtime=0)).decode(); data, names = pack(b), pack('\n'.join(r[3] for r in rows).encode())
with open(OUT + '/ferries.js', 'w') as f: f.write(f'// Ferry lines of Europe, (c) OpenStreetMap contributors, openstreetmap.org/copyright. Made by world/ferries.py\nwindow.FERRIES={{n:{len(rows)},source:"(c) OpenStreetMap contributors",date:"{time.strftime("%Y-%m-%d")}",data:"{data}",names:"{names}"}};\n')
print(len(rows), 'lines,', sum(r[1] for r in rows), 'with cars,', sum(1 for r in rows if r[2]), 'with a speed,', sum(len(r[0]) for r in rows), 'points,', len(data) // 1024, 'kB and names', len(names) // 1024, 'kB')
home = [r for r in rows if any(59.2 < a < 60.7 and 4.6 < c < 6.1 for a, c in r[0])]; print(len(home), 'between Bergen and Haugesund:')
for q, car, v, n, long in home: print('  ', 'car ' if car else 'foot', f'{long / 1852:5.1f} nm', f'{v / 2:4.1f} kn', n, [round(x, 3) for x in q[0]], [round(x, 3) for x in q[-1]])
