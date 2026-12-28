#!/usr/bin/env python3
"""Wind, gusts and waves for the whole world, from the open data of ECMWF (CC BY 4.0), cut into pieces for the web page.

  wind.py find                       prints the newest complete run, for example 2026122800
  wind.py cut <run> <folder> <index.bin of the coast>

What comes out, in <folder>:
  index.json      run, hours of the forecast, sizes and units
  all.bin         the whole world, a point every 3 degrees, every 6 hours, wind only: for the arrows on the map
  f/{i}_{j}.bin   pieces of 10 x 10 degrees with a point every 0.25 degree, where there is coast
  s/{i}_{j}.bin   the same with a point every 0.5 degree, wherever there is sea
A piece: wind to the east, wind to the north, gusts, waves (one byte each), for every hour, row by row from the south-west, edges included. Each number is the
difference from what the neighbours to the west and south lead one to expect. Then gzip. i counts from 180 degrees west, j from the south pole."""
import concurrent.futures as cf, datetime as dt, gzip, json, os, sys, time, urllib.request
import numpy as np

SERVERS = os.environ.get('ECMWF', 'https://storage.googleapis.com/ecmwf-open-data https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com https://data.ecmwf.int/forecasts').split()
LAST, WIND, WAVE = 240, 0.3, 0.1                                    # hours; metres per second and metres for each step of a byte
AGENT = {'User-Agent': 'SailRoutePlanner/1.2 (https://github.com/%s)' % os.environ.get('GITHUB_REPOSITORY', '')}

def get(path, span=None):
    err = None
    for n in range(6):
        base = SERVERS[n % len(SERVERS)]
        try:
            if base.startswith('/'):
                with open(base + '/' + path, 'rb') as f:
                    if span: f.seek(span[0]); return f.read(span[1])
                    return f.read()
            h = dict(AGENT)
            if span: h['Range'] = 'bytes=%d-%d' % (span[0], span[0] + span[1] - 1)
            with urllib.request.urlopen(urllib.request.Request(base + '/' + path, headers=h), timeout=60) as r: b = r.read()
            if span and len(b) != span[1]: raise IOError('got %d bytes instead of %d' % (len(b), span[1]))
            return b
        except Exception as e:
            err = e
            if n >= len(SERVERS) - 1: time.sleep(3 * (n - len(SERVERS) + 2))
    raise err

def name(run, step, stream, end): return '%s/%sz/ifs/0p25/%s/%s0000-%dh-%s-fc.%s' % (run[:8], run[8:], stream, run, step, stream, end)

def find():
    now = dt.datetime.now(dt.timezone.utc); t = now.replace(hour=now.hour // 12 * 12, minute=0, second=0, microsecond=0)
    for _ in range(6):
        run = t.strftime('%Y%m%d%H')
        for base in SERVERS:
            try:
                for stream in ('oper', 'wave'):
                    path = base + '/' + name(run, LAST, stream, 'index')
                    if base.startswith('/'): open(path).close()
                    else: urllib.request.urlopen(urllib.request.Request(path, headers=AGENT), timeout=30).read()
                return run
            except Exception: pass
        t -= dt.timedelta(hours=12)
    sys.exit('No complete run of the forecast was found.')

def decode(b):
    import eccodes as ec
    h = ec.codes_new_from_message(b)
    try:
        nx, ny = ec.codes_get(h, 'Ni'), ec.codes_get(h, 'Nj'); ec.codes_set(h, 'missingValue', -9999.0); v = ec.codes_get_values(h).astype(np.float32).reshape(ny, nx); lat0, lat1, lon0 = (ec.codes_get(h, k) for k in ('latitudeOfFirstGridPointInDegrees', 'latitudeOfLastGridPointInDegrees', 'longitudeOfFirstGridPointInDegrees'))
    finally: ec.codes_release(h)
    if (nx, ny) != (1440, 721): raise ValueError('unexpected grid %d x %d' % (nx, ny))
    if lat0 > lat1: v = v[::-1]
    return np.roll(v, int(round(((lon0 + 180) % 360) / 0.25)), axis=1)                # rows from the south pole, columns from 180 west

def spread(v):
    """The wave model knows no waves on land and in narrow waters: the nearest ones out at sea."""
    bad = v < -9000
    v = np.where(bad, 0, v)
    for _ in range(12):
        if not bad.any(): break
        n = np.zeros_like(v); s = np.zeros_like(v); ok = (~bad).astype(np.float32)
        for a, b in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            w = np.roll(ok, (a, b), (0, 1)); x = np.roll(v, (a, b), (0, 1))
            if a: w[0 if a > 0 else -1] = 0
            n += w; s += x * w
        new = bad & (n > 0); v = np.where(new, s / np.maximum(n, 1), v); bad = bad & ~new
    return v

def pack(a):
    """a: [..., rows, columns] of whole numbers. The difference from west + south - south-west, then gzip."""
    a = a.astype(np.int16); d = a.copy(); d[..., 1:, 1:] = a[..., 1:, 1:] - a[..., 1:, :-1] - a[..., :-1, 1:] + a[..., :-1, :-1]; d[..., 0, 1:] = a[..., 0, 1:] - a[..., 0, :-1]; d[..., 1:, 0] = a[..., 1:, 0] - a[..., :-1, 0]
    return gzip.compress((d & 255).astype(np.uint8).tobytes(), 9, mtime=0)

def cut(run, out, coast):
    t0 = dt.datetime.strptime(run, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc); age = (dt.datetime.now(dt.timezone.utc) - t0).total_seconds() / 3600
    first = 0 if os.environ.get('ALL') else max(0, int(age // 3 * 3) - 3); steps = [s for s in list(range(0, 145, 3)) + list(range(150, LAST + 1, 6)) if s >= first]; got = {}
    def index(job):
        step, stream = job; rows = [json.loads(l) for l in get(name(run, step, stream, 'index')).decode().splitlines() if l.strip()]
        return job, {r['param']: (int(r['_offset']), int(r['_length'])) for r in rows if r.get('levtype', 'sfc') == 'sfc' and r.get('type') in (None, 'fc', 'an')}
    clock = time.time(); loaded = 0
    with cf.ThreadPoolExecutor(8) as pool: tables = dict(pool.map(index, [(s, k) for s in steps for k in ('oper', 'wave')]))
    gusts = next((p for p in ('10fg', '10fg3', 'max_10fg3', 'i10fg', 'fg10', 'gust') if all(p in tables[s, 'oper'] for s in steps if s)), None)
    jobs = [(s, 'oper', p) for s in steps for p in ('10u', '10v') + ((gusts,) if gusts else ()) if p in tables[s, 'oper']] + [(s, 'wave', 'swh') for s in steps if 'swh' in tables[s, 'wave']]
    def load(job):
        s, stream, p = job; b = get(name(run, s, stream, 'grib2'), tables[s, stream][p]); return s, p, len(b), decode(b)
    U = np.zeros((len(steps), 721, 1440), np.int8); V = U.copy(); G = np.zeros(U.shape, np.uint8); H = G.copy()
    with cf.ThreadPoolExecutor(8) as pool:
        for s, p, n, v in pool.map(load, jobs):
            loaded += n; k = steps.index(s)
            if p == '10u': U[k] = np.clip(np.rint(v / WIND), -127, 127)
            elif p == '10v': V[k] = np.clip(np.rint(v / WIND), -127, 127)
            elif p == 'swh': H[k] = np.clip(np.rint(spread(v) / WAVE), 0, 255); got['swh'] = got.get('swh', 0) + 1
            else: G[k] = np.clip(np.rint(v / WIND), 0, 255); got['gust'] = got.get('gust', 0) + 1
    if gusts and steps[0] == 0 and '10fg' not in str(tables[0, 'oper'].get(gusts)) and not G[0].any(): G[0] = G[1]      # no gusts at the hour the run begins
    if got.get('swh', 0) < len(steps): raise SystemExit('Waves are missing for some hours.')
    clock2 = time.time(); kind = gzip.decompress(open(coast, 'rb').read()); piece = lambda i, j: kind[(j * 36 + i) >> 2] >> ((j * 36 + i) & 3) * 2 & 3; fields = [U, V] + ([G] if gusts else []) + [H]; F = np.stack([f.view(np.uint8) if f.dtype == np.int8 else f for f in fields]); size = {'f': 0, 's': 0}; count = {'f': 0, 's': 0}
    signed = [True, True] + [False] * (len(fields) - 2); F = np.concatenate([F, F[..., :1]], axis=3)                          # 180 degrees east again, to close the circle
    os.makedirs(out + '/f', exist_ok=True); os.makedirs(out + '/s', exist_ok=True); todo = []
    for j in range(1, 17):
        for i in range(36):
            k = piece(i, j)
            if k == 1: continue
            if k == 2: todo.append(('f', i, j, 1))
            todo.append(('s', i, j, 2))
    def write(z):
        d, i, j, every = z; a = F[:, :, j * 40:j * 40 + 41:every, i * 40:i * 40 + 41:every].astype(np.int16)
        for q, s in enumerate(signed):
            if s: a[q][a[q] > 127] -= 256
        b = pack(a); open('%s/%s/%d_%d.bin' % (out, d, i, j), 'wb').write(b); return d, len(b)
    with cf.ThreadPoolExecutor(os.cpu_count()) as pool:
        for d, n in pool.map(write, todo): size[d] += n; count[d] += 1
    six = [k for k, s in enumerate(steps) if s % 6 == 0]; b = pack(np.stack([U[six][:, ::12, ::12], V[six][:, ::12, ::12]])); open(out + '/all.bin', 'wb').write(b)
    json.dump({'run': run, 'start': t0.isoformat().replace('+00:00', 'Z'), 'hours': steps, 'six': [steps[k] for k in six], 'gust': bool(gusts), 'wind': WIND, 'wave': WAVE, 'made': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')}, open(out + '/index.json', 'w'))
    say = 'Run %s, hours %d to %d, %d fields, %.0f MB in %.0f s. Gusts: %s. Pieces with coast %d, %.1f MB, all with sea %d, %.1f MB, whole world %.0f kB, cut in %.0f s. Strongest wind %.0f m/s, highest waves %.1f m' % (run, steps[0], steps[-1], len(jobs), loaded / 1e6, clock2 - clock, gusts or 'not in the data, only ' + ' '.join(sorted(tables[steps[3], 'oper'])) + ' and ' + ' '.join(sorted(tables[steps[3], 'wave'])), count['f'], size['f'] / 1e6, count['s'], size['s'] / 1e6, len(b) / 1e3, time.time() - clock2, np.hypot(U.astype(float).max(), V.astype(float).max()) * WIND, H.max() * WAVE)
    print(('::notice title=Wind for the world::' if os.environ.get('GITHUB_ACTIONS') else '') + say)

if __name__ == '__main__':
    if sys.argv[1] == 'find': print(find())
    else: cut(*sys.argv[2:5])
