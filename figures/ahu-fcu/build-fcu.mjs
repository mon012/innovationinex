// Ceiling-concealed FCU with its top cover off: rear return with a slide-out filter, a chilled-water
// coil over a drain pan, two forward-curved blowers on one motor and the front supply spigot.
// Pointer x picks the fan speed (L / M / H).
// node build-fcu.mjs [--light | --embed]
import { k, G, tools, plinth, wispLayer, CSS, writeOut, modelSource } from "./common.mjs";
import * as M from "./model.mjs";

const embed = process.argv.includes("--embed");
const theme = embed || process.argv.includes("--light") ? "light" : "dark";

const WIDTH = 760, HEIGHT = 500;
const Z0 = 8, Z1 = 60, W = 2; // casing bottom and top, wall thickness
const XL = 110, YL = 200;
const PLAN = { x: -50, y: -18, w: 236, d: 252, r: 8 };
const FILTER = { x0: 4, x1: 9 };
const COIL = { x0: 26, x1: 38 };
const BLOWERS = [52, 148];
const BW = 36; // blower housing width along y
const BC = { x: 70, z: 30, r: 17 }; // scroll centre and radius
const OUT = { z0: 34, z1: 54 }; // outlet throat heights
const SPIGOT = { y0: 20, y1: 180, z0: 30, z1: 56, len: 14 };
const STAT = { x: 128, y: 150, w: 28, d: 16, r: 2 };

const P = k.fitProjection(
  [...k.boxCorners(PLAN, -14, 0), [-40, 0, 70], [XL + 70, YL, 40], [0, YL + 10, 110], [XL, 0, 60]],
  WIDTH, HEIGHT, { pad: 22, azimuth: 40 },
);
const T = tools(P);
const { at, S, L, D, box, seg, poly, byDepth, along } = T;

// ---------------------------------------------------------------- casing
function casing() {
  const out = [];
  out.push(`<path class="iso-halo" d="${k.haloOf({ x: -4, y: -4, w: XL + 8, d: YL + 8, r: 3 }, 0, 4, P)}" style="filter:blur(3px)"/>`);
  // anti-vibration feet
  for (const [x, y] of byDepth([[10, 14], [10, 186], [100, 14], [100, 186]], ([x, y]) => [x, y, 0])) {
    out.push(S(k.cylinder(x, y, 4.2, 0, 1.2, P, 22), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 3.2, 1.2, Z0 - 2.4, P, 22), { tone: "lo", crease: "none" }));
    out.push(L(k.knurl(x, y, 3.2, 2, Z0 - 2, 14, P), { tone: "faint" }));
    out.push(S(k.cylinder(x, y, 4.2, Z0 - 1.2, 1.2, P, 22), { tone: "mid" }));
  }
  // base tray, back (x=0) wall left as a frame around the return opening, far end wall
  out.push(S(box(0, 0, Z0, XL, YL, Z0 + W, 0.5, 2, 0.4), { tone: "mid" }));
  out.push(S(box(0, 0, Z0 + W, XL, W, Z1, 0.3, 2), { tone: "mid" })); // far end (y = 0)
  out.push(S(box(0, W, Z0 + W, W, YL - W, Z0 + 8, 0.3, 2), { tone: "mid" })); // rear sill
  out.push(S(box(0, W, Z1 - 6, W, YL - W, Z1, 0.3, 2), { tone: "mid" })); // rear head
  // internal bulkhead between the coil section and the fan section, with two blower mouths
  return out.join("");
}

function filterRack() {
  const out = [];
  // channels top and bottom, then the pleated filter sliding in from the near end
  out.push(S(box(FILTER.x0 - 1, W, Z0 + W, FILTER.x1 + 1, YL - W, Z0 + 5, 0.3, 2), { tone: "lo" }));
  const pleats = [];
  for (let y = W + 3; y < YL + 6; y += 3) pleats.push(k.lineOnTop([FILTER.x0 + 0.4, y], [FILTER.x1 - 0.4, y], Z1 - 6, P));
  out.push(S(box(FILTER.x0, W + 1, Z0 + 5, FILTER.x1, YL + 8, Z1 - 6, 0.4, 2), { tone: "hi", crease: "lo", inner: L(pleats.join(""), { tone: "lo" }) }));
  // pull tab on the slid-out end
  out.push(S(box(FILTER.x0 + 1, YL + 8, 28, FILTER.x1 - 1, YL + 11, 38, 0.6, 2), { tone: "mid" }));
  out.push(S(box(FILTER.x0 - 1, W, Z1 - 7, FILTER.x1 + 1, YL - W, Z1 - 6, 0.3, 2), { tone: "lo" }));
  return out.join("");
}

function coil() {
  const out = [];
  // drain pan with water, sloped towards the near-end drain stub
  out.push(S(box(COIL.x0 - 6, W, Z0 + W, COIL.x1 + 6, YL - W, Z0 + 9, 0.6, 2, 0.4), { tone: "lo" }));
  out.push(`<path class="af-water" d="${poly([[COIL.x0 - 4.5, W + 1.5, Z0 + 7.5], [COIL.x1 + 4.5, W + 1.5, Z0 + 7.5], [COIL.x1 + 4.5, YL - W - 1.5, Z0 + 7.5], [COIL.x0 - 4.5, YL - W - 1.5, Z0 + 7.5]])}"/>`);
  // coil block with fins seen on top, and its end plates
  const fins = [];
  for (let y = W + 4; y < YL - W - 3; y += 1.5) fins.push(k.lineOnTop([COIL.x0 + 0.4, y], [COIL.x1 - 0.4, y], Z1 - 3, P));
  out.push(S(box(COIL.x0, W + 2, Z0 + 11, COIL.x1, YL - W - 2, Z1 - 3, 0.3, 2), { tone: "mid", inner: L(fins.join(""), { tone: "faint" }) }));
  out.push(S(box(COIL.x0 - 0.5, YL - W - 3.5, Z0 + 10, COIL.x1 + 0.5, YL - W - 2, Z1 - 2, 0.3, 2), { tone: "hi", crease: "lo" }));
  // return bends on the tube sheet face
  const bends = [];
  for (const z of [24, 32, 40, 48]) for (const x of [29, 35]) bends.push(k.sideRing([x, YL - W - 2, z], 1.1, "y", P, 14));
  out.push(L(bends.join(""), { tone: "mid" }));
  return out.join("");
}

// ---------------------------------------------------------------- blowers and motor
const AX = [0, 1, 0];
const wheelD = (yc, face, spin) => {
  let d = "";
  for (let i = 0; i < 18; i++) {
    const a = spin + (i * 2 * Math.PI) / 18;
    const p = (r, da) => [BC.x + Math.cos(a + da) * r, face, BC.z + Math.sin(a + da) * r];
    d += k.pathOf([p(6.5, 0), p(10.6, 0.32)].map(at));
  }
  return d;
};
function blower(yc, index) {
  const out = [];
  const y0 = yc - BW / 2, y1 = yc + BW / 2;
  const F = along([BC.x, y0, BC.z], AX);
  // outlet throat: a rectangular duct from the scroll to the front panel
  out.push(S(box(BC.x - 2, y0 + 2, OUT.z0, XL - W, y1 - 2, OUT.z1, 0.3, 2), { tone: "mid" }));
  // scroll housing, its side plates and the inlet rings with the wheel behind them
  out.push(S(G.disc(0, BW, BC.r, F, P), { tone: "hi", crease: "lo" }));
  out.push(S(G.ringBand(BW, BW + 1.2, 10.6, 12.6, F, P), { tone: "mid" }));
  out.push(`<path class="af-hole" d="${k.pathOf(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return at([BC.x + Math.cos(a) * 10.6, y1 + 1.2, BC.z + Math.sin(a) * 10.6]); }), true)}"/>`);
  out.push(`<path class="iso-line" data-tone="mid" data-part="wheel${index}" d="${wheelD(yc, y1 + 1.2, index)}"/>`);
  out.push(L(G.circleOf(along([BC.x, y1 + 1.2, BC.z], AX), 0, 3, P) + G.circleOf(along([BC.x, y1 + 1.2, BC.z], AX), 0, 6.5, P), { tone: "lo" }));
  out.push(D([at([BC.x, y1 + 1.2, BC.z])], { size: 0.6, tone: "hi" }));
  // mounting feet of the housing
  out.push(S(box(BC.x - 12, y0 + 4, Z0 + W, BC.x + 12, y0 + 8, BC.z - BC.r + 2, 0.3, 2), { tone: "lo" }));
  out.push(S(box(BC.x - 12, y1 - 8, Z0 + W, BC.x + 12, y1 - 4, BC.z - BC.r + 2, 0.3, 2), { tone: "lo" }));
  return out.join("");
}
function motor() {
  const out = [];
  const F = along([BC.x, 0, BC.z], AX);
  // shaft between the wheels, motor body with cooling fins, cradle and terminal box
  out.push(S(G.solidOf([[BLOWERS[0] + BW / 2 + 1, 1.2], [BLOWERS[1] - BW / 2 - 1, 1.2]], F, P), { tone: "mid", crease: "none" }));
  out.push(S(box(BC.x - 9, 92, Z0 + W, BC.x + 9, 108, BC.z - 7, 0.4, 2, 0.3), { tone: "lo" }));
  out.push(S(G.solidOf([[86, 2.2], [88, 2.2], [88, 8.5, 1], [112, 8.5, 1], [113, 7.2], [114, 3]], F, P), { tone: "mid" }));
  out.push(k.fadedSvg(G.ribsOf(F, 90, 110, 8.5, 20, P, { fade: [0.05, 0.4] }), { tone: "faint" }));
  out.push(S(box(BC.x - 4, 96, BC.z + 7.6, BC.x + 4, 104, BC.z + 12, 0.5, 2, 0.3), { tone: "mid" }));
  out.push(D([at([BC.x, 100, BC.z + 12])], { size: 0.5, tone: "hi" }));
  return out.join("");
}

// ---------------------------------------------------------------- front, near end, pipework
function front() {
  const out = [];
  // front panel (x = XL) with the supply opening, then the spigot and its flange
  const hole = `<path class="af-hole" d="${poly([[XL, SPIGOT.y0, SPIGOT.z0], [XL, SPIGOT.y1, SPIGOT.z0], [XL, SPIGOT.y1, SPIGOT.z1], [XL, SPIGOT.y0, SPIGOT.z1]])}"/>`;
  out.push(S(box(XL - W, 0, Z0 + W, XL, YL, Z1, 0.3, 2), { tone: "mid", inner: hole }));
  const y0 = SPIGOT.y0, y1 = SPIGOT.y1, z0 = SPIGOT.z0, z1 = SPIGOT.z1, x1 = XL + SPIGOT.len;
  out.push(S(box(XL, y0 - 1, z0 - 1, x1, y0, z1 + 1, 0.2, 2), { tone: "mid" }));
  out.push(S(box(XL, y0, z0 - 1, x1, y1, z0, 0.2, 2), { tone: "lo" }));
  out.push(S(box(XL, y0, z1, x1, y1, z1 + 1, 0.2, 2), { tone: "mid" }));
  out.push(S(box(XL, y1, z0 - 1, x1, y1 + 1, z1 + 1, 0.2, 2), { tone: "mid" }));
  const flange = [[x1, y0 - 3, z0 - 3], [x1, y1 + 3, z0 - 3], [x1, y1 + 3, z1 + 3], [x1, y0 - 3, z1 + 3]];
  out.push(`<path class="iso-line" data-tone="mid" d="${poly(flange)}"/>`);
  out.push(D([[x1, y0 - 1.5, z0 - 1.5], [x1, y1 + 1.5, z0 - 1.5], [x1, y1 + 1.5, z1 + 1.5], [x1, y0 - 1.5, z1 + 1.5], [x1, 100, z1 + 1.5]].map(at), { size: 0.45 }));
  return out.join("");
}
function nearEnd() {
  const out = [];
  // near end panel (y = YL) with the coil connections, a filter slot and the drain stub
  const slot = `<path class="af-hole" d="${poly([[FILTER.x0 - 0.5, YL, Z0 + 5], [FILTER.x1 + 0.5, YL, Z0 + 5], [FILTER.x1 + 0.5, YL, Z1 - 6], [FILTER.x0 - 0.5, YL, Z1 - 6]])}"/>`;
  const label = `<path class="iso-line" data-tone="faint" d="${poly([[60, YL, 22], [92, YL, 22], [92, YL, 14], [60, YL, 14]])}"/>`;
  out.push(S(box(0, YL - W, Z0 + W, XL - W, YL, Z1, 0.3, 2), { tone: "mid", inner: slot + label }));
  out.push(L([18.5, 20.5].map((z) => seg([63, YL, z], [z === 18.5 ? 86 : 80, YL, z])).join(""), { tone: "lo", free: true }));
  // hanger brackets at the four corners, with their slots
  for (const [x, y] of [[-6, 0], [-6, YL - 10], [XL, 0], [XL, YL - 10]]) {
    out.push(S(box(x, y, Z1 - 4, x + 6, y + 10, Z1, 0.3, 2), { tone: "lo", inner: `<path class="af-hole" d="${poly([[x + 2, y + 3, Z1], [x + 4, y + 3, Z1], [x + 4, y + 7, Z1], [x + 2, y + 7, Z1]])}"/>` }));
  }
  // chilled water: supply low, return high, each with a union; a two-way valve on the return
  for (const [i, z] of [[0, 24], [1, 46]].map(([i, z]) => [i, z])) {
    const F = along([32, YL, z], [0, 1, 0]);
    out.push(S(G.solidOf([[0, 2.2], [26, 2.2]], F, P), { tone: "mid" }));
    out.push(S(G.disc(5, 8, 3.4, F, P), { tone: "mid" }));
    out.push(L(G.ribsOf(F, 5.2, 7.8, 3.4, 8, P), { tone: "faint" }));
    out.push(S(G.sphereOf([32, YL + 26, z], 2.6, P), { tone: "mid" }));
    out.push(S(k.cylinder(32, YL + 26, 2.2, z, 70 - z, P, 18), { tone: "mid", crease: "none" }));
    if (i === 1) {
      out.push(S(box(28.6, YL + 12, z - 3.4, 35.4, YL + 19, z + 3.4, 0.8, 3, 0.4), { tone: "mid" }));
      out.push(S(k.cylinder(32, YL + 15.5, 1, z + 3.4, 3, P, 12), { tone: "mid" }));
      out.push(S(box(28.5, YL + 11.5, z + 6.4, 35.5, YL + 19.5, z + 12, 0.8, 3, 0.4), { tone: "hi", crease: "lo" }));
      out.push(D([at([32, YL + 19.5, z + 9])], { size: 0.5, tone: "hi" }));
    }
    out.push(S(k.cylinder(32, YL + 26, 3.2, 68, 2, P, 20), { tone: "mid" }));
  }
  // condensate drain: stub out of the pan, elbow, trap down to a floor drain
  const Fd = along([20, YL, Z0 + 5], [0, 1, 0]);
  out.push(S(G.solidOf([[0, 1.5], [12, 1.5]], Fd, P), { tone: "mid" }));
  out.push(S(G.sphereOf([20, YL + 12, Z0 + 5], 1.9, P), { tone: "mid" }));
  out.push(S(k.cylinder(20, YL + 12, 1.5, 0, Z0 + 5, P, 16), { tone: "mid", crease: "none" }));
  out.push(L(k.ring(20, YL + 12, 3.2, 0, P, 18), { tone: "mid" }));
  return out.join("");
}

// thermostat on the bench: display and three speed keys
function thermostat() {
  const out = [];
  out.push(`<path class="iso-halo" d="${k.haloOf(STAT, 0, 3, P)}" style="filter:blur(3px)"/>`);
  out.push(S(k.slabOf(STAT, 0, 6, P, 4, 0.6), { tone: "mid", inner: L(k.sideSeam(STAT, 2, P, 4), { tone: "faint" }) }));
  const m = k.topMatrix([STAT.x + 3, STAT.y + 3], 6, P, "x");
  out.push(`<g transform="${m}"><rect class="af-screen" x="0" y="0" width="14" height="10" rx="0.6"/><text class="af-digits" data-part="speed" x="7" y="7.6" font-size="7" text-anchor="middle">H</text></g>`);
  for (const [i] of M.FCU.speeds.entries()) {
    out.push(S(k.cylinder(STAT.x + 21.5, STAT.y + 3.4 + i * 4.6, 1.5, 6, 0.8, P, 16), { tone: "hi", crease: "lo" }));
    out.push(`<circle class="af-led" data-part="led${i}" data-on="${i === 2 ? "1" : "0"}" cx="${at([STAT.x + 25.4, STAT.y + 3.4 + i * 4.6, 6])[0].toFixed(1)}" cy="${at([STAT.x + 25.4, STAT.y + 3.4 + i * 4.6, 6])[1].toFixed(1)}" r="0.7"/>`);
  }
  return out.join("");
}

// ---------------------------------------------------------------- air paths
const speed = ([x]) => (x > 60 && x < XL ? 1.8 : 1);
const PATHS = [];
let n = 0;
for (const [b, yc] of BLOWERS.entries()) {
  for (const side of [-1, 1]) {
    for (const dy of [8, 22, 36]) for (const z of [18, 30, 44]) {
      const y = Math.max(8, Math.min(YL - 8, yc + side * (BW / 2 + 14 - dy * 0.3) + (b ? 1 : -1) * dy * 0.6 * side));
      const sy = yc + side * (BW / 2 + 4);
      const ey = yc + side * 6 + (n % 3) * 2 - 2;
      const pts = [
        [-60, y, z], [0, y, z], [COIL.x1 + 4, y, z], [56, sy, BC.z + (z - 30) * 0.3], [BC.x, yc + side * 9, BC.z],
        [BC.x + 6, ey, OUT.z0 + 8], [XL + SPIGOT.len, ey + side * 4, 44], [XL + 60, ey + side * 12, 38 - (n % 4) * 3],
      ];
      PATHS.push(M.byTime(M.rounded(pts, 10), speed, 1));
      n++;
    }
  }
}
function occluders() {
  const b = (x0, y0, z0, x1, y1, z1) => [x0, y0, z0, x1, y1, z1];
  const list = [
    b(-60, -30, -20, 200, 250, 0), b(0, 0, Z0, XL, YL, Z0 + W), b(0, 0, Z0, XL, W, Z1), b(0, YL - W, Z0, XL, YL, Z1),
    b(XL - W, 0, Z0, XL, SPIGOT.y0, Z1), b(XL - W, SPIGOT.y1, Z0, XL, YL, Z1), b(XL - W, 0, Z0, XL, YL, SPIGOT.z0), b(XL - W, 0, SPIGOT.z1, XL, YL, Z1),
    b(0, W, Z0, W, YL - W, Z0 + 8), b(0, W, Z1 - 6, W, YL - W, Z1),
    b(86, 91, BC.z - 9, 114, 109, BC.z + 9),
  ];
  for (const yc of BLOWERS) list.push(b(BC.x - BC.r * 0.8, yc - BW / 2, BC.z - BC.r * 0.8, BC.x + BC.r * 0.8, yc + BW / 2, BC.z + BC.r * 0.8), b(BC.x - 2, yc - BW / 2 + 2, OUT.z0, XL - W, yc + BW / 2 - 2, OUT.z1));
  return list;
}

// ---------------------------------------------------------------- assemble
const svg = k.figureSvg({
  width: WIDTH, height: HEIGHT, className: "af-svg",
  label: "A ceiling-concealed fan coil unit with its top cover removed. Room air is drawn in at the back through a pleated filter, cooled by a chilled-water coil over a drain pan, then two forward-curved blowers on one motor push it out of the front supply spigot. A thermostat on the bench selects low, medium or high speed.",
  body: [
    plinth(P, T, PLAN, -10, 0, { plate: { x: 108, y: 206, w: 62, d: 15, r: 1.5 }, text: "FCU · 600 CFM" }, { x: -40, y: 220, w: 140, d: 6, r: 1 }),
    casing(), filterRack(), coil(),
    blower(BLOWERS[0], 0), motor(), blower(BLOWERS[1], 1),
    front(), nearEnd(), thermostat(),
    wispLayer(["mix", "cold"], `<path class="af-drop" data-part="drops" d=""/>`),
  ],
});

const live = `
const P = ${JSON.stringify(P)};
const stage = document.querySelector(".af-stage[data-fig='fcu']");
const svg = stage.querySelector("svg");
const q = (n) => svg.querySelector('[data-part="' + n + '"]');
const readout = stage.closest(".iso-plate").querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const { cosA, sinA, cosE, sinE } = cameraOf(P);
const V = [cosA * cosE, sinA * cosE, sinE];
const BOXES = ${JSON.stringify(occluders())};
const PATHS = ${JSON.stringify(PATHS)};
const BC = ${JSON.stringify(BC)}, BLOWERS = ${JSON.stringify(BLOWERS)}, BW = ${BW};
const els = {}; for (const kind of ["mix", "cold"]) els[kind] = [...Array(8).keys()].map((j) => svg.querySelector('[data-wisp="' + kind + j + '"]'));
const wheels = BLOWERS.map((_, i) => q("wheel" + i));
const dropsEl = q("drops"), speedEl = q("speed"), leds = [0, 1, 2].map((i) => q("led" + i));
const wheelD = (face, spin) => { let d = ""; for (let i = 0; i < 18; i++) { const a = spin + (i * 2 * Math.PI) / 18; const p = (r, da) => iso([BC.x + Math.cos(a + da) * r, face, BC.z + Math.sin(a + da) * r], P); const A = p(6.5, 0), B = p(10.6, 0.32); d += "M" + A[0].toFixed(1) + " " + A[1].toFixed(1) + "L" + B[0].toFixed(1) + " " + B[1].toFixed(1); } return d; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const SPEEDS = ${JSON.stringify(M.FCU.speeds)};

const parcels = [];
const spawn = (p) => { p.path = PATHS[Math.floor(rand() * PATHS.length)]; p.t = 0; };
for (let i = 0; i < 150; i++) { const p = {}; spawn(p); p.t = rand() * p.path.length; parcels.push(p); }
const drops = [];
let dropCarry = 0;

let cfm = ${M.FCU.cfmNominal}, target = cfm, rate = 0, spin = 0, touring = true, clock = 0, frame = 0, last = 0, visible = false, idle = 0, pick = 2;
const TOUR = [[2, 6], [1, 5], [0, 6], [1, 4]];
const TOUR_T = TOUR.reduce((s, [, d]) => s + d, 0);
const tourAt = (t) => { let u = t % TOUR_T; for (const [x, d] of TOUR) { if (u < d) return x; u -= d; } return 2; };

function draw() {
  const out = { mix: Array(SEGS).fill(""), cold: Array(SEGS).fill("") };
  const gap = 2.4 * (cfm / 600);
  for (const p of parcels) {
    const pts = [];
    for (let j = 0; j <= SEGS; j++) pts.push(sampleAt(p.path, p.t - j * gap));
    wisp(pts, out[pts[0][0] > ${COIL.x0 + 6} ? "cold" : "mix"], V, BOXES, P);
  }
  for (const kind in els) els[kind].forEach((el, j) => el.setAttribute("d", out[kind][j]));
  wheels.forEach((el, i) => el.setAttribute("d", wheelD(BLOWERS[i] + BW / 2 + 1.2, spin + i)));
  let dd = "";
  for (const d of drops) { if (hidden(d, V, BOXES)) continue; const a = iso(d, P), b = iso([d[0], d[1], d[2] + 0.9], P); dd += "M" + a[0].toFixed(1) + " " + a[1].toFixed(1) + "L" + b[0].toFixed(1) + " " + b[1].toFixed(1); }
  dropsEl.setAttribute("d", dd);
  const s = fcuState(cfm);
  const name = SPEEDS[pick][0];
  if (speedEl.textContent !== name) speedEl.textContent = name;
  leds.forEach((el, i) => (el.dataset.on = i === pick ? "1" : "0"));
  const text = "ความเร็ว " + name + " · " + Math.round(cfm) + " CFM · ลมกลับ 25°C → ลมออก " + s.leaveT.toFixed(1) + "°C · ทำความเย็น " + s.kw.toFixed(1) + " kW";
  if (readout.textContent !== text) readout.textContent = text;
  stage.setAttribute("aria-valuenow", pick + 1);
  stage.setAttribute("aria-valuetext", "ความเร็ว " + name + ", " + Math.round(cfm) + " ลูกบาศก์ฟุตต่อนาที, ลมออก " + s.leaveT.toFixed(1) + " องศา");
}
function advance(dt) {
  if (touring) { clock += dt; pick = tourAt(clock); }
  target = SPEEDS[pick][1];
  const stiff = 5, drag = 2 * Math.sqrt(stiff) * 1.05; // the PSC motor runs up to its tap speed in about a second
  rate += ((target - cfm) * stiff - rate * drag) * dt; cfm = clamp(cfm + rate * dt, 200, 640);
  const sp = 46 * (cfm / 600);
  for (const p of parcels) { p.t += sp * dt; if (p.t >= p.path.length - 1) spawn(p); }
  spin += dt * 2 * Math.PI * 1.4 * (cfm / 600);
  dropCarry += 1.6 * (fcuState(cfm).kw / 4.1) * dt;
  while (dropCarry >= 1) { dropCarry -= 1; drops.push([${COIL.x0 + 2} + rand() * ${COIL.x1 - COIL.x0 - 4}, 10 + rand() * 180, ${Z0 + 11}]); }
  for (let i = drops.length - 1; i >= 0; i--) { drops[i][2] -= 10 * dt; if (drops[i][2] < ${Z0 + 7.6}) drops.splice(i, 1); }
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60;
  last = now;
  advance(dt); draw();
  frame = visible && !still.matches ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible && !still.matches) { last = 0; frame = requestAnimationFrame(tick); } };
const steer = (next) => {
  touring = false; pick = clamp(next, 0, 2);
  clearTimeout(idle); idle = setTimeout(() => { touring = true; clock = 0; run(); }, 5000);
  if (still.matches) { cfm = SPEEDS[pick][1]; rate = 0; draw(); }
  run();
};
new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
stage.addEventListener("pointermove", (e) => { const r = svg.getBoundingClientRect(); steer(Math.min(2, Math.floor(clamp((e.clientX - r.left) / r.width, 0, 0.999) * 3))); });
stage.addEventListener("keydown", (e) => {
  let to = null;
  if (e.key === "ArrowRight" || e.key === "ArrowUp") to = pick + 1;
  if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = pick - 1;
  if (e.key === "Home") to = 2;
  if (to === null) return;
  e.preventDefault(); steer(to);
});
touring = false; for (let i = 0; i < 120; i++) advance(1 / 60); touring = !still.matches; clock = 0;
draw();
`;

const sH = M.fcuState(600), sL = M.fcuState(360);
const body = `<style>${CSS}.af-water{fill:var(--af-cold);opacity:.35}.af-led{fill:var(--anatomy-lo)}.af-led[data-on="1"]{fill:var(--anatomy-green)}</style>` + k.plateHtml({
  fig: "Fig 2",
  title: "FCU · Fan Coil Unit",
  hint: "เลื่อนเมาส์ซ้าย–ขวา = เลือกความเร็วพัดลม L / M / H",
  readout: `ความเร็ว H · 600 CFM · ลมกลับ 25°C → ลมออก ${sH.leaveT.toFixed(1)}°C · ทำความเย็น ${sH.kw.toFixed(1)} kW`,
  keys: [
    { mark: "blue", label: "อากาศในห้องไหลกลับ (Return Air) 25°C" },
    { mark: "edge", label: "อากาศเย็นหลังคอยล์ ส่งกลับเข้าห้อง" },
    { mark: "raised", label: "ไส้กรอง → คอยล์น้ำเย็น 7°C → พัดลม Sirocco 2 ตัว" },
  ],
  caption: `FCU แบบซ่อนฝ้าขนาด 600 CFM ที่เปิดฝาบนออก: พัดลมแบบใบโค้งหน้า (Sirocco) 2 ตัวบนมอเตอร์ตัวเดียว ดูดอากาศในห้องผ่านไส้กรองด้านหลัง แล้วผ่านคอยล์ที่มีน้ำเย็น 7°C จากชิลเลอร์ไหลอยู่ ความชื้นกลั่นเป็นหยดน้ำลงถาดรองและออกทางท่อน้ำทิ้ง ก่อนเป่าออกทางช่องจ่ายลมด้านหน้า FCU ไม่มีช่องรับอากาศภายนอกและไม่มีไส้กรองละเอียด จึงหมุนเวียนอากาศเดิมในห้อง เลือกความเร็วได้ 3 ระดับ: ความเร็วต่ำ (360 CFM) ลมออกเย็นกว่า (${sL.leaveT.toFixed(1)}°C) เพราะอากาศอยู่ในคอยล์นานขึ้น แต่ทำความเย็นรวมได้น้อยกว่า (${sL.kw.toFixed(1)} เทียบกับ ${sH.kw.toFixed(1)} kW ที่ความเร็วสูง)`,
  body: `<div class="af-stage" data-fig="fcu" tabindex="0" role="slider" aria-label="ความเร็วพัดลม: ใช้ปุ่มลูกศรเลือก L M H" aria-valuemin="1" aria-valuemax="3" aria-valuenow="3">${svg}</div>`,
});

writeOut({ name: "fcu-airflow", theme, embed, title: "FCU airflow", body, live, modelSource: modelSource() });
