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

  const cachePromise = caches.open(CACHE_NAME);
  const refreshPromise = cachePromise.then(cache =>
    fetch(SHELL_URL, { cache: "no-store" }).then(response => {
      if (response.ok) return cache.put(SHELL_URL, response.clone());
    })
  );

  event.waitUntil(refreshPromise.catch(() => undefined));
  event.respondWith(
    cachePromise
      .then(cache => cache.match(SHELL_URL))
      .then(cached => cached || fetch(SHELL_URL))
  );
});
