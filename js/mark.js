// The Zengki mark: a brush-written Z inside an ensō, signed with a vermilion seal (禅気).
import { buildStroke, paintRange, zengkiStrokes, brushEase, rng, splatter } from "./brush.js";

const SEAL_RED = "#c8322b";

function drawSeal(ctx, x, y, size, alpha = 1, seed = 9) {
  const R = rng(seed);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(-0.035);
  // slightly irregular stamped square
  ctx.beginPath();
  const h = size / 2, j = size * 0.018;
  const pts = [];
  for (let i = 0; i < 4; i++) {
    const cx = i === 0 || i === 3 ? -h : h, cy = i < 2 ? -h : h;
    pts.push([cx + (R() - 0.5) * j * 2, cy + (R() - 0.5) * j * 2]);
  }
  const r = size * 0.09;
  ctx.moveTo(pts[0][0] + r, pts[0][1]);
  for (let i = 0; i < 4; i++) {
    const p = pts[(i + 1) % 4], q = pts[(i + 2) % 4];
    ctx.arcTo(p[0], p[1], q[0], q[1], r);
  }
  ctx.closePath();
  ctx.fillStyle = SEAL_RED;
  ctx.fill();

  // carved characters (white on red), read top to bottom
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 ${size * 0.4}px "Zen Old Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif`;
  ctx.fillText("禅", 0, -size * 0.2);
  ctx.fillText("気", 0, size * 0.22);
  // worn ink: a few specks knocked out of the red
  for (let i = 0; i < 26; i++) {
    const rx = (R() - 0.5) * size * 0.95, ry = (R() - 0.5) * size * 0.95;
    ctx.beginPath();
    ctx.arc(rx, ry, R() * size * 0.012 + 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Create the mark on a canvas. opts: { size (css px), ink, seal, enso, scale }
 * Returns { paintAll(), play(): Promise }
 */
export function createMark(canvas, opts = {}) {
  const size = opts.size || canvas.clientWidth || 400;
  const dpr = Math.min(2, opts.dpr || window.devicePixelRatio || 1);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext("2d");
  const k = (size * dpr) / 1000;
  const defs = zengkiStrokes();
  const ink = opts.ink || null;               // override ink colour (e.g. paper-white mark)
  const order = [...defs.z, defs.enso];
  const ENSO = defs.z.length;
  const strokes = order.map((d) => {
    const s = buildStroke({ ...d, step: size < 120 ? 4 : 1.6, bristles: size < 120 ? 24 : d.bristles });
    if (ink) {
      s.coreColor = ink;
      s.bristles.forEach((b) => (b.color = ink));
    }
    return s;
  });

  const withScale = (fn) => {
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    fn();
    ctx.restore();
  };

  const seal = (a) => opts.seal !== false && withScale(() => drawSeal(ctx, 876, 872, 104, a));
  const inkColor = ink || "#0e0e10";
  const splash = () => size >= 80 && splatter(ctx, defs.splash.drops, defs.splash.drips, inkColor);
  const specks = () => size >= 80 && splatter(ctx, defs.specks, [], inkColor);

  function paintAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    withScale(() => {
      strokes.forEach((s) => paintRange(ctx, s, 1, s.n));
      splash();
      specks();
    });
    seal(1);
  }

  function play({ speed = 1, gap = 0.09, onStroke } = {}) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const timeline = [];
    let t = 0;
    order.forEach((d, i) => {
      timeline.push({ s: strokes[i], start: t, dur: d.dur / speed, done: 1 });
      t += (d.dur + (d.gap ?? gap)) / speed;     // d.gap: the pause (or lack of one) before the next stroke
    });
    const sealAt = t + 0.05;
    const total = sealAt + 0.45;
    return new Promise((resolve) => {
      const t0 = performance.now();
      let sealed = false;
      function frame(now) {
        const el = (now - t0) / 1000;
        withScale(() => {
          timeline.forEach((e, idx) => {
            const p = Math.min(1, Math.max(0, (el - e.start) / e.dur));
            if (p <= 0) return;
            const upto = Math.max(2, Math.round(brushEase(p) * e.s.n));
            if (upto > e.done) {
              if (e.done === 1) {
                if (idx === ENSO) splash();          // the ensō lands with a splash
                onStroke && onStroke(idx);
              }
              paintRange(ctx, e.s, e.done, upto);
              e.done = upto;
            }
            if (idx === ENSO && p >= 1 && !e.specked) { e.specked = true; specks(); }
          });
        });
        if (el >= sealAt && !sealed) {
          sealed = true;
          seal(1);
          opts.onSeal && opts.onSeal();
        }
        if (el < total) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  }

  return { paintAll, play, canvas };
}
