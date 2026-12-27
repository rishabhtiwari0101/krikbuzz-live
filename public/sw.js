const key = "krikbuzz-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(key);
      const page = await fetch("/", { cache: "reload" });
      const html = await page.clone().text();
      await cache.addAll([
        "/manifest.webmanifest",
        "/mark.svg",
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
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin !== location.origin ||
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api")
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
