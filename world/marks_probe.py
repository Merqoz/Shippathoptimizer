"""A first look at two sources of sea marks: marks_probe.py <out folder>. Runs once on GitHub, see .github/workflows/marks.yml."""
import gzip, json, socket, sys, time, urllib.parse, urllib.request
OUT = sys.argv[1]; UA = {'User-Agent': 'SailRoutePlanner (github.com/Merqoz/Shippathoptimizer)'}
old = socket.getaddrinfo; socket.getaddrinfo = lambda h, p, *a, **k: [x for x in old(h, p, *a, **k) if x[0] == socket.AF_INET] or old(h, p, *a, **k)
BOX = (59.0, 4.3, 61.0, 6.8)


def get(url, data=None, wait=120, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, UA), timeout=wait) as r: return r.read()
        except Exception as e:
            body = ''
            if hasattr(e, 'read'):
                try: body = e.read()[:300]
                except Exception: pass
            print('  no answer:', url[:150], repr(e)[:160], body, flush=True); time.sleep(5 * (k + 1))
    return None


def save(name, b):
    with gzip.open(f'{OUT}/{name}.gz', 'wb', 9) as f: f.write(b)
    print('saved', name, len(b), flush=True)


# 1. the Norwegian Coastal Administration
root = 'https://maps.kystverket.cloudgis.no/enterprise/rest/services/PROD/nfs_sistop_ekstern_prod/MapServer'
b = get(root + '?f=json', tries=2)
if b:
    save('kyst-service.json', b)
    try: d = json.loads(b)
    except Exception as e: d = {}; print('not json', b[:300])
    for l in (d.get('layers') or []) + (d.get('tables') or []):
        i = l['id']; q = get(f'{root}/{i}?f=json', tries=2)
        if not q: continue
        z = json.loads(q); print('LAYER', i, l.get('name'), z.get('type'), z.get('geometryType'), 'max', z.get('maxRecordCount'), flush=True); print('   fields:', ', '.join(f"{f['name']}:{f['type'][13:]}" for f in z.get('fields') or []), flush=True)
        if z.get('type') == 'Group Layer': continue
        n = get(f'{root}/{i}/query?' + urllib.parse.urlencode({'where': '1=1', 'returnCountOnly': 'true', 'f': 'json'}), tries=2); print('   count', (n or b'')[:100], flush=True)
        save(f'kyst-layer-{i}.json', q); rows, at = [], 0
        while at < 40000:
            p = {'where': '1=1', 'outFields': '*', 'f': 'json', 'outSR': 4326, 'resultOffset': at, 'resultRecordCount': 1000, 'returnGeometry': 'true'}
            if z.get('geometryType'): p.update(geometry=f'{BOX[1]},{BOX[0]},{BOX[3]},{BOX[2]}', geometryType='esriGeometryEnvelope', inSR=4326, spatialRel='esriSpatialRelIntersects')
            q = get(f'{root}/{i}/query?' + urllib.parse.urlencode(p), tries=2)
            if not q: break
            e = json.loads(q); f = e.get('features') or []
            if e.get('error'): print('   error', str(e['error'])[:300]); break
            rows += f; at += len(f)
            if not f or not e.get('exceededTransferLimit') and len(f) < 1000: break
        print('   in the box', len(rows), flush=True); save(f'kyst-rows-{i}.json', json.dumps(rows, ensure_ascii=False).encode())
        for r in rows[:2]: print('   ', json.dumps(r, ensure_ascii=False)[:1500], flush=True)
wfs = 'https://maps.kystverket.cloudgis.no/enterprise/services/PROD/nfs_sistop_ekstern_prod/MapServer/WFSServer'
b = get(wfs + '?service=WFS&request=GetCapabilities', tries=2)
if b: save('kyst-wfs.xml', b)

# 2. OpenStreetMap
q = f'[out:json][timeout:180];nwr["seamark:type"]({",".join(map(str, BOX))});out tags center qt;'
for host in ('https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'):
    b = get(host, urllib.parse.urlencode({'data': q}).encode(), 200, 2)
    if b and b[:1] == b'{': save('osm-home.json', b); break
# how many there are in the whole world, by type
b = get('https://taginfo.openstreetmap.org/api/4/key/values?key=seamark%3Atype&sortname=count&sortorder=desc&rp=60&page=1', tries=2)
if b: save('taginfo.json', b); print(', '.join(f"{v['value']} {v['count']}" for v in json.loads(b)['data']))
