// Inertia scrolling for mouse wheels and trackpads.
// The page keeps its native scroll position, so sticky sections, the scrollbar,
// keyboard scrolling and touch all work as usual: we only take over wheel input
// and ease the page toward where the wheel asked to go. Every scroll-driven scene
// (the statement, the fall, the stages) then moves smoothly instead of in notches.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);

export function smoothScroll({ smoothing = 7.5 } = {}) {
  let target = scrollY, current = scrollY;
  let wheeling = false;                 // easing toward a wheel target
  let tween = null;                     // { from, to, t, dur } for anchor jumps
  let locked = false;
  const max = () => document.documentElement.scrollHeight - innerHeight;

  addEventListener("wheel", (e) => {
    if (e.ctrlKey) return;                                        // pinch zoom
    if (locked) { e.preventDefault(); return; }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;          // sideways gestures
    if (e.target.closest && e.target.closest("[data-native-scroll]")) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1;
    if (!wheeling) target = current = scrollY;
    tween = null;
    target = clamp(target + e.deltaY * unit, 0, max());
    wheeling = true;
  }, { passive: false });

  // keyboard, scrollbar, find-in-page: follow wherever the page went
  addEventListener("scroll", () => {
    if (!wheeling && !tween) target = current = scrollY;
  }, { passive: true });

  return {
    get animating() { return wheeling || !!tween; },
    tick(dt) {
      if (tween) {
        tween.t = Math.min(1, tween.t + dt / tween.dur);
        current = tween.from + (tween.to - tween.from) * easeInOut(tween.t);
        scrollTo(0, current);
        if (tween.t >= 1) { target = current; tween = null; }
        return;
      }
      if (!wheeling) return;
      current += (target - current) * (1 - Math.exp(-smoothing * dt));
      if (Math.abs(target - current) < 0.4) { current = target; wheeling = false; }
      scrollTo(0, current);
    },
    /** Glide to y (px); the duration grows with distance, within limits. */
    to(y, { duration } = {}) {
      const to = clamp(y, 0, max());
      const from = scrollY;
      const dist = Math.abs(to - from);
      if (dist < 1) return;
      wheeling = false;
      tween = { from, to, t: 0, dur: duration ?? clamp(0.6 + dist / 4000, 0.8, 1.8) };
    },
    lock(on) { locked = on; if (on) { wheeling = false; tween = null; } },
  };
}
