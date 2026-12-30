const CACHE = "vigi-refresh-2026-12-v3";
const FILES = ["./","./index.html","./app.js","./manifest.json","./icon.svg","./vigi-logo.png","./vigi-icon.png","./supabase-config.js"];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))));
self.addEventListener("fetch", event => { if (event.request.method !== "GET") return; event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request))); });
