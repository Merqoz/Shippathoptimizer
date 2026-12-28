#!/usr/bin/env python3
"""Wind, gusts, waves and sea currents for the whole world, from the open data of ECMWF (CC BY 4.0), cut into pieces for the web page.

  wind.py find                       prints the newest complete run, for example 2026122800
  wind.py cut <run> <folder> <index.bin of the coast>

What comes out, in <folder>:
  index.json      run, hours of the forecast, sizes and units
  all.bin         the whole world, a point every 3 degrees, every 6 hours, for the map when it is zoomed out: wind to the east and north, the currents once a day, gusts, waves
  f/{i}_{j}.bin   pieces of 10 x 10 degrees with a point every 0.25 degree, where there is coast: every 3 hours for 3 days, then every 6 hours
  s/{i}_{j}.bin   the same with a point every 0.5 degree, every 6 hours, wherever there is sea
A piece: wind to the east, wind to the north, gusts, waves, where the waves come from (one byte each, 256 for the whole circle), for every hour; then the current to the east and to the north, once a day. Row by row from
the south-west, edges included. Each number is the difference from what the neighbours to the west and south lead one to expect. Then gzip. i counts from 180 degrees
west, j from the south pole. The currents are those of the ocean, without the tide."""
import concurrent.futures as cf, datetime as dt, gzip, json, os, sys, time, urllib.request
import numpy as np

SERVERS = os.environ.get('ECMWF', 'https://storage.googleapis.com/ecmwf-open-data https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com https://data.ecmwf.int/forecasts').split()
LAST, WIND, GUST, WAVE, STREAM = 240, 0.5, 0.6, 0.1, 0.02           # hours; metres per second twice, metres, metres per second for each step of a byte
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

def steps_of(a):
    """a: [..., rows, columns] of whole numbers. The difference from west + south - south-west."""
    a = a.astype(np.int16); d = a.copy(); d[..., 1:, 1:] = a[..., 1:, 1:] - a[..., 1:, :-1] - a[..., :-1, 1:] + a[..., :-1, :-1]; d[..., 0, 1:] = a[..., 0, 1:] - a[..., 0, :-1]; d[..., 1:, 0] = a[..., 1:, 0] - a[..., :-1, 0]
    return (d & 255).astype(np.uint8).tobytes()
pack = lambda *parts: gzip.compress(b''.join(steps_of(a) for a in parts), 9, mtime=0)

def cut(run, out, coast):
    t0 = dt.datetime.strptime(run, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc); age = (dt.datetime.now(dt.timezone.utc) - t0).total_seconds() / 3600
    first = 0 if os.environ.get('ALL') else max(0, int(age // 3 * 3) - 3); steps = [s for s in range(0, LAST + 1, 3) if s >= first and (s < first + 72 or s % 6 == 0)]; got = {}
    def index(job):
        step, stream = job; rows = [json.loads(l) for l in get(name(run, step, stream, 'index')).decode().splitlines() if l.strip()]
        return job, {r['param']: (int(r['_offset']), int(r['_length'])) for r in rows if r.get('levtype', 'sfc') == 'sfc' and r.get('type') in (None, 'fc', 'an')}
    clock = time.time(); loaded = 0
    with cf.ThreadPoolExecutor(8) as pool: tables = dict(pool.map(index, [(s, k) for s in steps for k in ('oper', 'wave')]))
    daily = [s for s in steps if s % 24 == 0 or s == steps[0]]; daily = [s for s in daily if all(p in tables[s, 'oper'] for p in ('sve', 'svn'))]; missing = [s for s in steps if s and '10fg' not in tables[s, 'oper']]
    jobs = [(s, 'oper', p) for s in steps for p in ('10u', '10v', '10fg') if p in tables[s, 'oper']] + [(s, 'oper', p) for s in daily for p in ('sve', 'svn')] + [(s, 'wave', p) for s in steps for p in ('swh', 'mwd') if p in tables[s, 'wave']]
    def load(job):
        s, stream, p = job; b = get(name(run, s, stream, 'grib2'), tables[s, stream][p]); return s, p, len(b), decode(b)
    U = np.zeros((len(steps), 721, 1440), np.int8); V = U.copy(); G = np.zeros(U.shape, np.uint8); H = G.copy(); M = G.copy(); A = np.zeros((len(daily), 721, 1440), np.int8); B = A.copy()
    with cf.ThreadPoolExecutor(8) as pool:
        for s, p, n, v in pool.map(load, jobs):
            loaded += n; k = steps.index(s)
            if p == '10u': U[k] = np.clip(np.rint(v / WIND), -127, 127)
            elif p == '10v': V[k] = np.clip(np.rint(v / WIND), -127, 127)
            elif p == 'swh': H[k] = np.clip(np.rint(spread(v) / WAVE), 0, 255); got['swh'] = got.get('swh', 0) + 1
            elif p == 'mwd':                                                                # in steps of 11 degrees
                bad = v < -9000; r = np.radians(v); e, n2 = (spread(np.where(bad, -9999, f(r))) for f in (np.sin, np.cos)); M[k] = (np.rint(np.degrees(np.arctan2(e, n2)) / 11.25) * 8).astype(np.int16) & 255
            elif p in ('sve', 'svn'): (A if p == 'sve' else B)[daily.index(s)] = np.clip(np.rint(np.where(v < -9000, 0, v) / STREAM), -127, 127)
            else: G[k] = np.clip(np.rint(np.maximum(v, 0) / GUST), 0, 255); got[s] = 1
    for k, s in enumerate(steps):                                                          # hours without gusts in the data: a usual share above the wind
        if s not in got: G[k] = np.clip(np.hypot(U[k].astype(np.float32), V[k]) * 1.35 * WIND / GUST, 0, 255)
    if got.get('swh', 0) < len(steps): raise SystemExit('Waves are missing for some hours.')
    clock2 = time.time(); kind = gzip.decompress(open(coast, 'rb').read()); piece = lambda i, j: kind[(j * 36 + i) >> 2] >> ((j * 36 + i) & 3) * 2 & 3; F = np.stack([U.view(np.uint8), V.view(np.uint8), G, H, M]); size = {'f': 0, 's': 0}; count = {'f': 0, 's': 0}
    C = np.stack([A, B]); F, C = (np.concatenate([f, f[..., :1]], axis=3) for f in (F, C))                            # 180 degrees east again, to close the circle
    six = [k for k, s in enumerate(steps) if s % 6 == 0 or k == 0]; os.makedirs(out + '/f', exist_ok=True); os.makedirs(out + '/s', exist_ok=True); todo = []
    for j in range(1, 17):
        for i in range(36):
            k = piece(i, j)
            if k == 1: continue
            if k == 2: todo.append(('f', i, j, 1))
            todo.append(('s', i, j, 2))
    def write(z):
        d, i, j, every = z; box = (..., slice(j * 40, j * 40 + 41, every), slice(i * 40, i * 40 + 41, every)); b = pack((F if d == 'f' else F[:, six])[box], C[box]); open('%s/%s/%d_%d.bin' % (out, d, i, j), 'wb').write(b); return d, len(b)
    with cf.ThreadPoolExecutor(os.cpu_count()) as pool:
        for d, n in pool.map(write, todo): size[d] += n; count[d] += 1
    b = pack(np.stack([U[six][:, ::12, ::12], V[six][:, ::12, ::12]]), np.stack([A[:, ::12, ::12], B[:, ::12, ::12]]), np.stack([G[six][:, ::12, ::12], H[six][:, ::12, ::12]])); open(out + '/all.bin', 'wb').write(b)
    json.dump({'run': run, 'start': t0.isoformat().replace('+00:00', 'Z'), 'hours': {'f': steps, 's': [steps[k] for k in six]}, 'daily': daily, 'noGust': missing, 'wind': WIND, 'gust': GUST, 'wave': WAVE, 'stream': STREAM, 'made': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')}, open(out + '/index.json', 'w'))
    say = 'Run %s, hours %d to %d, %d fields, %.0f MB in %.0f s. Hours without gusts: %s. Currents for %d days, strongest %.1f m/s. Pieces with coast %d, %.1f MB, all with sea %d, %.1f MB, whole world %.0f kB, cut in %.0f s. Strongest wind %.0f m/s, gusts %.0f m/s, highest waves %.1f m' % (
        run, steps[0], steps[-1], len(jobs), loaded / 1e6, clock2 - clock, ' '.join(map(str, missing)) or 'none', len(daily), np.hypot(A.astype(np.float32), B).max() * STREAM if daily else 0, count['f'], size['f'] / 1e6, count['s'], size['s'] / 1e6, len(b) / 1e3, time.time() - clock2, max(np.hypot(U[k].astype(np.float32), V[k]).max() for k in range(len(steps))) * WIND, G.max() * GUST, H.max() * WAVE)
    print(('::notice title=Wind for the world::' if os.environ.get('GITHUB_ACTIONS') else '') + say)

if __name__ == '__main__':
    if sys.argv[1] == 'find': print(find())
    else: cut(*sys.argv[2:5])
