"""Heights of the land for the simulator: heights.py <out folder>

The same corner and direction as app/data/chart.js (UTM zone 32N), in squares of 50 m. Runs on GitHub, see .github/workflows/heights.yml.
First choice: Kartverket, the national terrain model (Nasjonal hoydemodell DTM, CC BY 4.0). If that server does not answer: Copernicus GLO-30.

heights.js: window.HEIGHTS = { w, h, cell, step, source, data }. data: gzip, base64. Each number is the height in steps, as the difference from
left + above - above left, folded (0, -1, 1, -2 ... become 0, 1, 2, 3 ...), 7 bits in a byte, the 8th bit when more follow."""
import base64, gzip, io, re, sys, time, urllib.parse, urllib.request
import numpy as np, rasterio
from rasterio.warp import Resampling, reproject
from rasterio.transform import from_origin

OUT = sys.argv[1]; WEST, NORTH, CELL, W, H, STEP = 258000, 6735800, 50, 1520, 3136, 2
WCS = 'https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25832?'


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'SailRoutePlanner (github.com/Merqoz/Shippathoptimizer)'}), timeout=120) as r:
                return r.read()
        except Exception as e:
            why = e; body = e.read()[:300] if hasattr(e, 'read') else b''; print('  no answer:', repr(e), body, flush=True); time.sleep(4 * (k + 1))
    raise why


def kartverket():
    caps = get(WCS + 'service=WCS&request=GetCapabilities&version=2.0.1').decode('utf-8', 'replace'); names = re.findall(r'<(?:wcs:)?CoverageId>([^<]+)<', caps); print('coverages', names[:12], flush=True)
    if not names: raise ValueError('no coverage in the list: ' + caps[:400])
    name = next((n for n in names if 'topo' in n), names[0]); about = get(WCS + urllib.parse.urlencode(dict(service='WCS', request='DescribeCoverage', version='2.0.1', coverageId=name))).decode('utf-8', 'replace'); axes = re.search(r'axisLabels="([^"]+)"', about); axes = axes.group(1).split() if axes else ['x', 'y']; print('axes', axes, 'formats', re.findall(r'<[^>]*formatSupported>([^<]+)<', caps)[:8], flush=True)
    n = 200; out = np.zeros((H, W), 'f4'); done = 0
    for j in range(0, H, n):
        for i in range(0, W, n):
            w, h = min(n, W - i), min(n, H - j); x0, y1 = WEST + i * CELL, NORTH - j * CELL; x1, y0 = x0 + w * CELL, y1 - h * CELL
            q = [('service', 'WCS'), ('request', 'GetCoverage'), ('version', '2.0.1'), ('coverageId', name), ('format', 'image/tiff'), ('subset', f'{axes[0]}({x0},{x1})'), ('subset', f'{axes[1]}({y0},{y1})'), ('scaleSize', f'{axes[0]}({w}),{axes[1]}({h})')]
            data = get(WCS + urllib.parse.urlencode(q))
            if data[:2] not in (b'II', b'MM'):
                at = data.find(b'II*\x00'); 
                if at < 0: raise ValueError('not a picture: ' + repr(data[:500]))
                data = data[at:]
            with rasterio.open(io.BytesIO(data)) as r:
                a = r.read(1, out_shape=(h, w), resampling=Resampling.average).astype('f4'); none = r.nodata
            if none is not None: a[a == none] = 0
            a[~np.isfinite(a) | (a < -50) | (a > 2600)] = 0; out[j:j + h, i:i + w] = a; done += 1
            if done % 16 == 1: print('piece', done, 'highest', a.max(), 'share above 1 m', float((a > 1).mean()), flush=True)
    return out, 'Kartverket, Nasjonal hoydemodell (CC BY 4.0)'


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


best = None
for f in (kartverket, copernicus):
    try:
        a, source = f(); print(f.__name__, 'highest', a.max(), 'share of land', float((a > 1).mean()), flush=True)
        if a.max() > 900 and (a > 1).mean() > 0.2: best = (a, source); break
        print('  does not look right')
    except Exception as e: print(f.__name__, 'failed:', repr(e), flush=True)
if not best: sys.exit('no heights')
a, source = best; q = np.maximum(0, np.round(a / STEP)).astype('i4'); p = np.pad(q, ((1, 0), (1, 0))); d = p[1:, 1:] - p[1:, :-1] - p[:-1, 1:] + p[:-1, :-1]; z = np.where(d < 0, -2 * d - 1, 2 * d).ravel()
b = bytearray()
for v in z.tolist():
    while v > 127: b.append(v & 127 | 128); v >>= 7
    b.append(v)
data = base64.b64encode(gzip.compress(bytes(b), 9, mtime=0)).decode()
with open(OUT + '/heights.js', 'w') as f: f.write(f'// Heights of the land, squares of {CELL} m from the north-west corner of the chart. Source: {source}. Made by world/heights.py\nwindow.HEIGHTS={{w:{W},h:{H},cell:{CELL},step:{STEP},source:"{source}",data:"{data}"}};\n')
print('written', len(data) // 1024, 'kB from', source)
