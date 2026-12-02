import http from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { homePage, calendarPage, cardsPage, consumptionPage, subscriptionsPage } from "./lib/pages.js";
import { DATA_ROOT, resolveToday } from "./lib/data.js";

// localhost とプライベートネットワーク帯（Tailscale: 100.64.0.0/10・fd7a:115c:a1e0::/48）のみ許可する
export function trusted(addr = "") {
  const a = String(addr ?? "").replace(/^::ffff:/, "");
  if (a === "127.0.0.1" || a === "::1") return true;
  const m = a.match(/^100\.(\d+)\./);
  if (m && +m[1] >= 64 && +m[1] <= 127) return true;
  return a.toLowerCase().startsWith("fd7a:115c:a1e0:");
}

const assets = new Map([
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/icon-180.png", ["icon-180.png", "image/png"]],
  ["/icon-192.png", ["icon-192.png", "image/png"]],
  ["/icon-512.png", ["icon-512.png", "image/png"]],
  ["/favicon-32.png", ["favicon-32.png", "image/png"]],
  ["/manifest.json", ["manifest.json", "application/json; charset=utf-8"]],
  ["/splash-1206x2622.png", ["splash-1206x2622.png", "image/png"]],
  ["/splash-1179x2556.png", ["splash-1179x2556.png", "image/png"]],
  ["/splash-1320x2868.png", ["splash-1320x2868.png", "image/png"]],
]);

function html(res, status, body) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
  res.end(body);
}
function notFound(res) {
  html(res, 404, "<h1>ページが見つかりません</h1>");
}

export function createHandler({ dataRoot = DATA_ROOT, today: fixedToday = null } = {}) {
  return async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!trusted(req.socket.remoteAddress)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("アクセスが許可されていません");
    }
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      const today = fixedToday ?? resolveToday(dataRoot);

      if (req.method !== "GET") return notFound(res);

      // オフライン起動の仕組み。中身が変わったらすぐ届くように、キャッシュさせない
      if (path === "/sw.js") {
        const content = await readFile(new URL("./public/sw.js", import.meta.url));
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": "/" });
        return res.end(content);
      }

      if (assets.has(path)) {
        const [file, type] = assets.get(path);
        const content = await readFile(new URL(`./public/${file}`, import.meta.url));
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "private, max-age=300" });
        return res.end(content);
      }

      if (path === "/") return html(res, 200, homePage(dataRoot, today));
      if (path === "/calendar") return html(res, 200, calendarPage(dataRoot, today, { m: url.searchParams.get("m"), d: url.searchParams.get("d") }));
      if (path === "/cards") return html(res, 200, cardsPage(dataRoot, today));
      if (path === "/consumption") return html(res, 200, consumptionPage(dataRoot, today));
      if (path === "/subscriptions") return html(res, 200, subscriptionsPage(dataRoot, today));

      return notFound(res);
    } catch (error) {
      console.error(error);
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("データを取得できませんでした。時間をおいて再試行してください。");
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = Number(process.env.PORT ?? 3475);
  http.createServer(createHandler()).listen(PORT, () => console.log(`kakeibo listening on http://127.0.0.1:${PORT} (data: ${DATA_ROOT})`));
}
