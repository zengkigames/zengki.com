// Brush engine: paints sumi-ink strokes with individual bristles, so a stroke
// has a wet core, ragged edges and dry-brush streaks (kasure) as the ink runs out.
// Used by the loader (painted live), the header mark, and tools/export-logo.js.

// ---------- small deterministic helpers ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(seed, i) {
  let h = (seed * 374761393 + i * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// smooth 1D value noise in [0,1]
function vnoise(seed, x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(seed, i) * (1 - u) + hash(seed, i + 1) * u;
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- geometry ----------
// Catmull-Rom spline through the control points, resampled evenly by arc length.
function sampleSpline(pts, step) {
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  const dense = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    for (let j = 0; j < 60; j++) {
      const t = j / 60, t2 = t * t, t3 = t2 * t;
      dense.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  dense.push(pts[pts.length - 1]);

  const out = [dense[0]];
  let acc = 0;
  for (let i = 1; i < dense.length; i++) {
    const [ax, ay] = dense[i - 1], [bx, by] = dense[i];
    let seg = Math.hypot(bx - ax, by - ay);
    let from = 0;
    while (acc + (seg - from) >= step) {
      const need = step - acc;
      from += need;
      const k = from / seg;
      out.push([ax + (bx - ax) * k, ay + (by - ay) * k]);
      acc = 0;
    }
    acc += seg - from;
  }
  const last = dense[dense.length - 1];
  if (Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > step * 0.3) out.push(last);
  return out;
}

// width profile: piecewise-linear through [t, w] pairs
function profileAt(profile, t) {
  if (t <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    if (t <= profile[i][0]) {
      const [t0, w0] = profile[i - 1], [t1, w1] = profile[i];
      return w0 + (w1 - w0) * ((t - t0) / (t1 - t0));
    }
  }
  return profile[profile.length - 1][1];
}

/**
 * Build a stroke: centerline samples plus every bristle's path and ink.
 * def: { pts, width, profile:[[t,w]...], dry (0..1 how dry the tail gets),
 *        dryStart (t where drying begins), bristles, seed, step }
 */
export function buildStroke(def) {
  const step = def.step || 1.6;
  const seed = def.seed || 7;
  const R = rng(seed);
  const c = sampleSpline(def.pts, step);
  const n = c.length;
  const K = def.bristles || 64;

  // tangents / normals
  const nx = new Float32Array(n), ny = new Float32Array(n), W = new Float32Array(n), T = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = c[Math.max(0, i - 2)], b = c[Math.min(n - 1, i + 2)];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    nx[i] = -dy / L; ny[i] = dx / L;
    const t = i / (n - 1);
    T[i] = t;
    W[i] = def.width * profileAt(def.profile, t) * (0.96 + 0.08 * vnoise(seed + 3, i * step / 55));
  }

  if (def.anchor) {
    const { side, from } = def.anchor;
    const i0 = Math.round(from * (n - 1));
    const ref = W[i0];
    for (let i = i0; i < n; i++) {
      const sh = side * (ref - W[i]) * 0.36;
      c[i] = [c[i][0] + nx[i] * sh, c[i][1] + ny[i] * sh];
    }
  }

  // bristles across the brush, denser in the middle
  const bristles = [];
  for (let k = 0; k < K; k++) {
    const u = (k + 0.5) / K * 2 - 1;                       // -1..1
    const o = Math.sign(u) * Math.pow(Math.abs(u), 1.12) * 0.5 + (R() - 0.5) * 0.02;
    const shade = 10 + Math.floor(R() * 26);
    const e2 = Math.pow(Math.abs(o) * 2, 2.2);
    // flying white: bristles near one edge peel away in clumps, leaving paper between
    const sp = def.split;
    const clump = Math.floor(k / (sp?.clump || 6));
    const ch = hash(seed * 7 + 1, clump);
    const splits = sp && o * sp.side > 0.5 - (sp.frac || 0.3) && ch > (sp.rare ?? 0.5);
    bristles.push({
      o,
      split: splits ? 0.3 + ch * 0.75 + R() * 0.06 : 0,
      clumpSeed: (seed * 53 + clump * 389) | 0,
      start: Math.round((e2 * W[0] * 0.38 + R() * 3) / step) + 1,
      end: n - Math.round((e2 * W[n - 1] * 0.32 + R() * 4) / step),
      seed: (seed * 131 + k * 977) | 0,
      ink: 0.75 + R() * 0.5,
      thick: 0.85 + R() * 0.5,
      color: `rgba(${shade},${shade},${shade + 2},${(0.86 + R() * 0.14).toFixed(3)})`,
    });
  }

  const dry = def.dry ?? 0.6;
  const dryStart = def.dryStart ?? 0.55;
  return { c, nx, ny, W, T, n, K, step, bristles, dry, dryStart, split: def.split || null, head: def.head ?? 1, headAt: def.headAt ?? 0.46, coreColor: def.coreColor || "#0e0e10" };
}

// dryness at t: 0 = wet, 1 = bone dry
function drynessAt(s, t) {
  return s.dry * smoothstep(s.dryStart, 1, t);
}

// whether bristle b has ink at sample i
function bristleOn(s, b, i) {
  if (b.split) {
    // a peeled clump has little ink: it skips across the paper in dashes
    const t = s.T[i], sp = s.split;
    const bump = smoothstep(sp.from, sp.from + 0.12, t) * (1 - smoothstep(sp.to - 0.12, sp.to, t));
    if (bump > 0.05 && vnoise(b.clumpSeed + 11, i * s.step / 70) < 0.1 + bump * 0.2 + drynessAt(s, t) * 0.5) return false;
  }
  const d = drynessAt(s, s.T[i]);
  if (d <= 0.001) return true;
  const edge = Math.abs(b.o) * 2;                     // 0 centre .. 1 edge
  const need = d * 0.92 + edge * d * 0.4 - (b.ink - 1) * 0.45 + (b.split ? 0.12 : 0);
  return vnoise(b.seed, i * s.step / 22) > need;
}

function bristlePoint(s, b, i) {
  const w = s.W[i];
  const wob = (vnoise(b.seed + 17, i * s.step / 60) - 0.5) * w * (0.025 + Math.abs(b.o) * 0.05);
  let off = b.o * w + wob;
  if (b.split) {
    const sp = s.split, t = s.T[i];
    const bump = smoothstep(sp.from, sp.from + 0.12, t) * (1 - smoothstep(sp.to - 0.12, sp.to, t));
    off += sp.side * sp.amount * w * b.split * bump * (0.7 + 0.6 * vnoise(b.clumpSeed, i * s.step / 90));
  }
  return [s.c[i][0] + s.nx[i] * off, s.c[i][1] + s.ny[i] * off];
}

/**
 * Paint samples [from, to) of a stroke onto a 2D context.
 * Call repeatedly with growing ranges to animate the brush.
 * b0, b1: paint only bristles [b0, b1), and the wet core and press only with the
 * first of them, so a stroke can be painted a few bristles at a time.
 */
export function paintRange(ctx, s, from, to, b0 = 0, b1 = s.bristles.length) {
  from = Math.max(1, from | 0);
  to = Math.min(s.n, to | 0);
  if (to <= from) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.fillStyle = s.coreColor;
  if (b0 === 0) paintCore(ctx, s, from, to);
  for (let bi = b0; bi < Math.min(b1, s.bristles.length); bi++) paintBristle(ctx, s, s.bristles[bi], from, to);
  ctx.globalAlpha = 1;
}

function paintCore(ctx, s, from, to) {
  // wet core: one polygon per wet run (no seams between pieces), narrowing as the brush dries
  ctx.fillStyle = s.coreColor;
  const coreK = (i) => 0.4 * (1 - Math.min(1, drynessAt(s, s.T[i]) * 1.6));
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      ctx.beginPath();
      run.forEach((i, j) => {
        const w = s.W[i] * coreK(i);
        const x = s.c[i][0] + s.nx[i] * w, y = s.c[i][1] + s.ny[i] * w;
        j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      for (let j = run.length - 1; j >= 0; j--) {
        const i = run[j], w = s.W[i] * coreK(i);
        ctx.lineTo(s.c[i][0] - s.nx[i] * w, s.c[i][1] - s.ny[i] * w);
      }
      ctx.closePath();
      ctx.fill();
    }
    run = [];
  };
  for (let i = from - 1; i < to; i++) {
    if (coreK(i) < 0.02) { flush(); continue; }
    run.push(i);
  }
  flush();

  // the press of the brush where the stroke begins: a rounded, slightly angled head
  if (from <= 2 && s.n > 6 && s.head > 0) {
    const j = Math.min(s.n - 1, Math.round((s.W[0] * s.headAt) / s.step));
    const [hx, hy] = s.c[j];
    const w0 = s.W[0];
    ctx.save();
    // pressed in from the upper left, as a brush enters at an angle
    ctx.translate(hx - s.nx[j] * w0 * 0.06, hy - s.ny[j] * w0 * 0.06);
    ctx.rotate(Math.atan2(s.ny[j], s.nx[j]) + 0.85);
    ctx.beginPath();
    ctx.ellipse(0, 0, w0 * 0.44 * s.head, w0 * 0.3 * s.head, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function paintBristle(ctx, s, b, from, to) {
  ctx.strokeStyle = b.color;
  let open = false;
  let lw = -1, la = -1;
  for (let i = from; i < to; i++) {
    if (i < b.start || i > b.end || !bristleOn(s, b, i) || !bristleOn(s, b, i - 1)) {
      if (open) { ctx.stroke(); open = false; }
      continue;
    }
    const w = Math.max(0.6, (s.W[i] / s.K) * 2.6 * b.thick);
    const a = 1 - drynessAt(s, s.T[i]) * 0.45;
    if (!open || Math.abs(w - lw) > 0.35 || Math.abs(a - la) > 0.06) {
      if (open) ctx.stroke();
      ctx.lineWidth = w; lw = w;
      ctx.globalAlpha = a; la = a;
      ctx.beginPath();
      const p = bristlePoint(s, b, i - 1);
      ctx.moveTo(p[0], p[1]);
      open = true;
    }
    const q = bristlePoint(s, b, i);
    ctx.lineTo(q[0], q[1]);
  }
  if (open) ctx.stroke();
}

// ---------- smooth reveal ----------
// Painting bristles frame by frame moves the brush in uneven jumps, and some frames
// cost far more than others. Instead, a stroke is painted once onto its own layer,
// then revealed through a clip that follows the brush along its centreline. The
// clip moves by fractions of a sample, so the brush glides at any frame rate and
// every frame costs the same.

/** Paint a whole stroke onto a new width x height layer, under transform m = [a, b, c, d, e, f]. */
export function strokeLayer(s, width, height, m) {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const x = c.getContext("2d");
  x.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  paintRange(x, s, 1, s.n);
  return c;
}

/**
 * The same layers as strokeLayer, painted a slice at a time so the work can be
 * spread over frames or idle time instead of freezing the page. step(ms) paints
 * for about ms milliseconds and returns true once every layer is finished.
 */
export function layerPainter(strokes, width, height, m) {
  const layers = strokes.map(() => {
    const c = document.createElement("canvas");
    c.width = width; c.height = height;
    c.getContext("2d").setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    return c;
  });
  // a few bristles at a time: each is its own line, so the slices join without a seam
  let si = 0, at = 0;
  return {
    layers,
    get done() { return si >= strokes.length; },
    step(ms = Infinity) {
      const t0 = performance.now();
      while (si < strokes.length) {
        const s = strokes[si];
        paintRange(layers[si].getContext("2d"), s, 1, s.n, at, at + 4);
        at += 4;
        if (at >= s.bristles.length) { si++; at = 0; }
        if (performance.now() - t0 >= ms) break;
      }
      return si >= strokes.length;
    },
  };
}

/**
 * Clip ctx to the part of stroke `s` the brush has covered at fraction f (0..1),
 * with a rounded front like the belly of a brush. Build it under the stroke's own
 * transform; the clip then holds through any later setTransform.
 */
export function clipStroke(ctx, s, f, margin = 1) {
  const end = Math.max(0, Math.min(1, f)) * (s.n - 1);
  const j = Math.floor(end), fr = end - j;
  const L = [], R = [];
  const push = (x, y, nx, ny, w) => { L.push([x + nx * w, y + ny * w]); R.push([x - nx * w, y - ny * w]); };
  for (let i = 0; i <= j; i++) push(s.c[i][0], s.c[i][1], s.nx[i], s.ny[i], s.W[i] * margin);
  if (j < s.n - 1 && fr > 0) {
    const a = s.c[j], b = s.c[j + 1];
    push(a[0] + (b[0] - a[0]) * fr, a[1] + (b[1] - a[1]) * fr,
      s.nx[j] + (s.nx[j + 1] - s.nx[j]) * fr, s.ny[j] + (s.ny[j + 1] - s.ny[j]) * fr,
      (s.W[j] + (s.W[j + 1] - s.W[j]) * fr) * margin);
  }
  // Half circle from one side of the stroke round to the other. With the normal
  // n = (-ty, tx), turning the centre-to-side vector u by (uy, -ux) points forward
  // from the L side and backward from the R side.
  const cap = (from, other) => {
    const cx = (from[0] + other[0]) / 2, cy = (from[1] + other[1]) / 2;
    const ux = from[0] - cx, uy = from[1] - cy;
    for (let k = 1; k < 12; k++) {
      const a = (k / 12) * Math.PI, co = Math.cos(a), si = Math.sin(a);
      ctx.lineTo(cx + ux * co + uy * si, cy + uy * co - ux * si);
    }
  };
  const last = L.length - 1;
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i <= last; i++) ctx.lineTo(L[i][0], L[i][1]);
  cap(L[last], R[last]);                             // the front, L to R
  for (let i = last; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  cap(R[0], L[0]);                                   // the back, round the press, R to L
  ctx.closePath();
  ctx.clip();
}

/** Draw `layer` (device pixels, identity transform) revealed up to fraction f of stroke s. */
export function revealStroke(ctx, layer, s, f, m, margin = 1) {
  if (f <= 0) return;
  ctx.save();
  if (f < 1) {
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    clipStroke(ctx, s, f, margin);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

// ---------- splatter: ink flung from a loaded brush ----------
// drops: {x, y, r} round drops; drips: {x, y, len, w} ink running down from a heavy press
export function splatter(ctx, drops = [], drips = [], color = "#0e0e10") {
  ctx.fillStyle = color;
  for (const d of drops) {
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.r, d.r * (d.squash || 0.85), d.rot || 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const d of drips) {
    const lean = d.lean || 0;
    ctx.beginPath();
    ctx.moveTo(d.x - d.w / 2, d.y);
    ctx.quadraticCurveTo(d.x - d.w * 0.25, d.y + d.len * 0.7, d.x + lean, d.y + d.len);
    ctx.quadraticCurveTo(d.x + d.w * 0.25, d.y + d.len * 0.7, d.x + d.w / 2, d.y);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(d.x + lean, d.y + d.len, d.w * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- the Zengki mark (1000 x 1000 design space) ----------
// The ensō is one breath: a heavy, splattered press at the upper right, a sweep
// anticlockwise over the top and down the left (where outer bristles split away),
// and a long taper that runs out at the lower right, leaving the circle open.
// The Z is written in running script: a 横 pressed at both ends, a 撇 that dries
// as it falls, and a wavering 捺 whose tail sweeps out through the gap.
export function zengkiStrokes() {
  const R = rng(2024);
  const cx = 500, cy = 506, rad = 352;
  const a0 = (-36 * Math.PI) / 180;           // upper right
  const sweepDeg = 282;                       // anticlockwise, ending lower right
  const sweep = (-sweepDeg * Math.PI) / 180;
  const ring = (a, t) => {
    const r = rad * (1 + 0.022 * Math.sin(t * Math.PI * 2.3 + 0.6) - 0.018 * t);
    return [cx + Math.cos(a) * r * 1.015, cy + Math.sin(a) * r * 0.985];
  };
  const enso = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    enso.push(ring(a0 + sweep * t, t));
  }

  // the press: drops thrown around the entry, and ink running down from it
  const [sx, sy] = ring(a0, 0);
  const drops = [];
  for (let i = 0; i < 16; i++) {
    const a = -0.1 + (R() - 0.5) * 2.0;                 // thrown out to the right
    const d = 60 + Math.pow(R(), 0.7) * 70;
    drops.push({ x: sx + Math.cos(a) * d, y: sy + Math.sin(a) * d, r: 1 + Math.pow(R(), 2.6) * 6.5, rot: R() * 3, squash: 0.55 + R() * 0.4 });
  }
  // the stroke runs up and to the left from here; its end cap faces down-right
  const tx = Math.sin(a0), ty = -Math.cos(a0);         // into the stroke
  const nx = Math.cos(a0), ny = Math.sin(a0);          // outward across it
  const cap = (u, into) => [sx + tx * into + nx * u * 118, sy + ty * into + ny * u * 118];
  const drips = [
    { x: cap(-0.12, 10)[0], y: cap(-0.12, 10)[1], len: 74, w: 13, lean: -8 },
    { x: cap(0.26, 8)[0], y: cap(0.26, 8)[1], len: 40, w: 8, lean: 3 },
  ];
  // dry specks carried on past the end of the stroke, fading across the gap
  const specks = [];
  const end = a0 + sweep;
  const gap = ((360 - sweepDeg) * Math.PI) / 180;
  for (let i = 0; i < 44; i++) {
    const t = Math.pow(R(), 1.5);
    const a = end - t * gap * 0.9;
    const r = rad * (0.96 + (R() - 0.5) * 0.22);
    specks.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, r: 0.8 + R() * 3.4 * (1 - t), rot: R() * 3, squash: 0.4 + R() * 0.5 });
  }

  return {
    z: [
      { // 横: a slanted press to enter, a lighter middle that rises a little, and a heavy shoulder at the turn
        pts: [[350, 384], [380, 374], [450, 364], [540, 354], [620, 342], [664, 336]],
        width: 64, seed: 11, bristles: 72, dry: 0.4, dryStart: 0.4, head: 1.05, headAt: 0.3,
        profile: [[0, 0.62], [0.035, 1.12], [0.08, 1.0], [0.22, 0.74], [0.55, 0.6], [0.8, 0.66], [0.92, 1.02], [1, 1.08]],
        split: { side: -1, amount: 0.16, from: 0.32, to: 0.78, frac: 0.22, clump: 5 },
        dur: 0.46, gap: 0.05,
      },
      { // 撇: leaves the shoulder heavy, falls left and thins to a sharp, dry point
        pts: [[668, 346], [652, 372], [606, 430], [540, 506], [470, 584], [412, 640], [378, 666]],
        width: 74, seed: 23, bristles: 78, dry: 0.85, dryStart: 0.42, head: 0.7,
        profile: [[0, 1.12], [0.1, 1.0], [0.4, 0.78], [0.72, 0.5], [0.9, 0.26], [1, 0.08]],
        split: { side: 1, amount: 0.24, from: 0.45, to: 0.95, frac: 0.3, clump: 5 },
        dur: 0.3, gap: 0,
      },
      { // 牵丝: the brush never lifts; a hairline carries it round into the base
        pts: [[380, 664], [376, 676], [386, 686], [402, 690]],
        width: 6, seed: 31, bristles: 6, dry: 0.5, dryStart: 0.1, head: 0,
        profile: [[0, 0.5], [0.5, 0.35], [1, 0.9]],
        dur: 0.08, gap: 0,
      },
      { // 捺: starts light, swells to its heaviest just before the end, then cuts out flat through the gap
        pts: [[396, 690], [452, 690], [530, 686], [610, 678], [690, 670], [760, 672], [822, 684], [884, 692]],
        width: 82, seed: 37, bristles: 84, dry: 0.55, dryStart: 0.84, head: 0,
        profile: [[0, 0.08], [0.05, 0.36], [0.14, 0.56], [0.38, 0.62], [0.6, 0.8], [0.78, 1.08], [0.87, 1.16], [0.95, 0.5], [1, 0.04]],
        split: { side: 1, amount: 0.16, from: 0.3, to: 0.75, frac: 0.2, clump: 5 },
        anchor: { side: 1, from: 0.87 },
        dur: 0.62, gap: 0.2,
      },
    ],
    enso: {
      pts: enso, width: 118, seed: 5, bristles: 130, dry: 0.4, dryStart: 0.7,
      profile: [[0, 0.95], [0.03, 1.12], [0.14, 1.2], [0.38, 1.12], [0.6, 0.92], [0.8, 0.62], [0.93, 0.3], [1, 0.03]],
      split: { side: 1, amount: 0.21, from: 0.1, to: 0.72, frac: 0.32, clump: 6, rare: 0.45 },
      dur: 1.15,
    },
    splash: { drops, drips },
    specks,
  };
}

// ease along a stroke: slow press, quick travel, slow lift
export const brushEase = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) * 0.82 + t * 0.18;
