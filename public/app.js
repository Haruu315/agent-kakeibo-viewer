// 家計簿：アプリの枠（上のバー・下のタブ）は固定し、中身だけを切り替える。
// JSが無ければ、すべて普通のリンクとして動く（サーバーが毎回ページを返す）。
(() => {
  const views = document.querySelector(".views");
  if (!views) return;
  const nav = document.querySelector(".bottomnav");
  const titleEl = document.querySelector(".topbar-title");
  const dateEl = document.querySelector(".topbar-date");
  const toastEl = document.querySelector(".toast");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TABS = [...nav.querySelectorAll("[data-tab]")].map((a) => a.dataset.tab);
  const byPath = new Map();
  const loadedAt = new Map();
  for (const v of views.querySelectorAll(".view")) { byPath.set(v.dataset.path, v); loadedAt.set(v.dataset.path, Date.now()); }
  const active = () => views.querySelector(".view.is-active");
  let ignoreScrollUntil = 0;

  // iPhoneで :active（押した瞬間の縮み）を効かせるため
  document.addEventListener("touchstart", () => {}, { passive: true });

  // ===== 振動（iOS 18以降のSafariは、スイッチ型のチェックボックスを押すと軽く振動する。それ以外の端末は何もしない）=====
  const hapticLabel = (() => {
    const l = document.createElement("label");
    l.className = "haptic";
    l.setAttribute("aria-hidden", "true");
    l.innerHTML = '<input type="checkbox" switch tabindex="-1">';
    document.body.append(l);
    return l;
  })();
  function haptic() {
    try {
      if (navigator.vibrate) { navigator.vibrate(8); return; }
      const focused = document.activeElement;
      hapticLabel.click();
      // WebKit でスイッチに移ったフォーカスを、操作していた場所へ戻す。
      if (hapticLabel.contains(document.activeElement)) {
        document.activeElement.blur();
        focused?.focus?.({ preventScroll: true });
      }
    } catch { /* 振動を使えない環境 */ }
  }

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(() => toastEl.classList.add("is-on"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.classList.remove("is-on"); setTimeout(() => { toastEl.hidden = true; }, 250); }, 1800);
  }

  // ===== 中身の取得（古い中身は新しいのが届くまで消さない＝画面を白くしない）=====
  const SKELETON = `<div class="skeleton"><span class="sk sk-hero"></span><span class="sk"></span><span class="sk"></span><span class="sk sk-short"></span></div>`;
  async function fetchPage(url) {
    const res = await fetch(url, { headers: { "X-Requested-With": "kakeibo" }, cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const v = doc.querySelector(".view");
    return { html: doc.querySelector(".page")?.innerHTML ?? "", title: v?.dataset.title ?? "", date: v?.dataset.date ?? "" };
  }
  async function load(path, url = path, { animate = false } = {}) {
    const v = byPath.get(path);
    v.classList.add("is-loading");
    try {
      const p = await fetchPage(url);
      const before = [...v.querySelectorAll(".hero-amt")].map((el) => parseYen(el.textContent));
      v.querySelector(".page").innerHTML = p.html;
      // 更新で金額が変わったら、前の数字から滑らかに切り替える
      v.querySelectorAll(".hero-amt").forEach((el, i) => {
        const to = parseYen(el.textContent);
        if (!animate && before[i] != null && to != null && before[i] !== to) rollNumber(el, before[i], to);
      });
      if (v.dataset.slide) { v.querySelector(".cal-grid")?.classList.add(`slide-in-${v.dataset.slide}`); delete v.dataset.slide; }
      v.dataset.title = p.title;
      v.dataset.date = p.date;
      v.dataset.url = url;
      loadedAt.set(path, Date.now());
      if (v === active()) syncChrome(v);
      if (animate) countUp(v);
      return true;
    } catch {
      if (!v.querySelector(".page").textContent.trim()) v.querySelector(".page").innerHTML = `<section class="panel"><p class="muted">読み込めませんでした。下に引っ張ると再読み込みします。</p></section>`;
      return false;
    } finally {
      v.classList.remove("is-loading");
    }
  }
  function makeView(path) {
    const v = document.createElement("div");
    v.className = "view";
    v.dataset.path = path;
    v.innerHTML = `<div class="ptr" aria-hidden="true"><span class="ptr-spin"></span></div><main class="page">${SKELETON}</main>`;
    views.append(v);
    byPath.set(path, v);
    return v;
  }

  // ===== タブ切り替え（各タブの中身とスクロール位置はそのまま残す）=====
  function syncChrome(v) {
    titleEl.textContent = v.dataset.title || "";
    dateEl.textContent = v.dataset.date || "";
    document.title = `${v.dataset.title}・家計簿`;
    selectTab(v.dataset.path);
    try { history.replaceState(null, "", v.dataset.url || v.dataset.path); } catch { /* 古いブラウザ */ }
  }
  function show(path, { tap = false } = {}) {
    let v = byPath.get(path);
    const fresh = !v;
    if (fresh) v = makeView(path);
    if (v === active()) return v;
    // ページ全体のスクロール位置をタブごとに覚えて、戻った時に戻す
    const prev = active();
    if (prev) { prev.dataset.y = String(scrollY); prev.classList.remove("is-active"); }
    setNavMinimized(false);
    ignoreScrollUntil = performance.now() + 400; // 位置を戻すスクロールは「下へスクロールした」に数えない
    v.classList.add("is-active");
    scrollTo(0, Number(v.dataset.y ?? 0));
    selectTab(path, tap);
    if (v.dataset.title) syncChrome(v);
    if (fresh) load(path, path, { animate: true });
    remember();
    return v;
  }

  // 押した数字が、次の画面の同じ数字へ形を変えながら移る（View Transitions）。使えない端末は普通に切り替える
  function morph(link, path) {
    const src = link.querySelector(".axis-tile-amt");
    const dest = byPath.get(path);
    const target = dest?.dataset.title ? dest.querySelector(".hero-amt, .row-amt") : null;
    if (!src || !target || reduced || !document.startViewTransition) return false;
    src.style.viewTransitionName = "kakeibo-morph";
    const vt = document.startViewTransition(() => {
      src.style.viewTransitionName = "";
      show(path);
      target.style.viewTransitionName = "kakeibo-morph";
    });
    vt.finished.finally(() => { target.style.viewTransitionName = ""; });
    return true;
  }

  nav.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-tab]");
    if (!a || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
    ev.preventDefault();
    const v = byPath.get(a.dataset.tab);
    if (v && v === active()) {
      selectTab(a.dataset.tab, true);
      scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      return;
    }
    haptic();
    show(a.dataset.tab, { tap: true });
  });

  // 中身の中のリンク：同じタブ内（カレンダーの月送りなど）はその場で入れ替え、別のタブはタブ切り替え
  views.addEventListener("click", (ev) => {
    const a = ev.target.closest("a[href]");
    if (!a || ev.defaultPrevented) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    const v = a.closest(".view");
    if (url.hash && url.pathname === location.pathname) {
      const t = v.querySelector(url.hash);
      if (t) { ev.preventDefault(); t.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" }); }
      return;
    }
    if (a.matches("[data-day]")) return; // カレンダーの日付は下で扱う
    if (!TABS.includes(url.pathname)) return;
    ev.preventDefault();
    if (url.pathname !== v.dataset.path && !url.search && morph(a, url.pathname)) return;
    if (url.pathname === v.dataset.path) load(v.dataset.path, url.pathname + url.search);
    else { show(url.pathname); if (url.search) load(url.pathname, url.pathname + url.search); }
  });

  // ===== カレンダー：日付を押すと下の明細を切り替える／左右スワイプで月を送る =====
  views.addEventListener("click", (ev) => {
    const a = ev.target.closest("a[data-day]");
    if (!a) return;
    const root = a.closest("[data-cal]");
    const detail = root?.querySelector(`[data-day-detail="${a.dataset.day}"]`);
    if (!detail) return;
    ev.preventDefault();
    root.querySelectorAll(".cal-cell.is-sel").forEach((c) => c.classList.remove("is-sel"));
    a.classList.add("is-sel");
    root.querySelectorAll("[data-day-detail]").forEach((d) => { d.hidden = d !== detail; });
    const v = a.closest(".view");
    v.dataset.url = `/calendar?m=${a.dataset.day.slice(0, 7)}&d=${a.dataset.day}`;
    try { history.replaceState(null, "", v.dataset.url); } catch { /* 古いブラウザ */ }
  });
  // 指に合わせて月が横に動く。最初の8pxで縦か横かを決め、縦ならページのスクロールに任せる。
  // 端の月ではラバーバンド（引くほど重くなる）。速く払えば短い距離でも月が変わる
  const rubber = (d, w) => Math.sign(d) * (1 - 1 / ((Math.abs(d) * 0.55) / w + 1)) * w;
  let sw = null;
  views.addEventListener("touchstart", (ev) => {
    const grid = ev.target.closest(".cal-grid");
    if (!grid || ev.touches.length !== 1) { sw = null; return; }
    const root = grid.closest("[data-cal]");
    const t = ev.touches[0], now = performance.now();
    sw = {
      x: t.clientX, y: t.clientY, grid, root, axis: null, dx: 0, lastX: t.clientX, lastT: now, vx: 0, w: grid.offsetWidth || 320,
      prev: root.querySelector('[data-swipe="prev"]'), next: root.querySelector('[data-swipe="next"]'),
    };
  }, { passive: true });
  views.addEventListener("touchmove", (ev) => {
    if (!sw) return;
    const t = ev.touches[0];
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      sw.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (sw.axis === "y") { sw = null; return; }
      sw.grid.classList.remove("slide-in-left", "slide-in-right");
      sw.grid.style.transition = "none";
    }
    ev.preventDefault();
    const now = performance.now();
    sw.vx = (t.clientX - sw.lastX) / Math.max(1, now - sw.lastT);
    sw.lastX = t.clientX; sw.lastT = now;
    sw.dx = dx;
    const blocked = (dx > 0 && !sw.prev) || (dx < 0 && !sw.next);
    const shown = blocked ? rubber(dx, sw.w) : dx;
    sw.grid.style.transform = `translateX(${shown}px)`;
    sw.grid.style.opacity = String(1 - Math.min(0.45, Math.abs(shown) / (sw.w * 1.4)));
  }, { passive: false });
  const endSwipe = (cancel) => {
    if (!sw) return;
    const { grid, root, dx, vx, w, axis } = sw;
    sw = null;
    if (axis !== "x") return;
    const link = dx < 0 ? root.querySelector('[data-swipe="next"]') : root.querySelector('[data-swipe="prev"]');
    const flick = Math.abs(vx) > 0.45 && Math.sign(vx) === Math.sign(dx) && Math.abs(dx) > 20;
    if (!cancel && link && (Math.abs(dx) > w * 0.28 || flick)) {
      haptic();
      grid.style.transition = "transform .16s ease-out, opacity .16s ease-out";
      grid.style.transform = `translateX(${dx < 0 ? -w * 0.5 : w * 0.5}px)`;
      grid.style.opacity = "0";
      root.closest(".view").dataset.slide = dx < 0 ? "left" : "right";
      link.click();
    } else {
      grid.style.transition = "transform .5s var(--spring), opacity .3s";
      grid.style.transform = "";
      grid.style.opacity = "";
    }
  };
  views.addEventListener("touchend", () => endSwipe(false), { passive: true });
  views.addEventListener("touchcancel", () => endSwipe(true), { passive: true });

  // ===== 下から出るシート（「計算の前提」など、読むだけの長い情報）。下にスワイプで閉じる =====
  const sheet = document.querySelector(".sheet");
  const backdrop = document.querySelector(".sheet-backdrop");
  const sheetBody = sheet.querySelector(".sheet-body");
  const sheetClose = sheet.querySelector(".sheet-close");
  const app = views.closest(".app");
  let sheetTimer = 0;
  let sheetOpener = null;
  function openSheet(title, nodes, opener) {
    clearTimeout(sheetTimer);
    sheetOpener = opener;
    sheet.querySelector(".sheet-title").textContent = title;
    sheetBody.replaceChildren(...nodes);
    sheetBody.scrollTop = 0;
    const wasHidden = sheet.hidden;
    sheet.hidden = false;
    backdrop.hidden = false;
    sheet.style.transform = "";
    if (wasHidden) sheet.getBoundingClientRect(); // 入場前の位置を確定させてから動かす
    sheet.classList.add("is-open");
    backdrop.classList.add("is-open");
    app.inert = true;
    sheetClose.focus({ preventScroll: true });
    haptic();
  }
  function closeSheet() {
    if (!sheet.classList.contains("is-open")) return;
    sheet.classList.remove("is-open");
    backdrop.classList.remove("is-open");
    sheet.style.transform = "";
    clearTimeout(sheetTimer);
    const hide = () => {
      sheet.hidden = true;
      backdrop.hidden = true;
      app.inert = false;
      sheetOpener?.focus({ preventScroll: true });
      sheetOpener = null;
    };
    if (reduced) hide();
    else sheetTimer = setTimeout(hide, 400);
  }
  function showDetailSheet(summary, opener = summary) {
    const title = summary.querySelector(".section-title")?.firstChild?.textContent?.trim() || summary.textContent.trim();
    const nodes = [...summary.parentElement.children].filter((c) => c !== summary).map((c) => c.cloneNode(true));
    openSheet(title, nodes, opener);
  }
  views.addEventListener("click", (ev) => {
    const summary = ev.target.closest("details[data-sheet] > summary");
    if (!summary) return;
    ev.preventDefault();
    showDetailSheet(summary);
  });
  backdrop.addEventListener("click", closeSheet);
  backdrop.addEventListener("wheel", (ev) => ev.preventDefault(), { passive: false });
  sheetClose.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !sheet.hidden) closeSheet(); });
  let drag = null;
  sheet.addEventListener("touchstart", (ev) => {
    const onBody = sheetBody.contains(ev.target);
    if (onBody && sheetBody.scrollTop > 0) return;
    drag = { y: ev.touches[0].clientY, dy: 0, onBody, lastY: ev.touches[0].clientY, lastT: performance.now(), vy: 0 };
  }, { passive: true });
  sheet.addEventListener("touchmove", (ev) => {
    if (!drag) return;
    const y = ev.touches[0].clientY, now = performance.now();
    const raw = y - drag.y;
    if (drag.onBody && raw <= 0) { drag = null; return; }
    drag.vy = (y - drag.lastY) / Math.max(1, now - drag.lastT);
    drag.lastY = y; drag.lastT = now;
    drag.dy = raw;
    if (reduced) return;
    // 下へは指のまま、上へはラバーバンド（引くほど重くなる）
    const shown = raw >= 0 ? raw : -(1 - 1 / ((-raw * 0.55) / 240 + 1)) * 240 * 0.35;
    sheet.style.transition = "none";
    sheet.style.transform = `translateY(${shown}px)`;
  }, { passive: true });
  sheet.addEventListener("touchend", () => {
    if (!drag) return;
    sheet.style.transition = "";
    // 離した瞬間の速さで決める（ゆっくり大きく引いても、短く速く払っても閉じる）
    if (drag.dy > 140 || (drag.vy > 0.5 && drag.dy > 24)) closeSheet(); else sheet.style.transform = "";
    drag = null;
  });

  sheet.addEventListener("touchcancel", () => {
    if (!drag) return;
    drag = null;
    sheet.style.transition = "";
    sheet.style.transform = "";
  });

  // 「これからの最低残高」などから、同じ画面のシート（残高の推移）を開く
  views.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-open-sheet]");
    if (!a) return;
    const s = a.closest(".view")?.querySelector(`details[data-key="${a.dataset.openSheet}"] > summary`);
    if (!s) return;
    ev.preventDefault();
    ev.stopPropagation();
    showDetailSheet(s, a);
  }, true);

  // ===== 引っ張って更新（ブラウザの再読み込みではなく、中身だけ取り直す）=====
  let pull = null;
  let refreshing = false;
  views.addEventListener("touchstart", (ev) => {
    const v = active();
    if (refreshing || scrollY > 0 || ev.target.closest(".cal-grid")) { pull = null; return; }
    pull = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, dy: 0, v, axis: null };
  }, { passive: true });
  views.addEventListener("touchmove", (ev) => {
    if (!pull) return;
    const dy = ev.touches[0].clientY - pull.y, dx = ev.touches[0].clientX - pull.x;
    if (!pull.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      pull.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
      if (pull.axis === "x") { pull = null; return; } // 横の動きは引っ張り更新にしない
    }
    if (dy <= 0 || scrollY > 0) { pull.dy = 0; pull.v.style.setProperty("--pull", "0px"); return; }
    pull.dy = 100 * (1 - Math.exp(-dy / 200)); // 引くほど重くなる
    pull.v.classList.add("is-pulling");
    pull.v.style.setProperty("--pull", `${pull.dy}px`);
    pull.v.classList.toggle("is-armed", pull.dy > 58);
  }, { passive: true });
  views.addEventListener("touchend", async () => {
    if (!pull) return;
    const { v, dy } = pull;
    pull = null;
    v.classList.remove("is-pulling", "is-armed");
    if (dy <= 58) { v.style.setProperty("--pull", "0px"); return; }
    haptic();
    v.classList.add("is-refreshing");
    v.style.setProperty("--pull", "44px");
    const ok = await refreshAll();
    v.classList.remove("is-refreshing");
    v.style.setProperty("--pull", "0px");
    toast(ok ? "最新にしました" : "更新できませんでした");
  });
  async function refreshAll() {
    if (refreshing) return false;
    refreshing = true;
    try {
      const cur = active();
      const first = await load(cur.dataset.path, cur.dataset.url || cur.dataset.path);
      await Promise.all([...byPath.values()].filter((v) => v !== cur).map((v) => load(v.dataset.path, v.dataset.url || v.dataset.path)));
      return first;
    } finally { refreshing = false; }
  }
  // アプリに戻ってきた時、5分以上たっていれば黙って取り直す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const cur = active();
    if (Date.now() - (loadedAt.get(cur.dataset.path) ?? 0) > 5 * 60 * 1000) refreshAll();
  });


  // ===== 下のタブ（AppleのLiquid Glassのタブバーにならう）=====
  const html = document.documentElement;
  const navItems = [...nav.querySelectorAll("[data-tab]")];
  const motion = document.createElement("span");
  motion.className = "nav-motion";
  motion.setAttribute("aria-hidden", "true");
  motion.innerHTML = '<span class="nav-pill"></span><span class="nav-lens"><span class="lens-glint"></span></span>';
  nav.querySelector(".nav-material").after(motion);
  const pill = motion.firstElementChild;
  const lensEl = motion.lastElementChild;
  const glint = lensEl.firstElementChild;
  const EDGE = 0.24, DT = 1 / 120;

  let geometry;
  function measure() {
    const item = navItems[0];
    const slot = item.getBoundingClientRect().width;
    const step = navItems[1].offsetLeft - item.offsetLeft;
    const height = nav.clientHeight;
    const restHeight = height - 8;
    geometry = { count: navItems.length, slot, step, x0: item.offsetLeft + slot / 2 };
    const compactCenter = parseFloat(getComputedStyle(nav).getPropertyValue("--nav-compact")) / 2;
    for (const tab of navItems) {
      tab.style.setProperty("--compact-x", (compactCenter - tab.offsetLeft - slot / 2) + "px");
    }
    motion.style.setProperty("--lens-width", slot + "px");
    motion.style.setProperty("--lens-height", restHeight + "px");
    buildRefraction(Math.round(slot), restHeight);
  }

  // SVG の背面屈折が使える環境では、縁にだけ背景を曲げる。WebKit ではぼかしと反射を使う。
  function buildRefraction(width, height) {
    const chromium = navigator.userAgentData?.brands.some(({ brand }) => brand === "Chromium");
    if (reduced || !chromium || !CSS.supports("backdrop-filter", 'url("#kakeibo-refraction")') || width < 1) return;
    const old = document.getElementById("kakeibo-refraction-map");
    if (old?.dataset.size === width + "x" + height) return;
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(width, height);
    const radius = height / 2;
    const centerOffset = Math.max(0, width / 2 - radius);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x + 0.5 - width / 2, py = y + 0.5 - radius;
        const dx = Math.sign(px) * Math.max(0, Math.abs(px) - centerOffset);
        const distance = Math.hypot(dx, py);
        const strength = Math.exp(-(((radius - distance - 2) / 4.5) ** 2)) * 89 / (distance || 1);
        const i = 4 * (y * width + x);
        image.data[i] = 128 + dx * strength;
        image.data[i + 1] = 128 + py * strength;
        image.data[i + 2] = 128;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "kakeibo-refraction-map";
    svg.dataset.size = width + "x" + height;
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "absolute";
    svg.innerHTML = '<filter id="kakeibo-refraction" color-interpolation-filters="sRGB">'
      + '<feImage href="' + canvas.toDataURL() + '" preserveAspectRatio="none" result="map"/>'
      + '<feDisplacementMap in="SourceGraphic" in2="map" scale="13" xChannelSelector="R" yChannelSelector="G"/>'
      + '</filter>';
    if (old) old.replaceWith(svg);
    else document.body.append(svg);
    lensEl.classList.add("has-refraction");
  }


  // 一つの状態からカプセルとレンズを描く。指を離す時と連打で行き先が変わる時も、描画中の状態を引き継ぐ。
  function pose({ x, vx, lift, stretch }) {
    const { count, slot, step, x0 } = geometry;
    const position = clamp(x, -EDGE, count - 1 + EDGE);
    const scaleX = 1 + 0.19 * lift + 0.14 * stretch;
    const scaleY = 1 + 0.30 * lift - 0.07 * stretch;
    const translate = "translate3d(" + (x0 + position * step - slot / 2).toFixed(3) + "px, 0, 0)";
    return {
      pill: translate + " scale(" + (1 + 0.07 * lift + 0.06 * stretch).toFixed(5) + ", " + (1 + 0.12 * lift).toFixed(5) + ")",
      lens: translate + " scale(" + scaleX.toFixed(5) + ", " + scaleY.toFixed(5) + ")",
      glint: "translateX(" + (-Math.tanh(vx / 8) * 15).toFixed(2) + "%)",
      opacity: Math.min(1, lift * 1.23),
    };
  }
  function applyPose(frame) {
    pill.style.transform = frame.pill;
    pill.style.opacity = 1 - frame.opacity;
    lensEl.style.transform = frame.lens;
    lensEl.style.opacity = frame.opacity;
    glint.style.transform = frame.glint;
  }


  const rest = (x) => ({ x, vx: 0, lift: 0, vl: 0, stretch: 0 });
  let selected = Math.max(0, navItems.findIndex((item) => item.classList.contains("is-active")));
  let state = rest(selected);
  let plan = null;
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const keys = ["x", "vx", "lift", "vl", "stretch"];
  function stateNow() {
    if (!plan) return state;
    // currentTime は実際に描画中のアニメーションと同じ時計。隣り合う計算点の間も補間する。
    const frame = clamp((plan.animations[0].currentTime ?? 0) * 0.001 / DT, 0, plan.frames.length - 1);
    const i = Math.floor(frame);
    const a = plan.frames[i], b = plan.frames[i + 1] ?? a;
    return Object.fromEntries(keys.map((key) => [key, a[key] + (b[key] - a[key]) * (frame - i)]));
  }
  function stopPlan() {
    if (!plan) return;
    state = stateNow();
    applyPose(pose(state));
    plan.animations.forEach((animation) => animation.cancel());
    plan = null;
  }

  function settle(target, { tap = false } = {}) {
    stopPlan();
    if (reduced || !pill.animate) {
      state = rest(target);
      applyPose(pose(state));
      return;
    }
    const current = { ...state };
    if (tap) current.vl = Math.max(current.vl, target === current.x ? 5 : 7);
    const frames = [{ ...current }];
    // 1/120 秒おきに位置、形、速度を計算し、transform と opacity をまとめて再生する。
    for (let i = 0; i < 120; i++) {
      current.vx += (420 * (target - current.x) - 37 * current.vx) * DT;
      current.x += current.vx * DT;
      current.vl += (-305 * current.lift - 33 * current.vl) * DT;
      current.lift = Math.max(0, current.lift + current.vl * DT);
      if (current.lift === 0 && current.vl < 0) current.vl = 0;
      const stretch = Math.min(1, Math.abs(current.vx) / 22) * (0.28 + current.lift * 0.72);
      current.stretch += (stretch - current.stretch) * 0.19;
      frames.push({ ...current });
      if (Math.abs(current.x - target) < 0.004 && Math.abs(current.vx) < 0.07
          && current.lift < 0.006 && Math.abs(current.vl) < 0.07 && current.stretch < 0.008) break;
    }
    const end = rest(target);
    frames.push(end);
    const poses = frames.map(pose);
    const options = { duration: (frames.length - 1) * DT * 1000, fill: "forwards" };
    const animations = [
      pill.animate(poses.map(({ pill: transform, opacity }) => ({ transform, opacity: 1 - opacity })), options),
      lensEl.animate(poses.map(({ lens: transform, opacity }) => ({ transform, opacity })), options),
      glint.animate(poses.map(({ glint: transform }) => ({ transform })), options),
    ];
    const pending = { frames, animations };
    plan = pending;
    animations[0].finished.then(() => {
      if (plan !== pending) return;
      state = end;
      applyPose(pose(state));
      animations.forEach((animation) => animation.cancel());
      plan = null;
    }).catch(() => {});
  }

  function selectTab(path, tap = false) {
    const index = navItems.findIndex((item) => item.dataset.tab === path);
    if (index === -1) return;
    const changed = index !== selected;
    selected = index;
    navItems.forEach((item, i) => {
      item.classList.toggle("is-active", i === index);
      if (i === index) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
    if (changed || tap) settle(index, { tap });
  }

  measure();
  applyPose(pose(state));
  function resizeLens() {
    if (gesture) finishGesture(null, true);
    stopPlan();
    measure();
    state = rest(selected);
    applyPose(pose(state));
  }
  addEventListener("resize", resizeLens);

  // 指の位置は直接反映し、つかんだ時の位置差だけを滑らかに解消する。
  let gesture = null;
  let dragFrame = 0;
  let swallowClick = false;
  function fingerPosition(clientX, g) {
    const x = (clientX - g.left - geometry.x0) / geometry.step;
    const last = geometry.count - 1;
    if (x < 0) return -EDGE * (1 - Math.exp(x / EDGE));
    if (x > last) return last + EDGE * (1 - Math.exp((last - x) / EDGE));
    return x;
  }
  const nearest = (x) => clamp(Math.round(x), 0, geometry.count - 1);
  function setHover(index) {
    navItems.forEach((item, i) => item.classList.toggle("is-hover", i === index));
  }
  function drawDrag(now) {
    const g = gesture;
    if (!g?.engaged) return;
    const elapsed = Math.max(0, now - g.engagedAt);
    const dt = clamp((now - g.drawnAt) / 1000, 0.001, 0.04);
    g.drawnAt = now;
    const catchUp = Math.exp(-elapsed / 36);
    const oldX = state.x;
    state.x = g.finger + g.offset * catchUp;
    state.vx += ((state.x - oldX) / dt - state.vx) * (1 - Math.exp(-dt / 0.034));
    const oldLift = state.lift;
    state.lift = 1 - (1 - g.lift) * Math.exp(-elapsed / 58);
    state.vl = (state.lift - oldLift) / dt;
    const stretch = Math.min(1, Math.abs(state.vx) / 14);
    state.stretch += (stretch - state.stretch) * (1 - Math.exp(-dt / 0.048));
    if (!reduced) applyPose(pose(state));
    const next = nearest(state.x);
    if (next !== g.hover && Math.abs(state.x - g.hover) > 0.56) {
      setHover(next);
      g.hover = next;
      haptic();
    }
    dragFrame = requestAnimationFrame(drawDrag);
  }
  function grab(g) {
    if (gesture !== g || g.engaged) return;
    stopPlan();
    g.engaged = true;
    g.engagedAt = g.drawnAt = performance.now();
    g.offset = state.x - g.finger;
    g.lift = state.lift;
    g.hover = nearest(state.x);
    nav.classList.add("is-dragging");
    setHover(g.hover);
    dragFrame = requestAnimationFrame(drawDrag);
  }

  nav.querySelectorAll("a").forEach((a) => { a.draggable = false; });
  nav.addEventListener("dragstart", (ev) => ev.preventDefault());
  nav.addEventListener("contextmenu", (ev) => { if (gesture) ev.preventDefault(); });
  nav.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !ev.isPrimary || gesture || html.classList.contains("nav-min")
        || !ev.target.closest("[data-tab]")) return;
    // 直前のスワイプが click を生成しないブラウザでも、次の人の操作は抑止しない。
    swallowClick = false;
    const g = { id: ev.pointerId, startX: ev.clientX, left: nav.getBoundingClientRect().left, engaged: false };
    g.finger = fingerPosition(ev.clientX, g);
    if (!reduced) g.timer = setTimeout(() => grab(g), 105);
    gesture = g;
  });
  nav.addEventListener("pointermove", (ev) => {
    const g = gesture;
    if (!g || ev.pointerId !== g.id) return;
    g.finger = fingerPosition(ev.clientX, g);
    if (!g.moved && Math.abs(ev.clientX - g.startX) >= 5) {
      g.moved = true;
      clearTimeout(g.timer);
      grab(g);
      try { nav.setPointerCapture(ev.pointerId); } catch { /* ポインターがすでに解除されている場合 */ }
    }
  });
  function finishGesture(ev, canceled) {
    const g = gesture;
    if (!g || (ev && ev.pointerId !== g.id)) return;
    clearTimeout(g.timer);
    gesture = null;
    if (!g.engaged) return;
    cancelAnimationFrame(dragFrame);
    nav.classList.remove("is-dragging");
    setHover(-1);
    const next = canceled ? selected : nearest(g.finger);
    state.vx = canceled ? 0 : clamp(state.vx, -8, 8);
    state.vl = Math.min(0, state.vl);
    swallowClick = true;
    if (next !== selected) {
      haptic();
      show(navItems[next].dataset.tab);
    } else {
      settle(selected);
    }
  }
  addEventListener("pointerup", (ev) => finishGesture(ev, false));
  addEventListener("pointercancel", (ev) => finishGesture(ev, true));
  nav.addEventListener("lostpointercapture", (ev) => {
    if (ev.target === nav) finishGesture(ev, true);
  });
  addEventListener("blur", () => finishGesture(null, true));
  nav.addEventListener("click", (ev) => {
    if (html.classList.contains("nav-min")) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      setNavMinimized(false); haptic();
      return;
    }
    if (swallowClick && ev.detail > 0) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      swallowClick = false;
    }
  }, true);

  function setNavMinimized(minimized) {
    if (html.classList.contains("nav-min") === minimized) return;
    html.classList.toggle("nav-min", minimized);
    for (const [index, item] of navItems.entries()) item.inert = minimized && index !== selected;
  }

  // 連続した移動量を見る。少しの揺れやタブ切り替えで戻したスクロールでは縮まない。
  let lastY = Math.max(scrollY, 0);
  let scrollTravel = 0;
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = Math.max(scrollY, 0);
      const delta = y - lastY;
      lastY = y;
      html.classList.toggle("scrolled", y > 28);
      if (performance.now() < ignoreScrollUntil || gesture || nav.querySelector(":focus-visible")) {
        scrollTravel = 0;
      } else {
        if (delta) scrollTravel = Math.sign(delta) === Math.sign(scrollTravel) ? scrollTravel + delta : delta;
        if (y < 64 || scrollTravel < -26) setNavMinimized(false);
        else if (y > 150 && scrollTravel > 34) setNavMinimized(true);
      }
      ticking = false;
    });
  }
  addEventListener("scroll", onScroll, { passive: true });
  // 上のバー（時計の帯のすぐ下）を押すと先頭へ。iOSの時計の帯タップと同じ
  document.querySelector(".topbar").addEventListener("click", () => {
    if (scrollY > 0) scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  });
  if ("onscrollend" in window) addEventListener("scrollend", () => remember());
  nav.addEventListener("click", () => setTimeout(onScroll, 0));
  onScroll();

  // ===== シートを開いている間は背後を動かさない =====
  document.addEventListener("touchmove", (ev) => {
    if (sheet.hidden) return;
    const inBody = sheetBody.contains(ev.target) && sheetBody.scrollHeight > sheetBody.clientHeight;
    if (!inBody) ev.preventDefault();
  }, { passive: false });

  // ===== グラフを指でなぞると、その日の残高を出す =====
  function scrub(ev) {
    const svg = ev.target.closest?.("svg.chart");
    if (!svg) return;
    const dots = [...svg.querySelectorAll(".chart-dot")];
    if (!dots.length) return;
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const x = ((ev.clientX - r.left) / r.width) * vb.width;
    let best = dots[0];
    for (const d of dots) if (Math.abs(d.cx.baseVal.value - x) < Math.abs(best.cx.baseVal.value - x)) best = d;
    if (best.classList.contains("is-on")) return;
    dots.forEach((d) => d.classList.toggle("is-on", d === best));
    const wrap = svg.closest(".chart-wrap");
    let out = wrap.nextElementSibling?.classList.contains("chart-readout") ? wrap.nextElementSibling : null;
    if (!out) { out = document.createElement("p"); out.className = "chart-readout"; wrap.after(out); }
    out.textContent = best.querySelector("title")?.textContent ?? "";
    haptic();
  }
  document.addEventListener("pointerdown", (ev) => {
    const svg = ev.target.closest?.("svg.chart");
    if (svg) { try { svg.setPointerCapture(ev.pointerId); } catch { /* 古いブラウザ */ } }
    scrub(ev);
  });
  document.addEventListener("pointermove", (ev) => { if (ev.buttons || ev.pointerType === "touch") scrub(ev); });

  // ===== 大きい金額のカウントアップ（最初に表示した時だけ）=====
  function parseYen(text) {
    const m = String(text).trim().match(/^(−?)¥([\d,]+)$/);
    return m ? (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, "")) : null;
  }
  const fmt = (n) => `${n < 0 ? "−" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
  function rollNumber(el, from, to, dur = 520) {
    if (reduced) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const token = (el._roll = (el._roll ?? 0) + 1);
    const step = (now) => {
      if (el._roll !== token) return; // 新しい切り替えが始まったら、古い方は止める
      const p = Math.min(1, (now - t0) / dur);
      const k = 1 - (1 - p) ** 3;
      el.textContent = fmt(from + (to - from) * k);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function countUp(root) {
    for (const el of root.querySelectorAll(".hero-amt")) {
      const to = parseYen(el.textContent);
      if (to != null) rollNumber(el, 0, to);
    }
  }

  // ===== 前回のタブを覚えておく（ホーム画面から開き直した時、30分以内なら同じタブ・同じ位置で再開）=====
  const KEY = "kakeibo:last";
  function remember() {
    try {
      const cur = active();
      localStorage.setItem(KEY, JSON.stringify({ path: cur.dataset.path, top: scrollY, at: Date.now() }));
    } catch { /* 保存できない設定 */ }
  }
  addEventListener("pagehide", remember);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") remember(); });

  const first = active();
  first.dataset.url = location.pathname + location.search;
  let restored = false;
  try {
    const last = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (last && Date.now() - last.at < 30 * 60 * 1000 && location.pathname === "/" && !location.search && last.path !== "/" && TABS.includes(last.path)) {
      const v = show(last.path);
      restored = true;
      const top = last.top;
      const wait = () => (v.classList.contains("is-loading") ? setTimeout(wait, 50) : (ignoreScrollUntil = performance.now() + 400, scrollTo(0, top)));
      setTimeout(wait, 0);
    }
  } catch { /* 読めない */ }
  if (!restored) countUp(first);

  // 他のタブは先に読んでおく（押した瞬間に出せるように）
  const prefetch = () => { for (const p of TABS) if (!byPath.has(p)) { makeView(p); load(p); } };
  ("requestIdleCallback" in window ? requestIdleCallback : (f) => setTimeout(f, 400))(prefetch);

  if (!navigator.onLine) toast("オフライン：前回の表示です");

  // オフライン起動（HTTPSで開いた時だけ有効。ブラウザの決まりでhttpでは使えない）
  if ("serviceWorker" in navigator && window.isSecureContext && location.protocol === "https:") {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
})();
