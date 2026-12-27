const key = "krikbuzz-v4";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(key);
      const page = await fetch("/", { cache: "reload" });
      const html = await page.clone().text();
      await cache.addAll([
        "/manifest.webmanifest",
        "/mark.svg",
        "/icon-192.png",
        "/icon-512.png",
        ...Array.from(
          html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
          (m) => m[1],
        ),
      ]);
      await cache.put("/", page);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const old of await caches.keys())
        if (old.startsWith("krikbuzz-") && old !== key)
          await caches.delete(old);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin !== location.origin ||
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api") ||
    url.searchParams.has("code") ||
    url.searchParams.has("error")
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(key);
      try {
        const response = await fetch(event.request);
        if (
          response.ok &&
          (url.pathname === "/" || url.pathname.startsWith("/assets/"))
        )
          await cache.put(event.request, response.clone());
        return response;
      } catch {
        return (await cache.match(event.request)) || Response.error();
      }
    })(),
  );
});

self.addEventListener("push", (e) => {
  if (!e.data) return;
  const { title, body, seq } = e.data.json();
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: "wicket-" + seq,
      icon: "/mark.svg",
      data: { seq },
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const match = pages.find((p) => new URL(p.url).pathname === "/");
      if (match) return match.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
