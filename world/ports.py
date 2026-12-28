#!/usr/bin/env python3
"""Makes app/data/ports.js: harbours and marinas all over the world, for the search fields and the map.

  ports.py <coast> <harbours.txt.gz> <code-list.csv> <ne_10m_ports.geojson> <ne_10m_admin_0_countries.geojson> <cities1000.json> <home harbours.json> <out.js>

coast and harbours: from the branch world-map (OpenStreetMap). code-list: UN/LOCODE, from https://github.com/datasets/un-locode.
ne_...: Natural Earth. cities1000: GeoNames, from the Python package geonamescache: how large a town is, and its time zone.

Every place is checked against the coast: it must lie within some kilometres of the sea or a large lake. One that lies on land is moved to the nearest water.
Columns in the file: see the end. Towns with a port come from the UN list, single harbours and marinas from OpenStreetMap."""
import base64, collections, csv, functools, gzip, json, math, re, sys, unicodedata
import cv2, numpy as np
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import Point, shape
from unidecode import unidecode

COAST, HARB, LOCODE, NEP, COUNTRIES, CITIES, HOME, OUT = sys.argv[1:9]
S = 1200                                                                 # squares to a degree
idx = gzip.decompress(open(COAST + '/index.bin', 'rb').read())
def kind(i, j): k = 36 * 18 + j * 360 + i; return idx[k >> 2] >> (k & 3) * 2 & 3

@functools.lru_cache(800)
def rings(i, j):
    b = np.frombuffer(gzip.decompress(open('%s/2/%d_%d.bin' % (COAST, i, j), 'rb').read()), np.uint8); end = np.flatnonzero(b < 128); start = np.concatenate([[0], end[:-1] + 1]); v = np.zeros(len(end), np.int64); n = end - start + 1
    for q in range(5): m = n > q; v[m] += (b[start[m] + q].astype(np.int64) & 127) << (7 * q)
    s = (v >> 1) ^ -(v & 1); p = 0; out = []
    for _ in range(2):
        l = []; k = int(v[p]); p += 1
        for _ in range(k): m = int(v[p]); p += 1; l.append(np.cumsum(s[p:p + 2 * m].reshape(m, 2), axis=0)); p += 2 * m
        out.append(l)
    return out

def water(i, j):
    """Squares of real water (the sea, or a lake of some size) in a piece and 0.1 degree around it. Row 0 is the north."""
    m = S // 10; n = S + 2 * m; g = np.ones((n, n), np.uint8)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            a, b = (i + di) % 360, j + dj
            if not 0 <= b < 180: continue
            k = kind(a, b); x0, y0 = m + di * S, m + dj * S; f = np.zeros((n, n), np.uint8)
            if k == 0: continue
            sets = [[np.array([[0, 0], [8192, 0], [8192, 8192], [0, 8192]])], []] if k == 1 else rings(a, b)
            for q, l in enumerate(sets):
                if not l: continue
                f[:] = 0; cv2.fillPoly(f, [np.rint(r * (S / 8192 * 16) + np.array([x0 * 16, y0 * 16]) - 8).astype(np.int32) for r in l], 1, shift=4); box = (slice(max(0, y0), max(0, y0 + S)), slice(max(0, x0), max(0, x0 + S))); g[box][f[box] > 0] = q
    n2, lab, st, _ = cv2.connectedComponentsWithStats(g, connectivity=4); ok = np.zeros(n2, bool); cell = (111.2 / S) ** 2 * math.cos(math.radians(j - 89.5)); L = n
    for c in range(1, n2): x, y, w, h, area = st[c]; ok[c] = area * cell > 8 or (area * cell > 1 and (x == 0 or y == 0 or x + w == L or y + h == L))
    return ok[lab]

key = lambda s: re.sub(r'[^a-z0-9]+', ' ', unidecode(s).lower()).strip()
class Place:
    def __init__(p, name, lat, lon, kind, cc='', **k): p.name = name; p.lat = lat; p.lon = lon; p.kind = kind; p.cc = cc; p.rank = 0; p.tz = ''; p.off = None; p.src = k.get('src', ''); p.pop = 0; p.ne = None; p.also = ''
KM = lambda a, b: 111.2 * math.hypot(a.lat - b.lat, (a.lon - b.lon) * math.cos(math.radians(a.lat)))
xyz = lambda la, lo: np.stack([np.cos(np.radians(la)) * np.cos(np.radians(lo)), np.cos(np.radians(la)) * np.sin(np.radians(lo)), np.sin(np.radians(la))], -1)

# ---- towns of the world: size and time zone
city = list(json.load(open(CITIES)).values()); cla = np.array([c['latitude'] for c in city]); clo = np.array([c['longitude'] for c in city]); tree = cKDTree(xyz(cla, clo)); byname = collections.defaultdict(list)
for q, c in enumerate(city):
    for n in {key(c['name'])} | {key(a) for a in c['alternatenames'] if a and len(a) < 40}: byname[n].append(q)

# ---- places with a port in the UN list
def coord(s):
    m = re.match(r'^(\d\d)(\d\d)([NS])\s*(\d\d\d)(\d\d)([EW])$', s.strip()); return m and ((int(m[1]) + int(m[2]) / 60) * (1 if m[3] == 'N' else -1), (int(m[4]) + int(m[5]) / 60) * (1 if m[6] == 'E' else -1))
un = []; lost = 0; EXTRA = {'IT': ['Venezia']}                                # ports that the list only has as an airport or a railway station
for r in csv.DictReader(open(LOCODE, encoding='utf-8')):
    if ('1' not in r['Function'] and r['Name'] not in EXTRA.get(r['Country'], [])) or r['Status'] in ('XX', 'RQ', 'RR', 'UR'): continue
    name = re.sub(r'\s*\(.*?\)', '', r['Name']).split('/')[0].strip(); c = coord(r['Coordinates']); cand = [q for q in byname.get(key(name), []) if city[q]['countrycode'] == r['Country']]
    if not c:
        if not cand: lost += 1; continue
        if len(cand) > 1:
            cand.sort(key=lambda q: -city[q]['population'])
            if city[cand[0]]['population'] < 8 * city[cand[1]]['population']: lost += 1; continue
        c = (city[cand[0]]['latitude'], city[cand[0]]['longitude'])
    p = Place(name, c[0], c[1], 0, r['Country'], src='un'); un.append(p)
    near = sorted((q for q in cand if KM(p, Place('', city[q]['latitude'], city[q]['longitude'], 0)) < 25), key=lambda q: -city[q]['population'])
    if near:
        q = city[near[0]]; p.pop = q['population']; p.lat, p.lon = q['latitude'], q['longitude']
        if key(q['name']) not in key(name) and key(name) not in key(q['name']): p.also = q['name']            # the name most people outside the country use
        if p.cc == 'AX' and p.also: p.name, p.also = p.also, p.name                                             # Åland speaks Swedish: Mariehamn, not Maarianhamina
print('UN list: %d with a position, %d without' % (len(un), lost))

# ---- large ports of Natural Earth: good positions, and how important they are
ne = [Place(f['properties']['name'], f['geometry']['coordinates'][1], f['geometry']['coordinates'][0], 0, src='ne') for f in json.load(open(NEP))['features']]
for p, f in zip(ne, json.load(open(NEP))['features']): p.ne = f['properties']['scalerank']

# ---- harbours and marinas of OpenStreetMap
osm = []; skipped = collections.Counter()
for l in gzip.open(HARB, 'rt', encoding='utf-8'):
    r = l.rstrip('\n').split('|')
    if len(r) != 12: continue
    _, _, la, lo, name, en, leisure, sea, harbour, land, ind, cat = r; name = re.sub(r'\s+', ' ', name.strip('"').replace('""', '"')).strip(); en = en.strip('"')
    if leisure != 'marina' and sea != 'harbour' and not harbour and land != 'harbour' and ind != 'port': skipped['not a harbour'] += 1; continue
    if leisure == 'slipway' or harbour == 'no': continue
    latin = all(ord(ch) < 0x250 or 0x1e00 <= ord(ch) < 0x1f00 or not ch.isalpha() for ch in name)
    if not latin:
        greek = all(ord(ch) < 0x530 or not ch.isalpha() for ch in name)
        if en and all(ord(ch) < 0x250 or not ch.isalpha() for ch in en): name = en
        elif greek: name = unidecode(name)
        else: skipped['no name in Latin letters'] += 1; continue
    name = re.sub(r'\s+', ' ', name).strip(' .,-')
    if len(key(name)) < 2 or len(name) > 60: skipped['name'] += 1; continue
    if key(name) in ('marina', 'harbour', 'harbor', 'port', 'havn', 'hamn', 'hafen', 'puerto', 'porto', 'dock', 'docks', 'pier', 'jetty', 'liman', 'marina privada', 'private marina', 'boat dock', 'private dock', 'boathouse', 'boat house', 'steg', 'steiger', 'jachthaven', 'yachthafen', 'smabathavn', 'gjestehavn', 'gasthamn', 'port de plaisance', 'puerto deportivo', 'bathavn', 'batforening'): skipped['only says marina'] += 1; continue
    osm.append(Place(name, float(la), float(lo), 2 if leisure == 'marina' or 'marina' in cat else 1, src='osm'))
print('OpenStreetMap: %d' % len(osm), dict(skipped))

# positions that cannot be right: no town of that country anywhere near
near = lambda p, km: {city[n]['countrycode'] for n in tree.query_ball_point(xyz(p.lat, p.lon), km / 6371.0)}
wrong = [p for p in un if p.cc not in near(p, 60) and p.cc not in near(p, 250) and near(p, 250)]; un = [p for p in un if p not in set(wrong)]; print('wrong country, left out: %d, for example %s' % (len(wrong), [(p.name, p.cc) for p in wrong[:8]]))

# ---- a town gets the position of its harbour, where one with its name lies near
ot = cKDTree(xyz(np.array([p.lat for p in osm]), np.array([p.lon for p in osm]))); nt = cKDTree(xyz(np.array([p.lat for p in ne]), np.array([p.lon for p in ne]))); R = 6371.0; moved = 0; used = set()
for p in un:
    k = key(p.name); q = xyz(p.lat, p.lon)
    for n in nt.query_ball_point(q, 30 / R):
        if key(ne[n].name) == k or k in key(ne[n].name).split(' port')[0] and len(k) > 3: p.ne = ne[n].ne; p.lat, p.lon = ne[n].lat, ne[n].lon; used.add(n); break
    best = None
    for n in ot.query_ball_point(xyz(p.lat, p.lon), 12 / R):
        w = key(osm[n].name).split(); d = KM(p, osm[n]) + (0 if osm[n].kind == 2 else 1)
        if (' ' + k + ' ' in ' ' + ' '.join(w) + ' ' or any(x.startswith(k) and len(k) > 3 for x in w)) and (best is None or d < best[0]): best = (d, n)
    if best: o = osm[best[1]]; p.lat, p.lon = o.lat, o.lon; moved += 1
for n, p in enumerate(ne):
    if n not in used: un.append(p)
print('towns moved to their harbour: %d, Natural Earth ports without a UN name: %d' % (moved, len(ne) - len(used)))

# ---- towns between a lake and the sea: the harbour on the side of the sea
HAND = {('SE', 'Stockholm'): (59.3245, 18.0785)}
for p in un:
    if (p.cc, p.name) in HAND: p.lat, p.lon = HAND[(p.cc, p.name)]
# ---- is there water? move everything into it
allp = un + osm; cells = collections.defaultdict(list)
for p in allp: cells[(int(math.floor(p.lon + 180)) % 360, min(179, int(math.floor(p.lat + 90))))].append(p)
m = S // 10
for (i, j), ps in sorted(cells.items(), key=lambda z: (z[0][1], z[0][0])):
    if kind(i, j) == 1 and all(kind((i + a) % 360, min(179, max(0, j + b))) == 1 for a in (-1, 0, 1) for b in (-1, 0, 1)): continue
    w = water(i, j)
    for p in ps:
        c = max(0.05, math.cos(math.radians(p.lat))); x = (p.lon + 180 - i) % 360 * S + m; y = (p.lat + 90 - j) * S + m; far = 6.5; ry = int(far / 111.2 * S) + 1; rx = min(int(ry / c) + 1, 4 * ry)
        xa, xb, ya, yb = max(0, int(x) - rx), min(w.shape[1], int(x) + rx + 1), max(0, int(y) - ry), min(w.shape[0], int(y) + ry + 1); v, u = np.nonzero(w[ya:yb, xa:xb])
        if not len(u): continue
        d = np.hypot((u + xa + 0.5 - x) * c, v + ya + 0.5 - y); q = int(d.argmin()); p.off = d[q] * 111.2 / S
        if p.off > (0.35 if p.src == 'osm' else 0.12): p.lat = (v[q] + ya + 0.5 - m) / S + j - 90; p.lon = (u[q] + xa + 0.5 - m) / S + i - 180
keep = [p for p in allp if p.off is not None and p.off < (2.0 if p.src == 'osm' else 5.0 if p.src == 'un' else 6.5)]; print('near water: %d of %d' % (len(keep), len(allp)))
# towns with a port up a river, which the coast does not show: they stay in the list, as kind 3, if the sea is not too far away
def ocean():
    """Points of the sea near its coasts, from the coarse piece of the whole world (lakes are not in it)."""
    b = np.frombuffer(gzip.decompress(open(COAST + '/0.bin', 'rb').read()), np.uint8); end = np.flatnonzero(b < 128); start = np.concatenate([[0], end[:-1] + 1]); v = np.zeros(len(end), np.int64); n = end - start + 1
    for q in range(5): m = n > q; v[m] += (b[start[m] + q].astype(np.int64) & 127) << (7 * q)
    s = (v >> 1) ^ -(v & 1); p = 1; g = np.ones((1800, 3600), np.uint8); l = []
    for _ in range(int(v[0])): m = int(v[p]); p += 1; l.append(np.cumsum(s[p:p + 2 * m].reshape(m, 2), axis=0) / 65536 * [3600, 1800]); p += 2 * m
    cv2.fillPoly(g, [np.rint(r * 16 - 8).astype(np.int32) for r in l], 0, shift=4); n, lab, st, _ = cv2.connectedComponentsWithStats(g, connectivity=4); big = st[:, 4] > 40; big[0] = False; sea = big[lab].astype(np.uint8); edge = sea & (1 - cv2.erode(sea, np.ones((3, 3), np.uint8))); y, x = np.nonzero(edge); return cKDTree(xyz((y + 0.5) / 10 - 90, (x + 0.5) / 10 - 180))
kt = ocean(); inside = set(map(id, keep)); up = []
for p in un:
    if id(p) not in inside and (p.pop > 30000 or p.ne is not None) and kt.query(xyz(p.lat, p.lon))[0] * R < 95: p.kind = 3; p.off = 99; up.append(p)
keep += up; print('up a river: %d' % len(up))

# ---- countries: the borders of Natural Earth, as long as a town near by is in the same country in the list of GeoNames. If not, the nearest town decides
cs = json.load(open(COUNTRIES))['features']; geo = [shape(f['geometry']) for f in cs]; iso = [f['properties']['ISO_A2_EH'] for f in cs]; st = STRtree(geo)
for p in keep:
    if p.cc: continue
    p.cc = iso[st.nearest(Point(p.lon, p.lat))]; d, q = tree.query(xyz(p.lat, p.lon), 6); near = [city[n]['countrycode'] for e, n in zip(d, q) if e * R < 60 + d[0] * R]
    if p.cc not in near and (d[0] * R < 150 or not re.match('^[A-Z]{2}$', p.cc)): p.cc = near[0]

# ---- home harbours: exact positions, always first
home = [Place(n, la, lo, 0, 'NO', src='home') for n, la, lo in json.load(open(HOME))]
for h in home: h.off = 0; h.pop = max([p.pop for p in keep if key(p.name) == key(h.name) and KM(p, h) < 8] or [0]); h.ne = min([p.ne for p in keep if p.ne is not None and key(p.name) == key(h.name) and KM(p, h) < 8] or [99]); h.ne = None if h.ne == 99 else h.ne
# ---- the port of a capital that lies a little inland
for p in keep:
    if p.name == 'Piraeus' and p.kind == 0: p.also = 'Athens'
# ---- one of each
order = {'home': 0, 'ne': 1, 'un': 1, 'osm': 2}; keep = sorted(home + keep, key=lambda p: (order[p.src], -(p.pop or 0))); seen = collections.defaultdict(list); out = []
for p in keep:
    k = key(p.name)
    if any(KM(p, q) < (8 if p.src != 'osm' else 1.5) for q in seen[k] + (seen[key(p.also)] if p.also else [])): continue
    if p.also: seen[key(p.also)].append(p)                                       # Kérkira and Corfu are one town
    # the same marina under a slightly longer name, close by
    seen[k].append(p); out.append(p)
print('places: %d (towns %d, harbours %d, marinas %d)' % (len(out), sum(p.kind == 0 for p in out), sum(p.kind == 1 for p in out), sum(p.kind == 2 for p in out)))

# ---- how important, and which time zone
d, q = tree.query(xyz(np.array([p.lat for p in out]), np.array([p.lon for p in out])), 12)
for p, ds, qs in zip(out, d, q):
    same = [city[n] for e, n in zip(ds, qs) if city[n]['countrycode'] == p.cc and e * R < 120]; p.tz = (same[0] if same else city[qs[0]])['timezone'] if ds[0] * R < 400 else ''
    s = 0
    if p.kind in (0, 3): s = 1.5 + max(0, math.log10(max(p.pop, 300)) - 2.5) * 1.6
    if p.ne is not None: s = max(s, 4) + (9 - p.ne) * 0.55
    if p.kind == 1: s = 1
    p.rank = int(max(0, min(15, round(s * 1.35))))
print('rank', sorted(collections.Counter(p.rank for p in out).items())); print('no time zone', sum(not p.tz for p in out), 'no country', sum(not p.cc for p in out))

# ---- pack: ordered by place on the globe, so that the steps are small
out.sort(key=lambda p: (int((p.lat + 90) // 5), (1 if int((p.lat + 90) // 5) % 2 else -1) * p.lon)); zones = sorted({p.tz for p in out}); land = sorted({p.cc for p in out}); b = bytearray(); a = c = 0
def num(v):
    v = v * 2 if v >= 0 else -v * 2 - 1
    while v > 127: b.append(v & 127 | 128); v >>= 7
    b.append(v)
for p in out: x, y = round(p.lat * 1e4), round(p.lon * 1e4); num(x - a); num(y - c); a, c = x, y
for p in out: b.append(p.kind | p.rank << 2)
for p in out: b.append(land.index(p.cc))
for p in out: z = zones.index(p.tz); b.append(z & 255); b.append(z >> 8)
b += '\n'.join(p.name + ('\t' + p.also if p.also else '') for p in out).encode(); z = gzip.compress(bytes(b), 9, mtime=0)
open(OUT, 'w').write("/* Harbours and marinas of the world, made by world/ports.py. © OpenStreetMap contributors (ODbL), UN/LOCODE, Natural Earth, GeoNames (CC BY 4.0).\n * %d places: steps in latitude and longitude (1/10000 degree), kind (0 town with a port, 1 harbour, 2 marina, 3 town up a river) and rank,\n * country, time zone, names (with a second name after a tab). */\nwindow.PORTS = { n: %d, land: %s, zones: %s, data: '%s' };\n" % (len(out), len(out), json.dumps(land, separators=(',', ':')), json.dumps(zones, separators=(',', ':')), base64.b64encode(z).decode()))
print('file: %.0f kB, packed data %.0f kB' % (len(open(OUT).read()) / 1e3, len(z) / 1e3))
for n in sys.argv[9:]: print(n, [(p.name, p.also, p.cc, round(float(p.lat), 3), round(float(p.lon), 3), p.kind, p.rank, p.tz, p.src) for p in out if key(p.name).startswith(key(n)) or key(p.also) == key(n)][:5])
