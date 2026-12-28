#!/usr/bin/env python3
"""Makes app/data/world.js: the coast of the whole world in one coarse piece, the list of the finer pieces, names of seas and islands, and narrow straits.

  names.py <coast> <ne_10m_geography_marine_polys.geojson> <ne_10m_geography_regions_polys.geojson> <ne_10m_geography_regions_points.geojson> <doors.json> <out.js>

coast: from the branch world-map (OpenStreetMap). ne_...: Natural Earth. doors.json: from doors.js."""
import base64, json, math, sys
from shapely import affinity
from shapely.geometry import shape
from shapely.ops import polylabel
COAST, SEAS, LANDS, POINTS, DOORS, OUT = sys.argv[1:7]
b64 = lambda f: base64.b64encode(open(f, 'rb').read()).decode()
def spot(g):
    """The point furthest from the edge, and how far that is (km)."""
    if g.geom_type != 'Polygon': g = max(g.geoms, key=lambda p: p.area * math.cos(math.radians(p.centroid.y)))
    c = max(0.1, math.cos(math.radians(g.centroid.y))); q = affinity.scale(g.simplify(0.02), c, 1, origin=(0, 0)); q = q if q.is_valid else q.buffer(0); q = q if q.geom_type == 'Polygon' else max(q.geoms, key=lambda p: p.area); p = polylabel(q, 0.05); return p.y, p.x / c, p.distance(q.exterior) * 111.2
fixed = {'North Atlantic Ocean': (33, -42), 'South Atlantic Ocean': (-28, -14), 'North Pacific Ocean': (28, -165), 'South Pacific Ocean': (-30, -122), 'INDIAN OCEAN': (-24, 80), 'Arctic Ocean': (80, -160), 'SOUTHERN OCEAN': (-60, 100)}
names = {'Skagerrak': 'Skagerrak'}; seas = []; seen = set()
for f in json.load(open(SEAS))['features']:
    p = f['properties']; n = p['name'] or ''
    if not n or p['featurecla'] in ('river', 'reef', 'generic', 'lagoon'): continue
    if n in fixed: y, x = fixed[n]; r = 9999; n = n.title() if n.isupper() else n
    else: y, x, r = spot(shape(f['geometry'])); n = p.get('name_en') or n
    if n.isupper(): n = n.title()
    if (n, round(y)) in seen: continue
    seen.add((n, round(y))); seas.append([n, round(y, 2), round(x, 2), int(p['scalerank']), min(9999, round(r))])
islands = []; seen = {}
for f in json.load(open(LANDS))['features']:
    p = f['properties']
    if p['FEATURECLA'] not in ('Island', 'Island group'): continue
    n = p.get('NAME_EN') or p['NAME']; y, x, r = spot(shape(f['geometry'])); islands.append([n, round(y, 3), round(x, 3), int(p['SCALERANK']), round(r, 1), 1 if p['FEATURECLA'] == 'Island group' else 0]); seen[n] = 1
for f in json.load(open(POINTS))['features']:
    p = f['properties']
    if p['featurecla'] != 'island' or p['name'] in seen: continue
    islands.append([p['name'], round(p['lat_y'], 3), round(p['long_x'], 3), int(p['scalerank']), 3, 0])
seas.sort(key=lambda z: (z[3], -z[4])); islands.sort(key=lambda z: (z[3], -z[4]))
short = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
open(OUT, 'w').write("/* The world, made by world/names.py. Coast © OpenStreetMap contributors (ODbL), names from Natural Earth (public domain).\n * coast: the whole world in one coarse piece; index: which finer pieces there are (see world/coast.c); seas: name, latitude, longitude, importance, km to the edge;\n * islands: the same, and 1 for a group of islands; doors: the middle of narrow straits, to keep them open on charts with large squares. */\nwindow.WORLD = {\n  seas: %s,\n  islands: %s,\n  doors: %s,\n  index: '%s',\n  coast: '%s'\n};\n" % (short(seas), short(islands), short(json.load(open(DOORS))), b64(COAST + '/index.bin'), b64(COAST + '/0.bin')))
print('%d seas, %d islands, %.0f kB' % (len(seas), len(islands), len(open(OUT, encoding='utf-8').read()) / 1e3)); print([z[:4] for z in seas[:16]]); print([z[:5] for z in islands if z[0] in ('Majorca', 'Mallorca', 'Gotland', 'Crete', 'Öland', 'Bornholm', 'Ibiza', 'Shetland Islands', 'Mainland')])
