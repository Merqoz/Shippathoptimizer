"""The tide tables of one year for some places between Bergen and Haugesund, so that the simulator knows the height of the water there without the internet: python3 levels.py <out folder>

From Kartverket's water level service (CC BY 4.0). It answers only about thirty questions in a row, so this asks few, one at a time and with a pause. world/tides.mjs works out the parts of the tide from the tables."""
import gzip, json, re, sys, time, urllib.request
ASK = 'https://vannstand.kartverket.no/tideapi.php'; OUT = sys.argv[1]
PLACES = [('Haugesund', 59.4136, 5.268), ('Espevaer', 59.585, 5.145), ('Olen', 59.60, 5.80), ('Mosterhamn', 59.70, 5.38), ('Skanevik', 59.735, 5.93), ('Slatteroy', 59.9083, 5.068), ('Rosendal', 59.99, 6.0), ('Bekkjarvik', 60.007, 5.214), ('Glesvaer', 60.20, 5.03), ('Herdla', 60.56, 4.95), ('Hernar', 60.61, 4.82), ('Vaksdal', 60.48, 5.74)]

def get(**q):
    for n in range(3):
        try:
            with urllib.request.urlopen(ASK + '?' + '&'.join(f'{k}={v}' for k, v in q.items()), timeout=120) as r: d = r.read().decode('utf-8')
            time.sleep(7); return d
        except Exception as e: print('again', q.get('lat'), q.get('lon'), e, flush=True); time.sleep(60)
    return ''

for name, lat, lon in PLACES:
    t = get(lat=lat, lon=lon, fromtime='2027-01-01T00:00', totime='2028-01-01T00:00', datatype='pre', refcode='cd', place='', file='', lang='en', interval=60, dst=0, tzone=0, tide_request='locationdata'); m = re.search(r'<location ([^>]*)>', t); a = dict(re.findall(r'(\w+)="([^"]*)"', m[1])) if m else None; v = [(q[1], q[0]) for q in re.findall(r'value="([-\d.]+)" time="([^"]+)"', t)]
    levels = get(lat=lat, lon=lon, refcode='cd', lang='en', tide_request='locationlevels'); json.dump({'name': name, 'lat': lat, 'lon': lon, 'zone': a, 'levels': levels, 'table': v}, gzip.open(f'{OUT}/{name}.json.gz', 'wt'), ensure_ascii=False); print(name, a, len(v), 'heights', v[:1], v[-1:], len(levels), t[:200].replace('\n', ' ') if not v else '', flush=True)
