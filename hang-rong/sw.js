/* Service worker Ông Chủ Chợ Lớn — cache asset để chơi offline sau lần tải đầu. */
const CACHE = "hangrong-v6";
const CORE = [
  ".", "index.html", "manifest.webmanifest",
  "assets/img/key-art.webp", "assets/img/characters.webp", "assets/img/goods.webp",
  "assets/img/icon-192.png", "assets/img/icon-512.png",
  "assets/models/ong-chu-cho-lon-map.glb",
  "dist/main.js",
  "mapgame/home.html", "mapgame/shop.html", "mapgame/battle.html",
  "mapgame/common.js", "mapgame/common.css",
  "vendor/@galacean/engine/module.js",
  "vendor/@galacean/engine-core/module.js",
  "vendor/@galacean/engine-loader/module.js",
  "vendor/@galacean/engine-math/module.js",
  "vendor/@galacean/engine-rhi-webgl/module.js",
  "vendor/@galacean/editor-decorators/es/index.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(CORE.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.clientsClaim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(e.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
