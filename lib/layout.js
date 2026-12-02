import { e } from "./format.js";

const ICONS = {
  home: '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z"/>',
  calendar: '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M8 3.5v4M16 3.5v4M3.5 10.5h17"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2.2"/><path d="M3 10.3h18M7.2 15h3.4"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  wallet: '<path d="M17 3.5 20.5 7 17 10.5"/><path d="M4 11.5V10a3 3 0 0 1 3-3h13.5"/><path d="M7 20.5 3.5 17 7 13.5"/><path d="M20 12.5V14a3 3 0 0 1-3 3H3.5"/>',
};
// 選択中のタブは塗りつぶしの形にする（iPhoneの標準のタブバーと同じ）。穴はくり抜き（evenodd）で描く
const SOLID = {
  home: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 3.2 3.4 11.2V20a1.8 1.8 0 0 0 1.8 1.8h13.6a1.8 1.8 0 0 0 1.8-1.8v-8.8Zm-2.4 18.6v-5.7h4.8v5.7Z"/>',
  calendar: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.5 5h13A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5ZM3 9.7v1.5h18V9.7Z"/><path d="M8 3v3.6M16 3v3.6" stroke-width="2"/>',
  card: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.2 5.4h13.6A2.2 2.2 0 0 1 21 7.6v9.8a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 17.4V7.6a2.2 2.2 0 0 1 2.2-2.2ZM3 9.3v1.9h18V9.3Zm3.8 5v1.5h4.4v-1.5Z"/>',
  list: '<path d="M8.5 6h11.5M8.5 12h11.5M8.5 18h11.5" stroke-width="2.3"/><circle cx="4.3" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="4.3" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="4.3" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
  wallet: '<g stroke-width="2.3"><path d="M17 3.5 20.5 7 17 10.5"/><path d="M4 11.5V10a3 3 0 0 1 3-3h13.5"/><path d="M7 20.5 3.5 17 7 13.5"/><path d="M20 12.5V14a3 3 0 0 1-3 3H3.5"/></g>',
};
const svg = (cls, inner) => `<svg class="nav-icon ${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const icon = (name) => svg("nav-icon-line", ICONS[name]) + svg("nav-icon-solid", SOLID[name]);

export const TABS = [
  { href: "/", key: "home", icon: "home", label: "ホーム" },
  { href: "/calendar", key: "calendar", icon: "calendar", label: "カレンダー" },
  { href: "/cards", key: "cards", icon: "card", label: "カード利用" },
  { href: "/consumption", key: "consumption", icon: "list", label: "消費額" },
  { href: "/subscriptions", key: "wallet", icon: "wallet", label: "サブスク" },
];

// CSS・JSの更新をiPhoneのキャッシュに残さないための版番号（サーバー起動ごとに変わる）
export const V = Date.now().toString(36);

// 起動画面（ホーム画面から開いた時の最初の1枚）。端末の画面サイズごとに用意する
const SPLASH = [
  { w: 402, h: 874, r: 3, file: "splash-1206x2622.png" }, // iPhone 16 Pro
  { w: 393, h: 852, r: 3, file: "splash-1179x2556.png" }, // iPhone 15 Pro・16
  { w: 440, h: 956, r: 3, file: "splash-1320x2868.png" }, // iPhone 16 Pro Max
];
const splashLinks = SPLASH.map((s) => `<link rel="apple-touch-startup-image" media="(device-width: ${s.w}px) and (device-height: ${s.h}px) and (-webkit-device-pixel-ratio: ${s.r}) and (orientation: portrait)" href="/${s.file}">`).join("\n");

// アプリの枠（上のバー・下のタブ）は固定し、中身（view）だけを切り替える。
// JSが無くても普通のページとして動く（タブは通常のリンク）。
export function layout({ title, active, dateLabel = "", body, extraHead = "" }) {
  const tab = TABS.find((t) => t.key === active) ?? TABS[0];
  const nav = TABS.map((t) => `<a class="nav-item${t.key === active ? " is-active" : ""}" href="${t.href}" data-tab="${t.href}"${t.key === active ? ' aria-current="page"' : ""}>${icon(t.icon)}<span>${e(t.label)}</span></a>`).join("");
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<script>document.addEventListener("gesturestart",function(e){e.preventDefault()},{passive:false});document.addEventListener("dblclick",function(e){e.preventDefault()},{passive:false});document.documentElement.classList.add("js");if(navigator.standalone||matchMedia("(display-mode: standalone)").matches)document.documentElement.classList.add("standalone");</script>
<meta name="theme-color" content="#0a0f1c">
<title>${e(title)}・家計簿</title>
<link rel="stylesheet" href="/style.css?v=${V}">
<meta name="kakeibo-version" content="${V}">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="manifest" href="/manifest.json">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="家計簿">
<meta name="format-detection" content="telephone=no">
${splashLinks}
${extraHead}
</head>
<body>
<div class="ios-blur-fix" aria-hidden="true"></div>
<div class="app">
  <header class="topbar">
    <h1 class="topbar-title">${e(title)}</h1>
    <span class="topbar-date">${e(dateLabel)}</span>
  </header>
  <div class="views">
    <div class="view is-active" data-path="${tab.href}" data-title="${e(title)}" data-date="${e(dateLabel)}">
      <div class="ptr" aria-hidden="true"><span class="ptr-spin"></span></div>
      <main class="page">
<h2 class="large-title">${e(title)}</h2>
${body}
      </main>
    </div>
  </div>
  <span class="nav-scroll-edge" aria-hidden="true"></span>
  <nav class="bottomnav" aria-label="画面の切り替え"><span class="nav-material" aria-hidden="true"></span>${nav}</nav>
</div>
<div class="sheet-backdrop" hidden></div>
<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" hidden>
  <div class="sheet-grab" aria-hidden="true"></div>
  <header class="sheet-head"><h2 id="sheet-title" class="sheet-title"></h2><button type="button" class="sheet-close">閉じる</button></header>
  <div class="sheet-body"></div>
</section>
<p class="toast" role="status" hidden></p>
<script src="/app.js?v=${V}" defer></script>
</body>
</html>`;
}
