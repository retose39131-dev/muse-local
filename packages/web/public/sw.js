/* Muse Local PWA service worker: offline shell cache and Web Push display. */

const SHELL_CACHE = "muse-shell-v2";
const RUNTIME_CACHE = "muse-runtime-v2";
const SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];

async function cacheShellAssets() {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch("/", { cache: "no-store" });
    if (response.ok) {
      const html = await response.clone().text();
      await cache.put("/", response.clone());
      await cache.put(
        "/index.html",
        new Response(html, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
        }),
      );
      const assets = new Set();
      const pattern = /(?:src|href)="(\/assets\/[^"]+)"/g;
      let match = pattern.exec(html);
      while (match) {
        if (match[1]) assets.add(match[1]);
        match = pattern.exec(html);
      }
      await Promise.all(
        [...assets].map(async (asset) => {
          try {
            const assetResponse = await fetch(asset, { cache: "no-store" });
            if (assetResponse.ok) await cache.put(asset, assetResponse);
          } catch {
            // Asset caching is best-effort; runtime fetch will fill gaps.
          }
        }),
      );
    }
  } catch {
    // Offline first install: the cache will be filled during runtime navigations.
  }
  await Promise.all(
    SHELL_URLS.map(async (url) => {
      if (await cache.match(url)) return;
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok) await cache.put(url, response);
      } catch {
        // Ignore individual shell asset failures.
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await cacheShellAssets();
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, RUNTIME_CACHE]);
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put("/", response.clone()).catch(() => undefined);
      cache.put("/index.html", response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached =
      (await cache.match(request)) ||
      (await cache.match("/index.html")) ||
      (await cache.match("/"));
    if (cached) return cached;
    throw new Error("Offline and no cached shell available");
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(RUNTIME_CACHE);
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    SHELL_URLS.includes(url.pathname) ||
    url.pathname.startsWith("/icon") ||
    url.pathname.endsWith(".png")
  ) {
    event.respondWith(cacheFirstAsset(request));
  }
});

function parsePushPayload(data) {
  if (!data) return {};
  try {
    if (typeof data.json === "function") {
      return data.json();
    }
    return JSON.parse(data.text());
  } catch {
    try {
      return { title: "Muse Local", body: data.text() };
    } catch {
      return {};
    }
  }
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? parsePushPayload(event.data) : {};
  } catch {
    payload = {};
  }
  const title = payload.title || "Muse Local";
  const body = payload.body || payload.message || "";
  const deepLink = payload.deepLink || payload.url || payload.click || "/";
  const options = {
    body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.event ? `${payload.event}:${payload.approvalId || payload.runId || ""}` : undefined,
    data: {
      deepLink,
      event: payload.event || "notification",
      threadId: payload.threadId || null,
      runId: payload.runId || null,
      approvalId: payload.approvalId || null,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const deepLink = (event.notification.data && event.notification.data.deepLink) || "/";
  event.waitUntil(
    (async () => {
      const targetUrl = new URL(deepLink, self.location.origin).href;
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          client.postMessage({ type: "muse.navigate", deepLink });
          try {
            await client.focus();
          } catch {
            // Focus may be rejected by the browser.
          }
          return;
        }
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
