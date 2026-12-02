// 家計簿のオフライン起動。HTTPSで開いた時だけ動く（httpではブラウザが登録させない）。
// 金額の入ったページは、この端末の中（Cache Storage）にだけ保存する。外へは送らない。
// 通信できる時は必ず最新を取りに行き（ネット優先）、取れない時だけ前回の表示を出す。
const VERSION = "kakeibo-v1";
const STATIC = /\.(css|js|png|json)$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (ev) => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname === "/sw.js") return;

  if (STATIC.test(url.pathname)) {
    // CSS・JS・アイコン：版番号つきなので、手元にあればそれを使う
    ev.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // ページ：ネット優先（6秒で諦める）→ だめなら前回の表示
  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const res = await Promise.race([fetch(req), timeout(6000)]);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = (await cache.match(req)) ?? (await cache.match(req, { ignoreSearch: true })) ?? (await cache.match("/"));
      if (hit) return hit;
      return new Response("<p style='font-family:-apple-system;padding:24px;color:#93a0bd;background:#0a0f1c'>オフラインです。一度オンラインで開いたページだけ見られます。</p>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
  })());
});
