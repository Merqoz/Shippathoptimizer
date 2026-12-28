/* Cuts the land of the whole world into small map pieces, in three levels of detail.
 *   gcc -O3 -o coast coast.c -lz -lm        coast <folder> land:<file.shp> [water:<file.shp> ...]
 * land: polygons of land (OpenStreetMap). water: lakes, painted over the land.
 *
 * Level 0 is one piece for the whole world, level 1 has pieces of 10 x 10 degrees, level 2 of 1 x 1 degree.
 * A piece: number of land rings, the rings, number of water rings, the rings. A ring: number of points, then each point as the step from the one before,
 * in units of 1/Q of the piece, east and north. All numbers are "varints", steps are zigzag coded. Then gzip.
 * index.bin: two bits for each piece of level 1 and then level 2, row by row from the south-west: 0 sea, 1 land all over, 2 there is a file. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <zlib.h>
typedef struct { double x, y; } P;
typedef struct { uint8_t *b; size_t n, cap; int rings; } Buf;
typedef struct { const char *name; double w, h; int nx, ny, Q; double tol, least; Buf *part[2]; uint8_t *full; long points, rings, dropped; } Level;
static Level lev[3] = { { "0", 360, 180, 1, 1, 65536, 5000, 30e6 }, { "1", 10, 10, 36, 18, 16384, 250, 60000 }, { "2", 1, 1, 360, 180, 8192, 14, 120 } };
#define M 111195.0

static void put(Buf *b, uint32_t v) { if (b->n + 8 > b->cap) b->b = realloc(b->b, b->cap = b->cap * 2 + 256); while (v > 127) { b->b[b->n++] = v | 128; v >>= 7; } b->b[b->n++] = v; }
static uint32_t zig(int v) { return (uint32_t)(v << 1) ^ (uint32_t)(v >> 31); }

// Leaves out points that are less than tol metres from the line without them. keep: marks; a and b stay.
static void thin(const P *p, int a, int b, uint8_t *keep, double w, double h, double lat0, double tol) {
  static int *st; static int cap; int n = 0; if (cap < 1000) st = malloc((cap = 1000) * sizeof(int));
  st[n++] = a; st[n++] = b;
  while (n) {
    b = st[--n]; a = st[--n]; if (b - a < 2) continue;
    double c = cos((lat0 + (p[a].y + p[b].y) / 2 * h) * M_PI / 180), sx = w * M * (c > 0.02 ? c : 0.02), sy = h * M, ex = (p[b].x - p[a].x) * sx, ey = (p[b].y - p[a].y) * sy, l = ex * ex + ey * ey, far = -1; int k = -1;
    for (int i = a + 1; i < b; i++) { double x = (p[i].x - p[a].x) * sx, y = (p[i].y - p[a].y) * sy, f = l > 0 ? (x * ex + y * ey) / l : 0; f = f < 0 ? 0 : f > 1 ? 1 : f; x -= f * ex; y -= f * ey; double d = x * x + y * y; if (d > far) { far = d; k = i; } }
    if (far > tol * tol) { keep[k] = 1; if (n + 4 > cap) st = realloc(st, (cap *= 2) * sizeof(int)); st[n++] = a; st[n++] = k; st[n++] = k; st[n++] = b; }
  }
}

// One ring inside one piece. Coordinates 0 to 1.
static void emit(Level *L, int i, int j, int kind, const P *r, int n) {
  static P *q; static uint8_t *keep; static int cap; if (n + 2 > cap) { cap = n * 2 + 64; q = realloc(q, cap * sizeof(P)); keep = realloc(keep, cap); }
  double lat0 = j * L->h - 90; int fixed = 0, first = -1;
#define EDGE(p) ((p).x == 0 || (p).x == 1 || (p).y == 0 || (p).y == 1)
  for (int k = 0; k < n; k++) if (EDGE(r[k])) { fixed++; if (first < 0) first = k; }
  double A = 0; for (int k = 0; k < n; k++) { const P *a = r + k, *b = r + (k + 1) % n; A += a->x * b->y - b->x * a->y; }
  double la = 0; for (int k = 0; k < n; k++) la += r[k].y; la = lat0 + la / n * L->h; double m2 = fabs(A) / 2 * L->w * M * cos(la * M_PI / 180) * L->h * M;
  if (!fixed && m2 < L->least) { L->dropped++; return; }
  if (first < 0) { first = 0; } for (int k = 0; k < n; k++) { q[k] = r[(first + k) % n]; keep[k] = 0; } q[n] = q[0]; keep[0] = keep[n] = 1;
  if (!fixed) { double far = -1; int f = n / 2; for (int k = 1; k < n; k++) { double d = hypot((q[k].x - q[0].x) * L->w * cos(la * M_PI / 180), (q[k].y - q[0].y) * L->h); if (d > far) { far = d; f = k; } } keep[f] = 1; }
  else for (int k = 0; k <= n; k++) if (EDGE(q[k])) keep[k] = 1;
  for (int a = 0, b; a < n; a = b) { b = a + 1; while (!keep[b]) b++; thin(q, a, b, keep, L->w, L->h, lat0, L->tol); }
  int *X = malloc((n + 5) * 2 * sizeof(int)), *Y = X + n + 5, m = 0; for (int k = 0; k < n; k++) if (keep[k]) { int x = lround(q[k].x * L->Q), y = lround(q[k].y * L->Q); if (!m || x != X[m - 1] || y != Y[m - 1]) { X[m] = x; Y[m++] = y; } }
  while (m > 1 && X[m - 1] == X[0] && Y[m - 1] == Y[0]) m--;
  if (m < 3) {                                                     // a rock that is smaller than the steps: keep it as a small triangle
    if (fixed) { free(X); return; } int x = X[0] < L->Q ? X[0] : L->Q - 1, y = Y[0] < L->Q ? Y[0] : L->Q - 1; X[0] = x; Y[0] = y; X[1] = x + 1; Y[1] = y; X[2] = x; Y[2] = y + 1; m = 3;
  }
  Buf *b = &L->part[kind][j * L->nx + i]; put(b, m); int px = 0, py = 0; for (int k = 0; k < m; k++) { put(b, zig(X[k] - px)); put(b, zig(Y[k] - py)); px = X[k]; py = Y[k]; } b->rings++; L->rings++; L->points += m; free(X);
}

static int inBox(double v, double a, double b) { return v == a || v == b; }
// Cuts a ring in halves until every part lies in one piece. Coordinates in pieces of the level.
static void cut(Level *L, int kind, const P *r, int n, int x0, int y0, int x1, int y1) {
  if (n < 3) return;
  int real = 0; for (int k = 0; k < n && !real; k++) { const P *a = r + k, *b = r + (k + 1) % n; if (!(a->x == b->x && inBox(a->x, x0, x1)) && !(a->y == b->y && inBox(a->y, y0, y1))) real = 1; }
  if (!real) {                                                     // no coast in here: land all over, or nothing at all
    double A = 0; for (int k = 0; k < n; k++) { const P *a = r + k, *b = r + (k + 1) % n; A += (a->x - x0) * (b->y - y0) - (b->x - x0) * (a->y - y0); }
    if (fabs(A) / 2 > 0.5 * (x1 - x0) * (y1 - y0)) for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) L->full[j * L->nx + i] |= 1 << kind; return;
  }
  if (x1 - x0 == 1 && y1 - y0 == 1) { P *q = malloc(n * sizeof(P)); for (int k = 0; k < n; k++) { q[k].x = r[k].x - x0; q[k].y = r[k].y - y0; } emit(L, x0, y0, kind, q, n); free(q); return; }
  int byX = x1 - x0 >= y1 - y0, c = byX ? (x0 + x1) / 2 : (y0 + y1) / 2; P *lo = malloc((2 * n + 2) * 2 * sizeof(P)), *hi = lo + 2 * n + 2; int nl = 0, nh = 0;
  for (int k = 0; k < n; k++) {
    P a = r[k], b = r[(k + 1) % n]; double u = byX ? a.x : a.y, v = byX ? b.x : b.y;
    if (u <= c) lo[nl++] = a; if (u >= c) hi[nh++] = a;
    if ((u < c && v > c) || (u > c && v < c)) { double f = (c - u) / (v - u); P m = { a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f }; if (byX) m.x = c; else m.y = c; lo[nl++] = m; hi[nh++] = m; }
  }
  if (byX) { cut(L, kind, lo, nl, x0, y0, c, y1); cut(L, kind, hi, nh, c, y0, x1, y1); } else { cut(L, kind, lo, nl, x0, y0, x1, c); cut(L, kind, hi, nh, x0, c, x1, y1); }
  free(lo);
}

static void ring(const double *c, int n, int kind) {
  if (n > 1 && c[0] == c[2 * n - 2] && c[1] == c[2 * n - 1]) n--; if (n < 3) return; static P *p; static int cap; if (n > cap) p = realloc(p, (cap = n * 2) * sizeof(P));
  double a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (int k = 0; k < n; k++) { double x = c[2 * k], y = c[2 * k + 1]; a0 = fmin(a0, x); a1 = fmax(a1, x); b0 = fmin(b0, y); b1 = fmax(b1, y); }
  if (b1 < -79) return;
  for (int l = 0; l < 3; l++) {
    Level *L = lev + l; if ((a1 - a0) * M * (b1 - b0) * M < L->least) { L->dropped++; continue; }
    int x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (int k = 0; k < n; k++) { double x = (c[2 * k] + 180) / L->w, y = (c[2 * k + 1] + 90) / L->h; x = x < 0 ? 0 : x > L->nx ? L->nx : x; y = y < 0 ? 0 : y > L->ny ? L->ny : y; p[k].x = x; p[k].y = y; int i = x, j = y; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
    x1 = x1 + 1 > L->nx ? L->nx : x1 + 1; y1 = y1 + 1 > L->ny ? L->ny : y1 + 1; if (x0 >= x1) x0 = x1 - 1; if (y0 >= y1) y0 = y1 - 1; cut(L, kind, p, n, x0, y0, x1, y1);
  }
}

static int32_t be(const uint8_t *p) { return p[0] << 24 | p[1] << 16 | p[2] << 8 | p[3]; }
static void shp(const char *file, int kind, double least) {
  int f = open(file, O_RDONLY); struct stat s; if (f < 0 || fstat(f, &s)) { perror(file); exit(1); } const uint8_t *b = mmap(0, s.st_size, PROT_READ, MAP_PRIVATE, f, 0); long n = 0, v = 0; double *c = 0; int cap = 0; (void)least;
  for (off_t o = 100; o + 8 < s.st_size;) {
    off_t len = (off_t)be(b + o + 4) * 2; const uint8_t *r = b + o + 8; int32_t type, parts, pts; memcpy(&type, r, 4); o += 8 + len; if (type % 10 != 5) continue; memcpy(&parts, r + 36, 4); memcpy(&pts, r + 40, 4);
    for (int k = 0; k < parts; k++) { int32_t a, e = pts; memcpy(&a, r + 44 + 4 * k, 4); if (k + 1 < parts) memcpy(&e, r + 48 + 4 * k, 4); int m = e - a; if (m > cap) c = realloc(c, (cap = m * 2) * 16); memcpy(c, r + 44 + 4 * parts + 16 * (size_t)a, 16 * (size_t)m); ring(c, m, kind); n++; v += m; }
  }
  printf("%s: %ld rings, %ld points\n", file, n, v); munmap((void *)b, s.st_size); close(f); free(c);
}

static size_t save(const char *name, const uint8_t *b, size_t n) {
  uLong most = compressBound(n) + 64; uint8_t *z = malloc(most); z_stream s = { 0 }; deflateInit2(&s, 9, Z_DEFLATED, 31, 9, Z_DEFAULT_STRATEGY); s.next_in = (Bytef *)b; s.avail_in = n; s.next_out = z; s.avail_out = most; deflate(&s, Z_FINISH); size_t m = s.total_out; deflateEnd(&s);
  FILE *f = fopen(name, "wb"); if (!f) { perror(name); exit(1); } fwrite(z, 1, m, f); fclose(f); free(z); return m;
}

int main(int c, char **a) {
  char name[600]; if (c < 3) return 1; mkdir(a[1], 0777);
  for (int l = 0; l < 3; l++) { Level *L = lev + l; int n = L->nx * L->ny; L->part[0] = calloc(n, sizeof(Buf)); L->part[1] = calloc(n, sizeof(Buf)); L->full = calloc(n, 1); snprintf(name, 600, "%s/%s", a[1], L->name); if (l) mkdir(name, 0777); }
  for (int k = 2; k < c; k++) if (!strncmp(a[k], "land:", 5)) shp(a[k] + 5, 0, 0); else if (!strncmp(a[k], "water:", 6)) shp(a[k] + 6, 1, 0);
  uint8_t *idx = calloc(1, (36 * 18 + 360 * 180) / 4 + 8); size_t at = 0;
  for (int l = 0; l < 3; l++) {
    Level *L = lev + l; long files = 0, bytes = 0, most = 0, land = 0; for (int t = 0; t < L->nx * L->ny; t++) {
      Buf *g = &L->part[0][t], *w = &L->part[1][t], o = { 0 }; int full = L->full[t] & 1, any = g->rings || w->rings || (L->full[t] & 2); if (l) { idx[at >> 2] |= (any ? 2 : full) << (at & 3) * 2; at++; } if (!any) { land += full; continue; }
      for (int k = 0; k < 2; k++) { Buf *q = k ? w : g; int f = L->full[t] >> k & 1; put(&o, q->rings + f); if (f) { int z[8] = { 0, 0, L->Q, 0, 0, L->Q, -L->Q, 0 }; put(&o, 4); for (int m = 0; m < 8; m++) put(&o, zig(z[m])); } if (o.n + q->n > o.cap) o.b = realloc(o.b, o.cap = o.n + q->n + 64); if (q->n) memcpy(o.b + o.n, q->b, q->n); o.n += q->n; }
      if (l) snprintf(name, 600, "%s/%s/%d_%d.bin", a[1], L->name, t % L->nx, t / L->nx); else snprintf(name, 600, "%s/0.bin", a[1]); long z = save(name, o.b, o.n); files++; bytes += z; if (z > most) most = z; free(o.b);
    }
    printf("level %s: %ld files, %.1f MB, largest %.0f kB, %ld rings, %ld points, %ld rings left out, %ld pieces all land\n", L->name, files, bytes / 1e6, most / 1e3, L->rings, L->points, L->dropped, land);
  }
  snprintf(name, 600, "%s/index.bin", a[1]); printf("index %.1f kB\n", save(name, idx, (at + 3) / 4) / 1e3); return 0;
}
