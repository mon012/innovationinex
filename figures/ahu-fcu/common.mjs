// Shared pieces of the AHU and FCU figures: drawing helpers bound to a camera, the bench plinth,
// the live air-parcel runtime and the site embed writer.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "/Users/prarinyak/.claude/skills/anatomy/kit/iso-kit.mjs";
import * as G from "/Users/prarinyak/.claude/skills/anatomy/kit/lathe.mjs";
import { kitScript } from "/Users/prarinyak/.claude/skills/anatomy/scripts/inline-kit.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export { k, G };

export function tools(P) {
  const at = (p) => k.iso(p, P);
  const S = (paths, style) => k.solidSvg(paths, style);
  const L = (d, style) => k.lineSvg(d, style);
  const D = (points, style) => k.dotsSvg(points, style);
  const depth = (p) => k.depthOf(p, P);
  const box = (x0, y0, z0, x1, y1, z1, r = 0.5, steps = 2, bevel = 0) => k.slabOf({ x: x0, y: y0, w: x1 - x0, d: y1 - y0, r }, z0, z1 - z0, P, steps, bevel);
  const seg = (a, b) => k.segment(a, b, P);
  const poly = (pts, closed = true) => k.pathOf(pts.map(at), closed);
  const byDepth = (list, of = (item) => item) => [...list].sort((a, b) => depth(of(a)) - depth(of(b)));
  // a horizontal round part along an axis: profile [[s, r], ...]
  const along = (o, a) => G.frameAlong(o, a);
  return { at, S, L, D, depth, box, seg, poly, byDepth, along };
}

// The bench every figure stands on: feet, a bevelled plinth, corner screws, a ruler and a label plate.
export function plinth(P, T, plan, z0, z1, label, ruler) {
  const { S, L, D, at, byDepth } = T;
  const foot = 4;
  const out = [`<path class="iso-halo" d="${k.haloOf(plan, z0 - foot, z1 - z0 + foot, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(plan, 18), ([x, y]) => [x, y, 0])) {
    out.push(S(k.cylinder(x, y, 6.5, z0 - foot, 1.4, P, 28), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 5, z0 - foot + 1.4, foot - 1.4, P, 28), { tone: "mid" }));
  }
  out.push(S(k.slabOf(plan, z0, z1 - z0, P, 8, 1.4), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(plan, 5), z1, P), { tone: "lo" }));
  const screws = k.corners(plan, 9);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.2, z1, P, 16)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, z1])), { size: 0.5 }));
  if (ruler) {
    const strip = ruler;
    out.push(S(k.slabOf(strip, z1, 0.6, P, 3), { tone: "lo", crease: "none" }));
    const ticks = k.topTicks(strip.x + 2, strip.x + strip.w - 2, 5, 5, strip.y + 0.8, z1 + 0.6, [1.6, 3.4], P);
    out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  }
  if (label) {
    const { plate, text } = label;
    const top = z1 + 0.8;
    out.push(S(k.slabOf(plate, z1, 0.8, P, 4), { tone: "lo" }));
    out.push(L(k.planOutline(k.insetPlan(plate, 1.5), top, P, 4), { tone: "faint" }));
    out.push(k.faceTextSvg(k.topMatrix([plate.x + 4.5, plate.y + 6.6], top, P, "x"), text, { size: 3.2, tone: "mid" }));
    out.push(L([[4.5, plate.w - 14], [4.5, plate.w - 24]].map(([x, len], i) => k.lineOnTop([plate.x + x, plate.y + 9.4 + i * 1.7], [plate.x + x + len, plate.y + 9.4 + i * 1.7], top, P)).join(""), { tone: "lo", free: true }));
    out.push(D([at([plate.x + 2.6, plate.y + 2.6, top]), at([plate.x + plate.w - 2.6, plate.y + 2.6, top])], { size: 0.42 }));
  }
  return out.join("");
}

// Live layer markup: eight fading buckets per air kind, plus extra named parts.
export const wispLayer = (kinds, extra = "") =>
  `<g class="af-live" aria-hidden="true">${kinds.map((kind) => [...Array(8).keys()].map((j) => `<path class="af-air" data-kind="${kind}" data-wisp="${kind}${j}" d=""/>`).join("")).join("")}${extra}</g>`;

export const CSS = `
.af-air{fill:none;stroke-linejoin:round;stroke-linecap:butt}
.af-air[data-kind="mix"]{stroke:var(--anatomy-blue)}.af-air[data-kind="fresh"]{stroke:var(--anatomy-green)}.af-air[data-kind="cold"]{stroke:var(--af-cold)}.af-air[data-kind="warm"]{stroke:var(--af-warm)}
.iso-swatch[data-mark="edge"] path{stroke:var(--af-cold)}.iso-swatch[data-mark="red"] path{stroke:var(--af-warm)}
[data-wisp$="0"]{stroke-width:1.25;opacity:.92;stroke-linecap:round}[data-wisp$="1"]{stroke-width:1.16;opacity:.74}[data-wisp$="2"]{stroke-width:1.07;opacity:.58}[data-wisp$="3"]{stroke-width:.98;opacity:.43}[data-wisp$="4"]{stroke-width:.89;opacity:.30}[data-wisp$="5"]{stroke-width:.8;opacity:.19}[data-wisp$="6"]{stroke-width:.71;opacity:.1}[data-wisp$="7"]{stroke-width:.62;opacity:.035}
.af-hole{fill:var(--af-hole);stroke:var(--anatomy-lo);stroke-width:.4;vector-effect:non-scaling-stroke}
.af-blade{fill:var(--anatomy-face);stroke:var(--anatomy-mid);stroke-width:.5;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.af-drop{fill:none;stroke:var(--af-cold);stroke-width:1.4;stroke-linecap:round}
.af-screen{fill:var(--af-screen);stroke:var(--anatomy-lo);stroke-width:.4;vector-effect:non-scaling-stroke}
.af-digits{fill:var(--af-digit);font-family:var(--anatomy-mono);font-variant-numeric:tabular-nums}
.iso{--af-hole:#070707;--af-mix:#8cc0ff;--af-cold:#7fd8ff;--af-warm:#ffb070;--af-screen:#0a0d0b;--af-digit:#9be7b4}
.iso[data-theme="light"]{--af-hole:#2a2c30;--af-mix:#3a7be8;--af-cold:#1f9fd6;--af-warm:#e0772b;--af-screen:#e3e7e2;--af-digit:#1e3a2a}
.af-stage{outline:none;cursor:ew-resize;touch-action:pan-y}
.af-stage:focus-visible{box-shadow:0 0 0 1px var(--anatomy-mid)}
.iso-caption{display:block;margin-top:4px}
.iso-plate{overflow:hidden}
@media (max-width:560px){.af-stage .iso-svg{width:116%;margin-left:-8%}}
`;

// Runtime shared by both figures: parcels riding resampled paths, drawn as fading wisps,
// culled where a solid stands between them and the viewer.
export const RUNTIME = `
const sampleAt = (path, t) => { const n = path.length; const u = Math.max(0, Math.min(n - 1.001, t)); const i = Math.floor(u), f = u - i; const a = path[i], b = path[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; };
const loopAt = (path, t) => { const n = path.length; const u = ((t % n) + n) % n; const i = Math.floor(u), f = u - i; const a = path[i], b = path[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; };
const SEGS = 8;
function wisp(pts, out, V, BOXES, P) {
  for (let j = 0; j < SEGS; j++) {
    const a = pts[j], b = pts[j + 1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 0.05) continue;
    if (hidden(a, V, BOXES) || hidden(b, V, BOXES)) continue;
    const A = iso(a, P), B = iso(b, P);
    out[j] += "M" + A[0].toFixed(1) + " " + A[1].toFixed(1) + "L" + B[0].toFixed(1) + " " + B[1].toFixed(1);
  }
}
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
`;

export function writeOut({ name, theme, embed, title, body, live, modelSource }) {
  const script = kitScript() + modelSource + RUNTIME + live;
  if (embed) {
    const SITE = join(HERE, "..", "..");
    const hash = createHash("sha256").update(script).digest("hex").slice(0, 10);
    const assets = join(SITE, "public", "assets", "figures");
    mkdirSync(assets, { recursive: true });
    for (const file of readdirSync(assets)) if (new RegExp(`^${name}\\.[0-9a-f]+\\.js$`).test(file)) rmSync(join(assets, file));
    writeFileSync(join(assets, `${name}.${hash}.js`), script);
    const fragment = `<div class="iso af-embed" data-theme="light"><style>${k.ISO_CSS}.af-embed .iso-figure{margin:2.5rem 0 3rem}.af-embed .iso-plate{border-radius:1rem}.af-embed .iso-plate{padding-bottom:92px}.af-embed .iso-plate-corner[data-corner="hint"]{bottom:38px}.af-embed .iso-plate-corner[data-corner="readout"]{left:0;white-space:normal;text-align:right;line-height:1.4}@media (max-width:560px){.af-embed .iso-plate-corner[data-corner="readout"]{font-size:9.5px}.af-embed .iso-plate-corner[data-corner="hint"]{white-space:normal;line-height:1.4}}</style>${body}<script type="module" src="/assets/figures/${name}.${hash}.js"></script></div>`;
    writeFileSync(join(SITE, "src", "components", "figures", `${name}.fragment.html`), fragment);
    console.log("wrote embed fragment and", `${name}.${hash}.js`);
  } else {
    const file = theme === "light" ? `${name}-light.html` : `${name}.html`;
    writeFileSync(join(HERE, file), k.pageHtml({ title, theme, body, script, width: 860 }).replace('<html lang="en">', '<html lang="th">'));
    console.log("wrote", file);
  }
}

export const modelSource = () => readFileSync(join(HERE, "model.mjs"), "utf8").replace(/^export /gm, "");
