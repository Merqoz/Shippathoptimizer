// Takes the piece of MET Norway's large forecast files that the chart covers, and writes it down for the app.
// start.ps1 hands this file to the C# that comes with Windows (version 5). Nothing is installed.
//   wind     1 km between the points, every hour, with gusts when the file has them
//   current  800 m between the points, every hour, tide included
//   versions 30 versions of the wind forecast, 2.5 km, every third hour
// The files are read with OPeNDAP: https://thredds.met.no
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public static class SailForecast
{
    public static string Server = "https://thredds.met.no/thredds/dodsC/";
    public static string Agent = "SailRoutePlanner/1.1";
    public static int Seconds = 150;                       // longest wait for numbers. The first questions get 25 seconds, so that a sleeping server is noticed soon
    public const string WindFile = "metpplatest/met_forecast_1_0km_nordic_latest.nc";
    public const string ManyFile = "mepslatest/meps_lagged_6_h_latest_2_5km_latest.nc";
    public const string CurrentFile = "fou-hi/norkystv3_800m_m00_be";

    // The chart as latitude and longitude: 9 rows from north to south, 5 columns from west to east.
    const int Rows = 9, Cols = 5;
    static readonly double[] Chart = {
        60.6844,4.5672, 60.6954,4.9142, 60.7056,5.2614, 60.7148,5.6088, 60.7232,5.9565,
        60.5089,4.5913, 60.5199,4.9363, 60.5300,5.2817, 60.5391,5.6272, 60.5474,5.9730,
        60.3334,4.6150, 60.3443,4.9582, 60.3543,5.3017, 60.3635,5.6454, 60.3717,5.9894,
        60.1580,4.6384, 60.1688,4.9798, 60.1787,5.3215, 60.1878,5.6634, 60.1960,6.0055,
        59.9825,4.6616, 59.9932,5.0012, 60.0031,5.3410, 60.0121,5.6811, 60.0202,6.0214,
        59.8070,4.6844, 59.8177,5.0223, 59.8275,5.3603, 59.8364,5.6986, 59.8444,6.0371,
        59.6315,4.7070, 59.6421,5.0431, 59.6518,5.3794, 59.6607,5.7159, 59.6687,6.0527,
        59.4560,4.7293, 59.4665,5.0637, 59.4762,5.3982, 59.4850,5.7330, 59.4929,6.0680,
        59.2805,4.7514, 59.2909,5.0840, 59.3005,5.4169, 59.3092,5.7499, 59.3171,6.0832 };

    static readonly CultureInfo Dot = CultureInfo.InvariantCulture;
    static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    static double Now { get { return (DateTime.UtcNow - Epoch).TotalHours; } }

    class Field
    {
        public string Name, Type; public int[] Size; public string[] Axis;
        public Dictionary<string, string> Info = new Dictionary<string, string>();
        public string this[string key] { get { string v; return Info.TryGetValue(key, out v) ? v : ""; } }
    }

    // ---------- talking to the server ----------

    // All questions together get so many seconds from now on. A slow server must not keep the app waiting
    static readonly System.Diagnostics.Stopwatch Watch = System.Diagnostics.Stopwatch.StartNew();
    static double until = double.MaxValue;
    public static void Patience(double seconds) { until = Watch.Elapsed.TotalSeconds + seconds; }
    static int Left(int seconds) { double left = until - Watch.Elapsed.TotalSeconds; if (left < 0.5) throw new Exception("The weather server is too slow just now."); return (int)Math.Min(seconds, Math.Ceiling(left)); }

    static byte[] Get(string url, int seconds)
    {
        for (int attempt = 0; ; attempt++)
        {
            string trouble;
            try
            {
                var ask = (HttpWebRequest)WebRequest.Create(url);
                ask.UserAgent = Agent; ask.Timeout = ask.ReadWriteTimeout = Left(seconds) * 1000;
                ask.Headers[HttpRequestHeader.AcceptEncoding] = "deflate, gzip";
                using (var answer = (HttpWebResponse)ask.GetResponse())
                using (var s = answer.GetResponseStream()) return Plain(s, answer.ContentEncoding ?? "");
            }
            catch (WebException e)
            {
                var r = e.Response as HttpWebResponse; int code = r == null ? 0 : (int)r.StatusCode;
                if (e.Response != null) e.Response.Close();
                trouble = code > 0 ? "The weather server answered " + code + "." : e.Message;
                if (code >= 400 && code < 500) throw new Exception(trouble);
            }
            catch (IOException e) { trouble = e.Message; }
            if (attempt > 0) throw new Exception(trouble);
            Thread.Sleep(2500);
        }
    }

    static byte[] Plain(Stream s, string coding)
    {
        var raw = new MemoryStream(); var part = new byte[32768]; for (int n; (n = s.Read(part, 0, part.Length)) > 0;) { raw.Write(part, 0, n); Left(1); }
        byte[] b = raw.ToArray(); coding = coding.ToLowerInvariant();
        if (coding.Contains("gzip"))
            using (var z = new GZipStream(new MemoryStream(b), CompressionMode.Decompress)) { var o = new MemoryStream(); z.CopyTo(o); return o.ToArray(); }
        if (coding.Contains("deflate"))
        {
            int skip = b.Length > 2 && (b[0] & 15) == 8 && (b[0] * 256 + b[1]) % 31 == 0 ? 2 : 0;       // .NET wants it without the two bytes most servers put in front
            using (var z = new DeflateStream(new MemoryStream(b, skip, b.Length - skip), CompressionMode.Decompress)) { var o = new MemoryStream(); z.CopyTo(o); return o.ToArray(); }
        }
        return b;
    }

    // names, sizes and notes of everything in a file
    static Dictionary<string, Field> Describe(string file)
    {
        var all = new Dictionary<string, Field>(); string dds = Encoding.UTF8.GetString(Get(Server + file + ".dds", 25));
        foreach (Match m in Regex.Matches(dds, @"\b(Byte|U?Int16|U?Int32|Float32|Float64)\s+([^\s\[\];]+)((?:\s*\[[^\]]*\])*)\s*;"))
        {
            var f = new Field { Name = m.Groups[2].Value, Type = m.Groups[1].Value }; if (all.ContainsKey(f.Name)) continue;
            var axis = new List<string>(); var size = new List<int>();
            foreach (Match d in Regex.Matches(m.Groups[3].Value, @"\[\s*(?:([^=\]]*?)\s*=)?\s*(\d+)\s*\]")) { axis.Add(d.Groups[1].Value.Trim().Trim('/')); size.Add(int.Parse(d.Groups[2].Value, Dot)); }
            f.Axis = axis.ToArray(); f.Size = size.ToArray(); all[f.Name] = f;
        }
        if (all.Count == 0) throw new Exception("The weather server gave an answer that could not be read.");
        var where = new Stack<string>();
        foreach (string line in Encoding.UTF8.GetString(Get(Server + file + ".das", 25)).Split('\n'))
        {
            string t = line.Trim(); Match m;
            if (t.EndsWith("{")) { where.Push(t.Substring(0, t.Length - 1).Trim()); continue; }
            if (t.StartsWith("}")) { if (where.Count > 0) where.Pop(); continue; }
            Field f; if (where.Count == 0 || !all.TryGetValue(where.Peek(), out f)) continue;
            if ((m = Regex.Match(t, @"^\S+\s+(\S+)\s+(.*?);?$")).Success) f.Info[m.Groups[1].Value] = m.Groups[2].Value.Trim().Trim('"');
        }
        return all;
    }

    static double Number(string s, double other) { double v; return double.TryParse(s, NumberStyles.Float, Dot, out v) ? v : other; }

    // Part of a field. part: first, step and last index along each axis. Missing values become NaN.
    static double[] Read(string file, Field f, params int[][] part)
    {
        var ask = new StringBuilder(Server + file + ".dods?" + f.Name); long n = 1;
        foreach (var p in part) { ask.AppendFormat(Dot, "%5B{0}:{1}:{2}%5D", p[0], p[1], p[2]); n *= (p[2] - p[0]) / p[1] + 1; }
        byte[] b = Get(ask.ToString(), Seconds); int o = -1;
        for (int i = 0; i < b.Length - 6 && i < 200000; i++)                                                       // the numbers begin after a line that says "Data:"
            if (b[i] == 'D' && b[i + 1] == 'a' && b[i + 2] == 't' && b[i + 3] == 'a' && b[i + 4] == ':' && (i == 0 || b[i - 1] == '\n')) { o = i + 5; if (b[o] == '\r') o++; if (b[o] == '\n') o++; break; }
        int wide = f.Type == "Float64" ? 8 : f.Type == "Byte" ? 1 : 4;
        if (o < 0 || b.Length < o + 8 || Int(b, o) != n || b.Length < o + 8 + n * wide) throw new Exception("The weather server gave an answer that could not be read.");
        o += 8; var v = new double[n]; var four = new byte[4]; var eight = new byte[8];
        double none = Number(f["_FillValue"], double.NaN), none2 = Number(f["missing_value"], double.NaN), scale = Number(f["scale_factor"], 1), add = Number(f["add_offset"], 0);
        for (long k = 0; k < n; k++, o += wide)
        {
            double x;
            if (wide == 8) { for (int i = 0; i < 8; i++) eight[7 - i] = b[o + i]; x = BitConverter.ToDouble(eight, 0); }
            else if (wide == 1) x = b[o];
            else if (f.Type == "Float32") { for (int i = 0; i < 4; i++) four[3 - i] = b[o + i]; x = BitConverter.ToSingle(four, 0); }
            else if (f.Type == "UInt32") x = (uint)Int(b, o);
            else x = Int(b, o);
            v[k] = x == none || x == none2 || Math.Abs(x - none) < Math.Abs(none) * 1e-5 || Math.Abs(x) > 1e30 ? double.NaN : x * scale + add;
        }
        return v;
    }
    static int Int(byte[] b, int o) { return b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]; }

    static Field Pick(Dictionary<string, Field> all, params string[] names)
    {
        foreach (string n in names)
        {
            Field f; if (all.TryGetValue(n, out f)) return f;
            foreach (var g in all.Values) if (g.Size.Length > 2 && string.Equals(g["standard_name"], n, StringComparison.OrdinalIgnoreCase)) return g;
        }
        return null;
    }

    // ---------- which part of the file covers the chart ----------

    class Piece { public int Y0, Y1, X0, X1; public bool[] Keep; public int Ny { get { return Y1 - Y0 + 1; } } public int Nx { get { return X1 - X0 + 1; } } public double[] Lat, Lon; }

    static Piece Cut(string file, Dictionary<string, Field> all)
    {
        Field la = null, lo = null;
        foreach (var f in all.Values) if (f.Size.Length == 2) { string s = (f["standard_name"] + " " + f.Name).ToLowerInvariant(); if (la == null && (s.Contains("latitude") || f.Name == "lat")) la = f; if (lo == null && (s.Contains("longitude") || f.Name == "lon")) lo = f; }
        if (la == null || lo == null) throw new Exception("The forecast file has no positions.");
        // a thin copy of the positions first
        int ny = la.Size[0], nx = la.Size[1], s1 = Math.Max(1, (int)Math.Sqrt(ny * (double)nx / 5000)), my = (ny - 1) / s1 + 1, mx = (nx - 1) / s1 + 1;
        int[] ry = { 0, s1, (my - 1) * s1 }, rx = { 0, s1, (mx - 1) * s1 }; double[] A = Read(file, la, ry, rx), O = Read(file, lo, ry, rx);
        const int N = 73, M = 37; var fx = new double[N * M]; var fy = new double[N * M]; double x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (int j = 0, k = 0; j < N; j++) for (int i = 0; i < M; i++, k++)
        {
            double v = j * (Rows - 1.0) / (N - 1), u = i * (Cols - 1.0) / (M - 1), lat = Mix(Chart, Cols, Rows, 0, 2, u, v), lon = Mix(Chart, Cols, Rows, 1, 2, u, v), c = Math.Cos(lat * Math.PI / 180), best = 1e18; int near = 0;
            for (int q = 0; q < A.Length; q++) { double a = A[q] - lat, b = (O[q] - lon) * c, d = a * a + b * b; if (d < best) { best = d; near = q; } }
            double x = near % mx, y = near / mx;
            for (int turn = 0; turn < 12; turn++)
            {
                double e = 0.01, p = Mix(A, mx, my, 0, 1, x, y), q = Mix(O, mx, my, 0, 1, x, y), px = (Mix(A, mx, my, 0, 1, x + e, y) - p) / e, qx = (Mix(O, mx, my, 0, 1, x + e, y) - q) / e, py = (Mix(A, mx, my, 0, 1, x, y + e) - p) / e, qy = (Mix(O, mx, my, 0, 1, x, y + e) - q) / e;
                double det = px * qy - py * qx; if (Math.Abs(det) < 1e-18) break; double dx = ((lat - p) * qy - (lon - q) * py) / det, dy = ((lon - q) * px - (lat - p) * qx) / det;
                x += Math.Max(-2, Math.Min(2, dx)); y += Math.Max(-2, Math.Min(2, dy)); if (Math.Abs(dx) + Math.Abs(dy) < 1e-4) break;
            }
            if (!(x > -0.2 && y > -0.2 && x < mx - 0.8 && y < my - 0.8)) throw new Exception("The forecast file does not cover the chart.");
            fx[k] = x * s1; fy[k] = y * s1; x0 = Math.Min(x0, fx[k]); x1 = Math.Max(x1, fx[k]); y0 = Math.Min(y0, fy[k]); y1 = Math.Max(y1, fy[k]);
        }
        var z = new Piece { X0 = Math.Max(0, (int)x0 - 2), X1 = Math.Min(nx - 1, (int)x1 + 3), Y0 = Math.Max(0, (int)y0 - 2), Y1 = Math.Min(ny - 1, (int)y1 + 3) };
        // the chart lies askew in the file: note which points are needed, the rest is left blank
        z.Keep = new bool[z.Nx * z.Ny]; double gap = 0; for (int k = 1; k < M; k++) gap = Math.Max(gap, Math.Max(Math.Abs(fx[k] - fx[k - 1]), Math.Abs(fy[k] - fy[k - 1]))); int r = (int)Math.Ceiling(gap) + 2;
        for (int k = 0; k < fx.Length; k++) for (int b = -r; b <= r; b++) for (int a = -r; a <= r; a++) { int x = (int)Math.Round(fx[k]) + a - z.X0, y = (int)Math.Round(fy[k]) + b - z.Y0; if (x >= 0 && y >= 0 && x < z.Nx && y < z.Ny) z.Keep[y * z.Nx + x] = true; }
        int[] cy = { z.Y0, 1, z.Y1 }, cx = { z.X0, 1, z.X1 }; z.Lat = Read(file, la, cy, cx); z.Lon = Read(file, lo, cy, cx);
        return z;
    }
    // value between the points of a table, also a little outside it
    static double Mix(double[] t, int nx, int ny, int first, int every, double x, double y)
    {
        int i = Math.Max(0, Math.Min(nx - 2, (int)Math.Floor(x))), j = Math.Max(0, Math.Min(ny - 2, (int)Math.Floor(y))); double a = x - i, b = y - j;
        return (1 - b) * ((1 - a) * t[first + every * (j * nx + i)] + a * t[first + every * (j * nx + i + 1)]) + b * ((1 - a) * t[first + every * ((j + 1) * nx + i)] + a * t[first + every * ((j + 1) * nx + i + 1)]);
    }

    // ---------- time ----------

    // hours since 1970 for each moment in the file
    static double[] Clock(string file, Field t)
    {
        double[] v = Read(file, t, new[] { 0, 1, t.Size[0] - 1 }); Match m = Regex.Match(t["units"], @"^\s*(\w+)\s+since\s+(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?", RegexOptions.IgnoreCase);
        if (!m.Success) throw new Exception("The forecast file has no clear times.");
        Func<int, int> g = k => m.Groups[k].Success ? int.Parse(m.Groups[k].Value, Dot) : 0; char unit = char.ToLowerInvariant(m.Groups[1].Value[0]);
        double from = (new DateTime(g(2), g(3), g(4), g(5), g(6), g(7), DateTimeKind.Utc) - Epoch).TotalHours, per = unit == 's' ? 1 / 3600.0 : unit == 'm' ? 1 / 60.0 : unit == 'd' ? 24 : 1;
        for (int i = 0; i < v.Length; i++) v[i] = from + v[i] * per; return v;
    }
    // first and last moment to use: from just before now, for so many hours
    static int[] Span(double[] t, double hours, int step)
    {
        double now = Now; int a = 0; while (a < t.Length - 1 && t[a + 1] <= now) a++; int b = a; while (b < t.Length - 1 && t[b + 1] <= now + hours) b++;
        if (t[a] > now + 1 || t[b] < now + 24) throw new Exception("The forecast on the server is not from today.");
        return new[] { a, step, a + (b - a) / step * step };
    }

    // ---------- writing it down ----------

    static string Zip(byte[] b) { var o = new MemoryStream(); using (var z = new GZipStream(o, CompressionMode.Compress, true)) z.Write(b, 0, b.Length); return "\"" + Convert.ToBase64String(o.ToArray()) + "\""; }
    static string Zip(double[] v) { var b = new byte[v.Length * 4]; Buffer.BlockCopy(Array.ConvertAll(v, x => (float)x), 0, b, 0, b.Length); return Zip(b); }
    // Whole hundredths, each as the difference from the hour before at the same point. -32768 = no value.
    // round: to the nearest 2, 5 or 10 hundredths. Far finer than any forecast, and it makes the files a third smaller
    static string Zip(double[] v, int layers, bool[] keep, int round)
    {
        int n = keep.Length; var b = new byte[v.Length * 2]; int o = 0;
        for (int p = 0; p < n; p++) { short last = 0; for (int t = 0; t < layers; t++) { double x = v[t * n + p]; short s = !keep[p] || double.IsNaN(x) ? short.MinValue : (short)Math.Max(-32760, Math.Min(32760, Math.Round(x * 100 / round) * round)); int d = (s - last) & 0xFFFF; last = s; b[o++] = (byte)d; b[o++] = (byte)(d >> 8); } }
        return Zip(b);
    }
    static string List(double[] t, int[] span) { var s = new StringBuilder("["); for (int i = span[0]; i <= span[2]; i += span[1]) s.Append(s.Length > 1 ? "," : "").Append(t[i].ToString("0.####", Dot)); return s.Append("]").ToString(); }
    static string Place(Piece z) { return "\"nx\":" + z.Nx + ",\"ny\":" + z.Ny + ",\"lat\":" + Zip(z.Lat) + ",\"lon\":" + Zip(z.Lon); }

    // the wanted part of one field: all moments in "time", the members asked for, the top layer, and the piece
    static double[] Take(string file, Dictionary<string, Field> all, Field f, int[] time, int[] member, Piece z)
    {
        var part = new List<int[]>(); int d = f.Size.Length;
        for (int k = 0; k < d; k++)
        {
            string a = f.Axis[k].ToLowerInvariant();
            if (k == d - 1) part.Add(new[] { z.X0, 1, z.X1 });
            else if (k == d - 2) part.Add(new[] { z.Y0, 1, z.Y1 });
            else if (a.Contains("time")) part.Add(time);
            else if (a.Contains("ensemble") || a.Contains("member") || a.Contains("realization")) part.Add(member);
            else
            {
                int top = 0; Field level; if (a.Contains("depth") && all.TryGetValue(f.Axis[k], out level) && level.Size.Length == 1) { double[] v = Read(file, level, new[] { 0, 1, level.Size[0] - 1 }); for (int i = 1; i < v.Length; i++) if (Math.Abs(v[i]) < Math.Abs(v[top])) top = i; }
                part.Add(new[] { top, 1, top });
            }
        }
        return Read(file, f, part.ToArray());
    }
    static int Count(int[] span) { return (span[2] - span[0]) / span[1] + 1; }
    static Field TimeOf(Dictionary<string, Field> all, Field f)
    {
        Field t; foreach (string a in f.Axis) if (a.ToLowerInvariant().Contains("time") && all.TryGetValue(a, out t)) return t;
        throw new Exception("The forecast file has no clear times.");
    }

    public static string Wind()
    {
        var all = Describe(WindFile); Field s = Pick(all, "wind_speed_10m", "wind_speed"), d = Pick(all, "wind_direction_10m", "wind_from_direction");
        if (s == null || d == null) throw new Exception("The wind file has no wind at 10 metres.");
        var z = Cut(WindFile, all); double[] t = Clock(WindFile, TimeOf(all, s)); int[] span = Span(t, 72, 1), one = { 0, 1, 0 };
        double[] v = Take(WindFile, all, s, span, one, z), from = Take(WindFile, all, d, span, one, z), u = new double[v.Length], w = new double[v.Length];
        for (int k = 0; k < v.Length; k++) { double a = from[k] * Math.PI / 180; u[k] = -v[k] * Math.Sin(a); w[k] = -v[k] * Math.Cos(a); }
        int nt = Count(span); string wind = "{\"model\":\"1 km\",\"times\":" + List(t, span) + "," + Place(z) + ",\"own\":false,\"u\":" + Zip(u, nt, z.Keep, 5) + ",\"v\":" + Zip(w, nt, z.Keep, 5) + "}", gust = "null";
        try
        {   // gusts: from the same file if it has them, otherwise from the forecast it is built on
            Field g = Pick(all, "wind_speed_of_gust", "wind_speed_of_gust_10m", "wind_gust_10m");
            if (g != null) gust = "{\"times\":" + List(t, span) + "," + Place(z) + ",\"s\":" + Zip(Take(WindFile, all, g, span, one, z), nt, z.Keep, 5) + "}";
            else
            {
                all = Describe(ManyFile); g = Pick(all, "wind_speed_of_gust", "wind_speed_of_gust_10m", "wind_gust_10m");
                if (g != null) { z = Cut(ManyFile, all); t = Clock(ManyFile, TimeOf(all, g)); span = Span(t, 72, 1); gust = "{\"times\":" + List(t, span) + "," + Place(z) + ",\"s\":" + Zip(Take(ManyFile, all, g, span, one, z), Count(span), z.Keep, 5) + "}"; }
            }
        }
        catch (Exception) { gust = "null"; }                                                                          // the app then estimates them
        return "\"wind\":" + wind + ",\"gust\":" + gust;
    }

    public static string Current()
    {
        var all = Describe(CurrentFile); bool own = false;
        Field u = Pick(all, "eastward_sea_water_velocity", "u_eastward"), v = Pick(all, "northward_sea_water_velocity", "v_northward");
        if (u == null || v == null) { own = true; u = Pick(all, "x_sea_water_velocity", "sea_water_x_velocity", "u"); v = Pick(all, "y_sea_water_velocity", "sea_water_y_velocity", "v"); }
        if (u == null || v == null) throw new Exception("The current file has no current.");
        var z = Cut(CurrentFile, all); double[] t = Clock(CurrentFile, TimeOf(all, u)); int[] span = Span(t, 72, 1), one = { 0, 1, 0 }; int nt = Count(span);
        return "\"current\":{\"model\":\"800 m\",\"times\":" + List(t, span) + "," + Place(z) + ",\"own\":" + (own ? "true" : "false") + ",\"u\":" + Zip(Take(CurrentFile, all, u, span, one, z), nt, z.Keep, 2) + ",\"v\":" + Zip(Take(CurrentFile, all, v, span, one, z), nt, z.Keep, 2) + "}";
    }

    // The wave file holds heights and directions, every hour, for all of western Norway. The app uses the heights, and every third hour is enough.
    public static byte[] Waves(byte[] b)
    {
        var o = new MemoryStream(); int n = 0;
        for (int i = 0; i < b.Length - 40;)
        {
            if (b[i] != 'G' || b[i + 1] != 'R' || b[i + 2] != 'I' || b[i + 3] != 'B') { i++; continue; }
            int size = b[i + 4] << 16 | b[i + 5] << 8 | b[i + 6], p = i + 8; if (b[i + 7] != 1 || size < 40 || i + size > b.Length) return b;      // not the kind of file described above: leave it alone
            bool height = b[p + 8] == 100 || b[p + 8] == 229 && b[p + 3] == 140, hourly = b[p + 17] == 1 && b[p + 20] == 0;
            if (height && !(hourly && (b[p + 15] + b[p + 18]) % 3 != 0)) { o.Write(b, i, size); n++; }
            i += size;
        }
        return n < 9 ? b : o.ToArray();
    }

    public static string Versions()
    {
        var all = Describe(ManyFile); bool own = true; Field u = Pick(all, "x_wind_10m"), v = Pick(all, "y_wind_10m");
        if (u == null || v == null) { own = false; u = Pick(all, "eastward_wind_10m"); v = Pick(all, "northward_wind_10m"); }
        if (u == null || v == null) throw new Exception("The file with many versions has no wind at 10 metres.");
        int members = 1; for (int k = 0; k < u.Size.Length - 2; k++) if (Regex.IsMatch(u.Axis[k], "ensemble|member|realization", RegexOptions.IgnoreCase)) members = u.Size[k];
        if (members < 5) throw new Exception("The file has only " + members + " versions.");
        var z = Cut(ManyFile, all); double[] t = Clock(ManyFile, TimeOf(all, u)); int[] span = Span(t, 72, 3), every = { 0, 1, members - 1 }; int layers = Count(span) * members;
        // the numbers come with the versions inside each moment; the app sorts that out
        return "{\"fetched\":\"" + DateTime.UtcNow.ToString("s", Dot) + "Z\",\"members\":" + members + ",\"times\":" + List(t, span) + "," + Place(z) + ",\"own\":" + (own ? "true" : "false") + ",\"u\":" + Zip(Take(ManyFile, all, u, span, every, z), layers, z.Keep, 10) + ",\"v\":" + Zip(Take(ManyFile, all, v, span, every, z), layers, z.Keep, 10) + "}";
    }
}
