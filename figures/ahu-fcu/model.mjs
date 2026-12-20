// Pure models behind the AHU and FCU figures. Imported by the builds and inlined (exports stripped) into the pages.

// ---------------------------------------------------------------- moist air (sea level)
export const PATM = 101325; // Pa
export const psat = (t) => 610.94 * Math.exp((17.625 * t) / (t + 243.04)); // Pa, Magnus over water
export const humidity = (t, rh) => { const pv = rh * psat(t); return (0.622 * pv) / (PATM - pv); }; // kg/kg dry air
export const rhOf = (t, w) => ((w * PATM) / (0.622 + w)) / psat(t);
export const enthalpy = (t, w) => 1.006 * t + w * (2501 + 1.86 * t); // kJ/kg dry air

// ---------------------------------------------------------------- AHU for a cleanroom
// Outdoor air mixes with return air; the cooling coil takes the mix to a 10 °C dew point,
// the reheat coil warms it to the 21 °C supply set point. 10,000 m³/h of supply air.
export const AHU = {
  flow: 10000, // m³/h
  rho: 1.2, // kg/m³
  outdoor: { t: 34, rh: 0.6 }, // hot humid design day
  ret: { t: 22, rh: 0.5 }, // air back from the cleanroom
  coil: 10, // °C, coil leaving air, saturated
  supply: 21, // °C after reheat
  fMin: 0.1,
  fMax: 1,
  fNominal: 0.3,
};
export function ahuState(f) {
  const m = (AHU.flow / 3600) * AHU.rho; // kg/s
  const wo = humidity(AHU.outdoor.t, AHU.outdoor.rh);
  const wr = humidity(AHU.ret.t, AHU.ret.rh);
  const w = f * wo + (1 - f) * wr;
  const h = f * enthalpy(AHU.outdoor.t, wo) + (1 - f) * enthalpy(AHU.ret.t, wr);
  const t = (h - 2501 * w) / (1.006 + 1.86 * w); // mixed dry bulb from the mixed enthalpy
  const wc = Math.min(w, humidity(AHU.coil, 1));
  const coilKw = m * (h - enthalpy(AHU.coil, wc));
  const reheatKw = m * (enthalpy(AHU.supply, wc) - enthalpy(AHU.coil, wc));
  const drain = m * (w - wc) * 3600; // kg/h ≈ L/h of condensate
  return { f, mixT: t, mixRh: rhOf(t, w), coilT: AHU.coil, supplyT: AHU.supply, supplyRh: rhOf(AHU.supply, wc), coilKw, reheatKw, drain };
}

// ---------------------------------------------------------------- FCU in an office
// A chilled-water coil with a fixed UA: more air means more capacity but warmer leaving air.
// ε-NTU with the water side at a constant 7 °C (C_min is the air side).
export const FCU = {
  room: 25, // °C, return air
  water: 7, // °C, chilled water supply
  ua: 0.376, // kW/K, gives 13 °C leaving air at 600 CFM
  cfmMin: 240,
  cfmMax: 600,
  cfmNominal: 600,
  speeds: [["L", 360], ["M", 480], ["H", 600]],
};
export const CFM = 0.000471947; // m³/s per CFM
export function fcuState(cfm) {
  const mcp = cfm * CFM * 1.2 * 1.006; // kW/K
  const eff = 1 - Math.exp(-FCU.ua / mcp);
  const kw = eff * mcp * (FCU.room - FCU.water);
  return { cfm, leaveT: FCU.room - kw / mcp, kw, m3h: cfm * CFM * 3600 };
}
export const speedName = (cfm) => FCU.speeds.reduce((best, s) => (Math.abs(s[1] - cfm) < Math.abs(best[1] - cfm) ? s : best))[0];

// ---------------------------------------------------------------- air paths
// Round the corners of an open polyline with quadratic arcs.
export function rounded(points, radius, per = 6) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const bc = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    const r = Math.min(radius, ab * 0.45, bc * 0.45);
    const p = b.map((v, k) => v + ((a[k] - v) * r) / ab);
    const q = b.map((v, k) => v + ((c[k] - v) * r) / bc);
    for (let s = 0; s <= per; s++) {
      const t = s / per;
      out.push(p.map((v, k) => (1 - t) * (1 - t) * v + 2 * (1 - t) * t * b[k] + t * t * q[k]));
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
// Resample a path at even steps of travel time, where speed(p) is the local speed relative to 1.
export function byTime(path, speed, step = 1, closed = false) {
  const samples = [];
  let carry = 0;
  const n = closed ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const pieces = Math.max(1, Math.ceil(len / 0.5));
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces;
      const p = a.map((v, j) => v + (b[j] - v) * (t0 + 0.5 / pieces));
      const dt = len / pieces / speed(p);
      carry += dt;
      while (carry >= step) {
        carry -= step;
        const t = t0 + (1 / pieces) * (1 - carry / dt);
        samples.push(a.map((v, j) => Math.round((v + (b[j] - v) * t) * 10) / 10));
      }
    }
  }
  return samples;
}

// Does the ray from p toward the viewer (direction V) hit any box [x0,y0,z0,x1,y1,z1]?
export function hidden(p, V, boxes) {
  for (const bx of boxes) {
    let t0 = 1e-3, t1 = 1e9, miss = false;
    for (let k = 0; k < 3; k++) {
      const lo = bx[k], hi = bx[k + 3];
      if (Math.abs(V[k]) < 1e-9) { if (p[k] < lo || p[k] > hi) { miss = true; break; } continue; }
      let a = (lo - p[k]) / V[k], c = (hi - p[k]) / V[k];
      if (a > c) [a, c] = [c, a];
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) { miss = true; break; }
    }
    if (!miss) return true;
  }
  return false;
}
