// scripts/export-static.js — GitHub Pages 配信用の静的デモ一式を dist-pages/ へ書き出す。
//
// ・必ず同梱の demo/ のみから描画する（環境変数 KAKEIBO_DATA_DIR は無視し、実データ混入を構造的に防ぐ）
// ・5ルート（/・/calendar・/cards・/consumption・/subscriptions）を静的 HTML として出力し、内部リンクとアセットを相対パス化する
// ・静的では成立しないサーバー依存の操作（カレンダーの ?m= 月送り）は無効化する
// ・Service Worker（sw.js）は GitHub Pages の同一オリジン・スコープ事故を避けるため含めない

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_ROOT, resolveToday } from "../lib/data.js";
import { homePage, calendarPage, cardsPage, consumptionPage, subscriptionsPage } from "../lib/pages.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "dist-pages");

const ROUTE_MAP = new Map([
  ["/", "./index.html"],
  ["/calendar", "./calendar.html"],
  ["/cards", "./cards.html"],
  ["/consumption", "./consumption.html"],
  ["/subscriptions", "./subscriptions.html"],
]);

const STATIC_ASSETS = [
  "style.css",
  "favicon-32.png",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "splash-1179x2556.png",
  "splash-1206x2622.png",
  "splash-1320x2868.png",
];

function replaceStrict(source, target, replacement, label) {
  if (!source.includes(target)) {
    throw new Error(`export-static: pattern not found (${label})`);
  }
  return source.replace(target, replacement);
}

function rewriteHtml(html) {
  let out = html;

  // カレンダーの日付セルはページ内アンカーへ丸めつつ data-day を維持（当月の日別明細切替はそのまま動作）
  out = out.replace(
    /href="\/calendar\?m=[^"&]*&d=(\d{4}-\d{2}-\d{2})"/g,
    'href="#day-$1"'
  );

  // カレンダーの月送り（?m= サーバー依存）は静的版では無効化する（スワイプ起動用の data-swipe も外す）
  out = out.replace(
    /<a class="cal-nav" href="\/calendar\?m=[^"]*"[^>]*>(‹|›)<\/a>/g,
    '<span class="cal-nav is-off" aria-hidden="true" title="静的デモでは当月のみ表示">$1</span>'
  );
  // 「今月」リンクが出た場合も静的カレンダー自身へ丸める
  out = out.replace(/href="\/calendar\?m=[^"]*"/g, 'href="./calendar.html"');

  // ルート・タブ属性を相対パスへ変換
  for (const [route, file] of ROUTE_MAP) {
    out = out.replaceAll(`data-path="${route}"`, `data-path="${file}"`);
    out = out.replaceAll(`data-tab="${route}"`, `data-tab="${file}"`);
    out = out.replaceAll(`href="${route}"`, `href="${file}"`);
  }

  // アセット参照を相対パスへ変換（GitHub Pages のサブパス配信に対応）
  out = out
    .replaceAll('href="/style.css', 'href="./style.css')
    .replaceAll('src="/app.js', 'src="./app.js')
    .replaceAll('href="/manifest.json"', 'href="./manifest.json"')
    .replaceAll('href="/icon-', 'href="./icon-')
    .replaceAll('href="/favicon-', 'href="./favicon-')
    .replaceAll('href="/splash-', 'href="./splash-');

  // 取りこぼしたルート相対リンクが無いことを検証
  const leaked = out.match(/(?:href|src)="\/(?!\/)[^"]*"/g);
  if (leaked) {
    throw new Error(`export-static: unrewritten root-relative links remain: ${leaked.join(", ")}`);
  }
  return out;
}

function buildStaticAppJs(src) {
  let out = src;

  // 1. 画面内リンク（3軸タイル等）を GitHub Pages サブパスでも SPA タブ切替できるよう相対パス解決へ変換
  out = replaceStrict(
    out,
    `    if (a.matches("[data-day]")) return; // カレンダーの日付は下で扱う
    if (!TABS.includes(url.pathname)) return;
    ev.preventDefault();
    if (url.pathname !== v.dataset.path && !url.search && morph(a, url.pathname)) return;
    if (url.pathname === v.dataset.path) load(v.dataset.path, url.pathname + url.search);
    else { show(url.pathname); if (url.search) load(url.pathname, url.pathname + url.search); }`,
    `    if (a.matches("[data-day]")) return; // カレンダーの日付は下で扱う
    const tabTarget = TABS.find((t) => new URL(t, location.href).pathname === url.pathname);
    if (!tabTarget) return;
    ev.preventDefault();
    if (tabTarget !== v.dataset.path && !url.search && morph(a, tabTarget)) return;
    if (tabTarget === v.dataset.path) load(v.dataset.path, tabTarget);
    else show(tabTarget);`,
    "views link tab resolution"
  );

  // 2. カレンダーの日付タップ時にルート絶対パス（/calendar?m=...）へ replaceState しない（リロード 404 防止）
  out = replaceStrict(
    out,
    `    v.dataset.url = \`/calendar?m=\${a.dataset.day.slice(0, 7)}&d=\${a.dataset.day}\`;
    try { history.replaceState(null, "", v.dataset.url); } catch { /* 古いブラウザ */ }`,
    `    v.dataset.url = v.dataset.path;`,
    "calendar date replaceState"
  );

  // 3. 前回タブの復元をサブパス（/agent-kakeibo-viewer/ または ./index.html）に対応
  out = replaceStrict(
    out,
    `    if (last && Date.now() - last.at < 30 * 60 * 1000 && location.pathname === "/" && !location.search && last.path !== "/" && TABS.includes(last.path)) {`,
    `    const isHome = /(?:\\/|\\/index\\.html)$/.test(location.pathname);
    if (last && Date.now() - last.at < 30 * 60 * 1000 && isHome && !location.search && last.path !== TABS[0] && TABS.includes(last.path)) {`,
    "restore last tab on subpath"
  );

  // 4. Service Worker（sw.js）登録を静的版から除去（GitHub Pages の同一オリジンスコープ事故防止）
  out = replaceStrict(
    out,
    `  // オフライン起動（HTTPSで開いた時だけ有効。ブラウザの決まりでhttpでは使えない）
  if ("serviceWorker" in navigator && window.isSecureContext && location.protocol === "https:") {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }`,
    `  // 静的デモ版では GitHub Pages 上のスコープ競合を避けるため Service Worker を登録しない`,
    "remove serviceWorker registration"
  );

  return out;
}

function buildStaticManifest(raw) {
  const m = JSON.parse(raw);
  m.start_url = "./";
  m.scope = "./";
  if (Array.isArray(m.icons)) {
    m.icons = m.icons.map((ic) => ({
      ...ic,
      src: String(ic.src ?? "").replace(/^\//, "./"),
    }));
  }
  return JSON.stringify(m, null, 2) + "\n";
}

function main() {
  const today = resolveToday(DEMO_ROOT);

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 5画面を demo/ データのみで描画して書き出す
  const pages = [
    ["index.html", homePage(DEMO_ROOT, today)],
    ["calendar.html", calendarPage(DEMO_ROOT, today, {})],
    ["cards.html", cardsPage(DEMO_ROOT, today)],
    ["consumption.html", consumptionPage(DEMO_ROOT, today)],
    ["subscriptions.html", subscriptionsPage(DEMO_ROOT, today)],
  ];
  for (const [filename, html] of pages) {
    fs.writeFileSync(path.join(OUT_DIR, filename), rewriteHtml(html), "utf-8");
  }

  // 静的調整版 app.js / manifest.json を書き出す
  const appJs = fs.readFileSync(path.join(PUBLIC_DIR, "app.js"), "utf-8");
  fs.writeFileSync(path.join(OUT_DIR, "app.js"), buildStaticAppJs(appJs), "utf-8");

  const manifest = fs.readFileSync(path.join(PUBLIC_DIR, "manifest.json"), "utf-8");
  fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), buildStaticManifest(manifest), "utf-8");

  // 必要な静的アセットのみコピー（sw.js は除外）
  for (const file of STATIC_ASSETS) {
    fs.copyFileSync(path.join(PUBLIC_DIR, file), path.join(OUT_DIR, file));
  }

  // GitHub Pages で Jekyll 処理を無効化
  fs.writeFileSync(path.join(OUT_DIR, ".nojekyll"), "", "utf-8");

  console.log(`Exported static demo (${pages.length} pages + ${STATIC_ASSETS.length + 2} assets) to: ${OUT_DIR}`);
}

main();
