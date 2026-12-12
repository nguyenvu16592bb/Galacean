/* Service worker Ông Chủ Chợ Lớn — cache asset để chơi offline sau lần tải đầu. */
const CACHE = "hangrong-v13"; // + street/inventory/guild/qinggong/vfx
const CORE = [
  ".", "index.html", "manifest.webmanifest",
  "assets/img/key-art.webp", "assets/img/characters.webp", "assets/img/goods.webp",
  "assets/img/icon-192.png", "assets/img/icon-512.png",
  "assets/models/ong-chu-cho-lon-map.glb",
  "dist/main.js", "dist/data/titles.js", "dist/data/levels.js", "dist/data/bosses.js", "dist/world/aura.js",
  "mapgame/home.html", "mapgame/shop.html", "mapgame/battle.html",
  "mapgame/boss.html", "mapgame/boss-battle.html", "mapgame/pvp.html",
  "mapgame/pvp-battle.html", "mapgame/vehicles.html", "mapgame/house.html",
  "mapgame/save.html", "mapgame/save-core.js", "mapgame/combo-engine.js",
  "mapgame/common.js", "mapgame/common.css", "mapgame/interact-core.js",
  "mapgame/inventory.html", "mapgame/inventory-core.js", "mapgame/inventory-catalog.js",
  "mapgame/guild.html", "mapgame/guild-core.js",
  "mapgame/model-preview.html", "mapgame/model-viewer-core.js",
  "dist/world/street-fight.js", "dist/world/qinggong.js",
  "dist/world/vfx.js", "dist/world/vfx-config.js", "dist/world/guild-flag.js",
  "dist/world/model-catalog.js", "dist/world/model-builder.js",
  "dist/world/pet-catalog.js", "dist/world/pet-builder.js", "dist/world/street-props.js",
  "mapgame/district.js", "mapgame/district-data.js",
  "mapgame/pho-co.html", "mapgame/cho-ben-thanh.html", "mapgame/ben-song.html",
  "mapgame/pho-am-thuc.html", "mapgame/khu-chung-cu.html", "mapgame/lang-que.html",
  "mapgame/pho-di-bo.html", "mapgame/khu-cong-nhan.html", "mapgame/san-ga.html",
  "mapgame/bien-du-lich.html",
  "assets/models/hangrongnhanvatchinhnam_anim.glb",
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

// Client cũ tự cập nhật: trang đã lưu tiến trình rồi gửi SKIP_WAITING,
// SW mới kích hoạt ngay, cache cũ bị xóa ở activate, trang tự tải lại.
self.addEventListener("message", (e) => {
  if (e.data?.type === "SKIP_WAITING") void self.skipWaiting();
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
  // Code (HTML/JS/CSS): NETWORK-FIRST để không kẹt client cũ (client cũ có
  // thể không thấy người chơi mới); mất mạng mới dùng cache.
  // Asset nặng (ảnh/model/vendor): cache-first + cập nhật nền.
  const isCode = /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith("/");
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
      return isCode ? network.then((res) => res || cached) : (cached || network);
    })
  );
});
