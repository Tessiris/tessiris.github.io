// TESSIRIS Dynamic Specular Lighting Engine (60fps GPU-friendly pointer spotlight)
// Tracks cursor position over interactive surfaces to drive CSS radial ridge & glass reflections.

const INTERACTIVE_SELECTOR = [
  ".rail-btn",
  ".chat-item",
  ".btn",
  ".icon-btn",
  ".icon-btn-sm",
  ".tab-btn",
  ".filter-pill",
  ".media-filter-btn",
  ".media-thumb-card",
  ".media-list-card",
  ".media-action-chip",
  ".media-quick-btn",
  ".attach-menu-item",
  ".info-card",
  ".room-dir-card",
  ".call-log-card",
  ".safety-cell",
  ".mini-pill-btn",
  ".cipher-pill",
  ".e2ee-chip",
  ".timer-select",
  ".send-btn",
  ".mood-bar",
  ".system-banner",
].join(",");

export function initDynamicLighting() {
  if (typeof window === "undefined") return;

  // Pause GPU ambient animations automatically when tab/window is backgrounded (saves battery & CPU)
  const syncVisibility = () => {
    document.body?.classList.toggle("tab-hidden", document.hidden);
  };
  document.addEventListener("visibilitychange", syncVisibility, { passive: true });
  syncVisibility();

  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  let rafPending = false;
  let lastEvent = null;

  const updateSpotlight = () => {
    rafPending = false;
    if (document.hidden) return;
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
      if (document.hidden) return;
      lastEvent = e;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateSpotlight);
      }
    },
    { passive: true }
  );
}
