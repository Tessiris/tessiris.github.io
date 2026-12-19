// Minimal PWA Service Worker for Android/Desktop Home-Screen Installability
// Never caches private messages or keys (zero-retention posture).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
