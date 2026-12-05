// The Zengki mark: a brush-written Z inside an ensō, signed with a vermilion seal (禅気).
import { buildStroke, paintRange, zengkiStrokes, brushEase, rng, splatter, layerPainter, revealStroke } from "./brush.js";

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
 * Returns { paintAll(), prepare(): Promise, play(): Promise }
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

  let playing = null;                         // the running play(), so paintAll() can stop it
  let painter = null;                         // the strokes' layers for play(), painted ahead of time
  let preparing = 0;

  function paintAll() {
    if (playing) { playing.stop(); playing = null; }
    cancelAnimationFrame(preparing);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    withScale(() => {
      strokes.forEach((s) => paintRange(ctx, s, 1, s.n));
      splash();
      specks();
    });
    seal(1);
  }

  const getPainter = () => painter || (painter = layerPainter(strokes, canvas.width, canvas.height, [k, 0, 0, k, 0, 0]));

  /**
   * Paint the strokes' layers for play() a few milliseconds per frame, so the page
   * never freezes (call it while something else is on screen, like the loader).
   */
  function prepare(budget = 8) {
    const p = getPainter();
    return new Promise((resolve) => {
      const frame = () => (p.step(budget) ? resolve() : (preparing = requestAnimationFrame(frame)));
      preparing = requestAnimationFrame(frame);
    });
  }

  /**
   * Paint the mark live. Every stroke is painted once onto its own layer first;
   * each frame then redraws the canvas, revealing each layer along its brush path.
   * The brush moves continuously (no jumps between frames) and every frame costs
   * about the same. onStroke(i, def, seconds) fires as stroke i begins.
   */
  function play({ speed = 1, gap = 0.09, onStroke, onSeal } = {}) {
    if (playing) playing.stop();
    const W = canvas.width, H = canvas.height;
    const m = [k, 0, 0, k, 0, 0];
    const layer = (fn) => {
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const x = c.getContext("2d");
      x.setTransform(k, 0, 0, k, 0, 0);
      fn(x);
      return c;
    };
    cancelAnimationFrame(preparing);
    const p = getPainter();
    p.step();                                    // finish whatever prepare() has not
    const layers = p.layers;
    const splashL = size >= 80 ? layer((x) => splatter(x, defs.splash.drops, defs.splash.drips, inkColor)) : null;
    const specksL = size >= 80 ? layer((x) => splatter(x, defs.specks, [], inkColor)) : null;
    const sealL = opts.seal !== false ? layer((x) => drawSeal(x, 876, 872, 104, 1)) : null;

    const timeline = [];
    let t = 0;
    order.forEach((d, i) => {
      timeline.push({ start: t, dur: d.dur / speed, begun: false });
      t += (d.dur + (d.gap ?? gap)) / speed;     // d.gap: the pause (or lack of one) before the next stroke
    });
    const enso = timeline[ENSO];
    const sealAt = t + 0.05 / speed;
    const STAMP = 0.42;                          // the seal is pressed down, not switched on
    const total = sealAt + STAMP;
    const fade = (x, a) => { if (a <= 0 || !x) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(x, 0, 0); ctx.globalAlpha = 1; };

    return new Promise((resolve) => {
      let raf = 0, sealed = false;
      playing = { stop: () => { cancelAnimationFrame(raf); resolve(); } };
      // the animation's own clock: if a frame is late (the page is busy), the brush
      // slows down for it instead of skipping ahead, so the drawing is always seen
      let el = 0, last = -1;
      function frame(now) {
        if (last >= 0) el += Math.min(0.05, Math.max(0, now - last) / 1000);
        last = now;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        timeline.forEach((e, idx) => {
          const p = Math.min(1, Math.max(0, (el - e.start) / e.dur));
          if (p <= 0) return;
          if (!e.begun) { e.begun = true; onStroke && onStroke(idx, order[idx], e.dur); }
          revealStroke(ctx, layers[idx], strokes[idx], brushEase(p), m);
        });
        // the ensō lands with a splash; dry specks settle in the gap as it runs out
        fade(splashL, (el - enso.start) / 0.16);
        fade(specksL, (el - enso.start - enso.dur * 0.82) / 0.4);
        if (sealL && el >= sealAt) {
          if (!sealed) { sealed = true; onSeal && onSeal(); }
          const q = Math.min(1, (el - sealAt) / STAMP);
          const e = 1 - Math.pow(1 - q, 4);
          const sc = 1.18 - 0.18 * e;            // pressed from a little above the paper
          const sx = 876 * k, sy = 872 * k;
          ctx.save();
          ctx.globalAlpha = Math.min(1, q * 2.2);
          ctx.translate(sx, sy); ctx.scale(sc, sc); ctx.translate(-sx, -sy);
          ctx.drawImage(sealL, 0, 0);
          ctx.restore();
        }
        if (el < total) raf = requestAnimationFrame(frame);
        else { playing = null; painter = null; resolve(); }
      }
      raf = requestAnimationFrame(frame);
    });
  }

  return { paintAll, prepare, play, canvas };
}
