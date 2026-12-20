const AZIMUTH = 45;
const ELEVATION = 30;
const SHADES = 4;
const RADIANS = Math.PI / 180;
const UNIT = Math.sqrt(1.6);
function cameraOf({ scale, azimuth = AZIMUTH, elevation = ELEVATION }) {
    const a = azimuth * RADIANS;
    const e = elevation * RADIANS;
    return { sinA: Math.sin(a), cosA: Math.cos(a), sinE: Math.sin(e), cosE: Math.cos(e), k: scale * UNIT };
}
function iso([x, y, z], projection) {
    const { origin } = projection;
    const { sinA, cosA, sinE, cosE, k } = cameraOf(projection);
    return [origin[0] + (x * sinA - y * cosA) * k, origin[1] + ((x * cosA + y * sinA) * sinE - z * cosE) * k];
}
function towardViewer(projection) {
    const { sinA, cosA } = cameraOf(projection);
    return [cosA, sinA];
}
function depthOf([x, y, z], projection) {
    const { sinA, cosA, sinE, cosE } = cameraOf(projection);
    return (x * cosA + y * sinA) * cosE + z * sinE;
}
const tenth = (value) => {
    const text = (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, "");
    return text === "-0" ? "0" : text;
};
function pathOf(points, closed = false) {
    if (!points.length)
        return "";
    return points.map(([x, y], at) => `${at ? "L" : "M"}${tenth(x)} ${tenth(y)}`).join("") + (closed ? "Z" : "");
}
const joinPaths = (paths) => paths.filter(Boolean).join("");
function roundedPlan({ x, y, w, d, r }, steps = 8) {
    const radius = Math.max(0, Math.min(r, w / 2, d / 2));
    const corners = [
        [x + w - radius, y + radius, -90],
        [x + w - radius, y + d - radius, 0],
        [x + radius, y + d - radius, 90],
        [x + radius, y + radius, 180],
    ];
    const out = [];
    for (const [cx, cy, start] of corners) {
        const count = radius > 0 ? steps : 0;
        for (let step = 0; step <= count; step++) {
            const angle = (start + (count ? (90 * step) / count : 45)) * RADIANS;
            out.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
        }
    }
    return out;
}
function signedArea(points) {
    let area = 0;
    for (let index = 0; index < points.length; index++) {
        const [ax, ay] = points[index];
        const [bx, by] = points[(index + 1) % points.length];
        area += ax * by - bx * ay;
    }
    return area / 2;
}
const oriented = (points) => (signedArea(points) < 0 ? [...points].reverse() : points);
function convexHull(points) {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (sorted.length < 3)
        return sorted;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const point of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0)
            lower.pop();
        lower.push(point);
    }
    const upper = [];
    for (let index = sorted.length - 1; index >= 0; index--) {
        const point = sorted[index];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0)
            upper.pop();
        upper.push(point);
    }
    return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
function runsOf(flags, want) {
    const count = flags.length;
    const runs = [];
    const start = flags.findIndex((flag, index) => flag !== flags[(index + count - 1) % count]);
    if (start < 0)
        return flags[0] === want ? [Array.from({ length: count + 1 }, (_, index) => index % count)] : [];
    let run = null;
    for (let step = 0; step < count; step++) {
        const index = (start + step) % count;
        if (flags[index] === want) {
            if (!run)
                run = [index];
            run.push((index + 1) % count);
        }
        else if (run) {
            runs.push(run);
            run = null;
        }
    }
    if (run)
        runs.push(run);
    return runs;
}
function extrude(ring, z, height, projection, options = {}) {
    const convex = options.convex ?? true;
    const count = ring.length;
    const counter = signedArea(ring) > 0;
    const [vx, vy] = towardViewer(projection);
    const { sinA, cosA } = cameraOf(projection);
    const normals = ring.map(([ax, ay], index) => {
        const [bx, by] = ring[(index + 1) % count];
        const dx = bx - ax;
        const dy = by - ay;
        const length = Math.hypot(dx, dy) || 1;
        return (counter ? [dy / length, -dx / length] : [-dy / length, dx / length]);
    });
    const facing = normals.map(([nx, ny]) => nx * vx + ny * vy > 1e-9);
    const top = ring.map(([x, y]) => iso([x, y, z + height], projection));
    const bottom = ring.map(([x, y]) => iso([x, y, z], projection));
    const outline = [];
    const crease = [];
    for (const run of runsOf(facing, false))
        outline.push(pathOf(run.map((index) => top[index])));
    for (const run of runsOf(facing, true)) {
        crease.push(pathOf(run.map((index) => top[index])));
        if (height > 0)
            outline.push(pathOf(run.map((index) => bottom[index])));
    }
    if (height > 0) {
        for (let index = 0; index < count; index++) {
            if (facing[(index + count - 1) % count] !== facing[index])
                outline.push(pathOf([top[index], bottom[index]]));
        }
    }
    let fill;
    if (convex) {
        fill = pathOf(convexHull([...top, ...bottom]), true);
    }
    else {
        const parts = [pathOf(oriented(top), true), pathOf(oriented(bottom), true)];
        for (let index = 0; index < count; index++) {
            if (!facing[index])
                continue;
            const next = (index + 1) % count;
            parts.push(pathOf(oriented([top[index], top[next], bottom[next], bottom[index]]), true));
        }
        fill = parts.join("");
    }
    const buckets = Array.from({ length: SHADES }, () => []);
    if (height > 0) {
        const [lx, ly] = [-sinA, cosA];
        for (let index = 0; index < count; index++) {
            if (!facing[index])
                continue;
            const [nx, ny] = normals[index];
            const lit = (nx * lx + ny * ly + 1) / 2;
            const shade = Math.min(SHADES - 1, Math.max(0, Math.floor(lit * SHADES)));
            const next = (index + 1) % count;
            buckets[shade].push(pathOf(oriented([top[index], top[next], bottom[next], bottom[index]]), true));
        }
    }
    let bevel;
    if (options.bevel && options.bevel > 0) {
        const by = options.bevel;
        const inset = ring.map(([x, y], index) => {
            const [ax, ay] = normals[(index + count - 1) % count];
            const [bx, by2] = normals[index];
            const mx = ax + bx;
            const my = ay + by2;
            const length = Math.hypot(mx, my) || 1;
            return [x - (mx / length) * by, y - (my / length) * by];
        });
        const insetTop = inset.map(([x, y]) => iso([x, y, z + height], projection));
        bevel = runsOf(facing, true)
            .map((run) => pathOf([top[run[0]], ...run.slice(1, -1).map((index) => insetTop[index]), top[run[run.length - 1]]]))
            .join("");
    }
    return {
        fill,
        outline: outline.join(""),
        crease: crease.join(""),
        top: pathOf(oriented(top), true),
        shades: buckets.map((paths) => paths.join("")),
        bevel,
    };
}
const ringOf = (plan, steps = 8) => roundedPlan(plan, steps);
function slabOf(plan, z, height, projection, steps = 8, bevel = 0) {
    return extrude(ringOf(plan, steps), z, height, projection, { convex: true, bevel });
}
function circleRing(cx, cy, radius, steps = 40) {
    return Array.from({ length: steps }, (_, step) => {
        const angle = (step / steps) * Math.PI * 2;
        return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    });
}
function cylinder(cx, cy, radius, z, height, projection, steps = 32, bevel = 0) {
    return extrude(circleRing(cx, cy, radius, steps), z, height, projection, { convex: true, bevel });
}
const insetPlan = ({ x, y, w, d, r }, by) => ({ x: x + by, y: y + by, w: w - by * 2, d: d - by * 2, r: Math.max(0, r - by) });
function onTop(points, z, projection, closed = false) {
    return pathOf(points.map(([x, y]) => iso([x, y, z], projection)), closed);
}
const planOutline = (plan, z, projection, steps = 8) => onTop(ringOf(plan, steps), z, projection, true);
const lineOnTop = (from, to, z, projection) => onTop([from, to], z, projection);
const segment = (from, to, projection) => pathOf([iso(from, projection), iso(to, projection)]);
const rise = (at, from, to, projection) => segment([at[0], at[1], from], [at[0], at[1], to], projection);
const ring = (cx, cy, radius, z, projection, steps = 40) => onTop(circleRing(cx, cy, radius, steps), z, projection, true);
const pointsAt = (points, projection) => points.map((point) => iso(point, projection));
function dotGrid(x, y, columns, rows, gap, z, projection) {
    const dots = [];
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++)
            dots.push(iso([x + column * gap, y + row * gap, z], projection));
    }
    return dots;
}
function corners({ x, y, w, d }, inset = 0) {
    return [
        [x + inset, y + inset],
        [x + w - inset, y + inset],
        [x + inset, y + d - inset],
        [x + w - inset, y + d - inset],
    ];
}
function boxCorners({ x, y, w, d }, z0, z1) {
    const out = [];
    for (const px of [x, x + w])
        for (const py of [y, y + d])
            for (const z of [z0, z1])
                out.push([px, py, z]);
    return out;
}
function knurl(cx, cy, radius, z0, z1, count, projection, inset = 0.4) {
    const [vx, vy] = towardViewer(projection);
    const lines = [];
    for (let index = 0; index < count; index++) {
        const angle = (index / count) * Math.PI * 2;
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        if (nx * vx + ny * vy < 0.15)
            continue;
        lines.push(segment([cx + radius * nx, cy + radius * ny, z0 + inset], [cx + radius * nx, cy + radius * ny, z1 - inset], projection));
    }
    return lines.join("");
}
function sideArc(cx, cy, radius, z, projection, steps = 24) {
    const [vx, vy] = towardViewer(projection);
    const facing = Math.atan2(vy, vx);
    const points = [];
    for (let step = 0; step <= steps; step++) {
        const angle = facing - Math.PI / 2 + (step / steps) * Math.PI;
        points.push(iso([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle), z], projection));
    }
    return pathOf(points);
}
function ringSeam(ring, z, projection) {
    const count = ring.length;
    const counter = signedArea(ring) > 0;
    const [vx, vy] = towardViewer(projection);
    const facing = ring.map(([ax, ay], index) => {
        const [bx, by] = ring[(index + 1) % count];
        const dx = bx - ax;
        const dy = by - ay;
        const [nx, ny] = counter ? [dy, -dx] : [-dy, dx];
        return nx * vx + ny * vy > 1e-9;
    });
    return runsOf(facing, true).map((run) => pathOf(run.map((index) => iso([ring[index][0], ring[index][1], z], projection)))).join("");
}
const sideSeam = (plan, z, projection, steps = 8) => ringSeam(ringOf(plan, steps), z, projection);
function sideRing(center, radius, axis, projection, steps = 20) {
    const [px, py, pz] = center;
    const points = [];
    for (let step = 0; step < steps; step++) {
        const angle = (step / steps) * Math.PI * 2;
        const u = radius * Math.cos(angle);
        const v = radius * Math.sin(angle);
        points.push(iso(axis === "x" ? [px, py + u, pz + v] : [px + u, py, pz + v], projection));
    }
    return pathOf(points, true);
}
function coil(from, to, center, radius, turns, axis, projection, perTurn = 16) {
    const count = Math.max(1, Math.round(turns * perTurn));
    const back = [];
    const front = [];
    let run = [];
    let near = null;
    for (let index = 0; index <= count; index++) {
        const share = index / count;
        const angle = share * turns * Math.PI * 2;
        const u = radius * Math.cos(angle);
        const v = radius * Math.sin(angle);
        const along = from + (to - from) * share;
        const point = axis === "x" ? [along, center[0] + u, center[1] + v] : [center[0] + u, along, center[1] + v];
        const normal = axis === "x" ? [0, Math.cos(angle), Math.sin(angle)] : [Math.cos(angle), 0, Math.sin(angle)];
        const facing = depthOf(normal, projection) > 0;
        const flat = iso(point, projection);
        if (near === null)
            near = facing;
        if (facing !== near) {
            run.push(flat);
            (near ? front : back).push(pathOf(run));
            run = [flat];
            near = facing;
            continue;
        }
        run.push(flat);
    }
    if (run.length > 1)
        (near ? front : back).push(pathOf(run));
    return { back: back.join(""), front: front.join("") };
}
function topTicks(from, to, step, every, edge, z, lengths, projection, axis = "x") {
    const minor = [];
    const major = [];
    const first = Math.ceil(from / step) * step;
    for (let at = first, index = Math.round(first / step); at <= to + 1e-9; at += step, index++) {
        const big = index % every === 0;
        const length = big ? lengths[1] : lengths[0];
        const a = axis === "x" ? [at, edge] : [edge, at];
        const b = axis === "x" ? [at, edge + length] : [edge + length, at];
        (big ? major : minor).push(lineOnTop(a, b, z, projection));
    }
    return { minor: minor.join(""), major: major.join("") };
}
function sideTicks(from, to, step, every, face, top, lengths, projection, axis = "x") {
    const minor = [];
    const major = [];
    const first = Math.ceil(from / step) * step;
    for (let at = first, index = Math.round(first / step); at <= to + 1e-9; at += step, index++) {
        const big = index % every === 0;
        const length = big ? lengths[1] : lengths[0];
        const a = axis === "x" ? [at, face, top] : [face, at, top];
        const b = axis === "x" ? [at, face, top - length] : [face, at, top - length];
        (big ? major : minor).push(segment(a, b, projection));
    }
    return { minor: minor.join(""), major: major.join("") };
}
function radialTicks(cx, cy, radius, count, every, z, lengths, projection, from = 0, span = Math.PI * 2) {
    const minor = [];
    const major = [];
    const closed = Math.abs(span - Math.PI * 2) < 1e-9;
    const steps = closed ? count : count + 1;
    for (let index = 0; index < steps; index++) {
        const angle = from + (index / count) * span;
        const big = index % every === 0;
        const inner = radius - (big ? lengths[1] : lengths[0]);
        const sx = Math.sin(angle);
        const sy = -Math.cos(angle);
        (big ? major : minor).push(lineOnTop([cx + sx * inner, cy + sy * inner], [cx + sx * radius, cy + sy * radius], z, projection));
    }
    return { minor: minor.join(""), major: major.join("") };
}
const haloOf = (plan, z, height, projection) => slabOf(plan, z, height, projection).fill;
function axisVector(projection, [dx, dy, dz]) {
    const origin = iso([0, 0, 0], projection);
    const moved = iso([dx, dy, dz], projection);
    return [moved[0] - origin[0], moved[1] - origin[1]];
}
const fine = (value) => Math.round(value * 100) / 100;
function translateAlong(projection, by) {
    const [x, y] = axisVector(projection, by);
    return `translate(${fine(x)} ${fine(y)})`;
}
const thousandth = (value) => Math.round(value * 1000) / 1000;
function axesAt(at, z, projection) {
    const origin = iso([at[0], at[1], z], projection);
    const along = (point) => {
        const [px, py] = iso(point, projection);
        return [px - origin[0], py - origin[1]];
    };
    return { origin, x: along([at[0] + 1, at[1], z]), y: along([at[0], at[1] + 1, z]), z: along([at[0], at[1], z + 1]) };
}
const matrixOf = (u, v, origin) => `matrix(${thousandth(u[0])} ${thousandth(u[1])} ${thousandth(v[0])} ${thousandth(v[1])} ${thousandth(origin[0])} ${thousandth(origin[1])})`;
function holdStill(element, [dx, dy]) {
    const text = dx || dy ? `translate(${-dx} ${-dy})` : "";
    element.querySelectorAll("[data-hold]").forEach((node) => (text ? node.setAttribute("transform", text) : node.removeAttribute("transform")));
}
function topMatrix(at, z, projection, along = "x") {
    const { origin, x, y } = axesAt(at, z, projection);
    return along === "x" ? matrixOf(x, y, origin) : matrixOf([-y[0], -y[1]], x, origin);
}
function sideMatrix(at, z, projection, face) {
    const { origin, x, y, z: up } = axesAt(at, z, projection);
    const down = [-up[0], -up[1]];
    return face === "left" ? matrixOf(x, down, origin) : matrixOf([-y[0], -y[1]], down, origin);
}
function screenRise(height, projection) {
    const { cosE, k } = cameraOf(projection);
    return height * cosE * k;
}
function fitProjection(points, width, height, { pad = 24, headroom = 0, azimuth = AZIMUTH, elevation = ELEVATION } = {}) {
    const unit = { origin: [0, 0], scale: 1, azimuth, elevation };
    const flat = points.map((point) => iso(point, unit));
    const xs = flat.map(([x]) => x);
    const ys = flat.map(([, y]) => y);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const up = Math.min(...ys);
    const down = Math.max(...ys);
    const scale = Math.min((width - pad * 2) / (right - left), (height - pad * 2 - headroom) / (down - up));
    return {
        origin: [width / 2 - ((left + right) / 2) * scale, headroom + (height - headroom) / 2 - ((up + down) / 2) * scale],
        scale,
        azimuth,
        elevation,
    };
}
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const attrs = (pairs) => Object.entries(pairs)
    .filter(([, value]) => value !== undefined && value !== false)
    .map(([key, value]) => ` ${key}="${escape(String(value))}"`)
    .join("");
function solidSvg(paths, { tone = "hi", crease = "faint", halo = false, lit = false, flat = false, className, inner = "" } = {}) {
    const parts = [];
    if (halo)
        parts.push(`<path class="iso-halo" d="${paths.fill}"/>`);
    parts.push(`<path class="iso-fill" d="${paths.fill}"/>`);
    if (!flat) {
        paths.shades.forEach((d, shade) => {
            if (d)
                parts.push(`<path class="iso-shade" data-shade="${shade}" d="${d}"/>`);
        });
        parts.push(`<path class="iso-top" d="${paths.top}"/>`);
    }
    if (crease !== "none" && paths.crease)
        parts.push(`<path class="iso-line iso-crease" data-tone="${crease}" d="${paths.crease}"/>`);
    if (crease !== "none" && paths.bevel)
        parts.push(`<path class="iso-line iso-bevel" data-tone="${crease}" d="${paths.bevel}"/>`);
    if (inner)
        parts.push(inner);
    parts.push(`<path class="iso-line iso-edge" data-tone="${tone}" d="${paths.outline}"/>`);
    return `<g${attrs({ class: className ? `iso-solid ${className}` : "iso-solid", "data-lit": lit ? "" : undefined, "data-seamless": paths.seamless ? "" : undefined })}>${parts.join("")}</g>`;
}
function lineSvg(d, { tone = "lo", dotted = false, dashed = false, flow = false, className, free } = {}) {
    if (!d)
        return "";
    return `<path${attrs({
        class: className ? `iso-line ${className}` : "iso-line",
        "data-tone": tone,
        "data-free": free === true ? "" : free || undefined,
        "data-dotted": dotted ? "" : undefined,
        "data-dashed": dashed ? "" : undefined,
        "data-flow": flow ? "" : undefined,
        d,
    })}/>`;
}
function dotsSvg(points, { size = 0.5, tone = "mid", pulse = false } = {}) {
    const dots = points
        .map(([x, y, alpha], index) => `<circle cx="${tenth(x)}" cy="${tenth(y)}" r="${size}"${alpha !== undefined && alpha < 1 ? ` fill-opacity="${Math.max(0, alpha).toFixed(2)}"` : ""}${pulse ? ` data-pulse="" style="--pulse-at:${(index * 137) % 1600}ms"` : ""}/>`)
        .join("");
    return `<g class="iso-dots" data-tone="${tone}">${dots}</g>`;
}
function fadedSvg(list, style = {}) {
    const groups = new Map();
    for (const entry of list) {
        const [d, alpha] = Array.isArray(entry) ? entry : [entry.d, entry.alpha];
        if (!d || !(alpha > 0.02))
            continue;
        const level = Math.min(1, Math.round(alpha * 20) / 20);
        groups.set(level, (groups.get(level) ?? "") + d);
    }
    return [...groups].map(([alpha, d]) => (alpha >= 1 ? lineSvg(d, style) : `<g opacity="${alpha.toFixed(2)}">${lineSvg(d, style)}</g>`)).join("");
}
function fadeLineSvg(points, { fade = [0, 0], tone = "lo", className, stops = 6 } = {}) {
    if (points.length < 2)
        return "";
    const ease = (t) => t * t * (3 - 2 * t);
    const hashOf = (text) => {
        let hash = 2166136261;
        for (let index = 0; index < text.length; index++)
            hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
        return (hash >>> 0).toString(36);
    };
    const lengths = [0];
    for (let index = 1; index < points.length; index++)
        lengths.push(lengths[index - 1] + Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]));
    const at = (length) => {
        let index = 1;
        while (index < points.length - 1 && lengths[index] < length)
            index++;
        const span = lengths[index] - lengths[index - 1] || 1;
        const t = Math.max(0, Math.min(1, (length - lengths[index - 1]) / span));
        return [points[index - 1][0] + (points[index][0] - points[index - 1][0]) * t, points[index - 1][1] + (points[index][1] - points[index - 1][1]) * t];
    };
    const pieceOf = (from, to) => [at(from), ...points.filter((_, index) => lengths[index] > from + 1e-6 && lengths[index] < to - 1e-6), at(to)];
    const total = lengths[lengths.length - 1];
    if (total < 1e-6)
        return "";
    let [start, end] = Array.isArray(fade) ? fade : [fade, fade];
    if (start + end > total) {
        const share = total / (start + end);
        start *= share;
        end *= share;
    }
    const paint = `var(--anatomy-${tone})`;
    const ramp = (piece, rising) => {
        const d = pathOf(piece);
        const [x1, y1] = piece[0];
        const [x2, y2] = piece[piece.length - 1];
        const id = `iso-fade-${hashOf(`${d}|${tone}|${rising}`)}`;
        const marks = Array.from({ length: stops + 1 }, (_, index) => {
            const t = index / stops;
            const alpha = ease(rising ? t : 1 - t);
            return `<stop offset="${t.toFixed(3)}" stop-opacity="${alpha.toFixed(3)}" style="stop-color:${paint}"/>`;
        }).join("");
        const gradient = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${tenth(x1)}" y1="${tenth(y1)}" x2="${tenth(x2)}" y2="${tenth(y2)}">${marks}</linearGradient>`;
        return `<defs>${gradient}</defs><path${attrs({ class: className ? `iso-line ${className}` : "iso-line", "data-tone": tone, "data-free": rising ? "start" : "end", d, style: `stroke:url(#${id})` })}/>`;
    };
    const parts = [];
    if (start > 0.05)
        parts.push(ramp(pieceOf(0, start), true));
    if (total - end - start > 0.05)
        parts.push(lineSvg(pathOf(pieceOf(start, total - end)), { tone, className }));
    if (end > 0.05)
        parts.push(ramp(pieceOf(total - end, total), false));
    return `<g class="iso-fade">${parts.join("")}</g>`;
}
function wireSvg(from, to, { via = [], tone = "lo", dotted = false, dashed = false, flow = false, ends = "both", size = 1.2 } = {}) {
    const d = pathOf([from, ...via, to]);
    const end = ([x, y]) => `<circle class="iso-wire-end" cx="${tenth(x)}" cy="${tenth(y)}" r="${size}"/>`;
    return `<g class="iso-wire" data-tone="${tone}">${lineSvg(d, { tone, dotted, dashed, flow })}${ends === "both" || ends === "from" ? end(from) : ""}${ends === "both" || ends === "to" ? end(to) : ""}</g>`;
}
function faceTextSvg(transform, text, { size = 3, tone = "mid", anchor = "start" } = {}) {
    return `<text class="iso-face-text" data-tone="${tone}" transform="${transform}" font-size="${size}" text-anchor="${anchor}">${escape(text)}</text>`;
}
function groupSvg(children, extra = {}) {
    return `<g${attrs(extra)}>${Array.isArray(children) ? children.join("") : children}</g>`;
}
function figureSvg({ width, height, label, body, standalone = false, className }) {
    const style = standalone ? `<style>${ISO_CSS}</style>` : "";
    return `<svg${attrs({
        xmlns: "http://www.w3.org/2000/svg",
        class: `iso-svg${standalone ? " iso" : ""}${className ? ` ${className}` : ""}`,
        "data-theme": standalone || undefined,
        viewBox: `0 0 ${width} ${height}`,
        role: "img",
        "aria-label": label,
    })}>${style}${Array.isArray(body) ? body.join("") : body}</svg>`;
}
function swatchSvg(mark) {
    if (mark === "raised" || mark === "flat" || mark === "lit") {
        const body = mark === "flat" ? "M2 6.5 8 3.5 14 6.5 8 9.5Z" : "M2 4.5 8 1.5 14 4.5 14 6 8 9 2 6Z";
        const crease = mark === "flat" ? "" : `<path class="iso-swatch-crease" d="M2 4.5 8 7.5 14 4.5"/>`;
        return `<svg class="iso-swatch" data-mark="${mark}" viewBox="0 0 16 10" aria-hidden="true"><path d="${body}"/>${crease}</svg>`;
    }
    return `<svg class="iso-swatch" data-mark="${mark}" viewBox="0 0 16 10" aria-hidden="true"><path d="M1.5 5h13"/></svg>`;
}
function plateHtml({ fig, title, hint, readout = "", keys = [], caption, body }) {
    const corner = (name, text, extra = "") => `<span class="iso-plate-corner" data-corner="${name}"${extra}>${escape(text)}</span>`;
    const legend = keys.length || caption
        ? `<figcaption class="iso-legend">${keys.length ? `<span class="iso-keys">${keys.map((key) => `<span class="iso-key">${swatchSvg(key.mark)}${escape(key.label)}</span>`).join("")}</span>` : ""}${caption ? `<span class="iso-caption">${escape(caption)}</span>` : ""}</figcaption>`
        : "";
    return `<figure class="iso-figure"><div class="iso-plate"><div class="iso-plate-corners" aria-hidden="true">${corner("fig", fig)}${title ? corner("title", title) : ""}${hint ? corner("hint", hint) : ""}${corner("readout", readout, " data-readout")}</div>${body}</div>${legend}</figure>`;
}
function pageHtml({ title, theme = "dark", body, script = "", width = 650 }) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>${ISO_CSS}${PAGE_CSS.replace("__WIDTH__", String(width))}</style></head><body class="iso" data-theme="${theme}"><main class="iso-page">${body}</main>${script ? `<script type="module">${script.replace(/<\/(script)/gi, "<\\/$1")}</script>` : ""}</body></html>`;
}
const PAGE_CSS = `
*{box-sizing:border-box}
html{color-scheme:dark}
body[data-theme="light"]{color-scheme:light}
body{margin:0;background:var(--anatomy-page);color:var(--anatomy-text);font:14px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
.iso-page{width:min(__WIDTH__px,100% - 32px);margin:64px auto 96px}
`;
const ISO_CSS = `
.iso{
  --anatomy-page:#0b0b0b;--anatomy-card:#131313;--anatomy-text:#a3a3a3;--anatomy-strong:#e6e6e6;--anatomy-muted:#6e6e6e;
  --anatomy-paper:#131313;--anatomy-face:#1b1b1b;--anatomy-top:#1c1c1c;
  --anatomy-shade-0:#0f0f0f;--anatomy-shade-1:#121212;--anatomy-shade-2:#151515;--anatomy-shade-3:#181818;
  --anatomy-lit-top:#262626;--anatomy-lit-shade:#1d1d1d;
  --anatomy-hi:#d4d4d4;--anatomy-mid:#6a6a6a;--anatomy-lo:#3e3e3e;--anatomy-faint:#2a2a2a;--anatomy-lit:#ffffff;
  --anatomy-halo:#050505;--anatomy-halo-opacity:.9;--anatomy-dot:#e6e6e6;
  --anatomy-red:#ff6b6b;--anatomy-green:#6be0a0;--anatomy-blue:#6b9bff;
  --anatomy-weight:.6px;--anatomy-ease:cubic-bezier(.32,.72,0,1);
  --anatomy-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  --anatomy-lift:inset 0 1px 0 0 #ffffff0a,inset 0 0 0 1px #ffffff06,0 0 0 1px #00000026,0 1px 1px -.5px #00000014,0 3px 3px -1.5px #00000014,0 6px 6px -3px #00000014,0 12px 12px -6px #00000014;
}
.iso[data-theme="light"]{
  --anatomy-page:#f2f2ef;--anatomy-card:#fbfbfa;--anatomy-text:#57575a;--anatomy-strong:#18181a;--anatomy-muted:#8c8c90;
  --anatomy-paper:#fbfbfa;--anatomy-face:#ffffff;--anatomy-top:#ffffff;
  --anatomy-shade-0:#dcdcd9;--anatomy-shade-1:#e5e5e2;--anatomy-shade-2:#ededea;--anatomy-shade-3:#f4f4f1;
  --anatomy-lit-top:#ffffff;--anatomy-lit-shade:#eeeeeb;
  --anatomy-hi:#26262a;--anatomy-mid:#8a8a8f;--anatomy-lo:#b4b4b8;--anatomy-faint:#d4d4d6;--anatomy-lit:#000000;
  --anatomy-halo:#8a8a80;--anatomy-halo-opacity:.32;--anatomy-dot:#3a3a3e;
  --anatomy-red:#e5484d;--anatomy-green:#30a46c;--anatomy-blue:#3e63dd;
  --anatomy-lift:inset 0 1px 0 0 #ffffff,0 0 0 1px #0000000f,0 1px 1px -.5px #0000000a,0 3px 3px -1.5px #0000000a,0 6px 6px -3px #0000000a,0 12px 12px -6px #0000000a;
}
.iso-svg{display:block;width:100%;height:auto;overflow:visible}
.iso-svg path,.iso-svg circle{vector-effect:non-scaling-stroke}
.iso-fill{fill:var(--anatomy-paper);stroke:none}
.iso-solid[data-lit]>.iso-fill{fill:var(--anatomy-face)}
.iso-shade,.iso-top{stroke:none}
.iso-shade[data-shade="0"]{fill:var(--anatomy-shade-0)}
.iso-shade[data-shade="1"]{fill:var(--anatomy-shade-1)}
.iso-shade[data-shade="2"]{fill:var(--anatomy-shade-2)}
.iso-shade[data-shade="3"]{fill:var(--anatomy-shade-3)}
.iso-top{fill:var(--anatomy-top)}
.iso-solid[data-lit]>.iso-top{fill:var(--anatomy-lit-top)}
.iso-solid[data-lit]>.iso-shade{fill:var(--anatomy-lit-shade)}
.iso-solid[data-seamless]>.iso-shade,.iso-solid[data-seamless]>.iso-top{stroke-width:.4;stroke-linejoin:round}
.iso-solid[data-seamless]>.iso-shade[data-shade="0"]{stroke:var(--anatomy-shade-0)}
.iso-solid[data-seamless]>.iso-shade[data-shade="1"]{stroke:var(--anatomy-shade-1)}
.iso-solid[data-seamless]>.iso-shade[data-shade="2"]{stroke:var(--anatomy-shade-2)}
.iso-solid[data-seamless]>.iso-shade[data-shade="3"]{stroke:var(--anatomy-shade-3)}
.iso-solid[data-seamless]>.iso-top{stroke:var(--anatomy-top)}
.iso-solid[data-seamless][data-lit]>.iso-top{stroke:var(--anatomy-lit-top)}
.iso-solid[data-seamless][data-lit]>.iso-shade{stroke:var(--anatomy-lit-shade)}
.iso-solid[data-lit]>.iso-edge{stroke:var(--anatomy-lit)}
.iso-halo{fill:var(--anatomy-halo);stroke:none;filter:blur(9px);opacity:var(--anatomy-halo-opacity);transform:translateY(3px)}
.iso-line{fill:none;stroke:var(--anatomy-lo);stroke-width:var(--anatomy-weight);stroke-linecap:round;stroke-linejoin:round}
.iso-line[data-tone="hi"]{stroke:var(--anatomy-hi)}
.iso-line[data-tone="mid"]{stroke:var(--anatomy-mid)}
.iso-line[data-tone="lo"]{stroke:var(--anatomy-lo)}
.iso-line[data-tone="faint"]{stroke:var(--anatomy-faint)}
.iso-line[data-tone="lit"]{stroke:var(--anatomy-lit)}
.iso-line[data-tone="red"]{stroke:var(--anatomy-red)}
.iso-line[data-tone="green"]{stroke:var(--anatomy-green)}
.iso-line[data-tone="blue"]{stroke:var(--anatomy-blue)}
.iso-line[data-dotted]{stroke-dasharray:.01 3.5;stroke-width:1}
.iso-line[data-dashed]{stroke-dasharray:3 3}
.iso-line[data-flow]{stroke-dasharray:2 6}
.iso-wire-end{fill:var(--anatomy-paper);stroke:var(--anatomy-lo);stroke-width:var(--anatomy-weight)}
.iso-wire[data-tone="hi"] .iso-wire-end{stroke:var(--anatomy-hi)}
.iso-wire[data-tone="mid"] .iso-wire-end{stroke:var(--anatomy-mid)}
.iso-wire[data-tone="faint"] .iso-wire-end{stroke:var(--anatomy-faint)}
.iso-wire[data-tone="lit"] .iso-wire-end{stroke:var(--anatomy-lit)}
.iso-dots circle{fill:var(--anatomy-dot);stroke:none;opacity:.32}
.iso-dots[data-tone="hi"] circle{opacity:.85}
.iso-dots[data-tone="mid"] circle{opacity:.45}
.iso-dots[data-tone="lo"] circle{opacity:.22}
.iso-dots[data-tone="faint"] circle{opacity:.12}
.iso-face-text{fill:var(--anatomy-mid);font-family:var(--anatomy-mono);letter-spacing:.04em}
.iso-face-text[data-tone="hi"]{fill:var(--anatomy-hi)}
.iso-face-text[data-tone="lo"]{fill:var(--anatomy-lo)}
.iso-face-text[data-tone="faint"]{fill:var(--anatomy-faint)}
.tb-body{fill:var(--anatomy-shade-2);stroke:none}
.tb-shine{fill:var(--anatomy-top);stroke:none}
.tb-shade{fill:var(--anatomy-shade-0);stroke:none}
.tb-ring{fill:none;stroke:var(--anatomy-lo);stroke-width:.45;stroke-linecap:butt;stroke-linejoin:round}
.tb-ring[data-tone="mid"]{stroke:var(--anatomy-mid)}
.tb-ring[data-tone="faint"]{stroke:var(--anatomy-faint)}
.tb-ring[data-tone="hi"]{stroke:var(--anatomy-hi)}
@keyframes iso-flow{to{stroke-dashoffset:-32}}
@keyframes iso-pulse{0%,100%{opacity:.18}12%{opacity:1}40%{opacity:.18}}
.iso-line[data-flow]{animation:iso-flow 1600ms linear infinite}
.iso-dots circle[data-pulse]{animation:iso-pulse 1600ms steps(1,end) infinite;animation-delay:var(--pulse-at,0ms)}
.iso-figure{margin:32px 0 36px}
.iso-plate{position:relative;padding:52px 24px;border-radius:0;background:var(--anatomy-card);box-shadow:0 0 0 1px var(--anatomy-mid);--anatomy-paper:var(--anatomy-card)}
.iso-plate-corners{position:absolute;inset:18px 20px;pointer-events:none}
.iso-plate-corner{position:absolute;color:var(--anatomy-muted);font-family:var(--anatomy-mono);font-size:10.5px;line-height:1;letter-spacing:.04em;white-space:nowrap}
.iso-plate-corner[data-corner="fig"]{top:0;left:0;color:var(--anatomy-text)}
.iso-plate-corner[data-corner="title"]{top:0;right:0;text-transform:uppercase;letter-spacing:.1em}
.iso-plate-corner[data-corner="hint"]{bottom:0;left:0;text-transform:uppercase;letter-spacing:.1em}
.iso-plate-corner[data-corner="readout"]{right:0;bottom:0;color:var(--anatomy-text);font-variant-numeric:tabular-nums}
.iso-plate .iso-svg{margin:0 auto}
.iso-legend{display:grid;gap:8px;margin-top:12px;color:var(--anatomy-muted);font-size:13px;line-height:1.55}
.iso-keys{display:flex;flex-wrap:wrap;gap:6px 18px}
.iso-key{display:inline-flex;align-items:center;gap:7px}
.iso-swatch{width:16px;height:10px;flex:none;overflow:visible}
.iso-swatch path{fill:none;stroke:var(--anatomy-hi);stroke-width:1;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}
.iso-swatch[data-mark="raised"] path,.iso-swatch[data-mark="flat"] path{stroke:var(--anatomy-mid)}
.iso-swatch[data-mark="lit"] path{stroke:var(--anatomy-lit)}
.iso-swatch[data-mark="dim"] path{stroke:var(--anatomy-lo)}
.iso-swatch[data-mark="dotted"] path{stroke-dasharray:.01 3;stroke-width:1.4}
.iso-swatch[data-mark="dashed"] path{stroke-dasharray:3 2.5}
.iso-swatch[data-mark="red"] path{stroke:var(--anatomy-red)}
.iso-swatch[data-mark="green"] path{stroke:var(--anatomy-green)}
.iso-swatch[data-mark="blue"] path{stroke:var(--anatomy-blue)}
.iso-swatch-crease{stroke:var(--anatomy-lo)!important}
@media (max-width:560px){.iso-plate{padding:48px 12px 70px}.iso-plate-corner[data-corner="hint"]{bottom:18px}}
@media (prefers-reduced-motion:reduce){.iso-line[data-flow],.iso-dots circle[data-pulse]{animation:none}}
`;
// Pure models behind the AHU and FCU figures. Imported by the builds and inlined (exports stripped) into the pages.

// ---------------------------------------------------------------- moist air (sea level)
const PATM = 101325; // Pa
const psat = (t) => 610.94 * Math.exp((17.625 * t) / (t + 243.04)); // Pa, Magnus over water
const humidity = (t, rh) => { const pv = rh * psat(t); return (0.622 * pv) / (PATM - pv); }; // kg/kg dry air
const rhOf = (t, w) => ((w * PATM) / (0.622 + w)) / psat(t);
const enthalpy = (t, w) => 1.006 * t + w * (2501 + 1.86 * t); // kJ/kg dry air

// ---------------------------------------------------------------- AHU for a cleanroom
// Outdoor air mixes with return air; the cooling coil takes the mix to a 10 °C dew point,
// the reheat coil warms it to the 21 °C supply set point. 10,000 m³/h of supply air.
const AHU = {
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
function ahuState(f) {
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
const FCU = {
  room: 25, // °C, return air
  water: 7, // °C, chilled water supply
  ua: 0.376, // kW/K, gives 13 °C leaving air at 600 CFM
  cfmMin: 240,
  cfmMax: 600,
  cfmNominal: 600,
  speeds: [["L", 360], ["M", 480], ["H", 600]],
};
const CFM = 0.000471947; // m³/s per CFM
function fcuState(cfm) {
  const mcp = cfm * CFM * 1.2 * 1.006; // kW/K
  const eff = 1 - Math.exp(-FCU.ua / mcp);
  const kw = eff * mcp * (FCU.room - FCU.water);
  return { cfm, leaveT: FCU.room - kw / mcp, kw, m3h: cfm * CFM * 3600 };
}
const speedName = (cfm) => FCU.speeds.reduce((best, s) => (Math.abs(s[1] - cfm) < Math.abs(best[1] - cfm) ? s : best))[0];

// ---------------------------------------------------------------- air paths
// Round the corners of an open polyline with quadratic arcs.
function rounded(points, radius, per = 6) {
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
function byTime(path, speed, step = 1, closed = false) {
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
function hidden(p, V, boxes) {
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

const P = {"origin":[455.8781966623718,169.66565454900643],"scale":1.5372116170603276,"azimuth":40,"elevation":30};
const stage = document.querySelector(".af-stage[data-fig='fcu']");
const svg = stage.querySelector("svg");
const q = (n) => svg.querySelector('[data-part="' + n + '"]');
const readout = stage.closest(".iso-plate").querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const { cosA, sinA, cosE, sinE } = cameraOf(P);
const V = [cosA * cosE, sinA * cosE, sinE];
const BOXES = [[-60,-30,-20,200,250,0],[0,0,8,110,200,10],[0,0,8,110,2,60],[0,198,8,110,200,60],[108,0,8,110,20,60],[108,180,8,110,200,60],[108,0,8,110,200,30],[108,0,56,110,200,60],[0,2,8,2,198,16],[0,2,54,2,198,60],[86,91,21,114,109,39],[56.4,34,16.4,83.6,70,43.6],[68,36,34,108,68,54],[56.4,130,16.4,83.6,166,43.6],[68,132,34,108,164,54]];
const PATHS = [[[-59,27.2,18],[-58,27.2,18],[-57,27.2,18],[-56,27.2,18],[-55,27.2,18],[-54,27.2,18],[-53,27.2,18],[-52,27.2,18],[-51,27.2,18],[-50,27.2,18],[-49,27.2,18],[-48,27.2,18],[-47,27.2,18],[-46,27.2,18],[-45,27.2,18],[-44,27.2,18],[-43,27.2,18],[-42,27.2,18],[-41,27.2,18],[-40,27.2,18],[-39,27.2,18],[-38,27.2,18],[-37,27.2,18],[-36,27.2,18],[-35,27.2,18],[-34,27.2,18],[-33,27.2,18],[-32,27.2,18],[-31,27.2,18],[-30,27.2,18],[-29,27.2,18],[-28,27.2,18],[-27,27.2,18],[-26,27.2,18],[-25,27.2,18],[-24,27.2,18],[-23,27.2,18],[-22,27.2,18],[-21,27.2,18],[-20,27.2,18],[-19,27.2,18],[-18,27.2,18],[-17,27.2,18],[-16,27.2,18],[-15,27.2,18],[-14,27.2,18],[-13,27.2,18],[-12,27.2,18],[-11,27.2,18],[-10,27.2,18],[-9,27.2,18],[-8,27.2,18],[-7,27.2,18],[-6,27.2,18],[-5,27.2,18],[-4,27.2,18],[-3,27.2,18],[-2,27.2,18],[-1,27.2,18],[0,27.2,18],[1,27.2,18],[2,27.2,18],[3,27.2,18],[4,27.2,18],[5,27.2,18],[6,27.2,18],[7,27.2,18],[8,27.2,18],[9,27.2,18],[10,27.2,18],[11,27.2,18],[12,27.2,18],[13,27.2,18],[14,27.2,18],[15,27.2,18],[16,27.2,18],[17,27.2,18],[18,27.2,18],[19,27.2,18],[20,27.2,18],[21,27.2,18],[22,27.2,18],[23,27.2,18],[24,27.2,18],[25,27.2,18],[26,27.2,18],[27,27.2,18],[28,27.2,18],[29,27.2,18],[30,27.2,18],[31,27.2,18],[32,27.2,18],[33,27.2,18],[34,27.2,18],[35,27.2,18],[36,27.2,18.1],[37,27.2,18.1],[38,27.3,18.2],[39,27.3,18.4],[40,27.4,18.5],[40.9,27.5,18.8],[41.9,27.5,19],[42.8,27.6,19.3],[43.8,27.7,19.6],[44.7,27.9,20],[45.6,28,20.4],[46.5,28.1,20.8],[47.4,28.3,21.3],[48.2,28.5,21.8],[49.1,28.6,22.3],[49.9,28.8,22.8],[50.8,29,23.2],[51.6,29.2,23.7],[52.5,29.5,24.2],[53.3,29.8,24.6],[54.2,30.2,25],[55,30.6,25.4],[55.8,31,25.8],[56.6,31.4,26.2],[57.4,31.9,26.5],[58.2,32.5,26.8],[59,33,27.1],[59.8,33.6,27.3],[61,34.7,27.7],[62.3,35.9,28],[63.6,37.1,28.4],[64.9,38.3,28.7],[66.2,39.4,29.1],[67.5,40.6,29.6],[68.8,41.5,30.4],[70,42.3,31.5],[71.1,42.9,32.8],[72,43.3,34.2],[72.9,43.5,35.8],[73.8,43.6,37.4],[74.8,43.7,38.8],[76.1,43.8,40.1],[77.6,43.7,41.1],[79.2,43.7,41.8],[81,43.6,42.1],[82.8,43.4,42.3],[84.6,43.3,42.4],[86.3,43.1,42.4],[88.1,43,42.5],[89.9,42.8,42.6],[91.7,42.7,42.7],[93.5,42.5,42.7],[95.3,42.4,42.8],[97.1,42.2,42.9],[98.9,42.1,43],[100.7,41.9,43],[102.5,41.8,43.1],[104.3,41.6,43.2],[106.1,41.5,43.3],[107.9,41.3,43.3],[109.6,41.2,43.4],[110.8,41.1,43.5],[111.8,41,43.5],[112.8,40.9,43.5],[113.8,40.8,43.6],[114.8,40.8,43.6],[115.8,40.7,43.6],[116.8,40.6,43.7],[117.8,40.5,43.7],[118.8,40.4,43.7],[119.8,40.3,43.7],[120.8,40.2,43.7],[121.8,40,43.6],[122.8,39.9,43.6],[123.8,39.8,43.6],[124.8,39.7,43.5],[125.8,39.5,43.5],[126.7,39.4,43.4],[127.7,39.3,43.3],[128.7,39.1,43.3],[129.7,39,43.2],[130.7,38.8,43.1],[131.7,38.7,43],[132.6,38.5,42.9],[133.6,38.3,42.7],[134.6,38.2,42.6],[135.6,38,42.5],[136.6,37.8,42.4],[137.5,37.6,42.2],[138.5,37.5,42.1],[139.5,37.3,42],[140.5,37.1,41.9],[141.4,37,41.7],[142.4,36.8,41.6],[143.4,36.6,41.5],[144.4,36.5,41.3],[145.4,36.3,41.2],[146.3,36.1,41.1],[147.3,35.9,41],[148.3,35.8,40.8],[149.3,35.6,40.7],[150.2,35.4,40.6],[151.2,35.3,40.5],[152.2,35.1,40.3],[153.2,34.9,40.2],[154.1,34.8,40.1],[155.1,34.6,39.9],[156.1,34.4,39.8],[157.1,34.2,39.7],[158.1,34.1,39.6],[159,33.9,39.4],[160,33.7,39.3],[161,33.6,39.2],[162,33.4,39],[162.9,33.2,38.9],[163.9,33.1,38.8],[164.9,32.9,38.7],[165.9,32.7,38.5],[166.8,32.5,38.4],[167.8,32.4,38.3],[168.8,32.2,38.2],[169.8,32,38]],[[-59,27.2,30],[-58,27.2,30],[-57,27.2,30],[-56,27.2,30],[-55,27.2,30],[-54,27.2,30],[-53,27.2,30],[-52,27.2,30],[-51,27.2,30],[-50,27.2,30],[-49,27.2,30],[-48,27.2,30],[-47,27.2,30],[-46,27.2,30],[-45,27.2,30],[-44,27.2,30],[-43,27.2,30],[-42,27.2,30],[-41,27.2,30],[-40,27.2,30],[-39,27.2,30],[-38,27.2,30],[-37,27.2,30],[-36,27.2,30],[-35,27.2,30],[-34,27.2,30],[-33,27.2,30],[-32,27.2,30],[-31,27.2,30],[-30,27.2,30],[-29,27.2,30],[-28,27.2,30],[-27,27.2,30],[-26,27.2,30],[-25,27.2,30],[-24,27.2,30],[-23,27.2,30],[-22,27.2,30],[-21,27.2,30],[-20,27.2,30],[-19,27.2,30],[-18,27.2,30],[-17,27.2,30],[-16,27.2,30],[-15,27.2,30],[-14,27.2,30],[-13,27.2,30],[-12,27.2,30],[-11,27.2,30],[-10,27.2,30],[-9,27.2,30],[-8,27.2,30],[-7,27.2,30],[-6,27.2,30],[-5,27.2,30],[-4,27.2,30],[-3,27.2,30],[-2,27.2,30],[-1,27.2,30],[0,27.2,30],[1,27.2,30],[2,27.2,30],[3,27.2,30],[4,27.2,30],[5,27.2,30],[6,27.2,30],[7,27.2,30],[8,27.2,30],[9,27.2,30],[10,27.2,30],[11,27.2,30],[12,27.2,30],[13,27.2,30],[14,27.2,30],[15,27.2,30],[16,27.2,30],[17,27.2,30],[18,27.2,30],[19,27.2,30],[20,27.2,30],[21,27.2,30],[22,27.2,30],[23,27.2,30],[24,27.2,30],[25,27.2,30],[26,27.2,30],[27,27.2,30],[28,27.2,30],[29,27.2,30],[30,27.2,30],[31,27.2,30],[32,27.2,30],[33,27.2,30],[34,27.2,30],[35,27.2,30],[36,27.2,30],[37,27.2,30],[38,27.2,30],[39,27.3,30],[40,27.4,30],[41,27.4,30],[42,27.5,30],[43,27.6,30],[44,27.7,30],[45,27.9,30],[46,28,30],[46.9,28.2,30],[47.9,28.4,30],[48.9,28.6,30],[49.9,28.8,30],[50.9,29,30],[51.8,29.3,30],[52.8,29.6,30],[53.7,29.9,30],[54.6,30.3,30],[55.5,30.7,30],[56.4,31.2,30],[57.3,31.7,30],[58.1,32.3,30],[58.9,32.9,30],[59.7,33.5,30],[60.8,34.4,30],[62.1,35.6,30],[63.4,36.9,30],[64.7,38.1,30],[66,39.3,30.1],[67.4,40.5,30.3],[68.7,41.6,30.8],[69.9,42.6,31.7],[71,43.4,32.8],[72,44,34.2],[72.9,44.4,35.7],[73.7,44.8,37.3],[74.7,45.2,38.7],[76,45.4,40],[77.4,45.6,41],[79.1,45.6,41.7],[80.8,45.6,42.1],[82.6,45.4,42.3],[84.4,45.3,42.4],[86.2,45.2,42.4],[88,45,42.5],[89.8,44.9,42.6],[91.6,44.7,42.6],[93.4,44.6,42.7],[95.2,44.4,42.8],[97,44.3,42.9],[98.7,44.1,42.9],[100.5,44,43],[102.3,43.8,43.1],[104.1,43.7,43.2],[105.9,43.5,43.2],[107.7,43.4,43.3],[109.5,43.2,43.4],[110.8,43.1,43.4],[111.8,43,43.5],[112.8,42.9,43.5],[113.8,42.9,43.6],[114.8,42.8,43.6],[115.7,42.7,43.6],[116.7,42.6,43.6],[117.7,42.5,43.7],[118.7,42.4,43.6],[119.7,42.3,43.6],[120.7,42.2,43.6],[121.7,42.1,43.5],[122.7,41.9,43.5],[123.7,41.8,43.4],[124.7,41.7,43.4],[125.7,41.6,43.3],[126.7,41.4,43.2],[127.6,41.3,43.1],[128.6,41.1,42.9],[129.6,41,42.8],[130.6,40.8,42.7],[131.6,40.7,42.5],[132.5,40.5,42.3],[133.5,40.3,42.1],[134.5,40.2,42],[135.4,40,41.8],[136.4,39.8,41.6],[137.4,39.7,41.4],[138.3,39.5,41.2],[139.3,39.3,41],[140.3,39.2,40.8],[141.2,39,40.6],[142.2,38.8,40.4],[143.2,38.7,40.2],[144.1,38.5,40.1],[145.1,38.3,39.9],[146.1,38.2,39.7],[147,38,39.5],[148,37.8,39.3],[149,37.7,39.1],[149.9,37.5,38.9],[150.9,37.3,38.7],[151.9,37.2,38.5],[152.8,37,38.4],[153.8,36.8,38.2],[154.8,36.6,38],[155.7,36.5,37.8],[156.7,36.3,37.6],[157.7,36.1,37.4],[158.6,36,37.2],[159.6,35.8,37],[160.6,35.6,36.8],[161.6,35.5,36.7],[162.5,35.3,36.5],[163.5,35.1,36.3],[164.5,35,36.1],[165.4,34.8,35.9],[166.4,34.6,35.7],[167.4,34.5,35.5],[168.3,34.3,35.3],[169.3,34.1,35.1]],[[-59,27.2,44],[-58,27.2,44],[-57,27.2,44],[-56,27.2,44],[-55,27.2,44],[-54,27.2,44],[-53,27.2,44],[-52,27.2,44],[-51,27.2,44],[-50,27.2,44],[-49,27.2,44],[-48,27.2,44],[-47,27.2,44],[-46,27.2,44],[-45,27.2,44],[-44,27.2,44],[-43,27.2,44],[-42,27.2,44],[-41,27.2,44],[-40,27.2,44],[-39,27.2,44],[-38,27.2,44],[-37,27.2,44],[-36,27.2,44],[-35,27.2,44],[-34,27.2,44],[-33,27.2,44],[-32,27.2,44],[-31,27.2,44],[-30,27.2,44],[-29,27.2,44],[-28,27.2,44],[-27,27.2,44],[-26,27.2,44],[-25,27.2,44],[-24,27.2,44],[-23,27.2,44],[-22,27.2,44],[-21,27.2,44],[-20,27.2,44],[-19,27.2,44],[-18,27.2,44],[-17,27.2,44],[-16,27.2,44],[-15,27.2,44],[-14,27.2,44],[-13,27.2,44],[-12,27.2,44],[-11,27.2,44],[-10,27.2,44],[-9,27.2,44],[-8,27.2,44],[-7,27.2,44],[-6,27.2,44],[-5,27.2,44],[-4,27.2,44],[-3,27.2,44],[-2,27.2,44],[-1,27.2,44],[0,27.2,44],[1,27.2,44],[2,27.2,44],[3,27.2,44],[4,27.2,44],[5,27.2,44],[6,27.2,44],[7,27.2,44],[8,27.2,44],[9,27.2,44],[10,27.2,44],[11,27.2,44],[12,27.2,44],[13,27.2,44],[14,27.2,44],[15,27.2,44],[16,27.2,44],[17,27.2,44],[18,27.2,44],[19,27.2,44],[20,27.2,44],[21,27.2,44],[22,27.2,44],[23,27.2,44],[24,27.2,44],[25,27.2,44],[26,27.2,44],[27,27.2,44],[28,27.2,44],[29,27.2,44],[30,27.2,44],[31,27.2,44],[32,27.2,44],[33,27.2,44],[34,27.2,44],[35,27.2,44],[36,27.2,43.9],[37,27.2,43.8],[38,27.3,43.7],[39,27.3,43.5],[39.9,27.4,43.3],[40.9,27.5,43.1],[41.9,27.5,42.8],[42.8,27.6,42.5],[43.7,27.7,42.1],[44.6,27.9,41.7],[45.5,28,41.3],[46.4,28.1,40.8],[47.2,28.3,40.3],[48.1,28.4,39.7],[48.9,28.6,39.2],[49.7,28.7,38.6],[50.5,28.9,38.1],[51.3,29.2,37.5],[52.1,29.4,37],[52.9,29.7,36.5],[53.8,30,36],[54.6,30.4,35.6],[55.4,30.8,35.1],[56.2,31.2,34.7],[57,31.7,34.3],[57.8,32.2,34],[58.5,32.7,33.6],[59.3,33.3,33.3],[60.1,33.9,33],[61.4,35,32.6],[62.7,36.2,32.2],[64,37.4,31.8],[65.3,38.6,31.4],[66.6,39.8,31.2],[67.9,41,31.2],[69.2,42.2,31.6],[70.4,43.3,32.3],[71.5,44.2,33.5],[72.4,45,34.8],[73.1,45.6,36.3],[74,46.2,37.8],[75.1,46.7,39.1],[76.4,47.2,40.3],[77.9,47.4,41.2],[79.6,47.5,41.8],[81.3,47.5,42.1],[83.1,47.4,42.3],[84.9,47.3,42.4],[86.7,47.1,42.4],[88.5,47,42.5],[90.3,46.8,42.6],[92.1,46.7,42.7],[93.9,46.5,42.7],[95.6,46.4,42.8],[97.4,46.2,42.9],[99.2,46.1,43],[101,45.9,43],[102.8,45.8,43.1],[104.6,45.6,43.2],[106.4,45.5,43.3],[108.2,45.3,43.3],[110,45.2,43.4],[111,45.1,43.5],[112,45,43.5],[113,44.9,43.5],[114,44.8,43.6],[115,44.7,43.6],[116,44.7,43.6],[117,44.6,43.6],[118,44.5,43.6],[119,44.4,43.6],[120,44.3,43.6],[121,44.1,43.5],[122,44,43.4],[123,43.9,43.4],[123.9,43.8,43.3],[124.9,43.7,43.1],[125.9,43.5,43],[126.9,43.4,42.9],[127.9,43.2,42.7],[128.8,43.1,42.5],[129.8,43,42.4],[130.8,42.8,42.2],[131.7,42.6,41.9],[132.7,42.5,41.7],[133.7,42.3,41.5],[134.6,42.2,41.2],[135.6,42,41],[136.5,41.8,40.7],[137.5,41.7,40.5],[138.4,41.5,40.2],[139.4,41.3,40],[140.3,41.2,39.7],[141.3,41,39.5],[142.3,40.8,39.2],[143.2,40.7,39],[144.2,40.5,38.7],[145.1,40.3,38.5],[146.1,40.2,38.2],[147,40,38],[148,39.8,37.7],[148.9,39.7,37.5],[149.9,39.5,37.2],[150.8,39.3,37],[151.8,39.2,36.7],[152.7,39,36.5],[153.7,38.8,36.3],[154.7,38.7,36],[155.6,38.5,35.8],[156.6,38.3,35.5],[157.5,38.2,35.3],[158.5,38,35],[159.4,37.8,34.8],[160.4,37.7,34.5],[161.3,37.5,34.3],[162.3,37.3,34],[163.2,37.2,33.8],[164.2,37,33.5],[165.2,36.8,33.3],[166.1,36.7,33],[167.1,36.5,32.8],[168,36.3,32.5],[169,36.2,32.3],[169.9,36,32]],[[-59,39.8,18],[-58,39.8,18],[-57,39.8,18],[-56,39.8,18],[-55,39.8,18],[-54,39.8,18],[-53,39.8,18],[-52,39.8,18],[-51,39.8,18],[-50,39.8,18],[-49,39.8,18],[-48,39.8,18],[-47,39.8,18],[-46,39.8,18],[-45,39.8,18],[-44,39.8,18],[-43,39.8,18],[-42,39.8,18],[-41,39.8,18],[-40,39.8,18],[-39,39.8,18],[-38,39.8,18],[-37,39.8,18],[-36,39.8,18],[-35,39.8,18],[-34,39.8,18],[-33,39.8,18],[-32,39.8,18],[-31,39.8,18],[-30,39.8,18],[-29,39.8,18],[-28,39.8,18],[-27,39.8,18],[-26,39.8,18],[-25,39.8,18],[-24,39.8,18],[-23,39.8,18],[-22,39.8,18],[-21,39.8,18],[-20,39.8,18],[-19,39.8,18],[-18,39.8,18],[-17,39.8,18],[-16,39.8,18],[-15,39.8,18],[-14,39.8,18],[-13,39.8,18],[-12,39.8,18],[-11,39.8,18],[-10,39.8,18],[-9,39.8,18],[-8,39.8,18],[-7,39.8,18],[-6,39.8,18],[-5,39.8,18],[-4,39.8,18],[-3,39.8,18],[-2,39.8,18],[-1,39.8,18],[0,39.8,18],[1,39.8,18],[2,39.8,18],[3,39.8,18],[4,39.8,18],[5,39.8,18],[6,39.8,18],[7,39.8,18],[8,39.8,18],[9,39.8,18],[10,39.8,18],[11,39.8,18],[12,39.8,18],[13,39.8,18],[14,39.8,18],[15,39.8,18],[16,39.8,18],[17,39.8,18],[18,39.8,18],[19,39.8,18],[20,39.8,18],[21,39.8,18],[22,39.8,18],[23,39.8,18],[24,39.8,18],[25,39.8,18],[26,39.8,18],[27,39.8,18],[28,39.8,18],[29,39.8,18],[30,39.8,18],[31,39.8,18],[32,39.8,18],[33,39.8,18],[34,39.8,18],[35,39.7,18.1],[36,39.7,18.1],[37,39.6,18.2],[38,39.4,18.3],[38.9,39.3,18.4],[39.9,39.1,18.6],[40.9,38.8,18.8],[41.8,38.6,19.1],[42.7,38.2,19.3],[43.6,37.9,19.6],[44.5,37.5,19.9],[45.3,37.1,20.3],[46.2,36.7,20.6],[46.9,36.2,21],[47.7,35.8,21.5],[48.5,35.3,21.9],[49.2,34.8,22.3],[49.9,34.3,22.8],[50.7,33.8,23.2],[51.5,33.4,23.7],[52.3,33.1,24.1],[53.2,32.8,24.5],[54.1,32.6,25],[55,32.6,25.4],[55.9,32.5,25.8],[56.8,32.7,26.2],[57.7,33,26.5],[58.6,33.3,26.9],[59.4,33.7,27.2],[60.4,34.3,27.5],[61.7,35.4,27.9],[63.1,36.5,28.2],[64.3,37.8,28.5],[65.6,39,28.9],[66.9,40.1,29.3],[68.2,41.2,30],[69.5,42,31],[70.6,42.7,32.2],[71.7,43.2,33.6],[72.6,43.4,35.1],[73.4,43.6,36.7],[74.3,43.7,38.3],[75.5,43.7,39.6],[76.9,43.8,40.7],[78.5,43.7,41.5],[80.2,43.6,42],[82,43.5,42.2],[83.8,43.4,42.3],[85.6,43.2,42.4],[87.4,43.1,42.5],[89.2,42.9,42.5],[91,42.8,42.6],[92.8,42.6,42.7],[94.6,42.5,42.8],[96.3,42.3,42.8],[98.1,42.2,42.9],[99.9,42,43],[101.7,41.9,43.1],[103.5,41.7,43.1],[105.3,41.6,43.2],[107.1,41.4,43.3],[108.9,41.3,43.4],[110.4,41.1,43.4],[111.4,41,43.5],[112.4,41,43.5],[113.4,40.9,43.6],[114.4,40.8,43.6],[115.4,40.7,43.6],[116.4,40.6,43.6],[117.4,40.5,43.6],[118.4,40.4,43.6],[119.4,40.3,43.5],[120.4,40.2,43.5],[121.4,40.1,43.4],[122.4,40,43.3],[123.3,39.9,43.2],[124.3,39.7,43.1],[125.3,39.6,42.9],[126.3,39.5,42.7],[127.3,39.3,42.6],[128.2,39.2,42.3],[129.2,39,42.1],[130.1,38.9,41.9],[131.1,38.7,41.6],[132,38.6,41.3],[133,38.4,41.1],[133.9,38.3,40.8],[134.9,38.1,40.5],[135.8,37.9,40.1],[136.7,37.8,39.8],[137.7,37.6,39.5],[138.6,37.5,39.2],[139.6,37.3,38.9],[140.5,37.1,38.6],[141.4,37,38.3],[142.4,36.8,38],[143.3,36.6,37.7],[144.2,36.5,37.4],[145.2,36.3,37.1],[146.1,36.2,36.8],[147.1,36,36.5],[148,35.8,36.2],[148.9,35.7,35.9],[149.9,35.5,35.6],[150.8,35.3,35.3],[151.8,35.2,34.9],[152.7,35,34.6],[153.6,34.8,34.3],[154.6,34.7,34],[155.5,34.5,33.7],[156.4,34.4,33.4],[157.4,34.2,33.1],[158.3,34,32.8],[159.3,33.9,32.5],[160.2,33.7,32.2],[161.1,33.5,31.9],[162.1,33.4,31.6],[163,33.2,31.3],[163.9,33.1,31],[164.9,32.9,30.7],[165.8,32.7,30.4],[166.8,32.6,30.1],[167.7,32.4,29.8],[168.6,32.2,29.4],[169.6,32.1,29.1]],[[-59,39.8,30],[-58,39.8,30],[-57,39.8,30],[-56,39.8,30],[-55,39.8,30],[-54,39.8,30],[-53,39.8,30],[-52,39.8,30],[-51,39.8,30],[-50,39.8,30],[-49,39.8,30],[-48,39.8,30],[-47,39.8,30],[-46,39.8,30],[-45,39.8,30],[-44,39.8,30],[-43,39.8,30],[-42,39.8,30],[-41,39.8,30],[-40,39.8,30],[-39,39.8,30],[-38,39.8,30],[-37,39.8,30],[-36,39.8,30],[-35,39.8,30],[-34,39.8,30],[-33,39.8,30],[-32,39.8,30],[-31,39.8,30],[-30,39.8,30],[-29,39.8,30],[-28,39.8,30],[-27,39.8,30],[-26,39.8,30],[-25,39.8,30],[-24,39.8,30],[-23,39.8,30],[-22,39.8,30],[-21,39.8,30],[-20,39.8,30],[-19,39.8,30],[-18,39.8,30],[-17,39.8,30],[-16,39.8,30],[-15,39.8,30],[-14,39.8,30],[-13,39.8,30],[-12,39.8,30],[-11,39.8,30],[-10,39.8,30],[-9,39.8,30],[-8,39.8,30],[-7,39.8,30],[-6,39.8,30],[-5,39.8,30],[-4,39.8,30],[-3,39.8,30],[-2,39.8,30],[-1,39.8,30],[0,39.8,30],[1,39.8,30],[2,39.8,30],[3,39.8,30],[4,39.8,30],[5,39.8,30],[6,39.8,30],[7,39.8,30],[8,39.8,30],[9,39.8,30],[10,39.8,30],[11,39.8,30],[12,39.8,30],[13,39.8,30],[14,39.8,30],[15,39.8,30],[16,39.8,30],[17,39.8,30],[18,39.8,30],[19,39.8,30],[20,39.8,30],[21,39.8,30],[22,39.8,30],[23,39.8,30],[24,39.8,30],[25,39.8,30],[26,39.8,30],[27,39.8,30],[28,39.8,30],[29,39.8,30],[30,39.8,30],[31,39.8,30],[32,39.8,30],[33,39.8,30],[34,39.8,30],[35,39.8,30],[36,39.7,30],[37,39.7,30],[38,39.5,30],[39,39.4,30],[39.9,39.1,30],[40.9,38.9,30],[41.9,38.6,30],[42.8,38.3,30],[43.7,37.9,30],[44.7,37.5,30],[45.5,37,30],[46.4,36.6,30],[47.3,36,30],[48.1,35.5,30],[48.9,34.9,30],[49.8,34.4,30],[50.6,33.9,30],[51.5,33.4,30],[52.4,33,30],[53.4,32.7,30],[54.4,32.5,30],[55.3,32.4,30],[56.3,32.5,30],[57.3,32.7,30],[58.3,33,30],[59.2,33.5,30],[60,34,30],[61.4,35,30],[62.7,36.2,30],[64,37.4,30],[65.3,38.7,30],[66.7,39.9,30.1],[68,41,30.5],[69.3,42.1,31.2],[70.5,43,32.2],[71.5,43.7,33.5],[72.4,44.2,34.9],[73.2,44.6,36.5],[74.1,45,38],[75.2,45.3,39.4],[76.6,45.5,40.5],[78.2,45.6,41.4],[79.9,45.6,41.9],[81.7,45.5,42.2],[83.4,45.4,42.3],[85.2,45.2,42.4],[87,45.1,42.5],[88.8,44.9,42.5],[90.6,44.8,42.6],[92.4,44.6,42.7],[94.2,44.5,42.8],[96,44.3,42.8],[97.8,44.2,42.9],[99.6,44,43],[101.4,43.9,43.1],[103.2,43.7,43.1],[104.9,43.6,43.2],[106.7,43.4,43.3],[108.5,43.3,43.4],[110.2,43.1,43.4],[111.2,43.1,43.5],[112.2,43,43.5],[113.2,42.9,43.6],[114.2,42.8,43.6],[115.2,42.7,43.6],[116.2,42.6,43.6],[117.2,42.5,43.7],[118.2,42.4,43.7],[119.2,42.3,43.7],[120.2,42.2,43.7],[121.2,42.1,43.7],[122.2,42,43.6],[123.2,41.9,43.6],[124.2,41.8,43.6],[125.1,41.6,43.5],[126.1,41.5,43.5],[127.1,41.4,43.4],[128.1,41.2,43.3],[129.1,41.1,43.2],[130.1,40.9,43.1],[131.1,40.8,43],[132,40.6,42.9],[133,40.4,42.8],[134,40.3,42.7],[135,40.1,42.6],[136,39.9,42.4],[136.9,39.8,42.3],[137.9,39.6,42.2],[138.9,39.4,42.1],[139.9,39.2,41.9],[140.8,39.1,41.8],[141.8,38.9,41.7],[142.8,38.7,41.5],[143.8,38.6,41.4],[144.8,38.4,41.3],[145.7,38.2,41.2],[146.7,38.1,41],[147.7,37.9,40.9],[148.7,37.7,40.8],[149.6,37.5,40.7],[150.6,37.4,40.5],[151.6,37.2,40.4],[152.6,37,40.3],[153.5,36.9,40.1],[154.5,36.7,40],[155.5,36.5,39.9],[156.5,36.4,39.8],[157.5,36.2,39.6],[158.4,36,39.5],[159.4,35.8,39.4],[160.4,35.7,39.3],[161.4,35.5,39.1],[162.3,35.3,39],[163.3,35.2,38.9],[164.3,35,38.7],[165.3,34.8,38.6],[166.2,34.7,38.5],[167.2,34.5,38.4],[168.2,34.3,38.2],[169.2,34.1,38.1]],[[-59,39.8,44],[-58,39.8,44],[-57,39.8,44],[-56,39.8,44],[-55,39.8,44],[-54,39.8,44],[-53,39.8,44],[-52,39.8,44],[-51,39.8,44],[-50,39.8,44],[-49,39.8,44],[-48,39.8,44],[-47,39.8,44],[-46,39.8,44],[-45,39.8,44],[-44,39.8,44],[-43,39.8,44],[-42,39.8,44],[-41,39.8,44],[-40,39.8,44],[-39,39.8,44],[-38,39.8,44],[-37,39.8,44],[-36,39.8,44],[-35,39.8,44],[-34,39.8,44],[-33,39.8,44],[-32,39.8,44],[-31,39.8,44],[-30,39.8,44],[-29,39.8,44],[-28,39.8,44],[-27,39.8,44],[-26,39.8,44],[-25,39.8,44],[-24,39.8,44],[-23,39.8,44],[-22,39.8,44],[-21,39.8,44],[-20,39.8,44],[-19,39.8,44],[-18,39.8,44],[-17,39.8,44],[-16,39.8,44],[-15,39.8,44],[-14,39.8,44],[-13,39.8,44],[-12,39.8,44],[-11,39.8,44],[-10,39.8,44],[-9,39.8,44],[-8,39.8,44],[-7,39.8,44],[-6,39.8,44],[-5,39.8,44],[-4,39.8,44],[-3,39.8,44],[-2,39.8,44],[-1,39.8,44],[0,39.8,44],[1,39.8,44],[2,39.8,44],[3,39.8,44],[4,39.8,44],[5,39.8,44],[6,39.8,44],[7,39.8,44],[8,39.8,44],[9,39.8,44],[10,39.8,44],[11,39.8,44],[12,39.8,44],[13,39.8,44],[14,39.8,44],[15,39.8,44],[16,39.8,44],[17,39.8,44],[18,39.8,44],[19,39.8,44],[20,39.8,44],[21,39.8,44],[22,39.8,44],[23,39.8,44],[24,39.8,44],[25,39.8,44],[26,39.8,44],[27,39.8,44],[28,39.8,44],[29,39.8,44],[30,39.8,44],[31,39.8,44],[32,39.8,44],[33,39.8,44],[34,39.8,44],[35,39.7,43.9],[36,39.7,43.9],[37,39.5,43.7],[38,39.4,43.6],[38.9,39.3,43.5],[39.9,39,43.2],[40.8,38.8,43],[41.8,38.6,42.8],[42.7,38.2,42.4],[43.6,37.9,42.1],[44.4,37.6,41.8],[45.2,37.2,41.4],[46.1,36.8,41],[46.8,36.3,40.5],[47.6,35.8,40],[48.3,35.4,39.6],[49,34.9,39.1],[49.7,34.4,38.6],[50.5,34,38.1],[51.2,33.5,37.6],[52,33.1,37.1],[52.9,32.9,36.6],[53.7,32.7,36.1],[54.6,32.6,35.6],[55.4,32.6,35.1],[56.3,32.6,34.7],[57.2,32.9,34.3],[58.1,33.1,33.9],[58.9,33.5,33.5],[59.8,34,33.2],[61.1,34.9,32.7],[62.4,36,32.3],[63.7,37.2,31.9],[65,38.4,31.5],[66.3,39.6,31.2],[67.6,40.8,31.2],[69,42,31.5],[70.2,43.1,32.2],[71.3,44,33.2],[72.2,44.8,34.5],[73,45.5,36],[73.8,46.1,37.5],[74.8,46.7,38.9],[76.1,47.1,40.1],[77.6,47.4,41],[79.2,47.5,41.7],[81,47.5,42.1],[82.8,47.4,42.3],[84.5,47.3,42.4],[86.3,47.1,42.4],[88.1,47,42.5],[89.9,46.8,42.6],[91.7,46.7,42.7],[93.5,46.5,42.7],[95.3,46.4,42.8],[97.1,46.2,42.9],[98.9,46.1,43],[100.7,45.9,43],[102.5,45.8,43.1],[104.3,45.6,43.2],[106.1,45.5,43.3],[107.8,45.3,43.3],[109.6,45.2,43.4],[110.8,45.1,43.5],[111.8,45,43.5],[112.8,44.9,43.5],[113.8,44.8,43.6],[114.8,44.8,43.6],[115.8,44.7,43.6],[116.8,44.6,43.6],[117.8,44.5,43.7],[118.8,44.4,43.6],[119.8,44.3,43.6],[120.8,44.2,43.6],[121.8,44,43.5],[122.8,43.9,43.5],[123.8,43.8,43.4],[124.7,43.7,43.3],[125.7,43.5,43.3],[126.7,43.4,43.2],[127.7,43.3,43],[128.7,43.1,42.9],[129.7,43,42.8],[130.6,42.8,42.6],[131.6,42.7,42.5],[132.6,42.5,42.3],[133.6,42.3,42.1],[134.5,42.2,41.9],[135.5,42,41.8],[136.5,41.8,41.6],[137.4,41.7,41.4],[138.4,41.5,41.2],[139.4,41.3,41],[140.3,41.2,40.8],[141.3,41,40.6],[142.3,40.8,40.4],[143.2,40.7,40.2],[144.2,40.5,40],[145.2,40.3,39.9],[146.1,40.2,39.7],[147.1,40,39.5],[148.1,39.8,39.3],[149,39.6,39.1],[150,39.5,38.9],[151,39.3,38.7],[151.9,39.1,38.5],[152.9,39,38.3],[153.9,38.8,38.2],[154.8,38.6,38],[155.8,38.5,37.8],[156.8,38.3,37.6],[157.7,38.1,37.4],[158.7,38,37.2],[159.7,37.8,37],[160.6,37.6,36.8],[161.6,37.5,36.6],[162.6,37.3,36.5],[163.5,37.1,36.3],[164.5,37,36.1],[165.5,36.8,35.9],[166.5,36.6,35.7],[167.4,36.4,35.5],[168.4,36.3,35.3],[169.4,36.1,35.1]],[[-59,52.4,18],[-58,52.4,18],[-57,52.4,18],[-56,52.4,18],[-55,52.4,18],[-54,52.4,18],[-53,52.4,18],[-52,52.4,18],[-51,52.4,18],[-50,52.4,18],[-49,52.4,18],[-48,52.4,18],[-47,52.4,18],[-46,52.4,18],[-45,52.4,18],[-44,52.4,18],[-43,52.4,18],[-42,52.4,18],[-41,52.4,18],[-40,52.4,18],[-39,52.4,18],[-38,52.4,18],[-37,52.4,18],[-36,52.4,18],[-35,52.4,18],[-34,52.4,18],[-33,52.4,18],[-32,52.4,18],[-31,52.4,18],[-30,52.4,18],[-29,52.4,18],[-28,52.4,18],[-27,52.4,18],[-26,52.4,18],[-25,52.4,18],[-24,52.4,18],[-23,52.4,18],[-22,52.4,18],[-21,52.4,18],[-20,52.4,18],[-19,52.4,18],[-18,52.4,18],[-17,52.4,18],[-16,52.4,18],[-15,52.4,18],[-14,52.4,18],[-13,52.4,18],[-12,52.4,18],[-11,52.4,18],[-10,52.4,18],[-9,52.4,18],[-8,52.4,18],[-7,52.4,18],[-6,52.4,18],[-5,52.4,18],[-4,52.4,18],[-3,52.4,18],[-2,52.4,18],[-1,52.4,18],[0,52.4,18],[1,52.4,18],[2,52.4,18],[3,52.4,18],[4,52.4,18],[5,52.4,18],[6,52.4,18],[7,52.4,18],[8,52.4,18],[9,52.4,18],[10,52.4,18],[11,52.4,18],[12,52.4,18],[13,52.4,18],[14,52.4,18],[15,52.4,18],[16,52.4,18],[17,52.4,18],[18,52.4,18],[19,52.4,18],[20,52.4,18],[21,52.4,18],[22,52.4,18],[23,52.4,18],[24,52.4,18],[25,52.4,18],[26,52.4,18],[27,52.4,18],[28,52.4,18],[29,52.4,18],[30,52.4,18],[31,52.4,18],[32,52.4,18],[33,52.3,18],[34,52.3,18.1],[35,52.2,18.1],[36,52,18.2],[36.9,51.8,18.2],[37.9,51.5,18.3],[38.8,51.2,18.5],[39.7,50.8,18.6],[40.7,50.4,18.7],[41.5,49.9,18.9],[42.3,49.4,19.1],[43.1,48.8,19.3],[43.8,48.2,19.6],[44.5,47.5,19.8],[45.2,46.8,20.1],[45.8,46,20.4],[46.3,45.3,20.7],[46.9,44.5,21],[47.4,43.7,21.3],[47.9,42.9,21.6],[48.4,42.1,21.9],[49,41.3,22.2],[49.5,40.5,22.5],[50,39.7,22.8],[50.5,38.9,23.1],[51,38,23.4],[51.5,37.2,23.7],[52,36.5,24],[52.6,35.7,24.3],[53.2,35,24.7],[53.9,34.4,25],[54.7,33.8,25.4],[55.5,33.5,25.7],[56.4,33.2,26.1],[57.4,33.3,26.5],[58.3,33.4,26.8],[59.2,33.8,27.1],[60.2,34.2,27.4],[61.6,35.3,27.8],[62.9,36.4,28.2],[64.2,37.6,28.5],[65.5,38.8,28.8],[66.8,40,29.3],[68.1,41.1,30],[69.4,41.9,30.9],[70.5,42.6,32.1],[71.6,43.1,33.5],[72.5,43.4,35],[73.3,43.5,36.6],[74.2,43.7,38.1],[75.4,43.7,39.5],[76.7,43.8,40.6],[78.3,43.7,41.5],[80.1,43.6,42],[81.8,43.5,42.2],[83.6,43.4,42.3],[85.4,43.2,42.4],[87.2,43.1,42.5],[89,42.9,42.5],[90.8,42.8,42.6],[92.6,42.6,42.7],[94.4,42.5,42.8],[96.2,42.3,42.8],[98,42.2,42.9],[99.8,42,43],[101.6,41.9,43.1],[103.3,41.7,43.1],[105.1,41.6,43.2],[106.9,41.4,43.3],[108.7,41.3,43.4],[110.3,41.1,43.4],[111.3,41.1,43.5],[112.3,41,43.5],[113.3,40.9,43.6],[114.3,40.8,43.6],[115.3,40.7,43.6],[116.3,40.6,43.6],[117.3,40.5,43.6],[118.3,40.4,43.6],[119.3,40.3,43.6],[120.3,40.2,43.6],[121.3,40.1,43.5],[122.3,40,43.4],[123.3,39.9,43.3],[124.2,39.7,43.2],[125.2,39.6,43.1],[126.2,39.5,43],[127.2,39.3,42.8],[128.2,39.2,42.7],[129.1,39.1,42.5],[130.1,38.9,42.3],[131.1,38.8,42.1],[132,38.6,41.9],[133,38.4,41.6],[134,38.3,41.4],[134.9,38.1,41.2],[135.9,37.9,40.9],[136.8,37.8,40.7],[137.8,37.6,40.4],[138.7,37.4,40.2],[139.7,37.3,39.9],[140.6,37.1,39.7],[141.6,36.9,39.4],[142.5,36.8,39.2],[143.5,36.6,38.9],[144.4,36.4,38.7],[145.4,36.3,38.4],[146.4,36.1,38.2],[147.3,35.9,37.9],[148.3,35.8,37.7],[149.2,35.6,37.4],[150.2,35.4,37.2],[151.1,35.3,36.9],[152.1,35.1,36.7],[153,35,36.4],[154,34.8,36.2],[154.9,34.6,35.9],[155.9,34.5,35.7],[156.9,34.3,35.4],[157.8,34.1,35.2],[158.8,34,34.9],[159.7,33.8,34.7],[160.7,33.6,34.4],[161.6,33.5,34.2],[162.6,33.3,33.9],[163.5,33.1,33.7],[164.5,33,33.4],[165.4,32.8,33.2],[166.4,32.6,32.9],[167.3,32.5,32.7],[168.3,32.3,32.4],[169.3,32.1,32.2]],[[-59,52.4,30],[-58,52.4,30],[-57,52.4,30],[-56,52.4,30],[-55,52.4,30],[-54,52.4,30],[-53,52.4,30],[-52,52.4,30],[-51,52.4,30],[-50,52.4,30],[-49,52.4,30],[-48,52.4,30],[-47,52.4,30],[-46,52.4,30],[-45,52.4,30],[-44,52.4,30],[-43,52.4,30],[-42,52.4,30],[-41,52.4,30],[-40,52.4,30],[-39,52.4,30],[-38,52.4,30],[-37,52.4,30],[-36,52.4,30],[-35,52.4,30],[-34,52.4,30],[-33,52.4,30],[-32,52.4,30],[-31,52.4,30],[-30,52.4,30],[-29,52.4,30],[-28,52.4,30],[-27,52.4,30],[-26,52.4,30],[-25,52.4,30],[-24,52.4,30],[-23,52.4,30],[-22,52.4,30],[-21,52.4,30],[-20,52.4,30],[-19,52.4,30],[-18,52.4,30],[-17,52.4,30],[-16,52.4,30],[-15,52.4,30],[-14,52.4,30],[-13,52.4,30],[-12,52.4,30],[-11,52.4,30],[-10,52.4,30],[-9,52.4,30],[-8,52.4,30],[-7,52.4,30],[-6,52.4,30],[-5,52.4,30],[-4,52.4,30],[-3,52.4,30],[-2,52.4,30],[-1,52.4,30],[0,52.4,30],[1,52.4,30],[2,52.4,30],[3,52.4,30],[4,52.4,30],[5,52.4,30],[6,52.4,30],[7,52.4,30],[8,52.4,30],[9,52.4,30],[10,52.4,30],[11,52.4,30],[12,52.4,30],[13,52.4,30],[14,52.4,30],[15,52.4,30],[16,52.4,30],[17,52.4,30],[18,52.4,30],[19,52.4,30],[20,52.4,30],[21,52.4,30],[22,52.4,30],[23,52.4,30],[24,52.4,30],[25,52.4,30],[26,52.4,30],[27,52.4,30],[28,52.4,30],[29,52.4,30],[30,52.4,30],[31,52.4,30],[32,52.4,30],[33,52.3,30],[34,52.3,30],[35,52.2,30],[36,52,30],[36.9,51.7,30],[37.9,51.5,30],[38.8,51.2,30],[39.8,50.7,30],[40.7,50.3,30],[41.5,49.8,30],[42.3,49.2,30],[43.2,48.7,30],[43.9,48,30],[44.6,47.3,30],[45.3,46.6,30],[45.9,45.8,30],[46.5,45,30],[47.1,44.2,30],[47.7,43.4,30],[48.2,42.5,30],[48.7,41.7,30],[49.2,40.8,30],[49.8,40,30],[50.3,39.1,30],[50.8,38.3,30],[51.4,37.4,30],[52,36.6,30],[52.6,35.8,30],[53.2,35.1,30],[54,34.4,30],[54.8,33.8,30],[55.7,33.5,30],[56.7,33.3,30],[57.7,33.4,30],[58.7,33.6,30],[59.6,34,30],[60.9,34.8,30],[62.3,35.9,30],[63.6,37.1,30],[65,38.3,30],[66.3,39.5,30.1],[67.6,40.7,30.4],[68.9,41.8,31],[70.1,42.7,31.9],[71.2,43.5,33.1],[72.2,44.1,34.5],[73,44.5,36],[73.9,44.9,37.6],[74.9,45.2,39],[76.2,45.4,40.2],[77.7,45.6,41.2],[79.4,45.6,41.8],[81.2,45.5,42.1],[82.9,45.4,42.3],[84.7,45.3,42.4],[86.5,45.1,42.4],[88.3,45,42.5],[90.1,44.8,42.6],[91.9,44.7,42.7],[93.7,44.5,42.7],[95.5,44.4,42.8],[97.3,44.2,42.9],[99.1,44.1,43],[100.9,43.9,43],[102.7,43.8,43.1],[104.4,43.6,43.2],[106.2,43.5,43.3],[108,43.3,43.3],[109.8,43.2,43.4],[111,43.1,43.5],[111.9,43,43.5],[112.9,42.9,43.5],[113.9,42.8,43.6],[114.9,42.7,43.6],[115.9,42.7,43.6],[116.9,42.6,43.6],[117.9,42.5,43.6],[118.9,42.4,43.6],[119.9,42.3,43.5],[120.9,42.2,43.4],[121.9,42,43.3],[122.9,41.9,43.2],[123.9,41.8,43.1],[124.8,41.7,43],[125.8,41.5,42.8],[126.8,41.4,42.6],[127.8,41.3,42.4],[128.7,41.1,42.2],[129.7,41,42],[130.6,40.8,41.7],[131.6,40.7,41.5],[132.5,40.5,41.2],[133.5,40.3,40.9],[134.4,40.2,40.6],[135.4,40,40.3],[136.3,39.9,40],[137.2,39.7,39.7],[138.2,39.5,39.4],[139.1,39.4,39.1],[140.1,39.2,38.8],[141,39,38.5],[141.9,38.9,38.2],[142.9,38.7,37.8],[143.8,38.6,37.5],[144.7,38.4,37.2],[145.7,38.2,36.9],[146.6,38.1,36.6],[147.6,37.9,36.3],[148.5,37.7,36],[149.4,37.6,35.7],[150.4,37.4,35.4],[151.3,37.3,35.1],[152.2,37.1,34.8],[153.2,36.9,34.5],[154.1,36.8,34.2],[155.1,36.6,33.9],[156,36.4,33.6],[156.9,36.3,33.3],[157.9,36.1,33],[158.8,35.9,32.6],[159.8,35.8,32.3],[160.7,35.6,32],[161.6,35.5,31.7],[162.6,35.3,31.4],[163.5,35.1,31.1],[164.4,35,30.8],[165.4,34.8,30.5],[166.3,34.6,30.2],[167.3,34.5,29.9],[168.2,34.3,29.6],[169.1,34.2,29.3]],[[-59,52.4,44],[-58,52.4,44],[-57,52.4,44],[-56,52.4,44],[-55,52.4,44],[-54,52.4,44],[-53,52.4,44],[-52,52.4,44],[-51,52.4,44],[-50,52.4,44],[-49,52.4,44],[-48,52.4,44],[-47,52.4,44],[-46,52.4,44],[-45,52.4,44],[-44,52.4,44],[-43,52.4,44],[-42,52.4,44],[-41,52.4,44],[-40,52.4,44],[-39,52.4,44],[-38,52.4,44],[-37,52.4,44],[-36,52.4,44],[-35,52.4,44],[-34,52.4,44],[-33,52.4,44],[-32,52.4,44],[-31,52.4,44],[-30,52.4,44],[-29,52.4,44],[-28,52.4,44],[-27,52.4,44],[-26,52.4,44],[-25,52.4,44],[-24,52.4,44],[-23,52.4,44],[-22,52.4,44],[-21,52.4,44],[-20,52.4,44],[-19,52.4,44],[-18,52.4,44],[-17,52.4,44],[-16,52.4,44],[-15,52.4,44],[-14,52.4,44],[-13,52.4,44],[-12,52.4,44],[-11,52.4,44],[-10,52.4,44],[-9,52.4,44],[-8,52.4,44],[-7,52.4,44],[-6,52.4,44],[-5,52.4,44],[-4,52.4,44],[-3,52.4,44],[-2,52.4,44],[-1,52.4,44],[0,52.4,44],[1,52.4,44],[2,52.4,44],[3,52.4,44],[4,52.4,44],[5,52.4,44],[6,52.4,44],[7,52.4,44],[8,52.4,44],[9,52.4,44],[10,52.4,44],[11,52.4,44],[12,52.4,44],[13,52.4,44],[14,52.4,44],[15,52.4,44],[16,52.4,44],[17,52.4,44],[18,52.4,44],[19,52.4,44],[20,52.4,44],[21,52.4,44],[22,52.4,44],[23,52.4,44],[24,52.4,44],[25,52.4,44],[26,52.4,44],[27,52.4,44],[28,52.4,44],[29,52.4,44],[30,52.4,44],[31,52.4,44],[32,52.4,44],[33,52.3,44],[34,52.3,43.9],[35,52.2,43.9],[36,52,43.8],[36.9,51.8,43.7],[37.9,51.6,43.6],[38.8,51.2,43.5],[39.7,50.8,43.3],[40.6,50.5,43.1],[41.5,49.9,42.9],[42.3,49.4,42.7],[43.1,48.9,42.5],[43.8,48.2,42.2],[44.5,47.5,41.9],[45.2,46.9,41.6],[45.7,46.1,41.3],[46.3,45.4,40.9],[46.9,44.6,40.6],[47.4,43.8,40.2],[47.9,43,39.9],[48.4,42.2,39.5],[48.9,41.4,39.2],[49.4,40.6,38.9],[49.8,39.8,38.5],[50.3,39,38.2],[50.8,38.3,37.8],[51.3,37.5,37.5],[51.9,36.7,37.1],[52.4,35.9,36.7],[53,35.2,36.4],[53.7,34.6,36],[54.4,34,35.6],[55.2,33.6,35.1],[56,33.4,34.7],[56.9,33.3,34.3],[57.8,33.3,33.9],[58.7,33.6,33.5],[59.6,34,33.2],[60.9,34.7,32.8],[62.2,35.8,32.3],[63.5,37,31.9],[64.8,38.2,31.6],[66.1,39.4,31.2],[67.4,40.6,31.2],[68.7,41.8,31.4],[70,42.9,32],[71.1,43.9,33],[72.1,44.7,34.3],[72.9,45.4,35.8],[73.7,46,37.2],[74.7,46.6,38.7],[75.9,47,39.9],[77.3,47.4,40.9],[78.9,47.5,41.6],[80.7,47.6,42.1],[82.5,47.5,42.3],[84.3,47.3,42.3],[86,47.2,42.4],[87.8,47,42.5],[89.6,46.9,42.6],[91.4,46.7,42.6],[93.2,46.6,42.7],[95,46.4,42.8],[96.8,46.3,42.9],[98.6,46.1,42.9],[100.4,46,43],[102.2,45.8,43.1],[104,45.7,43.2],[105.8,45.5,43.2],[107.6,45.4,43.3],[109.3,45.2,43.4],[110.7,45.1,43.4],[111.7,45,43.5],[112.7,44.9,43.5],[113.7,44.9,43.6],[114.7,44.8,43.6],[115.7,44.7,43.6],[116.6,44.6,43.7],[117.6,44.5,43.7],[118.6,44.4,43.7],[119.6,44.3,43.7],[120.6,44.2,43.7],[121.6,44.1,43.6],[122.6,43.9,43.6],[123.6,43.8,43.6],[124.6,43.7,43.5],[125.6,43.6,43.5],[126.6,43.4,43.4],[127.6,43.3,43.4],[128.5,43.1,43.3],[129.5,43,43.2],[130.5,42.8,43.1],[131.5,42.7,43],[132.5,42.5,42.9],[133.5,42.4,42.8],[134.4,42.2,42.6],[135.4,42,42.5],[136.4,41.8,42.4],[137.4,41.7,42.3],[138.3,41.5,42.1],[139.3,41.3,42],[140.3,41.2,41.9],[141.3,41,41.7],[142.3,40.8,41.6],[143.2,40.7,41.5],[144.2,40.5,41.4],[145.2,40.3,41.2],[146.2,40.1,41.1],[147.1,40,41],[148.1,39.8,40.9],[149.1,39.6,40.7],[150.1,39.5,40.6],[151,39.3,40.5],[152,39.1,40.3],[153,39,40.2],[154,38.8,40.1],[155,38.6,40],[155.9,38.4,39.8],[156.9,38.3,39.7],[157.9,38.1,39.6],[158.9,37.9,39.5],[159.8,37.8,39.3],[160.8,37.6,39.2],[161.8,37.4,39.1],[162.8,37.3,38.9],[163.7,37.1,38.8],[164.7,36.9,38.7],[165.7,36.7,38.6],[166.7,36.6,38.4],[167.7,36.4,38.3],[168.6,36.2,38.2],[169.6,36.1,38.1]],[[-59,76.8,18],[-58,76.8,18],[-57,76.8,18],[-56,76.8,18],[-55,76.8,18],[-54,76.8,18],[-53,76.8,18],[-52,76.8,18],[-51,76.8,18],[-50,76.8,18],[-49,76.8,18],[-48,76.8,18],[-47,76.8,18],[-46,76.8,18],[-45,76.8,18],[-44,76.8,18],[-43,76.8,18],[-42,76.8,18],[-41,76.8,18],[-40,76.8,18],[-39,76.8,18],[-38,76.8,18],[-37,76.8,18],[-36,76.8,18],[-35,76.8,18],[-34,76.8,18],[-33,76.8,18],[-32,76.8,18],[-31,76.8,18],[-30,76.8,18],[-29,76.8,18],[-28,76.8,18],[-27,76.8,18],[-26,76.8,18],[-25,76.8,18],[-24,76.8,18],[-23,76.8,18],[-22,76.8,18],[-21,76.8,18],[-20,76.8,18],[-19,76.8,18],[-18,76.8,18],[-17,76.8,18],[-16,76.8,18],[-15,76.8,18],[-14,76.8,18],[-13,76.8,18],[-12,76.8,18],[-11,76.8,18],[-10,76.8,18],[-9,76.8,18],[-8,76.8,18],[-7,76.8,18],[-6,76.8,18],[-5,76.8,18],[-4,76.8,18],[-3,76.8,18],[-2,76.8,18],[-1,76.8,18],[0,76.8,18],[1,76.8,18],[2,76.8,18],[3,76.8,18],[4,76.8,18],[5,76.8,18],[6,76.8,18],[7,76.8,18],[8,76.8,18],[9,76.8,18],[10,76.8,18],[11,76.8,18],[12,76.8,18],[13,76.8,18],[14,76.8,18],[15,76.8,18],[16,76.8,18],[17,76.8,18],[18,76.8,18],[19,76.8,18],[20,76.8,18],[21,76.8,18],[22,76.8,18],[23,76.8,18],[24,76.8,18],[25,76.8,18],[26,76.8,18],[27,76.8,18],[28,76.8,18],[29,76.8,18],[30,76.8,18],[31,76.8,18],[32,76.8,18],[33,76.8,18],[34,76.8,18],[35,76.8,18],[36,76.8,18.1],[37,76.8,18.1],[38,76.7,18.2],[39,76.7,18.4],[40,76.6,18.5],[40.9,76.5,18.8],[41.9,76.5,19],[42.8,76.4,19.3],[43.8,76.3,19.6],[44.7,76.1,20],[45.6,76,20.4],[46.5,75.9,20.8],[47.4,75.7,21.3],[48.2,75.5,21.8],[49.1,75.4,22.3],[49.9,75.2,22.8],[50.8,75,23.2],[51.6,74.8,23.7],[52.5,74.5,24.2],[53.3,74.2,24.6],[54.2,73.8,25],[55,73.4,25.4],[55.8,73,25.8],[56.6,72.6,26.2],[57.4,72.1,26.5],[58.2,71.5,26.8],[59,71,27.1],[59.8,70.4,27.3],[61,69.3,27.7],[62.3,68.1,28],[63.6,66.9,28.4],[64.9,65.7,28.7],[66.2,64.5,29.1],[67.4,63.4,29.6],[68.7,62.3,30.4],[69.8,61.3,31.3],[70.8,60.4,32.5],[71.8,59.5,33.8],[72.6,58.8,35.2],[73.4,58.2,36.7],[74.2,57.6,38.2],[75.4,57.1,39.5],[76.7,56.7,40.6],[78.3,56.5,41.4],[80,56.4,41.9],[81.8,56.5,42.2],[83.6,56.6,42.3],[85.4,56.8,42.4],[87.2,56.9,42.5],[89,57.1,42.5],[90.8,57.2,42.6],[92.6,57.4,42.7],[94.3,57.5,42.8],[96.1,57.7,42.8],[97.9,57.8,42.9],[99.7,58,43],[101.5,58.1,43.1],[103.3,58.3,43.1],[105.1,58.4,43.2],[106.9,58.6,43.3],[108.7,58.7,43.4],[110.3,58.9,43.4],[111.3,58.9,43.5],[112.3,59,43.5],[113.3,59.1,43.6],[114.3,59.2,43.6],[115.3,59.3,43.6],[116.3,59.4,43.6],[117.3,59.5,43.7],[118.3,59.6,43.6],[119.3,59.7,43.6],[120.3,59.8,43.6],[121.3,59.9,43.6],[122.2,60,43.5],[123.2,60.1,43.5],[124.2,60.3,43.4],[125.2,60.4,43.3],[126.2,60.5,43.2],[127.2,60.7,43.1],[128.2,60.8,43],[129.1,60.9,42.8],[130.1,61.1,42.7],[131.1,61.3,42.6],[132.1,61.4,42.4],[133,61.6,42.2],[134,61.7,42],[135,61.9,41.9],[135.9,62.1,41.7],[136.9,62.2,41.5],[137.9,62.4,41.3],[138.9,62.6,41.1],[139.8,62.8,40.9],[140.8,62.9,40.7],[141.8,63.1,40.5],[142.7,63.3,40.3],[143.7,63.4,40.1],[144.7,63.6,40],[145.6,63.8,39.8],[146.6,63.9,39.6],[147.6,64.1,39.4],[148.5,64.3,39.2],[149.5,64.4,39],[150.5,64.6,38.8],[151.4,64.8,38.6],[152.4,64.9,38.4],[153.4,65.1,38.3],[154.3,65.3,38.1],[155.3,65.4,37.9],[156.3,65.6,37.7],[157.2,65.8,37.5],[158.2,65.9,37.3],[159.2,66.1,37.1],[160.1,66.3,36.9],[161.1,66.5,36.7],[162.1,66.6,36.6],[163,66.8,36.4],[164,67,36.2],[165,67.1,36],[165.9,67.3,35.8],[166.9,67.5,35.6],[167.9,67.6,35.4],[168.8,67.8,35.2],[169.8,68,35]],[[-59,76.8,30],[-58,76.8,30],[-57,76.8,30],[-56,76.8,30],[-55,76.8,30],[-54,76.8,30],[-53,76.8,30],[-52,76.8,30],[-51,76.8,30],[-50,76.8,30],[-49,76.8,30],[-48,76.8,30],[-47,76.8,30],[-46,76.8,30],[-45,76.8,30],[-44,76.8,30],[-43,76.8,30],[-42,76.8,30],[-41,76.8,30],[-40,76.8,30],[-39,76.8,30],[-38,76.8,30],[-37,76.8,30],[-36,76.8,30],[-35,76.8,30],[-34,76.8,30],[-33,76.8,30],[-32,76.8,30],[-31,76.8,30],[-30,76.8,30],[-29,76.8,30],[-28,76.8,30],[-27,76.8,30],[-26,76.8,30],[-25,76.8,30],[-24,76.8,30],[-23,76.8,30],[-22,76.8,30],[-21,76.8,30],[-20,76.8,30],[-19,76.8,30],[-18,76.8,30],[-17,76.8,30],[-16,76.8,30],[-15,76.8,30],[-14,76.8,30],[-13,76.8,30],[-12,76.8,30],[-11,76.8,30],[-10,76.8,30],[-9,76.8,30],[-8,76.8,30],[-7,76.8,30],[-6,76.8,30],[-5,76.8,30],[-4,76.8,30],[-3,76.8,30],[-2,76.8,30],[-1,76.8,30],[0,76.8,30],[1,76.8,30],[2,76.8,30],[3,76.8,30],[4,76.8,30],[5,76.8,30],[6,76.8,30],[7,76.8,30],[8,76.8,30],[9,76.8,30],[10,76.8,30],[11,76.8,30],[12,76.8,30],[13,76.8,30],[14,76.8,30],[15,76.8,30],[16,76.8,30],[17,76.8,30],[18,76.8,30],[19,76.8,30],[20,76.8,30],[21,76.8,30],[22,76.8,30],[23,76.8,30],[24,76.8,30],[25,76.8,30],[26,76.8,30],[27,76.8,30],[28,76.8,30],[29,76.8,30],[30,76.8,30],[31,76.8,30],[32,76.8,30],[33,76.8,30],[34,76.8,30],[35,76.8,30],[36,76.8,30],[37,76.8,30],[38,76.8,30],[39,76.7,30],[40,76.6,30],[41,76.6,30],[42,76.5,30],[43,76.4,30],[44,76.3,30],[45,76.1,30],[46,76,30],[46.9,75.8,30],[47.9,75.6,30],[48.9,75.4,30],[49.9,75.2,30],[50.9,75,30],[51.8,74.7,30],[52.8,74.4,30],[53.7,74.1,30],[54.6,73.7,30],[55.5,73.3,30],[56.4,72.8,30],[57.3,72.3,30],[58.1,71.7,30],[58.9,71.1,30],[59.7,70.5,30],[60.8,69.6,30],[62.1,68.4,30],[63.4,67.1,30],[64.7,65.9,30],[66,64.7,30.1],[67.4,63.5,30.3],[68.7,62.4,30.8],[69.9,61.4,31.7],[71,60.6,32.8],[72,60,34.2],[72.9,59.6,35.7],[73.7,59.2,37.3],[74.7,58.8,38.7],[76,58.6,40],[77.4,58.4,41],[79.1,58.4,41.7],[80.8,58.4,42.1],[82.6,58.6,42.3],[84.4,58.7,42.4],[86.2,58.8,42.4],[88,59,42.5],[89.8,59.1,42.6],[91.6,59.3,42.6],[93.4,59.4,42.7],[95.2,59.6,42.8],[97,59.7,42.9],[98.7,59.9,42.9],[100.5,60,43],[102.3,60.2,43.1],[104.1,60.3,43.2],[105.9,60.5,43.2],[107.7,60.6,43.3],[109.5,60.8,43.4],[110.8,60.9,43.4],[111.8,61,43.5],[112.8,61.1,43.5],[113.8,61.1,43.6],[114.8,61.2,43.6],[115.7,61.3,43.6],[116.7,61.4,43.6],[117.7,61.5,43.6],[118.7,61.6,43.6],[119.7,61.7,43.6],[120.7,61.8,43.5],[121.7,61.9,43.5],[122.7,62.1,43.4],[123.7,62.2,43.3],[124.7,62.3,43.2],[125.7,62.4,43],[126.6,62.6,42.9],[127.6,62.7,42.8],[128.6,62.9,42.6],[129.6,63,42.4],[130.5,63.2,42.2],[131.5,63.3,42],[132.5,63.5,41.8],[133.4,63.6,41.5],[134.4,63.8,41.3],[135.3,64,41],[136.3,64.1,40.8],[137.2,64.3,40.5],[138.2,64.5,40.3],[139.1,64.6,40],[140.1,64.8,39.8],[141.1,65,39.6],[142,65.1,39.3],[143,65.3,39.1],[143.9,65.5,38.8],[144.9,65.6,38.6],[145.8,65.8,38.3],[146.8,66,38.1],[147.7,66.1,37.8],[148.7,66.3,37.6],[149.6,66.5,37.3],[150.6,66.6,37.1],[151.5,66.8,36.8],[152.5,67,36.6],[153.5,67.1,36.3],[154.4,67.3,36.1],[155.4,67.5,35.8],[156.3,67.6,35.6],[157.3,67.8,35.3],[158.2,68,35.1],[159.2,68.1,34.8],[160.1,68.3,34.6],[161.1,68.5,34.3],[162,68.6,34.1],[163,68.8,33.8],[164,68.9,33.6],[164.9,69.1,33.3],[165.9,69.3,33.1],[166.8,69.4,32.8],[167.8,69.6,32.6],[168.7,69.8,32.3],[169.7,69.9,32.1]],[[-59,76.8,44],[-58,76.8,44],[-57,76.8,44],[-56,76.8,44],[-55,76.8,44],[-54,76.8,44],[-53,76.8,44],[-52,76.8,44],[-51,76.8,44],[-50,76.8,44],[-49,76.8,44],[-48,76.8,44],[-47,76.8,44],[-46,76.8,44],[-45,76.8,44],[-44,76.8,44],[-43,76.8,44],[-42,76.8,44],[-41,76.8,44],[-40,76.8,44],[-39,76.8,44],[-38,76.8,44],[-37,76.8,44],[-36,76.8,44],[-35,76.8,44],[-34,76.8,44],[-33,76.8,44],[-32,76.8,44],[-31,76.8,44],[-30,76.8,44],[-29,76.8,44],[-28,76.8,44],[-27,76.8,44],[-26,76.8,44],[-25,76.8,44],[-24,76.8,44],[-23,76.8,44],[-22,76.8,44],[-21,76.8,44],[-20,76.8,44],[-19,76.8,44],[-18,76.8,44],[-17,76.8,44],[-16,76.8,44],[-15,76.8,44],[-14,76.8,44],[-13,76.8,44],[-12,76.8,44],[-11,76.8,44],[-10,76.8,44],[-9,76.8,44],[-8,76.8,44],[-7,76.8,44],[-6,76.8,44],[-5,76.8,44],[-4,76.8,44],[-3,76.8,44],[-2,76.8,44],[-1,76.8,44],[0,76.8,44],[1,76.8,44],[2,76.8,44],[3,76.8,44],[4,76.8,44],[5,76.8,44],[6,76.8,44],[7,76.8,44],[8,76.8,44],[9,76.8,44],[10,76.8,44],[11,76.8,44],[12,76.8,44],[13,76.8,44],[14,76.8,44],[15,76.8,44],[16,76.8,44],[17,76.8,44],[18,76.8,44],[19,76.8,44],[20,76.8,44],[21,76.8,44],[22,76.8,44],[23,76.8,44],[24,76.8,44],[25,76.8,44],[26,76.8,44],[27,76.8,44],[28,76.8,44],[29,76.8,44],[30,76.8,44],[31,76.8,44],[32,76.8,44],[33,76.8,44],[34,76.8,44],[35,76.8,44],[36,76.8,43.9],[37,76.8,43.8],[38,76.7,43.7],[39,76.7,43.5],[39.9,76.6,43.3],[40.9,76.5,43.1],[41.9,76.5,42.8],[42.8,76.4,42.5],[43.7,76.3,42.1],[44.6,76.1,41.7],[45.5,76,41.3],[46.4,75.9,40.8],[47.2,75.7,40.3],[48.1,75.6,39.7],[48.9,75.4,39.2],[49.7,75.3,38.6],[50.5,75.1,38.1],[51.3,74.8,37.5],[52.1,74.6,37],[52.9,74.3,36.5],[53.8,74,36],[54.6,73.6,35.6],[55.4,73.2,35.1],[56.2,72.8,34.7],[57,72.3,34.3],[57.8,71.8,34],[58.5,71.3,33.6],[59.3,70.7,33.3],[60.1,70.1,33],[61.4,69,32.6],[62.7,67.8,32.2],[64,66.6,31.8],[65.3,65.4,31.4],[66.6,64.2,31.1],[68,63.1,31.1],[69.4,62,31.6],[70.7,61.3,32.5],[71.8,60.8,33.9],[72.7,60.6,35.4],[73.5,60.4,37],[74.5,60.3,38.5],[75.7,60.3,39.8],[77.2,60.2,40.9],[78.8,60.3,41.6],[80.5,60.4,42.1],[82.3,60.5,42.3],[84.1,60.7,42.3],[85.9,60.8,42.4],[87.7,61,42.5],[89.5,61.1,42.6],[91.3,61.3,42.6],[93.1,61.4,42.7],[94.9,61.6,42.8],[96.6,61.7,42.9],[98.4,61.9,42.9],[100.2,62,43],[102,62.2,43.1],[103.8,62.3,43.2],[105.6,62.5,43.2],[107.4,62.6,43.3],[109.2,62.8,43.4],[110.6,62.9,43.4],[111.6,63,43.5],[112.6,63,43.5],[113.6,63.1,43.6],[114.6,63.2,43.6],[115.6,63.3,43.6],[116.6,63.4,43.6],[117.6,63.5,43.6],[118.6,63.6,43.6],[119.5,63.7,43.5],[120.5,63.8,43.5],[121.5,63.9,43.4],[122.5,64,43.3],[123.5,64.2,43.2],[124.5,64.3,43],[125.5,64.4,42.9],[126.4,64.5,42.7],[127.4,64.7,42.5],[128.4,64.8,42.3],[129.3,65,42.1],[130.3,65.1,41.8],[131.3,65.3,41.6],[132.2,65.4,41.3],[133.1,65.6,41],[134.1,65.8,40.7],[135,65.9,40.4],[136,66.1,40.1],[136.9,66.2,39.8],[137.8,66.4,39.5],[138.8,66.6,39.2],[139.7,66.7,38.9],[140.7,66.9,38.6],[141.6,67.1,38.3],[142.5,67.2,38],[143.5,67.4,37.7],[144.4,67.5,37.3],[145.3,67.7,37],[146.3,67.9,36.7],[147.2,68,36.4],[148.2,68.2,36.1],[149.1,68.4,35.8],[150,68.5,35.5],[151,68.7,35.2],[151.9,68.9,34.9],[152.8,69,34.6],[153.8,69.2,34.3],[154.7,69.3,34],[155.7,69.5,33.7],[156.6,69.7,33.4],[157.5,69.8,33.1],[158.5,70,32.8],[159.4,70.2,32.5],[160.4,70.3,32.1],[161.3,70.5,31.8],[162.2,70.6,31.5],[163.2,70.8,31.2],[164.1,71,30.9],[165,71.1,30.6],[166,71.3,30.3],[166.9,71.5,30],[167.9,71.6,29.7],[168.8,71.8,29.4],[169.7,72,29.1]],[[-59,64.2,18],[-58,64.2,18],[-57,64.2,18],[-56,64.2,18],[-55,64.2,18],[-54,64.2,18],[-53,64.2,18],[-52,64.2,18],[-51,64.2,18],[-50,64.2,18],[-49,64.2,18],[-48,64.2,18],[-47,64.2,18],[-46,64.2,18],[-45,64.2,18],[-44,64.2,18],[-43,64.2,18],[-42,64.2,18],[-41,64.2,18],[-40,64.2,18],[-39,64.2,18],[-38,64.2,18],[-37,64.2,18],[-36,64.2,18],[-35,64.2,18],[-34,64.2,18],[-33,64.2,18],[-32,64.2,18],[-31,64.2,18],[-30,64.2,18],[-29,64.2,18],[-28,64.2,18],[-27,64.2,18],[-26,64.2,18],[-25,64.2,18],[-24,64.2,18],[-23,64.2,18],[-22,64.2,18],[-21,64.2,18],[-20,64.2,18],[-19,64.2,18],[-18,64.2,18],[-17,64.2,18],[-16,64.2,18],[-15,64.2,18],[-14,64.2,18],[-13,64.2,18],[-12,64.2,18],[-11,64.2,18],[-10,64.2,18],[-9,64.2,18],[-8,64.2,18],[-7,64.2,18],[-6,64.2,18],[-5,64.2,18],[-4,64.2,18],[-3,64.2,18],[-2,64.2,18],[-1,64.2,18],[0,64.2,18],[1,64.2,18],[2,64.2,18],[3,64.2,18],[4,64.2,18],[5,64.2,18],[6,64.2,18],[7,64.2,18],[8,64.2,18],[9,64.2,18],[10,64.2,18],[11,64.2,18],[12,64.2,18],[13,64.2,18],[14,64.2,18],[15,64.2,18],[16,64.2,18],[17,64.2,18],[18,64.2,18],[19,64.2,18],[20,64.2,18],[21,64.2,18],[22,64.2,18],[23,64.2,18],[24,64.2,18],[25,64.2,18],[26,64.2,18],[27,64.2,18],[28,64.2,18],[29,64.2,18],[30,64.2,18],[31,64.2,18],[32,64.2,18],[33,64.2,18],[34,64.2,18],[35,64.3,18.1],[36,64.3,18.1],[37,64.4,18.2],[38,64.6,18.3],[38.9,64.7,18.4],[39.9,64.9,18.6],[40.9,65.2,18.8],[41.8,65.4,19.1],[42.7,65.8,19.3],[43.6,66.1,19.6],[44.5,66.5,19.9],[45.3,66.9,20.3],[46.2,67.3,20.6],[46.9,67.8,21],[47.7,68.2,21.5],[48.5,68.7,21.9],[49.2,69.2,22.3],[49.9,69.7,22.8],[50.7,70.2,23.2],[51.5,70.6,23.7],[52.3,70.9,24.1],[53.2,71.2,24.5],[54.1,71.4,25],[55,71.4,25.4],[55.9,71.5,25.8],[56.8,71.3,26.2],[57.7,71,26.5],[58.6,70.7,26.9],[59.4,70.3,27.2],[60.4,69.7,27.5],[61.7,68.6,27.9],[63.1,67.5,28.2],[64.3,66.2,28.5],[65.6,65,28.9],[66.9,63.9,29.4],[68.2,62.7,30],[69.3,61.7,30.9],[70.4,60.7,32],[71.4,59.9,33.2],[72.2,59.1,34.6],[73,58.5,36.1],[73.9,57.9,37.5],[74.9,57.3,38.9],[76.2,56.9,40.1],[77.6,56.6,41.1],[79.3,56.5,41.7],[81.1,56.5,42.1],[82.8,56.6,42.3],[84.6,56.7,42.4],[86.4,56.9,42.4],[88.2,57,42.5],[90,57.2,42.6],[91.8,57.3,42.7],[93.6,57.5,42.7],[95.4,57.6,42.8],[97.2,57.8,42.9],[99,57.9,43],[100.8,58.1,43],[102.6,58.2,43.1],[104.3,58.4,43.2],[106.1,58.5,43.3],[107.9,58.7,43.3],[109.7,58.8,43.4],[110.9,58.9,43.5],[111.9,59,43.5],[112.9,59.1,43.5],[113.9,59.2,43.6],[114.9,59.2,43.6],[115.9,59.3,43.6],[116.9,59.4,43.7],[117.9,59.5,43.7],[118.8,59.6,43.7],[119.8,59.7,43.7],[120.8,59.8,43.7],[121.8,60,43.6],[122.8,60.1,43.6],[123.8,60.2,43.6],[124.8,60.3,43.5],[125.8,60.5,43.5],[126.8,60.6,43.4],[127.8,60.7,43.3],[128.8,60.9,43.3],[129.7,61,43.2],[130.7,61.2,43.1],[131.7,61.4,43],[132.7,61.5,42.9],[133.7,61.7,42.7],[134.6,61.9,42.6],[135.6,62,42.5],[136.6,62.2,42.4],[137.6,62.4,42.2],[138.5,62.5,42.1],[139.5,62.7,42],[140.5,62.9,41.8],[141.5,63,41.7],[142.5,63.2,41.6],[143.4,63.4,41.5],[144.4,63.5,41.3],[145.4,63.7,41.2],[146.4,63.9,41.1],[147.3,64.1,41],[148.3,64.2,40.8],[149.3,64.4,40.7],[150.3,64.6,40.6],[151.2,64.7,40.4],[152.2,64.9,40.3],[153.2,65.1,40.2],[154.2,65.2,40.1],[155.2,65.4,39.9],[156.1,65.6,39.8],[157.1,65.8,39.7],[158.1,65.9,39.6],[159.1,66.1,39.4],[160,66.3,39.3],[161,66.4,39.2],[162,66.6,39],[163,66.8,38.9],[164,66.9,38.8],[164.9,67.1,38.7],[165.9,67.3,38.5],[166.9,67.5,38.4],[167.9,67.6,38.3],[168.8,67.8,38.2],[169.8,68,38]],[[-59,64.2,30],[-58,64.2,30],[-57,64.2,30],[-56,64.2,30],[-55,64.2,30],[-54,64.2,30],[-53,64.2,30],[-52,64.2,30],[-51,64.2,30],[-50,64.2,30],[-49,64.2,30],[-48,64.2,30],[-47,64.2,30],[-46,64.2,30],[-45,64.2,30],[-44,64.2,30],[-43,64.2,30],[-42,64.2,30],[-41,64.2,30],[-40,64.2,30],[-39,64.2,30],[-38,64.2,30],[-37,64.2,30],[-36,64.2,30],[-35,64.2,30],[-34,64.2,30],[-33,64.2,30],[-32,64.2,30],[-31,64.2,30],[-30,64.2,30],[-29,64.2,30],[-28,64.2,30],[-27,64.2,30],[-26,64.2,30],[-25,64.2,30],[-24,64.2,30],[-23,64.2,30],[-22,64.2,30],[-21,64.2,30],[-20,64.2,30],[-19,64.2,30],[-18,64.2,30],[-17,64.2,30],[-16,64.2,30],[-15,64.2,30],[-14,64.2,30],[-13,64.2,30],[-12,64.2,30],[-11,64.2,30],[-10,64.2,30],[-9,64.2,30],[-8,64.2,30],[-7,64.2,30],[-6,64.2,30],[-5,64.2,30],[-4,64.2,30],[-3,64.2,30],[-2,64.2,30],[-1,64.2,30],[0,64.2,30],[1,64.2,30],[2,64.2,30],[3,64.2,30],[4,64.2,30],[5,64.2,30],[6,64.2,30],[7,64.2,30],[8,64.2,30],[9,64.2,30],[10,64.2,30],[11,64.2,30],[12,64.2,30],[13,64.2,30],[14,64.2,30],[15,64.2,30],[16,64.2,30],[17,64.2,30],[18,64.2,30],[19,64.2,30],[20,64.2,30],[21,64.2,30],[22,64.2,30],[23,64.2,30],[24,64.2,30],[25,64.2,30],[26,64.2,30],[27,64.2,30],[28,64.2,30],[29,64.2,30],[30,64.2,30],[31,64.2,30],[32,64.2,30],[33,64.2,30],[34,64.2,30],[35,64.2,30],[36,64.3,30],[37,64.3,30],[38,64.5,30],[39,64.6,30],[39.9,64.9,30],[40.9,65.1,30],[41.9,65.4,30],[42.8,65.7,30],[43.7,66.1,30],[44.7,66.5,30],[45.5,67,30],[46.4,67.4,30],[47.3,68,30],[48.1,68.5,30],[48.9,69.1,30],[49.8,69.6,30],[50.6,70.1,30],[51.5,70.6,30],[52.4,71,30],[53.4,71.3,30],[54.4,71.5,30],[55.3,71.6,30],[56.3,71.5,30],[57.3,71.3,30],[58.3,71,30],[59.2,70.5,30],[60,70,30],[61.4,69,30],[62.7,67.8,30],[64,66.6,30],[65.3,65.3,30],[66.7,64.1,30.1],[68,63,30.5],[69.3,61.9,31.2],[70.5,61,32.2],[71.5,60.3,33.5],[72.4,59.8,34.9],[73.2,59.4,36.5],[74.1,59,38],[75.2,58.7,39.4],[76.6,58.5,40.5],[78.2,58.4,41.4],[79.9,58.4,41.9],[81.7,58.5,42.2],[83.4,58.6,42.3],[85.2,58.8,42.4],[87,58.9,42.5],[88.8,59.1,42.5],[90.6,59.2,42.6],[92.4,59.4,42.7],[94.2,59.5,42.8],[96,59.7,42.8],[97.8,59.8,42.9],[99.6,60,43],[101.4,60.1,43.1],[103.2,60.3,43.1],[104.9,60.4,43.2],[106.7,60.6,43.3],[108.5,60.7,43.4],[110.2,60.9,43.4],[111.2,60.9,43.5],[112.2,61,43.5],[113.2,61.1,43.6],[114.2,61.2,43.6],[115.2,61.3,43.6],[116.2,61.4,43.6],[117.2,61.5,43.7],[118.2,61.6,43.6],[119.2,61.7,43.6],[120.2,61.8,43.6],[121.2,61.9,43.6],[122.2,62,43.5],[123.2,62.1,43.5],[124.2,62.2,43.4],[125.1,62.4,43.3],[126.1,62.5,43.2],[127.1,62.6,43.1],[128.1,62.8,43],[129.1,62.9,42.9],[130.1,63.1,42.7],[131,63.2,42.6],[132,63.4,42.4],[133,63.6,42.2],[133.9,63.7,42.1],[134.9,63.9,41.9],[135.9,64.1,41.7],[136.8,64.2,41.5],[137.8,64.4,41.3],[138.8,64.6,41.1],[139.7,64.7,40.9],[140.7,64.9,40.7],[141.7,65.1,40.5],[142.6,65.2,40.4],[143.6,65.4,40.2],[144.6,65.6,40],[145.6,65.7,39.8],[146.5,65.9,39.6],[147.5,66.1,39.4],[148.5,66.3,39.2],[149.4,66.4,39],[150.4,66.6,38.8],[151.4,66.8,38.6],[152.3,66.9,38.5],[153.3,67.1,38.3],[154.3,67.3,38.1],[155.2,67.4,37.9],[156.2,67.6,37.7],[157.2,67.8,37.5],[158.1,67.9,37.3],[159.1,68.1,37.1],[160.1,68.3,36.9],[161,68.4,36.8],[162,68.6,36.6],[163,68.8,36.4],[163.9,68.9,36.2],[164.9,69.1,36],[165.9,69.3,35.8],[166.8,69.4,35.6],[167.8,69.6,35.4],[168.8,69.8,35.2],[169.7,70,35.1]],[[-59,64.2,44],[-58,64.2,44],[-57,64.2,44],[-56,64.2,44],[-55,64.2,44],[-54,64.2,44],[-53,64.2,44],[-52,64.2,44],[-51,64.2,44],[-50,64.2,44],[-49,64.2,44],[-48,64.2,44],[-47,64.2,44],[-46,64.2,44],[-45,64.2,44],[-44,64.2,44],[-43,64.2,44],[-42,64.2,44],[-41,64.2,44],[-40,64.2,44],[-39,64.2,44],[-38,64.2,44],[-37,64.2,44],[-36,64.2,44],[-35,64.2,44],[-34,64.2,44],[-33,64.2,44],[-32,64.2,44],[-31,64.2,44],[-30,64.2,44],[-29,64.2,44],[-28,64.2,44],[-27,64.2,44],[-26,64.2,44],[-25,64.2,44],[-24,64.2,44],[-23,64.2,44],[-22,64.2,44],[-21,64.2,44],[-20,64.2,44],[-19,64.2,44],[-18,64.2,44],[-17,64.2,44],[-16,64.2,44],[-15,64.2,44],[-14,64.2,44],[-13,64.2,44],[-12,64.2,44],[-11,64.2,44],[-10,64.2,44],[-9,64.2,44],[-8,64.2,44],[-7,64.2,44],[-6,64.2,44],[-5,64.2,44],[-4,64.2,44],[-3,64.2,44],[-2,64.2,44],[-1,64.2,44],[0,64.2,44],[1,64.2,44],[2,64.2,44],[3,64.2,44],[4,64.2,44],[5,64.2,44],[6,64.2,44],[7,64.2,44],[8,64.2,44],[9,64.2,44],[10,64.2,44],[11,64.2,44],[12,64.2,44],[13,64.2,44],[14,64.2,44],[15,64.2,44],[16,64.2,44],[17,64.2,44],[18,64.2,44],[19,64.2,44],[20,64.2,44],[21,64.2,44],[22,64.2,44],[23,64.2,44],[24,64.2,44],[25,64.2,44],[26,64.2,44],[27,64.2,44],[28,64.2,44],[29,64.2,44],[30,64.2,44],[31,64.2,44],[32,64.2,44],[33,64.2,44],[34,64.2,44],[35,64.3,43.9],[36,64.3,43.9],[37,64.5,43.7],[38,64.6,43.6],[38.9,64.7,43.5],[39.9,65,43.2],[40.8,65.2,43],[41.8,65.4,42.8],[42.7,65.8,42.4],[43.6,66.1,42.1],[44.4,66.4,41.8],[45.2,66.8,41.4],[46.1,67.2,41],[46.8,67.7,40.5],[47.6,68.2,40],[48.3,68.6,39.6],[49,69.1,39.1],[49.7,69.6,38.6],[50.5,70,38.1],[51.2,70.5,37.6],[52,70.9,37.1],[52.9,71.1,36.6],[53.7,71.3,36.1],[54.6,71.4,35.6],[55.4,71.4,35.1],[56.3,71.4,34.7],[57.2,71.1,34.3],[58.1,70.9,33.9],[58.9,70.5,33.5],[59.8,70,33.2],[61.1,69.1,32.7],[62.4,68,32.3],[63.7,66.8,31.9],[65,65.6,31.5],[66.3,64.4,31.2],[67.7,63.3,31.1],[69.1,62.2,31.5],[70.4,61.4,32.3],[71.6,60.9,33.6],[72.5,60.6,35.1],[73.4,60.4,36.7],[74.3,60.3,38.2],[75.4,60.3,39.6],[76.8,60.2,40.7],[78.4,60.3,41.5],[80.2,60.4,42],[82,60.5,42.2],[83.7,60.6,42.3],[85.5,60.8,42.4],[87.3,60.9,42.5],[89.1,61.1,42.5],[90.9,61.2,42.6],[92.7,61.4,42.7],[94.5,61.5,42.8],[96.3,61.7,42.8],[98.1,61.8,42.9],[99.9,62,43],[101.7,62.1,43.1],[103.5,62.3,43.1],[105.3,62.4,43.2],[107,62.6,43.3],[108.8,62.7,43.4],[110.4,62.9,43.4],[111.4,62.9,43.5],[112.4,63,43.5],[113.4,63.1,43.6],[114.4,63.2,43.6],[115.4,63.3,43.6],[116.4,63.4,43.6],[117.4,63.5,43.6],[118.4,63.6,43.6],[119.4,63.7,43.6],[120.3,63.8,43.5],[121.3,63.9,43.5],[122.3,64,43.4],[123.3,64.1,43.3],[124.3,64.3,43.2],[125.3,64.4,43.1],[126.3,64.5,43],[127.3,64.7,42.8],[128.2,64.8,42.6],[129.2,65,42.5],[130.2,65.1,42.3],[131.1,65.3,42.1],[132.1,65.4,41.8],[133.1,65.6,41.6],[134,65.7,41.4],[135,65.9,41.1],[135.9,66.1,40.9],[136.9,66.2,40.6],[137.8,66.4,40.4],[138.8,66.6,40.1],[139.7,66.7,39.9],[140.7,66.9,39.6],[141.6,67.1,39.4],[142.6,67.2,39.1],[143.6,67.4,38.9],[144.5,67.6,38.6],[145.5,67.7,38.4],[146.4,67.9,38.2],[147.4,68.1,37.9],[148.3,68.2,37.7],[149.3,68.4,37.4],[150.2,68.6,37.2],[151.2,68.7,36.9],[152.1,68.9,36.7],[153.1,69.1,36.4],[154.1,69.2,36.2],[155,69.4,35.9],[156,69.6,35.7],[156.9,69.7,35.4],[157.9,69.9,35.2],[158.8,70.1,34.9],[159.8,70.2,34.7],[160.7,70.4,34.4],[161.7,70.6,34.2],[162.6,70.7,33.9],[163.6,70.9,33.7],[164.6,71.1,33.4],[165.5,71.2,33.2],[166.5,71.4,32.9],[167.4,71.6,32.7],[168.4,71.7,32.4],[169.3,71.9,32.2]],[[-59,51.6,18],[-58,51.6,18],[-57,51.6,18],[-56,51.6,18],[-55,51.6,18],[-54,51.6,18],[-53,51.6,18],[-52,51.6,18],[-51,51.6,18],[-50,51.6,18],[-49,51.6,18],[-48,51.6,18],[-47,51.6,18],[-46,51.6,18],[-45,51.6,18],[-44,51.6,18],[-43,51.6,18],[-42,51.6,18],[-41,51.6,18],[-40,51.6,18],[-39,51.6,18],[-38,51.6,18],[-37,51.6,18],[-36,51.6,18],[-35,51.6,18],[-34,51.6,18],[-33,51.6,18],[-32,51.6,18],[-31,51.6,18],[-30,51.6,18],[-29,51.6,18],[-28,51.6,18],[-27,51.6,18],[-26,51.6,18],[-25,51.6,18],[-24,51.6,18],[-23,51.6,18],[-22,51.6,18],[-21,51.6,18],[-20,51.6,18],[-19,51.6,18],[-18,51.6,18],[-17,51.6,18],[-16,51.6,18],[-15,51.6,18],[-14,51.6,18],[-13,51.6,18],[-12,51.6,18],[-11,51.6,18],[-10,51.6,18],[-9,51.6,18],[-8,51.6,18],[-7,51.6,18],[-6,51.6,18],[-5,51.6,18],[-4,51.6,18],[-3,51.6,18],[-2,51.6,18],[-1,51.6,18],[0,51.6,18],[1,51.6,18],[2,51.6,18],[3,51.6,18],[4,51.6,18],[5,51.6,18],[6,51.6,18],[7,51.6,18],[8,51.6,18],[9,51.6,18],[10,51.6,18],[11,51.6,18],[12,51.6,18],[13,51.6,18],[14,51.6,18],[15,51.6,18],[16,51.6,18],[17,51.6,18],[18,51.6,18],[19,51.6,18],[20,51.6,18],[21,51.6,18],[22,51.6,18],[23,51.6,18],[24,51.6,18],[25,51.6,18],[26,51.6,18],[27,51.6,18],[28,51.6,18],[29,51.6,18],[30,51.6,18],[31,51.6,18],[32,51.6,18],[33,51.7,18],[34,51.7,18.1],[35,51.8,18.1],[36,52,18.2],[36.9,52.2,18.2],[37.9,52.5,18.3],[38.8,52.8,18.5],[39.7,53.2,18.6],[40.7,53.6,18.7],[41.5,54.1,18.9],[42.3,54.6,19.1],[43.1,55.2,19.3],[43.8,55.8,19.6],[44.5,56.5,19.8],[45.2,57.2,20.1],[45.8,58,20.4],[46.3,58.7,20.7],[46.9,59.5,21],[47.4,60.3,21.3],[47.9,61.1,21.6],[48.4,61.9,21.9],[49,62.7,22.2],[49.5,63.5,22.5],[50,64.3,22.8],[50.5,65.1,23.1],[51,66,23.4],[51.5,66.8,23.7],[52,67.5,24],[52.6,68.3,24.3],[53.2,69,24.7],[53.9,69.6,25],[54.7,70.2,25.4],[55.5,70.5,25.7],[56.4,70.8,26.1],[57.4,70.7,26.5],[58.3,70.6,26.8],[59.2,70.2,27.1],[60.2,69.8,27.4],[61.6,68.7,27.8],[62.9,67.6,28.2],[64.2,66.4,28.5],[65.5,65.2,28.9],[66.8,64,29.3],[68,62.8,30],[69.2,61.8,30.8],[70.3,60.8,31.9],[71.3,60,33.1],[72.2,59.2,34.5],[73,58.5,35.9],[73.8,57.9,37.4],[74.8,57.4,38.8],[76,56.9,40],[77.5,56.6,41],[79.1,56.5,41.7],[80.9,56.5,42.1],[82.7,56.6,42.3],[84.5,56.7,42.4],[86.3,56.9,42.4],[88,57,42.5],[89.8,57.2,42.6],[91.6,57.3,42.7],[93.4,57.5,42.7],[95.2,57.6,42.8],[97,57.8,42.9],[98.8,57.9,42.9],[100.6,58,43],[102.4,58.2,43.1],[104.2,58.3,43.2],[106,58.5,43.2],[107.8,58.6,43.3],[109.6,58.8,43.4],[110.8,58.9,43.4],[111.8,59,43.5],[112.8,59.1,43.5],[113.8,59.1,43.6],[114.8,59.2,43.6],[115.8,59.3,43.6],[116.8,59.4,43.6],[117.8,59.5,43.6],[118.7,59.6,43.6],[119.7,59.7,43.5],[120.7,59.8,43.5],[121.7,59.9,43.4],[122.7,60.1,43.3],[123.7,60.2,43.1],[124.7,60.3,43],[125.7,60.4,42.8],[126.6,60.6,42.7],[127.6,60.7,42.5],[128.6,60.9,42.2],[129.5,61,42],[130.5,61.2,41.8],[131.4,61.3,41.5],[132.4,61.5,41.2],[133.3,61.6,41],[134.3,61.8,40.7],[135.2,61.9,40.3],[136.1,62.1,40],[137.1,62.3,39.7],[138,62.4,39.4],[139,62.6,39.1],[139.9,62.8,38.8],[140.8,62.9,38.5],[141.8,63.1,38.2],[142.7,63.3,37.9],[143.7,63.4,37.6],[144.6,63.6,37.3],[145.5,63.7,37],[146.5,63.9,36.7],[147.4,64.1,36.4],[148.3,64.2,36.1],[149.3,64.4,35.8],[150.2,64.6,35.5],[151.2,64.7,35.1],[152.1,64.9,34.8],[153,65,34.5],[154,65.2,34.2],[154.9,65.4,33.9],[155.8,65.5,33.6],[156.8,65.7,33.3],[157.7,65.9,33],[158.7,66,32.7],[159.6,66.2,32.4],[160.5,66.4,32.1],[161.5,66.5,31.8],[162.4,66.7,31.5],[163.4,66.8,31.2],[164.3,67,30.9],[165.2,67.2,30.6],[166.2,67.3,30.3],[167.1,67.5,29.9],[168,67.7,29.6],[169,67.8,29.3],[169.9,68,29]],[[-59,51.6,30],[-58,51.6,30],[-57,51.6,30],[-56,51.6,30],[-55,51.6,30],[-54,51.6,30],[-53,51.6,30],[-52,51.6,30],[-51,51.6,30],[-50,51.6,30],[-49,51.6,30],[-48,51.6,30],[-47,51.6,30],[-46,51.6,30],[-45,51.6,30],[-44,51.6,30],[-43,51.6,30],[-42,51.6,30],[-41,51.6,30],[-40,51.6,30],[-39,51.6,30],[-38,51.6,30],[-37,51.6,30],[-36,51.6,30],[-35,51.6,30],[-34,51.6,30],[-33,51.6,30],[-32,51.6,30],[-31,51.6,30],[-30,51.6,30],[-29,51.6,30],[-28,51.6,30],[-27,51.6,30],[-26,51.6,30],[-25,51.6,30],[-24,51.6,30],[-23,51.6,30],[-22,51.6,30],[-21,51.6,30],[-20,51.6,30],[-19,51.6,30],[-18,51.6,30],[-17,51.6,30],[-16,51.6,30],[-15,51.6,30],[-14,51.6,30],[-13,51.6,30],[-12,51.6,30],[-11,51.6,30],[-10,51.6,30],[-9,51.6,30],[-8,51.6,30],[-7,51.6,30],[-6,51.6,30],[-5,51.6,30],[-4,51.6,30],[-3,51.6,30],[-2,51.6,30],[-1,51.6,30],[0,51.6,30],[1,51.6,30],[2,51.6,30],[3,51.6,30],[4,51.6,30],[5,51.6,30],[6,51.6,30],[7,51.6,30],[8,51.6,30],[9,51.6,30],[10,51.6,30],[11,51.6,30],[12,51.6,30],[13,51.6,30],[14,51.6,30],[15,51.6,30],[16,51.6,30],[17,51.6,30],[18,51.6,30],[19,51.6,30],[20,51.6,30],[21,51.6,30],[22,51.6,30],[23,51.6,30],[24,51.6,30],[25,51.6,30],[26,51.6,30],[27,51.6,30],[28,51.6,30],[29,51.6,30],[30,51.6,30],[31,51.6,30],[32,51.6,30],[33,51.7,30],[34,51.7,30],[35,51.8,30],[36,52,30],[36.9,52.3,30],[37.9,52.5,30],[38.8,52.8,30],[39.8,53.3,30],[40.7,53.7,30],[41.5,54.2,30],[42.3,54.8,30],[43.2,55.3,30],[43.9,56,30],[44.6,56.7,30],[45.3,57.4,30],[45.9,58.2,30],[46.5,59,30],[47.1,59.8,30],[47.7,60.6,30],[48.2,61.5,30],[48.7,62.3,30],[49.2,63.2,30],[49.8,64,30],[50.3,64.9,30],[50.8,65.7,30],[51.4,66.6,30],[52,67.4,30],[52.6,68.2,30],[53.2,68.9,30],[54,69.6,30],[54.8,70.2,30],[55.7,70.5,30],[56.7,70.7,30],[57.7,70.6,30],[58.7,70.4,30],[59.6,70,30],[60.9,69.2,30],[62.3,68.1,30],[63.6,66.9,30],[65,65.7,30],[66.3,64.5,30.1],[67.6,63.3,30.4],[68.9,62.2,31],[70.1,61.3,31.9],[71.2,60.5,33.1],[72.2,59.9,34.5],[73,59.5,36],[73.9,59.1,37.6],[74.9,58.8,39],[76.2,58.6,40.2],[77.7,58.4,41.2],[79.4,58.4,41.8],[81.2,58.5,42.1],[82.9,58.6,42.3],[84.7,58.7,42.4],[86.5,58.9,42.4],[88.3,59,42.5],[90.1,59.2,42.6],[91.9,59.3,42.7],[93.7,59.5,42.7],[95.5,59.6,42.8],[97.3,59.8,42.9],[99.1,59.9,43],[100.9,60.1,43],[102.7,60.2,43.1],[104.4,60.4,43.2],[106.2,60.5,43.3],[108,60.7,43.3],[109.8,60.8,43.4],[111,60.9,43.5],[111.9,61,43.5],[112.9,61.1,43.5],[113.9,61.2,43.6],[114.9,61.3,43.6],[115.9,61.3,43.6],[116.9,61.4,43.7],[117.9,61.5,43.7],[118.9,61.6,43.7],[119.9,61.7,43.7],[120.9,61.8,43.7],[121.9,62,43.6],[122.9,62.1,43.6],[123.9,62.2,43.6],[124.9,62.3,43.5],[125.9,62.5,43.5],[126.8,62.6,43.4],[127.8,62.8,43.3],[128.8,62.9,43.3],[129.8,63.1,43.2],[130.8,63.2,43.1],[131.8,63.4,43],[132.7,63.5,42.8],[133.7,63.7,42.7],[134.7,63.9,42.6],[135.7,64,42.5],[136.7,64.2,42.3],[137.6,64.4,42.2],[138.6,64.5,42.1],[139.6,64.7,42],[140.6,64.9,41.8],[141.5,65.1,41.7],[142.5,65.2,41.6],[143.5,65.4,41.5],[144.5,65.6,41.3],[145.5,65.7,41.2],[146.4,65.9,41.1],[147.4,66.1,40.9],[148.4,66.2,40.8],[149.4,66.4,40.7],[150.3,66.6,40.6],[151.3,66.8,40.4],[152.3,66.9,40.3],[153.3,67.1,40.2],[154.2,67.3,40.1],[155.2,67.4,39.9],[156.2,67.6,39.8],[157.2,67.8,39.7],[158.2,67.9,39.5],[159.1,68.1,39.4],[160.1,68.3,39.3],[161.1,68.5,39.2],[162.1,68.6,39],[163,68.8,38.9],[164,69,38.8],[165,69.1,38.7],[166,69.3,38.5],[167,69.5,38.4],[167.9,69.6,38.3],[168.9,69.8,38.1],[169.9,70,38]],[[-59,51.6,44],[-58,51.6,44],[-57,51.6,44],[-56,51.6,44],[-55,51.6,44],[-54,51.6,44],[-53,51.6,44],[-52,51.6,44],[-51,51.6,44],[-50,51.6,44],[-49,51.6,44],[-48,51.6,44],[-47,51.6,44],[-46,51.6,44],[-45,51.6,44],[-44,51.6,44],[-43,51.6,44],[-42,51.6,44],[-41,51.6,44],[-40,51.6,44],[-39,51.6,44],[-38,51.6,44],[-37,51.6,44],[-36,51.6,44],[-35,51.6,44],[-34,51.6,44],[-33,51.6,44],[-32,51.6,44],[-31,51.6,44],[-30,51.6,44],[-29,51.6,44],[-28,51.6,44],[-27,51.6,44],[-26,51.6,44],[-25,51.6,44],[-24,51.6,44],[-23,51.6,44],[-22,51.6,44],[-21,51.6,44],[-20,51.6,44],[-19,51.6,44],[-18,51.6,44],[-17,51.6,44],[-16,51.6,44],[-15,51.6,44],[-14,51.6,44],[-13,51.6,44],[-12,51.6,44],[-11,51.6,44],[-10,51.6,44],[-9,51.6,44],[-8,51.6,44],[-7,51.6,44],[-6,51.6,44],[-5,51.6,44],[-4,51.6,44],[-3,51.6,44],[-2,51.6,44],[-1,51.6,44],[0,51.6,44],[1,51.6,44],[2,51.6,44],[3,51.6,44],[4,51.6,44],[5,51.6,44],[6,51.6,44],[7,51.6,44],[8,51.6,44],[9,51.6,44],[10,51.6,44],[11,51.6,44],[12,51.6,44],[13,51.6,44],[14,51.6,44],[15,51.6,44],[16,51.6,44],[17,51.6,44],[18,51.6,44],[19,51.6,44],[20,51.6,44],[21,51.6,44],[22,51.6,44],[23,51.6,44],[24,51.6,44],[25,51.6,44],[26,51.6,44],[27,51.6,44],[28,51.6,44],[29,51.6,44],[30,51.6,44],[31,51.6,44],[32,51.6,44],[33,51.7,44],[34,51.7,43.9],[35,51.8,43.9],[36,52,43.8],[36.9,52.2,43.7],[37.9,52.4,43.6],[38.8,52.8,43.5],[39.7,53.2,43.3],[40.6,53.5,43.1],[41.5,54.1,42.9],[42.3,54.6,42.7],[43.1,55.1,42.5],[43.8,55.8,42.2],[44.5,56.5,41.9],[45.2,57.1,41.6],[45.7,57.9,41.3],[46.3,58.6,40.9],[46.9,59.4,40.6],[47.4,60.2,40.2],[47.9,61,39.9],[48.4,61.8,39.5],[48.9,62.6,39.2],[49.4,63.4,38.9],[49.8,64.2,38.5],[50.3,65,38.2],[50.8,65.7,37.8],[51.3,66.5,37.5],[51.9,67.3,37.1],[52.4,68.1,36.7],[53,68.8,36.4],[53.7,69.4,36],[54.4,70,35.6],[55.2,70.4,35.1],[56,70.6,34.7],[56.9,70.7,34.3],[57.8,70.7,33.9],[58.7,70.4,33.5],[59.6,70,33.2],[60.9,69.3,32.8],[62.2,68.2,32.3],[63.5,67,31.9],[64.8,65.8,31.6],[66.1,64.6,31.2],[67.5,63.5,31.1],[68.9,62.4,31.4],[70.2,61.5,32.2],[71.4,60.9,33.4],[72.4,60.6,34.8],[73.2,60.5,36.4],[74.1,60.3,38],[75.3,60.3,39.4],[76.6,60.2,40.5],[78.2,60.3,41.4],[79.9,60.4,42],[81.7,60.5,42.2],[83.5,60.6,42.3],[85.3,60.8,42.4],[87,60.9,42.5],[88.8,61.1,42.5],[90.6,61.2,42.6],[92.4,61.4,42.7],[94.2,61.5,42.8],[96,61.7,42.8],[97.8,61.8,42.9],[99.6,62,43],[101.4,62.1,43.1],[103.2,62.3,43.1],[105,62.4,43.2],[106.8,62.6,43.3],[108.5,62.7,43.4],[110.2,62.9,43.4],[111.2,62.9,43.5],[112.2,63,43.5],[113.2,63.1,43.6],[114.2,63.2,43.6],[115.2,63.3,43.6],[116.2,63.4,43.6],[117.2,63.5,43.7],[118.2,63.6,43.6],[119.2,63.7,43.6],[120.2,63.8,43.6],[121.2,63.9,43.6],[122.2,64,43.5],[123.2,64.1,43.5],[124.2,64.2,43.4],[125.1,64.4,43.3],[126.1,64.5,43.2],[127.1,64.6,43.1],[128.1,64.8,43],[129.1,64.9,42.9],[130.1,65.1,42.7],[131,65.2,42.6],[132,65.4,42.4],[133,65.6,42.2],[133.9,65.7,42.1],[134.9,65.9,41.9],[135.9,66.1,41.7],[136.8,66.2,41.5],[137.8,66.4,41.3],[138.8,66.6,41.1],[139.7,66.7,40.9],[140.7,66.9,40.7],[141.7,67.1,40.5],[142.7,67.2,40.4],[143.6,67.4,40.2],[144.6,67.6,40],[145.6,67.7,39.8],[146.5,67.9,39.6],[147.5,68.1,39.4],[148.5,68.3,39.2],[149.4,68.4,39],[150.4,68.6,38.8],[151.4,68.8,38.6],[152.3,68.9,38.5],[153.3,69.1,38.3],[154.3,69.3,38.1],[155.2,69.4,37.9],[156.2,69.6,37.7],[157.2,69.8,37.5],[158.1,69.9,37.3],[159.1,70.1,37.1],[160.1,70.3,36.9],[161,70.4,36.8],[162,70.6,36.6],[163,70.8,36.4],[163.9,70.9,36.2],[164.9,71.1,36],[165.9,71.3,35.8],[166.8,71.4,35.6],[167.8,71.6,35.4],[168.8,71.8,35.2],[169.7,72,35.1]],[[-59,113.6,18],[-58,113.6,18],[-57,113.6,18],[-56,113.6,18],[-55,113.6,18],[-54,113.6,18],[-53,113.6,18],[-52,113.6,18],[-51,113.6,18],[-50,113.6,18],[-49,113.6,18],[-48,113.6,18],[-47,113.6,18],[-46,113.6,18],[-45,113.6,18],[-44,113.6,18],[-43,113.6,18],[-42,113.6,18],[-41,113.6,18],[-40,113.6,18],[-39,113.6,18],[-38,113.6,18],[-37,113.6,18],[-36,113.6,18],[-35,113.6,18],[-34,113.6,18],[-33,113.6,18],[-32,113.6,18],[-31,113.6,18],[-30,113.6,18],[-29,113.6,18],[-28,113.6,18],[-27,113.6,18],[-26,113.6,18],[-25,113.6,18],[-24,113.6,18],[-23,113.6,18],[-22,113.6,18],[-21,113.6,18],[-20,113.6,18],[-19,113.6,18],[-18,113.6,18],[-17,113.6,18],[-16,113.6,18],[-15,113.6,18],[-14,113.6,18],[-13,113.6,18],[-12,113.6,18],[-11,113.6,18],[-10,113.6,18],[-9,113.6,18],[-8,113.6,18],[-7,113.6,18],[-6,113.6,18],[-5,113.6,18],[-4,113.6,18],[-3,113.6,18],[-2,113.6,18],[-1,113.6,18],[0,113.6,18],[1,113.6,18],[2,113.6,18],[3,113.6,18],[4,113.6,18],[5,113.6,18],[6,113.6,18],[7,113.6,18],[8,113.6,18],[9,113.6,18],[10,113.6,18],[11,113.6,18],[12,113.6,18],[13,113.6,18],[14,113.6,18],[15,113.6,18],[16,113.6,18],[17,113.6,18],[18,113.6,18],[19,113.6,18],[20,113.6,18],[21,113.6,18],[22,113.6,18],[23,113.6,18],[24,113.6,18],[25,113.6,18],[26,113.6,18],[27,113.6,18],[28,113.6,18],[29,113.6,18],[30,113.6,18],[31,113.6,18],[32,113.6,18],[33,113.6,18],[34,113.7,18],[35,113.7,18.1],[36,113.8,18.1],[37,114,18.2],[38,114.1,18.3],[38.9,114.3,18.5],[39.9,114.6,18.7],[40.8,114.9,18.9],[41.7,115.2,19.1],[42.6,115.6,19.3],[43.5,116,19.6],[44.3,116.4,19.9],[45.1,116.9,20.2],[46,117.4,20.6],[46.7,117.9,20.9],[47.4,118.5,21.3],[48.2,119.1,21.7],[48.8,119.7,22.1],[49.5,120.3,22.5],[50.2,120.9,22.9],[50.9,121.5,23.3],[51.6,122.1,23.7],[52.3,122.7,24.1],[53,123.3,24.4],[53.7,124,24.8],[54.4,124.6,25.1],[55.1,125.2,25.5],[55.8,125.9,25.8],[56.5,126.5,26.1],[57.2,127.1,26.3],[57.9,127.8,26.6],[58.6,128.4,26.9],[59.3,129.1,27.1],[60.2,129.9,27.4],[61.5,131.1,27.8],[62.8,132.3,28.1],[64.1,133.5,28.5],[65.4,134.7,28.8],[66.7,135.9,29.2],[68,136.9,29.9],[69.2,137.8,30.8],[70.4,138.6,31.9],[71.4,139.1,33.3],[72.4,139.4,34.8],[73.2,139.5,36.4],[74.1,139.6,37.9],[75.2,139.7,39.3],[76.6,139.8,40.5],[78.1,139.7,41.4],[79.8,139.7,41.9],[81.6,139.5,42.2],[83.4,139.4,42.3],[85.2,139.2,42.4],[87,139.1,42.5],[88.8,138.9,42.5],[90.6,138.8,42.6],[92.4,138.6,42.7],[94.2,138.5,42.8],[96,138.3,42.8],[97.7,138.2,42.9],[99.5,138,43],[101.3,137.9,43.1],[103.1,137.7,43.1],[104.9,137.6,43.2],[106.7,137.4,43.3],[108.5,137.3,43.4],[110.2,137.1,43.4],[111.2,137.1,43.5],[112.2,137,43.5],[113.2,136.9,43.5],[114.2,136.8,43.6],[115.2,136.7,43.6],[116.2,136.6,43.6],[117.2,136.5,43.6],[118.2,136.4,43.6],[119.2,136.3,43.6],[120.2,136.2,43.6],[121.2,136.1,43.5],[122.1,136,43.4],[123.1,135.9,43.3],[124.1,135.8,43.2],[125.1,135.6,43.1],[126.1,135.5,43],[127.1,135.4,42.9],[128,135.2,42.7],[129,135.1,42.5],[130,134.9,42.3],[131,134.8,42.1],[131.9,134.6,41.9],[132.9,134.5,41.7],[133.8,134.3,41.4],[134.8,134.1,41.2],[135.7,134,40.9],[136.7,133.8,40.7],[137.7,133.6,40.4],[138.6,133.5,40.2],[139.6,133.3,39.9],[140.5,133.1,39.7],[141.5,133,39.4],[142.4,132.8,39.2],[143.4,132.6,38.9],[144.3,132.5,38.7],[145.3,132.3,38.4],[146.2,132.1,38.2],[147.2,132,37.9],[148.1,131.8,37.7],[149.1,131.6,37.5],[150.1,131.5,37.2],[151,131.3,37],[152,131.1,36.7],[152.9,131,36.5],[153.9,130.8,36.2],[154.8,130.6,36],[155.8,130.5,35.7],[156.7,130.3,35.5],[157.7,130.1,35.2],[158.6,130,35],[159.6,129.8,34.7],[160.6,129.6,34.5],[161.5,129.5,34.2],[162.5,129.3,34],[163.4,129.1,33.7],[164.4,129,33.5],[165.3,128.8,33.2],[166.3,128.6,33],[167.2,128.5,32.7],[168.2,128.3,32.5],[169.1,128.1,32.2]],[[-59,113.6,30],[-58,113.6,30],[-57,113.6,30],[-56,113.6,30],[-55,113.6,30],[-54,113.6,30],[-53,113.6,30],[-52,113.6,30],[-51,113.6,30],[-50,113.6,30],[-49,113.6,30],[-48,113.6,30],[-47,113.6,30],[-46,113.6,30],[-45,113.6,30],[-44,113.6,30],[-43,113.6,30],[-42,113.6,30],[-41,113.6,30],[-40,113.6,30],[-39,113.6,30],[-38,113.6,30],[-37,113.6,30],[-36,113.6,30],[-35,113.6,30],[-34,113.6,30],[-33,113.6,30],[-32,113.6,30],[-31,113.6,30],[-30,113.6,30],[-29,113.6,30],[-28,113.6,30],[-27,113.6,30],[-26,113.6,30],[-25,113.6,30],[-24,113.6,30],[-23,113.6,30],[-22,113.6,30],[-21,113.6,30],[-20,113.6,30],[-19,113.6,30],[-18,113.6,30],[-17,113.6,30],[-16,113.6,30],[-15,113.6,30],[-14,113.6,30],[-13,113.6,30],[-12,113.6,30],[-11,113.6,30],[-10,113.6,30],[-9,113.6,30],[-8,113.6,30],[-7,113.6,30],[-6,113.6,30],[-5,113.6,30],[-4,113.6,30],[-3,113.6,30],[-2,113.6,30],[-1,113.6,30],[0,113.6,30],[1,113.6,30],[2,113.6,30],[3,113.6,30],[4,113.6,30],[5,113.6,30],[6,113.6,30],[7,113.6,30],[8,113.6,30],[9,113.6,30],[10,113.6,30],[11,113.6,30],[12,113.6,30],[13,113.6,30],[14,113.6,30],[15,113.6,30],[16,113.6,30],[17,113.6,30],[18,113.6,30],[19,113.6,30],[20,113.6,30],[21,113.6,30],[22,113.6,30],[23,113.6,30],[24,113.6,30],[25,113.6,30],[26,113.6,30],[27,113.6,30],[28,113.6,30],[29,113.6,30],[30,113.6,30],[31,113.6,30],[32,113.6,30],[33,113.6,30],[34,113.6,30],[35,113.7,30],[36,113.7,30],[37,113.9,30],[38,114,30],[39,114.2,30],[39.9,114.5,30],[40.9,114.8,30],[41.8,115.1,30],[42.7,115.6,30],[43.6,116,30],[44.5,116.5,30],[45.3,117,30],[46.2,117.5,30],[47,118.1,30],[47.8,118.8,30],[48.5,119.4,30],[49.3,120.1,30],[50,120.7,30],[50.8,121.4,30],[51.5,122,30],[52.3,122.7,30],[53,123.4,30],[53.8,124,30],[54.5,124.7,30],[55.2,125.4,30],[56,126.1,30],[56.7,126.7,30],[57.5,127.4,30],[58.2,128.1,30],[58.9,128.8,30],[59.7,129.4,30],[60.7,130.3,30],[62,131.6,30],[63.3,132.8,30],[64.6,134,30],[65.9,135.2,30],[67.3,136.4,30.3],[68.6,137.5,30.8],[69.8,138.5,31.6],[71,139.3,32.8],[72,139.9,34.1],[72.8,140.4,35.6],[73.6,140.8,37.2],[74.6,141.1,38.6],[75.9,141.4,39.9],[77.3,141.6,40.9],[79,141.6,41.7],[80.7,141.6,42.1],[82.5,141.5,42.3],[84.3,141.3,42.3],[86.1,141.2,42.4],[87.9,141,42.5],[89.7,140.9,42.6],[91.4,140.7,42.6],[93.2,140.6,42.7],[95,140.4,42.8],[96.8,140.3,42.9],[98.6,140.1,42.9],[100.4,140,43],[102.2,139.8,43.1],[104,139.7,43.2],[105.8,139.5,43.2],[107.6,139.4,43.3],[109.4,139.2,43.4],[110.7,139.1,43.4],[111.7,139,43.5],[112.7,138.9,43.5],[113.7,138.9,43.6],[114.7,138.8,43.6],[115.7,138.7,43.6],[116.7,138.6,43.6],[117.7,138.5,43.6],[118.7,138.4,43.6],[119.7,138.3,43.5],[120.6,138.2,43.5],[121.6,138.1,43.4],[122.6,137.9,43.3],[123.6,137.8,43.2],[124.6,137.7,43],[125.6,137.6,42.8],[126.5,137.4,42.7],[127.5,137.3,42.5],[128.5,137.2,42.3],[129.4,137,42],[130.4,136.9,41.8],[131.4,136.7,41.5],[132.3,136.5,41.3],[133.2,136.4,41],[134.2,136.2,40.7],[135.1,136.1,40.4],[136.1,135.9,40.1],[137,135.7,39.8],[137.9,135.6,39.5],[138.9,135.4,39.1],[139.8,135.2,38.8],[140.8,135.1,38.5],[141.7,134.9,38.2],[142.6,134.8,37.9],[143.6,134.6,37.6],[144.5,134.4,37.3],[145.4,134.3,37],[146.4,134.1,36.7],[147.3,133.9,36.4],[148.3,133.8,36.1],[149.2,133.6,35.8],[150.1,133.5,35.5],[151.1,133.3,35.2],[152,133.1,34.9],[152.9,133,34.6],[153.9,132.8,34.3],[154.8,132.6,33.9],[155.8,132.5,33.6],[156.7,132.3,33.3],[157.6,132.2,33],[158.6,132,32.7],[159.5,131.8,32.4],[160.5,131.7,32.1],[161.4,131.5,31.8],[162.3,131.3,31.5],[163.3,131.2,31.2],[164.2,131,30.9],[165.1,130.8,30.6],[166.1,130.7,30.3],[167,130.5,30],[168,130.4,29.7],[168.9,130.2,29.4],[169.8,130,29.1]],[[-59,113.6,44],[-58,113.6,44],[-57,113.6,44],[-56,113.6,44],[-55,113.6,44],[-54,113.6,44],[-53,113.6,44],[-52,113.6,44],[-51,113.6,44],[-50,113.6,44],[-49,113.6,44],[-48,113.6,44],[-47,113.6,44],[-46,113.6,44],[-45,113.6,44],[-44,113.6,44],[-43,113.6,44],[-42,113.6,44],[-41,113.6,44],[-40,113.6,44],[-39,113.6,44],[-38,113.6,44],[-37,113.6,44],[-36,113.6,44],[-35,113.6,44],[-34,113.6,44],[-33,113.6,44],[-32,113.6,44],[-31,113.6,44],[-30,113.6,44],[-29,113.6,44],[-28,113.6,44],[-27,113.6,44],[-26,113.6,44],[-25,113.6,44],[-24,113.6,44],[-23,113.6,44],[-22,113.6,44],[-21,113.6,44],[-20,113.6,44],[-19,113.6,44],[-18,113.6,44],[-17,113.6,44],[-16,113.6,44],[-15,113.6,44],[-14,113.6,44],[-13,113.6,44],[-12,113.6,44],[-11,113.6,44],[-10,113.6,44],[-9,113.6,44],[-8,113.6,44],[-7,113.6,44],[-6,113.6,44],[-5,113.6,44],[-4,113.6,44],[-3,113.6,44],[-2,113.6,44],[-1,113.6,44],[0,113.6,44],[1,113.6,44],[2,113.6,44],[3,113.6,44],[4,113.6,44],[5,113.6,44],[6,113.6,44],[7,113.6,44],[8,113.6,44],[9,113.6,44],[10,113.6,44],[11,113.6,44],[12,113.6,44],[13,113.6,44],[14,113.6,44],[15,113.6,44],[16,113.6,44],[17,113.6,44],[18,113.6,44],[19,113.6,44],[20,113.6,44],[21,113.6,44],[22,113.6,44],[23,113.6,44],[24,113.6,44],[25,113.6,44],[26,113.6,44],[27,113.6,44],[28,113.6,44],[29,113.6,44],[30,113.6,44],[31,113.6,44],[32,113.6,44],[33,113.6,44],[34,113.7,43.9],[35,113.7,43.9],[36,113.8,43.8],[37,114,43.7],[37.9,114.1,43.6],[38.9,114.3,43.4],[39.8,114.6,43.2],[40.8,114.9,43],[41.7,115.2,42.7],[42.6,115.6,42.4],[43.4,116,42.1],[44.3,116.4,41.8],[45.1,116.9,41.4],[45.9,117.3,41],[46.6,117.9,40.6],[47.3,118.4,40.2],[48,119,39.8],[48.7,119.5,39.3],[49.4,120.1,38.8],[50,120.7,38.4],[50.7,121.3,37.9],[51.4,121.9,37.5],[52,122.5,37],[52.7,123.1,36.6],[53.4,123.7,36.2],[54.1,124.3,35.8],[54.8,125,35.5],[55.5,125.6,35.1],[56.2,126.2,34.7],[56.9,126.8,34.4],[57.6,127.5,34.1],[58.3,128.1,33.8],[59,128.8,33.5],[59.7,129.4,33.2],[60.8,130.5,32.8],[62.1,131.6,32.4],[63.4,132.8,32],[64.7,134,31.6],[66,135.2,31.3],[67.3,136.4,31.1],[68.6,137.6,31.3],[69.8,138.8,31.9],[71,139.8,32.9],[72,140.6,34.1],[72.8,141.3,35.6],[73.6,141.9,37.1],[74.5,142.5,38.5],[75.7,143,39.8],[77.1,143.3,40.8],[78.7,143.5,41.6],[80.5,143.6,42],[82.2,143.5,42.2],[84,143.3,42.3],[85.8,143.2,42.4],[87.6,143,42.5],[89.4,142.9,42.6],[91.2,142.7,42.6],[93,142.6,42.7],[94.8,142.4,42.8],[96.6,142.3,42.9],[98.4,142.1,42.9],[100.2,142,43],[102,141.8,43.1],[103.7,141.7,43.2],[105.5,141.5,43.2],[107.3,141.4,43.3],[109.1,141.2,43.4],[110.5,141.1,43.4],[111.5,141,43.5],[112.5,141,43.5],[113.5,140.9,43.6],[114.5,140.8,43.6],[115.5,140.7,43.6],[116.5,140.6,43.7],[117.5,140.5,43.7],[118.5,140.4,43.7],[119.5,140.3,43.7],[120.5,140.2,43.7],[121.5,140.1,43.6],[122.5,140,43.6],[123.5,139.8,43.6],[124.5,139.7,43.5],[125.5,139.6,43.5],[126.4,139.4,43.4],[127.4,139.3,43.4],[128.4,139.2,43.3],[129.4,139,43.2],[130.4,138.9,43.1],[131.4,138.7,43],[132.4,138.5,42.9],[133.3,138.4,42.8],[134.3,138.2,42.7],[135.3,138,42.5],[136.3,137.9,42.4],[137.2,137.7,42.3],[138.2,137.5,42.1],[139.2,137.4,42],[140.2,137.2,41.9],[141.2,137,41.8],[142.1,136.8,41.6],[143.1,136.7,41.5],[144.1,136.5,41.4],[145.1,136.3,41.3],[146,136.2,41.1],[147,136,41],[148,135.8,40.9],[149,135.7,40.7],[149.9,135.5,40.6],[150.9,135.3,40.5],[151.9,135.1,40.4],[152.9,135,40.2],[153.9,134.8,40.1],[154.8,134.6,40],[155.8,134.5,39.9],[156.8,134.3,39.7],[157.8,134.1,39.6],[158.7,134,39.5],[159.7,133.8,39.3],[160.7,133.6,39.2],[161.7,133.4,39.1],[162.6,133.3,39],[163.6,133.1,38.8],[164.6,132.9,38.7],[165.6,132.8,38.6],[166.6,132.6,38.4],[167.5,132.4,38.3],[168.5,132.3,38.2],[169.5,132.1,38.1]],[[-59,109.4,18],[-58,109.4,18],[-57,109.4,18],[-56,109.4,18],[-55,109.4,18],[-54,109.4,18],[-53,109.4,18],[-52,109.4,18],[-51,109.4,18],[-50,109.4,18],[-49,109.4,18],[-48,109.4,18],[-47,109.4,18],[-46,109.4,18],[-45,109.4,18],[-44,109.4,18],[-43,109.4,18],[-42,109.4,18],[-41,109.4,18],[-40,109.4,18],[-39,109.4,18],[-38,109.4,18],[-37,109.4,18],[-36,109.4,18],[-35,109.4,18],[-34,109.4,18],[-33,109.4,18],[-32,109.4,18],[-31,109.4,18],[-30,109.4,18],[-29,109.4,18],[-28,109.4,18],[-27,109.4,18],[-26,109.4,18],[-25,109.4,18],[-24,109.4,18],[-23,109.4,18],[-22,109.4,18],[-21,109.4,18],[-20,109.4,18],[-19,109.4,18],[-18,109.4,18],[-17,109.4,18],[-16,109.4,18],[-15,109.4,18],[-14,109.4,18],[-13,109.4,18],[-12,109.4,18],[-11,109.4,18],[-10,109.4,18],[-9,109.4,18],[-8,109.4,18],[-7,109.4,18],[-6,109.4,18],[-5,109.4,18],[-4,109.4,18],[-3,109.4,18],[-2,109.4,18],[-1,109.4,18],[0,109.4,18],[1,109.4,18],[2,109.4,18],[3,109.4,18],[4,109.4,18],[5,109.4,18],[6,109.4,18],[7,109.4,18],[8,109.4,18],[9,109.4,18],[10,109.4,18],[11,109.4,18],[12,109.4,18],[13,109.4,18],[14,109.4,18],[15,109.4,18],[16,109.4,18],[17,109.4,18],[18,109.4,18],[19,109.4,18],[20,109.4,18],[21,109.4,18],[22,109.4,18],[23,109.4,18],[24,109.4,18],[25,109.4,18],[26,109.4,18],[27,109.4,18],[28,109.4,18],[29,109.4,18],[30,109.4,18],[31,109.4,18],[32,109.4,18],[33,109.5,18],[34,109.5,18.1],[35,109.6,18.1],[36,109.7,18.2],[37,109.9,18.3],[37.9,110.1,18.4],[38.9,110.4,18.5],[39.8,110.8,18.7],[40.7,111.1,18.9],[41.6,111.5,19.1],[42.5,112,19.3],[43.3,112.4,19.5],[44.1,113,19.8],[44.9,113.6,20.1],[45.6,114.1,20.4],[46.3,114.8,20.7],[47,115.5,21.1],[47.6,116.1,21.4],[48.3,116.8,21.8],[48.9,117.5,22.1],[49.5,118.2,22.5],[50.1,119,22.8],[50.7,119.7,23.2],[51.3,120.4,23.5],[51.9,121.1,23.9],[52.5,121.8,24.2],[53.1,122.5,24.6],[53.8,123.2,24.9],[54.4,123.9,25.2],[55.1,124.6,25.5],[55.7,125.3,25.8],[56.4,126,26.1],[57,126.7,26.3],[57.7,127.4,26.6],[58.4,128.1,26.8],[59.1,128.8,27.1],[59.8,129.4,27.3],[61,130.6,27.6],[62.2,131.8,28],[63.5,133,28.3],[64.8,134.2,28.7],[66.1,135.4,29],[67.4,136.5,29.6],[68.7,137.5,30.4],[69.9,138.3,31.4],[71,138.9,32.7],[72,139.3,34.2],[72.9,139.5,35.7],[73.7,139.6,37.3],[74.7,139.7,38.8],[76,139.8,40],[77.5,139.7,41],[79.1,139.7,41.7],[80.9,139.6,42.1],[82.7,139.4,42.3],[84.5,139.3,42.4],[86.3,139.1,42.4],[88.1,139,42.5],[89.8,138.8,42.6],[91.6,138.7,42.7],[93.4,138.5,42.7],[95.2,138.4,42.8],[97,138.2,42.9],[98.8,138.1,43],[100.6,138,43],[102.4,137.8,43.1],[104.2,137.7,43.2],[106,137.5,43.2],[107.8,137.4,43.3],[109.6,137.2,43.4],[110.8,137.1,43.4],[111.8,137,43.5],[112.8,136.9,43.5],[113.8,136.9,43.6],[114.8,136.8,43.6],[115.8,136.7,43.6],[116.8,136.6,43.6],[117.8,136.5,43.7],[118.8,136.4,43.6],[119.8,136.3,43.6],[120.7,136.2,43.6],[121.7,136.1,43.5],[122.7,135.9,43.5],[123.7,135.8,43.4],[124.7,135.7,43.3],[125.7,135.5,43.3],[126.7,135.4,43.2],[127.7,135.3,43],[128.6,135.1,42.9],[129.6,135,42.8],[130.6,134.8,42.6],[131.6,134.7,42.5],[132.5,134.5,42.3],[133.5,134.3,42.1],[134.5,134.2,41.9],[135.5,134,41.8],[136.4,133.8,41.6],[137.4,133.7,41.4],[138.4,133.5,41.2],[139.3,133.3,41],[140.3,133.2,40.8],[141.3,133,40.6],[142.2,132.8,40.4],[143.2,132.7,40.2],[144.2,132.5,40.1],[145.1,132.3,39.9],[146.1,132.2,39.7],[147.1,132,39.5],[148,131.8,39.3],[149,131.7,39.1],[150,131.5,38.9],[150.9,131.3,38.7],[151.9,131.1,38.5],[152.9,131,38.4],[153.8,130.8,38.2],[154.8,130.6,38],[155.8,130.5,37.8],[156.7,130.3,37.6],[157.7,130.1,37.4],[158.7,130,37.2],[159.6,129.8,37],[160.6,129.6,36.8],[161.6,129.5,36.6],[162.5,129.3,36.5],[163.5,129.1,36.3],[164.5,129,36.1],[165.4,128.8,35.9],[166.4,128.6,35.7],[167.4,128.5,35.5],[168.3,128.3,35.3],[169.3,128.1,35.1]],[[-59,109.4,30],[-58,109.4,30],[-57,109.4,30],[-56,109.4,30],[-55,109.4,30],[-54,109.4,30],[-53,109.4,30],[-52,109.4,30],[-51,109.4,30],[-50,109.4,30],[-49,109.4,30],[-48,109.4,30],[-47,109.4,30],[-46,109.4,30],[-45,109.4,30],[-44,109.4,30],[-43,109.4,30],[-42,109.4,30],[-41,109.4,30],[-40,109.4,30],[-39,109.4,30],[-38,109.4,30],[-37,109.4,30],[-36,109.4,30],[-35,109.4,30],[-34,109.4,30],[-33,109.4,30],[-32,109.4,30],[-31,109.4,30],[-30,109.4,30],[-29,109.4,30],[-28,109.4,30],[-27,109.4,30],[-26,109.4,30],[-25,109.4,30],[-24,109.4,30],[-23,109.4,30],[-22,109.4,30],[-21,109.4,30],[-20,109.4,30],[-19,109.4,30],[-18,109.4,30],[-17,109.4,30],[-16,109.4,30],[-15,109.4,30],[-14,109.4,30],[-13,109.4,30],[-12,109.4,30],[-11,109.4,30],[-10,109.4,30],[-9,109.4,30],[-8,109.4,30],[-7,109.4,30],[-6,109.4,30],[-5,109.4,30],[-4,109.4,30],[-3,109.4,30],[-2,109.4,30],[-1,109.4,30],[0,109.4,30],[1,109.4,30],[2,109.4,30],[3,109.4,30],[4,109.4,30],[5,109.4,30],[6,109.4,30],[7,109.4,30],[8,109.4,30],[9,109.4,30],[10,109.4,30],[11,109.4,30],[12,109.4,30],[13,109.4,30],[14,109.4,30],[15,109.4,30],[16,109.4,30],[17,109.4,30],[18,109.4,30],[19,109.4,30],[20,109.4,30],[21,109.4,30],[22,109.4,30],[23,109.4,30],[24,109.4,30],[25,109.4,30],[26,109.4,30],[27,109.4,30],[28,109.4,30],[29,109.4,30],[30,109.4,30],[31,109.4,30],[32,109.4,30],[33,109.5,30],[34,109.5,30],[35,109.6,30],[36,109.7,30],[37,109.9,30],[37.9,110.1,30],[38.9,110.4,30],[39.8,110.8,30],[40.8,111.1,30],[41.7,111.6,30],[42.5,112.1,30],[43.4,112.5,30],[44.2,113.1,30],[45,113.7,30],[45.8,114.3,30],[46.5,115,30],[47.2,115.8,30],[47.9,116.5,30],[48.6,117.2,30],[49.2,118,30],[49.9,118.7,30],[50.5,119.5,30],[51.2,120.3,30],[51.8,121,30],[52.5,121.8,30],[53.2,122.5,30],[53.8,123.3,30],[54.5,124,30],[55.2,124.7,30],[55.9,125.5,30],[56.5,126.2,30],[57.2,126.9,30],[57.9,127.6,30],[58.6,128.3,30],[59.4,129,30],[60.2,129.9,30],[61.5,131.1,30],[62.8,132.4,30],[64.2,133.6,30],[65.5,134.8,30],[66.8,136,30.1],[68.1,137.2,30.6],[69.4,138.2,31.3],[70.6,139.1,32.3],[71.6,139.7,33.6],[72.5,140.2,35.1],[73.3,140.7,36.6],[74.2,141,38.2],[75.4,141.3,39.5],[76.8,141.5,40.6],[78.4,141.6,41.5],[80.1,141.6,42],[81.9,141.5,42.2],[83.6,141.4,42.3],[85.4,141.2,42.4],[87.2,141.1,42.5],[89,140.9,42.5],[90.8,140.8,42.6],[92.6,140.6,42.7],[94.4,140.5,42.8],[96.2,140.3,42.8],[98,140.2,42.9],[99.8,140,43],[101.6,139.9,43.1],[103.4,139.7,43.1],[105.2,139.6,43.2],[106.9,139.4,43.3],[108.7,139.3,43.4],[110.3,139.1,43.4],[111.3,139.1,43.5],[112.3,139,43.5],[113.3,138.9,43.6],[114.3,138.8,43.6],[115.3,138.7,43.6],[116.3,138.6,43.6],[117.3,138.5,43.6],[118.3,138.4,43.6],[119.3,138.3,43.6],[120.3,138.2,43.5],[121.3,138.1,43.5],[122.3,138,43.4],[123.3,137.9,43.3],[124.3,137.7,43.2],[125.2,137.6,43.1],[126.2,137.5,43],[127.2,137.3,42.8],[128.2,137.2,42.7],[129.1,137.1,42.5],[130.1,136.9,42.3],[131.1,136.7,42.1],[132,136.6,41.9],[133,136.4,41.6],[134,136.3,41.4],[134.9,136.1,41.2],[135.9,135.9,40.9],[136.8,135.8,40.7],[137.8,135.6,40.4],[138.7,135.4,40.2],[139.7,135.3,39.9],[140.6,135.1,39.7],[141.6,134.9,39.4],[142.6,134.8,39.2],[143.5,134.6,38.9],[144.5,134.4,38.7],[145.4,134.3,38.4],[146.4,134.1,38.2],[147.3,133.9,37.9],[148.3,133.8,37.7],[149.2,133.6,37.4],[150.2,133.4,37.2],[151.1,133.3,36.9],[152.1,133.1,36.7],[153.1,132.9,36.4],[154,132.8,36.2],[155,132.6,35.9],[155.9,132.4,35.7],[156.9,132.3,35.4],[157.8,132.1,35.2],[158.8,132,34.9],[159.7,131.8,34.7],[160.7,131.6,34.4],[161.6,131.5,34.2],[162.6,131.3,33.9],[163.5,131.1,33.7],[164.5,131,33.4],[165.5,130.8,33.2],[166.4,130.6,32.9],[167.4,130.5,32.7],[168.3,130.3,32.4],[169.3,130.1,32.2]],[[-59,109.4,44],[-58,109.4,44],[-57,109.4,44],[-56,109.4,44],[-55,109.4,44],[-54,109.4,44],[-53,109.4,44],[-52,109.4,44],[-51,109.4,44],[-50,109.4,44],[-49,109.4,44],[-48,109.4,44],[-47,109.4,44],[-46,109.4,44],[-45,109.4,44],[-44,109.4,44],[-43,109.4,44],[-42,109.4,44],[-41,109.4,44],[-40,109.4,44],[-39,109.4,44],[-38,109.4,44],[-37,109.4,44],[-36,109.4,44],[-35,109.4,44],[-34,109.4,44],[-33,109.4,44],[-32,109.4,44],[-31,109.4,44],[-30,109.4,44],[-29,109.4,44],[-28,109.4,44],[-27,109.4,44],[-26,109.4,44],[-25,109.4,44],[-24,109.4,44],[-23,109.4,44],[-22,109.4,44],[-21,109.4,44],[-20,109.4,44],[-19,109.4,44],[-18,109.4,44],[-17,109.4,44],[-16,109.4,44],[-15,109.4,44],[-14,109.4,44],[-13,109.4,44],[-12,109.4,44],[-11,109.4,44],[-10,109.4,44],[-9,109.4,44],[-8,109.4,44],[-7,109.4,44],[-6,109.4,44],[-5,109.4,44],[-4,109.4,44],[-3,109.4,44],[-2,109.4,44],[-1,109.4,44],[0,109.4,44],[1,109.4,44],[2,109.4,44],[3,109.4,44],[4,109.4,44],[5,109.4,44],[6,109.4,44],[7,109.4,44],[8,109.4,44],[9,109.4,44],[10,109.4,44],[11,109.4,44],[12,109.4,44],[13,109.4,44],[14,109.4,44],[15,109.4,44],[16,109.4,44],[17,109.4,44],[18,109.4,44],[19,109.4,44],[20,109.4,44],[21,109.4,44],[22,109.4,44],[23,109.4,44],[24,109.4,44],[25,109.4,44],[26,109.4,44],[27,109.4,44],[28,109.4,44],[29,109.4,44],[30,109.4,44],[31,109.4,44],[32,109.4,44],[33,109.5,44],[34,109.5,43.9],[35,109.6,43.9],[36,109.7,43.8],[36.9,109.9,43.7],[37.9,110.1,43.6],[38.9,110.4,43.4],[39.8,110.7,43.2],[40.7,111.1,43],[41.6,111.5,42.8],[42.4,111.9,42.5],[43.3,112.4,42.2],[44.1,112.9,41.9],[44.8,113.5,41.6],[45.6,114.1,41.2],[46.2,114.7,40.9],[46.9,115.3,40.5],[47.5,116,40.1],[48.1,116.7,39.7],[48.7,117.4,39.3],[49.3,118.1,38.9],[49.9,118.8,38.5],[50.5,119.5,38.1],[51.1,120.2,37.6],[51.7,120.9,37.3],[52.3,121.6,36.9],[52.9,122.3,36.5],[53.5,122.9,36.1],[54.1,123.6,35.7],[54.8,124.3,35.4],[55.4,125,35.1],[56.1,125.7,34.7],[56.7,126.4,34.4],[57.4,127.1,34.1],[58.1,127.8,33.8],[58.7,128.4,33.6],[59.4,129.1,33.3],[60.3,130,33],[61.6,131.2,32.5],[62.9,132.4,32.1],[64.1,133.6,31.8],[65.4,134.8,31.4],[66.7,136,31.1],[68.1,137.2,31.2],[69.4,138.3,31.6],[70.6,139.4,32.5],[71.6,140.3,33.6],[72.5,141,35],[73.2,141.7,36.5],[74.1,142.3,37.9],[75.2,142.8,39.3],[76.5,143.2,40.4],[78.1,143.5,41.3],[79.8,143.5,41.9],[81.5,143.5,42.2],[83.3,143.4,42.3],[85.1,143.2,42.4],[86.9,143.1,42.5],[88.7,142.9,42.5],[90.5,142.8,42.6],[92.3,142.6,42.7],[94.1,142.5,42.8],[95.9,142.3,42.8],[97.7,142.2,42.9],[99.5,142,43],[101.2,141.9,43.1],[103,141.7,43.1],[104.8,141.6,43.2],[106.6,141.4,43.3],[108.4,141.3,43.4],[110.2,141.2,43.4],[111.1,141.1,43.5],[112.1,141,43.5],[113.1,140.9,43.5],[114.1,140.8,43.6],[115.1,140.7,43.6],[116.1,140.6,43.6],[117.1,140.6,43.6],[118.1,140.4,43.6],[119.1,140.3,43.5],[120.1,140.2,43.5],[121.1,140.1,43.4],[122.1,140,43.3],[123.1,139.9,43.2],[124.1,139.8,43.1],[125,139.6,42.9],[126,139.5,42.8],[127,139.4,42.6],[128,139.2,42.4],[128.9,139.1,42.2],[129.9,138.9,41.9],[130.8,138.8,41.7],[131.8,138.6,41.4],[132.7,138.5,41.1],[133.7,138.3,40.8],[134.6,138.2,40.5],[135.6,138,40.2],[136.5,137.8,39.9],[137.4,137.7,39.6],[138.4,137.5,39.3],[139.3,137.3,39],[140.2,137.2,38.7],[141.2,137,38.4],[142.1,136.8,38.1],[143.1,136.7,37.8],[144,136.5,37.5],[144.9,136.4,37.2],[145.9,136.2,36.9],[146.8,136,36.6],[147.7,135.9,36.3],[148.7,135.7,36],[149.6,135.5,35.6],[150.6,135.4,35.3],[151.5,135.2,35],[152.4,135.1,34.7],[153.4,134.9,34.4],[154.3,134.7,34.1],[155.2,134.6,33.8],[156.2,134.4,33.5],[157.1,134.2,33.2],[158.1,134.1,32.9],[159,133.9,32.6],[159.9,133.7,32.3],[160.9,133.6,32],[161.8,133.4,31.7],[162.8,133.3,31.4],[163.7,133.1,31.1],[164.6,132.9,30.8],[165.6,132.8,30.4],[166.5,132.6,30.1],[167.4,132.4,29.8],[168.4,132.3,29.5],[169.3,132.1,29.2]],[[-59,105.2,18],[-58,105.2,18],[-57,105.2,18],[-56,105.2,18],[-55,105.2,18],[-54,105.2,18],[-53,105.2,18],[-52,105.2,18],[-51,105.2,18],[-50,105.2,18],[-49,105.2,18],[-48,105.2,18],[-47,105.2,18],[-46,105.2,18],[-45,105.2,18],[-44,105.2,18],[-43,105.2,18],[-42,105.2,18],[-41,105.2,18],[-40,105.2,18],[-39,105.2,18],[-38,105.2,18],[-37,105.2,18],[-36,105.2,18],[-35,105.2,18],[-34,105.2,18],[-33,105.2,18],[-32,105.2,18],[-31,105.2,18],[-30,105.2,18],[-29,105.2,18],[-28,105.2,18],[-27,105.2,18],[-26,105.2,18],[-25,105.2,18],[-24,105.2,18],[-23,105.2,18],[-22,105.2,18],[-21,105.2,18],[-20,105.2,18],[-19,105.2,18],[-18,105.2,18],[-17,105.2,18],[-16,105.2,18],[-15,105.2,18],[-14,105.2,18],[-13,105.2,18],[-12,105.2,18],[-11,105.2,18],[-10,105.2,18],[-9,105.2,18],[-8,105.2,18],[-7,105.2,18],[-6,105.2,18],[-5,105.2,18],[-4,105.2,18],[-3,105.2,18],[-2,105.2,18],[-1,105.2,18],[0,105.2,18],[1,105.2,18],[2,105.2,18],[3,105.2,18],[4,105.2,18],[5,105.2,18],[6,105.2,18],[7,105.2,18],[8,105.2,18],[9,105.2,18],[10,105.2,18],[11,105.2,18],[12,105.2,18],[13,105.2,18],[14,105.2,18],[15,105.2,18],[16,105.2,18],[17,105.2,18],[18,105.2,18],[19,105.2,18],[20,105.2,18],[21,105.2,18],[22,105.2,18],[23,105.2,18],[24,105.2,18],[25,105.2,18],[26,105.2,18],[27,105.2,18],[28,105.2,18],[29,105.2,18],[30,105.2,18],[31,105.2,18],[32,105.2,18],[33,105.3,18],[34,105.3,18.1],[35,105.4,18.1],[36,105.6,18.2],[36.9,105.8,18.2],[37.9,106,18.3],[38.8,106.4,18.5],[39.8,106.7,18.6],[40.7,107.1,18.8],[41.5,107.6,19],[42.3,108.1,19.2],[43.2,108.6,19.4],[43.9,109.3,19.7],[44.6,109.9,19.9],[45.3,110.6,20.2],[45.9,111.3,20.5],[46.5,112.1,20.8],[47.1,112.8,21.1],[47.7,113.6,21.4],[48.2,114.4,21.7],[48.7,115.2,22],[49.2,116,22.3],[49.8,116.7,22.7],[50.3,117.5,23],[50.8,118.3,23.3],[51.4,119.1,23.6],[51.9,119.9,23.9],[52.5,120.7,24.2],[53,121.4,24.5],[53.6,122.2,24.8],[54.2,123,25.1],[54.7,123.7,25.4],[55.4,124.5,25.7],[56,125.2,25.9],[56.6,125.9,26.2],[57.2,126.7,26.4],[57.9,127.4,26.7],[58.5,128.1,26.9],[59.2,128.8,27.1],[59.9,129.5,27.3],[61.1,130.7,27.7],[62.4,132,28],[63.7,133.2,28.4],[65,134.4,28.7],[66.3,135.5,29.1],[67.6,136.6,29.7],[68.9,137.6,30.5],[70.1,138.4,31.6],[71.2,138.9,32.9],[72.1,139.3,34.4],[73,139.5,35.9],[73.8,139.6,37.5],[74.9,139.7,39],[76.2,139.8,40.2],[77.7,139.7,41.2],[79.4,139.7,41.8],[81.1,139.6,42.1],[82.9,139.4,42.3],[84.7,139.3,42.4],[86.5,139.1,42.4],[88.3,139,42.5],[90.1,138.8,42.6],[91.9,138.7,42.7],[93.7,138.5,42.7],[95.5,138.4,42.8],[97.3,138.2,42.9],[99.1,138.1,43],[100.8,137.9,43],[102.6,137.8,43.1],[104.4,137.6,43.2],[106.2,137.5,43.3],[108,137.3,43.3],[109.8,137.2,43.4],[110.9,137.1,43.5],[111.9,137,43.5],[112.9,136.9,43.5],[113.9,136.8,43.6],[114.9,136.8,43.6],[115.9,136.7,43.6],[116.9,136.6,43.7],[117.9,136.5,43.7],[118.9,136.4,43.7],[119.9,136.3,43.7],[120.9,136.2,43.7],[121.9,136,43.6],[122.9,135.9,43.6],[123.9,135.8,43.6],[124.9,135.7,43.5],[125.8,135.5,43.5],[126.8,135.4,43.4],[127.8,135.2,43.3],[128.8,135.1,43.3],[129.8,135,43.2],[130.8,134.8,43.1],[131.8,134.6,43],[132.7,134.5,42.8],[133.7,134.3,42.7],[134.7,134.1,42.6],[135.7,134,42.5],[136.6,133.8,42.4],[137.6,133.6,42.2],[138.6,133.5,42.1],[139.6,133.3,42],[140.6,133.1,41.8],[141.5,133,41.7],[142.5,132.8,41.6],[143.5,132.6,41.5],[144.5,132.4,41.3],[145.4,132.3,41.2],[146.4,132.1,41.1],[147.4,131.9,40.9],[148.4,131.8,40.8],[149.3,131.6,40.7],[150.3,131.4,40.6],[151.3,131.3,40.4],[152.3,131.1,40.3],[153.3,130.9,40.2],[154.2,130.7,40.1],[155.2,130.6,39.9],[156.2,130.4,39.8],[157.2,130.2,39.7],[158.1,130.1,39.5],[159.1,129.9,39.4],[160.1,129.7,39.3],[161.1,129.6,39.2],[162,129.4,39],[163,129.2,38.9],[164,129,38.8],[165,128.9,38.7],[166,128.7,38.5],[166.9,128.5,38.4],[167.9,128.4,38.3],[168.9,128.2,38.1],[169.9,128,38]],[[-59,105.2,30],[-58,105.2,30],[-57,105.2,30],[-56,105.2,30],[-55,105.2,30],[-54,105.2,30],[-53,105.2,30],[-52,105.2,30],[-51,105.2,30],[-50,105.2,30],[-49,105.2,30],[-48,105.2,30],[-47,105.2,30],[-46,105.2,30],[-45,105.2,30],[-44,105.2,30],[-43,105.2,30],[-42,105.2,30],[-41,105.2,30],[-40,105.2,30],[-39,105.2,30],[-38,105.2,30],[-37,105.2,30],[-36,105.2,30],[-35,105.2,30],[-34,105.2,30],[-33,105.2,30],[-32,105.2,30],[-31,105.2,30],[-30,105.2,30],[-29,105.2,30],[-28,105.2,30],[-27,105.2,30],[-26,105.2,30],[-25,105.2,30],[-24,105.2,30],[-23,105.2,30],[-22,105.2,30],[-21,105.2,30],[-20,105.2,30],[-19,105.2,30],[-18,105.2,30],[-17,105.2,30],[-16,105.2,30],[-15,105.2,30],[-14,105.2,30],[-13,105.2,30],[-12,105.2,30],[-11,105.2,30],[-10,105.2,30],[-9,105.2,30],[-8,105.2,30],[-7,105.2,30],[-6,105.2,30],[-5,105.2,30],[-4,105.2,30],[-3,105.2,30],[-2,105.2,30],[-1,105.2,30],[0,105.2,30],[1,105.2,30],[2,105.2,30],[3,105.2,30],[4,105.2,30],[5,105.2,30],[6,105.2,30],[7,105.2,30],[8,105.2,30],[9,105.2,30],[10,105.2,30],[11,105.2,30],[12,105.2,30],[13,105.2,30],[14,105.2,30],[15,105.2,30],[16,105.2,30],[17,105.2,30],[18,105.2,30],[19,105.2,30],[20,105.2,30],[21,105.2,30],[22,105.2,30],[23,105.2,30],[24,105.2,30],[25,105.2,30],[26,105.2,30],[27,105.2,30],[28,105.2,30],[29,105.2,30],[30,105.2,30],[31,105.2,30],[32,105.2,30],[33,105.3,30],[34,105.3,30],[35,105.4,30],[36,105.6,30],[36.9,105.8,30],[37.9,106.1,30],[38.9,106.4,30],[39.8,106.8,30],[40.7,107.2,30],[41.6,107.7,30],[42.4,108.2,30],[43.2,108.8,30],[44,109.5,30],[44.7,110.1,30],[45.4,110.8,30],[46.1,111.6,30],[46.7,112.4,30],[47.3,113.2,30],[47.9,114,30],[48.5,114.8,30],[49,115.6,30],[49.6,116.5,30],[50.1,117.3,30],[50.7,118.1,30],[51.3,118.9,30],[51.8,119.8,30],[52.4,120.6,30],[53,121.4,30],[53.6,122.2,30],[54.2,123,30],[54.8,123.8,30],[55.4,124.5,30],[56.1,125.3,30],[56.7,126.1,30],[57.4,126.8,30],[58.1,127.6,30],[58.7,128.3,30],[59.4,129,30],[60.3,129.9,30],[61.6,131.2,30],[62.9,132.4,30],[64.2,133.6,30],[65.5,134.9,30],[66.9,136.1,30.1],[68.2,137.2,30.6],[69.5,138.2,31.3],[70.6,139.1,32.4],[71.7,139.8,33.7],[72.6,140.3,35.1],[73.4,140.7,36.7],[74.3,141,38.2],[75.4,141.3,39.6],[76.8,141.5,40.7],[78.4,141.6,41.5],[80.1,141.6,42],[81.9,141.5,42.2],[83.7,141.4,42.3],[85.5,141.2,42.4],[87.3,141.1,42.5],[89.1,140.9,42.5],[90.9,140.8,42.6],[92.7,140.6,42.7],[94.5,140.5,42.8],[96.3,140.3,42.8],[98.1,140.2,42.9],[99.9,140,43],[101.6,139.9,43.1],[103.4,139.7,43.1],[105.2,139.6,43.2],[107,139.4,43.3],[108.8,139.3,43.4],[110.4,139.1,43.4],[111.4,139.1,43.5],[112.4,139,43.5],[113.4,138.9,43.6],[114.4,138.8,43.6],[115.4,138.7,43.6],[116.4,138.6,43.6],[117.4,138.5,43.7],[118.4,138.4,43.6],[119.3,138.3,43.6],[120.3,138.2,43.6],[121.3,138.1,43.6],[122.3,138,43.5],[123.3,137.9,43.5],[124.3,137.7,43.4],[125.3,137.6,43.3],[126.3,137.5,43.2],[127.3,137.3,43.1],[128.2,137.2,43],[129.2,137,42.8],[130.2,136.9,42.7],[131.2,136.7,42.5],[132.2,136.6,42.4],[133.1,136.4,42.2],[134.1,136.2,42],[135.1,136.1,41.8],[136,135.9,41.6],[137,135.7,41.5],[138,135.6,41.3],[138.9,135.4,41.1],[139.9,135.2,40.9],[140.9,135.1,40.7],[141.8,134.9,40.5],[142.8,134.7,40.3],[143.8,134.6,40.1],[144.7,134.4,39.9],[145.7,134.2,39.8],[146.7,134.1,39.6],[147.6,133.9,39.4],[148.6,133.7,39.2],[149.6,133.6,39],[150.5,133.4,38.8],[151.5,133.2,38.6],[152.5,133,38.4],[153.4,132.9,38.2],[154.4,132.7,38.1],[155.4,132.5,37.9],[156.3,132.4,37.7],[157.3,132.2,37.5],[158.3,132,37.3],[159.2,131.9,37.1],[160.2,131.7,36.9],[161.2,131.5,36.7],[162.1,131.4,36.5],[163.1,131.2,36.3],[164.1,131,36.2],[165.1,130.9,36],[166,130.7,35.8],[167,130.5,35.6],[168,130.4,35.4],[168.9,130.2,35.2],[169.9,130,35]],[[-59,105.2,44],[-58,105.2,44],[-57,105.2,44],[-56,105.2,44],[-55,105.2,44],[-54,105.2,44],[-53,105.2,44],[-52,105.2,44],[-51,105.2,44],[-50,105.2,44],[-49,105.2,44],[-48,105.2,44],[-47,105.2,44],[-46,105.2,44],[-45,105.2,44],[-44,105.2,44],[-43,105.2,44],[-42,105.2,44],[-41,105.2,44],[-40,105.2,44],[-39,105.2,44],[-38,105.2,44],[-37,105.2,44],[-36,105.2,44],[-35,105.2,44],[-34,105.2,44],[-33,105.2,44],[-32,105.2,44],[-31,105.2,44],[-30,105.2,44],[-29,105.2,44],[-28,105.2,44],[-27,105.2,44],[-26,105.2,44],[-25,105.2,44],[-24,105.2,44],[-23,105.2,44],[-22,105.2,44],[-21,105.2,44],[-20,105.2,44],[-19,105.2,44],[-18,105.2,44],[-17,105.2,44],[-16,105.2,44],[-15,105.2,44],[-14,105.2,44],[-13,105.2,44],[-12,105.2,44],[-11,105.2,44],[-10,105.2,44],[-9,105.2,44],[-8,105.2,44],[-7,105.2,44],[-6,105.2,44],[-5,105.2,44],[-4,105.2,44],[-3,105.2,44],[-2,105.2,44],[-1,105.2,44],[0,105.2,44],[1,105.2,44],[2,105.2,44],[3,105.2,44],[4,105.2,44],[5,105.2,44],[6,105.2,44],[7,105.2,44],[8,105.2,44],[9,105.2,44],[10,105.2,44],[11,105.2,44],[12,105.2,44],[13,105.2,44],[14,105.2,44],[15,105.2,44],[16,105.2,44],[17,105.2,44],[18,105.2,44],[19,105.2,44],[20,105.2,44],[21,105.2,44],[22,105.2,44],[23,105.2,44],[24,105.2,44],[25,105.2,44],[26,105.2,44],[27,105.2,44],[28,105.2,44],[29,105.2,44],[30,105.2,44],[31,105.2,44],[32,105.2,44],[33,105.3,44],[34,105.3,43.9],[35,105.4,43.9],[36,105.6,43.8],[36.9,105.8,43.7],[37.9,106,43.6],[38.8,106.3,43.5],[39.8,106.7,43.3],[40.7,107.1,43.1],[41.5,107.6,42.9],[42.3,108.1,42.6],[43.1,108.6,42.4],[43.9,109.2,42.1],[44.6,109.9,41.8],[45.3,110.5,41.5],[45.9,111.2,41.2],[46.4,112,40.8],[47,112.7,40.5],[47.6,113.5,40.1],[48.1,114.2,39.7],[48.6,115,39.4],[49.1,115.8,39],[49.6,116.6,38.6],[50.2,117.3,38.3],[50.7,118.1,37.9],[51.2,118.9,37.6],[51.7,119.7,37.2],[52.3,120.4,36.8],[52.8,121.2,36.5],[53.4,121.9,36.2],[53.9,122.7,35.8],[54.5,123.4,35.5],[55.1,124.2,35.2],[55.7,124.9,34.9],[56.3,125.6,34.6],[57,126.4,34.3],[57.6,127.1,34],[58.2,127.8,33.7],[58.9,128.5,33.5],[59.6,129.2,33.2],[60.5,130.2,32.9],[61.8,131.4,32.5],[63.1,132.6,32.1],[64.4,133.8,31.7],[65.7,135,31.3],[67,136.2,31.1],[68.3,137.4,31.2],[69.6,138.5,31.7],[70.8,139.6,32.6],[71.8,140.5,33.8],[72.6,141.2,35.3],[73.4,141.8,36.7],[74.3,142.4,38.2],[75.4,142.9,39.5],[76.8,143.3,40.6],[78.4,143.5,41.4],[80.1,143.6,41.9],[81.9,143.5,42.2],[83.6,143.4,42.3],[85.4,143.2,42.4],[87.2,143.1,42.5],[89,142.9,42.5],[90.8,142.8,42.6],[92.6,142.6,42.7],[94.4,142.5,42.8],[96.2,142.3,42.8],[98,142.2,42.9],[99.8,142,43],[101.6,141.9,43.1],[103.4,141.7,43.1],[105.1,141.6,43.2],[106.9,141.4,43.3],[108.7,141.3,43.4],[110.3,141.1,43.4],[111.3,141.1,43.5],[112.3,141,43.5],[113.3,140.9,43.6],[114.3,140.8,43.6],[115.3,140.7,43.6],[116.3,140.6,43.6],[117.3,140.5,43.6],[118.3,140.4,43.6],[119.3,140.3,43.6],[120.3,140.2,43.6],[121.3,140.1,43.5],[122.3,140,43.4],[123.3,139.9,43.3],[124.2,139.7,43.2],[125.2,139.6,43.1],[126.2,139.5,43],[127.2,139.3,42.8],[128.2,139.2,42.7],[129.1,139.1,42.5],[130.1,138.9,42.3],[131.1,138.8,42.1],[132,138.6,41.9],[133,138.4,41.6],[134,138.3,41.4],[134.9,138.1,41.2],[135.9,137.9,40.9],[136.8,137.8,40.7],[137.8,137.6,40.4],[138.7,137.4,40.2],[139.7,137.3,39.9],[140.6,137.1,39.7],[141.6,136.9,39.4],[142.5,136.8,39.2],[143.5,136.6,38.9],[144.4,136.4,38.7],[145.4,136.3,38.4],[146.4,136.1,38.2],[147.3,135.9,37.9],[148.3,135.8,37.7],[149.2,135.6,37.4],[150.2,135.4,37.2],[151.1,135.3,36.9],[152.1,135.1,36.7],[153,135,36.4],[154,134.8,36.2],[154.9,134.6,35.9],[155.9,134.5,35.7],[156.9,134.3,35.4],[157.8,134.1,35.2],[158.8,134,34.9],[159.7,133.8,34.7],[160.7,133.6,34.4],[161.6,133.5,34.2],[162.6,133.3,33.9],[163.5,133.1,33.7],[164.5,133,33.4],[165.4,132.8,33.2],[166.4,132.6,32.9],[167.4,132.5,32.7],[168.3,132.3,32.4],[169.3,132.1,32.2]],[[-59,182.4,18],[-58,182.4,18],[-57,182.4,18],[-56,182.4,18],[-55,182.4,18],[-54,182.4,18],[-53,182.4,18],[-52,182.4,18],[-51,182.4,18],[-50,182.4,18],[-49,182.4,18],[-48,182.4,18],[-47,182.4,18],[-46,182.4,18],[-45,182.4,18],[-44,182.4,18],[-43,182.4,18],[-42,182.4,18],[-41,182.4,18],[-40,182.4,18],[-39,182.4,18],[-38,182.4,18],[-37,182.4,18],[-36,182.4,18],[-35,182.4,18],[-34,182.4,18],[-33,182.4,18],[-32,182.4,18],[-31,182.4,18],[-30,182.4,18],[-29,182.4,18],[-28,182.4,18],[-27,182.4,18],[-26,182.4,18],[-25,182.4,18],[-24,182.4,18],[-23,182.4,18],[-22,182.4,18],[-21,182.4,18],[-20,182.4,18],[-19,182.4,18],[-18,182.4,18],[-17,182.4,18],[-16,182.4,18],[-15,182.4,18],[-14,182.4,18],[-13,182.4,18],[-12,182.4,18],[-11,182.4,18],[-10,182.4,18],[-9,182.4,18],[-8,182.4,18],[-7,182.4,18],[-6,182.4,18],[-5,182.4,18],[-4,182.4,18],[-3,182.4,18],[-2,182.4,18],[-1,182.4,18],[0,182.4,18],[1,182.4,18],[2,182.4,18],[3,182.4,18],[4,182.4,18],[5,182.4,18],[6,182.4,18],[7,182.4,18],[8,182.4,18],[9,182.4,18],[10,182.4,18],[11,182.4,18],[12,182.4,18],[13,182.4,18],[14,182.4,18],[15,182.4,18],[16,182.4,18],[17,182.4,18],[18,182.4,18],[19,182.4,18],[20,182.4,18],[21,182.4,18],[22,182.4,18],[23,182.4,18],[24,182.4,18],[25,182.4,18],[26,182.4,18],[27,182.4,18],[28,182.4,18],[29,182.4,18],[30,182.4,18],[31,182.4,18],[32,182.4,18],[33,182.4,18],[34,182.3,18],[35,182.3,18.1],[36,182.2,18.1],[37,182,18.2],[38,181.9,18.3],[38.9,181.7,18.5],[39.9,181.4,18.7],[40.8,181.1,18.9],[41.7,180.8,19.1],[42.6,180.4,19.3],[43.5,180,19.6],[44.3,179.6,19.9],[45.1,179.1,20.2],[46,178.6,20.6],[46.7,178.1,20.9],[47.4,177.5,21.3],[48.2,176.9,21.7],[48.8,176.3,22.1],[49.5,175.7,22.5],[50.2,175.1,22.9],[50.9,174.5,23.3],[51.6,173.9,23.7],[52.3,173.3,24.1],[53,172.7,24.4],[53.7,172,24.8],[54.4,171.4,25.1],[55.1,170.8,25.5],[55.8,170.1,25.8],[56.5,169.5,26.1],[57.2,168.9,26.3],[57.9,168.2,26.6],[58.6,167.6,26.9],[59.3,166.9,27.1],[60.2,166.1,27.4],[61.5,164.9,27.8],[62.8,163.7,28.1],[64.1,162.5,28.5],[65.4,161.3,28.8],[66.6,160.1,29.2],[67.9,159,29.9],[69.1,157.9,30.7],[70.2,156.9,31.7],[71.2,156.1,32.9],[72.1,155.3,34.3],[72.9,154.6,35.7],[73.7,154,37.2],[74.6,153.4,38.6],[75.8,153,39.9],[77.3,152.6,40.9],[78.9,152.5,41.6],[80.7,152.4,42.1],[82.4,152.5,42.3],[84.2,152.7,42.3],[86,152.8,42.4],[87.8,153,42.5],[89.6,153.1,42.6],[91.4,153.3,42.6],[93.2,153.4,42.7],[95,153.6,42.8],[96.8,153.7,42.9],[98.6,153.9,42.9],[100.4,154,43],[102.2,154.2,43.1],[104,154.3,43.2],[105.7,154.5,43.2],[107.5,154.6,43.3],[109.3,154.8,43.4],[110.7,154.9,43.4],[111.7,155,43.5],[112.7,155.1,43.5],[113.7,155.1,43.6],[114.6,155.2,43.6],[115.6,155.3,43.6],[116.6,155.4,43.6],[117.6,155.5,43.6],[118.6,155.6,43.6],[119.6,155.7,43.5],[120.6,155.8,43.5],[121.6,155.9,43.4],[122.6,156,43.3],[123.6,156.2,43.2],[124.6,156.3,43],[125.5,156.4,42.9],[126.5,156.6,42.7],[127.5,156.7,42.5],[128.4,156.8,42.3],[129.4,157,42.1],[130.4,157.1,41.8],[131.3,157.3,41.5],[132.3,157.4,41.3],[133.2,157.6,41],[134.2,157.8,40.7],[135.1,157.9,40.4],[136,158.1,40.1],[137,158.3,39.8],[137.9,158.4,39.5],[138.8,158.6,39.2],[139.8,158.7,38.9],[140.7,158.9,38.5],[141.7,159.1,38.2],[142.6,159.2,37.9],[143.5,159.4,37.6],[144.5,159.6,37.3],[145.4,159.7,37],[146.4,159.9,36.7],[147.3,160.1,36.4],[148.2,160.2,36.1],[149.2,160.4,35.8],[150.1,160.5,35.5],[151,160.7,35.2],[152,160.9,34.9],[152.9,161,34.6],[153.9,161.2,34.3],[154.8,161.4,34],[155.7,161.5,33.7],[156.7,161.7,33.3],[157.6,161.8,33],[158.5,162,32.7],[159.5,162.2,32.4],[160.4,162.3,32.1],[161.4,162.5,31.8],[162.3,162.7,31.5],[163.2,162.8,31.2],[164.2,163,30.9],[165.1,163.1,30.6],[166,163.3,30.3],[167,163.5,30],[167.9,163.6,29.7],[168.9,163.8,29.4],[169.8,164,29.1]],[[-59,182.4,30],[-58,182.4,30],[-57,182.4,30],[-56,182.4,30],[-55,182.4,30],[-54,182.4,30],[-53,182.4,30],[-52,182.4,30],[-51,182.4,30],[-50,182.4,30],[-49,182.4,30],[-48,182.4,30],[-47,182.4,30],[-46,182.4,30],[-45,182.4,30],[-44,182.4,30],[-43,182.4,30],[-42,182.4,30],[-41,182.4,30],[-40,182.4,30],[-39,182.4,30],[-38,182.4,30],[-37,182.4,30],[-36,182.4,30],[-35,182.4,30],[-34,182.4,30],[-33,182.4,30],[-32,182.4,30],[-31,182.4,30],[-30,182.4,30],[-29,182.4,30],[-28,182.4,30],[-27,182.4,30],[-26,182.4,30],[-25,182.4,30],[-24,182.4,30],[-23,182.4,30],[-22,182.4,30],[-21,182.4,30],[-20,182.4,30],[-19,182.4,30],[-18,182.4,30],[-17,182.4,30],[-16,182.4,30],[-15,182.4,30],[-14,182.4,30],[-13,182.4,30],[-12,182.4,30],[-11,182.4,30],[-10,182.4,30],[-9,182.4,30],[-8,182.4,30],[-7,182.4,30],[-6,182.4,30],[-5,182.4,30],[-4,182.4,30],[-3,182.4,30],[-2,182.4,30],[-1,182.4,30],[0,182.4,30],[1,182.4,30],[2,182.4,30],[3,182.4,30],[4,182.4,30],[5,182.4,30],[6,182.4,30],[7,182.4,30],[8,182.4,30],[9,182.4,30],[10,182.4,30],[11,182.4,30],[12,182.4,30],[13,182.4,30],[14,182.4,30],[15,182.4,30],[16,182.4,30],[17,182.4,30],[18,182.4,30],[19,182.4,30],[20,182.4,30],[21,182.4,30],[22,182.4,30],[23,182.4,30],[24,182.4,30],[25,182.4,30],[26,182.4,30],[27,182.4,30],[28,182.4,30],[29,182.4,30],[30,182.4,30],[31,182.4,30],[32,182.4,30],[33,182.4,30],[34,182.4,30],[35,182.3,30],[36,182.3,30],[37,182.1,30],[38,182,30],[39,181.8,30],[39.9,181.5,30],[40.9,181.2,30],[41.8,180.9,30],[42.7,180.4,30],[43.6,180,30],[44.5,179.5,30],[45.3,179,30],[46.2,178.5,30],[47,177.9,30],[47.8,177.2,30],[48.5,176.6,30],[49.3,175.9,30],[50,175.3,30],[50.8,174.6,30],[51.5,174,30],[52.3,173.3,30],[53,172.6,30],[53.8,172,30],[54.5,171.3,30],[55.2,170.6,30],[56,169.9,30],[56.7,169.3,30],[57.5,168.6,30],[58.2,167.9,30],[58.9,167.2,30],[59.7,166.6,30],[60.7,165.7,30],[62,164.4,30],[63.3,163.2,30],[64.6,162,30],[65.9,160.8,30],[67.3,159.6,30.3],[68.6,158.5,30.8],[69.8,157.5,31.6],[71,156.7,32.8],[72,156.1,34.1],[72.8,155.6,35.6],[73.6,155.2,37.2],[74.6,154.9,38.6],[75.9,154.6,39.9],[77.3,154.4,40.9],[79,154.4,41.7],[80.7,154.4,42.1],[82.5,154.5,42.3],[84.3,154.7,42.3],[86.1,154.8,42.4],[87.9,155,42.5],[89.7,155.1,42.6],[91.4,155.3,42.6],[93.2,155.4,42.7],[95,155.6,42.8],[96.8,155.7,42.9],[98.6,155.9,42.9],[100.4,156,43],[102.2,156.2,43.1],[104,156.3,43.2],[105.8,156.5,43.2],[107.6,156.6,43.3],[109.4,156.8,43.4],[110.7,156.9,43.4],[111.7,157,43.5],[112.7,157.1,43.5],[113.7,157.1,43.6],[114.7,157.2,43.6],[115.7,157.3,43.6],[116.7,157.4,43.7],[117.7,157.5,43.7],[118.7,157.6,43.7],[119.7,157.7,43.7],[120.6,157.8,43.7],[121.6,157.9,43.6],[122.6,158.1,43.6],[123.6,158.2,43.6],[124.6,158.3,43.5],[125.6,158.4,43.5],[126.6,158.6,43.4],[127.6,158.7,43.4],[128.6,158.9,43.3],[129.6,159,43.2],[130.5,159.2,43.1],[131.5,159.3,43],[132.5,159.5,42.9],[133.5,159.7,42.8],[134.5,159.8,42.6],[135.4,160,42.5],[136.4,160.2,42.4],[137.4,160.3,42.3],[138.4,160.5,42.1],[139.3,160.7,42],[140.3,160.8,41.9],[141.3,161,41.7],[142.3,161.2,41.6],[143.3,161.3,41.5],[144.2,161.5,41.4],[145.2,161.7,41.2],[146.2,161.9,41.1],[147.2,162,41],[148.1,162.2,40.9],[149.1,162.4,40.7],[150.1,162.5,40.6],[151.1,162.7,40.5],[152,162.9,40.3],[153,163,40.2],[154,163.2,40.1],[155,163.4,40],[156,163.6,39.8],[156.9,163.7,39.7],[157.9,163.9,39.6],[158.9,164.1,39.4],[159.9,164.2,39.3],[160.8,164.4,39.2],[161.8,164.6,39.1],[162.8,164.7,38.9],[163.8,164.9,38.8],[164.7,165.1,38.7],[165.7,165.3,38.6],[166.7,165.4,38.4],[167.7,165.6,38.3],[168.7,165.8,38.2],[169.6,165.9,38]],[[-59,182.4,44],[-58,182.4,44],[-57,182.4,44],[-56,182.4,44],[-55,182.4,44],[-54,182.4,44],[-53,182.4,44],[-52,182.4,44],[-51,182.4,44],[-50,182.4,44],[-49,182.4,44],[-48,182.4,44],[-47,182.4,44],[-46,182.4,44],[-45,182.4,44],[-44,182.4,44],[-43,182.4,44],[-42,182.4,44],[-41,182.4,44],[-40,182.4,44],[-39,182.4,44],[-38,182.4,44],[-37,182.4,44],[-36,182.4,44],[-35,182.4,44],[-34,182.4,44],[-33,182.4,44],[-32,182.4,44],[-31,182.4,44],[-30,182.4,44],[-29,182.4,44],[-28,182.4,44],[-27,182.4,44],[-26,182.4,44],[-25,182.4,44],[-24,182.4,44],[-23,182.4,44],[-22,182.4,44],[-21,182.4,44],[-20,182.4,44],[-19,182.4,44],[-18,182.4,44],[-17,182.4,44],[-16,182.4,44],[-15,182.4,44],[-14,182.4,44],[-13,182.4,44],[-12,182.4,44],[-11,182.4,44],[-10,182.4,44],[-9,182.4,44],[-8,182.4,44],[-7,182.4,44],[-6,182.4,44],[-5,182.4,44],[-4,182.4,44],[-3,182.4,44],[-2,182.4,44],[-1,182.4,44],[0,182.4,44],[1,182.4,44],[2,182.4,44],[3,182.4,44],[4,182.4,44],[5,182.4,44],[6,182.4,44],[7,182.4,44],[8,182.4,44],[9,182.4,44],[10,182.4,44],[11,182.4,44],[12,182.4,44],[13,182.4,44],[14,182.4,44],[15,182.4,44],[16,182.4,44],[17,182.4,44],[18,182.4,44],[19,182.4,44],[20,182.4,44],[21,182.4,44],[22,182.4,44],[23,182.4,44],[24,182.4,44],[25,182.4,44],[26,182.4,44],[27,182.4,44],[28,182.4,44],[29,182.4,44],[30,182.4,44],[31,182.4,44],[32,182.4,44],[33,182.4,44],[34,182.3,43.9],[35,182.3,43.9],[36,182.2,43.8],[37,182,43.7],[37.9,181.9,43.6],[38.9,181.7,43.4],[39.8,181.4,43.2],[40.8,181.1,43],[41.7,180.8,42.7],[42.6,180.4,42.4],[43.4,180,42.1],[44.3,179.6,41.8],[45.1,179.1,41.4],[45.9,178.7,41],[46.6,178.1,40.6],[47.3,177.6,40.2],[48,177,39.8],[48.7,176.5,39.3],[49.4,175.9,38.8],[50,175.3,38.4],[50.7,174.7,37.9],[51.4,174.1,37.5],[52,173.5,37],[52.7,172.9,36.6],[53.4,172.3,36.2],[54.1,171.7,35.8],[54.8,171,35.5],[55.5,170.4,35.1],[56.2,169.8,34.7],[56.9,169.2,34.4],[57.6,168.5,34.1],[58.3,167.9,33.8],[59,167.2,33.5],[59.7,166.6,33.2],[60.8,165.5,32.8],[62.1,164.4,32.4],[63.4,163.2,32],[64.7,162,31.6],[66,160.8,31.2],[67.3,159.6,31.1],[68.7,158.5,31.3],[70.1,157.6,32],[71.3,157,33.2],[72.3,156.7,34.7],[73.1,156.5,36.2],[74,156.4,37.8],[75.1,156.3,39.2],[76.4,156.2,40.4],[78,156.3,41.3],[79.7,156.3,41.9],[81.4,156.5,42.2],[83.2,156.6,42.3],[85,156.8,42.4],[86.8,156.9,42.5],[88.6,157.1,42.5],[90.4,157.2,42.6],[92.2,157.3,42.7],[94,157.5,42.7],[95.8,157.6,42.8],[97.6,157.8,42.9],[99.4,157.9,43],[101.2,158.1,43],[102.9,158.2,43.1],[104.7,158.4,43.2],[106.5,158.5,43.3],[108.3,158.7,43.3],[110.1,158.8,43.4],[111.1,158.9,43.5],[112.1,159,43.5],[113.1,159.1,43.5],[114.1,159.2,43.6],[115.1,159.3,43.6],[116.1,159.4,43.6],[117.1,159.4,43.7],[118.1,159.5,43.6],[119.1,159.7,43.6],[120.1,159.8,43.6],[121.1,159.9,43.6],[122,160,43.5],[123,160.1,43.5],[124,160.2,43.4],[125,160.4,43.3],[126,160.5,43.2],[127,160.6,43.1],[128,160.8,43],[129,160.9,42.9],[129.9,161.1,42.7],[130.9,161.2,42.6],[131.9,161.4,42.4],[132.9,161.5,42.3],[133.8,161.7,42.1],[134.8,161.9,41.9],[135.8,162,41.7],[136.7,162.2,41.5],[137.7,162.4,41.3],[138.7,162.5,41.1],[139.6,162.7,40.9],[140.6,162.9,40.8],[141.6,163.1,40.6],[142.5,163.2,40.4],[143.5,163.4,40.2],[144.5,163.6,40],[145.4,163.7,39.8],[146.4,163.9,39.6],[147.4,164.1,39.4],[148.3,164.2,39.2],[149.3,164.4,39],[150.3,164.6,38.9],[151.2,164.7,38.7],[152.2,164.9,38.5],[153.2,165.1,38.3],[154.1,165.2,38.1],[155.1,165.4,37.9],[156.1,165.6,37.7],[157,165.7,37.5],[158,165.9,37.3],[159,166.1,37.2],[159.9,166.3,37],[160.9,166.4,36.8],[161.9,166.6,36.6],[162.8,166.8,36.4],[163.8,166.9,36.2],[164.8,167.1,36],[165.7,167.3,35.8],[166.7,167.4,35.6],[167.7,167.6,35.5],[168.7,167.8,35.3],[169.6,167.9,35.1]],[[-59,186.6,18],[-58,186.6,18],[-57,186.6,18],[-56,186.6,18],[-55,186.6,18],[-54,186.6,18],[-53,186.6,18],[-52,186.6,18],[-51,186.6,18],[-50,186.6,18],[-49,186.6,18],[-48,186.6,18],[-47,186.6,18],[-46,186.6,18],[-45,186.6,18],[-44,186.6,18],[-43,186.6,18],[-42,186.6,18],[-41,186.6,18],[-40,186.6,18],[-39,186.6,18],[-38,186.6,18],[-37,186.6,18],[-36,186.6,18],[-35,186.6,18],[-34,186.6,18],[-33,186.6,18],[-32,186.6,18],[-31,186.6,18],[-30,186.6,18],[-29,186.6,18],[-28,186.6,18],[-27,186.6,18],[-26,186.6,18],[-25,186.6,18],[-24,186.6,18],[-23,186.6,18],[-22,186.6,18],[-21,186.6,18],[-20,186.6,18],[-19,186.6,18],[-18,186.6,18],[-17,186.6,18],[-16,186.6,18],[-15,186.6,18],[-14,186.6,18],[-13,186.6,18],[-12,186.6,18],[-11,186.6,18],[-10,186.6,18],[-9,186.6,18],[-8,186.6,18],[-7,186.6,18],[-6,186.6,18],[-5,186.6,18],[-4,186.6,18],[-3,186.6,18],[-2,186.6,18],[-1,186.6,18],[0,186.6,18],[1,186.6,18],[2,186.6,18],[3,186.6,18],[4,186.6,18],[5,186.6,18],[6,186.6,18],[7,186.6,18],[8,186.6,18],[9,186.6,18],[10,186.6,18],[11,186.6,18],[12,186.6,18],[13,186.6,18],[14,186.6,18],[15,186.6,18],[16,186.6,18],[17,186.6,18],[18,186.6,18],[19,186.6,18],[20,186.6,18],[21,186.6,18],[22,186.6,18],[23,186.6,18],[24,186.6,18],[25,186.6,18],[26,186.6,18],[27,186.6,18],[28,186.6,18],[29,186.6,18],[30,186.6,18],[31,186.6,18],[32,186.6,18],[33,186.5,18],[34,186.5,18.1],[35,186.4,18.1],[36,186.3,18.2],[37,186.1,18.3],[37.9,185.9,18.4],[38.9,185.6,18.5],[39.8,185.2,18.7],[40.7,184.9,18.9],[41.6,184.5,19.1],[42.5,184,19.3],[43.3,183.6,19.5],[44.1,183,19.8],[44.9,182.4,20.1],[45.6,181.9,20.4],[46.3,181.2,20.7],[47,180.5,21.1],[47.6,179.9,21.4],[48.3,179.2,21.8],[48.9,178.5,22.1],[49.5,177.8,22.5],[50.1,177,22.8],[50.7,176.3,23.2],[51.3,175.6,23.5],[51.9,174.9,23.9],[52.5,174.2,24.2],[53.1,173.5,24.6],[53.8,172.8,24.9],[54.4,172.1,25.2],[55.1,171.4,25.5],[55.7,170.7,25.8],[56.4,170,26.1],[57,169.3,26.3],[57.7,168.6,26.6],[58.4,167.9,26.8],[59.1,167.2,27.1],[59.8,166.6,27.3],[61,165.4,27.6],[62.2,164.2,28],[63.5,163,28.3],[64.8,161.8,28.7],[66.1,160.6,29.1],[67.4,159.4,29.6],[68.6,158.3,30.3],[69.7,157.3,31.3],[70.8,156.4,32.4],[71.7,155.6,33.7],[72.6,154.9,35.1],[73.3,154.2,36.6],[74.2,153.6,38.1],[75.3,153.1,39.4],[76.7,152.8,40.5],[78.2,152.5,41.4],[79.9,152.4,41.9],[81.7,152.5,42.2],[83.5,152.6,42.3],[85.3,152.8,42.4],[87.1,152.9,42.5],[88.9,153.1,42.5],[90.7,153.2,42.6],[92.5,153.4,42.7],[94.3,153.5,42.8],[96.1,153.7,42.8],[97.8,153.8,42.9],[99.6,154,43],[101.4,154.1,43.1],[103.2,154.3,43.1],[105,154.4,43.2],[106.8,154.6,43.3],[108.6,154.7,43.4],[110.3,154.9,43.4],[111.3,154.9,43.5],[112.2,155,43.5],[113.2,155.1,43.6],[114.2,155.2,43.6],[115.2,155.3,43.6],[116.2,155.4,43.6],[117.2,155.5,43.6],[118.2,155.6,43.6],[119.2,155.7,43.6],[120.2,155.8,43.6],[121.2,155.9,43.5],[122.2,156,43.4],[123.2,156.1,43.3],[124.2,156.2,43.2],[125.1,156.4,43.1],[126.1,156.5,43],[127.1,156.6,42.9],[128.1,156.8,42.7],[129.1,156.9,42.5],[130,157.1,42.3],[131,157.2,42.1],[132,157.4,41.9],[132.9,157.6,41.7],[133.9,157.7,41.4],[134.8,157.9,41.2],[135.8,158.1,40.9],[136.7,158.2,40.7],[137.7,158.4,40.4],[138.7,158.5,40.2],[139.6,158.7,39.9],[140.6,158.9,39.7],[141.5,159,39.4],[142.5,159.2,39.2],[143.4,159.4,38.9],[144.4,159.5,38.7],[145.3,159.7,38.4],[146.3,159.9,38.2],[147.2,160,37.9],[148.2,160.2,37.7],[149.1,160.4,37.4],[150.1,160.5,37.2],[151.1,160.7,36.9],[152,160.9,36.7],[153,161,36.4],[153.9,161.2,36.2],[154.9,161.4,35.9],[155.8,161.5,35.7],[156.8,161.7,35.4],[157.7,161.9,35.2],[158.7,162,35],[159.6,162.2,34.7],[160.6,162.4,34.5],[161.6,162.5,34.2],[162.5,162.7,34],[163.5,162.9,33.7],[164.4,163,33.5],[165.4,163.2,33.2],[166.3,163.4,33],[167.3,163.5,32.7],[168.2,163.7,32.5],[169.2,163.9,32.2]],[[-59,186.6,30],[-58,186.6,30],[-57,186.6,30],[-56,186.6,30],[-55,186.6,30],[-54,186.6,30],[-53,186.6,30],[-52,186.6,30],[-51,186.6,30],[-50,186.6,30],[-49,186.6,30],[-48,186.6,30],[-47,186.6,30],[-46,186.6,30],[-45,186.6,30],[-44,186.6,30],[-43,186.6,30],[-42,186.6,30],[-41,186.6,30],[-40,186.6,30],[-39,186.6,30],[-38,186.6,30],[-37,186.6,30],[-36,186.6,30],[-35,186.6,30],[-34,186.6,30],[-33,186.6,30],[-32,186.6,30],[-31,186.6,30],[-30,186.6,30],[-29,186.6,30],[-28,186.6,30],[-27,186.6,30],[-26,186.6,30],[-25,186.6,30],[-24,186.6,30],[-23,186.6,30],[-22,186.6,30],[-21,186.6,30],[-20,186.6,30],[-19,186.6,30],[-18,186.6,30],[-17,186.6,30],[-16,186.6,30],[-15,186.6,30],[-14,186.6,30],[-13,186.6,30],[-12,186.6,30],[-11,186.6,30],[-10,186.6,30],[-9,186.6,30],[-8,186.6,30],[-7,186.6,30],[-6,186.6,30],[-5,186.6,30],[-4,186.6,30],[-3,186.6,30],[-2,186.6,30],[-1,186.6,30],[0,186.6,30],[1,186.6,30],[2,186.6,30],[3,186.6,30],[4,186.6,30],[5,186.6,30],[6,186.6,30],[7,186.6,30],[8,186.6,30],[9,186.6,30],[10,186.6,30],[11,186.6,30],[12,186.6,30],[13,186.6,30],[14,186.6,30],[15,186.6,30],[16,186.6,30],[17,186.6,30],[18,186.6,30],[19,186.6,30],[20,186.6,30],[21,186.6,30],[22,186.6,30],[23,186.6,30],[24,186.6,30],[25,186.6,30],[26,186.6,30],[27,186.6,30],[28,186.6,30],[29,186.6,30],[30,186.6,30],[31,186.6,30],[32,186.6,30],[33,186.5,30],[34,186.5,30],[35,186.4,30],[36,186.3,30],[37,186.1,30],[37.9,185.9,30],[38.9,185.6,30],[39.8,185.2,30],[40.8,184.9,30],[41.7,184.4,30],[42.5,183.9,30],[43.4,183.5,30],[44.2,182.9,30],[45,182.3,30],[45.8,181.7,30],[46.5,181,30],[47.2,180.2,30],[47.9,179.5,30],[48.6,178.8,30],[49.2,178,30],[49.9,177.3,30],[50.5,176.5,30],[51.2,175.7,30],[51.8,175,30],[52.5,174.2,30],[53.2,173.5,30],[53.8,172.7,30],[54.5,172,30],[55.2,171.3,30],[55.9,170.5,30],[56.5,169.8,30],[57.2,169.1,30],[57.9,168.4,30],[58.6,167.7,30],[59.4,167,30],[60.2,166.1,30],[61.5,164.9,30],[62.8,163.6,30],[64.2,162.4,30],[65.5,161.2,30],[66.8,160,30.1],[68.1,158.8,30.6],[69.4,157.8,31.3],[70.6,156.9,32.3],[71.6,156.3,33.6],[72.5,155.8,35.1],[73.3,155.3,36.6],[74.2,155,38.2],[75.4,154.7,39.5],[76.8,154.5,40.6],[78.4,154.4,41.5],[80.1,154.4,42],[81.9,154.5,42.2],[83.6,154.6,42.3],[85.4,154.8,42.4],[87.2,154.9,42.5],[89,155.1,42.5],[90.8,155.2,42.6],[92.6,155.4,42.7],[94.4,155.5,42.8],[96.2,155.7,42.8],[98,155.8,42.9],[99.8,156,43],[101.6,156.1,43.1],[103.4,156.3,43.1],[105.2,156.4,43.2],[106.9,156.6,43.3],[108.7,156.7,43.4],[110.3,156.9,43.4],[111.3,156.9,43.5],[112.3,157,43.5],[113.3,157.1,43.6],[114.3,157.2,43.6],[115.3,157.3,43.6],[116.3,157.4,43.6],[117.3,157.5,43.6],[118.3,157.6,43.6],[119.3,157.7,43.5],[120.3,157.8,43.5],[121.3,157.9,43.4],[122.3,158,43.3],[123.3,158.1,43.2],[124.2,158.3,43.1],[125.2,158.4,42.9],[126.2,158.5,42.7],[127.2,158.6,42.6],[128.1,158.8,42.3],[129.1,158.9,42.1],[130.1,159.1,41.9],[131,159.2,41.6],[132,159.4,41.4],[132.9,159.6,41.1],[133.9,159.7,40.8],[134.8,159.9,40.5],[135.7,160,40.2],[136.7,160.2,39.9],[137.6,160.4,39.6],[138.5,160.5,39.3],[139.5,160.7,39],[140.4,160.9,38.6],[141.4,161,38.3],[142.3,161.2,38],[143.2,161.3,37.7],[144.2,161.5,37.4],[145.1,161.7,37.1],[146.1,161.8,36.8],[147,162,36.5],[147.9,162.2,36.2],[148.9,162.3,35.9],[149.8,162.5,35.6],[150.7,162.7,35.3],[151.7,162.8,35],[152.6,163,34.7],[153.6,163.1,34.4],[154.5,163.3,34.1],[155.4,163.5,33.8],[156.4,163.6,33.4],[157.3,163.8,33.1],[158.2,164,32.8],[159.2,164.1,32.5],[160.1,164.3,32.2],[161.1,164.4,31.9],[162,164.6,31.6],[162.9,164.8,31.3],[163.9,164.9,31],[164.8,165.1,30.7],[165.7,165.3,30.4],[166.7,165.4,30.1],[167.6,165.6,29.8],[168.6,165.8,29.5],[169.5,165.9,29.2]],[[-59,186.6,44],[-58,186.6,44],[-57,186.6,44],[-56,186.6,44],[-55,186.6,44],[-54,186.6,44],[-53,186.6,44],[-52,186.6,44],[-51,186.6,44],[-50,186.6,44],[-49,186.6,44],[-48,186.6,44],[-47,186.6,44],[-46,186.6,44],[-45,186.6,44],[-44,186.6,44],[-43,186.6,44],[-42,186.6,44],[-41,186.6,44],[-40,186.6,44],[-39,186.6,44],[-38,186.6,44],[-37,186.6,44],[-36,186.6,44],[-35,186.6,44],[-34,186.6,44],[-33,186.6,44],[-32,186.6,44],[-31,186.6,44],[-30,186.6,44],[-29,186.6,44],[-28,186.6,44],[-27,186.6,44],[-26,186.6,44],[-25,186.6,44],[-24,186.6,44],[-23,186.6,44],[-22,186.6,44],[-21,186.6,44],[-20,186.6,44],[-19,186.6,44],[-18,186.6,44],[-17,186.6,44],[-16,186.6,44],[-15,186.6,44],[-14,186.6,44],[-13,186.6,44],[-12,186.6,44],[-11,186.6,44],[-10,186.6,44],[-9,186.6,44],[-8,186.6,44],[-7,186.6,44],[-6,186.6,44],[-5,186.6,44],[-4,186.6,44],[-3,186.6,44],[-2,186.6,44],[-1,186.6,44],[0,186.6,44],[1,186.6,44],[2,186.6,44],[3,186.6,44],[4,186.6,44],[5,186.6,44],[6,186.6,44],[7,186.6,44],[8,186.6,44],[9,186.6,44],[10,186.6,44],[11,186.6,44],[12,186.6,44],[13,186.6,44],[14,186.6,44],[15,186.6,44],[16,186.6,44],[17,186.6,44],[18,186.6,44],[19,186.6,44],[20,186.6,44],[21,186.6,44],[22,186.6,44],[23,186.6,44],[24,186.6,44],[25,186.6,44],[26,186.6,44],[27,186.6,44],[28,186.6,44],[29,186.6,44],[30,186.6,44],[31,186.6,44],[32,186.6,44],[33,186.5,44],[34,186.5,43.9],[35,186.4,43.9],[36,186.3,43.8],[36.9,186.1,43.7],[37.9,185.9,43.6],[38.9,185.6,43.4],[39.8,185.3,43.2],[40.7,184.9,43],[41.6,184.5,42.8],[42.4,184.1,42.5],[43.3,183.6,42.2],[44.1,183.1,41.9],[44.8,182.5,41.6],[45.6,181.9,41.2],[46.2,181.3,40.9],[46.9,180.7,40.5],[47.5,180,40.1],[48.1,179.3,39.7],[48.7,178.6,39.3],[49.3,177.9,38.9],[49.9,177.2,38.5],[50.5,176.5,38.1],[51.1,175.8,37.6],[51.7,175.1,37.3],[52.3,174.4,36.9],[52.9,173.7,36.5],[53.5,173.1,36.1],[54.1,172.4,35.7],[54.8,171.7,35.4],[55.4,171,35.1],[56.1,170.3,34.7],[56.7,169.6,34.4],[57.4,168.9,34.1],[58.1,168.2,33.8],[58.7,167.6,33.6],[59.4,166.9,33.3],[60.3,166,33],[61.6,164.8,32.5],[62.9,163.6,32.1],[64.1,162.4,31.8],[65.4,161.2,31.4],[66.8,160.1,31.1],[68.1,158.9,31.2],[69.5,157.9,31.7],[70.8,157.2,32.7],[71.9,156.8,34],[72.8,156.5,35.6],[73.6,156.4,37.2],[74.6,156.3,38.7],[75.9,156.3,40],[77.4,156.2,41],[79,156.3,41.7],[80.7,156.4,42.1],[82.5,156.5,42.3],[84.3,156.7,42.3],[86.1,156.8,42.4],[87.9,157,42.5],[89.7,157.1,42.6],[91.5,157.3,42.6],[93.3,157.4,42.7],[95.1,157.6,42.8],[96.9,157.7,42.9],[98.7,157.9,42.9],[100.4,158,43],[102.2,158.2,43.1],[104,158.3,43.2],[105.8,158.5,43.2],[107.6,158.6,43.3],[109.4,158.8,43.4],[110.7,158.9,43.4],[111.7,159,43.5],[112.7,159.1,43.5],[113.7,159.1,43.6],[114.7,159.2,43.6],[115.7,159.3,43.6],[116.7,159.4,43.7],[117.7,159.5,43.7],[118.7,159.6,43.7],[119.7,159.7,43.7],[120.7,159.8,43.7],[121.7,159.9,43.6],[122.6,160.1,43.6],[123.6,160.2,43.6],[124.6,160.3,43.5],[125.6,160.4,43.5],[126.6,160.6,43.4],[127.6,160.7,43.4],[128.6,160.9,43.3],[129.6,161,43.2],[130.6,161.2,43.1],[131.5,161.3,43],[132.5,161.5,42.9],[133.5,161.7,42.8],[134.5,161.8,42.6],[135.4,162,42.5],[136.4,162.2,42.4],[137.4,162.3,42.3],[138.4,162.5,42.1],[139.4,162.7,42],[140.3,162.8,41.9],[141.3,163,41.7],[142.3,163.2,41.6],[143.3,163.4,41.5],[144.2,163.5,41.4],[145.2,163.7,41.2],[146.2,163.9,41.1],[147.2,164,41],[148.2,164.2,40.8],[149.1,164.4,40.7],[150.1,164.5,40.6],[151.1,164.7,40.5],[152.1,164.9,40.3],[153,165.1,40.2],[154,165.2,40.1],[155,165.4,40],[156,165.6,39.8],[156.9,165.7,39.7],[157.9,165.9,39.6],[158.9,166.1,39.4],[159.9,166.2,39.3],[160.9,166.4,39.2],[161.8,166.6,39.1],[162.8,166.7,38.9],[163.8,166.9,38.8],[164.8,167.1,38.7],[165.7,167.3,38.6],[166.7,167.4,38.4],[167.7,167.6,38.3],[168.7,167.8,38.2],[169.6,167.9,38]],[[-59,190.8,18],[-58,190.8,18],[-57,190.8,18],[-56,190.8,18],[-55,190.8,18],[-54,190.8,18],[-53,190.8,18],[-52,190.8,18],[-51,190.8,18],[-50,190.8,18],[-49,190.8,18],[-48,190.8,18],[-47,190.8,18],[-46,190.8,18],[-45,190.8,18],[-44,190.8,18],[-43,190.8,18],[-42,190.8,18],[-41,190.8,18],[-40,190.8,18],[-39,190.8,18],[-38,190.8,18],[-37,190.8,18],[-36,190.8,18],[-35,190.8,18],[-34,190.8,18],[-33,190.8,18],[-32,190.8,18],[-31,190.8,18],[-30,190.8,18],[-29,190.8,18],[-28,190.8,18],[-27,190.8,18],[-26,190.8,18],[-25,190.8,18],[-24,190.8,18],[-23,190.8,18],[-22,190.8,18],[-21,190.8,18],[-20,190.8,18],[-19,190.8,18],[-18,190.8,18],[-17,190.8,18],[-16,190.8,18],[-15,190.8,18],[-14,190.8,18],[-13,190.8,18],[-12,190.8,18],[-11,190.8,18],[-10,190.8,18],[-9,190.8,18],[-8,190.8,18],[-7,190.8,18],[-6,190.8,18],[-5,190.8,18],[-4,190.8,18],[-3,190.8,18],[-2,190.8,18],[-1,190.8,18],[0,190.8,18],[1,190.8,18],[2,190.8,18],[3,190.8,18],[4,190.8,18],[5,190.8,18],[6,190.8,18],[7,190.8,18],[8,190.8,18],[9,190.8,18],[10,190.8,18],[11,190.8,18],[12,190.8,18],[13,190.8,18],[14,190.8,18],[15,190.8,18],[16,190.8,18],[17,190.8,18],[18,190.8,18],[19,190.8,18],[20,190.8,18],[21,190.8,18],[22,190.8,18],[23,190.8,18],[24,190.8,18],[25,190.8,18],[26,190.8,18],[27,190.8,18],[28,190.8,18],[29,190.8,18],[30,190.8,18],[31,190.8,18],[32,190.8,18],[33,190.7,18],[34,190.7,18.1],[35,190.6,18.1],[36,190.4,18.2],[36.9,190.2,18.2],[37.9,190,18.3],[38.8,189.6,18.5],[39.8,189.3,18.6],[40.7,188.9,18.8],[41.5,188.4,19],[42.3,187.9,19.2],[43.2,187.4,19.4],[43.9,186.7,19.7],[44.6,186.1,19.9],[45.3,185.4,20.2],[45.9,184.7,20.5],[46.5,183.9,20.8],[47.1,183.2,21.1],[47.7,182.4,21.4],[48.2,181.6,21.7],[48.7,180.8,22],[49.2,180,22.3],[49.8,179.3,22.7],[50.3,178.5,23],[50.8,177.7,23.3],[51.4,176.9,23.6],[51.9,176.1,23.9],[52.5,175.3,24.2],[53,174.6,24.5],[53.6,173.8,24.8],[54.2,173,25.1],[54.7,172.3,25.4],[55.4,171.5,25.7],[56,170.8,25.9],[56.6,170.1,26.2],[57.2,169.3,26.4],[57.9,168.6,26.7],[58.5,167.9,26.9],[59.2,167.2,27.1],[59.9,166.5,27.3],[61.1,165.3,27.7],[62.4,164,28],[63.7,162.8,28.4],[65,161.6,28.7],[66.3,160.4,29.1],[67.5,159.3,29.7],[68.8,158.2,30.5],[69.9,157.2,31.4],[70.9,156.3,32.6],[71.8,155.5,33.9],[72.7,154.8,35.3],[73.4,154.2,36.8],[74.3,153.6,38.3],[75.5,153.1,39.6],[76.9,152.7,40.7],[78.5,152.5,41.5],[80.2,152.4,42],[82,152.5,42.2],[83.8,152.6,42.3],[85.5,152.8,42.4],[87.3,152.9,42.5],[89.1,153.1,42.5],[90.9,153.2,42.6],[92.7,153.4,42.7],[94.5,153.5,42.8],[96.3,153.7,42.8],[98.1,153.8,42.9],[99.9,154,43],[101.7,154.1,43.1],[103.5,154.3,43.1],[105.3,154.4,43.2],[107.1,154.6,43.3],[108.8,154.7,43.4],[110.4,154.9,43.4],[111.4,154.9,43.5],[112.4,155,43.5],[113.4,155.1,43.6],[114.4,155.2,43.6],[115.4,155.3,43.6],[116.4,155.4,43.6],[117.4,155.5,43.7],[118.4,155.6,43.6],[119.4,155.7,43.6],[120.3,155.8,43.6],[121.3,155.9,43.6],[122.3,156,43.5],[123.3,156.1,43.5],[124.3,156.3,43.4],[125.3,156.4,43.3],[126.3,156.5,43.2],[127.3,156.7,43.1],[128.2,156.8,43],[129.2,157,42.8],[130.2,157.1,42.7],[131.2,157.3,42.5],[132.2,157.4,42.4],[133.1,157.6,42.2],[134.1,157.8,42],[135.1,157.9,41.8],[136,158.1,41.6],[137,158.3,41.5],[138,158.4,41.3],[138.9,158.6,41.1],[139.9,158.8,40.9],[140.9,158.9,40.7],[141.8,159.1,40.5],[142.8,159.3,40.3],[143.8,159.4,40.1],[144.7,159.6,39.9],[145.7,159.8,39.8],[146.7,159.9,39.6],[147.6,160.1,39.4],[148.6,160.3,39.2],[149.6,160.4,39],[150.5,160.6,38.8],[151.5,160.8,38.6],[152.5,161,38.4],[153.4,161.1,38.2],[154.4,161.3,38],[155.4,161.5,37.9],[156.3,161.6,37.7],[157.3,161.8,37.5],[158.3,162,37.3],[159.3,162.1,37.1],[160.2,162.3,36.9],[161.2,162.5,36.7],[162.2,162.6,36.5],[163.1,162.8,36.3],[164.1,163,36.2],[165.1,163.1,36],[166,163.3,35.8],[167,163.5,35.6],[168,163.6,35.4],[168.9,163.8,35.2],[169.9,164,35]],[[-59,190.8,30],[-58,190.8,30],[-57,190.8,30],[-56,190.8,30],[-55,190.8,30],[-54,190.8,30],[-53,190.8,30],[-52,190.8,30],[-51,190.8,30],[-50,190.8,30],[-49,190.8,30],[-48,190.8,30],[-47,190.8,30],[-46,190.8,30],[-45,190.8,30],[-44,190.8,30],[-43,190.8,30],[-42,190.8,30],[-41,190.8,30],[-40,190.8,30],[-39,190.8,30],[-38,190.8,30],[-37,190.8,30],[-36,190.8,30],[-35,190.8,30],[-34,190.8,30],[-33,190.8,30],[-32,190.8,30],[-31,190.8,30],[-30,190.8,30],[-29,190.8,30],[-28,190.8,30],[-27,190.8,30],[-26,190.8,30],[-25,190.8,30],[-24,190.8,30],[-23,190.8,30],[-22,190.8,30],[-21,190.8,30],[-20,190.8,30],[-19,190.8,30],[-18,190.8,30],[-17,190.8,30],[-16,190.8,30],[-15,190.8,30],[-14,190.8,30],[-13,190.8,30],[-12,190.8,30],[-11,190.8,30],[-10,190.8,30],[-9,190.8,30],[-8,190.8,30],[-7,190.8,30],[-6,190.8,30],[-5,190.8,30],[-4,190.8,30],[-3,190.8,30],[-2,190.8,30],[-1,190.8,30],[0,190.8,30],[1,190.8,30],[2,190.8,30],[3,190.8,30],[4,190.8,30],[5,190.8,30],[6,190.8,30],[7,190.8,30],[8,190.8,30],[9,190.8,30],[10,190.8,30],[11,190.8,30],[12,190.8,30],[13,190.8,30],[14,190.8,30],[15,190.8,30],[16,190.8,30],[17,190.8,30],[18,190.8,30],[19,190.8,30],[20,190.8,30],[21,190.8,30],[22,190.8,30],[23,190.8,30],[24,190.8,30],[25,190.8,30],[26,190.8,30],[27,190.8,30],[28,190.8,30],[29,190.8,30],[30,190.8,30],[31,190.8,30],[32,190.8,30],[33,190.7,30],[34,190.7,30],[35,190.6,30],[36,190.4,30],[36.9,190.2,30],[37.9,189.9,30],[38.9,189.6,30],[39.8,189.2,30],[40.7,188.8,30],[41.6,188.3,30],[42.4,187.8,30],[43.2,187.2,30],[44,186.5,30],[44.7,185.9,30],[45.4,185.2,30],[46.1,184.4,30],[46.7,183.6,30],[47.3,182.8,30],[47.9,182,30],[48.5,181.2,30],[49,180.4,30],[49.6,179.5,30],[50.1,178.7,30],[50.7,177.9,30],[51.3,177.1,30],[51.8,176.2,30],[52.4,175.4,30],[53,174.6,30],[53.6,173.8,30],[54.2,173,30],[54.8,172.2,30],[55.4,171.5,30],[56.1,170.7,30],[56.7,169.9,30],[57.4,169.2,30],[58.1,168.4,30],[58.7,167.7,30],[59.4,167,30],[60.3,166.1,30],[61.6,164.8,30],[62.9,163.6,30],[64.2,162.4,30],[65.5,161.1,30],[66.9,159.9,30.1],[68.2,158.8,30.6],[69.5,157.8,31.3],[70.6,156.9,32.4],[71.7,156.2,33.7],[72.6,155.7,35.1],[73.4,155.3,36.7],[74.3,155,38.2],[75.4,154.7,39.6],[76.8,154.5,40.7],[78.4,154.4,41.5],[80.1,154.4,42],[81.9,154.5,42.2],[83.7,154.6,42.3],[85.5,154.8,42.4],[87.3,154.9,42.5],[89.1,155.1,42.5],[90.9,155.2,42.6],[92.7,155.4,42.7],[94.5,155.5,42.8],[96.3,155.7,42.8],[98.1,155.8,42.9],[99.9,156,43],[101.6,156.1,43.1],[103.4,156.3,43.1],[105.2,156.4,43.2],[107,156.6,43.3],[108.8,156.7,43.4],[110.4,156.9,43.4],[111.4,156.9,43.5],[112.4,157,43.5],[113.4,157.1,43.6],[114.4,157.2,43.6],[115.4,157.3,43.6],[116.4,157.4,43.6],[117.4,157.5,43.6],[118.4,157.6,43.6],[119.3,157.7,43.6],[120.3,157.8,43.5],[121.3,157.9,43.5],[122.3,158,43.4],[123.3,158.1,43.3],[124.3,158.3,43.2],[125.3,158.4,43.1],[126.3,158.5,43],[127.2,158.7,42.8],[128.2,158.8,42.6],[129.2,159,42.5],[130.2,159.1,42.3],[131.1,159.3,42.1],[132.1,159.4,41.9],[133,159.6,41.6],[134,159.7,41.4],[135,159.9,41.1],[135.9,160.1,40.9],[136.9,160.2,40.6],[137.8,160.4,40.4],[138.8,160.6,40.1],[139.7,160.7,39.9],[140.7,160.9,39.6],[141.6,161.1,39.4],[142.6,161.2,39.1],[143.5,161.4,38.9],[144.5,161.6,38.7],[145.5,161.7,38.4],[146.4,161.9,38.2],[147.4,162.1,37.9],[148.3,162.2,37.7],[149.3,162.4,37.4],[150.2,162.6,37.2],[151.2,162.7,36.9],[152.1,162.9,36.7],[153.1,163.1,36.4],[154,163.2,36.2],[155,163.4,35.9],[156,163.6,35.7],[156.9,163.7,35.4],[157.9,163.9,35.2],[158.8,164.1,34.9],[159.8,164.2,34.7],[160.7,164.4,34.4],[161.7,164.6,34.2],[162.6,164.7,33.9],[163.6,164.9,33.7],[164.5,165.1,33.4],[165.5,165.2,33.2],[166.4,165.4,32.9],[167.4,165.5,32.7],[168.4,165.7,32.4],[169.3,165.9,32.2]],[[-59,190.8,44],[-58,190.8,44],[-57,190.8,44],[-56,190.8,44],[-55,190.8,44],[-54,190.8,44],[-53,190.8,44],[-52,190.8,44],[-51,190.8,44],[-50,190.8,44],[-49,190.8,44],[-48,190.8,44],[-47,190.8,44],[-46,190.8,44],[-45,190.8,44],[-44,190.8,44],[-43,190.8,44],[-42,190.8,44],[-41,190.8,44],[-40,190.8,44],[-39,190.8,44],[-38,190.8,44],[-37,190.8,44],[-36,190.8,44],[-35,190.8,44],[-34,190.8,44],[-33,190.8,44],[-32,190.8,44],[-31,190.8,44],[-30,190.8,44],[-29,190.8,44],[-28,190.8,44],[-27,190.8,44],[-26,190.8,44],[-25,190.8,44],[-24,190.8,44],[-23,190.8,44],[-22,190.8,44],[-21,190.8,44],[-20,190.8,44],[-19,190.8,44],[-18,190.8,44],[-17,190.8,44],[-16,190.8,44],[-15,190.8,44],[-14,190.8,44],[-13,190.8,44],[-12,190.8,44],[-11,190.8,44],[-10,190.8,44],[-9,190.8,44],[-8,190.8,44],[-7,190.8,44],[-6,190.8,44],[-5,190.8,44],[-4,190.8,44],[-3,190.8,44],[-2,190.8,44],[-1,190.8,44],[0,190.8,44],[1,190.8,44],[2,190.8,44],[3,190.8,44],[4,190.8,44],[5,190.8,44],[6,190.8,44],[7,190.8,44],[8,190.8,44],[9,190.8,44],[10,190.8,44],[11,190.8,44],[12,190.8,44],[13,190.8,44],[14,190.8,44],[15,190.8,44],[16,190.8,44],[17,190.8,44],[18,190.8,44],[19,190.8,44],[20,190.8,44],[21,190.8,44],[22,190.8,44],[23,190.8,44],[24,190.8,44],[25,190.8,44],[26,190.8,44],[27,190.8,44],[28,190.8,44],[29,190.8,44],[30,190.8,44],[31,190.8,44],[32,190.8,44],[33,190.7,44],[34,190.7,43.9],[35,190.6,43.9],[36,190.4,43.8],[36.9,190.2,43.7],[37.9,190,43.6],[38.8,189.7,43.5],[39.8,189.3,43.3],[40.7,188.9,43.1],[41.5,188.4,42.9],[42.3,187.9,42.6],[43.1,187.4,42.4],[43.9,186.8,42.1],[44.6,186.1,41.8],[45.3,185.5,41.5],[45.9,184.8,41.2],[46.4,184,40.8],[47,183.3,40.5],[47.6,182.5,40.1],[48.1,181.8,39.7],[48.6,181,39.4],[49.1,180.2,39],[49.6,179.4,38.6],[50.2,178.7,38.3],[50.7,177.9,37.9],[51.2,177.1,37.6],[51.7,176.3,37.2],[52.3,175.6,36.8],[52.8,174.8,36.5],[53.4,174.1,36.2],[53.9,173.3,35.8],[54.5,172.6,35.5],[55.1,171.8,35.2],[55.7,171.1,34.9],[56.3,170.4,34.6],[57,169.6,34.3],[57.6,168.9,34],[58.2,168.2,33.7],[58.9,167.5,33.5],[59.6,166.8,33.2],[60.5,165.8,32.9],[61.8,164.6,32.5],[63.1,163.4,32.1],[64.4,162.2,31.7],[65.7,161,31.3],[67,159.8,31.1],[68.4,158.7,31.2],[69.8,157.8,31.8],[71,157.1,32.9],[72.1,156.7,34.3],[72.9,156.5,35.9],[73.8,156.4,37.4],[74.8,156.3,38.9],[76.1,156.2,40.2],[77.6,156.3,41.1],[79.3,156.3,41.8],[81.1,156.4,42.1],[82.8,156.6,42.3],[84.6,156.7,42.4],[86.4,156.9,42.4],[88.2,157,42.5],[90,157.2,42.6],[91.8,157.3,42.7],[93.6,157.5,42.7],[95.4,157.6,42.8],[97.2,157.8,42.9],[99,157.9,43],[100.8,158.1,43],[102.6,158.2,43.1],[104.4,158.4,43.2],[106.1,158.5,43.3],[107.9,158.7,43.3],[109.7,158.8,43.4],[110.9,158.9,43.5],[111.9,159,43.5],[112.9,159.1,43.5],[113.9,159.2,43.6],[114.9,159.2,43.6],[115.9,159.3,43.6],[116.9,159.4,43.6],[117.9,159.5,43.6],[118.9,159.6,43.6],[119.8,159.7,43.5],[120.8,159.8,43.5],[121.8,160,43.3],[122.8,160.1,43.2],[123.8,160.2,43.1],[124.8,160.3,43],[125.8,160.5,42.8],[126.7,160.6,42.6],[127.7,160.7,42.4],[128.7,160.9,42.2],[129.6,161,42],[130.6,161.2,41.8],[131.5,161.3,41.5],[132.5,161.5,41.2],[133.4,161.6,40.9],[134.4,161.8,40.6],[135.3,162,40.3],[136.2,162.1,40],[137.2,162.3,39.7],[138.1,162.5,39.4],[139.1,162.6,39.1],[140,162.8,38.8],[140.9,162.9,38.5],[141.9,163.1,38.2],[142.8,163.3,37.9],[143.8,163.4,37.6],[144.7,163.6,37.3],[145.6,163.8,36.9],[146.6,163.9,36.6],[147.5,164.1,36.3],[148.4,164.3,36],[149.4,164.4,35.7],[150.3,164.6,35.4],[151.3,164.7,35.1],[152.2,164.9,34.8],[153.1,165.1,34.5],[154.1,165.2,34.2],[155,165.4,33.9],[155.9,165.6,33.6],[156.9,165.7,33.3],[157.8,165.9,33],[158.8,166,32.7],[159.7,166.2,32.4],[160.6,166.4,32.1],[161.6,166.5,31.7],[162.5,166.7,31.4],[163.4,166.9,31.1],[164.4,167,30.8],[165.3,167.2,30.5],[166.3,167.3,30.2],[167.2,167.5,29.9],[168.1,167.7,29.6],[169.1,167.8,29.3]]];
const BC = {"x":70,"z":30,"r":17}, BLOWERS = [52,148], BW = 36;
const els = {}; for (const kind of ["mix", "cold"]) els[kind] = [...Array(8).keys()].map((j) => svg.querySelector('[data-wisp="' + kind + j + '"]'));
const wheels = BLOWERS.map((_, i) => q("wheel" + i));
const dropsEl = q("drops"), speedEl = q("speed"), leds = [0, 1, 2].map((i) => q("led" + i));
const wheelD = (face, spin) => { let d = ""; for (let i = 0; i < 18; i++) { const a = spin + (i * 2 * Math.PI) / 18; const p = (r, da) => iso([BC.x + Math.cos(a + da) * r, face, BC.z + Math.sin(a + da) * r], P); const A = p(6.5, 0), B = p(10.6, 0.32); d += "M" + A[0].toFixed(1) + " " + A[1].toFixed(1) + "L" + B[0].toFixed(1) + " " + B[1].toFixed(1); } return d; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const SPEEDS = [["L",360],["M",480],["H",600]];

const parcels = [];
const spawn = (p) => { p.path = PATHS[Math.floor(rand() * PATHS.length)]; p.t = 0; };
for (let i = 0; i < 150; i++) { const p = {}; spawn(p); p.t = rand() * p.path.length; parcels.push(p); }
const drops = [];
let dropCarry = 0;

let cfm = 600, target = cfm, rate = 0, spin = 0, touring = true, clock = 0, frame = 0, last = 0, visible = false, idle = 0, pick = 2;
const TOUR = [[2, 6], [1, 5], [0, 6], [1, 4]];
const TOUR_T = TOUR.reduce((s, [, d]) => s + d, 0);
const tourAt = (t) => { let u = t % TOUR_T; for (const [x, d] of TOUR) { if (u < d) return x; u -= d; } return 2; };

function draw() {
  const out = { mix: Array(SEGS).fill(""), cold: Array(SEGS).fill("") };
  const gap = 2.4 * (cfm / 600);
  for (const p of parcels) {
    const pts = [];
    for (let j = 0; j <= SEGS; j++) pts.push(sampleAt(p.path, p.t - j * gap));
    wisp(pts, out[pts[0][0] > 32 ? "cold" : "mix"], V, BOXES, P);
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
  while (dropCarry >= 1) { dropCarry -= 1; drops.push([28 + rand() * 8, 10 + rand() * 180, 19]); }
  for (let i = drops.length - 1; i >= 0; i--) { drops[i][2] -= 10 * dt; if (drops[i][2] < 15.6) drops.splice(i, 1); }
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
