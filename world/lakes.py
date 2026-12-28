"""Lakes larger than 8 km2 from the earth-lands set of geo-maps (OpenStreetMap, ODbL), written as a .shp file for coast.c.
python3 lakes.py <map.geo.json> <lakes.shp>"""
import json, struct, sys
import numpy as np
g = json.load(open(sys.argv[1])); shapes = g['geometries'] if 'geometries' in g else [f['geometry'] for f in g['features']]; n = 0
with open(sys.argv[2], 'wb') as f:
    f.write(b'\0' * 100)
    for q in shapes:
        for p in ([q['coordinates']] if q['type'] == 'Polygon' else q['coordinates']):
            for h in p[1:]:                                             # the holes in the land
                if len(h) < 5: continue
                h = np.asarray(h, '<f8'); x = h[:, 0] * np.cos(np.radians(h[:, 1].mean()))
                if abs((x[:-1] * h[1:, 1] - x[1:] * h[:-1, 1]).sum() / 2) * 111195 ** 2 < 8e6: continue
                n += 1; body = struct.pack('<i4dii', 5, h[:, 0].min(), h[:, 1].min(), h[:, 0].max(), h[:, 1].max(), 1, len(h)) + struct.pack('<i', 0) + h.tobytes(); f.write(struct.pack('>ii', n, len(body) // 2) + body)
print(n, 'lakes')
