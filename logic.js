// Timetable maths. No DOM here, so test.mjs can run it in node.
// trip = [number, ac, line, dir, fast, days, pattern, times[]]; all clocks are minutes since the epoch in IST.
export const istMinutes = ms => ms / 60000 + 330;
const runs = (trip, day) => trip[5] >> ((day + 3) % 7) & 1; // epoch day 0 was a Thursday; bit 0 = Monday

// Loko live-map rows -> Map(train number -> { late, seen }). Estimated rows and other cities are left out.
export function parseLive({ data: rows, meta }) {
  const live = new Map();
  rows.forEach((r, i) => {
    const [no, , , lat, lng, , late, , isLive] = r, seen = istMinutes(meta.observedAtMs?.[i] ?? Date.parse(meta.timestamp));
    if (isLive && /^9\d{4}$/.test(no) && lat > 18.6 && lat < 20.1 && lng > 72.6 && lng < 73.6 && Number.isFinite(late) && Number.isFinite(seen)) live.set(no, { late, seen });
  });
  return live;
}

// A report belongs to the service day on which the train was out when it was seen.
// `base` includes the delay, so every time worked out from it is the expected time.
function delay(data, trip, start) {
  const r = data.live?.get(trip[0]);
  return r && r.seen >= start + trip[7][0] - 15 && r.seen <= start + trip[7].at(-1) + r.late + 15 ? r.late : null;
}

// Trips of yesterday's, today's and tomorrow's service that touch [from, to]
function* instances(data, from, to) {
  const today = Math.floor(from / 1440);
  for (let day = today - 1; day <= Math.floor(to / 1440); day++)
    for (const trip of data.trips) {
      if (!runs(trip, day)) continue;
      const late = delay(data, trip, day * 1440), base = day * 1440 + (late ?? 0), t = trip[7];
      if (base + t[0] <= to && base + t.at(-1) >= from)
        yield { trip, day, late, base, stops: data.patterns[trip[6]] };
    }
}

export const running = (data, now) => [...instances(data, now, now)];

// Which leg the train is on, and how far along it (0..1)
export function progress({ trip, base }, now) {
  const t = trip[7], m = now - base;
  let i = 0;
  while (i < t.length - 2 && m >= t[i + 1]) i++;
  const f = Math.max(0, Math.min(1, (m - t[i]) / Math.max(t[i + 1] - t[i], 0.5)));
  return { leg: i, f: f * f * (3 - 2 * f) }; // ease in and out of stations
}

export function along(line, f) {
  const k = Math.cos(19.1 * Math.PI / 180), d = [];
  let total = 0;
  for (let i = 1; i < line.length; i++)
    total += d[i] = Math.hypot((line[i][0] - line[i - 1][0]) * k, line[i][1] - line[i - 1][1]);
  let left = f * total, i = 1;
  while (i < line.length - 1 && left > d[i]) left -= d[i++];
  const [a, b] = [line[i - 1], line[i]], r = d[i] ? Math.min(1, left / d[i]) : 0;
  return {
    at: [a[0] + r * (b[0] - a[0]), a[1] + r * (b[1] - a[1])],
    bearing: Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180 / Math.PI,
  };
}

// The whole trip as one line measured in metres, so a train can be laid out along it.
export function route(data, { stops }) {
  const k = Math.cos(19.1 * Math.PI / 180) * 111320, pts = [], at = [], stopAt = [0];
  for (let i = 0; i < stops.length - 1; i++) {
    for (const p of data.pairs[stops[i] + "," + stops[i + 1]]) {
      const q = pts.at(-1), d = q ? Math.hypot((p[0] - q[0]) * k, (p[1] - q[1]) * 110570) : 0;
      if (q && d < 0.01) continue;
      pts.push(p); at.push((at.at(-1) ?? 0) + d);
    }
    stopAt.push(at.at(-1));
  }
  return { pts, at, stopAt };
}
export function pointAt({ pts, at }, metres) {
  const m = Math.max(0, Math.min(at.at(-1), metres));
  let i = 1;
  while (i < at.length - 1 && at[i] < m) i++;
  const r = (m - at[i - 1]) / (at[i] - at[i - 1]), [a, b] = [pts[i - 1], pts[i]];
  return [a[0] + r * (b[0] - a[0]), a[1] + r * (b[1] - a[1])];
}

export function departures(data, station, now, span = 180) {
  const out = [];
  for (const run of instances(data, now, now + span)) {
    const i = run.stops.indexOf(station);
    if (i < 0 || i === run.stops.length - 1) continue;
    const at = run.base + run.trip[7][i];
    if (at >= Math.floor(now) && at <= now + span) out.push({ ...run, i, at });
  }
  return out.sort((a, b) => a.at - b.at);
}

const CHANGE = 4; // minutes needed to change trains
// Direct trains if there are any, otherwise journeys with one change.
export function journeys(data, from, to, now, span = 180) {
  const first = departures(data, from, now, span), direct = [];
  for (const a of first) {
    const j = a.stops.indexOf(to, a.i + 1);
    if (j > 0) direct.push({ dep: a.at, arr: a.base + a.trip[7][j], legs: [{ ...a, j }] });
  }
  if (direct.length) return direct;

  const onward = new Map(); // station -> runs from there to `to`
  for (const run of instances(data, now, now + span + 240)) {
    const j = run.stops.indexOf(to);
    for (let i = 0; i < j; i++) {
      if (!onward.has(run.stops[i])) onward.set(run.stops[i], []);
      onward.get(run.stops[i]).push({ ...run, i, j, at: run.base + run.trip[7][i], arr: run.base + run.trip[7][j] });
    }
  }
  const found = [];
  for (const a of first) {
    let best;
    for (let j = a.i + 1; j < a.stops.length; j++) {
      const ready = a.base + a.trip[7][j] + CHANGE;
      for (const b of onward.get(a.stops[j]) ?? [])
        if (b.at >= ready && (!best || b.arr < best.arr)) best = { dep: a.at, arr: b.arr, legs: [{ ...a, j }, b] };
    }
    if (best) found.push(best);
  }
  // drop any journey that leaves earlier yet arrives no sooner than another
  let latest = -1;
  return found.sort((a, b) => a.arr - b.arr || b.dep - a.dep)
    .filter(x => x.dep > latest && (latest = x.dep)).sort((a, b) => a.dep - b.dep);
}
