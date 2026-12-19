// TESSIRIS Dynamic Specular Lighting Engine (60fps GPU-friendly pointer spotlight)
// Tracks cursor position over interactive surfaces to drive CSS radial ridge & glass reflections.

const INTERACTIVE_SELECTOR = [
  ".rail-btn",
  ".chat-item",
  ".btn",
  ".icon-btn",
  ".info-card",
  ".room-dir-card",
  ".call-log-card",
  ".safety-cell",
  ".mini-pill-btn",
  ".send-btn",
  ".mood-bar",
  ".system-banner",
].join(",");

export function initDynamicLighting() {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  let rafPending = false;
  let lastEvent = null;

  const updateSpotlight = () => {
    rafPending = false;
    const e = lastEvent;
    if (!e) return;
    const target = e.target?.closest?.(INTERACTIVE_SELECTOR);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    target.style.setProperty("--mx", `${x.toFixed(1)}px`);
    target.style.setProperty("--my", `${y.toFixed(1)}px`);
  };

  document.addEventListener(
    "pointermove",
    (e) => {
      lastEvent = e;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateSpotlight);
      }
    },
    { passive: true }
  );
}
