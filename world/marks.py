"""Lights, buoys, beacons and perches of the whole world, for the map and the simulator:
  marks.py get <what> <folder>     asks the servers for one kind and keeps the answer. what: norway, or a seamark:type of OpenStreetMap as in TYPES
  marks.py build <out> <folder>    makes the squares out of the answers

Norway: the Norwegian Coastal Administration (Kystverket), licence NLOD 2.0. Everywhere else: OpenStreetMap contributors, licence ODbL, by the Overpass API.
Runs on GitHub, see .github/workflows/marks.yml.

What comes out, in <out>/marks:
  all/<i>_<j>.json   every mark, in squares of 2 degrees east by 1 degree north: i = floor((lon + 180) / 2), j = floor(lat + 90)
  far/<i>_<j>.json   only the lights that are seen from 10 nautical miles or more, in squares of 20 by 10 degrees: i = floor((lon + 180) / 20), j = floor((lat + 90) / 10)
  index.json         which squares there are, as numbers j * columns + i
and <out>/home.js, the squares around the detailed chart, which come with the app: window.MARKS.

A square: { w: kinds, r: rhythms, m: marks, l: lights }
  w  [kind, side, colours, top]. kind: tower, house, pole, hib (a pole with a floodlight on it), more (a second light on the same spot), perch, cairn, beacon, pile, platform, float,
     and for buoys spar, cone, can, pillar, ball, barrel. side: port, stbd, north, east, south, west, danger, safe, special or nothing. colours: R, G, W, Y, B (black) ... from the top down
  r  [letters, group, period, [light, dark, light, dark ...]] in seconds. A steady light has an empty list
  m  [lat, lon, w, name, pointer]. Places in 1/100000 degree from the south-west corner of the square. pointer: the way it points, in degrees, or -1
  l  [lat, lon, w, name, height, r, colours, ranges, sectors, flags, racon]. height above the sea in decimetres, ranges in 1/10 nautical mile, one for each letter in colours,
     sectors [colour, from, to, ...]: bearings towards the light, seen from the sea, clockwise, in 1/10 degree. None: it shines all round.
     flags: 1 a main light, 2 with a floodlight. racon: its Morse letter"""
import collections, gzip, json, math, os, re, socket, sys, time, urllib.parse, urllib.request

DO, WHAT, KEEP = sys.argv[1:4]; OUT = WHAT; UA = {'User-Agent': 'SailRoutePlanner (github.com/Merqoz/Shippathoptimizer)'}
KYST = 'https://maps.kystverket.cloudgis.no/enterprise/rest/services/PROD/nfs_sistop_ekstern_prod/MapServer'
HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
old = socket.getaddrinfo; socket.getaddrinfo = lambda h, p, *a, **k: [x for x in old(h, p, *a, **k) if x[0] == socket.AF_INET] or old(h, p, *a, **k)      # the machines at GitHub have no IPv6
say = lambda *a: print(*a, flush=True)


def web(url, data=None, wait=120, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, UA), timeout=wait) as r: return json.loads(r.read())
        except Exception as e: say('  no answer:', url[:110], repr(e)[:160]); time.sleep(8 * (k + 1))
    return None


def kept(name, make=None):
    f = f'{KEEP}/{name}.json.gz'
    if os.path.exists(f): return json.load(gzip.open(f))
    got = make() if make and DO == 'get' else None
    if got is not None: gzip.open(f, 'wt').write(json.dumps(got, ensure_ascii=False))
    return got


# ---------- the servers ----------
def kyst(layer, shape=True):
    def ask():
        rows, at = [], 0
        while True:
            d = web(f'{KYST}/{layer}/query?' + urllib.parse.urlencode({'where': '1=1', 'outFields': '*', 'f': 'json', 'outSR': 4326, 'resultOffset': at, 'resultRecordCount': 1000, 'orderByFields': 'objectid', 'returnGeometry': str(shape).lower()}))
            if d is None or d.get('error'): say('Kystverket, layer', layer, 'after', at, 'rows:', (d or {}).get('error')); return None
            f = d.get('features') or []; rows += f; at += len(f)
            if not f or len(f) < 1000 and not d.get('exceededTransferLimit'): break
        say('Kystverket, layer', layer, len(rows)); return rows
    rows = kept(f'kyst-rows-{layer}', ask)
    return None if rows is None else [{**r['attributes'], 'at': (r['geometry']['y'], r['geometry']['x']) if (r.get('geometry') or {}).get('y') is not None else None} for r in rows]


def osm(what, box=None, deep=0):
    """The whole world in one question. The servers are often busy: then we wait and try the next one, for a good while. Only when the answer is too large for them we ask for the four quarters"""
    q = f'[out:json][timeout:400][maxsize:1000000000];nwr{what}{"(" + ",".join(map(str, box)) + ")" if box else ""};out tags center qt;'; heavy = 0
    for k in range(9 if deep else 15):
        host = HOSTS[(k + deep) % len(HOSTS)]
        try:
            with urllib.request.urlopen(urllib.request.Request(host, urllib.parse.urlencode({'data': q}).encode(), UA), timeout=460) as r: d = json.load(r)
            if d.get('remark'): heavy += 1; raise ValueError(d['remark'][:200])
            time.sleep(3); return d['elements']
        except Exception as e: say('  no answer:', host, what, box or '', repr(e)[:160])
        if heavy > 1: break
        time.sleep(min(90, 12 * (k + 1)))
    if deep > 2 or not heavy: return None
    s, w, n, e = box or (-80, -180, 84, 180); out = []
    for b in ((s, w, (s + n) / 2, (w + e) / 2), (s, (w + e) / 2, (s + n) / 2, e), ((s + n) / 2, w, n, (w + e) / 2), ((s + n) / 2, (w + e) / 2, n, e)):
        z = osm(what, b, deep + 1)
        if z is None: return None
        out += z
    return out


TYPES = ['light_major', 'light_minor', 'light', 'light_float', 'light_vessel', 'buoy_lateral', 'buoy_cardinal', 'buoy_isolated_danger', 'buoy_safe_water', 'buoy_special_purpose', 'beacon_lateral', 'beacon_cardinal', 'beacon_isolated_danger', 'beacon_safe_water', 'beacon_special_purpose', 'landmark', 'pile', 'platform']
ask = lambda t: kept('osm-' + t, lambda: osm(f'["seamark:type"="{t}"]' + ('[~"^seamark:light"~"."]' if t in ('landmark', 'pile', 'platform') else '')))


# ---------- the rhythm of a light ----------
num = lambda s: float(m[0].replace(',', '.')) if (m := re.search(r'\d+(?:[.,]\d+)?', str(s))) else None
MORSE = dict(zip('ABCDEFGHIJKLMNOPQRSTUVWXYZ', '.- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --..'.split()))


def made(kind, group, period):
    """light and dark in turn, for a rhythm that is only known by its letters"""
    n = [int(x) for x in re.findall(r'\d+', group) if 0 < int(x) < 21][:4] or [1]; P = period or 0
    if kind in ('F', 'Al', ''): return [], P
    if kind == 'Iso': P = P or 4; return [P / 2, P / 2], P
    if kind.startswith('Mo'):
        l = []
        for c in re.sub(r'[^A-Z]', '', group.upper())[:3] or 'U':
            for s in MORSE.get(c, '.'): l += [0.5 if s == '.' else 1.5, 0.5]
            l[-1] = 1.5
        P = max(P, sum(l) + 1); l[-1] += P - sum(l); return l, P
    on, off = {'Q': (0.3, 0.7), 'IQ': (0.3, 0.7), 'VQ': (0.2, 0.3), 'IVQ': (0.2, 0.3), 'UQ': (0.1, 0.15), 'IUQ': (0.1, 0.15), 'LFl': (2, 2), 'Oc': (1, 1)}.get(kind.split('+')[0], (0.5, 1.5) if sum(n) > 1 else (1 if P > 9 else 0.5, 1.5))
    if kind == 'Oc':
        l = []
        for k, g in enumerate(n): l += [1, 1] * g; l[-2 * g] = 1 if k == 0 else 3
        P = max(P or 6, sum(l) + 1); l[0] += P - sum(l); return l, P                              # dark for one second at a time, and light for the rest
    if kind[-1] == 'Q' and not group and kind in ('Q', 'VQ', 'UQ'): return [on, off], on + off
    l = []
    for g in n: l += [on, off] * g; l[-1] += on + off if len(n) > 1 else 0
    if '+LFl' in kind: l += [2, 1]
    P = max(P or sum(l) + 3, sum(l) + 0.3); l[-1] += P - sum(l); return l, P


def rhythm(kind, group, period, given):
    """[letters, group, period, durations]. given: durations from the source, or None"""
    l, P = made(kind, group, period)
    if given and kind not in ('F', 'Al', '') and len(given) > 1 and min(given) > 0:
        g = list(given)
        if len(g) % 2: g[-2] += g.pop()
        lit = sum(g[::2]) / sum(g)
        if kind == 'Oc' and lit < 0.5 or kind.lstrip('IVU')[:1] in 'QF' and lit > 0.5 and kind != 'LFl': g = g[1:] + g[:1]            # some sources have light and dark the wrong way round
        if period and abs(sum(g) - period) < 0.45 * period: g[-1] = max(0.1, g[-1] + period - sum(g))
        if not period or abs(sum(g) - period) < 0.05: l, P = g, period or sum(g)
    return [kind, group, round(P, 2), [round(v, 2) for v in l]]


LETTERS = {'Fast': 'F', 'FFl': 'FFl', 'Udefinert': ''}


def norsk(text, periode):
    """'Oc (3) WRG 10s' and '5+1+1+1+1+1', as the Norwegian list has them"""
    given = None; s = (periode or '').replace(' ', '').replace(',', '.')
    if re.match(r'^[\d.+*()]+$', s) and '+' in s:
        s = re.sub(r'\(([\d.+]+)\)\*(\d+)', lambda m: '+'.join([m[1]] * int(m[2])), s)
        try: given = [float(v) for v in s.split('+') if v]
        except ValueError: pass
    m = re.match(r'^\s*([A-Za-z]+)\s*(?:\(([^)]*)\))?\s*([WRGYB]*)\s*(LFl)?\s*([\d.,]+)?\s*s?', text or '')
    if not m or m[1] == 'Udefinert': return rhythm('VQ' if given and sum(given) < 0.7 else 'Q' if given and sum(given) < 1.3 else 'Fl' if given else '', '', None, given), ''
    kind = LETTERS.get(m[1], m[1]) + ('+LFl' if m[4] else ''); return rhythm(kind, (m[2] or '').replace(' ', ''), num(m[5]) if m[5] else None, given), m[3]


# ---------- what a mark is ----------
def mark(at, kind, side='', colours='', top='', name='', dir=-1, light=None): return {'at': at, 'kind': kind, 'side': side, 'colours': colours, 'top': top, 'name': re.sub(r'\s+', ' ', name or '').strip()[:48], 'dir': dir, 'light': light}


FARGE = {'Rød': 'R', 'Grønn': 'G', 'Hvit': 'W', 'Gul': 'Y', 'Svart': 'B', 'Blå': 'U', 'Oransje': 'O'}
SIDE = [('Babord', 'port'), ('Styrbord', 'stbd'), ('Nord', 'north'), ('Øst', 'east'), ('Sør', 'south'), ('Vest', 'west'), ('Isolert', 'danger'), ('Frittliggende', 'danger'), ('Senter', 'safe'), ('Skipsled', 'safe'), ('Rentvann', 'safe'), ('Spesial', 'special')]
side = lambda s: next((b for a, b in SIDE if (s or '').startswith(a)), '')
CARD = {'north': 'BY', 'south': 'YB', 'east': 'BYB', 'west': 'YBY', 'danger': 'BRB', 'safe': 'RW', 'special': 'Y', 'port': 'R', 'stbd': 'G'}


class Near:
    """finds what lies near a place"""
    def __init__(self, items, cell=0.02): self.cell, self.g = cell, collections.defaultdict(list); [self.add(m) for m in items]
    def add(self, m): self.g[(math.floor(m['at'][0] / self.cell), math.floor(m['at'][1] / self.cell))].append(m)
    def find(self, at, far):
        a, b = math.floor(at[0] / self.cell), math.floor(at[1] / self.cell); best = (far, None); k = math.cos(math.radians(at[0])); wide = 1 + int(far / (111195 * self.cell * max(0.05, k)))
        for i in range(-1, 2):
            for j in range(-wide, wide + 1):
                for m in self.g.get((a + i, b + j), ()):
                    d = math.hypot(m['at'][0] - at[0], (m['at'][1] - at[1]) * k) * 111195
                    if d <= best[0]: best = (d, m)
        return best[1]


def norway():
    lys, ib, sector, racon, fixed, floating = kyst(3), kyst(4), kyst(7, False), kyst(8), kyst(9), kyst(10)
    if not lys or not sector or not fixed or not floating: return None
    use = lambda r: r['at'] and 57 < r['at'][0] < 81.5 and (r.get('nfs_status') or 'Operativ') in ('Operativ', 'Utplassert/Endret'); by = collections.defaultdict(list); out = []
    for s in sector: by[s['fknavinst']].append(s)
    for r in filter(use, lys):
        beat, letters = norsk(r['karakter'], r['periode']); far = {c: r['rekkevidde_' + k] for c, k in zip('WRGY', ('hvit', 'rod', 'gronn', 'gul'))}; cut = []
        for s in sorted(by.get(r['globalid'], []), key=lambda s: s['sektor_nr'] or 0):
            c, a, b = (s['sektor_tekst'] or '')[:1], s['retning_sektorlinje_1'], s['retning_sektorlinje_2']
            if c in 'WRGY' and c and a is not None and b is not None: cut.append((c, a, b))
        if len(cut) == 1 and (cut[0][2] - cut[0][1]) % 360 < 0.05: letters = letters or cut[0][0]; cut = []
        letters = ''.join(c for c in 'WRGY' if c in {q[0] for q in cut}) or letters or FARGE.get(r['lys_farge'], '') or ''.join(c for c in 'WRGY' if far[c]) or 'W'; kl = (r['klasse'] or '')[:3].strip(); what = r['beskrivelse'] or ''; paint = ''
        kind = {'FS': 'tower', 'FL': 'house', 'LA': 'pole', 'HIB': 'hib', 'LB': 'pillar'}.get(kl, 'pole')
        if kind == 'tower': paint = 'RWR' if '1 hvit' in what else 'RWRWR' if '2 hvit' in what else 'WRW' if '1 rød' in what else 'WRWRW' if '2 rød' in what else 'R' if what.startswith('Rød') else 'W'
        out.append(mark(r['at'], kind, side(r['type_id']) if kl == 'LB' else '', paint, '', r['navn'], light={'h': r['lys_hoyde'], 'beat': beat, 'colours': letters, 'far': [far.get(c) or 0 for c in letters], 'cut': cut, 'main': kl == 'FS', 'flood': 'med IB' in what, 'racon': ''}))
    seat = Near(out)
    for r in filter(use, ib or []):                                                             # lamps that light up a mark or the shore under it
        m = seat.find(r['at'], 15)
        if m: m['light']['flood'] = True
        else: out.append(mark(r['at'], 'hib', '', '', '', r['navn'], light={'h': r['lys_hoyde'], 'beat': rhythm('F', '', None, None), 'colours': 'Y', 'far': [0], 'cut': [], 'main': False, 'flood': True, 'racon': ''})); seat.add(out[-1])
    seat = Near(out)
    for r in filter(use, fixed):
        c = side(r['type_id']) if 'Lateral' in (r['type_id'] or '') else 'special' if 'Spesial' in (r['type_id'] or '') else ''; kind = {'SG': 'perch', 'VA': 'cairn', 'BK': 'beacon'}.get((r['klasse'] or '')[:2], 'perch'); top = {'Viser': 'pointer', 'Hvit krekse': 'white', 'Sort krekse': 'black', 'Kule': 'ball'}.get(r['toppmerke_type'], '')
        if (m := seat.find(r['at'], 4)): m['side'] = m['side'] or c; continue
        out.append(mark(r['at'], kind, c, FARGE.get(r['refleks_farge'], ''), top, r['navn'], round((r['toppmerke_retning'] or 0) % 360) if top in ('pointer', 'white', 'black') and r['toppmerke_retning'] is not None else -1))
    for r in filter(use, floating):
        kind = {'Konisk bøye': 'cone', 'Sylindrisk bøye': 'can', 'Kulebøye': 'ball', 'Søylebøye': 'pillar', 'Tønnebøye': 'barrel'}.get(r['boye_form'], 'spar'); s = side(r['sjomerke_type']); paint = ''.join(FARGE.get(r['farge_%d' % k], '') for k in (1, 2, 3)); paint = CARD.get(s, paint) if s not in ('', 'special', 'port', 'stbd') or not paint else paint
        m = seat.find(r['at'], 60)
        if m and m['kind'] == 'pillar': m.update(kind=kind if kind != 'spar' or r['boye_form'] == 'Stake' else 'pillar', side=s or m['side'], colours=paint)
        else: out.append(mark(r['at'], kind, s, paint, '', r['navn']))
    for m in out:
        if m['kind'] == 'pillar' and not m['colours']: m['colours'] = CARD.get(m['side'], 'Y')
    for r in filter(use, racon or []):
        m = seat.find(r['at'], 60); c = (r['morsetegn'] or '').split(' ')[-1][:1]
        if m: m['light']['racon'] = c or '?'
    say('Norway:', len(out), dict(collections.Counter(m['kind'] for m in out))); return out


TONE = {'white': 'W', 'red': 'R', 'green': 'G', 'yellow': 'Y', 'black': 'B', 'orange': 'O', 'amber': 'Y', 'blue': 'U', 'grey': 'E', 'gray': 'E', 'brown': 'N', 'violet': 'V', 'magenta': 'V'}
tones = lambda s: ''.join(TONE.get(c.strip().lower(), '') for c in re.split(r'[;,/]', s or ''))[:7]
FORM = {'conical': 'cone', 'can': 'can', 'spherical': 'ball', 'pillar': 'pillar', 'spar': 'spar', 'barrel': 'barrel', 'super-buoy': 'float', 'super_buoy': 'float', 'ice_buoy': 'spar', 'ice-buoy': 'spar'}
STAND = {'stake': 'perch', 'withy': 'perch', 'perch': 'perch', 'pole': 'perch', 'post': 'perch', 'tower': 'beacon', 'lattice': 'beacon', 'pile': 'pile', 'cairn': 'cairn', 'buoyant': 'spar'}
CHAR = {'QFl': 'Q', 'VQFl': 'VQ', 'Al': 'Al', 'AlOc': 'Al', 'AlFl': 'Al', 'AlIso': 'Al', 'AlLFl': 'Al', 'AlGr': 'Al', 'AlFFl': 'Al', 'FLFl': 'FFl', 'FlLFl': 'Fl', 'OcFl': 'Oc', 'OcAl': 'Al', 'FlAl': 'Al', 'LFlAl': 'Al', 'IsoAl': 'Al', 'F+Fl': 'FFl', 'F+FL': 'FFl', 'FFL': 'FFl', 'FL': 'Fl', 'LFL': 'LFl', 'ISO': 'Iso', 'OC': 'Oc', 'fl': 'Fl', 'iso': 'Iso', 'oc': 'Oc', 'q': 'Q', 'vq': 'VQ', 'QLFl': 'Q+LFl', 'VQLFl': 'VQ+LFl', 'UQLFl': 'UQ+LFl', 'MO': 'Mo'}
KNOWN = {'F', 'Fl', 'LFl', 'Q', 'VQ', 'UQ', 'Iso', 'Oc', 'IQ', 'IVQ', 'IUQ', 'Mo', 'FFl', 'Al', 'Q+LFl', 'VQ+LFl', 'UQ+LFl'}


def lamps(t):
    """the lights of an object in OpenStreetMap: those with the same rhythm are one light with sectors"""
    parts = {}
    for k, v in t.items():
        if (m := re.match(r'^seamark:light(?::(\d+))?:([a-z_]+)$', k)): parts.setdefault(int(m[1] or 0), {})[m[2]] = v
    base = parts.pop(0, {}); rows = [{**base, **parts[k]} for k in sorted(parts)] if parts else [base] if base else []; flood = False; sets = {}
    for r in rows:
        if r.get('category') in ('floodlight', 'spotlight', 'strip_light'): flood = True; continue
        c = tones(r.get('colour')); kind = re.sub(r'[.\s]', '', r.get('character') or ''); kind = CHAR.get(kind, kind); group = re.sub(r'[()\s]', '', r.get('group') or '')
        if not c and not kind: continue
        if kind not in KNOWN: kind = 'Fl' if kind else ''
        if kind == 'Mo' and not re.match(r'^[A-Za-z]+$', group): group = 'U'
        if group in ('0', '1') and kind != 'Mo': group = ''
        sets.setdefault((kind, group, num(r.get('period')) if r.get('period') else None), []).append((c or 'W', r))
    out = []
    for (kind, group, period), l in sets.items():
        s = next((r.get('sequence') for _, r in l if r.get('sequence')), ''); given = None
        if re.match(r'^[\d.,+()\s]+$', s) and '+' in s:
            q = [(float(v), b == '(') for b, v in re.findall(r'(\(?)(\d+(?:\.\d+)?)\)?', s.replace(',', '.'))]
            if len(q) > 1 and all(a[1] != b[1] for a, b in zip(q, q[1:])): given = [v for v, _ in (q[1:] + q[:1] if q[0][1] else q)]
        cut, far = [], collections.defaultdict(float)
        for c, r in l:
            a, b = (num(r.get('sector_' + e)) if r.get('sector_' + e) not in (None, '', 'shore') else None for e in ('start', 'end')); v = num(r.get('range')) or 0
            for x in c[:2]: far[x] = max(far[x], min(v, 40))
            if a is not None and b is not None and len(c) == 1 and (b - a) % 360 > 0.05: cut.append((c, a % 360, b % 360 or 360))
        letters = ''.join(c for c in 'WRGYBUOVEN' if c in far)
        out.append({'h': next((num(r.get('height')) for _, r in l if num(r.get('height'))), None), 'beat': rhythm(kind, group, period, given), 'colours': letters, 'far': [far[c] for c in letters], 'cut': cut if len(cut) == len(l) else [], 'main': False, 'flood': False, 'racon': ''})
    out.sort(key=lambda q: -max(q['far'] or [0])); return out, flood


def world(home):
    out = []; seat = Near(home); count = collections.Counter()
    for t in TYPES:
        rows = ask(t)
        if rows is None:
            say('::warning title=Sea marks::No answer for', t)
            if t in ('light_major', 'light_minor', 'buoy_lateral', 'beacon_lateral', 'buoy_cardinal'): sys.exit('The most important marks are missing')
            continue
        say('OpenStreetMap,', t, len(rows))
        for e in rows:
            at = (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon']) if 'center' in e else None; g = e.get('tags') or {}
            if not at or g.get('ref:kystverket') or seat.find(at, 120): count['in the Norwegian list'] += 1; continue
            try: q, flood = lamps(g)
            except Exception as x: count['a light that cannot be read'] += 1; say('  ', repr(x)[:80], {k: v for k, v in g.items() if ':light' in k}); q, flood = [], False
            get = lambda k: g.get(f'seamark:{t}:{k}') or ''; name = g.get('seamark:name') or g.get('name') or ''
            if name.isdigit() and len(name) > 4: name = ''
            c, form = get('category'), get('shape'); s = {'port': 'port', 'starboard': 'stbd', 'preferred_channel_port': 'port', 'preferred_channel_starboard': 'stbd'}.get(c, c if c in ('north', 'east', 'south', 'west') else ''); s = 'danger' if 'isolated' in t else 'safe' if 'safe' in t else 'special' if 'special' in t else s; paint = tones(get('colour')) or ('' if s in ('port', 'stbd') else CARD.get(s, ''))
            if t.startswith('buoy'): kind = FORM.get(form, {'port': 'can', 'stbd': 'cone', 'safe': 'ball'}.get(s, 'pillar'))
            elif t.startswith('beacon'): kind = STAND.get(form, 'pile')
            else: kind = {'light_major': 'tower', 'light_minor': 'pole', 'light': 'pole', 'light_float': 'float', 'light_vessel': 'float', 'landmark': 'tower', 'pile': 'pole', 'platform': 'platform'}[t]; paint = tones(g.get('seamark:landmark:colour') or g.get('building:colour') or '')
            if t == 'light_minor' and (g.get('man_made') == 'lighthouse' or g.get('building') == 'lighthouse'): kind = 'house'
            if t == 'landmark' and not (g.get('man_made') == 'lighthouse' or 'lighthouse' in g.get('seamark:landmark:function', '') or 'light' in g.get('seamark:landmark:function', '') or q and max(q[0]['far'] or [0]) >= 6): count['landmark'] += 1; continue
            if kind in ('tower', 'house', 'pole', 'platform') and not q: count['a light without a rhythm'] += 1; continue
            top = 'ball' if 'sphere' in g.get('seamark:topmark:shape', '') and kind == 'perch' else ''; r = (g.get('seamark:radar_transponder:group') or '?')[:1].upper() if g.get('seamark:radar_transponder:category') else ''
            if q: q[0]['main'] = t == 'light_major'; q[0]['flood'] = flood; q[0]['racon'] = r
            out.append(mark(at, kind, s, paint, top, name, light=q[0] if q else None)); out += [mark(at, 'more', '', '', '', name, light=l) for l in q[1:4]]
    # the same light mapped twice
    seen = Near([], 0.02); one = []
    for m in out:
        o = seen.find(m['at'], 25) if m['light'] and m['kind'] != 'more' else None
        if o and o['light'] and o['light']['beat'][:3] == m['light']['beat'][:3] and o['light']['colours'] == m['light']['colours']: count['twice'] += 1; continue
        one.append(m)
        if m['light'] and m['kind'] != 'more': seen.add(m)
    say('The rest of the world:', len(one), dict(collections.Counter(m['kind'] for m in one)), 'left out:', dict(count)); return one


# ---------- the squares ----------
def write(marks, W, H, cols):
    sets = collections.defaultdict(list)
    for m in marks: sets[(min(cols - 1, math.floor((m['at'][1] + 180) / W)), math.floor((m['at'][0] + 90) / H))].append(m)
    out = {}
    for (i, j), l in sorted(sets.items()):
        kinds, beats, a, b = {}, {}, [], []; W0, S0 = i * W - 180, j * H - 90
        for m in sorted(l, key=lambda m: (round(m['at'][0], 2), m['at'][1])):
            w = kinds.setdefault(json.dumps([m['kind'], m['side'], m['colours'], m['top']]), len(kinds)); p = [round((m['at'][0] - S0) * 1e5), round((m['at'][1] - W0) * 1e5), w, m['name']]; z = m['light']
            if not z: a.append(p + ([m['dir']] if m['dir'] >= 0 else [])); continue
            r = beats.setdefault(json.dumps(z['beat']), len(beats)); cut = [v for c, x, y in z['cut'] for v in (z['colours'].index(c), round(x * 10), round(y * 10))]; tail = [cut, (1 if z['main'] else 0) + (2 if z['flood'] else 0), z['racon']]
            while tail and not tail[-1]: tail.pop()
            b.append(p + [round((z['h'] or 0) * 10), r, z['colours'], [round(v * 10) for v in z['far']]] + tail)
        out[(i, j)] = {'w': [json.loads(k) for k in kinds], 'r': [json.loads(k) for k in beats], 'm': a, 'l': b}
    return out


tidy = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':')).replace('.0,', ',').replace('.0]', ']')
os.makedirs(KEEP, exist_ok=True)
if DO == 'get':
    if WHAT == 'norway': got = [kyst(3), kyst(4), kyst(7, False), kyst(8), kyst(9), kyst(10)]; sys.exit(0 if all(g is not None for g in got) else 'No answer from Kystverket')
    got = ask(WHAT); say(WHAT, 'no answer' if got is None else len(got)); sys.exit(0 if got is not None else 1)
home = norway()
if home is None: sys.exit('No answer from Kystverket')
marks = home + world(home); far = [m for m in marks if m['light'] and (m['light']['main'] or max(m['light']['far'] or [0]) >= 10)]; made_at = time.strftime('%Y-%m-%d')
sets = {'all': write(marks, 2, 1, 180), 'far': write(far, 20, 10, 18)}; total = 0
for n, s in sets.items():
    os.makedirs(f'{OUT}/marks/{n}', exist_ok=True)
    for (i, j), d in s.items():
        with open(f'{OUT}/marks/{n}/{i}_{j}.json', 'w') as f: total += f.write(tidy(d))
index = {'made': made_at, 'n': len(marks), 'lights': sum(1 for m in marks if m['light']), 'all': sorted(j * 180 + i for i, j in sets['all']), 'far': sorted(j * 18 + i for i, j in sets['far'])}
with open(f'{OUT}/marks/index.json', 'w') as f: f.write(tidy(index))
near = {'all': {f'{i}_{j}': sets['all'][(i, j)] for i in (92, 93) for j in (148, 149, 150) if (i, j) in sets['all']}, 'far': {k: v for k, v in ((f'{i}_{j}', sets['far'].get((i, j))) for i, j in ((9, 14), (9, 15))) if v}}
with open(f'{OUT}/home.js', 'w') as f: f.write(f'// Lights, buoys and marks between Stavanger and Bergen and the main lights around the North Sea. (c) Kystverket (the Norwegian Coastal Administration), NLOD 2.0, data.norge.no/nlod, and (c) OpenStreetMap contributors, openstreetmap.org/copyright. Made by world/marks.py\nwindow.MARKS={tidy({"made": made_at, **near})};\n')
say(f'{len(marks)} marks, {index["lights"]} with a light, {len(far)} seen from 10 miles or more; {len(sets["all"])} and {len(sets["far"])} squares, {total // 1024} kB; the largest', max((len(tidy(d)) // 1024, k) for k, d in sets['all'].items()), 'kB; home.js', os.path.getsize(f'{OUT}/home.js') // 1024, 'kB')
