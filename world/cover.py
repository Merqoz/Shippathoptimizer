"""What grows or stands on the land, for the simulator: cover.py <out folder>

The same corner and direction as app/data/chart.js (UTM zone 32N), in squares of 50 m. Runs on GitHub, see .github/workflows/cover.yml.
Source: ESA WorldCover 2021, squares of 10 m, CC BY 4.0.

cover.js: window.COVER = { w, h, cell, source, data }. data: gzip, base64, one byte for each square, row by row from the north-west:
  bits 0-2: how much of it is forest, 0 to 7   bits 3-5: how much is built on, 0 to 7   bits 6-7: what the rest is mostly: 0 grass, field or heath, 1 bare rock, 2 moss or marsh, 3 water or snow"""
import base64, gzip, sys
import numpy as np, rasterio
from rasterio.warp import Resampling, reproject
from rasterio.transform import from_origin

OUT = sys.argv[1]; WEST, NORTH, CELL, W, H, FINE = 258000, 6735800, 50, 1520, 3136, 10
n = CELL // FINE; big = np.zeros((H * n, W * n), 'u1'); to = from_origin(WEST, NORTH, FINE, FINE)
for lat in (57, 60):
    for lon in (3, 6):
        u = f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{lat:02d}E{lon:03d}_Map.tif'
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY=4, GDAL_HTTP_RETRY_DELAY=5):
            with rasterio.open(u) as r:
                part = np.zeros_like(big); reproject(rasterio.band(r, 1), part, dst_transform=to, dst_crs='EPSG:25832', resampling=Resampling.nearest, dst_nodata=0, num_threads=4); big = np.where(part > 0, part, big); print(u[-40:], 'squares', int((part > 0).sum()), flush=True)
names = {10: 'forest', 20: 'bushes', 30: 'grass', 40: 'fields', 50: 'built', 60: 'bare', 70: 'snow', 80: 'water', 90: 'marsh', 95: 'mangrove', 100: 'moss'}; v, c = np.unique(big, return_counts=True); print({names.get(int(a), int(a)): round(float(b) / big.size, 4) for a, b in zip(v, c)}, flush=True)
if (big == 10).mean() < 0.05 or (big == 50).mean() < 0.002: sys.exit('the land cover does not look right')
share = lambda *k: np.isin(big, k).reshape(H, n, W, n).mean((1, 3)); wood, town, rock, moss, wet, green = share(10), share(50), share(60), share(90, 100), share(70, 80, 0), share(20, 30, 40)
land = np.maximum(1e-6, 1 - wet); q = lambda a: np.minimum(7, np.round(a / land * 7)).astype('u1') * (land > 0.08); kind = np.argmax(np.stack([green, rock, moss, np.where(land > 0.08, 0, wet)]), 0).astype('u1')
out = (q(wood) | q(town) << 3 | kind << 6).astype('u1'); data = base64.b64encode(gzip.compress(out.tobytes(), 9, mtime=0)).decode(); source = 'ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium'
with open(OUT + '/cover.js', 'w') as f: f.write(f'// What grows or stands on the land, squares of {CELL} m from the north-west corner of the chart. Source: {source}, CC BY 4.0. Made by world/cover.py\nwindow.COVER={{w:{W},h:{H},cell:{CELL},source:"{source}",data:"{data}"}};\n')
print('written', len(data) // 1024, 'kB')
