#!/usr/bin/env python3
"""Lakes that people sail on, written as a .shp file for coast.c:  lakes.py <map.geo.json> <lakes.shp>

Their shores come from OpenStreetMap (Overpass), by name. All other lakes over 1000 km2, only for the look of the map, come from the earth-lands set of geo-maps
(OpenStreetMap too, but with a kilometre or more between the points)."""
import json, struct, sys, time, urllib.parse, urllib.request
import numpy as np

NAMES = """Vänern|Vättern|Mälaren|Hjälmaren|Storsjön|Siljan|Mjøsa|Tyrifjorden|Randsfjorden|Femunden|Saimaa|Päijänne|Inarijärvi|Oulujärvi|Pielinen|Ладожское озеро|Онежское озеро|Байкал|озеро Байкал|Bodensee|Müritz|Chiemsee|Starnberger See|Ammersee
Schweriner See|Plauer See|Steinhuder Meer|Großer Plöner See|Lac Léman|Lac de Neuchâtel|Zürichsee|Vierwaldstättersee|Thunersee|Bielersee|Lago di Garda|Lago Maggiore|Lago di Como|Lago Trasimeno|Lago di Bolsena|Lago d'Iseo|Balaton|Neusiedler See|Attersee|Traunsee
IJsselmeer|Markermeer|Grevelingenmeer|Lough Neagh|Lough Derg|Lough Ree|Lough Corrib|Loch Ness|Loch Lomond|Windermere|Śniardwy|Mamry|Lac du Bourget|Lac d'Annecy|Lake Superior|Lake Michigan|Lake Huron|Lake Erie|Lake Ontario|Lake Champlain
Lake Winnipeg|Lake Winnipesaukee|Great Salt Lake|Lake Tahoe|Lake Okeechobee|Lake Simcoe|Lake Nipissing|Lake Saint Clair|Lake St. Clair|Lake of the Woods|Great Slave Lake|Great Bear Lake|Flathead Lake|Lago Titicaca|Lago de Nicaragua|Lago Cocibolca|Lago Nahuel Huapi
Lago Llanquihue|Lake Victoria|Lake Tanganyika|Lake Malawi|Lake Kariba|Lake Volta|Lake Taupo|Lake Taupō|Lake Taupō (Taupōmoana)|Lake Wakatipu|琵琶湖|Lake Pontchartrain|Georgian Bay""".replace('\n', '|').split('|')
SERVERS = ['https://overpass-api.de', 'https://overpass.private.coffee', 'https://maps.mail.ru/osm/tools/overpass']

def area(h): x = h[:, 0] * np.cos(np.radians(h[:, 1].mean())); return abs((x[:-1] * h[1:, 1] - x[1:] * h[:-1, 1]).sum() / 2) * 111.195 ** 2          # km2

def ask(names):
    q = '[out:json][timeout:300][maxsize:900000000];(' + ''.join('%s["natural"="water"]["name"=%s];' % (k, json.dumps(n, ensure_ascii=False)) for n in names for k in ('relation', 'way')) + ');out geom;'
    for n in range(7):
        try:
            r = urllib.request.Request(SERVERS[n % 3] + '/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'SailRoutePlanner/1.2 (https://github.com/Merqoz/Shippathoptimizer)'})
            return json.loads(urllib.request.urlopen(r, timeout=360).read())['elements']
        except Exception as e: print('no answer from', SERVERS[n % 3], str(e)[:100]); time.sleep(12)
    return []

def join(ways):
    """Pieces of shore, put together to closed rings."""
    ways = [w for w in ways if len(w) > 1]; out = []
    while ways:
        r = ways.pop()
        while r[0] != r[-1]:
            for k, w in enumerate(ways):
                if w[0] == r[-1]: r = r + w[1:]
                elif w[-1] == r[-1]: r = r + w[-2::-1]
                elif w[-1] == r[0]: r = w[:-1] + r
                elif w[0] == r[0]: r = w[:0:-1] + r
                else: continue
                ways.pop(k); break
            else: r = None; break
        if r and len(r) > 3: out.append(np.array(r, '<f8'))
    return out

lakes = []; seen = {}
for k in range(0, len(NAMES), 12):
    for e in ask(NAMES[k:k + 12]):
        geo = lambda g: [(p['lon'], p['lat']) for p in g if p]
        if e['type'] == 'way': rings = [[geo(e['geometry'])], []]
        else: rings = [[geo(m['geometry']) for m in e['members'] if m['type'] == 'way' and m.get('geometry') and (m['role'] == 'inner') == inner] for inner in (False, True)]
        outer, inner = join(rings[0]), join(rings[1]); size = sum(map(area, outer))
        if size < 9: continue
        n = e['tags']['name']; lakes.append((outer, inner)); seen[n] = max(seen.get(n, 0), size); print('%s: %.0f km2, %d points, %d islands' % (n, size, sum(map(len, outer)), len(inner)))
print('not found:', ', '.join(n for n in NAMES if n not in seen)); mids = [o[len(o) // 2] for l in lakes for o in l[0]]; boxes = [(o.min(0), o.max(0)) for l in lakes for o in l[0] if area(o) > 9]

g = json.load(open(sys.argv[1])); shapes = g['geometries'] if 'geometries' in g else [f['geometry'] for f in g['features']]; more = 0; rings = [r for l in lakes for r in l[0] + l[1]]
for q in shapes:
    for p in ([q['coordinates']] if q['type'] == 'Polygon' else q['coordinates']):
        for h in p[1:]:                                                 # the holes in the land
            if len(h) < 5: continue
            h = np.asarray(h, '<f8')
            if area(h) < 1000: continue
            c = (h.min(0) + h.max(0)) / 2
            if any((a < c).all() and (c < b).all() for a, b in boxes): continue
            rings.append(h); more += 1
with open(sys.argv[2], 'wb') as f:
    f.write(b'\0' * 100)
    for n, h in enumerate(rings): body = struct.pack('<i4dii', 5, h[:, 0].min(), h[:, 1].min(), h[:, 0].max(), h[:, 1].max(), 1, len(h)) + struct.pack('<i', 0) + h.tobytes(); f.write(struct.pack('>ii', n + 1, len(body) // 2) + body)
line = '%d lakes from OpenStreetMap by name, %d other large ones, %d rings. Not found: %s' % (len(lakes), more, len(rings), ', '.join(n for n in NAMES if n not in seen)); print(line); print('::notice title=Lakes::' + line)
if len(lakes) < 25: sys.exit('Too few lakes: the servers may be busy. Try again later.')
