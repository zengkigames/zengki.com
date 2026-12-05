/* ============================================================================
   Wind: ink dust and small brush-painted leaves blowing across the paper.

   One full-screen canvas above the page (it never takes clicks). A slow,
   gusting wind carries everything left to right; the mouse stirs it, pushing
   motes and leaves along the way it moves. Things far away are smaller,
   fainter and slower, and they shift less as the mouse leans the view.
   It shows on the paper sections only and fades out over the neon ones.
============================================================================ */

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

function leafSprite(seed, len, tone) {
  // a bamboo leaf in one press-and-lift stroke: fat near the base, long tapering tip
  const R = (() => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const W = Math.ceil(len * 1.1), H = Math.ceil(len * 0.42);
  const c = document.createElement("canvas");
  const S = 3;                               // supersample so rotation stays smooth
  c.width = W * S; c.height = H * S;
  const g = c.getContext("2d");
  g.scale(S, S);
  const cy = H / 2, bend = (R() - 0.5) * H * 0.35, wid = len * (0.17 + R() * 0.06);
  const x0 = len * 0.04, x1 = len * 1.02;
  g.beginPath();
  g.moveTo(x0, cy);
  g.bezierCurveTo(x0 + len * 0.18, cy - wid * 1.1, x0 + len * 0.62, cy - wid * 0.9 + bend, x1, cy + bend * 1.3);
  g.bezierCurveTo(x0 + len * 0.6, cy + wid * 0.75 + bend, x0 + len * 0.2, cy + wid * 0.9, x0, cy);
  g.closePath();
  const gr = g.createLinearGradient(x0, 0, x1, 0);
  gr.addColorStop(0, `rgba(${tone},0.95)`);
  gr.addColorStop(0.55, `rgba(${tone},0.8)`);
  gr.addColorStop(1, `rgba(${tone},0.35)`);
  g.fillStyle = gr;
  g.fill();
  // the vein, left as paper
  g.globalCompositeOperation = "destination-out";
  g.strokeStyle = "rgba(0,0,0,.55)";
  g.lineWidth = 0.7;
  g.beginPath();
  g.moveTo(x0 + len * 0.08, cy);
  g.quadraticCurveTo(x0 + len * 0.5, cy + bend * 0.4, x1 - len * 0.12, cy + bend * 1.1);
  g.stroke();
  // a few dry-brush gaps
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.ellipse(x0 + len * (0.45 + R() * 0.45), cy + (R() - 0.5) * wid, len * 0.06, 0.5, 0, 0, Math.PI * 2);
    g.fill();
  }
  return { c, W, H };
}

export function createWind({ canvas, reduce = false, isVisible = () => true, onGust }) {
  const ctx = canvas.getContext("2d");
  let w = innerWidth, h = innerHeight, d = 1;
  let seed = 7;
  const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  const sprites = [];
  for (let i = 0; i < 6; i++) sprites.push(leafSprite(11 + i * 7, 38 + (i % 3) * 8, i === 5 ? "200,50,43" : i % 2 ? "14,14,16" : "48,46,42"));

  const scale = reduce ? 0.35 : 1;
  const parts = [];
  const make = (kind, anywhere) => {
    const z = kind === "leaf" ? 0.55 + R() * 0.7 : 0.3 + R() * 1.0;
    return {
      kind, z,
      x: anywhere ? R() * w : -40 - R() * w * 0.3,
      y: R() * h,
      vx: 40 * z, vy: 0,
      r: kind === "dust" ? 0.5 + R() * 1.4 : 0,
      a: kind === "dust" ? 0.08 + R() * 0.22 : 0.45 + R() * 0.35,
      sp: kind === "leaf" ? sprites[Math.floor(R() * (R() < 0.12 ? 6 : 5))] : null,
      size: 0.7 + R() * 0.55,
      rot: R() * Math.PI * 2, rv: (R() - 0.5) * 2,
      flip: R() * Math.PI * 2, fv: 2 + R() * 3,
      ph: R() * 100,
    };
  };
  function populate() {
    parts.length = 0;
    const area = (w * h) / (1440 * 900);
    const dust = Math.round(130 * area * scale), leaves = Math.round(Math.max(7, 18 * Math.sqrt(area)) * scale);
    for (let i = 0; i < dust; i++) parts.push(make("dust", true));
    for (let i = 0; i < leaves; i++) parts.push(make("leaf", true));
  }
  function size() {
    d = Math.min(2, devicePixelRatio || 1); w = innerWidth; h = innerHeight;
    canvas.width = w * d; canvas.height = h * d;
    populate();
  }
  size();

  // pointer: position, smoothed velocity, and the lean for parallax
  let px = -1e4, py = -1e4, pvx = 0, pvy = 0, lastMove = 0, mx = 0, my = 0, tmx = 0, tmy = 0;
  addEventListener("pointermove", (e) => {
    const now = performance.now();
    const dt = Math.max(8, now - lastMove) / 1000;
    if (px > -1e3 && now - lastMove < 120) {
      pvx = lerp(pvx, (e.clientX - px) / dt, 0.5);
      pvy = lerp(pvy, (e.clientY - py) / dt, 0.5);
    }
    px = e.clientX; py = e.clientY; lastMove = now;
    tmx = (px / w) * 2 - 1; tmy = (py / h) * 2 - 1;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { px = py = -1e4; tmx = tmy = 0; });

  let t = 0, vis = 0, gust = 0.4, gustSent = 0;
  const windAt = (tt) => {
    // layered slow waves, with now and then a proper gust
    const base = 0.5 + 0.5 * ((Math.sin(tt * 0.13) + 0.6 * Math.sin(tt * 0.31 + 1.7) + 0.3 * Math.sin(tt * 0.77 + 0.4)) / 1.9);
    const burst = Math.pow(Math.max(0, Math.sin(tt * 0.071 + 2.1)), 14);
    return clamp(base * 0.75 + burst * 0.6);
  };

  function tick(dt) {
    t += dt;
    vis = lerp(vis, isVisible() ? 1 : 0, 1 - Math.exp(-dt * 2.2));
    gust = windAt(t);
    if (onGust && Math.abs(gust - gustSent) > 0.02) { gustSent = gust; onGust(gust); }

    if (vis < 0.01) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    mx = lerp(mx, tmx, 1 - Math.exp(-dt * 2.4));
    my = lerp(my, tmy, 1 - Math.exp(-dt * 2.4));
    const idle = performance.now() - lastMove > 120;
    if (idle) { pvx *= Math.exp(-dt * 6); pvy *= Math.exp(-dt * 6); }
    const speedM = Math.hypot(pvx, pvy);
    const windX = (reduce ? 14 : 26 + 150 * gust * gust);

    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (const p of parts) {
      // the wind, with a little curl that differs from place to place
      const curl = Math.sin(p.y * 0.006 + t * 0.6 + p.ph) + Math.sin(p.x * 0.004 - t * 0.4 + p.ph * 0.7);
      const tx = windX * p.z * (p.kind === "leaf" ? 0.85 : 1);
      const ty = (curl * 16 + Math.sin(t * 0.21) * 10) * p.z + (p.kind === "leaf" ? 9 : 2);
      const k = 1 - Math.exp(-dt * (p.kind === "leaf" ? 1.1 : 1.6));
      p.vx += (tx - p.vx) * k;
      p.vy += (ty - p.vy) * k;

      // the mouse stirs the air: things near it are carried along its path
      if (!reduce && speedM > 20) {
        const dx = p.x - px, dy = p.y - py;
        const rad = 170 * (0.6 + p.z * 0.5);
        const dist = Math.hypot(dx, dy);
        if (dist < rad) {
          const f = Math.pow(1 - dist / rad, 2) * clamp(speedM / 1400, 0, 1.5);
          p.vx += pvx * f * 0.9 * dt * 6 + (dx / (dist || 1)) * 160 * f * dt * 6;
          p.vy += pvy * f * 0.9 * dt * 6 + (dy / (dist || 1)) * 160 * f * dt * 6;
          if (p.kind === "leaf") { p.rv += (pvx * dy - pvy * dx) / (rad * rad) * f * 0.05; p.fv += f * 4; }
        }
      }
      p.vx = clamp(p.vx, -900, 900); p.vy = clamp(p.vy, -700, 700);
      p.x += p.vx * dt; p.y += p.vy * dt;

      if (p.kind === "leaf") {
        p.rot += (p.rv + p.vx * 0.004 * Math.sin(t * 0.9 + p.ph)) * dt;
        p.rv *= Math.exp(-dt * 0.8);
        p.fv = lerp(p.fv, 2.5 + gust * 3, 1 - Math.exp(-dt * 0.7));
        p.flip += p.fv * dt;
      }

      // wrap around the edges
      const m = 60;
      if (p.x > w + m) { p.x = -m; p.y = R() * h; }
      else if (p.x < -m - 20 && p.vx < 0) { p.x = w + m; }
      if (p.y > h + m) p.y = -m; else if (p.y < -m) p.y = h + m;

      // the view leans with the mouse: near things move more than far ones
      const dxp = p.x - mx * 34 * p.z, dyp = p.y - my * 22 * p.z;
      if (p.kind === "dust") {
        ctx.globalAlpha = p.a * vis * clamp(p.z, 0.4, 1);
        ctx.fillStyle = "#0e0e10";
        ctx.beginPath();
        ctx.arc(dxp, dyp, p.r * (0.5 + p.z * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const s = p.sp, sc = p.size * (0.45 + p.z * 0.55);
        const fl = Math.cos(p.flip);                      // the leaf turning over in the air
        ctx.globalAlpha = p.a * vis * (0.55 + 0.45 * Math.abs(fl)) * clamp(p.z, 0.5, 1);
        ctx.setTransform(d, 0, 0, d, dxp * d, dyp * d);
        ctx.rotate(p.rot);
        ctx.scale(sc, sc * (0.25 + 0.75 * Math.abs(fl)));
        ctx.drawImage(s.c, -s.W / 2, -s.H / 2, s.W, s.H);
        ctx.setTransform(d, 0, 0, d, 0, 0);
      }
    }
    ctx.globalAlpha = 1;
  }

  return { tick, resize: size };
}
