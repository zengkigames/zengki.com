/* ============================================================================
   Sound for zengki.com

   - music:  the studio's theme, 暗夜微风 ("A soft wind in the dark night"),
             played from assets/audio/
   - wind:   generated live; its gusts follow the blowing ink on screen
   - brush:  generated live; each stroke of the Z and the ensō is heard as
             bristles dragged over paper, louder where the brush presses and
             moves fast, scratchier where it runs dry (flying white)
   - seal:   a soft stamp; hovers give a small wooden tick

   One switch: off silences everything, on brings music and wind back.
   Browsers only allow sound after the visitor has clicked, tapped or pressed
   a key on the page, so until then everything waits quietly.
============================================================================ */

const MUSIC = ["assets/audio/an-ye-wei-feng.mp3"];
const MUSIC_VOL = 0.55;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const brushEase = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) * 0.82 + t * 0.18;
const profileAt = (pr, t) => {
  if (!pr || !pr.length) return 1;
  if (t <= pr[0][0]) return pr[0][1];
  for (let i = 1; i < pr.length; i++) {
    if (t <= pr[i][0]) { const [t0, w0] = pr[i - 1], [t1, w1] = pr[i]; return w0 + (w1 - w0) * ((t - t0) / (t1 - t0)); }
  }
  return pr[pr.length - 1][1];
};

export function createSound() {
  let ctx = null, master, sfx, windRumble, windWhistle, whistleBand, white, crackle;
  let enabled = true;          // the visitor's choice
  let ambience = false;        // music + wind have been asked to run (after the logo)
  let musicStarted = false;
  let gust = 0.4, dark = false;
  const listeners = new Set();

  // ------------------------------------------------------------- music
  const music = new Audio();
  music.loop = true;
  music.preload = "metadata";      // the rest streams in when it starts, after the logo
  music.volume = 0;
  let srcIdx = 0;
  music.src = MUSIC[0];
  music.addEventListener("error", () => {
    if (srcIdx < MUSIC.length - 1) { music.src = MUSIC[++srcIdx]; if (musicStarted && enabled) music.play().catch(() => {}); }
  });
  let fadeRaf = 0;
  function fadeMusic(to, secs, then) {
    cancelAnimationFrame(fadeRaf);
    const from = music.volume, t0 = performance.now();
    const f = (now) => {
      const p = clamp((now - t0) / (secs * 1000));
      music.volume = clamp(from + (to - from) * p * p * (3 - 2 * p));
      if (p < 1) fadeRaf = requestAnimationFrame(f); else then && then();
    };
    fadeRaf = requestAnimationFrame(f);
  }

  // ------------------------------------------------------------- graph
  function buffer(seconds, fill) {
    const sr = ctx.sampleRate, n = Math.floor(sr * seconds);
    const b = ctx.createBuffer(1, n, sr);
    fill(b.getChannelData(0), sr);
    return b;
  }

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 1 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = 1; sfx.connect(master);

    white = buffer(3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    // sparse grit: the dry brush catching the paper's fibres
    crackle = buffer(2, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() < 0.012 ? (Math.random() * 2 - 1) : 0; });
    const brown = buffer(6, (d) => { let b = 0; for (let i = 0; i < d.length; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); d[i] = b * 7; } });

    // wind: a low rumble and a band that whistles higher as it gusts
    const r = ctx.createBufferSource(); r.buffer = brown; r.loop = true;
    const rl = ctx.createBiquadFilter(); rl.type = "lowpass"; rl.frequency.value = 420;
    windRumble = ctx.createGain(); windRumble.gain.value = 0;
    r.connect(rl).connect(windRumble).connect(master); r.start();

    const w = ctx.createBufferSource(); w.buffer = white; w.loop = true;
    whistleBand = ctx.createBiquadFilter(); whistleBand.type = "bandpass"; whistleBand.Q.value = 3.2; whistleBand.frequency.value = 700;
    const wl = ctx.createBiquadFilter(); wl.type = "lowpass"; wl.frequency.value = 2400;
    windWhistle = ctx.createGain(); windWhistle.gain.value = 0;
    w.connect(whistleBand).connect(wl).connect(windWhistle).connect(master); w.start(0, Math.random() * 2);

    ctx.addEventListener && ctx.addEventListener("statechange", emit);
    return true;
  }

  const running = () => !!ctx && ctx.state === "running";
  function emit() { listeners.forEach((f) => f(api.state)); }

  function windLevel(now) {
    if (!ctx) return;
    const on = enabled && ambience;
    const g = clamp(gust);
    const k = dark ? 0.55 : 1;
    windRumble.gain.setTargetAtTime(on ? (0.045 + 0.09 * g) * k : 0, now, on ? 0.6 : 0.25);
    windWhistle.gain.setTargetAtTime(on ? (0.005 + 0.03 * g * g) * k : 0, now, on ? 0.5 : 0.25);
    whistleBand.frequency.setTargetAtTime(520 + 900 * g, now, 0.8);
  }

  function startMusic(delay) {
    if (!enabled) return;
    const go = () => {
      if (!enabled || !ambience) return;
      musicStarted = true;
      const p = music.play();
      if (p && p.catch) p.catch(() => { musicStarted = false; emit(); });
      fadeMusic(MUSIC_VOL, 5);
      emit();
    };
    delay ? setTimeout(go, delay) : go();
  }

  // ----------------------------------------------------------- one-shots
  function brush(def, durSec) {
    if (!enabled || !running()) return;
    const t0 = ctx.currentTime + 0.005;
    const N = 64;
    const amp = new Float32Array(N), freq = new Float32Array(N), grit = new Float32Array(N);
    const width = clamp((def.width || 60) / 90, 0.25, 1.3);
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1);
      const e = 0.004;
      const vel = (brushEase(Math.min(1, p + e)) - brushEase(Math.max(0, p - e))) / (2 * e);   // 0.18 … ~1.4
      const pos = brushEase(p);
      const press = profileAt(def.profile, pos);
      const dry = (def.dry || 0) * smoothstep(def.dryStart ?? 0.55, 1, pos);
      const lift = p > 0.96 ? (1 - p) / 0.04 : 1;
      const a = Math.pow(clamp(vel / 1.3), 0.7) * (0.3 + 0.7 * clamp(press / 1.2)) * width * lift;
      amp[i] = Math.max(0.0001, a * 0.5 * (1 - dry * 0.45));
      grit[i] = Math.max(0.0001, a * dry * 0.9);
      freq[i] = 1100 + 1500 * clamp(vel / 1.3) + 2400 * dry;
    }
    const dur = Math.max(0.06, durSec);
    const end = t0 + dur + 0.1;

    // the hiss of hair on paper
    const s = ctx.createBufferSource(); s.buffer = white; s.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 380;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.9;
    bp.frequency.setValueCurveAtTime(freq, t0, dur);
    const g = ctx.createGain(); g.gain.value = 0.0001;
    g.gain.setValueCurveAtTime(amp, t0, dur);
    s.connect(hp).connect(bp).connect(g).connect(sfx);
    s.start(t0, Math.random() * 2); s.stop(end);

    // the scratch of flying white
    const c = ctx.createBufferSource(); c.buffer = crackle; c.loop = true;
    const cb = ctx.createBiquadFilter(); cb.type = "highpass"; cb.frequency.value = 1800;
    const cg = ctx.createGain(); cg.gain.value = 0.0001;
    cg.gain.setValueCurveAtTime(grit, t0, dur);
    c.connect(cb).connect(cg).connect(sfx);
    c.start(t0, Math.random()); c.stop(end);

    // the brush landing
    const press0 = profileAt(def.profile, 0.03);
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(150, t0); o.frequency.exponentialRampToValueAtTime(70, t0 + 0.12);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.09 * clamp(press0, 0.3, 1.2) * width, t0 + 0.012);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    o.connect(og).connect(sfx); o.start(t0); o.stop(t0 + 0.2);
  }

  // ink thrown from the brush: a few tiny wet taps
  function splash() {
    if (!enabled || !running()) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 7; i++) {
      const at = t + 0.02 + Math.random() * 0.35;
      const s = ctx.createBufferSource(); s.buffer = white;
      const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 2500 + Math.random() * 3000; f.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.05, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
      s.connect(f).connect(g).connect(sfx); s.start(at, Math.random() * 2); s.stop(at + 0.06);
    }
  }

  function seal() {
    if (!enabled || !running()) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = white;
    const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    s.connect(f).connect(g).connect(sfx); s.start(t); s.stop(t + 0.16);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.12);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.16, t + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(og).connect(sfx); o.start(t); o.stop(t + 0.2);
  }

  function tick() {
    if (!enabled || !running()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(dark ? 1250 : 1650, t);
    o.frequency.exponentialRampToValueAtTime(dark ? 700 : 900, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.03, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g).connect(sfx); o.start(t); o.stop(t + 0.1);
  }

  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) { ctx.suspend(); if (musicStarted) music.pause(); }
    else if (enabled) { ctx.resume(); if (musicStarted) music.play().catch(() => {}); }
  });

  // ---------------------------------------------------------------- api
  const api = {
    get enabled() { return enabled; },
    // "playing" | "waiting" (on, but the browser needs a click first) | "off"
    get state() { return !enabled ? "off" : running() && (!ambience || musicStarted) ? "playing" : "waiting"; },
    onChange(f) { listeners.add(f); },

    // call early; works without a click only if the browser already trusts the site
    prepare(on) {
      enabled = on;
      if (!ensure()) return;
      master.gain.value = on ? 1 : 0;
      if (on) ctx.resume().then(emit, emit);
      emit();
    },

    // call from a real click/tap/key: unlocks audio for the rest of the visit
    unlock() {
      if (!ensure()) return;
      ctx.resume().then(emit, emit);
      if (!musicStarted) {
        if (ambience && enabled) startMusic(0);
        // otherwise prime the (silent) <audio> inside the gesture so it may start later without one
        else music.play().then(() => { if (!musicStarted) music.pause(); }).catch(() => {});
      }
    },

    // the logo is done: wind first, then the music
    startAmbience() {
      ambience = true;
      if (!ensure()) return;
      windLevel(ctx.currentTime);
      startMusic(2200);
    },

    setEnabled(on) {
      enabled = on;
      if (!ensure()) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(on ? 1 : 0, now + (on ? 0.8 : 0.6));
      windLevel(now);
      if (on) {
        ctx.resume().then(emit, emit);
        if (ambience) {
          if (musicStarted) { music.play().catch(() => {}); fadeMusic(MUSIC_VOL, 2.5); }
          else startMusic(600);
        }
      } else {
        fadeMusic(0, 0.6, () => { if (!enabled) music.pause(); });
      }
      emit();
    },

    // 0..1, from the wind on screen
    setGust(v) {
      gust = v;
      if (ctx && ambience && enabled) windLevel(ctx.currentTime);
    },
    setMood(isDark) { dark = isDark; if (ctx) windLevel(ctx.currentTime); },

    brush, splash, seal, tick,
  };
  return api;
}
