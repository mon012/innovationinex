// AHU for a cleanroom, front access panels off: mixing box with two dampers, G4 panel filter,
// F8 bag filter, chilled-water cooling coil with drain pan, reheat coil, steam humidifier,
// plug fan and discharge plenum. Pointer x sets the outdoor-air share.
// node build-ahu.mjs [--light | --embed]
import { k, G, tools, plinth, wispLayer, CSS, writeOut, modelSource } from "./common.mjs";
import * as M from "./model.mjs";

const embed = process.argv.includes("--embed");
const theme = embed || process.argv.includes("--light") ? "light" : "dark";

const WIDTH = 760, HEIGHT = 540;
const X = { mix: 0, pre: 60, bag: 84, coil: 132, re: 166, hum: 184, fan: 206, dis: 264, end: 300 };
const Y0 = 0, Y1 = 100, ZB = 8, ZF = 12, ZT = 108, TOP = 112;
const PLAN = { x: -26, y: -24, w: 352, d: 166, r: 8 };
const OPEN = { ret: { x0: 10, x1: 50, y0: 9, y1: 43 }, fresh: { x0: 10, x1: 50, y0: 57, y1: 91 } };
const COLLAR = 6;
const DUCT = { x0: 270, x1: 294, y0: 24, y1: 76, z1: 150 };
const HOLE = { y: 50, z: 60, r: 21 };
const PIPES = [[141, 90], [151, 90]];

const P = k.fitProjection(
  [...k.boxCorners(PLAN, -14, 0), [0, 0, 165], [300, 100, 196], [300, 0, 196], [0, 100, 150]],
  WIDTH, HEIGHT, { pad: 24, azimuth: 52 },
);
const T = tools(P);
const { at, S, L, D, box, seg, poly, byDepth, along } = T;

// ---------------------------------------------------------------- casing
function casing() {
  const out = [];
  out.push(`<path class="iso-halo" d="${k.haloOf({ x: -2, y: -2, w: 304, d: 104, r: 2 }, 0, 4, P)}" style="filter:blur(3px)"/>`);
  // base channel with lifting lugs
  out.push(S(box(0, Y0, 0, 300, Y1, ZB, 0.6, 2, 0.4), { tone: "lo", inner: L(k.sideSeam({ x: 0, y: 0, w: 300, d: 100, r: 0.6 }, 4, P, 2), { tone: "faint" }) }));
  out.push(D([30, 100, 170, 240, 290].map((x) => at([x, Y1, 4])), { size: 0.45, tone: "mid" }));
  out.push(S(box(0, Y0, ZB, 300, Y1, ZF, 0.4, 2), { tone: "mid" }));
  // back and end panels; section joints on the back panel
  const joints = Object.values(X).slice(1, -1).map((x) => seg([x, 3, ZF], [x, 3, ZT])).join("");
  out.push(S(box(0, Y0, ZF, 300, 3, ZT, 0.3, 2), { tone: "mid", inner: L(joints, { tone: "lo" }) }));
  out.push(S(box(0, Y0, ZF, 3, Y1, ZT, 0.3, 2), { tone: "mid" }));
  // floor seams and a drain gully under the coil
  out.push(L(Object.values(X).slice(1, -1).map((x) => k.lineOnTop([x, 3], [x, 97], ZF, P)).join(""), { tone: "faint" }));
  return out.join("");
}

// ---------------------------------------------------------------- filters
function filters() {
  const out = [];
  // G4 panel filter in its holding frame
  out.push(S(box(68, 3, ZF, 70, 97, ZT, 0.3, 2), { tone: "mid" }));
  const pleats = [];
  for (let y = 7; y < 94; y += 3) pleats.push(seg([74, y, 16], [74, y, 104]));
  out.push(S(box(70, 4, 14, 74, 96, 106, 0.4, 2), { tone: "hi", crease: "lo", inner: L(pleats.join(""), { tone: "lo" }) }));
  out.push(L(k.planOutline({ x: 70.4, y: 4.4, w: 3.2, d: 91.2, r: 0.3 }, 106, P, 2), { tone: "faint" }));
  out.push(D([[74, 8, 102], [74, 92, 102], [74, 8, 18], [74, 92, 18]].map(at), { size: 0.42 }));
  // F8 bag filter: header frame and six pockets
  out.push(S(box(88, 3, ZF, 92, 97, ZT, 0.4, 2, 0.3), { tone: "mid" }));
  const pockets = [];
  for (let i = 0; i < 6; i++) pockets.push({ y0: 5 + i * 15, y1: 5 + i * 15 + 13 });
  for (const p of pockets) {
    const stitches = [16, 40, 64, 88].map((z) => seg([126, p.y0 + 2, z], [126, p.y1 - 2, z])).join("");
    out.push(S(box(92, p.y0, 15, 126, p.y1, 104, 4, 6), { tone: "hi", crease: "lo", inner: L(stitches, { tone: "faint", free: true }) }));
  }
  return out.join("");
}

// ---------------------------------------------------------------- coils
function coil(x0, x1, z0, z1, rows) {
  const out = [];
  const fins = [];
  for (let y = 6; y < 95; y += 1.6) fins.push(seg([x1, y, z0 + 2], [x1, y, z1 - 2]));
  out.push(S(box(x0, 4, z0, x1, 96, z1, 0.3, 2), { tone: "mid", inner: L(fins.join(""), { tone: "faint" }) }));
  // casing channels top and bottom
  out.push(S(box(x0 - 0.6, 3, z1, x1 + 0.6, 97, z1 + 2, 0.3, 2), { tone: "mid" }));
  out.push(S(box(x0 - 0.6, 3, z0 - 2, x1 + 0.6, 97, z0, 0.3, 2), { tone: "mid" }));
  // tube ends and return bends on the front tube sheet
  const tubes = [];
  for (let r = 0; r < rows; r++) for (let z = z0 + 5 + (r % 2) * 3; z < z1 - 3; z += 6) tubes.push(k.sideRing([x0 + 3 + r * ((x1 - x0 - 6) / Math.max(1, rows - 1)), 96, z], 1.1, "y", P, 14));
  out.push(L(tubes.join(""), { tone: "mid" }));
  return out.join("");
}
function coils() {
  const out = [];
  // drain pan with water in it, under the cooling coil
  out.push(S(box(134, 3, ZF, 162, 97, 21, 0.6, 2, 0.4), { tone: "lo" }));
  out.push(`<path class="af-water" d="${poly([[135.5, 4.5, 19.5], [160.5, 4.5, 19.5], [160.5, 95.5, 19.5], [135.5, 95.5, 19.5]])}"/>`);
  out.push(coil(139, 157, 25, 104, 3));
  out.push(coil(171, 177, 27, 100, 1));
  // drain stub out through the front, elbow, down to a floor drain
  const Fd = along([148, 96, 17.5], [0, 1, 0]);
  out.push(S(G.solidOf([[0, 1.5], [12, 1.5]], Fd, P), { tone: "mid" }));
  out.push(S(G.disc(8, 9.6, 2.3, Fd, P), { tone: "mid" }));
  out.push(S(G.sphereOf([148, 108, 17.5], 1.9, P), { tone: "mid" }));
  out.push(S(k.cylinder(148, 108, 1.5, -0.2, 17.5, P, 16), { tone: "mid", crease: "none" }));
  return out.join("");
}

// ---------------------------------------------------------------- humidifier and fan
function humidifier() {
  const out = [];
  const F = along([196, 6, 62], [0, 1, 0]);
  out.push(S(G.solidOf([[0, 2.2], [86, 2.2]], F, P), { tone: "hi", crease: "lo" }));
  out.push(D(Array.from({ length: 14 }, (_, i) => at([198.1, 10 + i * 6, 62.6])), { size: 0.45, tone: "mid" }));
  out.push(S(G.disc(86, 88, 3, F, P), { tone: "mid" }));
  // supply riser to the roof
  out.push(S(k.cylinder(196, 90, 1.6, 64, TOP + 16 - 64, P, 16), { tone: "mid", crease: "none" }));
  out.push(S(G.sphereOf([196, 90, 62], 2.4, P), { tone: "mid" }));
  return out.join("");
}
const FAN = along([0, HOLE.y, HOLE.z], [1, 0, 0]);
const BLADES = 12;
const bladeD = (spin) => {
  let d = "";
  for (let i = 0; i < BLADES; i++) {
    const a = spin + (i * 2 * Math.PI) / BLADES;
    if (G.facingOf(FAN, a, P) < 0.05) continue;
    d += k.pathOf([G.pointOf(FAN, 224, 26.5, a), G.pointOf(FAN, 244.5, 26.5, a + 0.18)].map(at));
  }
  return d;
};
function fan() {
  const out = [];
  // inlet panel with the bellmouth hole
  const r = HOLE.r;
  const ring = [];
  for (let i = 0; i <= 48; i++) { const a = (i / 48) * 2 * Math.PI; ring.push([214, HOLE.y + Math.cos(a) * r, HOLE.z + Math.sin(a) * r]); }
  out.push(S(box(212, 3, ZF, 214, 97, ZT, 0.3, 2), { tone: "mid", inner: `<path class="af-hole" d="${poly(ring)}"/>` }));
  out.push(D([[214, 8, 103], [214, 92, 103], [214, 8, 17], [214, 92, 17]].map(at), { size: 0.42 }));
  // spring isolators and the fan base
  for (const [x, y] of byDepth([[222, 26], [262, 26], [222, 74], [262, 74]], ([x, y]) => [x, y, 0])) {
    out.push(S(k.cylinder(x, y, 3, ZF, 1, P, 18), { tone: "lo" }));
    out.push(L(k.knurl(x, y, 1.9, ZF + 1, ZF + 5, 10, P), { tone: "mid" }));
    out.push(S(k.cylinder(x, y, 3, ZF + 5, 1, P, 18), { tone: "lo" }));
  }
  out.push(S(box(218, 22, ZF + 6, 266, 78, ZF + 10, 0.4, 2, 0.3), { tone: "mid" }));
  // bellmouth, wheel shroud, blades, back plate
  out.push(S(G.solidOf([[214, 21], [217, 19.5, 1], [222, 17.5, 1], [224, 17.4]], FAN, P), { tone: "hi", crease: "lo" }));
  out.push(S(G.ringBand(223, 225, 17.4, 27.5, FAN, P), { tone: "hi", crease: "lo" }));
  out.push(`<path class="iso-line" data-tone="mid" data-part="blades" data-free="start" d="${bladeD(0)}"/>`);
  out.push(S(G.disc(244.5, 246.5, 28, FAN, P), { tone: "hi", crease: "lo" }));
  out.push(L(G.circleOf(FAN, 246.5, 6, P), { tone: "lo" }));
  // motor on its pedestal behind the wheel
  out.push(S(box(248, 41, ZF + 10, 264, 59, 49, 0.5, 2, 0.4), { tone: "mid" }));
  out.push(S(G.solidOf([[246.5, 3.2], [249, 3.2], [249, 11, 1], [262, 11, 1], [264, 9.5]], FAN, P), { tone: "mid" }));
  out.push(k.fadedSvg(G.ribsOf(FAN, 251, 261, 11, 18, P, { fade: [0.05, 0.4] }), { tone: "faint" }));
  out.push(S(box(254, 59, 52, 260, 62, 58, 0.4, 2), { tone: "mid" })); // terminal box
  out.push(D([at([257, 62, 55])], { size: 0.45, tone: "hi" }));
  return out.join("");
}

// ---------------------------------------------------------------- top, front frame, end panel
const bladeQuad = (xc, y0, y1, theta) => {
  const c = Math.cos(theta) * 3.9, s = Math.sin(theta) * 3.9, z = TOP + COLLAR - 2;
  return poly([[xc - c, y0, z - s], [xc + c, y0, z + s], [xc + c, y1, z + s], [xc - c, y1, z - s]]);
};
const DAMPER_X = [14, 22, 30, 38, 46];
const thetaOf = (open) => (6 + 80 * open) * (Math.PI / 180);
function top() {
  const out = [];
  const seams = Object.values(X).slice(1, -1).map((x) => k.lineOnTop([x, 0], [x, 100], TOP, P)).join("");
  const holes = Object.values(OPEN).map((o) => `<path class="af-hole" d="${poly([[o.x0, o.y0, TOP], [o.x1, o.y0, TOP], [o.x1, o.y1, TOP], [o.x0, o.y1, TOP]])}"/>`).join("");
  out.push(S(box(0, Y0, ZT, 300, Y1, TOP, 0.4, 2, 0.3), { tone: "mid", inner: L(seams, { tone: "faint" }) + holes }));
  // damper collars with blades
  for (const [name, o] of Object.entries(OPEN)) {
    const t = 1.6, z0 = TOP, z1 = TOP + COLLAR;
    out.push(S(box(o.x0 - t, o.y0 - t, z0, o.x1 + t, o.y0, z1, 0.2, 2), { tone: "mid" }));
    out.push(S(box(o.x0 - t, o.y0, z0, o.x0, o.y1, z1, 0.2, 2), { tone: "mid" }));
    const open = name === "fresh" ? M.AHU.fNominal : 1 - M.AHU.fNominal;
    DAMPER_X.forEach((xc, i) => out.push(`<path class="af-blade" data-part="${name}${i}" d="${bladeQuad(xc, o.y0 + 0.4, o.y1 - 0.4, thetaOf(open))}"/>`));
    out.push(S(box(o.x1, o.y0, z0, o.x1 + t, o.y1, z1, 0.2, 2), { tone: "mid" }));
    out.push(S(box(o.x0 - t, o.y1, z0, o.x1 + t, o.y1 + t, z1, 0.2, 2), { tone: "mid" }));
    // actuator beside the collar, with its shaft into the blade linkage
    out.push(S(box(o.x1 + 3, o.y0 + 10, TOP, o.x1 + 10, o.y0 + 22, TOP + 5, 0.6, 2, 0.4), { tone: "mid" }));
    out.push(D([at([o.x1 + 6.5, o.y0 + 13, TOP + 5])], { size: 0.5, tone: "hi" }));
    out.push(S(box(o.x1 + t, o.y0 + 15.4, TOP + 2.2, o.x1 + 3, o.y0 + 16.6, TOP + 3, 0.2, 2), { tone: "lo" }));
  }
  // chilled-water riser pair with a two-way valve on the return
  for (const [i, [x, y]] of PIPES.entries()) {
    out.push(S(k.cylinder(x, y, 3.8, TOP, 1.2, P, 22), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 2.6, TOP + 1.2, 26, P, 20), { tone: "mid", crease: "none" }));
    out.push(S(k.cylinder(x, y, 3.6, TOP + 27.2, 1.2, P, 22), { tone: "mid" }));
    if (i === 1) {
      out.push(S(box(x - 3.4, y - 3.4, TOP + 9, x + 3.4, y + 3.4, TOP + 15, 0.8, 3, 0.4), { tone: "mid" }));
      out.push(S(k.cylinder(x, y, 1, TOP + 15, 2.5, P, 12), { tone: "mid" }));
      out.push(S(box(x - 3, y - 4, TOP + 17.5, x + 3, y + 4, TOP + 23, 0.8, 3, 0.4), { tone: "hi", crease: "lo" }));
    }
  }
  // humidifier steam riser cap
  out.push(S(k.cylinder(196, 90, 2.8, TOP, 1.2, P, 18), { tone: "lo" }));
  out.push(S(k.cylinder(196, 90, 2.6, TOP + 16, 1.2, P, 18), { tone: "mid" }));
  // supply duct with flange
  out.push(S(box(DUCT.x0 - 2, DUCT.y0 - 2, TOP, DUCT.x1 + 2, DUCT.y1 + 2, TOP + 3, 0.4, 2), { tone: "lo" }));
  const ribs = [124, 136].map((z) => k.sideSeam({ x: DUCT.x0, y: DUCT.y0, w: DUCT.x1 - DUCT.x0, d: DUCT.y1 - DUCT.y0, r: 0.4 }, z, P, 2)).join("");
  out.push(S(box(DUCT.x0, DUCT.y0, TOP + 3, DUCT.x1, DUCT.y1, DUCT.z1, 0.4, 2, 0.3), { tone: "mid", inner: L(ribs, { tone: "faint" }) }));
  const mouth = `<path class="af-hole" d="${poly([[DUCT.x0 + 1, DUCT.y0 + 1, DUCT.z1], [DUCT.x1 - 1, DUCT.y0 + 1, DUCT.z1], [DUCT.x1 - 1, DUCT.y1 - 1, DUCT.z1], [DUCT.x0 + 1, DUCT.y1 - 1, DUCT.z1]])}"/>`;
  out.push(S(box(DUCT.x0 - 2, DUCT.y0 - 2, DUCT.z1 - 3, DUCT.x1 + 2, DUCT.y1 + 2, DUCT.z1, 0.4, 2), { tone: "mid", inner: mouth }));
  out.push(D(k.corners({ x: DUCT.x0 - 2, y: DUCT.y0 - 2, w: DUCT.x1 - DUCT.x0 + 4, d: DUCT.y1 - DUCT.y0 + 4 }, 1.2).map(([x, y]) => at([x, y, DUCT.z1])), { size: 0.42 }));
  return out.join("");
}
const POSTS = [X.mix, X.pre, X.coil, X.fan, X.dis];
function front() {
  const out = [];
  out.push(S(box(0, 97, ZB, 300, Y1, ZF + 4, 0.3, 2), { tone: "mid" }));
  out.push(S(box(0, 97, ZT - 5, 300, Y1, ZT, 0.3, 2), { tone: "mid" }));
  for (const x of POSTS) {
    const x0 = Math.max(0, x - 1.5), x1 = Math.min(300, x + 1.5);
    out.push(S(box(x0, 97, ZF + 4, x1, Y1, ZT - 5, 0.3, 2), { tone: "mid" }));
    out.push(D([at([(x0 + x1) / 2, Y1, ZF + 9]), at([(x0 + x1) / 2, Y1, ZT - 9])], { size: 0.42 }));
  }
  // drain pipe crosses the kick rail: draw the stub again in front of it
  const Fd = along([148, 96, 17.5], [0, 1, 0]);
  out.push(S(G.solidOf([[3.6, 1.5], [12, 1.5]], Fd, P), { tone: "mid" }));
  out.push(S(G.disc(8, 9.6, 2.3, Fd, P), { tone: "mid" }));
  out.push(S(G.sphereOf([148, 108, 17.5], 1.9, P), { tone: "mid" }));
  out.push(S(k.cylinder(148, 108, 1.5, -0.2, 17.5, P, 16), { tone: "mid", crease: "none" }));
  return out.join("");
}
function endPanel() {
  const out = [];
  const door = [[300, 8, 100], [300, 92, 100], [300, 92, 20], [300, 8, 20]];
  const doorLine = `<path class="iso-line" data-tone="faint" d="${poly(door)}"/>`;
  out.push(S(box(297, Y0, ZF, 300, Y1, ZT, 0.3, 2), { tone: "mid", inner: doorLine }));
  for (const z of [34, 86]) out.push(S(box(300, 84, z, 301.2, 88, z + 8, 0.4, 2), { tone: "mid" }));
  out.push(D([[300, 8, 92], [300, 8, 28]].map(at), { size: 0.45 }));
  // DDC controller with the supply-air display
  out.push(S(box(300, 22, 56, 303, 52, 80, 0.6, 2, 0.4), { tone: "mid" }));
  const m = k.sideMatrix([303, 50], 77, P, "right");
  out.push(`<g transform="${m}"><rect class="af-screen" x="0" y="0" width="26" height="8" rx="0.5"/><text class="af-digits" data-part="display" x="24.6" y="6.2" font-size="5.6" text-anchor="end">21.0°C</text></g>`);
  out.push(D([at([303, 46, 62]), at([303, 42, 62])], { size: 0.55, tone: "hi" }));
  // nameplate
  out.push(S(box(300, 58, 60, 300.6, 78, 70, 0.3, 2), { tone: "lo" }));
  out.push(L([63, 65.5, 68].map((z) => seg([300.6, 61, z], [300.6, 75 - (z === 65.5 ? 4 : 0), z])).join(""), { tone: "lo", free: true }));
  return out.join("");
}

// ---------------------------------------------------------------- air paths
const LANES = [];
for (const y of [18, 38, 62, 82]) for (const z of [32, 54, 76, 96]) LANES.push({ y, z });
const speed = ([x, , z]) => (z > TOP ? 2.2 : x > 212 && x < 224 ? 1.9 : 1);
function pathFor(kind, lane, i) {
  const o = kind === "fresh" ? OPEN.fresh : OPEN.ret;
  const sx = 16 + ((i * 7) % 28);
  const sy = o.y0 + 5 + ((i * 11) % (o.y1 - o.y0 - 10));
  const iy = HOLE.y + (lane.y - HOLE.y) * 0.4, iz = HOLE.z + (lane.z - HOLE.z) * 0.4;
  const oy = Math.max(12, Math.min(88, HOLE.y + (lane.y - HOLE.y) * 1.25)), oz = Math.max(24, Math.min(100, HOLE.z + (lane.z - HOLE.z) * 1.35));
  const dy = DUCT.y0 + 6 + ((lane.y - 18) / 64) * (DUCT.y1 - DUCT.y0 - 12);
  const pts = [
    [sx, sy, 158], [sx, sy, 96], [62, lane.y, lane.z], [200, lane.y, lane.z], [214, iy, iz], [234, iy, iz],
    [238, oy, oz], [276 + ((i * 5) % 14), dy, 90], [276 + ((i * 5) % 14), dy, 196],
  ];
  return M.byTime(M.rounded(pts, 14), speed, 1);
}
const PATHS = { fresh: [], mix: [] };
LANES.forEach((lane, i) => { PATHS.fresh.push(pathFor("fresh", lane, i)); PATHS.mix.push(pathFor("mix", lane, i + 3)); });

function occluders() {
  const b = (x0, y0, z0, x1, y1, z1) => [x0, y0, z0, x1, y1, z1];
  const r = HOLE.r * 0.82;
  const list = [
    b(0, 0, ZT, 300, 100, TOP), b(297, 0, 0, 300, 100, ZT), b(0, 97, 0, 300, 100, ZF + 4), b(0, 97, ZT - 5, 300, 100, ZT),
    // filter media, bags and coils are left out: the air is drawn passing through them
    b(134, 3, ZF, 162, 97, 21),
    b(212, 3, ZF, 214, 97, HOLE.z - r), b(212, 3, HOLE.z + r, 214, 97, ZT), b(212, 3, ZF, 214, HOLE.y - r, ZT), b(212, HOLE.y + r, ZF, 214, 97, ZT),
    b(244.5, HOLE.y - 20, HOLE.z - 20, 246.5, HOLE.y + 20, HOLE.z + 20), b(246.5, 39, ZF, 264, 61, 71),
    b(DUCT.x0, DUCT.y0, TOP, DUCT.x1, DUCT.y1, DUCT.z1), b(-30, -30, -20, 330, 150, 0),
  ];
  for (const x of POSTS) list.push(b(x - 1.5, 97, 0, x + 1.5, 100, ZT));
  return list;
}

// ---------------------------------------------------------------- assemble
const svg = k.figureSvg({
  width: WIDTH, height: HEIGHT, className: "af-svg",
  label: "AHU with its front access panels removed. Return air and outdoor air enter through two dampers on top of the mixing box, pass a G4 panel filter, an F8 bag filter, a chilled-water cooling coil over a drain pan, a reheat coil and a steam humidifier, then a plug fan pushes the air up the supply duct.",
  body: [
    plinth(P, T, PLAN, -10, 0, { plate: { x: 196, y: 116, w: 66, d: 15, r: 1.5 }, text: "AHU · 10,000 m³/h" }, { x: -14, y: 118, w: 196, d: 6, r: 1 }),
    `<path class="iso-halo" d="${k.haloOf({ x: 140, y: 104, w: 16, d: 8, r: 3 }, 0, 1, P)}" style="filter:blur(2px)"/>`,
    L(k.ring(148, 108, 3.4, 0, P, 18), { tone: "mid" }),
    casing(), filters(), coils(), humidifier(), fan(),
    top(), front(), endPanel(),
    wispLayer(["mix", "fresh", "cold"], `<path class="af-drop" data-part="drops" d=""/>`),
  ],
});

const live = `
const P = ${JSON.stringify(P)};
const stage = document.querySelector(".af-stage[data-fig='ahu']");
const svg = stage.querySelector("svg");
const q = (n) => svg.querySelector('[data-part="' + n + '"]');
const readout = stage.closest(".iso-plate").querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const { cosA, sinA, cosE, sinE } = cameraOf(P);
const V = [cosA * cosE, sinA * cosE, sinE];
const BOXES = ${JSON.stringify(occluders())};
const PATHS = ${JSON.stringify(PATHS)};
const OPEN = ${JSON.stringify(OPEN)}, DAMPER_X = ${JSON.stringify(DAMPER_X)}, TOP = ${TOP}, COLLAR = ${COLLAR};
const FAN = ${JSON.stringify(FAN)}, BLADES = ${BLADES};
const els = {}; for (const kind of ["mix", "fresh", "cold"]) els[kind] = [...Array(8).keys()].map((j) => svg.querySelector('[data-wisp="' + kind + j + '"]'));
const blades = { fresh: DAMPER_X.map((_, i) => q("fresh" + i)), ret: DAMPER_X.map((_, i) => q("ret" + i)) };
const bladesEl = q("blades"), dropsEl = q("drops"), displayEl = q("display");
const frameAlong = (o, a) => { const n = Math.hypot(...a); const ax = a.map((v) => v / n); const h = Math.abs(ax[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]; let u = [h[1] * ax[2] - h[2] * ax[1], h[2] * ax[0] - h[0] * ax[2], h[0] * ax[1] - h[1] * ax[0]]; const m = Math.hypot(...u); u = u.map((v) => v / m); const v = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]]; return { o, a: ax, u, v }; };
const pointOf = (F, s, r, ang) => { const c = Math.cos(ang), n = Math.sin(ang); return [0, 1, 2].map((i) => F.o[i] + F.a[i] * s + r * (c * F.u[i] + n * F.v[i])); };
const facing = (F, ang) => { const c = Math.cos(ang), n = Math.sin(ang); return [0, 1, 2].reduce((s, i) => s + (c * F.u[i] + n * F.v[i]) * V[i], 0); };
const path = (pts) => pts.map((p, i) => (i ? "L" : "M") + iso(p, P).map((v) => v.toFixed(1)).join(" ")).join("");
const bladeQuad = (xc, y0, y1, th) => { const c = Math.cos(th) * 3.9, s = Math.sin(th) * 3.9, z = TOP + COLLAR - 2; return path([[xc - c, y0, z - s], [xc + c, y0, z + s], [xc + c, y1, z + s], [xc - c, y1, z - s]]) + "Z"; };
const thetaOf = (open) => (6 + 80 * open) * (Math.PI / 180);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const parcels = [];
const SPEED = 60; // world units per second: about a quarter of the real 2.5 m/s face velocity
function spawn(p, f, fresh) {
  p.kind = fresh ?? (rand() < f ? "fresh" : "mix");
  p.path = PATHS[p.kind][Math.floor(rand() * PATHS[p.kind].length)];
  p.t = 0;
}
for (let i = 0; i < 170; i++) { const p = {}; spawn(p, ${M.AHU.fNominal}); p.t = rand() * p.path.length; parcels.push(p); }
const drops = [];
let dropCarry = 0;

let f = ${M.AHU.fNominal}, target = f, rate = 0, spin = 0, touring = true, clock = 0, frame = 0, last = 0, visible = false, idle = 0;
const TOUR = [[0.3, 8], [0.1, 7], [0.6, 7], [1, 6]];
const TOUR_T = TOUR.reduce((s, [, d]) => s + d, 0);
const tourAt = (t) => { let u = t % TOUR_T; for (const [x, d] of TOUR) { if (u < d) return x; u -= d; } return 0.3; };

function draw() {
  const out = { mix: Array(SEGS).fill(""), fresh: Array(SEGS).fill(""), cold: Array(SEGS).fill("") };
  for (const p of parcels) {
    const pts = [];
    for (let j = 0; j <= SEGS; j++) pts.push(sampleAt(p.path, p.t - j * 2.6));
    // once through the cooling coil the air is cold, whatever it was before
    wisp(pts, out[pts[0][0] > 150 ? "cold" : p.kind], V, BOXES, P);
  }
  for (const kind in els) els[kind].forEach((el, j) => el.setAttribute("d", out[kind][j]));
  DAMPER_X.forEach((xc, i) => {
    blades.fresh[i].setAttribute("d", bladeQuad(xc, OPEN.fresh.y0 + 0.4, OPEN.fresh.y1 - 0.4, thetaOf(f)));
    blades.ret[i].setAttribute("d", bladeQuad(xc, OPEN.ret.y0 + 0.4, OPEN.ret.y1 - 0.4, thetaOf(1 - f)));
  });
  let bd = "";
  for (let i = 0; i < BLADES; i++) { const a = spin + (i * 2 * Math.PI) / BLADES; if (facing(FAN, a) < 0.05) continue; bd += path([pointOf(FAN, 224, 26.5, a), pointOf(FAN, 244.5, 26.5, a + 0.18)]); }
  bladesEl.setAttribute("d", bd);
  let dd = "";
  for (const d of drops) { if (hidden(d, V, BOXES)) continue; const a = iso(d, P), b = iso([d[0], d[1], d[2] + 0.9], P); dd += "M" + a[0].toFixed(1) + " " + a[1].toFixed(1) + "L" + b[0].toFixed(1) + " " + b[1].toFixed(1); }
  dropsEl.setAttribute("d", dd);
  const s = ahuState(f);
  const text = "อากาศนอก " + Math.round(f * 100) + "% · ผสม " + s.mixT.toFixed(1) + "°C · หลังคอยล์ " + s.coilT + "°C · จ่าย " + s.supplyT + "°C " + Math.round(s.supplyRh * 100) + "%RH · คอยล์ " + Math.round(s.coilKw) + " kW";
  if (readout.textContent !== text) readout.textContent = text;
  stage.setAttribute("aria-valuenow", Math.round(f * 100));
  stage.setAttribute("aria-valuetext", "อากาศภายนอก " + Math.round(f * 100) + " เปอร์เซ็นต์, คอยล์เย็น " + Math.round(s.coilKw) + " กิโลวัตต์, น้ำทิ้ง " + Math.round(s.drain) + " ลิตรต่อชั่วโมง");
}
function advance(dt) {
  if (touring) { clock += dt; target = tourAt(clock); }
  const stiff = 4, drag = 2 * Math.sqrt(stiff) * 1.05; // damper actuators: a slow damped spring
  rate += ((target - f) * stiff - rate * drag) * dt; f = clamp(f + rate * dt, ${M.AHU.fMin}, 1);
  for (const p of parcels) { p.t += SPEED * dt; if (p.t >= p.path.length - 1) spawn(p, f); }
  spin += dt * 2 * Math.PI * 1.2;
  dropCarry += (ahuState(f).drain / 10) * dt; // one drawn drop per 10 L/h each second
  while (dropCarry >= 1) { dropCarry -= 1; drops.push([141 + rand() * 14, 8 + rand() * 84, 24.5]); }
  for (let i = drops.length - 1; i >= 0; i--) { drops[i][2] -= 12 * dt; if (drops[i][2] < 19.6) drops.splice(i, 1); }
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60;
  last = now;
  advance(dt); draw();
  frame = visible && !still.matches ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible && !still.matches) { last = 0; frame = requestAnimationFrame(tick); } };
const steer = (next) => {
  touring = false; target = clamp(next, ${M.AHU.fMin}, 1);
  clearTimeout(idle); idle = setTimeout(() => { touring = true; clock = 0; run(); }, 5000);
  if (still.matches) { f = target; rate = 0; draw(); }
  run();
};
new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
stage.addEventListener("pointermove", (e) => { const r = svg.getBoundingClientRect(); steer(${M.AHU.fMin} + clamp(((e.clientX - r.left) / r.width - 0.15) / 0.7, 0, 1) * (1 - ${M.AHU.fMin})); });
stage.addEventListener("keydown", (e) => {
  let to = null;
  if (e.key === "ArrowRight" || e.key === "ArrowUp") to = target + 0.1;
  if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = target - 0.1;
  if (e.key === "Home") to = ${M.AHU.fNominal};
  if (to === null) return;
  e.preventDefault(); steer(Math.round(to * 10) / 10);
});
touring = false; for (let i = 0; i < 120; i++) advance(1 / 60); touring = !still.matches; clock = 0;
draw();
`;

const s0 = M.ahuState(M.AHU.fNominal);
const body = `<style>${CSS}.af-water{fill:var(--af-cold);opacity:.35}</style>` + k.plateHtml({
  fig: "Fig 1",
  title: "AHU · Air Handling Unit",
  hint: "เลื่อนเมาส์ซ้าย–ขวา = ปรับสัดส่วนอากาศภายนอก",
  readout: `อากาศนอก 30% · ผสม ${s0.mixT.toFixed(1)}°C · หลังคอยล์ 10°C · จ่าย 21°C ${Math.round(s0.supplyRh * 100)}%RH · คอยล์ ${Math.round(s0.coilKw)} kW`,
  keys: [
    { mark: "blue", label: "อากาศไหลกลับจากห้อง (Return Air)" },
    { mark: "green", label: "อากาศภายนอก (Fresh Air) 34°C 60%RH" },
    { mark: "edge", label: "อากาศเย็นหลังคอยล์ (Supply Air) ส่งเข้าห้อง" },
    { mark: "raised", label: "ไส้กรอง G4 → F8 → คอยล์เย็น → Reheat → พัดลม" },
  ],
  caption: `AHU ขนาด 10,000 m³/h ที่ถอดฝาด้านหน้าออก: อากาศไหลกลับ (22°C 50%RH) และอากาศภายนอกเข้าทางแดมเปอร์ 2 ชุดบนกล่องผสม ผ่านไส้กรอง G4 และไส้กรองถุง F8 แล้วคอยล์น้ำเย็นทำให้อากาศเย็นลงถึงจุดน้ำค้าง 10°C ไอน้ำส่วนเกินกลั่นเป็นน้ำหยดลงถาดรองน้ำทิ้ง จากนั้น Reheat Coil อุ่นกลับเป็น 21°C ความชื้นจึงเหลือราว 49%RH ก่อนพัดลมแบบ Plug Fan ส่งขึ้นท่อลม ยิ่งเปิดรับอากาศภายนอกมาก ภาระคอยล์และน้ำทิ้งยิ่งสูง: ที่ 30% คอยล์รับ ${Math.round(s0.coilKw)} kW และกลั่นน้ำราว ${Math.round(s0.drain)} ลิตร/ชั่วโมง ส่วนที่ 100% (แบบ MAU) ขึ้นเป็น ${Math.round(M.ahuState(1).coilKw)} kW · ภาพเคลื่อนไหวช้ากว่าความเร็วลมจริงราว 4 เท่า`,
  body: `<div class="af-stage" data-fig="ahu" tabindex="0" role="slider" aria-label="สัดส่วนอากาศภายนอก: ใช้ปุ่มลูกศรปรับทีละ 10%" aria-valuemin="10" aria-valuemax="100" aria-valuenow="30">${svg}</div>`,
});

writeOut({ name: "ahu-airflow", theme, embed, title: "AHU airflow", body, live, modelSource: modelSource() });
