import { createMark } from "./mark.js";
import { buildStroke, brushEase, rng, strokeLayer, layerPainter, revealStroke } from "./brush.js";
import { smoothScroll } from "./smooth.js";
import { createSound } from "./sound.js";
import { createWind } from "./wind.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const range = (v, a, b) => clamp((v - a) / (b - a));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
// frame-rate independent easing toward a target (the same feel at 60 Hz and 120 Hz)
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 400));
const smoothstep = (t) => t * t * (3 - 2 * t);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
const DPR = () => Math.min(2, window.devicePixelRatio || 1);

let vw = innerWidth, vh = innerHeight;
const tickers = new Set();          // per-frame callbacks
const resizers = new Set();
// heavy painting elsewhere on the page waits for the intro, so the mark is drawn without a stutter
let introDone;
const introFinished = new Promise((r) => (introDone = r));

// inertia scrolling for wheels and trackpads; it ticks first, so every scene reads the new position
const smooth = reduce ? null : smoothScroll();
if (smooth) { smooth.lock(true); tickers.add((dt) => smooth.tick(dt)); }

/* ----------------------------------------------------------------------------
   fonts (the seal needs its kanji before it is painted)
---------------------------------------------------------------------------- */
const fontsReady = Promise.race([
  Promise.all([
    document.fonts.load('900 40px "Zen Old Mincho"', "禅気"),
    document.fonts.load('300 40px "Jost"'),
  ]).catch(() => {}),
  new Promise((r) => setTimeout(r, 2500)),
]);

/* ----------------------------------------------------------------------------
   LOADER  →  paint the mark  →  hand it to the hero
---------------------------------------------------------------------------- */
async function intro() {
  const loader = $("#loader");
  const count = $("#loaderCount");
  const bar = $("#loaderBar");
  const heroMark = $("#heroMark");
  const seen = sessionStorage.getItem("zk-seen") === "1";
  const deepLink = location.hash && location.hash !== "#top" && document.querySelector(location.hash);
  if ("scrollRestoration" in history && !deepLink) history.scrollRestoration = "manual";
  if (!deepLink) scrollTo(0, 0);

  let skipped = false;
  let skipResolve;
  const skipP = new Promise((r) => (skipResolve = r));
  const skip = () => { skipped = true; skipResolve(); };
  const onKey = (e) => { if (e.key === "Escape" || e.key === " " || e.key === "Enter") skip(); };
  $("#loaderSkip").addEventListener("click", skip);
  addEventListener("keydown", onKey);

  // The mark is painted in place, in the hero itself: nothing moves or swaps
  // canvases, so there is no jump at the hand-off. Its strokes are painted ahead,
  // a slice per frame, while the counter runs.
  const heroSize = heroMark.parentElement.getBoundingClientRect().width;
  const mark = createMark(heroMark, { size: heroSize });
  const animate = !(deepLink || reduce);

  // the counter: real load progress, but never faster than a calm minimum
  const minDur = deepLink || reduce ? 300 : seen ? 600 : 1300;
  let loaded = 0;
  const tasks = [fontsReady, new Promise((r) => (document.readyState === "complete" ? r() : addEventListener("load", r, { once: true })))];
  if (animate) tasks.push(mark.prepare());
  tasks.forEach((t) => t.then(() => (loaded += 1 / tasks.length)));
  const t0 = performance.now();
  await new Promise((resolve) => {
    let shown = 0, last = t0;
    (function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const timeP = clamp((now - t0) / minDur);
      const target = skipped ? 1 : Math.min(easeOut(timeP), 0.12 + loaded * 0.88);
      shown = skipped ? 1 : damp(shown, target, 9, dt);
      if (target >= 1 && shown > 0.995) shown = 1;
      count.textContent = String(Math.round(shown * 100)).padStart(3, "0");
      bar.style.transform = `scaleX(${shown})`;
      if (shown >= 1) resolve();
      else requestAnimationFrame(frame);
    })(t0);
  });

  await fontsReady;
  splitIntro();

  const instant = !animate || skipped;
  const ready = () => {
    if (document.body.classList.contains("is-ready")) return;
    document.body.classList.remove("is-loading");
    document.body.classList.add("is-ready");
    smooth && smooth.lock(false);
  };

  // the counter slides away and the loader lifts as the first stroke begins:
  // the brush starts slowly, so it is just finding its pace as the paper clears
  loader.classList.add("is-leaving");
  await wait(instant ? 0 : 150);
  loader.classList.add("is-done");
  setTimeout(() => loader.remove(), 900);
  sessionStorage.setItem("zk-seen", "1");

  if (instant) {
    mark.paintAll();
    ready();
  } else {
    // the page comes in around the mark as the ensō is drawn. It is written
    // slowly, a breath per stroke, and each stroke is heard as it is written.
    const playing = mark.play({
      speed: seen ? 1 : 0.55,
      onStroke: (i, def, dur) => {
        if (skipped) return;
        sound.brush(def, dur);
        if (i === 4) { sound.splash(); ready(); }
      },
      onSeal: () => !skipped && sound.seal(),
    });
    await Promise.race([playing, skipP]);
    if (skipped) mark.paintAll();
    ready();
  }
  sound.startAmbience();        // the mark is done: the wind rises, and the music follows
  removeEventListener("keydown", onKey);
  if (deepLink) deepLink.scrollIntoView();
  introDone();

  // keep the hero mark crisp on resize
  let lastSize = heroSize;
  resizers.add(() => {
    const ns = heroMark.parentElement.getBoundingClientRect().width;
    if (Math.abs(ns - lastSize) > 8) { lastSize = ns; createMark(heroMark, { size: ns }).paintAll(); }
  });
}

// the hero's wordmark and line come in with the same line reveal as the rest of the text
function splitIntro() {
  $$("[data-intro-split]").forEach((el) => { splitWords(el, "w"); lineDelays(el); });
}

/* ----------------------------------------------------------------------------
   small marks (nav, footer)
---------------------------------------------------------------------------- */
fontsReady.then(() => {
  createMark($("#navMark"), { size: 36, seal: false }).paintAll();
  createMark($("#endMark"), { size: 120 }).paintAll();
});

/* ----------------------------------------------------------------------------
   theme follows the section under the nav; nav hides on the way down
---------------------------------------------------------------------------- */
function navAndTheme() {
  const nav = $(".nav");
  const prog = $("#navProgress");
  const themed = $$("[data-theme]").filter((el) => el !== document.body);
  let lastY = scrollY, checkedY = -1;
  tickers.add(() => {
    const y = scrollY;
    if (y === checkedY) return;            // nothing moved: skip the layout reads
    checkedY = y;
    const line = 40;
    let theme = "light";
    for (const el of themed) {
      const r = el.getBoundingClientRect();
      if (r.top <= line && r.bottom > line) { theme = el.dataset.theme; break; }
    }
    if (document.body.dataset.theme !== theme) {
      document.body.dataset.theme = theme;
      sound.setMood(theme === "dark");
    }
    const max = document.documentElement.scrollHeight - vh;
    prog.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    if (Math.abs(y - lastY) > 6) {
      nav.classList.toggle("is-hidden", y > lastY && y > vh * 0.6);
      lastY = y;
    }
  });
}

/* ----------------------------------------------------------------------------
   reveals, split words, scrubbed statement
---------------------------------------------------------------------------- */
function splitWords(el, cls) {
  let i = 0;
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
          if (cls === "w") {
            const w = document.createElement("span");
            w.className = "w";
            const inner = document.createElement("span");
            inner.style.setProperty("--i", i++);
            inner.textContent = part;
            w.appendChild(inner);
            frag.appendChild(w);
          } else {
            const w = document.createElement("span");
            w.className = cls;
            w.textContent = part;
            frag.appendChild(w);
          }
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && n.tagName !== "BR") walk(n);
    });
  };
  walk(el);
}

// number each word by the line it sits on (--l) and its place in that line (--k),
// so a paragraph rises line by line rather than all at once or word by word
function lineDelays(el) {
  let top = null, line = -1, k = 0;
  $$(".w", el).forEach((w) => {
    const t = w.offsetTop;
    if (top === null || Math.abs(t - top) > 4) { line++; k = 0; top = t; }
    const inner = w.firstChild;
    inner.style.setProperty("--l", line);
    inner.style.setProperty("--k", k++);
  });
}

function reveals() {
  const split = $$("[data-split]");
  split.forEach((el) => splitWords(el, "w"));
  const regroup = () => split.forEach(lineDelays);
  fontsReady.then(regroup);
  resizers.add(regroup);

  // things that arrive together are staggered a little, in reading order
  const io = new IntersectionObserver((entries) => {
    let n = 0;
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target;
      if (!el.style.getPropertyValue("--d")) el.style.setProperty("--d", `${Math.min(n, 5) * 0.09}s`);
      n++;
      el.classList.add("is-in");
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  $$("[data-reveal], [data-split]").forEach((el) => io.observe(el));

  // the statement inks in word by word as it scrolls; each word fades continuously
  $$("[data-scrub-words]").forEach((el) => {
    splitWords(el, "sw");
    const words = $$(".sw", el);
    const shown = words.map(() => -1);
    tickers.add(() => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -50 || r.top > vh + 50) return;
      const p = clamp((vh * 0.88 - r.top) / (r.height + vh * 0.42));
      const pos = p * (words.length + 3) * 1.05;
      words.forEach((w, i) => {
        const o = Math.round(clamp((pos - i) / 3) * 100) / 100;   // a soft edge, three words wide
        if (o !== shown[i]) { shown[i] = o; w.style.opacity = 0.14 + 0.86 * o; }
      });
    });
  });
}

// as the hero scrolls away, the mark drifts up more slowly than the page and fades
function heroOut() {
  if (reduce) return;
  const center = $(".hero__center");
  const foot = $(".hero__foot");
  let last = -1;
  tickers.add(() => {
    const p = clamp(scrollY / vh);
    if (p === last) return;
    last = p;
    if (p >= 1) return;
    center.style.transform = `translate3d(0,${p * vh * 0.28}px,0) scale(${1 - p * 0.06})`;
    center.style.opacity = 1 - p * 0.9;
    foot.style.opacity = 1 - clamp(p * 3);
  });
}

// back at the top, the address drops its #section, so a refresh there starts at the top
function topUrl() {
  introFinished.then(() => addEventListener("scroll", () => {
    if (scrollY < 2 && location.hash) history.replaceState(null, "", location.pathname + location.search);
  }, { passive: true }));
}

// in-page links glide there with the same easing as the wheel
function anchors() {
  if (!smooth) return;
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.classList.contains("skip") || e.metaKey || e.ctrlKey) return;
    const id = a.getAttribute("href");
    const el = id === "#top" ? document.body : id.length > 1 && document.querySelector(id);
    if (!el) return;
    e.preventDefault();
    smooth.to(id === "#top" ? 0 : el.getBoundingClientRect().top + scrollY);
    history.replaceState(null, "", id === "#top" ? location.pathname : id);
  });
}

/* ----------------------------------------------------------------------------
   brush rules: a single stroke painted when it scrolls into view
---------------------------------------------------------------------------- */
function brushRules() {
  $$("canvas[data-brush]").forEach((cv, idx) => {
    const underline = cv.dataset.brush === "underline";
    const ctx = cv.getContext("2d");
    let stroke, layer, m, w, h, d, raf = 0;
    const build = () => {
      d = DPR(); w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * d; cv.height = h * d;
      const y = h * 0.52;
      const pts = [];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        pts.push([lerp(h * 0.5, w - h * 0.3, t), y + Math.sin(t * Math.PI * 1.2 + idx) * h * 0.06 - t * h * 0.08]);
      }
      stroke = buildStroke({
        pts, width: h * (underline ? 0.42 : 0.5), seed: 50 + idx, bristles: 56, step: 2,
        dry: underline ? 0.97 : 0.9, dryStart: underline ? 0.35 : 0.45,
        profile: [[0, 1.2], [0.05, 1], [0.6, 0.9], [0.9, 0.55], [1, 0.15]],
      });
      m = [d, 0, 0, d, 0, 0];
      layer = strokeLayer(stroke, cv.width, cv.height, m);
    };
    // painted once onto a layer, then revealed along the brush path every frame
    const draw = (f) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      revealStroke(ctx, layer, stroke, f, m);
    };
    const play = (dur = 1.3) => {
      cancelAnimationFrame(raf);
      if (reduce || dur < 0.05) { draw(1); return; }
      const start = performance.now();
      const f = (now) => {
        const p = clamp((now - start) / (dur * 1000));
        draw(brushEase(p));
        if (p < 1) raf = requestAnimationFrame(f);
      };
      raf = requestAnimationFrame(f);
    };
    build();
    let shown = false;
    new IntersectionObserver(([e], o) => {
      if (e.isIntersecting) { shown = true; play(); o.disconnect(); }
    }, { threshold: 0.6 }).observe(cv);
    resizers.add(() => { build(); if (shown) play(0); });
    if (underline) cv.closest("a").addEventListener("mouseenter", () => play(0.8));
  });
}

/* ----------------------------------------------------------------------------
   THE FALL — an ink fruit on paper; the bite; then everything turns to neon
---------------------------------------------------------------------------- */
function fallScene() {
  const sec = $("#fall");
  const cv = $("#fallCanvas");
  const ctx = cv.getContext("2d");
  const caps = $$(".fall__cap", sec);
  const hint = $(".fall__hint", sec);
  const capRanges = [[0.02, 0.19], [0.2, 0.38], [0.6, 0.86]];

  let W, H, d, F;                 // viewport, dpr, fruit layer size (css px)
  let fruit, neon, glow;          // offscreen layers
  let fruitBit, neonBit, glowBit; // the same, with the bite taken out
  const BITES = [[812, 480, 74], [828, 552, 80], [806, 628, 68]];
  let strokes = [], strokeLayers = null, paintStart = -1, paintDone = false;
  let shakeT = 0, wasBitten = false;
  let cracks = [];
  let active = false;
  let time = 0;
  let pS = 0;                     // scroll progress, eased so the scene glides

  const k = () => F / 1000;     // design space (1000) → fruit px

  function fruitDefs() {
    const body = (from, to, seed) => {
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const a = lerp(from, to, i / 14);
        const r = 300 * (1 + 0.05 * Math.cos(2 * a) - 0.06 * Math.max(0, -Math.sin(a)) * Math.pow(Math.cos(a), 8));
        pts.push([500 + Math.cos(a) * r * 1.06, 585 + Math.sin(a) * r * 0.98]);
      }
      return { pts, width: 66, seed, bristles: 60, dry: 0.85, dryStart: 0.62,
        profile: [[0, 1.2], [0.06, 1], [0.6, 0.9], [0.88, 0.6], [1, 0.15]] };
    };
    return [
      body(-1.62, -1.62 - Math.PI * 1.02, 101),     // left half, counter-clockwise
      body(-1.48, -1.48 + Math.PI * 1.0, 102),      // right half, clockwise
      { pts: [[506, 300], [512, 250], [528, 200], [548, 168]], width: 24, seed: 103, bristles: 20, dry: 0.4, dryStart: 0.7,
        profile: [[0, 1.1], [0.7, 0.9], [1, 0.5]] },
      { pts: [[528, 232], [575, 196], [640, 180], [712, 196]], width: 58, seed: 104, bristles: 40, dry: 0.5, dryStart: 0.6,
        profile: [[0, 0.3], [0.3, 1.1], [0.7, 0.9], [1, 0.1]] },
    ];
  }
  const durs = [1.5, 1.4, 0.55, 0.9];
  const totalDur = durs.reduce((a, b) => a + b + 0.1, 0);

  function mkLayer() {
    const c = document.createElement("canvas");
    c.width = Math.ceil(F * d * 1.2); c.height = Math.ceil(F * d * 1.2);
    return c;
  }

  function size() {
    d = DPR(); W = sec.clientWidth; H = innerHeight;
    cv.width = W * d; cv.height = H * d;
    F = Math.min(W * 0.8, H * 0.7);
    fruit = mkLayer(); neon = mkLayer(); glow = mkLayer();
    fruitBit = mkLayer(); neonBit = mkLayer(); glowBit = mkLayer();
    strokes = fruitDefs().map((def) => buildStroke({ ...def, step: 2.2 }));
    strokeLayers = null; painter = null;
    // repaint what was already there
    if (paintStart >= 0) { const done = paintDone; paintDone = false; paintFruit(done ? 99 : (performance.now() - paintStart) / 1000); }
    buildCracks();
  }

  // the fruit's strokes, each painted once onto its own layer and revealed along the
  // brush path while the fruit is painted; let go of once it is finished
  const fruitM = () => { const s = k() * d; return [s, 0, 0, s, F * d * 0.1, F * d * 0.1]; };
  let painter = null;             // the layers, painted a slice at a time in idle moments
  function ensureLayers() {
    if (strokeLayers || paintDone) return;
    if (!painter) painter = layerPainter(strokes, fruit.width, fruit.height, fruitM());
    painter.step();
    strokeLayers = painter.layers; painter = null;
  }
  function layersInIdle() {
    introFinished.then(() => idle(function slice(dl) {
      if (strokeLayers || paintDone) return;
      if (!painter) painter = layerPainter(strokes, fruit.width, fruit.height, fruitM());
      if (painter.step(Math.max(4, dl && dl.timeRemaining ? dl.timeRemaining() - 2 : 0))) { strokeLayers = painter.layers; painter = null; }
      else idle(slice);
    }));
  }

  function washFruit() {
    const c = fruit.getContext("2d");
    const s = k() * d;
    c.setTransform(s, 0, 0, s, F * d * 0.1, F * d * 0.1);
    const g = c.createRadialGradient(420, 480, 40, 500, 590, 330);
    g.addColorStop(0, "rgba(14,14,16,0.02)");
    g.addColorStop(0.6, "rgba(14,14,16,0.10)");
    g.addColorStop(1, "rgba(14,14,16,0.20)");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(500, 590, 300, 285, 0, 0, Math.PI * 2);
    c.fill();
  }

  // paint the fruit up to `el` seconds into its animation
  function paintFruit(el) {
    ensureLayers();
    const c = fruit.getContext("2d");
    const m = fruitM();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fruit.width, fruit.height);
    washFruit();
    let t = 0;
    strokes.forEach((st, i) => {
      const p = clamp((el - t) / durs[i]);
      t += durs[i] + 0.1;
      revealStroke(c, strokeLayers[i], st, brushEase(p), m);
    });
    if (el >= t) { paintDone = true; strokeLayers = null; buildNeon(); }
  }

  function buildNeon() {
    // the same brushwork, re-inked in light
    const n = neon.getContext("2d");
    n.setTransform(1, 0, 0, 1, 0, 0);
    n.clearRect(0, 0, neon.width, neon.height);
    n.globalCompositeOperation = "source-over";
    n.drawImage(fruit, 0, 0);
    n.globalCompositeOperation = "source-in";
    const g = n.createLinearGradient(0, 0, neon.width, neon.height);
    g.addColorStop(0, "#9dffd9");
    g.addColorStop(0.45, "#22f5a0");
    g.addColorStop(1, "#2ee6ff");
    n.fillStyle = g;
    n.fillRect(0, 0, neon.width, neon.height);
    n.globalCompositeOperation = "source-over";
    const gl = glow.getContext("2d");
    gl.setTransform(1, 0, 0, 1, 0, 0);
    gl.clearRect(0, 0, glow.width, glow.height);
    gl.filter = `blur(${Math.round(14 * d)}px)`;
    gl.drawImage(neon, 0, 0);
    gl.filter = "none";

    // bitten copies: the bite is cut from the brushwork itself
    [[fruit, fruitBit], [neon, neonBit], [glow, glowBit]].forEach(([src, dst]) => {
      const c = dst.getContext("2d");
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, dst.width, dst.height);
      c.globalCompositeOperation = "source-over";
      c.drawImage(src, 0, 0);
      c.globalCompositeOperation = "destination-out";
      const s = k() * d;
      c.setTransform(s, 0, 0, s, F * d * 0.1, F * d * 0.1);
      c.beginPath();
      BITES.forEach(([x, y, r]) => { c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2); });
      c.fill();
      c.globalCompositeOperation = "source-over";
    });
  }

  function resetFruit() {
    paintStart = -1; paintDone = false;
    fruit.getContext("2d").setTransform(1, 0, 0, 1, 0, 0);
    fruit.getContext("2d").clearRect(0, 0, fruit.width, fruit.height);
    layersInIdle();
  }

  // fruit centre and the bite point in screen space
  const fruitCenter = () => [W / 2, H * 0.44];
  const biteAt = (scale) => {
    const [cx, cy] = fruitCenter();
    return [cx + (800 - 500) * k() * scale, cy + (545 - 590) * k() * scale];
  };

  function buildCracks() {
    const R = rng(77);
    cracks = [];
    const [bx, by] = biteAt(1.06);
    const diag = Math.hypot(W, H);
    const grow = (x, y, a, len, depth) => {
      const pts = [[x, y]];
      let L = 0;
      const seg = [];
      while (L < len) {
        const s = 14 + R() * 22;
        a += (R() - 0.5) * 0.7;
        x += Math.cos(a) * s; y += Math.sin(a) * s;
        L += s;
        pts.push([x, y]);
        seg.push(L);
        if (depth < 2 && R() < 0.07) grow(x, y, a + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.6), len * (0.25 + R() * 0.3), depth + 1);
        if (x < -40 || x > W + 40 || y < -40 || y > H + 40) break;
      }
      cracks.push({ pts, seg, start: cracks.length ? Math.hypot(pts[0][0] - bx, pts[0][1] - by) : 0, depth });
    };
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + R() * 0.3 - 0.4;
      grow(bx + Math.cos(a) * 10, by + Math.sin(a) * 10, a, diag * (0.45 + R() * 0.6), 0);
    }
  }

  const crackColor = (t, alpha) => {
    // crimson at the wound, through magenta, to cyan at the far edges
    const stops = [[255, 43, 74], [255, 63, 164], [138, 92, 255], [46, 230, 255]];
    const x = clamp(t) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
    const c = stops[i].map((v, j) => Math.round(lerp(v, stops[i + 1][j], f)));
    return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  };

  function drawCracks(q, fade) {
    if (q <= 0) return;
    const [bx, by] = biteAt(1.06);
    const maxD = Math.hypot(W, H) * 0.9;
    const reach = q * maxD * 1.1;
    ctx.globalCompositeOperation = "lighter";
    for (const pass of [0, 1]) {
      ctx.lineWidth = pass ? 1.4 : 6;
      for (const c of cracks) {
        const base = c.start;
        for (let i = 1; i < c.pts.length; i++) {
          const dist = base + c.seg[i - 1];
          if (dist > reach) break;
          const t = dist / maxD;
          ctx.strokeStyle = crackColor(t, (pass ? 0.95 : 0.16) * fade * (c.depth ? 0.75 : 1));
          ctx.beginPath();
          ctx.moveTo(c.pts[i - 1][0], c.pts[i - 1][1]);
          ctx.lineTo(c.pts[i][0], c.pts[i][1]);
          ctx.stroke();
        }
      }
    }
    // the wound itself
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, 160 * q + 40);
    g.addColorStop(0, `rgba(255,60,90,${0.55 * fade})`);
    g.addColorStop(1, "rgba(255,60,90,0)");
    ctx.fillStyle = g;
    ctx.fillRect(bx - 220, by - 220, 440, 440);
    ctx.globalCompositeOperation = "source-over";
  }

  function drawGrid(a) {
    if (a <= 0) return;
    const hz = H * 0.7;
    // horizon glow
    const g = ctx.createRadialGradient(W / 2, hz, 0, W / 2, hz, W * 0.55);
    g.addColorStop(0, `rgba(255,63,164,${0.28 * a})`);
    g.addColorStop(0.4, `rgba(138,92,255,${0.12 * a})`);
    g.addColorStop(1, "rgba(138,92,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, hz - W * 0.4, W, W * 0.8);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1;
    const cx = W / 2;
    for (let i = -24; i <= 24; i++) {
      const xb = cx + i * W * 0.09;
      ctx.strokeStyle = `rgba(34,245,160,${0.22 * a})`;
      ctx.beginPath(); ctx.moveTo(cx + i * 6, hz); ctx.lineTo(xb, H); ctx.stroke();
    }
    const N = 14, phase = (time * 0.35) % 1;
    for (let j = 0; j < N; j++) {
      const f = (j + phase) / N;
      const y = hz + (H - hz) * Math.pow(f, 2.3);
      ctx.strokeStyle = `rgba(46,230,255,${0.32 * a * f})`;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.strokeStyle = `rgba(255,140,200,${0.6 * a})`;
    ctx.beginPath(); ctx.moveTo(0, hz); ctx.lineTo(W, hz); ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  }

  // the inner edge of the bite, lit in crimson
  function drawBiteEdge(scale, color) {
    const [cx, cy] = fruitCenter();
    const kk = k() * scale;
    ctx.save();
    ctx.translate(cx - 500 * kk, cy - 590 * kk);
    ctx.scale(kk, kk);
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5 / kk;
    ctx.shadowColor = color; ctx.shadowBlur = 16;
    ctx.lineCap = "round";
    ctx.beginPath();
    BITES.forEach(([x, y, r]) => { ctx.moveTo(x + r * Math.cos(Math.PI + 1.05), y + r * Math.sin(Math.PI + 1.05)); ctx.arc(x, y, r, Math.PI + 1.05, Math.PI - 1.05, true); });
    ctx.stroke();
    ctx.restore();
  }

  // a synthwave sun behind the fruit
  function drawSun(scale, a) {
    if (a <= 0) return;
    const [cx, cy] = fruitCenter();
    const r = F * 0.5 * scale;
    const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.25);
    g.addColorStop(0, `rgba(255,63,164,${0.22 * a})`);
    g.addColorStop(0.55, `rgba(138,92,255,${0.12 * a})`);
    g.addColorStop(1, "rgba(5,7,10,0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - r * 1.3, cy - r * 1.3, r * 2.6, r * 2.6);
  }

  function drawLayer(layer, scale, alpha) {
    if (alpha <= 0) return;
    const [cx, cy] = fruitCenter();
    const size = (layer.width / d) * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(layer, cx - 500 * k() * scale - F * 0.1 * scale, cy - 590 * k() * scale - F * 0.1 * scale, size, size);
    ctx.globalAlpha = 1;
  }

  size();
  resizers.add(() => { size(); layersInIdle(); });
  layersInIdle();                  // ready before the reader arrives, so starting to paint costs nothing
  new IntersectionObserver(([e]) => (active = e.isIntersecting), { rootMargin: "10% 0px" }).observe(sec);

  tickers.add((dt) => {
    if (!active) return;
    time += dt;
    const r = sec.getBoundingClientRect();
    const pRaw = clamp(-r.top / (r.height - H));
    // ease towards the real scroll position: fast flicks are absorbed, nothing jumps
    pS = reduce ? pRaw : damp(pS, pRaw, 4.2, dt);
    if (Math.abs(pS - pRaw) < 0.0004) pS = pRaw;
    const p = pS;

    // the fruit starts painting as the section comes up the screen, and is
    // played in time so the brush keeps its rhythm; scrolling on only hurries it
    if (paintStart < 0 && r.top < H * 0.35) paintStart = performance.now();
    if (paintStart >= 0 && r.top > H * 0.9) resetFruit();
    if (paintStart >= 0 && !paintDone) {
      const el = (performance.now() - paintStart) / 1000;
      paintFruit(reduce ? 99 : Math.max(el, smoothstep(range(p, 0.02, 0.24)) * totalDur));
    }

    const bitten = p > 0.4;
    if (bitten && !wasBitten && !reduce) shakeT = 0.7;
    wasBitten = bitten;
    shakeT = Math.max(0, shakeT - dt);

    // a soft bloom of light rather than a hard flash
    const flash = smoothstep(range(p, 0.41, 0.47)) * (1 - smoothstep(range(p, 0.48, 0.62)));
    const dark = p >= 0.475;
    sec.dataset.theme = dark ? "dark" : "light";

    ctx.setTransform(d, 0, 0, d, 0, 0);
    if (shakeT > 0) {
      const a = Math.pow(shakeT / 0.7, 2) * 7;
      ctx.translate(Math.sin(time * 61) * a, Math.cos(time * 47) * a);
    }
    ctx.fillStyle = dark ? "#05070a" : "#f1ede4";
    ctx.fillRect(-20, -20, W + 40, H + 40);

    const enter = smoothstep(range(r.top, H, H * 0.1));          // rises gently into place
    const approach = 1 + smoothstep(range(p, 0.1, 0.42)) * 0.08;
    const away = smoothstep(range(p, 0.86, 1));
    const scale = (0.94 + 0.06 * enter) * approach * (1 - away * 0.28);

    const useBit = bitten && paintDone;
    if (!dark) {
      drawLayer(useBit ? fruitBit : fruit, scale, 1);
    } else {
      const na = smoothstep(range(p, 0.48, 0.58)) * (1 - away * 0.75);
      drawSun(scale, smoothstep(range(p, 0.56, 0.78)) * (1 - away * 0.6));
      drawGrid(smoothstep(range(p, 0.6, 0.84)) * (1 - away * 0.4));
      drawCracks(smoothstep(range(p, 0.48, 0.8)), 1 - range(p, 0.74, 0.98) * 0.75);
      ctx.globalCompositeOperation = "lighter";
      drawLayer(glowBit, scale, na * 0.9);
      drawLayer(neonBit, scale, na);
      ctx.globalCompositeOperation = "source-over";
      if (na > 0.05) drawBiteEdge(scale, `rgba(255,63,120,${na})`);
    }

    if (flash > 0) {
      ctx.setTransform(d, 0, 0, d, 0, 0);
      // white at its peak, cooling to a teal haze as it lifts (so it never reads as grey)
      const cool = dark ? 1 - flash : 0;
      const col = [lerp(255, 70, cool), lerp(253, 200, cool), lerp(246, 220, cool)].map(Math.round);
      ctx.fillStyle = `rgba(${col},${(reduce ? 0.6 : 0.96) * flash * (1 - cool * 0.55)})`;
      ctx.fillRect(0, 0, W, H);
    }

    caps.forEach((c, i) => {
      const [a, b] = capRanges[i];
      const o = smoothstep(range(p, a, a + 0.05)) * (1 - smoothstep(range(p, b - 0.05, b)));
      c.style.opacity = o;
      c.style.transform = `translateY(${(1 - o) * 18}px)`;
    });
    hint.style.opacity = 1 - range(p, 0.01, 0.05);
  });
}

/* ----------------------------------------------------------------------------
   embers: ash-grey diamonds at the bottom that turn to gold as they rise
---------------------------------------------------------------------------- */
function embers() {
  $$("canvas.embers").forEach((cv) => {
    const host = cv.parentElement;
    const ctx = cv.getContext("2d");
    const rise = cv.dataset.rise === "1";
    let w, h, d, active = false;
    const R = rng(rise ? 12 : 31);
    const parts = [];
    const count = () => Math.round((reduce ? 0.3 : 1) * Math.min(150, (w * h) / (rise ? 9000 : 14000)));
    const make = (p, initial) => {
      p.x = R() * w;
      p.y = initial ? R() * h : h + 10;
      p.v = 14 + R() * 38;
      p.s = 1 + R() * 2.2;
      p.sway = R() * Math.PI * 2;
      p.spin = R() * Math.PI;
      return p;
    };
    const size = () => {
      d = DPR(); w = host.clientWidth; h = host.clientHeight;
      cv.width = w * d; cv.height = h * d;
      parts.length = 0;
      for (let i = 0; i < count(); i++) parts.push(make({}, true));
    };
    size();
    resizers.add(size);
    new IntersectionObserver(([e]) => (active = e.isIntersecting)).observe(host);
    const ash = [142, 156, 167], gold = [255, 210, 122];
    // soft glow sprites, ash to gold, so the light is not drawn as squares
    const sprites = Array.from({ length: 8 }, (_, i) => {
      const k = i / 7;
      const col = ash.map((v, j) => Math.round(lerp(v, gold[j], k)));
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, `rgba(${col},0.55)`);
      gr.addColorStop(0.3, `rgba(${col},0.18)`);
      gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return c;
    });
    tickers.add((dt) => {
      if (!active) return;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const p of parts) {
        p.y -= p.v * dt * (reduce ? 0.4 : 1);
        p.sway += dt * 0.8;
        p.spin += dt * 0.6;
        if (p.y < -10) make(p, false);
        const t = clamp(1 - p.y / h);                      // 0 bottom → 1 top
        const k = rise ? clamp(t * 1.6) : Math.pow(t, 1.4);
        const col = ash.map((v, i) => Math.round(lerp(v, gold[i], k)));
        const a = (0.25 + 0.55 * k) * clamp(p.y / 30);
        const x = p.x + Math.sin(p.sway) * 10;
        const s = p.s * (1 + k * 0.4);
        if (k > 0.35) {
          const gs = s * (4 + k * 5);
          ctx.globalAlpha = a * k;
          ctx.drawImage(sprites[Math.round(k * 7)], x - gs, p.y - gs, gs * 2, gs * 2);
          ctx.globalAlpha = 1;
        }
        ctx.save();
        ctx.translate(x, p.y);
        ctx.rotate(Math.PI / 4 + Math.sin(p.spin) * 0.3);
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a})`;
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.restore();
      }
      ctx.globalCompositeOperation = "source-over";
    });
  });
}

/* ----------------------------------------------------------------------------
   seven stages: vertical scroll drives a horizontal track
---------------------------------------------------------------------------- */
function stages() {
  const sec = $("#stages");
  const track = $("#stagesTrack");
  const now = $("#stageNow");
  const cards = $$(".stage", track);
  let dist = 0;
  const size = () => {
    dist = Math.max(0, track.scrollWidth - innerWidth);
    sec.style.height = `${dist + innerHeight}px`;
  };
  size();
  resizers.add(size);
  addEventListener("load", size);
  let lastN = "";
  tickers.add(() => {
    const r = sec.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) return;
    const p = clamp(-r.top / Math.max(1, r.height - vh));
    track.style.transform = `translate3d(${-p * dist}px,0,0)`;
    let best = 0, bestD = Infinity;
    cards.forEach((c, i) => {
      const cr = c.getBoundingClientRect();
      const dd = Math.abs(cr.left + cr.width / 2 - vw * 0.55);
      if (dd < bestD) { bestD = dd; best = i; }
    });
    const n = String(Math.min(7, best + 1)).padStart(2, "0");
    if (n !== lastN) { now.textContent = n; lastN = n; }
  });
}

/* ----------------------------------------------------------------------------
   counters, parallax, work previews, marquee, lightbox
---------------------------------------------------------------------------- */
function counters() {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      const el = e.target;
      const to = +el.dataset.count;
      const from = to === 0 ? 100 : 0;       // the zero counts down
      const dur = reduce ? 1 : 1600;
      const t0 = performance.now();
      const f = (now) => {
        const p = clamp((now - t0) / dur);
        el.textContent = Math.round(lerp(from, to, easeOut(p)));
        if (p < 1) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
  }, { threshold: 0.6 });
  $$("[data-count]").forEach((el) => io.observe(el));
}

function parallax() {
  if (reduce) return;
  $$("[data-parallax]").forEach((el) => {
    const img = $("img", el);
    const f = +el.dataset.parallax;
    img.style.transform = "scale(1.12)";
    tickers.add(() => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) return;
      const off = (r.top + r.height / 2 - vh / 2) * -f;
      img.style.transform = `translate3d(0,${off}px,0) scale(1.12)`;
    });
  });
}

function workPreview() {
  const box = $(".works__preview");
  const inner = $(".works__preview-inner");
  if (!finePointer) return;
  let x = 0, y = 0, tx = 0, ty = 0, on = false;
  $$("[data-preview]").forEach((row) => {
    const src = row.dataset.preview;
    if (src !== "ink") new Image().src = src;
    row.addEventListener("mouseenter", () => {
      on = true;
      if (src === "ink") { inner.className = "works__preview-inner is-ink"; inner.textContent = "未"; inner.style.backgroundImage = ""; }
      else { inner.className = "works__preview-inner"; inner.textContent = ""; inner.style.backgroundImage = `url(${src})`; }
      box.classList.add("is-on");
    });
    row.addEventListener("mouseleave", () => { on = false; box.classList.remove("is-on"); });
  });
  addEventListener("pointermove", (e) => { tx = e.clientX + 200; ty = e.clientY; });
  tickers.add((dt) => {
    if (!on && !box.classList.contains("is-on")) return;
    x = damp(x || tx, tx, 9, dt); y = damp(y || ty, ty, 9, dt);
    const rot = clamp((tx - x) / 60, -1, 1) * 6;
    box.style.left = `${Math.min(x, vw - 190)}px`;
    box.style.top = `${y}px`;
    box.style.rotate = `${rot}deg`;
  });
}

function marquees() {
  $$(".marquee").forEach((m) => {
    const track = $(".marquee__track", m);
    const dir = +m.dataset.dir || 1;
    if (reduce) return;
    // duplicate the shots so the loop is seamless (copies are hidden from assistive tech)
    [...track.children].forEach((c) => {
      const cl = c.cloneNode(true);
      cl.setAttribute("aria-hidden", "true");
      cl.tabIndex = -1;
      track.appendChild(cl);
    });
    let x = dir > 0 ? 0 : -track.scrollWidth / 2;
    let hover = false, speed = 0;
    let lastY = scrollY;
    m.addEventListener("mouseenter", () => (hover = true));
    m.addEventListener("mouseleave", () => (hover = false));
    let visible = false;
    new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(m);
    tickers.add((dt) => {
      const sv = (scrollY - lastY);
      lastY = scrollY;
      if (!visible) return;
      const target = hover ? 0 : 40 + Math.min(600, Math.abs(sv) * 14);
      speed = damp(speed, target, 3.6, dt);
      const half = track.scrollWidth / 2;
      x -= dir * speed * dt;
      if (x <= -half) x += half;
      if (x > 0) x -= half;
      track.style.transform = `translate3d(${x}px,0,0)`;
    });
  });
}

function lightbox() {
  const lb = $("#lightbox");
  const img = $("img", lb);
  const close = $(".lightbox__close", lb);
  let opener = null;
  const hide = () => { lb.hidden = true; img.src = ""; smooth && smooth.lock(false); opener && opener.focus(); };
  document.addEventListener("click", (e) => {
    const shot = e.target.closest(".shot");
    if (!shot) return;
    opener = shot;
    img.src = shot.dataset.full;
    img.alt = $("img", shot).alt;
    lb.hidden = false;
    smooth && smooth.lock(true);
    close.focus();
  });
  lb.addEventListener("click", (e) => { if (e.target !== img) hide(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !lb.hidden) hide(); });
}

/* ----------------------------------------------------------------------------
   hero depth: the whole scene leans with the mouse, like a camera drifting
---------------------------------------------------------------------------- */
function heroDepth() {
  if (reduce) return;
  const hero = $(".hero");
  const markWrap = $(".hero__mark-wrap");
  const layers = [                       // element, depth (px of travel)
    [$(".hero__title"), 10],
    [$(".hero__meta"), 6],
    [$(".hero__tag"), 18],
    [$(".hero__vertical"), 26],
    [$(".hero__scroll"), 12],
  ];
  let tx = 0, ty = 0, mx = 0, my = 0, t = 0;
  if (finePointer) {
    addEventListener("pointermove", (e) => { tx = (e.clientX / vw) * 2 - 1; ty = (e.clientY / vh) * 2 - 1; });
    document.addEventListener("pointerleave", () => { tx = ty = 0; });
  }

  tickers.add((dt) => {
    t += dt;
    if (!finePointer) { tx = Math.sin(t * 0.25) * 0.35; ty = Math.cos(t * 0.19) * 0.25; }   // slow drift on touch
    const r = hero.getBoundingClientRect();
    if (r.bottom < 0) return;
    mx = damp(mx, tx, 2.4, dt);
    my = damp(my, ty, 2.4, dt);

    // the mark tilts in 3D (heroOut() moves the whole centre as you scroll away)
    markWrap.style.transform =
      `translate3d(${-mx * 22}px,${-my * 16}px,0) perspective(900px) rotateY(${mx * 11}deg) rotateX(${-my * 9}deg)`;
    layers.forEach(([el, k]) => { if (el) el.style.translate = `${-mx * k}px ${-my * k * 0.7}px`; });
  });
}

/* ----------------------------------------------------------------------------
   sound: on by default (music + wind after the logo, brush sounds while it is
   written). Browsers hold sound back until the first click, tap or key press,
   so until then the switch waits and a hint asks for a click. One switch turns
   everything off, and back on. The choice is remembered for the visit.
---------------------------------------------------------------------------- */
const sound = createSound();
function soundUI() {
  const btn = $("#sound");
  const label = $("#soundState");
  const hint = $("#soundHint");
  let pref = true;
  try {
    const saved = sessionStorage.getItem("zk-sound");
    pref = saved === null ? !reduce : saved !== "0";       // calm by default for reduced motion
  } catch (_) {}

  const render = (st) => {
    btn.classList.toggle("is-on", st === "playing");
    btn.classList.toggle("is-waiting", st === "waiting");
    btn.setAttribute("aria-pressed", String(st !== "off"));
    label.textContent = st === "off" ? "Off" : "On";
    btn.title = st === "waiting" ? "Click anywhere to start the sound" : "";
    hint.classList.toggle("is-on", st === "waiting");
  };
  sound.onChange(render);
  sound.prepare(pref);
  render(sound.state);

  // any real gesture unlocks audio (a scroll wheel does not count, by browser rule)
  let stateAtDown = sound.state;
  const gesture = () => {
    stateAtDown = sound.state;
    if (sound.enabled) sound.unlock();
  };
  addEventListener("pointerdown", gesture, true);
  addEventListener("keydown", gesture, true);
  addEventListener("touchend", gesture, true);

  btn.addEventListener("click", () => {
    if (stateAtDown === "waiting") return;            // that click just started the sound
    const on = !sound.enabled;
    sound.setEnabled(on);
    try { sessionStorage.setItem("zk-sound", on ? "1" : "0"); } catch (_) {}
  });

  document.addEventListener("pointerover", (e) => {
    const el = e.target.closest(".nav a, .works__row, .end__ig, .btn, .shot, .hero__now");
    if (el && el !== soundUI.last) sound.tick();
    soundUI.last = el;
  });
}

/* ----------------------------------------------------------------------------
   wind across the paper (dust and ink leaves), heard as well as seen
---------------------------------------------------------------------------- */
function windField() {
  const fall = $("#fall");
  const lb = $("#lightbox");
  const wind = createWind({
    canvas: $(".wind"),
    reduce,
    onGust: (g) => sound.setGust(g),
    isVisible: () => {
      if (document.body.classList.contains("is-loading") || !lb.hidden) return false;
      if (document.body.dataset.theme !== "light") return false;
      const r = fall.getBoundingClientRect();
      return !(r.top < vh * 0.55 && r.bottom > vh * 0.45);       // let the fruit have the stage
    },
  });
  tickers.add(wind.tick);
  resizers.add(wind.resize);
}

/* ----------------------------------------------------------------------------
   one loop for everything
---------------------------------------------------------------------------- */
let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  tickers.forEach((f) => f(dt));
  requestAnimationFrame(loop);
}

let rz;
addEventListener("resize", () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    vw = innerWidth; vh = innerHeight;
    resizers.forEach((f) => f());
  }, 150);
});

$("#year").textContent = new Date().getFullYear();
reveals();
heroOut();
anchors();
topUrl();
fallScene();          // before navAndTheme: the fall sets its own theme, which the nav then reads
navAndTheme();
brushRules();
embers();
stages();
counters();
parallax();
workPreview();
marquees();
lightbox();
heroDepth();
soundUI();
windField();
requestAnimationFrame(loop);
intro();
