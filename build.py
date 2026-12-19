"""source/suburban-rail.zip (GTFS) -> data.json.  Run: python build.py"""
import csv, io, json, math, zipfile
from collections import Counter, defaultdict

Z = zipfile.ZipFile("source/suburban-rail.zip")
def rows(name):
    return list(csv.DictReader(io.TextIOWrapper(Z.open(name), "utf-8-sig")))

LINE = {"wr": "W", "cr": "C", "cr_khopoli": "C", "hb": "H", "hb_goregaon": "H",
        "th": "T", "th_vashi": "T", "uran": "U", "uran_belapur": "U"}
DAYS = "monday tuesday wednesday thursday friday saturday sunday".split()
mins = lambda s: int(s.split(":")[0]) * 60 + int(s.split(":")[1])

service = {r["service_id"]: sum(1 << i for i, d in enumerate(DAYS) if r[d] == "1") for r in rows("calendar.txt")}
names = {(r["language"], r["record_id"]): r["translation"] for r in rows("translations.txt") if r["field_name"] == "stop_name"}
stops = {r["stop_id"]: r for r in rows("stops.txt")}
xy = {k: (float(s["stop_lon"]), float(s["stop_lat"])) for k, s in stops.items()}
shapes, calls = defaultdict(list), defaultdict(list)
for r in sorted(rows("shapes.txt"), key=lambda r: int(r["shape_pt_sequence"])):
    shapes[r["shape_id"]].append((float(r["shape_pt_lon"]), float(r["shape_pt_lat"])))
for r in sorted(rows("stop_times.txt"), key=lambda r: int(r["stop_sequence"])):
    calls[r["trip_id"]].append((r["stop_id"], mins(r["departure_time"])))

# --- track geometry between each pair of consecutive stops
KX = 111320 * math.cos(math.radians(19.1)); KY = 110570
def dist(a, b): return math.hypot((a[0]-b[0])*KX, (a[1]-b[1])*KY)
def project(p, a, b):
    ax, ay, bx, by = (a[0]-p[0])*KX, (a[1]-p[1])*KY, (b[0]-a[0])*KX, (b[1]-a[1])*KY
    L = bx*bx + by*by
    t = 0 if L == 0 else max(0, min(1, -(ax*bx + ay*by)/L))
    return math.hypot(ax+t*bx, ay+t*by), (a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1]))

pairs = {}
def cut(shape, ids):
    todo = [q for q in zip(ids, ids[1:]) if q not in pairs]
    if not todo: return
    at, start = [], 0
    for s in ids:
        d, i, pt = min((*(lambda r: (r[0], i, r[1]))(project(xy[s], shape[i], shape[i+1])),) for i in range(start, len(shape)-1))
        at.append((i, pt, d)); start = i
    for (a, b), (i, p, d1), (j, q, d2) in zip(zip(ids, ids[1:]), at, at[1:]):
        line = [p, *shape[i+1:j+1], q]
        length = sum(map(dist, line, line[1:]))
        if max(d1, d2) > 400 or length > 1.8*dist(xy[a], xy[b]) or length < 1:
            print("  straight line used for", a, b, round(d1), round(d2), round(length)); line = [xy[a], xy[b]]
        pairs.setdefault((a, b), line)

# --- trips: drop mail/express/MEMU, then re-join halves the source cuts at junctions
by_no, dropped = defaultdict(list), 0
for t in rows("trips.txt"):
    no = t["trip_short_name"]
    if not (no[0] == "9" and no[:5].isdigit()): dropped += 1; continue
    ids = [c[0] for c in calls[t["trip_id"]]]
    cut(shapes[t["shape_id"]], ids)
    by_no[no].append(dict(no=no[:5], ac=int(no.endswith("AC")), line=LINE[t["route_id"]], dir=int(t["direction_id"]),
                          days=service[t["service_id"]], calls=calls[t["trip_id"]]))
trips, joined = [], 0
for parts in by_no.values():
    merged = True
    while merged:
        merged = False
        for a in parts:
            b = next((b for b in parts if b is not a and a["calls"][-1] == b["calls"][0] and a["days"] == b["days"]), None)
            if b:
                a["calls"] = a["calls"] + b["calls"][1:]; a["dir"] = b["dir"]
                parts.remove(b); joined += 1; merged = True; break
    trips += parts

# --- fast = skips 2+ stations that other trains on the same line call at
between = defaultdict(int)
pats = {(t["line"], tuple(c[0] for c in t["calls"])) for t in trips}
for line, p in pats:
    for i in range(len(p)):
        for j in range(i+1, len(p)):
            between[line, p[i], p[j]] = max(between[line, p[i], p[j]], j-i-1)
for t in trips:
    ids = [c[0] for c in t["calls"]]
    t["fast"] = int(sum(between[t["line"], a, b] for a, b in zip(ids, ids[1:])) >= 2)

order = sorted(stops, key=lambda s: stops[s]["stop_name"]); ix = {s: i for i, s in enumerate(order)}
at_lines = defaultdict(set)
for line, p in pats:
    for s in p: at_lines[s].add(line)
patterns = {}
out = [[t["no"], t["ac"], t["line"], t["dir"], t["fast"], t["days"],
        patterns.setdefault(tuple(ix[c[0]] for c in t["calls"]), len(patterns)), [c[1] for c in t["calls"]]]
       for t in sorted(trips, key=lambda t: t["calls"][0][1])]
used = {q for _, p in pats for q in zip(p, p[1:])}
track = sorted({(line, *sorted((ix[a], ix[b]))) for line, p in pats for a, b in zip(p, p[1:]) if between[line, a, b] == 0})
r5 = lambda line: [[round(x, 5), round(y, 5)] for x, y in line]
data = dict(stations=[[stops[s]["stop_name"], names.get(("mr", s), ""), *map(lambda v: round(v, 5), xy[s]), "".join(l for l in "WCHTU" if l in at_lines[s]), names.get(("hi", s), "")] for s in order],
            pairs={f"{ix[a]},{ix[b]}": r5(pairs[a, b]) for a, b in sorted(used)},
            track=track, patterns=list(map(list, patterns)), trips=out)
json.dump(data, open("data.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

# --- checks
assert len(out) > 2800 and all(all(a <= b for a, b in zip(t[7], t[7][1:])) for t in out)
assert all(len(patterns) > t[6] and len(data["patterns"][t[6]]) == len(t[7]) for t in out)
assert any(t["calls"][0][0] == "csmt" and t["calls"][-1][0] == "khopoli" for t in trips), "junction join failed"
speed = []
for t in trips:
    for (a, m), (b, n) in zip(t["calls"], t["calls"][1:]):
        km = sum(map(dist, pairs[a, b], pairs[a, b][1:]))/1000
        if km/max(n-m, .5)*60 > 120: speed.append((t["no"], a, b, round(km, 1), n-m))
print(f"{len(out)} trains, {joined} joins, {dropped} mail/express/MEMU dropped, {len(patterns)} patterns")
print("per line", Counter(t["line"] for t in trips), "AC", sum(t["ac"] for t in trips))
print("CR number prefix vs fast", Counter((t["no"][:2], t["fast"]) for t in trips if t["line"] == "C"))
print("WR fast", Counter(t["fast"] for t in trips if t["line"] == "W"), "| unused stations", [s for s in order if not at_lines[s]])
print("implausible speeds", len(speed), speed[:8])
