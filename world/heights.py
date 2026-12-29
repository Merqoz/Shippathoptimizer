"""Heights of the land for the simulator: heights.py <out folder>

The same corner and direction as app/data/chart.js (UTM zone 32N), in squares of 50 m. Runs on GitHub, see .github/workflows/heights.yml.
Source: Copernicus DEM GLO-30, free for everyone.

heights.js: window.HEIGHTS = { w, h, cell, step, source, data }. data: gzip, base64. Each number is the height in steps, as the difference from
left + above - above left, folded (0, -1, 1, -2 ... become 0, 1, 2, 3 ...), 7 bits in a byte, the 8th bit when more follow."""
import base64, gzip, io, sys, time, urllib.request
import numpy as np, rasterio
from rasterio.warp import Resampling, reproject
from rasterio.transform import from_origin

OUT = sys.argv[1]; WEST, NORTH, CELL, W, H, STEP = 258000, 6735800, 50, 1520, 3136, 2


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'SailRoutePlanner (github.com/Merqoz/Shippathoptimizer)'}), timeout=120) as r:
                return r.read()
        except Exception as e:
            why = e; body = e.read()[:300] if hasattr(e, 'read') else b''; print('  no answer:', repr(e), body, flush=True); time.sleep(4 * (k + 1))
    raise why


def copernicus():
    out = np.zeros((H, W), 'f4'); to = from_origin(WEST, NORTH, CELL, CELL)
    for n in (59, 60):
        for e in (4, 5, 6):
            t = f'Copernicus_DSM_COG_10_N{n:02d}_00_E{e:03d}_00_DEM'
            try: data = get(f'https://copernicus-dem-30m.s3.amazonaws.com/{t}/{t}.tif', 2)
            except Exception as x: print('  left out', t, repr(x)); continue
            with rasterio.open(io.BytesIO(data)) as r:
                part = np.zeros((H, W), 'f4'); reproject(rasterio.band(r, 1), part, dst_transform=to, dst_crs='EPSG:25832', resampling=Resampling.average, dst_nodata=0); out = np.maximum(out, part); print(t, 'highest', part.max(), flush=True)
    return out, 'Copernicus DEM GLO-30, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved'


a, source = copernicus(); print('highest', a.max(), 'share of land', float((a > 1).mean()), flush=True)
if a.max() < 900 or (a > 1).mean() < 0.2: sys.exit('the heights do not look right')
q = np.maximum(0, np.round(a / STEP)).astype('i4'); p = np.pad(q, ((1, 0), (1, 0))); d = p[1:, 1:] - p[1:, :-1] - p[:-1, 1:] + p[:-1, :-1]; z = np.where(d < 0, -2 * d - 1, 2 * d).ravel()
b = bytearray()
for v in z.tolist():
    while v > 127: b.append(v & 127 | 128); v >>= 7
    b.append(v)
data = base64.b64encode(gzip.compress(bytes(b), 9, mtime=0)).decode()
with open(OUT + '/heights.js', 'w') as f: f.write(f'// Heights of the land, squares of {CELL} m from the north-west corner of the chart. Source: {source}. Made by world/heights.py\nwindow.HEIGHTS={{w:{W},h:{H},cell:{CELL},step:{STEP},source:"{source}",data:"{data}"}};\n')
print('written', len(data) // 1024, 'kB from', source)
