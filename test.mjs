// node test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { istMinutes, parseLive, running, progress, along, route, pointAt, departures, journeys } from "./logic.js";
const data = JSON.parse(readFileSync(new URL("data.json", import.meta.url)));
const at = s => istMinutes(Date.parse(s + ":00+05:30"));
const id = n => { const i = data.stations.findIndex(s => s[0] === n); assert(i >= 0, n); return i; };

const mon = at("2026-12-21T09:00"), sun = at("2026-12-20T09:00");
assert(running(data, mon).length > 150);
assert(running(data, sun).length < running(data, mon).length, "Sunday runs fewer trains");
assert(running(data, at("2026-12-21T03:00")).length < 10);
for (const r of running(data, mon)) {
  const { leg, f } = progress(r, mon), p = along(data.pairs[r.stops[leg] + "," + r.stops[leg + 1]], f);
  assert(p.at[0] > 72.6 && p.at[0] < 73.6 && p.at[1] > 18.7 && p.at[1] < 20.1, "train off the map");
}
const late = departures(data, id("Dadar"), at("2026-12-21T23:50"));
assert(late.some(d => d.at >= at("2026-12-22T00:00")), "board must roll past midnight");
assert(late.every((d, i) => !i || d.at >= late[i - 1].at));
const direct = journeys(data, id("Churchgate"), id("Virar"), mon);
assert(direct.length > 5 && direct.every(j => j.legs.length === 1 && j.arr > j.dep));
const change = journeys(data, id("Churchgate"), id("Thane"), mon);
assert(change.length && change.every(j => j.legs.length === 2 && j.legs[1].at - (j.legs[0].base + j.legs[0].trip[7][j.legs[0].j]) >= 4));
// a live report moves the train back, keeps it running past its booked end, and leaves tomorrow's run alone
const run = running(data, mon).find(r => r.trip[7].at(-1) - (mon - r.base) > 5), end = run.base + run.trip[7].at(-1);
data.live = parseLive({ data: [[run.trip[0], 6, 0, 19.1, 72.9, 0, 20, 1, 1], ["12951", 2, 0, 19.1, 72.9, 0, 9, 1, 1], ["90001", 6, 0, 19.1, 72.9, 0, 9, 1, 0]], meta: { observedAtMs: [(mon - 330) * 60000, (mon - 330) * 60000, (mon - 330) * 60000] } });
assert.deepEqual([...data.live.keys()], [run.trip[0]]);
const same = t => running(data, t).find(r => r.trip === run.trip);
assert.equal(same(mon)?.late ?? 20, 20);
assert(same(end + 10)?.late === 20 && same(end + 10).base === run.base + 20);
assert(!(same(mon + 1440)?.late));
// the measured route passes through its stations in order
const line = route(data, run);
assert.equal(line.stopAt.length, run.stops.length);
run.stops.forEach((s, i) => { const p = pointAt(line, line.stopAt[i]), q = data.stations[s]; assert(Math.hypot((p[0] - q[2]) * 105, (p[1] - q[3]) * 111) < 0.5, q[0]); });
assert(line.stopAt.every((m, i) => !i || m > line.stopAt[i - 1]));
console.log("ok", running(data, mon).length, "trains Mon 9am; Churchgate>Thane via", data.stations[change[0].legs[1].stops[change[0].legs[1].i]][0], change[0].arr - change[0].dep, "min");
