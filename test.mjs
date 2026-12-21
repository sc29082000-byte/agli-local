// node test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { istMinutes, parseLive, running, progress, along, railPath, departures, journeys } from "./logic.js";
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
// every stop has a platform (Dahanu Road is not mapped), and the ride has real tracks for every leg that has both
const rails = JSON.parse(readFileSync(new URL("rails.json", import.meta.url)));
for (const t of data.trips) data.patterns[t[6]].forEach((s, i, p) => {
  const [a, b] = [data.pf[t[8]][i], data.pf[t[8]][i + 1]].map(x => x?.split("/")[0]);
  assert(a || data.stations[s][0] === "Dahanu Road", data.stations[s][0]);
  if (a && b) assert(rails.legs[`${s}:${a}>${p[i + 1]}:${b}`], "no track");
});
// each ride passes its stations in order, on tracks that run close to them and never turn sharply
for (const run of running(data, mon)) {
  const way = railPath(data, rails, run); assert.equal(way.stopAt.length, run.stops.length);
  run.stops.forEach((s, i) => {
    const p = way.pts[way.at.indexOf(way.stopAt[i])], q = data.stations[s]; assert(!i || way.stopAt[i] > way.stopAt[i - 1]);
    assert(Math.hypot(p[0] - (q[2] - 72.8) * 105190, p[1] - (q[3] - 19) * 110570) < 450, q[0]);
  });
  if (!run.stops.includes(id("Dahanu Road"))) for (let i = 1; i < way.pts.length - 1; i++) { // Dahanu Road has no mapped tracks
    const [a, b, c] = [way.pts[i - 1], way.pts[i], way.pts[i + 1]], turn = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]);
    if (way.stopAt.includes(way.at[i]) && Math.cos(turn) < -0.99) { assert(data.stations[run.stops[way.stopAt.indexOf(way.at[i])]][0] === "Wadala Road"); continue; } // Panvel to Andheri trains do turn back here
    assert(Math.cos(turn) > 0.9 || Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) < 1.5, `sharp turn on ${run.trip[0]} at ${b}`);
  }
}
console.log("ok", running(data, mon).length, "trains Mon 9am; Churchgate>Thane via", data.stations[change[0].legs[1].stops[change[0].legs[1].i]][0], change[0].arr - change[0].dep, "min");
