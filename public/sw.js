const CACHE_NAME = "yadak-nerkh-shell-v5";

function getScopeUrl(relativePath = "") {
  return new URL(relativePath, self.registration.scope).toString();
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const precacheAssets = [
        getScopeUrl("./"),
        getScopeUrl("./manifest.webmanifest"),
        getScopeUrl("./icons/icon-192.png"),
        getScopeUrl("./icons/icon-512.png"),
      ];
      return cache.addAll(precacheAssets).catch(() => {
        // Ignore partial precache errors
      });
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes("/api/")) {
    return;
  }

  if (request.mode === "navigate") {
    const shellUrl = getScopeUrl("./");
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cloned = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(shellUrl, cloned));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(shellUrl);
          return cached || Response.error();
        })
    );
    return;
  }

  if (
    url.pathname.includes("/_next/static/") ||
    url.pathname.includes("/icons/") ||
    url.pathname.endsWith(".png") ||
    url.pathname.endsWith(".woff2")
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const cloned = response.clone();
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(request, cloned));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
