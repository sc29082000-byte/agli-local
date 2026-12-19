import { istMinutes, parseLive, running, progress, along, route, pointAt, departures, journeys } from "./logic.js";

const LINES = {
  W: ["Western", "#b8432c", "Virar", "Churchgate"], C: ["Central", "#24589f", "Kalyan", "CSMT"],
  H: ["Harbour", "#86509a", "Panvel / Goregaon", "CSMT"], T: ["Trans-Harbour", "#946200", "Vashi / Panvel", "Thane"],
  U: ["Uran", "#16756b", "Uran", "Nerul / Belapur"],
};
const $ = id => document.getElementById(id);
// ?at=2026-12-21T09:00 shows the map at another time (IST), for testing
const at = Date.parse(new URLSearchParams(location.search).get("at") + ":00+05:30");
const shift = at ? at - Date.now() : 0;
const now = () => istMinutes(Date.now() + shift);
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

let data;
try {
  const r = await fetch("data.json");
  if (!r.ok) throw r.status;
  data = await r.json();
} catch (e) {
  $("out").textContent = "The timetable did not load. Check your connection and reload the page.";
  throw e;
}
const name = i => data.stations[i][0];
const find = text => data.stations.findIndex(s => s[0].toLowerCase() === text.trim().toLowerCase() || s[1] === text.trim());
const clock = m => { const t = Math.floor(m) % 1440, h = Math.floor(t / 60); return `${h % 12 || 12}:${String(t % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const wait = m => { const d = Math.floor(m) - Math.floor(now()); return d <= 0 ? "now" : d < 60 ? `${d} min` : `${Math.floor(d / 60)} h ${d % 60} min`; };
const kind = t => (t[4] ? "Fast" : "Slow") + (t[1] ? " AC" : "");
const key = r => r.trip[0] + "@" + r.day;
const status = r => r.late === null ? `<em>Timetable only</em>` : r.late > 1 ? `<em class="late">${r.late} min late</em>` : `<em class="ok">${r.late < -1 ? `${-r.late} min early` : "On time"}</em>`;

const state = { view: "station", from: Math.max(0, find(store.get("from") ?? "Dadar")), to: find(store.get("to") ?? ""), dir: "", open: null, hidden: new Set() };
let shown = new Map(); // key -> run, for whatever the list or map can open

// ---------- panel
$("names").innerHTML = data.stations.map(s => `<option value="${s[0]}">${s[1]}</option>`).join("");
$("lines").innerHTML = Object.entries(LINES).map(([k, l]) => `<button data-line="${k}" aria-pressed="true" style="--c:${l[1]}">${l[0]}</button>`).join("");

const row = (r, time, title, sub, right) => { shown.set(key(r), r);
  return `<li><button class="row" data-run="${key(r)}" style="--c:var(--${r.trip[2]})"><time>${clock(time)}</time><span><strong>${title}</strong><small>${sub}</small></span><span class="in">${right}</span></button></li>`; };
const tag = r => `<i>${LINES[r.trip[2]][0]}</i> · ${kind(r.trip)} · ${status(r)}`;

function board() {
  const all = departures(data, state.from, now());
  const dirs = [...new Set(all.map(d => d.trip[2] + d.trip[3]))].sort();
  if (!dirs.includes(state.dir)) state.dir = "";
  const list = all.filter(d => !state.dir || d.trip[2] + d.trip[3] === state.dir).slice(0, 25);
  const [, mr] = data.stations[state.from];
  if (!list.length) return `<p class="empty">No local leaves ${name(state.from)} in the next 3 hours.</p>`;
  const n = list[0]; shown.set(key(n), n);
  return `<button class="led" data-run="${key(n)}"><small><span>${name(state.from)} ${mr}</span><span>${clock(n.at)} · ${status(n)}</span></small>
    <div><b>${name(n.stops.at(-1))}</b><span title="${kind(n.trip)}">${n.trip[4] ? "F" : "S"}</span><span>${wait(n.at)}</span></div></button>
    <div class="dirs" role="group" aria-label="Direction"><button data-dir="" aria-pressed="${!state.dir}">All</button>${dirs.map(d =>
      `<button data-dir="${d}" aria-pressed="${d === state.dir}">${LINES[d[0]][0]} → ${LINES[d[0]][2 + +d[1]]}</button>`).join("")}</div>
    <ol>${list.slice(1).map(d => row(d, d.at, name(d.stops.at(-1)), tag(d), wait(d.at))).join("")}</ol>`;
}

function trips() {
  if (state.to < 0) return `<p class="empty">Choose where you are going.</p>`;
  if (state.to === state.from) return `<p class="empty">Choose two different stations.</p>`;
  const list = journeys(data, state.from, state.to, now()).slice(0, 25);
  if (!list.length) return `<p class="empty">No direct local or single-change route in the next 3 hours.</p>`;
  return (list[0].legs[1] ? `<p class="sub">No direct local. These need one change.</p>` : "") + `<ol>${list.map(({ dep, arr, legs: [a, b] }) =>
    row(a, dep, b ? `Change at ${name(b.stops[b.i])}` : `${name(a.stops.at(-1))} local`,
      (b ? `${tag(a)} to ${name(a.stops.at(-1))}, then ${clock(b.at)} ${tag(b)} to ${name(b.stops.at(-1))}` : tag(a)) + `<br>Arrives ${clock(arr)}, ${arr - dep} min`, wait(dep))).join("")}</ol>`;
}

function detail(r) {
  const m = now() - r.base, t = r.trip[7], next = t.findIndex(x => x > m);
  return `<button class="back" data-back>← Back</button><h2>${name(r.stops[0])} to ${name(r.stops.at(-1))}</h2>
    <p class="sub">${r.trip[0]} · ${LINES[r.trip[2]][0]} · ${kind(r.trip)} · ${status(r)}<br>${next < 0 ? "Trip finished" : next ? `Next stop ${name(r.stops[next])}, ${wait(r.base + t[next])}` : `Starts in ${wait(r.base + t[0])}`}</p>
    ${next > 0 && map ? `<button class="go" data-ride>Ride this train in 3D</button>` : ""}<ol class="stops" style="--c:var(--${r.trip[2]})">${r.stops.map((s, i) => `<li class="${t[i] <= m ? "gone" : i === next ? "next" : ""}"><span>${name(s)}</span><span>${clock(r.base + t[i])}</span></li>`).join("")}</ol>`;
}

function render() {
  const f = document.activeElement?.dataset ?? {}, sel = f.run ? `[data-run="${f.run}"]` : f.dir != null ? `[data-dir="${f.dir}"]` : null;
  // pick up a delay that arrived after the train was opened
  if (state.open) state.open = running(data, now()).find(r => key(r) === key(state.open)) ?? state.open;
  const open = state.open; shown = new Map(open ? [[key(open), open]] : []);
  const trip = state.view === "trip";
  $("pick").hidden = !!open;
  $("toBox").hidden = $("swap").hidden = !trip; $("near").hidden = trip;
  $("fromBox").firstElementChild.textContent = trip ? "From" : "Station";
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));
  const x = $("out").querySelector(".dirs")?.scrollLeft;
  $("out").innerHTML = open ? detail(open) : trip ? trips() : board();
  if (x) $("out").querySelector(".dirs")?.scrollTo(x, 0);
  if (sel) $("out").querySelector(sel)?.focus({ preventScroll: true });
}

function openRun(r) { state.open = r; render(); document.querySelector("main").scrollTop = 0; tick(); if (map) { const p = place(r); map.easeTo({ center: p.at, zoom: Math.max(map.getZoom(), 12) }); } }
function setStation(i, fly) {
  state.from = i; state.open = null; state.dir = ""; $("from").value = name(i); store.set("from", name(i)); $("msg").textContent = ""; render();
  if (fly) map?.easeTo({ center: data.stations[i].slice(2, 4), zoom: 12.5 });
}

$("from").value = name(state.from); $("to").value = state.to < 0 ? "" : name(state.to);
for (const id of ["from", "to"]) {
  $(id).onfocus = e => e.target.select();
  $(id).onchange = e => {
    const i = find(e.target.value);
    if (i < 0) { $("msg").textContent = `No station called “${e.target.value}”. Pick one from the list.`; return; }
    if (id === "from") return setStation(i, true);
    state.to = i; store.set("to", name(i)); $("msg").textContent = ""; render();
  };
}
$("pick").onsubmit = e => { e.preventDefault(); document.activeElement.blur(); };
$("swap").onclick = () => {
  if (state.to < 0) return;
  const { from, to } = state;
  state.to = from; $("to").value = name(from); store.set("to", name(from)); setStation(to);
};
$("near").onclick = () => {
  if (!navigator.geolocation) { $("msg").textContent = "This browser cannot share your location."; return; }
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    const d = data.stations.map(s => Math.hypot((s[2] - c.longitude) * 105, (s[3] - c.latitude) * 111)), i = d.indexOf(Math.min(...d));
    if (d[i] > 30) $("msg").textContent = "You are not near a Mumbai local station."; else setStation(i, true);
  }, () => { $("msg").textContent = "Location is off. Type your station instead."; }, { timeout: 10000 });
};
document.querySelector("main").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.ride != null) startRide();
  else if (d.view) { state.view = d.view; state.open = null; render(); }
  else if (d.dir != null) { state.dir = d.dir; render(); }
  else if (d.run && shown.has(d.run)) openRun(shown.get(d.run));
  else if (d.back != null) { state.open = null; render(); tick(); }
});

// ---------- map
const place = r => { const { leg, f } = progress(r, now()); return along(data.pairs[r.stops[leg] + "," + r.stops[leg + 1]], f); };
const fc = features => ({ type: "FeatureCollection", features });
const feature = (type, coordinates, properties) => ({ type: "Feature", geometry: { type, coordinates }, properties });
let map, ready = false, live = new Map(), minute;

function tick() {
  const t = now(), runs = running(data, t);
  live = new Map(runs.map(r => [key(r), r]));
  $("count").textContent = `${runs.length} locals running, ${clock(t)}`;
  liveNote(runs);
  if (Math.floor(t) !== minute) { minute = Math.floor(t); render(); }
  if (!ready) return;
  map.getSource("trains").setData(fc(runs.filter(r => !state.hidden.has(r.trip[2])).map(r => {
    const p = place(r);
    return feature("Point", p.at, { key: key(r), line: r.trip[2], bearing: p.bearing, live: r.late !== null, label: `${name(r.stops.at(-1))} ${r.trip[4] ? "F" : "S"}${r.late > 1 ? ` +${r.late}` : ""}`, on: +(state.open && key(state.open) === key(r)) || 0 });
  })));
}

// ---------- ride: a camera behind the train, 3D coaches and the next-station board
let ride = null;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const M = [1 / (111320 * Math.cos(19.1 * Math.PI / 180)), 1 / 110570]; // degrees per metre
const COACHES = 12, LENGTH = 21; // drawn about twice real width so the train reads on a map

function startRide() {
  if (!ready || !state.open) return;
  ride = { key: key(state.open), line: route(data, state.open), last: performance.now(), drawn: 0, leg: -1, near: false, zoom: calm.matches ? 15 : 17, cam: null, on: $("voice").getAttribute("aria-pressed") === "true" };
  document.body.classList.add("riding"); $("ride").hidden = false;
  map.setLayoutProperty("buildings", "visibility", "visible");
  for (const l of ["trains", "labels"]) map.setFilter(l, ["!=", ["get", "key"], ride.key]);
  $("endRide").focus({ preventScroll: true });
  requestAnimationFrame(rideFrame);
}
function endRide() {
  if (!ride) return;
  ride = null; window.speechSynthesis?.cancel();
  document.body.classList.remove("riding"); $("ride").hidden = true;
  map.setLayoutProperty("buildings", "visibility", "none");
  for (const l of ["trains", "labels"]) map.setFilter(l, null);
  map.getSource("coaches").setData(fc([]));
  map.easeTo({ pitch: 0, bearing: 0, zoom: 12.5 });
}
const heading = (a, b) => Math.atan2((b[0] - a[0]) / M[0], (b[1] - a[1]) / M[1]);

function coach(line, front, color) {
  const a = pointAt(line, front - LENGTH), b = pointAt(line, front), h = heading(a, b);
  const box = (from, to, half) => { // corners measured back from the nose of this coach
    const c = (along, side) => [b[0] + (Math.sin(h) * along + Math.cos(h) * side) * M[0], b[1] + (Math.cos(h) * along - Math.sin(h) * side) * M[1]];
    return [[c(from, -half), c(to, -half), c(to, half), c(from, half), c(from, -half)]];
  };
  const body = box(-LENGTH + 1.5, 0, 4);
  return [[0.8, 3, color], [3, 5, "#26313c"], [5, 5.8, "#e9edf0"], [5.8, 7.5, color]].map(([base, top, color]) => feature("Polygon", body, { base, top, color }));
}

function rideFrame(time) {
  const r = state.open;
  if (!ride || !r || key(r) !== ride.key || now() - r.base >= r.trip[7].at(-1)) return endRide();
  requestAnimationFrame(rideFrame);
  const dt = Math.min(0.1, (time - ride.last) / 1000); ride.last = time;
  const { line } = ride, where = t => { const { leg, f } = progress(r, t); return line.stopAt[leg] + f * (line.stopAt[leg + 1] - line.stopAt[leg]); };
  const t = now(), head = where(t), total = COACHES * LENGTH, front = Math.max(head, Math.min(total, line.at.at(-1)));
  const aim = pointAt(line, front - 60), turn = heading(pointAt(line, front - 200), pointAt(line, front + 120)) * 180 / Math.PI;
  const want = { x: aim[0], y: aim[1], zoom: ride.zoom, pitch: calm.matches ? 0 : 64, bearing: calm.matches ? 0 : turn };
  const c = ride.cam ??= { x: map.getCenter().lng, y: map.getCenter().lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  const ease = calm.matches ? 1 : 1 - Math.exp(-dt * 2.2);
  want.bearing = c.bearing + ((want.bearing - c.bearing + 540) % 360 + 360) % 360 - 180;
  for (const k in want) c[k] += (want[k] - c[k]) * ease;
  map.jumpTo({ center: [c.x, c.y], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
  if (time - ride.drawn < 100) return;
  ride.drawn = time;
  map.getSource("coaches").setData(fc(Array.from({ length: COACHES }, (_, i) => coach(line, front - i * LENGTH, LINES[r.trip[2]][1])).flat()));
  rideBoard(r, t, (head - where(t - 1 / 60)) * 3.6);
}

function rideBoard(r, t, speed) {
  const { leg } = progress(r, t), s = data.stations[r.stops[leg + 1]], left = r.base + r.trip[7][leg + 1] - t, near = left < 0.6;
  const lang = Math.floor(Date.now() / 3000) % 3;
  const say = near ? ["स्टेशन येत आहे", "स्टेशन आ रहा है", "Arriving at"] : ["पुढील स्टेशन", "अगला स्टेशन", "Next station"];
  const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  put("rideLine", say[lang]); put("rideName", [s[1] || s[0], s[5] || s[0], s[0]][lang]);
  put("rideInfo", `${name(r.stops.at(-1))} ${kind(r.trip)} · about ${Math.max(0, Math.round(speed))} km/h · ${left < 1 ? "under 1 min" : `${Math.ceil(left)} min`} · ${r.late === null ? "timetable only" : r.late > 1 ? `${r.late} min late` : "on time"}`);
  if (ride.leg !== leg) { ride.leg = leg; ride.near = near; announce(s, near); }
  else if (near && !ride.near) { ride.near = true; announce(s, true); }
}

// Marathi, Hindi, English, as on the trains. Skips a language the device has no voice for.
function announce(s, near) {
  if (!ride?.on || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const voices = speechSynthesis.getVoices(), voice = (...l) => l.map(x => voices.find(v => v.lang.replace("_", "-").startsWith(x))).find(Boolean);
  const say = (text, v) => { if (!v) return; const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 0.9; speechSynthesis.speak(u); };
  say(`${near ? "स्टेशन येत आहे" : "पुढील स्टेशन"}, ${s[1] || s[0]}`, voice("mr", "hi"));
  say(`${near ? "स्टेशन आ रहा है" : "अगला स्टेशन"}, ${s[5] || s[0]}`, voice("hi"));
  say(`${near ? "Arriving at" : "Next station"}, ${s[0]}`, voice("en-IN", "en"));
}
$("voice").onclick = () => {
  const on = $("voice").getAttribute("aria-pressed") !== "true";
  $("voice").setAttribute("aria-pressed", on); $("voice").textContent = `Announcements ${on ? "on" : "off"}`;
  if (!ride) return;
  ride.on = on;
  if (on) announce(data.stations[state.open.stops[ride.leg + 1]], ride.near); else window.speechSynthesis?.cancel();
};
$("endRide").onclick = endRide;
addEventListener("keydown", e => { if (e.key === "Escape") endRide(); });
$("map").addEventListener("wheel", e => { if (ride) ride.zoom = Math.max(14, Math.min(18, ride.zoom - e.deltaY / 500)); }, { passive: true });

// ---------- live delays, from Loko's public API: https://loko.devh.in/docs
// Its rules ask for calls only while a person is using the app: so every 2 minutes at most,
// only while this tab is on screen, and not once it has gone 15 minutes without a touch.
let asked = -Infinity, got = null, failed = false, touched = Date.now();
const idle = () => Date.now() - touched > 900000;
async function refreshLive() {
  if (shift || document.hidden || idle() || Date.now() - asked < 120000) return;
  asked = Date.now();
  try {
    const r = await fetch("https://lokox.devh.in/api/v1/live/map", { signal: AbortSignal.timeout(15000), credentials: "omit", referrerPolicy: "no-referrer" });
    if (!r.ok) throw r.status;
    data.live = parseLive(await r.json()); got = now(); failed = false;
  } catch (e) { console.warn("live delays", e); failed = true; }
  minute = null; tick();
}
function liveNote(runs) {
  if (got !== null && now() - got > 30) { data.live = null; got = null; } // too old to call live
  const n = runs.filter(r => r.late !== null).length, age = Math.floor(now() - got);
  const text = shift ? "Test time. Live delays are off." : n ? `Live delay for ${n} trains, ${age ? `${age} min ago` : "just now"}${idle() ? ". Paused, tap to resume" : ""}`
    : failed ? "Live delays are not available. Showing the timetable. Trying again soon" : got === null ? (Date.now() - asked < 15000 ? "Getting live delays…" : "Tap for live delays") : "No live reports right now. Showing the timetable";
  if ($("live").textContent !== text) { $("live").textContent = text; $("live").classList.toggle("on", n > 0); }
}
for (const e of ["pointerdown", "keydown", "wheel"]) addEventListener(e, () => { touched = Date.now(); refreshLive(); }, { passive: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden) touched = Date.now(); refreshLive(); });
setInterval(refreshLive, 5000);

function icon(color) {
  const c = document.createElement("canvas"); c.width = 28; c.height = 56;
  const g = c.getContext("2d");
  g.beginPath(); g.roundRect(5, 3, 18, 50, [9, 9, 4, 4]); g.fillStyle = color; g.fill(); g.lineWidth = 4; g.strokeStyle = "#fff"; g.stroke();
  g.fillStyle = "#fff"; g.fillRect(9, 12, 10, 5);
  return g.getImageData(0, 0, 28, 56);
}

try {
  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", center: [72.93, 19.08], zoom: 10, minZoom: 8, maxPitch: 70, maxBounds: [[71.8, 18.2], [74.4, 20.6]], attributionControl: { compact: true }, dragRotate: false });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
} catch (e) { console.error(e); $("map").textContent = "The map could not start. The train lists still work."; }

map?.once("style.load", () => {
  const color = ["match", ["get", "line"], ...Object.entries(LINES).flatMap(([k, l]) => [k, l[1]]), "#555"];
  for (const [k, l] of Object.entries(LINES)) map.addImage("t" + k, icon(l[1]), { pixelRatio: 2 });
  map.addSource("track", { type: "geojson", data: fc(data.track.map(([line, a, b]) => feature("LineString", data.pairs[`${a},${b}`] ?? data.pairs[`${b},${a}`], { line }))) });
  map.addSource("stations", { type: "geojson", data: fc(data.stations.map((s, id) => feature("Point", s.slice(2, 4), { id, name: s[0], rank: -s[4].length }))) });
  map.addSource("trains", { type: "geojson", data: fc([]) });
  map.addLayer({ id: "track", type: "line", source: "track", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2, 14, 5], "line-opacity": 0.45 } });
  map.addSource("coaches", { type: "geojson", data: fc([]) });
  map.addLayer({ id: "stations", type: "circle", source: "stations", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 14, 6], "circle-color": "#fff", "circle-stroke-color": "#16191d", "circle-stroke-width": 1.5 } });
  map.addLayer({ id: "names", type: "symbol", source: "stations", minzoom: 10, layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-anchor": "left", "text-offset": [0.9, 0], "symbol-sort-key": ["get", "rank"] }, paint: { "text-color": "#16191d", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
  // trains keep to the left of the track, so up and down trains do not overlap
  map.addLayer({ id: "trains", type: "symbol", source: "trains", layout: {
    "icon-image": ["concat", "t", ["get", "line"]], "icon-rotate": ["get", "bearing"], "icon-rotation-alignment": "map", "icon-offset": [-7, 0], "icon-allow-overlap": true, "icon-ignore-placement": true,
    "icon-size": ["interpolate", ["linear"], ["zoom"], 9, ["case", ["==", ["get", "on"], 1], 0.9, 0.5], 13, ["case", ["==", ["get", "on"], 1], 1.5, 1]] }, paint: { "icon-opacity": ["case", ["get", "live"], 1, 0.4] } });
  map.addLayer({ id: "labels", type: "symbol", source: "trains", minzoom: 12.5, layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-anchor": "right", "text-offset": [-1.8, 0] }, paint: { "text-color": color, "text-halo-color": "#fff", "text-halo-width": 2 } });
  map.addLayer({ id: "buildings", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14, layout: { visibility: "none" }, paint: { "fill-extrusion-color": "#d5dbe1", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.75 } });
  map.addLayer({ id: "coaches", type: "fill-extrusion", source: "coaches", paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"] } });
  map.on("click", e => {
    if (ride) return;
    const hit = map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: ["trains", "stations"] });
    const train = hit.find(h => h.layer.id === "trains"), stop = hit.find(h => h.layer.id === "stations");
    if (train && live.has(train.properties.key)) openRun(live.get(train.properties.key));
    else if (stop) { state.view = "station"; setStation(stop.properties.id); }
  });
  for (const l of ["trains", "stations"]) { map.on("mouseenter", l, () => map.getCanvas().style.cursor = "pointer"); map.on("mouseleave", l, () => map.getCanvas().style.cursor = ""); }
  ready = true; tick();
});
$("lines").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  const k = b.dataset.line, off = !state.hidden.delete(k); if (off) state.hidden.add(k);
  b.setAttribute("aria-pressed", !off);
  if (ready) map.setFilter("track", ["!", ["in", ["get", "line"], ["literal", [...state.hidden]]]]);
  tick();
};
refreshLive(); tick(); setInterval(tick, 500);
