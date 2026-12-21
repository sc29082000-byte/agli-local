"""source/osm-rail.json (OpenStreetMap, ODbL) + data.json -> rails.json, and platform numbers into data.json.
Run after build.py:  python rails.py"""
import heapq, json, math, re
from collections import defaultdict

data = json.load(open("data.json", encoding="utf-8")); ST = data["stations"]
osm = json.load(open("source/osm-rail.json", encoding="utf-8"))
LON0, LAT0 = 72.8, 19.0
KX = 111320 * math.cos(math.radians(19.1)); KY = 110570  # as in logic.js
xy = lambda p: ((p[0] - LON0) * KX, (p[1] - LAT0) * KY)  # metres east, north
IX = {s[0]: i for i, s in enumerate(ST)}; AT = [xy(s[2:4]) for s in ST]

# ---------- which platform. Keys: line or *, then D (away from Mumbai) / U / S (both), then "f" for the fast tracks.
# "Usual" platforms: read from the OSM track layout and names, Wikipedia station pages and a few live reports.
# The first number is the track the 3D train uses; "1/2" means either.
pair = lambda d, u, l="*", f="": {l + "D" + f: d, l + "U" + f: u}
FOUR = {**pair("1", "2"), **pair("3", "4", f="f")}
SIX = {**pair("1", "2", "H"), **pair("3", "4", "W"), **pair("5", "6", "W", "f")}
NM = {**pair("1", "2"), **pair("3", "4", "H")}
PF = {
    "Churchgate": {**pair("1/2", "1/2"), **pair("3/4", "3/4", f="f")}, "Mumbai Central": FOUR, "Marine Lines": FOUR, "Charni Road": FOUR, "Grant Road": FOUR,
    "Lower Parel": pair("1", "2"), "Mahalaxmi": pair("1", "2"), "Prabhadevi": pair("1", "2"), "Matunga Road": pair("1", "2"),
    "Dadar": {**pair("1", "2", "W"), **pair("3", "4", "W", "f"), **pair("8", "9", "C"), **pair("11", "12", "C", "f"), "CO": "10", "WO": "5"},
    "Mahim": {**FOUR, **pair("5", "6", "H")}, "Bandra": {**pair("1", "3"), **pair("4", "5", f="f"), **pair("6", "7", "H")},
    "Khar Road": SIX, "Santacruz": SIX, "Vile Parle": SIX, "Jogeshwari": {**FOUR, **pair("5", "6", "H")}, "Ram Mandir": SIX,
    "Andheri": {**pair("1", "2", "H"), **pair("3", "5", "W"), **pair("6", "7", "W", "f"), "WO": "4"},
    "Goregaon": {**pair("1", "2", "H"), **pair("3", "4", "W"), **pair("5", "6", "W", "f")},
    "Malad": FOUR, "Kandivali": FOUR, "Borivali": {**pair("3", "4/5"), **pair("3", "7/4", f="f")},
    "Dahisar": FOUR, "Mira Road": FOUR, "Bhayandar": {**pair("1", "4"), **pair("5", "6", f="f")}, "Naigaon": FOUR, "Nalasopara": FOUR, "Vasai Road": {**pair("2", "3"), **pair("4", "5", f="f")}, "Virar": pair("2", "3"),
    "CSMT": {**pair("1/2", "1/2", "H"), **pair("3/4", "3/4", "C"), **pair("6/5", "6/7", "C", "f")}, "Masjid": {**pair("1", "2", "H"), **pair("3", "4", "C")},
    "Sandhurst Road": {**pair("1", "2", "C"), **pair("3", "4", "H")}, "Byculla": FOUR, "Parel": {**pair("1", "3"), "CO": "2"}, "Matunga": FOUR,
    "Kurla": {**pair("1", "4", "C"), **pair("5", "6", "C", "f"), **pair("7", "8", "H"), "CO": "2/3"}, "Ghatkopar": FOUR, "Vidyavihar": pair("1", "2"), "Vikhroli": FOUR, "Bhandup": FOUR, "Mulund": FOUR,
    "Thane": {**pair("2", "4", "C"), **pair("5", "6", "C", "f"), **pair("9/10", "10/9", "T"), "CO": "3"}, "Kalwa": FOUR, "Mumbra": FOUR, "Diva": FOUR,
    "Dombivli": {**pair("1", "3"), "CO": "2", **pair("4", "5", f="f")}, "Kopar": pair("1", "2"), "Thakurli": pair("1", "2"), "Ambernath": {**pair("1", "3"), "CO": "2"}, "Badlapur": {**pair("1", "3"), "CO": "1/2"}, "Kalyan": {**pair("2", "3"), **pair("4", "5", f="f"), "CO": "1A/2"},
    "Titwala": {**pair("1", "3"), "CO": "2/1"}, "Wadala Road": {**pair("1", "4"), "GD": "2", "GU": "3"},
    "Vashi": NM, "Sanpada": NM, "Juinagar": NM, "Nerul": {**NM, **pair("5", "6", "U")},
    "Seawoods–Darave": {**pair("1", "2"), **pair("3", "4", "U")}, "CBD Belapur": {**pair("1", "3/2", "H"), **pair("1", "2"), **pair("3", "4", "U")}, "Panvel": pair("2/3", "1/2"),
}
# numbers for platforms that OSM has without one (or with old ones), from the left when travelling away from Mumbai
REFS = {"Boisar": ["1", "2;3"], "Chembur": ["1;2"], "Cotton Green": ["1", "2"], "Dockyard Road": ["1", "2"], "Govandi": ["1", "2"], "Goregaon": ["1", "2;3", "4;5", "6;7"],
        "Kandivali": ["1", "2;3", "4"], "Malad": ["1", "2;3", "4"], "Mahim": ["1", "2;3", "4", "5;6"], "Mankhurd": ["1", "2"], "Matunga Road": ["1;2"], "Mumbra": ["1", "2;3", "4"], "Nalasopara": ["1", "2;3", "4"],
        "Dronagiri": ["1", "1;2", "2"], "Nhava Sheva": ["1", "1;2", "2"], "Shemtikhar": ["1", "1;2", "2"], "Uran": ["1", "1;2", "2"], "Ram Mandir": ["1;2", "3;4"], "Sandhurst Road": ["1;2", "3", "4"], "Saphale": ["1", "2"],
        "Sewri": ["1", "2"], "Vile Parle": ["1;2", "3;4", "5;6", "6"], "Virar": ["1", "2;3", "4;5"], "Jogeshwari": ["5", "6", "1;2", "3;4"], "Vidyavihar": ["1A", "1;2"], "GTB Nagar": ["1;2"], "Lowjee": ["1"]}
# a platform missing from OSM: between these two tracks (metres right of the station point, facing north)
EXTRA = {"Kurla": [(-17, -7.2, "3;4")]}

# ---------- smooth track geometry: each node gets one tangent, shared by every track through it
rails = [(i, t, [xy(p) for p in g]) for i, t, g in osm if t.get("railway") == "rail"]
alias, cells = {}, defaultdict(list)
for _, _, g in rails:  # nodes less than a metre apart are one node
    for p in g:
        k = (round(p[0], 1), round(p[1], 1)); i, j = int(p[0] // 1), int(p[1] // 1)
        if k in alias: continue
        alias[k] = next((m for x in (i-1, i, i+1) for y in (j-1, j, j+1) for m in cells[x, y] if math.dist(m, k) < 0.9), k)
        if alias[k] == k: cells[i, j].append(k)
def key(p): k = (round(p[0], 1), round(p[1], 1)); return alias.get(k, k)
pos, nb, info = {}, defaultdict(dict), {}
for wid, t, g in rails:
    if re.search("Slow|Fast|Harbour", t.get("name", "")): t.pop("service", None)  # a main line, whatever its tag says
    for p in g: pos.setdefault(key(p), p)
    one = {"forward": 1, "backward": -1}.get(t.get("railway:preferred_direction"), 1 if t.get("oneway") == "yes" else 0)
    for a, b in zip(map(key, g), map(key, g[1:])):
        if a == b: continue
        nb[a][b] = nb[b][a] = wid
        info[a, b] = (t.get("service"), one); info[b, a] = (t.get("service"), -one)
unit = lambda a, b: ((b[0] - a[0]) / (math.dist(a, b) or 1), (b[1] - a[1]) / (math.dist(a, b) or 1))
tangent = {}
for n, around in nb.items():
    dirs = [unit(pos[n], pos[m]) for m in around]
    best = min(((u[0]*v[0] + u[1]*v[1], u, v) for i, u in enumerate(dirs) for v in dirs[:i]), default=None)
    tangent[n] = unit((0, 0), (best[1][0] - best[2][0], best[1][1] - best[2][1])) if best and best[0] < -0.8 else dirs[0]
ends = [n for n in nb if len(nb[n]) == 1]
for n in ends:  # close short gaps in the map where two loose ends point at each other
    for m in ends:
        d = math.dist(pos[n], pos[m])
        if not 0 < d < 30 or m in nb[n]: continue
        u = unit(pos[n], pos[m]); a, b = next(iter(nb[n])), next(iter(nb[m])); v, w = unit(pos[a], pos[n]), unit(pos[m], pos[b])
        if min(u[0]*v[0] + u[1]*v[1], u[0]*w[0] + u[1]*w[1]) > 0.9: nb[n][m] = nb[m][n] = nb[n][a]; info[n, m], info[m, n] = info[a, n], info[n, a]; tangent[n] = tangent[m] = u
dense = {}
def edge(a, b):  # a..b as a curve, without b itself
    if (a, b) not in dense:
        p, q = pos[a], pos[b]; L = math.dist(p, q); u = unit(p, q)
        def tan(n):
            t = tangent[n]; c = t[0]*u[0] + t[1]*u[1]
            return (t[0]*L, t[1]*L) if c > 0.8 else (-t[0]*L, -t[1]*L) if c < -0.8 else (u[0]*L, u[1]*L)
        s, e = tan(a), tan(b); n = max(1, min(40, round(L / 8)))
        bend = max(abs(v[0]*u[1] - v[1]*u[0]) for v in (s, e)) / L
        if bend < 0.002: n = max(1, round(L / 60))
        out = []
        for k in range(n):
            f = k / n; h = (2*f**3 - 3*f**2 + 1, f**3 - 2*f**2 + f, 3*f**2 - 2*f**3, f**3 - f**2)
            out.append(tuple(h[0]*p[i] + h[1]*s[i] + h[2]*q[i] + h[3]*e[i] for i in (0, 1)))
        dense[a, b] = out; dense[b, a] = [q] + out[:0:-1]
    return dense[a, b]
curve = lambda nodes: [p for a, b in zip(nodes, nodes[1:]) for p in edge(a, b)] + [pos[nodes[-1]]]

# ---------- platforms: the track on each side of every platform
grid = defaultdict(list)
for wid, t, g in rails:
    for a, b in zip(map(key, g), map(key, g[1:])):
        if a == b: continue
        c = edge(a, b) + [pos[b]]
        for p, q in zip(c, c[1:]):
            for s in range(0, int(math.dist(p, q) // 40) + 1):
                f = min(1, s * 40 / math.dist(p, q)); grid[int((p[0] + f*(q[0]-p[0])) // 60), int((p[1] + f*(q[1]-p[1])) // 60)].append((p, q, a, b))
def across(p, r, reach):  # tracks crossing the line from p along unit r: sorted [(offset, point, a, b)]
    out = {}
    for i in range(int((p[0] - reach) // 60), int((p[0] + reach) // 60) + 1):
        for j in range(int((p[1] - reach) // 60), int((p[1] + reach) // 60) + 1):
            for c, d, a, b in grid.get((i, j), ()):
                s, e = [(q[0]-p[0])*r[1] - (q[1]-p[1])*r[0] for q in (c, d)]
                if s * e > 0 or s == e: continue
                f = s / (s - e); m = (c[0] + f*(d[0]-c[0]), c[1] + f*(d[1]-c[1])); o = (m[0]-p[0])*r[0] + (m[1]-p[1])*r[1]
                if abs(o) <= reach: out[round(o, 1)] = (o, m, a, b)
    return [out[k] for k in sorted(out)]
def norm(ref): return [x for x in re.sub(r"[^0-9A;,/&-]", "", ref.replace("10A1", "10").replace("9/10A", "9;10")).replace("-", ";").replace(",", ";").replace("/", ";").replace("&", ";").split(";") if x]

plats, shapes = [], defaultdict(list)
for i, t, g in osm:
    if t.get("railway") != "rail" and len(g) > 1: shapes[i, t.get("ref"), t.get("local_ref")].append([xy(p) for p in g])
for (_, ref, local), gs in shapes.items():  # some platforms are drawn in several pieces, some as a single line
    pts = [p for g in gs for p in g]; a, b = max((e for g in gs for e in zip(g, g[1:])), key=lambda e: math.dist(*e)); u = unit(a, b); u = u if u[1] > 0 else (-u[0], -u[1]); r = (u[1], -u[0])
    c = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)); loc = [[((p[0]-c[0])*u[0] + (p[1]-c[1])*u[1], (p[0]-c[0])*r[0] + (p[1]-c[1])*r[1]) for p in g] for g in gs]
    lo, hi = min(p[0] for g in loc for p in g), max(p[0] for g in loc for p in g)
    if not 90 < hi - lo < 700: continue
    strip = []; n = round((hi - lo) / 10)
    for k in range(n + 1):
        s = lo + 0.5 + (hi - lo - 1) * k / n
        x = [p[1] + (s-p[0]) / (q[0]-p[0]) * (q[1]-p[1]) for g in loc for p, q in zip(g, g[1:]) if (p[0]-s) * (q[0]-s) < 0]
        if x and max(x) - min(x) < 1:  # a line: five metres wide, away from the nearest track
            o = (c[0] + u[0]*s + r[0]*x[0], c[1] + u[1]*s + r[1]*x[0]); T = across(o, r, 8); left = bool(T) and min(T, key=lambda q: abs(q[0]))[0] > 0
            x = [x[0] - 5, x[0]] if left else [x[0], x[0] + 5]
        if x: strip.append([s, min(x), max(x)])
    if len(strip) > 6: plats.append(dict(c=c, u=u, r=r, strip=strip, ref=norm(ref or local or "")))
def make(st, off0, off1, ref, u, r):
    c = (AT[st][0] + r[0]*(off0+off1)/2, AT[st][1] + r[1]*(off0+off1)/2); w = (off1 - off0) / 2
    return dict(c=c, u=u, r=r, strip=[[s, -w, w] for s in range(-135, 136, 10)], ref=ref)

home = defaultdict(list)
for p in plats:
    gap = lambda i: min(math.dist(AT[i], (p["c"][0] + p["u"][0]*q[0], p["c"][1] + p["u"][1]*q[0])) for q in p["strip"])
    near = [i for i in range(len(AT)) if math.dist(AT[i], p["c"]) < 600 and gap(i) < 330]
    # Dadar and Parel/Prabhadevi share ground: keep a platform with the station nearest to it
    if near: home[min(near, key=lambda i: math.dist(AT[i], p["c"]))].append(p)
def axis(i):
    v = [0, 0]
    for p, q, a, b in (s for dx in range(-3, 4) for dy in range(-3, 4) for s in grid.get((int(AT[i][0] // 60) + dx, int(AT[i][1] // 60) + dy), ())):
        if info[a, b][0]: continue
        w = math.atan2(q[0]-p[0], q[1]-p[1]) * 2; v[0] += math.cos(w); v[1] += math.sin(w)
    w = math.atan2(v[1], v[0]) / 2; u = (math.sin(w), math.cos(w)); return u if u[1] > 0 else (-u[0], -u[1])
line_dir = {}  # unit vector away from Mumbai (or Thane, for Trans-Harbour) at each station, per line
for t in sorted(data["trips"], key=lambda t: (ST[data["patterns"][t[6]][0]][0] not in ("Churchgate", "CSMT", "Thane"), t[3])):
    p = data["patterns"][t[6]]
    for i, s in enumerate(p):
        if (s, t[2]) not in line_dir:
            v = unit(AT[p[max(0, i-1)]], AT[p[min(len(p)-1, i+1)]]); line_dir[s, t[2]] = v if t[3] == 0 else (-v[0], -v[1])

faces, shown, notes = {}, defaultdict(list), []  # faces[station][number] = (point on track, a, b)
for i, s in enumerate(ST):
    P = home[i]; u = axis(i); r = (u[1], -u[0]); faces[i] = {}
    east = lambda p: (p["c"][0]-AT[i][0])*r[0] + (p["c"][1]-AT[i][1])*r[1]
    if s[0] == "Mumbai Central": P = [p for p in P if east(p) < 20]  # the long-distance side has its own numbers
    if s[0] == "Tilak Nagar": P = [p for p in P if abs(east(p)) < 25]  # not the LTT terminus next door
    if s[0] == "Kopar": P = [p for p in P if not {"3", "4"} & set(p["ref"])]  # the upper level has no suburban trains
    for a, b, ref in EXTRA.get(s[0], []): P.append(make(i, a, b, ref.split(";"), u, r))
    if not P:  # nothing mapped: platforms beside (or between) the two nearest tracks
        T = sorted(sorted((x for x in across(AT[i], r, 40) if not info[x[2], x[3]][0]), key=lambda x: abs(x[0]))[:2], key=lambda x: x[0])
        if len(T) < 2: notes.append(f"no tracks at {s[0]}"); continue
        down = next(line_dir[i, l] for l in s[4]); nums = ["1", "2"] if down[0]*u[0] + down[1]*u[1] > 0 else ["2", "1"]
        gap = T[1][0] - T[0][0]
        P = [make(i, T[0][0] + 1.9, T[1][0] - 1.9, nums, u, r)] if gap > 8 else [make(i, T[0][0] - 8, T[0][0] - 1.9, nums[:1], u, r), make(i, T[1][0] + 1.9, T[1][0] + 8, nums[1:], u, r)]
        notes.append(f"platforms assumed at {s[0]}")
    P.sort(key=east)
    if s[0] in REFS:
        if len(P) != len(REFS[s[0]]): notes.append(f"{s[0]}: {len(P)} platforms, {len(REFS[s[0]])} labels")
        d = next(line_dir[i, l] for l in s[4]); left = P if d[0]*u[0] + d[1]*u[1] > 0 else P[::-1]
        for p, ref in zip(left, REFS[s[0]]): p["ref"] = ref.split(";")
    num = lambda ref: float(re.match(r"\d+", ref)[0]) + (0 if ref[-1] != "A" else 0.5 if ref == "9A" else -0.5)
    known = [(east(p), sum(map(num, p["ref"])) / len(p["ref"])) for p in P if p["ref"]]
    mx, my = [sum(k[j] for k in known) / max(1, len(known)) for j in (0, 1)]
    rising = sum((a-mx)*(b-my) for a, b in known)
    if abs(rising) < 1e-6 or s[0] in REFS: down = next(line_dir[i, l] for l in s[4]); rising = down[0]*u[0] + down[1]*u[1]
    for p in P:
        for row in p["strip"]:
            o = (p["c"][0] + p["u"][0]*row[0], p["c"][1] + p["u"][1]*row[0]); A = across(o, p["r"], 40); X = [x[0] for x in A if info[x[2], x[3]][0] != "yard"] or [x[0] for x in A]
            L = max((x for x in X if x <= row[1] + 1 and row[1] - x < 8), default=None); R = min((x for x in X if x >= row[2] - 1 and x - row[2] < 8), default=None)
            row += [L, R]
            if L is not None and row[1] - L < 4.5: row[1] = L + 1.95  # platform edge just clear of the coaches
            if R is not None and R - row[2] < 4.5: row[2] = R - 1.95
            hit = [x for x in X if row[1] - 1.5 < x < row[2] + 1.5]  # a track through the platform: the map is off, trim it
            for x in hit:
                if x < (row[1] + row[2]) / 2: row[1] = x + 1.95
                else: row[2] = x - 1.95
        p["strip"] = [q for q in p["strip"] if q[2] - q[1] > 1.2]
        p["open"] = [k for k in (0, 1) if sum(q[3+k] is not None for q in p["strip"]) > 4]
    track = lambda p, k: next((b for q in sorted(p["strip"], key=lambda q: abs(q[0])) if q[3+k] is not None for o in [(p["c"][0] + p["u"][0]*q[0], p["c"][1] + p["u"][1]*q[0])] for b in [min(across(o, p["r"], 40), key=lambda x: abs(x[0] - q[3+k]))]), None)
    def same(x, y):  # the same track, seen from two platforms
        v, w = [unit(pos[q[2]], pos[q[3]]) for q in (x, y)]; f = 1 if v[0]*w[0] + v[1]*w[1] > 0 else -1; m = unit((0, 0), (v[0] + f*w[0], v[1] + f*w[1]))
        return abs((x[1][0]-y[1][0])*m[1] - (x[1][1]-y[1][1])*m[0]) < 2.5
    claimed = []
    for p in sorted(P, key=lambda p: (-len(p["ref"]), len(p["open"]))):
        sides, ref = p["open"], sorted(p["ref"], key=num, reverse=rising < 0); p["side"] = [None, None]
        if len(ref) >= 2: p["side"] = [ref[0], ref[-1]]
        elif ref and sides:
            free = [k for k in sides if all(not same(track(p, k), o) or n == ref[0] for o, n in claimed)] or sides
            lowest = all(num(q["ref"][0]) >= num(ref[0]) for q in P if q["ref"]); k = int((rising > 0) == lowest)  # towards the other platforms
            again = [k for k in sides if any(same(track(p, k), o) and n == ref[0] for o, n in claimed)]
            p["side"][again[0] if again else k if k in free else free[0]] = ref[0]
        for k in sides:
            if p["side"][k]: claimed.append((track(p, k), p["side"][k]))
    for p in P:
        sides = p["open"]
        for k in (0, 1):
            n = p["side"][k]; row = p["strip"][len(p["strip"]) // 2] if p["strip"] else None
            if n and row:
                cand = sorted((q for q in p["strip"] if q[3+k] is not None), key=lambda q: abs(q[0] - row[0]))
                if cand:
                    q = cand[0]; o = (p["c"][0] + p["u"][0]*q[0], p["c"][1] + p["u"][1]*q[0])
                    x = min(across(o, p["r"], 40), key=lambda x: abs(x[0] - q[3+k])); w = -abs(q[0] - row[0])
                    if n not in faces[i] or len(p["strip"]) > faces[i][n][3]: faces[i][n] = (x[1], x[2], x[3], len(p["strip"]))
        pt = lambda a, b: [p["c"][0] + p["u"][0]*a + p["r"][0]*b, p["c"][1] + p["u"][1]*a + p["r"][1]*b]
        if p["strip"]: shown[i].append([p["side"][0] or "", p["side"][1] or "", [v for q in p["strip"] for v in (*pt(q[0], q[1]), *pt(q[0], q[2]))], int(0 in sides), int(1 in sides)])

# ---------- platform of every stop
inner = {}
def platform(t, pat, k):
    s, line = pat[k], t[2]; v = unit(AT[pat[max(0, k-1)]], AT[pat[min(len(pat)-1, k+1)]]); up = "D" if v[0]*line_dir[s, line][0] + v[1]*line_dir[s, line][1] > 0 else "U"; rule = PF.get(ST[s][0]); name = lambda j: ST[pat[j]][0]
    end = k == 0 or k == len(pat) - 1
    skip = [lambda j: 0 <= j < len(pat) - 1 and skips[line, pat[j], pat[j+1]] > 0][0]
    fast = t[4] and (skip(k-1) or skip(k) or line == "W" and ST[s][3] < 18.98 or line == "W" and 18.98 <= ST[s][3] < 19.23 and any(skip(j) for j in (k-2, k+1)))
    if line == "W" and ST[s][0] == "Borivali" and len(pat) > k + 1 and up == "D" or line == "W" and ST[s][0] == "Borivali" and k and up == "U": fast = True  # through trains
    if not rule:
        T = sorted(faces[s], key=lambda n: int(re.match(r"\d+", n)[0]))
        if len(T) == 1: return T[0]
        if not T: return ""
        d = line_dir[s, line]; o = faces[s][T[0]]
        def along(f): v = unit(pos[f[1]], pos[f[2]]); return v if v[0]*d[0] + v[1]*d[1] > 0 else (-v[0], -v[1])
        def side(n):  # metres left of the first platform's track, on curves too
            f = faces[s][n]; v, w = along(f), along(o); return (f[0][1]-o[0][1])*(v[0]+w[0]) - (f[0][0]-o[0][0])*(v[1]+w[1])
        mains = [n for n in T if not info[faces[s][n][1], faces[s][n][2]][0]] or T; order = sorted(mains, key=side, reverse=True)
        return order[0 if up == "D" else min(1, len(order) - 1)]
    if end and not fast and line + "O" in rule: return rule[line + "O"]
    if line == "H" and "G" + up in rule and "Goregaon" in (name(0), name(-1)) or line == "H" and "G" + up in rule and "Bandra" in (name(0), name(-1)): return rule["G" + up]
    for k2 in ([line + up + "f", "*" + up + "f"] if fast else []) + [line + up, "*" + up]:
        if k2 in rule: return rule[k2]
    return ""
skips = defaultdict(int)
pats = {(t[2], tuple(data["patterns"][t[6]])) for t in data["trips"]}
for line, p in pats:
    for i in range(len(p)):
        for j in range(i+1, len(p)): skips[line, p[i], p[j]] = max(skips[line, p[i], p[j]], j-i-1)
# ---------- the way from platform to platform along the real tracks
first = lambda label: label.split("/")[0]
def spot(s, label):  # put a node on the track beside the platform
    f = faces[s].get(first(label))
    if not f: return None
    p, a, b, _ = f; n = key(p)
    for e in (a, b):
        if math.dist(p, pos[e]) < 3: return e
    if n in nb and (a, b) not in info: return n
    if n not in pos:
        pos[n] = p; tangent[n] = unit(pos[a], pos[b]); w = nb[a].pop(b); nb[b].pop(a)
        whole = edge(a, b) + [pos[b]]; m = min(range(1, len(whole)), key=lambda j: math.dist(whole[j-1], p) + math.dist(p, whole[j]) - math.dist(whole[j-1], whole[j]))
        tangent[n] = unit(whole[m-1], whole[m]); m += m < len(whole) - 1 and math.dist(p, whole[m]) < 0.5
        dense[a, n] = whole[:m]; dense[n, b] = [p] + whole[m:-1]; dense[n, a] = [p] + whole[m-1:0:-1]; dense[b, n] = [pos[b]] + whole[-2:m-1:-1]
        nb[a][n] = nb[n][a] = nb[n][b] = nb[b][n] = w
        info[a, n] = info[n, b] = info[a, b]; info[n, a] = info[b, n] = info[b, a]
        split[a, b] = n; split[b, a] = n
    return n
split = {}
spots = {}
for s in faces:
    for label in list(faces[s]):
        p, a, b, L = faces[s][label]
        while (a, b) in split:  # an earlier platform already cut this piece
            m = split[a, b]; a, b = (a, m) if (p[0]-pos[a][0])*(pos[b][0]-pos[a][0]) + (p[1]-pos[a][1])*(pos[b][1]-pos[a][1]) < (pos[m][0]-pos[a][0])*(pos[b][0]-pos[a][0]) + (pos[m][1]-pos[a][1])*(pos[b][1]-pos[a][1]) else (m, b)
        faces[s][label] = (p, a, b, L); spots[s, label] = spot(s, label)
length = lambda a, b: math.dist(pos[a], pos[b])
def turn(a, b, c):  # degrees; pieces under 15 m say nothing about the angle, only about the direction
    u, v, t = unit(pos[a], pos[b]), unit(pos[b], pos[c]), tangent[b]
    if (u[0]*t[0] + u[1]*t[1]) * (v[0]*t[0] + v[1]*t[1]) <= 0: return 180
    return 0 if min(length(a, b), length(b, c)) < 15 else math.degrees(math.acos(max(-1, min(1, u[0]*v[0] + u[1]*v[1]))))
def explore(A, goals, direct):  # cheapest way from A to each goal node: {goal: (cost, nodes)}
    best, back, heap, n, found = {}, {}, [(0, 0, None, A)], 0, {}
    left = set(goals) - {A}; limit = direct * 1.9 + 600
    while heap and left:
        cost, _, prev, at = heapq.heappop(heap)
        if prev and best[prev, at] < cost: continue
        if at in left:
            left.discard(at); out = [at]; k = (prev, at)
            while k in back: k = back[k]; out.append(k[1])
            found[at] = (cost, out[::-1])
        for to in nb[at]:
            if to == prev: continue
            w = turn(prev, at, to) if prev else 0
            if w > 40: continue
            serv, one = info[at, to]; c = cost + length(at, to) * (1.25 if serv else 1) * (1.35 if one < 0 else 1) + max(0, w - 2) * 12
            if c > limit or c >= best.get((at, to), 1e18): continue
            best[at, to] = c; back[at, to] = (prev, at); n += 1; heapq.heappush(heap, (c, n, at, to))
    return found
ways = {}
def way(i, x, j, y):
    if (i, x, j) not in ways: ways[i, x, j] = explore(spots[i, x], [spots[j, q] for q in faces[j]], math.dist(AT[i], AT[j]))
    return ways[i, x, j].get(spots[j, y])

# The table says what is usual; the tracks have the last word. For each kind of run, pick the platforms
# nearest to the table that real tracks connect.
table, moved, memo = {}, defaultdict(int), {}
for t in data["trips"]:
    pat = data["patterns"][t[6]]; want = tuple(platform(t, pat, k) for k in range(len(pat)))
    if (t[6], want) not in memo:
        state = {x: (0 if x == want[0].split("/")[0] else 0.1 if x in want[0].split("/") else 3, [x]) for x in faces[pat[0]]} or {"": (0, [""])}
        for k in range(1, len(pat)):
            new = {}; opts = want[k].split("/"); direct = math.dist(AT[pat[k-1]], AT[pat[k]])
            for y in faces[pat[k]] or [""]:
                own = 0 if y == opts[0] else 0.1 if y in opts else 3
                for x, (c, row) in state.items():
                    w = x and y and way(pat[k-1], x, pat[k], y); c2 = c + own + (min(4, max(0, w[0] / direct - 1) * 3) if w else 20)
                    if y not in new or c2 < new[y][0]: new[y] = (c2, row + [y])
            state = new
        row = min(state.values())[1]; out = []
        for k, (y, w) in enumerate(zip(row, want)):
            if y in w.split("/"): out.append("/".join([y] + [x for x in w.split("/") if x != y]))
            else: out.append(y); 
        memo[t[6], want] = tuple(out)
    row = memo[t[6], want]
    for s, w, y in zip(pat, want, row):
        if w.split("/")[0] != y.split("/")[0] and y.split("/")[0] not in w.split("/"): moved[ST[s][0], t[2], "UD"[t[3] == 0] + "f" * t[4], w, y] += 1
    del t[8:]; t.append(table.setdefault(row, len(table)))
data["pf"] = list(map(list, table))

def tail(prev, at, reach=160):  # carry straight on past the platform, for trains that start or end there
    out = [at]; run = 0
    while run < reach:
        go = sorted((turn(prev, at, n), n) for n in nb[at] if n != prev) if prev else []
        if not go or go[0][0] > 25: break
        run += length(at, go[0][1]); prev, at = at, go[0][1]; out.append(at)
    return out
def thin(c, tol=0.06):
    if len(c) < 3: return c
    a, b = c[0], c[-1]; L = math.dist(a, b) or 1; d, k = max((abs((p[0]-a[0])*(b[1]-a[1]) - (p[1]-a[1])*(b[0]-a[0])) / L, i) for i, p in enumerate(c[1:-1], 1))
    return [a, b] if d < tol and L < 400 else thin(c[:k+1], tol)[:-1] + thin(c[k:], tol) if d >= tol else thin(c[:len(c)//2+1], tol)[:-1] + thin(c[len(c)//2:], tol)
def pack(c):  # steps of 5 cm east and north of the origin, each after the first as a step
    q = [(round(p[0]*20), round(p[1]*20)) for p in c]; return [v for i, p in enumerate(q) for v in ((p if not i else (p[0]-q[i-1][0], p[1]-q[i-1][1])))]

legs = {}; failed = defaultdict(int); slack = []
todo = {}
for t in data["trips"]:
    pat, pf = data["patterns"][t[6]], data["pf"][t[8]]
    for k in range(len(pat) - 1): todo.setdefault((pat[k], first(pf[k]), pat[k+1], first(pf[k+1])), 0); todo[pat[k], first(pf[k]), pat[k+1], first(pf[k+1])] += 1
for (a, p, b, q), n in todo.items():
    w = p and q and way(a, p, b, q)
    if not w: failed[ST[a][0], p, ST[b][0], q] = n; continue
    w = w[1]; c = curve(w); L = sum(map(math.dist, c, c[1:])); slack.append((L / math.dist(AT[a], AT[b]), ST[a][0], p, ST[b][0], q))
    legs[f"{a}:{p}>{b}:{q}"] = [pack(thin(c)), pack(thin(curve(t))) if len(t := tail(w[1], w[0])) > 1 else [], pack(thin(curve(t))) if len(t := tail(w[-2], w[-1])) > 1 else []]
drawn = []
for _, t, g in rails:
    ks = [k for i, k in enumerate(map(key, g)) if not i or k != key(g[i-1])]
    if len(ks) > 1: drawn.append([pack(thin([p for a, b in zip(ks, ks[1:]) for p in edge(a, b)] + [pos[ks[-1]]])), int(bool(t.get("service")))])
json.dump(dict(origin=[LON0, LAT0], ways=drawn, plats={i: [[l, r, pack(list(zip(v[::2], v[1::2]))), a, b] for l, r, v, a, b in P] for i, P in shown.items()}, legs=legs),
          open("rails.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(data, open("data.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

print(*notes, sep="\n")
blank = {(ST[s][0], t[2], t[3], t[4]) for t in data["trips"] for s, p in zip(data["patterns"][t[6]], data["pf"][t[8]]) if not p or first(p) not in faces[s]}
print("legs", len(legs), "failed", len(failed), dict(list(failed.items())[:25])); print("no such platform", sorted(blank)[:30])
print("longest detours", [(round(x[0], 2), *x[1:]) for x in sorted(slack, reverse=True)[:8]])
moves = sum(n for (_, _, _, w, _), n in moved.items()); stops = sum(len(data["patterns"][t[6]]) for t in data["trips"])
print(f"{moves} of {stops} stops differ from the table because of the tracks")
# self-check: the platforms that real trains were reported on, and Thane's ten platforms
def seen(n): t = next(t for t in data["trips"] if t[0] == n); return {ST[s][0]: first(p) for s, p in zip(data["patterns"][t[6]], data["pf"][t[8]])}
assert {str(n) for n in range(1, 11)} <= {x for p in shown[IX["Thane"]] for x in p[:2]}
for n, real in {"95325": "Byculla3 Kurla5 Ghatkopar3 Thane5 Dombivli4 Kalyan4", "90655": "Churchgate3 Dadar3 Bandra4 Andheri6 Borivali3 Virar2", "90364": "Bhayandar4 Borivali7 Andheri7 Bandra5 Dadar4",
                "96622": "Kalyan3 Thane4 Mulund2 Kurla4 Masjid4", "98072": "Panvel2 Nerul4 Vashi4 Kurla8 Wadala_Road4 Masjid2", "98730": "Jogeshwari6 Andheri2 Bandra7 Mahim6"}.items():
    for x in real.split(): assert x[-1] in data["pf"][next(t for t in data["trips"] if t[0] == n)[8]][[ST[s][0] for s in data["patterns"][next(t for t in data["trips"] if t[0] == n)[6]]].index(x[:-1].replace("_", " "))], (n, x, seen(n))
assert len(failed) <= 2 and moves < stops * 0.02, "routes are missing"
