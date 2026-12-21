// The 3D ride: a Mumbai local built from code, real buildings, roads and water from the map's own tiles.
// Metres: x east, y up, z south. A train faces -z. The rail top is at RAIL.
import * as THREE from "three";
import { unpack } from "./logic.js?v=3";

const KX = Math.cos(19.1 * Math.PI / 180) * 111320, KY = 110570; // metres per degree, as in logic.js
const RAIL = 0.6, STEP = 5, PITCH = 21.3, HALF = 10.15, CARS = 12, NOSE = 1.15;
export const TRAIN = CARS * PITCH;
const DOORS = [-7.75, -2.6, 2.6, 7.75], DOOR = 0.75; // centre and half width
const VIEWS = { // [metres ahead of the nose, to the right, up] for the eye, then for what it looks at
  chase: [[-64, 2.5, 12.5], [2, 0.5, 1.5]], front: [[17, -2.5, 3.2], [-9, 0.3, 2.3]], cab: [[0.5, 0, 3.5], [60, 0, 2]],
  door: [[-47.4, -2.25, 3.5], [0, -3.4, 2.6]], window: [[-54, -0.7, 3.05], [-53, -30, 3.1]],
  side: [[-16, -25, 5], [-16, 0, 2.6]], aerial: [[-150, -75, 105], [-40, 0, 0]],
};
const inside = new Set(["cab", "door", "window"]);

const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const colors = new Map();
const rgb = hex => { if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex).toArray()); return colors.get(hex); };

// Collects coloured shapes into one mesh. `tf` places them, for example along a curved track.
class Bag {
  p = []; c = []; u = []; tf = (x, y, z) => [x, y, z];
  quad(a, b, c, d, hex, uv) {
    const k = rgb(hex), v = [a, b, c, a, c, d].map(q => this.tf(...q));
    for (const q of v) { this.p.push(...q); this.c.push(...k); }
    if (uv) for (const i of [0, 1, 2, 0, 2, 3]) this.u.push(...uv[i]);
  }
  box(x0, x1, y0, y1, z0, z1, hex) {
    const v = (x, y, z) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0], q = (...f) => this.quad(...f.map(n => v(n & 1, n & 2, n & 4)), hex);
    q(2, 3, 7, 6); q(0, 1, 5, 4); q(0, 1, 3, 2); q(4, 5, 7, 6); q(0, 2, 6, 4); q(1, 3, 7, 5);
  }
  beam(a, b, r, hex) { // a thin straight bar between two points
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), n = Math.abs(d.y) > 0.9 * d.length() ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s = n.cross(d).normalize().multiplyScalar(r), t = d.clone().cross(s).normalize().multiplyScalar(r), at = (e, i, j) => A.clone().addScaledVector(d, e).addScaledVector(s, i).addScaledVector(t, j).toArray();
    for (const [i, j, k, l] of [[1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1], [-1, 1, 1, 1]]) this.quad(at(0, i, j), at(0, k, l), at(1, k, l), at(1, i, j), hex);
  }
  solid(geometry, hex, x = 0, y = 0, z = 0, turn) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone(), a = g.attributes.position, k = rgb(hex);
    if (turn) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
    for (let i = 0; i < a.count; i++) { this.p.push(...this.tf(a.getX(i) + x, a.getY(i) + y, a.getZ(i) + z)); this.c.push(...k); }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals();
    return g;
  }
  mesh(material, shadow = true) { const m = new THREE.Mesh(this.geometry(), material); m.castShadow = m.receiveShadow = shadow; return m; }
}

function canvas(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const grain = (base, spread, size, seed) => canvas(256, 256, (g, w, h) => {
  const r = rng(seed); g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000 / size; i++) { const l = r() * spread; g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${l})` : `rgba(255,255,255,${l})`; g.fillRect(r() * w, r() * h, size * (0.5 + r()), size * (0.5 + r())); }
}, true);

const M = {};
function materials() {
  if (M.paint) return;
  const std = o => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.9, ...o });
  M.paint = std({ roughness: 0.38, metalness: 0.12 });
  M.matt = std({});
  M.glass = std({ vertexColors: false, color: "#1a2a33", roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.5, depthWrite: false });
  M.glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  M.ballast = std({ map: grain("#fff", 0.4, 4, 3) });
  M.ground = new THREE.MeshStandardMaterial({ map: canvas(512, 512, (g, w, h) => { // dusty earth with scrub
    const r = rng(5); g.fillStyle = "#938a70"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { const x = r() * w, y = r() * h, s = 10 + r() * 46, c = pick(r, ["122,124,82", "158,144,116", "108,112,74", "140,126,100"]); for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { const f = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, s); f.addColorStop(0, `rgba(${c},.5)`); f.addColorStop(1, `rgba(${c},0)`); g.fillStyle = f; g.fillRect(x + dx - s, y + dy - s, 2 * s, 2 * s); } }
  }, true), roughness: 1, depthWrite: false, depthTest: false });
  M.flat = std({ roughness: 1, depthWrite: false, depthTest: false });
  M.water = std({ roughness: 0.2, depthWrite: false, depthTest: false });
  const pane = (wall, pane, odd) => canvas(128, 128, (g, w, h) => { // two bays by two floors
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    [[0, 0], [64, 0], [0, 64], [64, 64]].forEach(([x, y], i) => { g.fillStyle = i === 2 && odd ? odd : pane; g.fillRect(x + 14, y + 16, 34, 30); if (!odd) return; g.fillStyle = "#b9b4aa"; g.fillRect(x + 10, y + 46, 42, 4); });
  }, true);
  M.wall = std({ map: pane("#fff", "#46545f", "#6d7f88"), emissiveMap: pane("#000", "#ffc982"), emissive: "#fff", emissiveIntensity: 0 });
  M.person = std({});
}

// ---------- the train
const LIVERY = {
  // close to the white and purple rakes; the AC set is a silver and blue one
  local: { body: "#eeebf2", band: "#6b35a3", line: "#9b74c4", roof: "#b9bdc2" },
  ac: { body: "#dfe4e8", band: "#1f4e8c", line: "#d8402f", roof: "#c9ced2" },
};
const parts = new Map();
function person(b, x, y, z, shirt, legs, r, turn = 0) {
  const skin = ["#7a4a2e", "#8f5a3a", "#6b3f27", "#a36b47"][r() * 4 | 0], c = Math.cos(turn), s = Math.sin(turn), tall = 0.94 + r() * 0.12, old = b.tf;
  b.tf = (a, u, v) => old(x + a * c + v * s, y + u * tall, z - a * s + v * c);
  const tube = (top, low, y0, y1, dx, flat, hex, lean = 0) => b.solid(new THREE.CylinderGeometry(top, low, y1 - y0, 8).scale(1, 1, flat), hex, dx, (y0 + y1) / 2, 0, [0, 0, lean]);
  tube(0.095, 0.06, 0.05, 0.86, -0.09, 1, legs); tube(0.095, 0.06, 0.05, 0.86, 0.09, 1, legs);
  for (const x of [-0.09, 0.09]) b.box(x - 0.05, x + 0.05, 0, 0.07, -0.17, 0.07, "#2a2320");
  tube(0.205, 0.17, 0.82, 1.36, 0, 0.6, shirt); tube(0.07, 0.205, 1.36, 1.44, 0, 0.6, shirt); tube(0.05, 0.055, 1.42, 1.5, 0, 1, skin);
  for (const d of [-1, 1]) { tube(0.06, 0.05, 1.1, 1.38, d * 0.235, 1, shirt, d * 0.12); tube(0.042, 0.035, 0.78, 1.11, d * 0.265, 1, skin, d * 0.05); }
  b.solid(new THREE.SphereGeometry(0.115, 8, 6), skin, 0, 1.57, 0); b.solid(new THREE.SphereGeometry(0.125, 8, 4, 0, 7, 0, 1.5), "#17130f", 0, 1.59, 0.015);
  if (r() < 0.35) b.box(-0.15, 0.15, 0.95, 1.36, 0.11, 0.27, ["#1e2b3a", "#7a2230", "#33512f"][r() * 3 | 0]);
  b.tf = old;
}
const SHIRTS = ["#e8e4da", "#3f6fa8", "#c4473a", "#e0a32e", "#3d7d5a", "#8a4a86", "#d97a9a", "#44505c", "#7fb0c9", "#f0d9a0"], LEGS = ["#22262c", "#2f3d55", "#4a4038", "#6b2f4a", "#1f3a36"];
const pick = (r, a) => a[r() * a.length | 0];

function coachParts(ac) {
  if (parts.has(ac)) return parts.get(ac);
  const L = LIVERY[ac ? "ac" : "local"], b = new Bag(), glass = new Bag(), glow = new Bag(), X = 1.83, T = 0.06;
  const cuts = [-HALF, ...DOORS.flatMap(d => [d - DOOR, d + DOOR]), HALF];
  for (const s of [-1, 1]) {
    const side = (y0, y1, z0, z1, hex, out = 0) => b.box(s * (X - T), s * (X + out), y0, y1, z0, z1, hex);
    for (let i = 0; i < cuts.length; i += 2) { // solid sides between the doorways, with real window openings
      const z0 = cuts[i], z1 = cuts[i + 1], len = z1 - z0, n = Math.max(1, Math.round(len / 1.22)), bay = len / n;
      side(1.02, 1.32, z0, z1, L.body); side(1.32, 1.42, z0, z1, L.line, 0.004); side(1.42, 1.86, z0, z1, L.body); side(1.86, 2.02, z0, z1, L.band, 0.004);
      side(2.78, 2.92, z0, z1, L.band, 0.004); side(2.92, 3.36, z0, z1, L.body);
      const lining = (y0, y1, a, c) => b.box(s * (X - T - 0.012), s * (X - T - 0.004), y0, y1, a, c, "#dcdfe0");
      lining(1.06, 2.02, z0, z1); lining(2.78, 3.3, z0, z1);
      for (let k = 0; k < n; k++) {
        const a = z0 + k * bay, w = 0.11;
        side(2.02, 2.78, a, a + w, L.band, 0.004); side(2.02, 2.78, a + bay - w, a + bay, L.band, 0.004);
        lining(2.02, 2.78, a, a + w); lining(2.02, 2.78, a + bay - w, a + bay);
        glass.quad([s * (X - 0.035), 2.02, a + w], [s * (X - 0.035), 2.02, a + bay - w], [s * (X - 0.035), 2.78, a + bay - w], [s * (X - 0.035), 2.78, a + w], "#fff");
        b.box(s * (X - 0.01), s * (X + 0.012), 2.0, 2.035, a + w, a + bay - w, "#c9ccd0");
        if (!ac) for (let y = 2.14; y < 2.75; y += 0.12) b.box(s * (X - 0.005), s * (X + 0.01), y, y + 0.018, a + w, a + bay - w, "#b8bcc2"); // window bars
      }
    }
    for (const d of DOORS) {
      side(3.16, 3.36, d - DOOR, d + DOOR, L.body); b.box(s * (X - 0.02), s * (X + 0.03), 3.1, 3.17, d - DOOR, d + DOOR, "#9aa0a6");
      b.box(s * (X - 0.15), s * (X + 0.13), 0.98, 1.05, d - DOOR, d + DOOR, "#777d84"); // footboard
      for (const e of [-DOOR, DOOR]) b.box(s * (X - 0.05), s * (X + 0.018), 1.05, 3.12, d + e - 0.04, d + e + 0.04, "#c9ced3");
      if (ac) { // closed doors
        b.box(s * (X - 0.05), s * (X - 0.02), 1.05, 3.12, d - DOOR, d + DOOR, "#e9b92f");
        for (const e of [-0.37, 0.37]) b.box(s * (X - 0.03), s * (X - 0.01), 1.85, 2.85, d + e - 0.22, d + e + 0.22, "#1b262e");
        b.box(s * (X - 0.03), s * (X - 0.008), 1.05, 3.12, d - 0.012, d + 0.012, "#22282d");
      } else b.beam([s * (X - 0.1), 1.1, d], [s * (X - 0.1), 3.2, d], 0.022, "#d5d9dd"); // the pole everyone holds
    }
    // first class and ladies' compartments carry diagonal stripes beside a door
    for (let k = 0; k < 5; k++) b.quad([s * (X + 0.008), 1.44, -5.75 + k * 0.16], [s * (X + 0.008), 1.44, -5.67 + k * 0.16], [s * (X + 0.008), 1.84, -5.55 + k * 0.16], [s * (X + 0.008), 1.84, -5.63 + k * 0.16], k % 2 ? "#d23b2c" : "#f0b92b");
  }
  // roof: a shallow arch, with end walls filled to match
  const arch = Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [-X * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75, 3.34 + 0.62 * Math.sin(a) ** 0.8]; });
  for (let i = 0; i < 12; i++) {
    const [a, c] = [arch[i], arch[i + 1]], hex = i < 1 || i > 10 ? L.band : L.roof;
    b.quad([a[0], a[1], -HALF], [c[0], c[1], -HALF], [c[0], c[1], HALF], [a[0], a[1], HALF], hex);
    for (const z of [-HALF, HALF]) b.quad([a[0], 3.34, z], [c[0], 3.34, z], [c[0], c[1], z], [a[0], a[1], z], L.body);
  }
  for (const e of [-1, 1]) {
    b.box(-X, -0.5, 1.02, 3.36, e * HALF, e * (HALF - T), L.body); b.box(0.5, X, 1.02, 3.36, e * HALF, e * (HALF - T), L.body); b.box(-0.5, 0.5, 1.02, 3.36, e * (HALF - 0.04), e * (HALF - 0.09), "#3a4148");
    b.box(-0.14, 0.14, 0.72, 0.95, e * HALF, e * (PITCH / 2), "#24272b"); // coupler
    for (const x of [-0.95, 0.95]) b.solid(new THREE.CylinderGeometry(0.17, 0.17, 0.4, 10), "#2b2f34", x, 0.98, e * (HALF + 0.18), [Math.PI / 2, 0, 0]);
  }
  if (ac) for (const z of [-5, 5]) { b.box(-1.05, 1.05, 3.8, 4.2, z - 1.7, z + 1.7, "#a7adb3"); for (const e of [-0.8, 0.8]) b.solid(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 16), "#33393f", 0, 4.22, z + e); }
  else for (let z = -8.6; z < 9; z += 1.9) for (const x of [-0.62, 0.62]) b.box(x - 0.2, x + 0.2, 3.82, 4.06, z - 0.3, z + 0.3, "#a3a8ae"); // ventilators
  // inside
  b.box(-X + T, X - T, 1.0, 1.06, -HALF + 0.1, HALF - 0.1, "#70767a");
  b.quad([-X + T, 3.3, -HALF], [X - T, 3.3, -HALF], [X - T, 3.3, HALF], [-X + T, 3.3, HALF], "#e6e8ea");
  for (let i = 0; i < cuts.length; i += 2) for (let z = cuts[i] + 0.35; z < cuts[i + 1] - 0.2; z += 1.2) for (const s of [-1, 1]) {
    b.box(s * 0.62, s * 1.72, 1.42, 1.5, z - 0.25, z + 0.25, "#3c6ea3"); b.box(s * 0.62, s * 1.72, 1.5, 1.98, z - 0.03, z + 0.03, "#3c6ea3"); b.box(s * 0.7, s * 0.76, 1.06, 1.42, z - 0.04, z + 0.04, "#9aa0a5");
  }
  for (const x of [-0.55, 0.55]) { b.beam([x, 2.98, -HALF + 0.3], [x, 2.98, HALF - 0.3], 0.018, "#d5d9dd"); for (let z = -9.6; z < 9.7; z += 0.4) b.box(x - 0.05, x + 0.05, 2.72, 2.8, z - 0.01, z + 0.01, "#f1c84b"); }
  for (const x of [-0.25, 0.25]) glow.box(x - 0.05, x + 0.05, 3.25, 3.28, -9.5, 9.5, "#fff6df");
  // underneath
  b.box(-1.6, 1.6, 0.86, 1.02, -HALF, HALF, "#33373c");
  for (const [x, z, w, l] of [[0.95, -1.8, 0.55, 2.3], [-0.95, 1.6, 0.55, 2.8], [0.95, 2.6, 0.5, 1.3], [-0.95, -2.6, 0.5, 1.4]]) b.box(x - w, x + w, 0.35, 0.88, z - l / 2, z + l / 2, "#3d4247");
  for (const c of [-7.3, 7.3]) for (const s of [-1, 1]) {
    b.box(s * 1.02, s * 1.16, 0.42, 0.66, c - 1.95, c + 1.95, "#2c2f33"); b.box(s * 0.95, s * 1.22, 0.6, 0.9, c - 0.45, c + 0.45, "#4a4f55");
    for (const w of [-1.43, 1.43]) { b.solid(new THREE.CylinderGeometry(0.476, 0.476, 0.13, 20), "#6a6660", s * 0.84, 0.476, c + w, [0, 0, Math.PI / 2]); b.solid(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 10), "#8d6a35", s * 1.2, 0.476, c + w, [0, 0, Math.PI / 2]); }
  }
  // pantograph, on every third coach
  const p = new Bag(), O = "#b5532b";
  p.box(-0.95, 0.95, 3.94, 4.02, -0.9, 0.9, "#3c4146");
  for (const x of [-0.75, 0.75]) for (const z of [-0.75, 0.75]) p.solid(new THREE.CylinderGeometry(0.07, 0.1, 0.22, 8), "#7b3b22", x, 4.1, z);
  for (const x of [-0.55, 0.55]) { p.beam([x, 4.22, 0.75], [x * 0.75, 4.75, -0.7], 0.03, O); p.beam([x * 0.75, 4.75, -0.7], [x * 0.6, 5.28, 0.1], 0.022, O); }
  p.beam([-0.6, 4.22, 0.75], [0.6, 4.22, 0.75], 0.035, O); p.beam([-0.42, 4.75, -0.7], [0.42, 4.75, -0.7], 0.025, O);
  for (const z of [0, 0.22]) p.beam([-0.8, 5.32, z], [0.8, 5.32, z], 0.025, "#2a2a2a");
  // driver's cab, ahead of the first coach
  const cab = new Bag(), cabGlow = new Bag(), N = 36;
  const ring = (z, w, lo, hi) => Array.from({ length: N }, (_, i) => {
    const a = 2 * Math.PI * i / N, f = v => Math.sign(v) * Math.abs(v) ** 0.45, y = (lo + hi) / 2 + f(Math.sin(a)) * (hi - lo) / 2;
    return [w * f(Math.cos(a)), y, -HALF - z + 0.36 * z * Math.max(0, (y - 2.05) / 1.7)];
  });
  const rings = [ring(0, X, 1.0, 3.95), ring(0.6, X - 0.02, 0.94, 3.92), ring(0.95, 1.72, 0.92, 3.82), ring(NOSE, 1.5, 0.98, 3.62)];
  for (let k = 0; k < 3; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, y = (rings[k][i][1] + rings[k][j][1]) / 2; cab.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i], y < 1.3 ? "#3a3f45" : y > 1.85 && y < 2.95 || y < 1.45 ? L.band : y > 3.5 ? L.roof : L.body); }
  const last = rings[3], face = (y, out) => -HALF - NOSE + 0.36 * NOSE * Math.max(0, (y - 2.05) / 1.7) - out;
  for (let i = 0; i < N; i++) { const q = last[i], r = last[(i + 1) % N], m = [0, (q[1] + r[1]) / 2, face((q[1] + r[1]) / 2, 0)]; cab.quad(q, r, m, m, m[1] < 1.95 ? L.band : L.body); }
  const pane = (bag, x0, x1, y0, y1, out, hex) => bag.quad([x0, y0, face(y0, out)], [x1, y0, face(y0, out)], [x1, y1, face(y1, out)], [x0, y1, face(y1, out)], hex);
  pane(cab, -1.46, 1.46, 2.08, 3.5, 0.015, "#0d1114"); pane(cab, -1.36, -0.04, 2.18, 3.05, 0.025, "#243944"); pane(cab, 0.04, 1.36, 2.18, 3.05, 0.025, "#243944");
  pane(cab, -1.4, 1.4, 1.52, 1.62, 0.015, L.line);
  for (const x of [-0.9, 0.5]) cab.beam([x, 2.2, face(2.2, 0.05)], [x + 0.4, 2.85, face(2.85, 0.05)], 0.014, "#111");
  for (const s of [-1, 1]) {
    cab.box(s * 0.82, s * 1.36, 1.64, 1.94, -HALF - NOSE - 0.03, -HALF - NOSE + 0.1, "#15191c");
    cab.box(s * (X - 0.03), s * (X + 0.005), 2.05, 2.8, -HALF - 0.5, -HALF - 0.05, "#1a2a33");
    cab.solid(new THREE.CylinderGeometry(0.17, 0.17, 0.4, 12), "#2b2f34", s * 0.95, 0.98, -HALF - NOSE - 0.15, [Math.PI / 2, 0, 0]);
  }
  for (let x = -1.3; x <= 1.31; x += 0.26) cab.box(x - 0.035, x + 0.035, 0.22, 0.95, -HALF - NOSE + 0.02, -HALF - NOSE + 0.1, "#d8d21f"); // rail guard
  cab.box(-1.4, 1.4, 0.2, 0.3, -HALF - NOSE, -HALF - NOSE + 0.12, "#d8d21f"); cab.box(-0.14, 0.14, 0.72, 0.95, -HALF - NOSE - 0.4, -HALF, "#24272b");
  const lamps = (a, c) => { const g = new Bag(); for (const s of [-1, 1]) { g.solid(new THREE.CircleGeometry(0.115, 18), a, s * 0.98, 1.79, -HALF - NOSE - 0.04); g.solid(new THREE.CircleGeometry(0.08, 14), c, s * 1.23, 1.79, -HALF - NOSE - 0.04); } return g.geometry(); };
  // passengers: three sets, a few of them standing in the doorways
  const crowds = [11, 12, 13].map(seed => {
    const r = rng(seed), g = new Bag();
    for (const d of DOORS) for (const s of [-1, 1]) if (!ac && r() < 0.6) person(g, s * (1.42 + r() * 0.2), 1.06, d + (r() < 0.5 ? -0.4 : 0.4), pick(r, SHIRTS), pick(r, LEGS), r, s * -Math.PI / 2 + (r() - 0.5));
    for (let i = 0; i < 9; i++) person(g, (r() - 0.5) * 0.9, 1.06, (r() - 0.5) * 17, pick(r, SHIRTS), pick(r, LEGS), r, r() * 6);
    return g.geometry();
  });
  const set = { body: b.geometry(), glass: glass.geometry(), glow: glow.geometry(), panto: p.geometry(), cab: cab.geometry(), head: lamps("#fff8e0", "#4a1512"), tail: lamps("#6d6a60", "#ff2a1c"), crowds, face };
  parts.set(ac, set);
  return set;
}

function makeTrain(ac, sign) {
  const S = coachParts(ac), mesh = (g, m, shadow = true) => { const x = new THREE.Mesh(g, m); x.castShadow = x.receiveShadow = shadow; return x; };
  const led = canvas(512, 96, (g, w, h) => { g.fillStyle = "#07090a"; g.fillRect(0, 0, w, h); g.fillStyle = "#ffab1a"; g.font = "64px DotGothic16, monospace"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(sign, w / 2, h / 2 + 4, w - 24); });
  const board = new THREE.MeshBasicMaterial({ map: led, toneMapped: false });
  const cars = Array.from({ length: CARS }, (_, i) => {
    const g = new THREE.Group();
    g.add(mesh(S.body, M.paint), mesh(S.glow, M.glow, false), mesh(S.glass, M.glass, false), mesh(S.crowds[i % 3], M.person));
    if (i % 3 === 1) g.add(mesh(S.panto, M.paint));
    if (i === 0 || i === CARS - 1) {
      const c = new THREE.Group(), sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.34), board);
      sign.position.set(0, 3.28, S.face(3.28, 0.035)); sign.rotation.set(-Math.atan(0.36 * NOSE / 1.7), Math.PI, 0, "YXZ");
      c.add(mesh(S.cab, M.paint), mesh(i ? S.tail : S.head, M.glow, false), sign);
      if (i) c.rotation.y = Math.PI;
      g.add(c);
    }
    return g;
  });
  const group = new THREE.Group(); group.add(...cars);
  return { group, cars, free() { group.removeFromParent(); led.dispose(); board.dispose(); } };
}

// ---------- the real railway: tracks and platforms from OpenStreetMap, prepared by rails.py
const ORIGIN = [72.8, 19], CELL = 250, G = 30;
let built;
function world(rails) {
  if (built) return built;
  const near = new Map(), cells = new Map(), decks = new Map(), stations = new Map();
  const put = (map, k, v) => map.has(k) ? map.get(k).push(v) : map.set(k, [v]), at = (x, z) => Math.floor(x / G) + "," + Math.floor(z / G), line = v => unpack(v).map(([x, y]) => [x, -y]);
  const ways = rails.ways.map(([v, yard], w) => {
    const pts = line(v), along = [0], dir = pts.slice(1).map((p, n) => { const q = pts[n], l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / l, (p[1] - q[1]) / l, l]; });
    dir.forEach((d, n) => {
      const [p, q] = [pts[n], pts[n + 1]]; along.push(along[n] + d[2]);
      put(cells, Math.floor((p[0] + q[0]) / 2 / CELL) + "," + Math.floor((p[1] + q[1]) / 2 / CELL), [w, n]);
      let last; for (let m = 0; ; m += G / 2) { const f = Math.min(1, m / d[2]), k = at(p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])); if (k !== last) put(near, last = k, [p, q, w]); if (f === 1) break; }
    });
    // the direction to the right at each point, shared by the pieces that meet there
    return { pts, at: along, yard, side: pts.map((_, n) => { const a = dir[Math.max(0, n - 1)], b = dir[Math.min(dir.length - 1, n)], x = a[0] + b[0], z = a[1] + b[1], l = Math.hypot(x, z) || 1; return [-z / l, x / l]; }) };
  });
  for (const [i, list] of Object.entries(rails.plats)) stations.set(+i, list.map(([l, r, v, hasL, hasR]) => {
    const p = line(v), mid = [], half = [], right = [], along = [];
    for (let n = 0; n < p.length; n += 2) {
      const [a, b] = [p[n], p[n + 1]], w = Math.hypot(b[0] - a[0], b[1] - a[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      along.push(mid.length ? along.at(-1) + Math.hypot(m[0] - mid.at(-1)[0], m[1] - mid.at(-1)[1]) : 0);
      mid.push(m); half.push(w / 2); right.push([(b[0] - a[0]) / w, (b[1] - a[1]) / w]); put(decks, at(...m), [m, right.at(-1), w / 2]);
    }
    const find = m => { let k = 0; while (k < along.length - 2 && along[k + 1] < m) k++; return [k, (m - along[k]) / (along[k + 1] - along[k])]; }, mix = (a, b, f) => a + f * (b - a);
    return {
      l, r, hasL, hasR, mid, half, at: along, width: m => { const [k, f] = find(m); return mix(half[k], half[k + 1], f); }, heading: m => { const [x, z] = right[find(m)[0]]; return Math.atan2(z, x); },
      point: (m, x) => { const [k, f] = find(m); return [0, 1].map(j => mix(mid[k][j], mid[k + 1][j], f) + x * mix(right[k][j], right[k + 1][j], f)); },
    };
  }));
  function* around(map, x, z) { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) yield* map.get(at(x + a * G, z + b * G)) ?? []; }
  return built = {
    ways, cells, stations,
    toRail(x, z, but) { // metres to the nearest track, other than `but`
      let best = 99;
      for (const [p, q, w] of around(near, x, z)) if (w !== but) { const dx = q[0] - p[0], dz = q[1] - p[1], f = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(p[0] + f * dx - x, p[1] + f * dz - z)); }
      return best;
    },
    onPlatform(x, z, margin) {
      for (const [m, r, w] of around(decks, x, z)) { const dx = x - m[0], dz = z - m[1]; if (Math.abs(dx * r[0] + dz * r[1]) < w + margin && Math.abs(dz * r[0] - dx * r[1]) < 7 + Math.max(0, margin)) return true; }
      return false;
    },
  };
}

// A train's way, sampled every STEP metres, with straight run-offs at both ends
// ponytail: a train that turns back on its way (Panvel to Andheri at Wadala, 18 a day) folds over itself there; split the way in two if it matters
function makePath({ pts: raw, at }) {
  const len = at.at(-1), PAD = 80, count = Math.ceil(len / STEP) + 1 + 2 * PAD; let pts = [], i = 1;
  for (let n = 0; n < count; n++) {
    const m = (n - PAD) * STEP, c = Math.max(0, Math.min(len, m)); while (i < raw.length - 1 && at[i] < c) i++;
    const [a, b] = [raw[i - 1], raw[i]], r = (m - at[i - 1]) / (at[i] - at[i - 1]); pts.push([a[0] + r * (b[0] - a[0]), -(a[1] + r * (b[1] - a[1]))]);
  }
  pts = pts.map((p, n) => n < 1 || n > count - 2 ? p : [0, 1].map(j => (pts[n - 1][j] + 2 * p[j] + pts[n + 1][j]) / 4));
  const turn = pts.map((_, n) => { const a = pts[Math.max(0, n - 1)], b = pts[Math.min(count - 1, n + 1)]; return Math.atan2(b[0] - a[0], -(b[1] - a[1])); });
  const frame = m => {
    const q = Math.max(0, Math.min(count - 1.001, m / STEP + PAD)), n = Math.floor(q), f = q - n, d = turn[n + 1] - turn[n], h = turn[n] + f * Math.atan2(Math.sin(d), Math.cos(d));
    return { x: pts[n][0] + f * (pts[n + 1][0] - pts[n][0]), z: pts[n][1] + f * (pts[n + 1][1] - pts[n][1]), h, s: Math.sin(h), c: Math.cos(h) };
  };
  const spot = (m, off = 0, y = 0) => { const f = frame(m); return [f.x + f.c * off, y, f.z + f.s * off]; };
  let grid; const cell = (x, z) => Math.floor(x / 40) + "," + Math.floor(z / 40);
  const near = (x, z) => { // [distance, metres along, side] or far away
    if (!grid) { grid = new Map(); pts.forEach((p, n) => { const k = cell(...p); grid.has(k) ? grid.get(k).push(n) : grid.set(k, [n]); }); }
    let best = 1e9, j = 0;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const n of grid.get(cell(x + a * 40, z + b * 40)) ?? []) { const d = Math.hypot(pts[n][0] - x, pts[n][1] - z); if (d < best) { best = d; j = n; } }
    if (best > 1e8) return [Infinity, 0, 0];
    const h = turn[j], dx = x - pts[j][0], dz = z - pts[j][1];
    return [best, (j - PAD) * STEP + dx * Math.sin(h) - dz * Math.cos(h), dx * Math.cos(h) + dz * Math.sin(h)];
  };
  return { len, frame, spot, near };
}

// ---------- the ride
let renderer;
// path = railPath() of our train; label(i) = names of a station; stopLabel(i) = our platform there, if we stop
export function createRide({ container, map, rails, path, label, stopLabel, ac, sign, calm }) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.id = "scene"; renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", "3D view of the train. Drag to look around.");
  }
  materials();
  const el = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(52, 1, 0.3, 7000);
  container.insertBefore(el, container.querySelector(".maplibregl-control-container"));

  // the way this train really goes, track by track
  const own = makePath(path), { frame, spot, near } = own, len = own.len, R = world(rails), xy = p => [(p[0] - ORIGIN[0]) * KX, -(p[1] - ORIGIN[1]) * KY];
  const stations = [...R.stations].map(([i, plats]) => ({ i, plats, at: plats[0].mid[plats[0].mid.length >> 1] }));
  const gapTo = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

  const run = (b, a, z, step, profile, hex) => { for (let m = a; m < z - 0.01; m += step) { const e = Math.min(z, m + step); for (let k = 0; k < profile.length - 1; k++) { const [p, q] = [profile[k], profile[k + 1]]; b.quad([...p, m], [...q, m], [...q, e], [...p, e], hex); } } };
  const bagAt = (o, tf) => { const b = new Bag(); b.origin = [o[0], 0, o[1]]; b.tf = (x, y, z) => { const p = tf(x, y, z); return [p[0] - o[0], p[1], p[2] - o[1]]; }; return b; };
  const wet = []; // water seen so far, so that trees stay out of it
  const isWet = (x, z) => wet.some(w => x > w.box[0] && x < w.box[2] && z > w.box[1] && z < w.box[3] && w.ring.reduce((c, p, n) => { const q = w.ring[(n || w.ring.length) - 1]; return p[1] > z !== q[1] > z && x < (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]) + p[0] ? !c : c; }, false));

  // every real track in one square of the map: bed, rails, masts and wires
  function buildCell(k) {
    const o = k.split(",").map(v => (+v + 0.5) * CELL), flat = (x, y, z) => [x, y, z], b = bagAt(o, flat), bed = bagAt(o, flat), g = new THREE.Group();
    for (const [w, n] of R.cells.get(k)) {
      const W = R.ways[w], [p, q, a, c] = [W.pts[n], W.pts[n + 1], W.side[n], W.side[n + 1]], lift = (w % 7) * 0.004, at = (e, x, y) => e ? [q[0] + c[0] * x, y, q[1] + c[1] * x] : [p[0] + a[0] * x, y, p[1] + a[1] * x];
      const strip = (bag, profile, hex, uv) => { for (let j = 0; j < profile.length - 1; j++) { const [[x0, y0], [x1, y1]] = [profile[j], profile[j + 1]]; bag.quad(at(0, x0, y0), at(0, x1, y1), at(1, x1, y1), at(1, x0, y0), hex, uv && [[x0 / 3, W.at[n] / 3], [x1 / 3, W.at[n] / 3], [x1 / 3, W.at[n + 1] / 3], [x0 / 3, W.at[n + 1] / 3]]); } };
      strip(bed, [[-3, 0], [-1.9, 0.34 + lift], [1.9, 0.34 + lift], [3, 0]], "#857567", true);
      for (const s of [-0.838, 0.838]) { strip(b, [[s - 0.07, 0.4], [s - 0.035, 0.56], [s + 0.035, 0.56], [s + 0.07, 0.4]], "#6b4a38"); strip(b, [[s - 0.037, RAIL], [s + 0.037, RAIL]], "#c4c9ce"); }
      if (W.yard) continue;
      const L = W.at[n + 1] - W.at[n], on = m => { const f = (m - W.at[n]) / L; return [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1]), a[0] + f * (c[0] - a[0]), a[1] + f * (c[1] - a[1])]; };
      const sag = m => 6.95 - 0.75 * (1 - (2 * (m / 60 % 1) - 1) ** 2);
      for (let m = W.at[n]; m < W.at[n + 1] - 0.01;) { // wires, in pieces that end at every tenth metre
        const e = Math.min(W.at[n + 1], (Math.floor(m / 10 + 1e-6) + 1) * 10), [i, j] = [on(m), on(e)];
        b.beam([i[0], sag(m), i[1]], [j[0], sag(e), j[1]], 0.011, "#2a2d30"); b.beam([i[0], 5.95, i[1]], [j[0], 5.95, j[1]], 0.012, "#5d3a22");
        if (e % 60 && e < W.at[n + 1]) b.beam([j[0], sag(e), j[1]], [j[0], 5.96, j[1]], 0.006, "#2a2d30");
        m = e;
      }
      for (let m = Math.ceil(W.at[n] / 60) * 60; m < W.at[n + 1]; m += 60) { // a mast on whichever side is free
        const [x, z, sx, sz] = on(m), d = [-1, 1].find(d => R.toRail(x + d * sx * 3.1, z + d * sz * 3.1, w) > 2.6 && !R.onPlatform(x + d * sx * 3.1, z + d * sz * 3.1, 0.3)); if (!d) continue;
        const u = (off, y) => [x + d * sx * off, y, z + d * sz * off], steel = "#8b9299";
        b.beam(u(3.1, 0), u(3.1, 8), 0.11, steel); b.beam(u(3.1, 7.4), u(0, 6.95), 0.035, steel); b.beam(u(3.1, 6.2), u(0, 6.95), 0.03, steel); b.beam(u(3.1, 6.2), u(-0.5, 6.05), 0.02, steel); b.beam(u(2.95, 7.38), u(2.6, 7.33), 0.07, "#7b3b22");
      }
    }
    g.add(b.mesh(M.matt), bed.mesh(M.ballast)); g.position.set(...b.origin);
    return g;
  }

  // trees and walls beside our way, clear of every track and platform
  function buildGreen(n) {
    const a = n * 120, r = rng(n * 7919 + 17), f = frame(a), g = new THREE.Group(), b = bagAt([f.x, f.z], (x, y, m) => spot(m, x, y));
    const clear = (m, off, by) => { const [x, , z] = spot(m, off); return R.toRail(x, z) > by && !R.onPlatform(x, z, 2) && !isWet(x, z); };
    for (const d of [-1, 1]) {
      let off = 8; const open = o => [0, 30, 60, 90, 120].every(m => [0, 4, 8].every(e => clear(a + m, d * (o + e), 6)));
      while (off < 60 && !open(off)) off += 4;
      if (off < 60 && r() < 0.6) { const x = d * (off + 3); run(b, a, a + 120, 10, [[x, 0], [x, 1.7], [x + 0.2, 1.7], [x + 0.2, 0]], pick(r, ["#b9ad98", "#a6a29b", "#c2b59a", "#9aa7a5"])); }
    }
    for (let k = 0; k < 22; k++) { // palms among them
      const off = (r() < 0.5 ? -1 : 1) * (9 + r() * 34), m = a + r() * 120, h = 3.5 + r() * 5; if (!clear(m, off, 6)) continue;
      if (r() < 0.35) { b.beam([off, 0, m], [off + 0.5, h + 3, m + 0.3], 0.13, "#7d6a52"); for (let q = 0; q < 9; q++) { const t = q * 0.7, c = [off + 0.5, h + 3, m + 0.3], e = (k, d) => [c[0] + Math.cos(t) * k, c[1] + d, c[2] + Math.sin(t) * k]; b.quad(c, e(1.4, 0.5), e(2.9, -0.7), e(1.3, 0.15), q % 2 ? "#5c8040" : "#4b7036"); } }
      else { b.box(off - 0.14, off + 0.14, 0, h * 0.6, m - 0.14, m + 0.14, "#6b5642"); for (let q = 0; q < 3; q++) b.solid(new THREE.IcosahedronGeometry(h * (0.28 + r() * 0.12), 1), pick(r, ["#54793c", "#476b35", "#658a45"]), off + (r() - 0.5) * h * 0.4, h * (0.7 + r() * 0.3), m + (r() - 0.5) * h * 0.4); }
    }
    g.add(b.mesh(M.matt)); g.position.set(...b.origin);
    return g;
  }

  function buildStation(s) {
    const g = new THREE.Group(), kept = [], o = s.at, r = rng(s.i * 97 + 5), TOP = 1.5, b = bagAt(o), crowd = bagAt(o), lamps = bagAt(o), names = label(s.i);
    const picture = (w, h, draw, lit) => { const t = canvas(w, h, draw), m = lit ? new THREE.MeshBasicMaterial({ map: t, toneMapped: false }) : new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide }); kept.push(t, m); return m; };
    const nameMat = picture(1024, 400, (c, w, h) => { c.fillStyle = "#f6c715"; c.fillRect(0, 0, w, h); c.strokeStyle = c.fillStyle = "#14110a"; c.lineWidth = 10; c.strokeRect(14, 14, w - 28, h - 28); c.textAlign = "center"; c.textBaseline = "middle"; c.font = "700 108px Mukta, sans-serif"; c.fillText(names[0], w / 2, 88, w - 80); c.fillText(names[1], w / 2, 204, w - 80); c.font = "700 92px Mukta, sans-serif"; c.fillText(names[2].toUpperCase(), w / 2, 318, w - 80); });
    const board = (left, right) => picture(512, 160, (c, w, h) => { // platform numbers, each on the side of its track
      c.fillStyle = "#173f7a"; c.fillRect(0, 0, w, h); c.fillStyle = "#fff"; c.textBaseline = "middle"; c.font = "700 118px Mukta, sans-serif";
      if (left) { c.textAlign = "left"; c.fillText("◂ " + left, 20, h / 2 + 8); } if (right) { c.textAlign = "right"; c.fillText(right + " ▸", w - 20, h / 2 + 8); }
    }, true);
    const mine = stopLabel(s.i);
    for (const P of s.plats) {
      const tf = (x, y, m) => { const q = P.point(m, x); return [q[0] - o[0], y, q[1] - o[1]]; }; b.tf = crowd.tf = lamps.tf = tf;
      // a board at `m` metres; yaw 0 is read by someone looking along the platform, PI by someone looking back
      const ours = mine && (P.l === mine || P.r === mine), end = P.at.at(-1), hang = (mat, w, h, m, off, y, yaw) => { const p = tf(off, y, m), x = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); x.position.set(...p); x.rotation.y = -P.heading(m) + yaw; g.add(x); };
      for (let k = 0; k < P.at.length - 1; k++) {
        const [m, e, w, v] = [P.at[k], P.at[k + 1], P.half[k], P.half[k + 1]]; if (e - m > 35) continue;
        b.quad([-w, TOP, m], [w, TOP, m], [v, TOP, e], [-v, TOP, e], "#b9b2a6");
        for (const [d, track] of [[-1, P.hasL], [1, P.hasR]]) {
          b.quad([d * w, 0, m], [d * w, TOP, m], [d * v, TOP, e], [d * v, 0, e], "#b9b2a6"); if (!track) continue;
          const line = (x0, x1, hex) => b.quad([d * (w - x0), TOP + 0.015, m], [d * (w - x1), TOP + 0.015, m], [d * (v - x1), TOP + 0.015, e], [d * (v - x0), TOP + 0.015, e], hex);
          line(0, 0.35, "#f2f0ea"); if (Math.min(w, v) > 1.4) line(0.75, 1.1, "#e9b51f");
        }
      }
      for (const [m, w] of [[0, P.half[0]], [end, P.half.at(-1)]]) b.quad([-w, 0, m], [w, 0, m], [w, TOP, m], [-w, TOP, m], "#a39c90");
      const roof = m => Math.min(3.3, P.width(m) - 0.5);
      for (let m = 20; m < end - 20; m += 10) { // sheet roof on steel columns
        const w = roof(m), v = roof(m + 10); if (w < 0.9 || v < 0.9) continue;
        b.box(-0.12, 0.12, TOP, 5.6, m - 0.12, m + 0.12, "#5f93bb"); b.beam([0, 4.6, m], [-w, 5.75, m], 0.06, "#5f93bb"); b.beam([0, 4.6, m], [w, 5.75, m], 0.06, "#5f93bb");
        for (const d of [-1, 1]) { b.quad([0, 5.4, m], [d * w, 5.85, m], [d * v, 5.85, m + 10], [0, 5.4, m + 10], "#b7c4cc"); b.quad([d * w, 5.6, m], [d * w, 5.9, m], [d * v, 5.9, m + 10], [d * v, 5.6, m + 10], "#5f93bb"); }
        lamps.box(-0.75, -0.63, 5.12, 5.17, m + 3, m + 4.4, "#fffbe8");
        if (m % 20 === 0 && w > 1.5) { for (const q of [-0.5, 0.5]) b.box(q * 0.5, q * 1.5, TOP + 0.42, TOP + 0.48, m + 4.1, m + 5.9, "#7e8a94"); b.box(-0.04, 0.04, TOP, TOP + 0.95, m + 4.1, m + 5.9, "#7e8a94"); }
      }
      if (P.width(end * 0.3) > 2.6) { const m = end * 0.3; b.box(-1.1, 1.1, TOP, TOP + 2.5, m - 2, m + 2, "#2f6d5b"); b.box(-1.25, 1.25, TOP + 2.5, TOP + 2.75, m - 2.3, m + 2.3, "#e8e2d2"); } // tea stall
      for (let k = ours ? 75 : 14; k--;) { const m = 12 + r() * (end - 24), w = P.width(m) - 1.3, x = (r() * 2 - 1) * w; if (w > 0.3 && Math.abs(x) > Math.min(0.5, w / 2)) person(crowd, x, TOP, m, pick(r, SHIRTS), pick(r, LEGS), r, r() * 6.28); }
      for (const m of [10, end / 2 + 5, end - 10]) for (const yaw of [0, Math.PI]) hang(nameMat, 2.6, 1.02, m + (yaw ? 0.02 : -0.02), 0, 3.9, yaw);
      if (P.l || P.r) { // looking back along the platform the sides swap
        const ahead = board(P.l, P.r), back = board(P.r, P.l);
        for (const m of [end * 0.2, end * 0.4, end * 0.62, end * 0.82]) { hang(ahead, 1.8, 0.56, m - 0.02, 0, 4.35, 0); hang(back, 1.8, 0.56, m + 0.02, 0, 4.35, Math.PI); }
      }
      if (ours) {
        const led = picture(640, 128, (c, w, h) => { c.fillStyle = "#07090a"; c.fillRect(0, 0, w, h); c.fillStyle = "#ffab1a"; c.font = "60px DotGothic16, monospace"; c.textBaseline = "middle"; c.textAlign = "center"; c.fillText(`PF ${mine}  ${sign}`, w / 2, h / 2 + 4, w - 30); }, true), off = P.l === mine ? -1 : 1;
        for (const m of [end * 0.3, end * 0.7]) { const x = off * Math.max(0, P.width(m) - 1.4); hang(led, 2.2, 0.44, m - 0.02, x, 4.9, 0); hang(led, 2.2, 0.44, m + 0.02, x, 4.9, Math.PI); }
      }
    }
    // a foot bridge over each group of platforms
    const big = s.plats.reduce((a, P) => P.at.at(-1) > a.at.at(-1) ? P : a), M0 = big.at.at(-1) * 0.62, h = big.heading(M0), c = big.point(M0, 0), cs = [Math.cos(h), Math.sin(h)];
    const cross = s.plats.flatMap(P => {
      const j = P.mid.reduce((m, q, n) => { const d = Math.abs((q[0] - c[0]) * cs[1] - (q[1] - c[1]) * cs[0]); return d < m[0] ? [d, n] : m; }, [12, -1])[1]; if (j < 0) return [];
      const q = P.mid[j]; return [{ x: (q[0] - c[0]) * cs[0] + (q[1] - c[1]) * cs[1], w: P.half[j] }];
    }).sort((a, e) => a.x - e.x);
    b.tf = (x, y, m) => [c[0] - o[0] + cs[0] * x + cs[1] * m, y, c[1] - o[1] + cs[1] * x - cs[0] * m];
    for (let i = 0, j; i < cross.length; i = j) {
      for (j = i + 1; j < cross.length && cross[j].x - cross[j - 1].x < 60;) j++;
      if (j - i < 2) continue;
      const x0 = cross[i].x - 1.8, x1 = cross[j - 1].x + 1.8;
      b.box(x0, x1, 7.9, 8.15, -2.2, 2.2, "#7d858c"); b.box(x0 - 0.4, x1 + 0.4, 10.6, 10.75, -2.7, 2.7, "#b7c4cc");
      for (const q of [-2.2, 2.2]) { b.box(x0, x1, 8.15, 9.1, q - 0.05, q + 0.05, "#5f93bb"); for (let x = x0; x <= x1; x += 3.4) b.box(x - 0.06, x + 0.06, 9.1, 10.6, q - 0.06, q + 0.06, "#5f93bb"); }
      for (const { x, w } of cross.slice(i, j)) { for (const q of [-1.7, 1.7]) b.box(x - 0.15, x + 0.15, TOP, 8, q - 0.15, q + 0.15, "#8b9299"); if (w > 1.6) for (let k = 0; k < 20; k++) b.box(x - 0.9, x + 0.9, TOP + k * 0.32, TOP + 0.16 + k * 0.32, 2.2 + (19 - k) * 0.42, 2.66 + (19 - k) * 0.42, "#9a948a"); }
    }
    g.add(b.mesh(M.matt), crowd.mesh(M.person), lamps.mesh(M.glow, false));
    g.userData.own = kept; g.position.set(o[0], 0, o[1]);
    return g;
  }

  // ---------- city: buildings, roads, water and green from the map tiles already on this device
  const seen = new Map(), city = [];
  const ROAD = { motorway: 12, trunk: 11, primary: 10, secondary: 8, tertiary: 7, minor: 5, service: 3.5 };
  function buildCity(front) {
    const c = frame(front), o = [c.x, 0, c.z], walls = new Bag(), roofs = new Bag(), flat = new Bag(), water = new Bag(), fresh = [];
    const local = p => { const q = xy(p); return [q[0] - o[0], q[1] - o[2]]; };
    const polygons = f => f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
    const get = layer => { try { return map.querySourceFeatures("openmaptiles", { sourceLayer: layer }); } catch { return []; } };
    const once = (layer, p, size, far) => { const q = local(p), k = `${layer}${p[0].toFixed(5)},${p[1].toFixed(5)},${size}`; if (seen.has(k) || Math.hypot(...q) > far) return false; seen.set(k, 1); fresh.push(k); return true; };
    const lid = (bag, rings, y, hex) => { const v = rings.map(r => r.slice(0, -1).map(p => new THREE.Vector2(...p))); if (v[0].length < 3) return; const all = v.flat(), k = rgb(hex); for (const t of THREE.ShapeUtils.triangulateShape(v[0], v.slice(1))) for (const n of t) { bag.p.push(all[n].x, y, all[n].y); bag.c.push(...k); } };
    for (const f of get("water")) for (const poly of polygons(f)) if (once("w", poly[0][0], poly[0].length, 6000)) {
      const ring = poly[0].map(xy), xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
      wet.push({ ring, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] }); lid(water, poly.map(r => r.map(local)), 0, "#4f7f8f");
    }
    for (const layer of ["landcover", "park"]) for (const f of get(layer)) if (layer === "park" || /grass|wood|wetland/.test(f.properties.class)) for (const poly of polygons(f)) if (once("g", poly[0][0], poly[0].length, 4000)) lid(flat, poly.map(r => r.map(local)), 0, f.properties.class === "wood" ? "#5f7547" : "#748652");
    for (const f of get("transportation")) {
      const w = ROAD[f.properties.class]; if (!w || f.properties.brunnel === "tunnel") continue;
      for (const way of f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : []) if (once("r", way[0], way.length, 1800)) for (let n = 1; n < way.length; n++) {
        const [a, b] = [local(way[n - 1]), local(way[n])], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l * w / 2, nz = (b[0] - a[0]) / l * w / 2;
        if (l > 0.1) flat.quad([a[0] + nx, 0, a[1] + nz], [b[0] + nx, 0, b[1] + nz], [b[0] - nx, 0, b[1] - nz], [a[0] - nx, 0, a[1] - nz], "#6c6e70");
      }
    }
    for (const f of get("building")) for (const poly of polygons(f)) {
      if (!once("b", poly[0][0], poly[0].length, 1500)) continue;
      const rings = poly.map(r => r.map(local)), world = poly[0].map(xy), at = world.flatMap((p, n) => { const q = world[n + 1] ?? p, k = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 8) || 1; return Array.from({ length: k }, (_, j) => [p[0] + (q[0] - p[0]) * j / k, p[1] + (q[1] - p[1]) * j / k]); }); // walls checked every 8 m
      const mid = [world.reduce((s, p) => s + p[0], 0) / world.length, world.reduce((s, p) => s + p[1], 0) / world.length]; at.push(mid);
      if (at.some(([x, z]) => { const n = near(x, z); return R.toRail(x, z) < 5.5 || R.onPlatform(x, z, 1) || n[0] < 60 && n[2] > -27 && n[2] < 9; })) continue; // keep the railway clear
      const r = rng(Math.round(mid[0] * 13 + mid[1] * 7)), given = +f.properties.render_height || 0, h = given > 5 ? given : 6 + Math.floor(r() * r() * 7) * 3.2; // no height in the map: a low-rise guess
      const hex = pick(r, ["#d9cdb4", "#cdbfa6", "#e2dccd", "#c9a98a", "#b9c2c4", "#d6b7a0", "#c8cfc0", "#dcd6c6", "#b7a99a"]);
      for (const ring of rings) for (let n = 1; n < ring.length; n++) { const [a, b] = [ring[n - 1], ring[n]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = Math.max(1, Math.round(l / 3.4)) / 2, v = Math.round(h / 3.2) / 2; walls.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [a[0], h, a[1]], hex, [[0, 0], [u, 0], [u, v], [0, v]]); }
      lid(roofs, rings, h, pick(r, ["#a9a498", "#9c9a94", "#b5a794", "#8899a0"]));
    }
    if (!fresh.length) return;
    const g = new THREE.Group(); g.position.set(...o);
    for (const [bag, mat, order] of [[water, M.water, -8], [flat, M.flat, -7], [walls, M.wall, 0], [roofs, M.matt, 0]]) if (bag.p.length) { const m = bag.mesh(mat, !order); m.receiveShadow = true; m.renderOrder = order; g.add(m); }
    g.userData.keys = fresh; scene.add(g); city.push(g);
  }
  const drop = g => { g.removeFromParent(); g.traverse(x => x.geometry?.dispose()); g.userData.own?.forEach(x => x.dispose()); };

  // ---------- light and sky
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, glow: { value: new THREE.Color() }, t: { value: 0 } },
    vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 d; uniform vec3 top, low, sun, glow; uniform float t;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.); vec3 c = mix(low, top, pow(y, .55)); float s = max(dot(v, sun), 0.);
        c += glow * (pow(s, 900.) * 4. + pow(s, 12.) * .28);
        vec2 p = v.xz / (y + .12) * 1.4 + t; float k = n(p) * .5 + n(p * 2.1) * .27 + n(p * 4.3) * .15 + n(p * 9.) * .08;
        c = mix(c, mix(low, vec3(1.), .55) * (.25 + .75 * length(low)), smoothstep(.5, .78, k) * smoothstep(.02, .2, y) * .75);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -20; sky.frustumCulled = false;
  const sun = new THREE.DirectionalLight("#fff", 3), hemi = new THREE.HemisphereLight("#fff", "#c2b69c", 1), lamp = new THREE.SpotLight("#fff1cf", 0, 260, 0.35, 0.6, 1.2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.001; sun.shadow.normalBias = 0.09; Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 500 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), M.ground); ground.rotation.x = -Math.PI / 2; ground.renderOrder = -10; ground.receiveShadow = true;
  scene.add(sky, sun, sun.target, hemi, lamp, lamp.target, ground); scene.fog = new THREE.Fog("#fff", 350, 2300);
  const toSun = new THREE.Vector3(); let litAt = null;
  function light(hour) {
    if (litAt !== null && Math.abs(hour - litAt) < 0.03) return; litAt = hour;
    const up = Math.sin((hour - 6.3) / 12.2 * Math.PI), day = THREE.MathUtils.smoothstep(up, -0.12, 0.3), warm = THREE.MathUtils.smoothstep(up, -0.25, 0.02) * (1 - THREE.MathUtils.smoothstep(up, 0.1, 0.5)), mix = (a, b, w) => new THREE.Color(a).lerp(new THREE.Color(b), w);
    const az = (hour - 12.4) / 6.1 * Math.PI / 2, el = Math.max(0.1, up) * 1.05; // overhead light stands in for the moon at night
    toSun.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el) + 0.2).normalize();
    const u = sky.material.uniforms, low = mix(mix("#141c2e", "#c6dbe8", day), "#f2a063", warm * 0.8);
    u.top.value = mix(mix("#05080f", "#3f86c9", day), "#5d6f9c", warm * 0.7); u.low.value = low; u.sun.value.copy(toSun); u.glow.value = mix("#000", warm > 0.3 ? "#ffb061" : "#fff3d6", Math.max(day, warm));
    scene.fog.color.copy(low); sun.color = mix("#9fb4e0", warm > 0.2 ? "#ffb26b" : "#fff2dc", Math.max(day, warm)); sun.intensity = 0.35 + 3 * day + warm * 0.8;
    hemi.color = mix(low, "#ffffff", 0.35); hemi.intensity = 1 + 1.15 * day; M.wall.emissiveIntensity = 0.85 * (1 - day); lamp.intensity = 900 * (1 - day);
    renderer.toneMappingExposure = 0.95;
  }

  // sleepers only near the train; further off the ballast is enough
  const MOST = 9000, sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.16, 0.25), new THREE.MeshStandardMaterial({ color: "#a8a39a", roughness: 1 }), MOST);
  sleepers.frustumCulled = false; sleepers.receiveShadow = true; sleepers.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(sleepers);
  let laid = null; const X4 = new THREE.Matrix4();
  function lay(front) {
    if (laid !== null && Math.abs(front - laid) < 25) return; laid = front;
    const o = frame(front - 60), [cx, cz] = [Math.floor(o.x / CELL), Math.floor(o.z / CELL)]; sleepers.position.set(o.x, 0, o.z); let n = 0;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const [w, i] of R.cells.get(`${cx + a},${cz + b}`) ?? []) {
      const { pts, at } = R.ways[w], [p, q] = [pts[i], pts[i + 1]], L = at[i + 1] - at[i], h = Math.atan2(q[0] - p[0], -(q[1] - p[1]));
      for (let k = Math.ceil(at[i] / 0.65); k * 0.65 < at[i + 1] && n < MOST; k++) { const f = (k * 0.65 - at[i]) / L, x = p[0] + f * (q[0] - p[0]) - o.x, z = p[1] + f * (q[1] - p[1]) - o.z; if (x * x + z * z > 48000) continue; X4.makeRotationY(-h); X4.setPosition(x, 0.36, z); sleepers.setMatrixAt(n++, X4); }
    }
    sleepers.count = n; sleepers.instanceMatrix.needsUpdate = true;
  }

  // ---------- trains on the track
  const mine = makeTrain(ac, sign), others = new Map(); scene.add(mine.group);
  const put = (train, way, nose, time) => train.cars.forEach((car, n) => {
    const m = nose - (NOSE + HALF + n * PITCH), a = way.spot(m + 7.3), b = way.spot(m - 7.3), sway = calm ? 0 : 0.006 * Math.sin(time * 2.1 + n * 1.7);
    car.position.set((a[0] + b[0]) / 2, RAIL, (a[2] + b[2]) / 2); car.rotation.set(0, -Math.atan2(a[0] - b[0], -(a[2] - b[2])), sway);
  });

  // ---------- camera
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), v = new THREE.Vector3(), ball = new THREE.Spherical();
  let view = "chase", yaw = 0, tilt = 0, zoom = 1, cut = true, drag = null;
  const down = e => { drag = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); }, up = () => drag = null;
  const move = e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.005; tilt = Math.max(-1.2, Math.min(1.2, tilt - (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; };
  const wheel = e => { e.preventDefault(); zoom = Math.max(0.35, Math.min(3, zoom * Math.exp(e.deltaY / 900))); };
  el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("wheel", wheel, { passive: false });

  const cells = new Map(), greens = new Map(), halls = new Map(), ways = new Map(); let todo = null, seenAt = null, mapAt = null, fresh = false, size = "";
  const loaded = () => fresh = true; map.on("idle", loaded);
  const ride = {
    view(name) { view = name; yaw = tilt = 0; zoom = 1; cut = true; },
    // centre = where the middle of the train is, in metres along the route
    draw(centre, time, hour, traffic, covered) { // covered = pixels at the bottom hidden by the panel
      const front = centre + TRAIN / 2, w = container.clientWidth, h = container.clientHeight, ratio = Math.min(devicePixelRatio, 2);
      const s = [w, h, ratio, covered].join(); if (size !== s) { size = s; renderer.setPixelRatio(ratio); renderer.setSize(w, h); camera.aspect = w / h; camera.fov = w < h ? 66 : 52; camera.setViewOffset(w, h, 0, covered / 2, w, h); }
      // the hidden map moves along so that its tiles keep loading
      if (mapAt === null || Math.abs(front - mapAt) > 250) { mapAt = front; const p = spot(front + 350); map.jumpTo({ center: [ORIGIN[0] + p[0] / KX, ORIGIN[1] - p[2] / KY], zoom: 14.1, pitch: 0, bearing: 0 }); }
      if (fresh) { fresh = false; buildCity(front); for (const g of city.filter(g => Math.hypot(g.position.x - frame(front).x, g.position.z - frame(front).z) > 5200)) { drop(g); g.userData.keys.forEach(k => seen.delete(k)); city.splice(city.indexOf(g), 1); } }
      // one piece of railway a frame, nearest first, so nothing stutters
      const me = frame(front), here = [me.x, me.z], f450 = frame(front + 450), mid = [f450.x, f450.z], far = k => gapTo(k.split(",").map(v => (+v + 0.5) * CELL), mid);
      if (todo === null || gapTo(here, seenAt) > 120) {
        seenAt = here; todo = []; const [x, z] = mid.map(v => Math.floor(v / CELL));
        for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) { const k = `${x + a},${z + b}`; if (R.cells.has(k) && !cells.has(k) && far(k) < 1500) todo.push(k); }
        const close = k => gapTo(k.split(",").map(v => (+v + 0.5) * CELL), here); todo.sort((a, b) => close(b) - close(a));
        for (const [k, g] of cells) if (far(k) > 1900) { drop(g); cells.delete(k); }
      }
      for (let n = cells.size < 12 ? 6 : 1; n-- && todo.length;) { const k = todo.pop(), g = buildCell(k); cells.set(k, g); scene.add(g); }
      const n0 = Math.floor(front / 120), next = [0, -1, 1, -2, 2, -3, 3, 4, 5, 6, 7, 8, 9, 10].map(d => n0 + d).find(n => !greens.has(n) && n * 120 > -360 && n * 120 < len + 240);
      if (next !== undefined && !todo.length) { const g = buildGreen(next); greens.set(next, g); scene.add(g); }
      for (const [n, g] of greens) if (n < n0 - 6 || n > n0 + 12) { drop(g); greens.delete(n); }
      for (const s of stations) { const d = gapTo(s.at, mid); if (!halls.has(s) && d < 1150) { const g = buildStation(s); halls.set(s, g); scene.add(g); break; } if (halls.has(s) && d > 1600) { drop(halls.get(s)); halls.delete(s); } }
      lay(front); light(hour);
      put(mine, own, front, time);
      const taken = [frame(centre)];
      for (const t of traffic) { // the other trains, each on its own way
        if (!ways.has(t.key)) ways.set(t.key, makePath(t.path));
        const way = ways.get(t.key), c = way.frame(t.centre);
        if (taken.some(o => { const x = c.x - o.x, z = c.z - o.z; return Math.hypot(x, z) < TRAIN + 15 && Math.abs(x * o.c + z * o.s) < 2.5; })) continue; // two trains cannot share a place, whatever the estimates say
        taken.push(c); t.shown = true;
        if (!others.has(t.key)) { const o = makeTrain(t.ac, t.sign); others.set(t.key, o); scene.add(o.group); }
        put(others.get(t.key), way, t.centre + TRAIN / 2, time);
      }
      for (const [k, o] of others) if (!traffic.some(t => t.key === k && t.shown)) { o.free(); others.delete(k); }

      const [e, a] = VIEWS[view], E = spot(front + e[0], e[1], e[2]), A = spot(front + a[0], a[1], a[2] + RAIL);
      const nextEye = new THREE.Vector3(...E), nextAim = new THREE.Vector3(...A);
      if (inside.has(view)) { // look around from where you stand
        v.copy(nextAim).sub(nextEye); ball.setFromVector3(v); ball.theta += yaw; ball.phi = Math.max(0.3, Math.min(2.8, ball.phi - tilt)); ball.makeSafe(); nextAim.copy(nextEye).add(v.setFromSpherical(ball));
      } else { v.copy(nextEye).sub(nextAim); ball.setFromVector3(v); ball.theta += yaw; ball.phi = Math.max(0.1, Math.min(1.5, ball.phi + tilt)); ball.radius *= zoom; nextEye.copy(nextAim).add(v.setFromSpherical(ball)); }
      eye.copy(nextEye); aim.copy(nextAim); cut = false;
      if (!calm && inside.has(view)) eye.y += 0.008 * Math.sin(time * 9) + 0.006 * Math.sin(time * 13.7);
      camera.position.copy(eye); camera.lookAt(aim);
      mine.cars[0].children.at(-1).visible = view !== "cab"; M.glass.opacity = view === "window" ? 0.12 : 0.45;
      const f = view === "aerial" ? aim : spot(front + Math.max(-TRAIN, Math.min(20, e[0] * 0.4))), fx = f.x ?? f[0], fz = f.z ?? f[2], reach = view === "aerial" ? 200 : 75;
      if (sun.shadow.camera.right !== reach) { Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach }); sun.shadow.camera.updateProjectionMatrix(); }
      sun.target.position.set(Math.round(fx), 0, Math.round(fz)); sun.position.copy(sun.target.position).addScaledVector(toSun, 260);
      lamp.position.set(...spot(front + 1, 0, 2.4)); lamp.target.position.set(...spot(front + 60, 0, 0.5));
      sky.position.copy(camera.position); sky.material.uniforms.t.value = time * 0.004;
      ground.position.set(Math.round(camera.position.x / 60) * 60, 0, Math.round(camera.position.z / 60) * 60);
      renderer.render(scene, camera);
    },
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, city: city.length, stations: halls.size, others: others.size }),
    end() {
      for (const [t, f] of [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["wheel", wheel]]) el.removeEventListener(t, f);
      map.off("idle", loaded);
      for (const g of [...cells.values(), ...greens.values(), ...halls.values(), ...city]) drop(g);
      mine.free(); for (const o of others.values()) o.free();
      sleepers.dispose(); sleepers.geometry.dispose(); sleepers.material.dispose(); sky.geometry.dispose(); sky.material.dispose(); ground.geometry.dispose(); sun.dispose(); renderer.renderLists.dispose(); el.remove();
    },
  };
  M.ground.map.repeat.set(9000 / 60, 9000 / 60);
  return ride;
}
