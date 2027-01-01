"""Kartverket's tide zones between Bergen and Haugesund, for the simulator without the internet: python3 levels.py <out folder>

Asks Kartverket's water level service (CC BY 4.0) at a net of places, 6 km apart, which zone they lie in, and gets the tables of one year and the levels of each zone.
world/tides.mjs works out the parts of the tide from these tables. To be run once: the tides do not change."""
import base64, collections, gzip, json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
ASK = 'https://vannstand.kartverket.no/tideapi.php'; OUT = sys.argv[1]; STEP = 6000; took = []

def get(**q):
    for n in range(4):
        try:
            t0 = time.time()
            with urllib.request.urlopen(ASK + '?' + '&'.join(f'{k}={v}' for k, v in q.items()), timeout=40) as r: d = r.read().decode('utf-8'); took.append(time.time() - t0); return d
        except Exception as e: print('again', q.get('lat'), q.get('lon'), e, flush=True); time.sleep(4 * (n + 1))
    return ''

def latlon(e, n):                                          # UTM 32N to degrees
    import math; a = 6378137.0; f = 1 / 298.257223563; e2 = f * (2 - f); k0 = 0.9996; x = e - 500000; m = n / k0; mu = m / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256)); e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    p = mu + (1.5 * e1 - 27 * e1 ** 3 / 32) * math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu) + 151 * e1 ** 3 / 96 * math.sin(6 * mu); ep = e2 / (1 - e2); c1 = ep * math.cos(p) ** 2; t1 = math.tan(p) ** 2; n1 = a / math.sqrt(1 - e2 * math.sin(p) ** 2); r1 = a * (1 - e2) / (1 - e2 * math.sin(p) ** 2) ** 1.5; d = x / (n1 * k0)
    lat = p - n1 * math.tan(p) / r1 * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep) * d ** 4 / 24 + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep - 3 * c1 ** 2) * d ** 6 / 720)
    lon = (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep + 24 * t1 ** 2) * d ** 5 / 120) / math.cos(p); return math.degrees(lat), 9 + math.degrees(lon)

s = open('app/data/chart.js').read(); w, h, cell = (int(re.search(r'\b%s:(\d+)' % k, s)[1]) for k in ('w', 'h', 'cell')); west, north = (int(re.search(r'\b%s:(\d+)' % k, s)[1]) for k in ('west', 'north')); depth = gzip.decompress(base64.b64decode(re.search(r'depth:"([^"]+)"', s)[1]))
wet = lambda i, j: (depth[(j * w + i) >> 1] >> (4 * ((j * w + i) & 1)) & 15) > 0
spots = []
for y in range(STEP // 2, h * cell, STEP):
    for x in range(STEP // 2, w * cell, STEP):
        near = [(a * a + b * b, a, b) for a in range(-40, 41, 4) for b in range(-40, 41, 4) if 0 <= x // cell + a < w and 0 <= y // cell + b < h and wet(x // cell + a, y // cell + b)]
        if near: _, a, b = min(near); spots.append((x + a * cell, y + b * cell))
print(len(spots), 'places', flush=True); zones = collections.OrderedDict(); rows = []
def zone(p):
    lat, lon = latlon(west + p[0], north - p[1]); return p, lat, lon, get(lat=f'{lat:.5f}', lon=f'{lon:.5f}', fromtime='2027-01-01T00:00', totime='2027-01-01T02:00', datatype='all', refcode='cd', place='', file='', lang='en', interval=60, dst=0, tzone=0, tide_request='locationdata')
pool = ThreadPoolExecutor(5)
for k, ((x, y), lat, lon, t) in enumerate(pool.map(zone, spots)):
    if k % 40 == 0: print(k, 'asked, a question takes', round(sum(took) / max(1, len(took)), 2), 's', flush=True)
    m = re.search(r'<location ([^>]*)>', t); a = dict(re.findall(r'(\w+)="([^"]*)"', m[1])) if m else None; rows.append([x, y, round(lat, 5), round(lon, 5), a and [a.get('name'), a.get('code'), a.get('delay'), a.get('factor'), a.get('obscode')]])
    if a: zones.setdefault((a['code'], a['delay'], a['factor']), []).append((x, y, lat, lon, a))
print(len(zones), 'zones', flush=True)
for k, l in zones.items(): print(k, l[0][4].get('name'), len(l), l[0][4].get('obscode'), flush=True)
json.dump(rows, open(OUT + '/places.json', 'w'), ensure_ascii=False)
def table(z):                                              # the tables of one year for the place in the middle of each zone
    k, l = z
    cx = sum(p[0] for p in l) / len(l); cy = sum(p[1] for p in l) / len(l); x, y, lat, lon, a = min(l, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2); text = []
    for m in range(1, 13, 3):
        end = f'{2027 + (m + 3 > 12)}-{(m + 2) % 12 + 1:02d}-01T00:00'; t = get(lat=f'{lat:.5f}', lon=f'{lon:.5f}', fromtime=f'2027-{m:02d}-01T00:00', totime=end, datatype='pre', refcode='cd', place='', file='', lang='en', interval=60, dst=0, tzone=0, tide_request='locationdata'); text.append(t)
    v = [(q[1], q[0]) for t in text for q in re.findall(r'value="([-\d.]+)" time="([^"]+)"', t)]; levels = get(lat=f'{lat:.5f}', lon=f'{lon:.5f}', refcode='cd', lang='en', tide_request='locationlevels'); name = '_'.join(k).replace('.', '').replace('-', 'm')
    json.dump({'x': x, 'y': y, 'lat': lat, 'lon': lon, 'zone': a, 'levels': levels, 'table': v}, gzip.open(f'{OUT}/{name}.json.gz', 'wt'), ensure_ascii=False); print(name, len(v), 'heights', v[:1], v[-1:], flush=True)
list(pool.map(table, zones.items()))
