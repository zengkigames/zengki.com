/* ============================================================================
   Ambient score — generated live in the browser, no audio files.

   A guzheng-like plucked string (Karplus–Strong), a breathy bamboo flute,
   a low drone and a little wind, all in a long reverb. Notes are chosen by a
   slow random walk over a pentatonic scale, in short phrases with rests.

   Two moods:
     paper  — gong mode on C (C D E G A), higher and brighter
     neon   — yu mode on A (A C D E G), lower, darker, more reverb
============================================================================ */

const LIGHT = { root: 261.63, steps: [0, 2, 4, 7, 9], drone: [65.41, 98.0] };     // C gong
const DARK  = { root: 220.0,  steps: [0, 3, 5, 7, 10], drone: [55.0, 82.41] };    // A yu

const semis = (r, s) => r * Math.pow(2, s / 12);

export function createSound() {
  let ctx = null, master, bus, verbWet, droneOscs = [], droneFilter, wind;
  let on = false, dark = false, timer = 0, nextTime = 0;
  let degree = 4, phraseLeft = 0, breath = null;
  const cache = new Map();

  // ------------------------------------------------------------------ setup
  function impulse(seconds, decay) {
    const sr = ctx.sampleRate, n = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return buf;
  }

  function noiseBuffer(seconds) {
    const sr = ctx.sampleRate, n = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < n; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }
    return buf;
  }

  function init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);

    // everything melodic goes through one bus: a warm low-pass, then dry + long reverb
    bus = ctx.createGain();
    const warm = ctx.createBiquadFilter();
    warm.type = "lowpass"; warm.frequency.value = 3800; warm.Q.value = 0.4;
    const dry = ctx.createGain(); dry.gain.value = 0.55;
    const verb = ctx.createConvolver(); verb.buffer = impulse(5.5, 2.6);
    verbWet = ctx.createGain(); verbWet.gain.value = 0.6;
    bus.connect(warm);
    warm.connect(dry).connect(master);
    warm.connect(verb).connect(verbWet).connect(master);

    // drone: two soft sines, breathing slowly
    droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass"; droneFilter.frequency.value = 380;
    const droneGain = ctx.createGain(); droneGain.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.02;
    lfo.connect(lfoAmt).connect(droneGain.gain);
    lfo.start();
    droneFilter.connect(droneGain).connect(master);
    LIGHT.drone.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i ? "sine" : "triangle";
      o.frequency.value = f;
      o.detune.value = i ? 4 : -3;
      const g = ctx.createGain(); g.gain.value = i ? 0.45 : 0.6;
      o.connect(g).connect(droneFilter);
      o.start();
      droneOscs.push(o);
    });

    // wind: filtered brown-ish noise with a wandering band
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(6); src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass"; band.frequency.value = 520; band.Q.value = 0.7;
    const windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.035;
    const windAmt = ctx.createGain(); windAmt.gain.value = 260;
    windLfo.connect(windAmt).connect(band.frequency);
    windLfo.start();
    wind = ctx.createGain(); wind.gain.value = 0.012;
    src.connect(band).connect(wind).connect(master);
    src.start();

    document.addEventListener("visibilitychange", () => {
      if (!ctx || !on) return;
      if (document.hidden) ctx.suspend(); else { ctx.resume(); nextTime = ctx.currentTime + 0.3; }
    });
    return true;
  }

  // ------------------------------------------------------------- instruments
  // Karplus–Strong string, rendered once per period length and cached
  function stringBuffer(freq) {
    const sr = ctx.sampleRate;
    const p = Math.max(8, Math.round(sr / freq));
    if (cache.has(p)) return { buf: cache.get(p), rate: freq / (sr / p) };
    const dur = 4.2, n = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const ring = new Float32Array(p);
    let s = 0;
    for (let i = 0; i < p; i++) { s = 0.55 * s + 0.45 * (Math.random() * 2 - 1); ring[i] = s; } // softened pluck
    const decay = 0.9985 - Math.min(0.004, freq / 400000);
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const nx = idx + 1 === p ? 0 : idx + 1;
      const v = ring[idx];
      d[i] = v;
      ring[idx] = decay * 0.5 * (v + ring[nx]);
      idx = nx;
    }
    cache.set(p, buf);
    return { buf, rate: freq / (sr / p) };
  }

  function pluck(freq, t, vel = 1, bend = 0) {
    const { buf, rate } = stringBuffer(freq);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    if (bend) {               // the guzheng's pressed bend (滑音), up then back
      src.playbackRate.setValueAtTime(rate, t + 0.18);
      src.playbackRate.linearRampToValueAtTime(rate * Math.pow(2, bend / 12), t + 0.45);
      src.playbackRate.linearRampToValueAtTime(rate, t + 1.3);
    }
    const body = ctx.createBiquadFilter();
    body.type = "peaking"; body.frequency.value = 340; body.gain.value = 4; body.Q.value = 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * vel, t + 0.006);
    g.gain.setTargetAtTime(0.0001, t + 2.2, 0.7);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    src.connect(body).connect(g);
    if (pan) { pan.pan.value = (Math.random() - 0.5) * 0.6; g.connect(pan).connect(bus); } else g.connect(bus);
    src.start(t);
    src.stop(t + 4.2);
  }

  function flute(freq, t, len) {
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = "triangle"; o2.frequency.value = freq * 2;
    const vib = ctx.createOscillator(); vib.frequency.value = 4.8;
    const vibAmt = ctx.createGain();
    vibAmt.gain.setValueAtTime(0, t);
    vibAmt.gain.linearRampToValueAtTime(freq * 0.006, t + len * 0.6);
    vib.connect(vibAmt); vibAmt.connect(o.frequency); vibAmt.connect(o2.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.45);
    g.gain.setValueAtTime(0.05, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 1.4);
    const g2 = ctx.createGain(); g2.gain.value = 0.12;
    // breath
    const br = ctx.createBufferSource(); br.buffer = breath || (breath = noiseBuffer(1));
    br.loop = true;
    const bf = ctx.createBiquadFilter(); bf.type = "bandpass"; bf.frequency.value = freq * 2; bf.Q.value = 6;
    const bg = ctx.createGain(); bg.gain.value = 0.25;
    o.connect(g); o2.connect(g2).connect(g); br.connect(bf).connect(bg).connect(g);
    g.connect(bus);
    const end = t + len + 1.6;
    [o, o2, vib, br].forEach((n) => { n.start(t); n.stop(end); });
  }

  // a struck bowl, very low and far away — only after the fall
  function bowl(freq, t) {
    [1, 2.71, 5.12].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = freq * m;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05 / (i + 1), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 7 / (i + 1));
      o.connect(g).connect(bus);
      o.start(t); o.stop(t + 7.2);
    });
  }

  // ---------------------------------------------------------------- composer
  function noteFreq(deg, mode) {
    const n = mode.steps.length;
    const oct = Math.floor(deg / n);
    return semis(mode.root, mode.steps[((deg % n) + n) % n] + 12 * oct);
  }

  function step() {
    const mode = dark ? DARK : LIGHT;
    const t = nextTime;
    if (phraseLeft <= 0) {
      phraseLeft = 4 + Math.floor(Math.random() * 5);
      nextTime += 2.6 + Math.random() * 4;        // breathe between phrases
      if (Math.random() < 0.35) flute(noteFreq(degree + 5, mode), t + 0.5, 2.2 + Math.random() * 1.5);
      if (dark && Math.random() < 0.5) bowl(mode.root / 4, t + 0.2);
      return;
    }
    // random walk, pulled gently back to the middle of the range
    const r = Math.random();
    let mv = r < 0.35 ? 1 : r < 0.7 ? -1 : r < 0.82 ? 2 : r < 0.94 ? -2 : 0;
    if (degree > 8) mv = -Math.abs(mv) || -1;
    if (degree < 1) mv = Math.abs(mv) || 1;
    degree += mv;
    const f = noteFreq(degree, mode);
    const vel = 0.55 + Math.random() * 0.45;
    const bend = Math.random() < 0.16 ? (Math.random() < 0.5 ? 2 : 1) : 0;
    pluck(f, t, vel, bend);
    if (Math.random() < 0.18) pluck(f / 2, t + 0.02, vel * 0.6);            // octave below
    if (Math.random() < 0.12) pluck(noteFreq(degree + 2, mode), t + 0.11, vel * 0.5); // a quiet third
    phraseLeft--;
    const durs = [0.55, 0.8, 0.8, 1.1, 1.1, 1.6, 2.2];
    nextTime += durs[Math.floor(Math.random() * durs.length)] * (dark ? 1.25 : 1);
  }

  function schedule() {
    if (!on) return;
    if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.1;
    while (nextTime < ctx.currentTime + 0.5) step();
    timer = setTimeout(schedule, 120);
  }

  // ------------------------------------------------------------------- api
  function applyMood(now) {
    const mode = dark ? DARK : LIGHT;
    droneOscs.forEach((o, i) => o.frequency.setTargetAtTime(mode.drone[i], now, 2.5));
    droneFilter.frequency.setTargetAtTime(dark ? 260 : 380, now, 2);
    verbWet.gain.setTargetAtTime(dark ? 0.85 : 0.6, now, 2);
    wind.gain.setTargetAtTime(dark ? 0.02 : 0.012, now, 3);
  }

  return {
    get on() { return on; },
    async start() {
      if (!ctx && !init()) return false;
      await ctx.resume();
      on = true;
      const now = ctx.currentTime;
      applyMood(now);
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0.6, now + 2.5);
      nextTime = now + 0.4;
      phraseLeft = 3;
      clearTimeout(timer);
      schedule();
      return true;
    },
    stop() {
      if (!ctx) return;
      on = false;
      clearTimeout(timer);
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.8);
      setTimeout(() => { if (!on) ctx.suspend(); }, 900);
    },
    setMood(isDark) {
      if (isDark === dark) return;
      dark = isDark;
      if (ctx && on) applyMood(ctx.currentTime);
    },
    // a soft wooden tick for hovers
    tick() {
      if (!ctx || !on) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = "sine";
      o.frequency.setValueAtTime(dark ? 1250 : 1650, t);
      o.frequency.exponentialRampToValueAtTime(dark ? 700 : 900, t + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.035, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(bus);
      o.start(t); o.stop(t + 0.1);
    },
  };
}
