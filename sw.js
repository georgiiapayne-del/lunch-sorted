const CACHE_NAME = "lunch-sorted-shell-v1";
const SHELL_URL = "/index.html";

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(SHELL_URL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin || request.mode !== "navigate") {
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(SHELL_URL);

    const refresh = fetch(SHELL_URL, { cache: "no-store" })
      .then(response => {
        if (response.ok) cache.put(SHELL_URL, response.clone());
        return response;
      });

    event.waitUntil(refresh.then(() => undefined).catch(() => undefined));

    if (cached) return cached;
    return refresh;
  })());
});
