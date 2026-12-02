// lib/pages.js — 画面の組み立て（デザイン・UIUXはここ）。計算は lib/data.js に任せる。
import {
  readKakeibo, readSubscriptions, ledgerData, buildCycles, todayJst,
  driftInfo, transferInfo, paidMonths, readHistory, dataUpdatedAt,
} from "./data.js";
import {
  e, fmtY, signed, fmtDate, fmtMd, fmtYm, dayNum, companyKey, shortCard, statusKind, shopName,
  isParking, isTransport, rideName, itemName, ROUTE_LABELS, viaLabel, WDAYS, CARD_NAMES, CARD_ORDER,
} from "./format.js";
import { layout } from "./layout.js";

const chip = (status) => {
  const k = statusKind(status);
  return k ? `<span class="chip chip-${k.cls}">${e(k.label)}</span>` : "";
};
const dot = (key) => `<span class="dot dot-${key}" aria-hidden="true"></span>`;
const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

function emptyPage(title, active) {
  return layout({ title, active, body: `<section class="panel"><p class="muted">data.json がまだありません。</p></section>` });
}

// ===== 共通：まだ入っていない引き落としカードの注記 =====
const missingLine = (list) => (list?.length
  ? `<p class="muted small">まだ入っていない：${list.map((m) => `${e(m.name)}（${e(fmtMd(m.date))}）`).join("・")}＝締め日の後に集計</p>`
  : "");

// ===== 定期入金の移し替えバナー =====
function transferBanner(t) {
  if (!t) return "";
  if (t.state === "notyet") {
    return `<p class="banner banner-warn">${e(fmtMd(t.date))}の入金 ${e(fmtY(t.amount))} が、引き落とし口座にまだ見えていない（振込先口座に入ったまま？）。見込みは移し替えた前提で計算している。</p>`;
  }
  return `<p class="banner banner-ok">${e(fmtMd(t.date))}の入金は引き落とし口座に移っている。</p>`;
}

// ===== 3軸まとめ（支払った額／引き落とし／消費額。混ぜない） =====
function monthWithdrawals(c, ym) {
  return c.events.filter((x) => x.kind === "withdrawal" && String(x.date).startsWith(ym));
}
function axesSummary(data, c, ld, today) {
  const ym = data.this_month?.month ?? today.slice(0, 7);
  const m = data.this_month?.month === ym ? data.this_month : null;
  const paid = num(m?.total);
  const cons = ld?.months.get(ym)?.total ?? num(m?.consumption);
  const outs = monthWithdrawals(c, ym);
  const out = -outs.reduce((s, x) => s + x.amount, 0);
  const temp = -outs.filter((x) => statusKind(x.status)?.cls === "temp").reduce((s, x) => s + x.amount, 0);
  const tile = (no, href, label, amount, sub) => `<a class="axis-tile" href="${href}">
    <span class="axis-tile-label"><span class="axis-no">${no}</span>${e(label)}</span>
    <span class="axis-tile-amt">${amount}</span>
    <span class="axis-tile-sub">${sub}</span>
  </a>`;
  return `<section class="panel axes">
    <p class="section-title">${e(fmtYm(ym))}の家計</p>
    <div class="axes-grid">
      ${tile(1, "/cards", "支払額", paid == null ? `<span class="pending">集計中</span>` : e(fmtY(paid)), `カードで決済した額${paid != null && m.count != null ? `・${e(m.count)}件` : ""}`)}
      ${tile(2, "#schedule", "引落額", outs.length ? e(fmtY(out)) : `<span class="pending">集計中</span>`, `口座から出る額${outs.length ? `・${outs.length}件` : ""}`)}
      ${tile(3, "/consumption", "実質消費額", cons == null ? `<span class="pending">集計中</span>` : e(fmtY(cons)), "自分が使った額")}
    </div>
  </section>`;
}

// ===== ホーム：②引き落とし（今のサイクル・次のサイクル・残高推移・暫定→確定のずれ） =====
function withdrawalRow(x) {
  const moved = x.nominal && x.date !== x.nominal ? `${fmtDate(x.nominal)}が休業日のため${fmtDate(x.date)}に` : "";
  const detail = [moved, x.basis].filter(Boolean).join("／");
  const line = `
    ${dot(x.key)}
    <div class="row-main">
      <span class="row-name">${e(x.name)}</span>
      <span class="row-sub">${e(fmtMd(x.date))}</span>
    </div>
    ${chip(x.status)}
    <span class="row-amt">${e(fmtY(Math.abs(x.amount)))}</span>`;
  return detail
    ? `<details class="row details-row"><summary>${line}</summary><p class="row-basis">${e(detail)}</p></details>`
    : `<div class="row">${line}</div>`;
}
function eventRow(x) {
  if (x.kind === "withdrawal") return withdrawalRow(x);
  return `<div class="row">
    ${dot(x.kind === "income" ? "income" : "transfer")}
    <div class="row-main"><span class="row-name">${e(x.name)}</span><span class="row-sub">${e(fmtMd(x.date))}</span></div>
    <span class="row-amt ${x.amount > 0 ? "amt-pos" : ""}">${e(signed(x.amount))}</span>
  </div>`;
}

// これからの最低残高（見込み）。銀行残高から予定を順に足し引きして、一番低くなる所
const LOW_LINE = 20000; // 警戒ライン（これを下回る見込みなら赤で出す）
function lowestAhead(c) {
  if (c.bank == null || !c.events.length) return null;
  let bal = c.bank, low = { amount: c.bank, date: c.asOf };
  for (const x of c.events) {
    bal += x.amount;
    if (bal < low.amount) low = { amount: bal, date: x.date };
  }
  return low;
}

function heroSection(c, today) {
  const head = c.nextIncome ? `${fmtDate(c.nextIncome)}の入金まで残るお金` : "引き落とし後に残るお金";
  const days = c.nextIncome ? dayNum(c.nextIncome) - dayNum(today) : null;
  const outs = c.now.filter((x) => x.kind === "withdrawal");
  const others = c.now.filter((x) => x.kind !== "withdrawal");
  const temp = -outs.filter((x) => statusKind(x.status)?.cls === "temp").reduce((s, x) => s + x.amount, 0);
  // 引き落としの見通しは式の中に入れる（別パネルで同じ額を2回出さない）
  const outGroup = outs.length
    ? `<div class="eq-row"><span>入金までの引き落とし ${outs.length}件</span><span>−${e(fmtY(c.nowOut))}</span></div>
      <div class="list list-tight">${outs.map(withdrawalRow).join("")}</div>`
    : "";
  const miss = missingLine(c.missingNow);
  if (c.left == null) {
    return `<section class="panel hero" id="schedule">
      <p class="hero-label">${e(head)}</p>
      <p class="hero-amt muted">銀行残高：取得待ち</p>
      ${outGroup ? `<div class="hero-eq">${outGroup}</div>` : ""}
      ${miss}
    </section>`;
  }
  const pct = c.bank > 0 ? Math.max(0, Math.min(100, (c.nowOut / c.bank) * 100)) : 100;
  return `<section class="panel hero" id="schedule">
    <div class="hero-head">
      <p class="hero-label">${e(head)}</p>
      ${days != null && days >= 0 ? `<span class="hero-days">あと${days}日</span>` : ""}
    </div>
    <p class="hero-amt ${c.left >= 0 ? "amt-good" : "amt-warn"}">${e(fmtY(c.left))}</p>
    ${c.nowDrift ? `<p class="hero-adj">過去のずれを足すと 約${e(fmtY(c.left - c.nowDrift))}</p>` : ""}
    <div class="meter"><span style="width:${pct.toFixed(1)}%"></span></div>
    <p class="hero-sub">引き落としが残高の${Math.round(pct)}%${temp > 0 ? `・うち暫定 ${e(fmtY(temp))}（まだ変わる）` : ""}</p>
    ${(() => {
      const low = lowestAhead(c);
      if (!low || low.date === c.asOf) return "";
      return `<a class="hero-low${low.amount < LOW_LINE ? " is-risk" : ""}" href="#chart" data-open-sheet="chart">
        <span class="hero-low-label">これからの最低残高<small>${e(fmtDate(low.date))}</small></span>
        <span class="hero-low-amt">${e(fmtY(low.amount))}</span>
      </a>`;
    })()}
    <div class="hero-eq">
      <div class="eq-row"><span>銀行残高<small>${e(fmtMd(c.asOf))}時点</small></span><span>${e(fmtY(c.bank))}</span></div>
      ${outGroup}
      ${c.nowInvest ? `<div class="eq-row eq-sub"><span>うち投信積立（資産に移る分）</span><span>${e(fmtY(c.nowInvest))}</span></div>` : ""}
      ${others.map((x) => `<div class="eq-row"><span>${e(x.name)}</span><span>${e(signed(x.amount))}</span></div>`).join("")}
    </div>
    ${miss}
  </section>`;
}

function nextCycleSection(c) {
  if (!c.nextIncome || !c.next.length || c.left == null) return "";
  const until = c.followingIncome ? `${fmtDate(c.followingIncome)}の入金まで` : "次の入金まで";
  const hasTemp = c.next.some((x) => x.kind === "withdrawal" && statusKind(x.status)?.cls === "temp");
  const adj = (c.nowDrift ?? 0) + (c.nextDrift ?? 0);
  return `<details class="panel details">
    <summary>
      <span class="section-title">${e(fmtMd(c.nextIncome))}の入金から${e(until)}の見込み</span>
      <span class="summary-amt ${c.nextEnd >= 0 ? "amt-good" : "amt-warn"}">${e(fmtY(c.nextEnd))}</span>
    </summary>
    ${adj ? `<p class="hero-adj">過去のずれを足すと 約${e(fmtY(c.nextEnd - adj))}</p>` : ""}
    <div class="list">
      <div class="row"><div class="row-main"><span class="row-name">前のサイクルの残り</span></div><span class="row-amt">${e(fmtY(c.left))}</span></div>
      ${c.next.map(eventRow).join("")}
    </div>
    ${c.nextInvest ? `<p class="muted small">このうち投信積立 ${e(fmtY(c.nextInvest))} は消費ではなく資産（NISA）に移る分。</p>` : ""}
    ${missingLine(c.missingNext)}
    ${hasTemp ? `<p class="muted small">暫定の引き落としは、これからのカード利用で増える。</p>` : ""}
  </details>`;
}

// 残高の推移（見込み）階段グラフ。タップ用の補助として、同じ内容を下に文字でも出す
function chartSection(data, c) {
  if (c.bank == null || !c.events.length) return "";
  const start = c.asOf;
  const groups = [];
  let bal = c.bank;
  for (const x of c.events) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== x.date) { g = { date: x.date, items: [] }; groups.push(g); }
    bal += x.amount;
    g.items.push(x);
    g.bal = bal;
  }
  if (!groups.length) return "";
  const last = groups[groups.length - 1];
  const end = data.outlook?.horizon_end > last.date ? data.outlook.horizon_end : last.date;
  const d0 = dayNum(start), d1 = Math.max(dayNum(end), d0 + 1);

  const W = 320, H = 170, L = 42, R = 10, T = 16, B = 20;
  const pw = W - L - R, ph = H - T - B;
  const vals = [c.bank, ...groups.map((g) => g.bal)];
  const stepY = 50000;
  const yMin = Math.min(0, Math.floor(Math.min(...vals) / stepY) * stepY);
  const yMax = Math.max(stepY, Math.ceil((Math.max(...vals) * 1.08) / stepY) * stepY); // 一番上に少し余白（見切れない）
  const xAt = (d) => L + ((dayNum(d) - d0) / (d1 - d0)) * pw;
  const yAt = (v) => T + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const f = (n) => n.toFixed(1);

  const lowG = groups.reduce((m, g) => (g.bal < m.bal ? g : m), groups[0]);
  const bandTop = yAt(Math.min(LOW_LINE, yMax)), bandBottom = yAt(Math.max(yMin, 0));
  const band = `<rect class="chart-band" x="${L}" y="${f(bandTop)}" width="${pw}" height="${f(bandBottom - bandTop)}"/>`;
  let grid = "";
  for (let v = yMin; v <= yMax; v += stepY) {
    grid += `<line class="chart-grid" x1="${L}" x2="${L + pw}" y1="${f(yAt(v))}" y2="${f(yAt(v))}"/><text class="chart-ax" x="${L - 6}" y="${f(yAt(v) + 3)}" text-anchor="end">${v === 0 ? "0" : `${v / 10000}万`}</text>`;
  }

  let linePath = `M${f(xAt(start))} ${f(yAt(c.bank))}`;
  for (const g of groups) linePath += ` H${f(xAt(g.date))} V${f(yAt(g.bal))}`;
  linePath += ` H${f(L + pw)}`;
  const area = `${linePath} V${f(yAt(Math.max(0, yMin)))} H${f(xAt(start))} Z`;

  const incomeLine = c.nextIncome
    ? `<line class="chart-income" x1="${f(xAt(c.nextIncome))}" x2="${f(xAt(c.nextIncome))}" y1="${T}" y2="${T + ph}"/>`
    : "";

  const dots = groups.map((g) => {
    const items = g.items.map((i) => `${i.kind === "withdrawal" ? shortCard(i.name) : i.name} ${signed(i.amount)}`).join("／");
    const label = `${fmtMd(g.date)} ${items} → 残高 ${fmtY(g.bal)}`;
    return `<circle class="chart-dot" cx="${f(xAt(g.date))}" cy="${f(yAt(g.bal))}" r="3.2"><title>${e(label)}</title></circle>`;
  }).join("");

  const xlab = `<text class="chart-ax" x="${f(xAt(start))}" y="${H - 4}">${e(fmtMd(start))}</text><text class="chart-ax" x="${f(L + pw)}" y="${H - 4}" text-anchor="end">${e(fmtMd(end))}</text>`;

  const rows = groups.map((g) => {
    const items = g.items.map((i) => `${i.kind === "withdrawal" ? shortCard(i.name) : i.name} ${signed(i.amount)}`).join("・");
    return `<div class="row"><div class="row-main"><span class="row-name">${e(fmtMd(g.date))}</span><span class="row-sub">${e(items)}</span></div><span class="row-amt">${e(fmtY(g.bal))}</span></div>`;
  }).join("");

  const lowLine = `<div class="chart-lowline${lowG.bal < LOW_LINE ? " is-risk" : ""}"><span>期間内の最低残高<small>${e(fmtDate(lowG.date))}</small></span><strong>${e(fmtY(lowG.bal))}</strong></div>`;
  return `<details class="panel details" data-sheet data-key="chart" id="chart">
    <summary><span class="section-title">残高の推移（見込み）<small>${e(fmtMd(end))}まで</small></span></summary>
    ${lowLine}
    <div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="銀行残高の見込み。今 ${e(fmtY(c.bank))}、最後 ${e(fmtY(last.bal))}">
      ${grid}${band}<path class="chart-area" d="${area}"/>${incomeLine}<path class="chart-line" d="${linePath}"/>${dots}<circle class="chart-low" cx="${f(xAt(lowG.date))}" cy="${f(yAt(lowG.bal))}" r="5"/>${xlab}
    </svg></div>
    <p class="chart-legend"><span class="chart-legend-band"></span>残高${e(fmtY(LOW_LINE))}以下（警戒ライン）・指でなぞるとその日の内容</p>
    <div class="list">${rows}</div>
  </details>`;
}

// 暫定→確定のずれ（data.json の過去の版＝git履歴から）
function driftSection(records, byCard) {
  if (!records.length) return "";
  const rows = [...records].reverse().map((r) => `<div class="row">
    ${dot(companyKey(r.company))}
    <div class="row-main"><span class="row-name">${e(shortCard(r.company))}</span><span class="row-sub">${e(fmtMd(r.date))}・${e(fmtY(r.temp))} → ${e(fmtY(r.fixed))}</span></div>
    <span class="row-amt ${r.diff > 0 ? "amt-warn" : r.diff < 0 ? "amt-pos" : ""}">${e(signed(r.diff))}</span>
  </div>`).join("");
  const avg = CARD_ORDER.filter((k) => byCard.has(k)).map((k) => `${CARD_NAMES[k]} ${signed(byCard.get(k).avg)}（${byCard.get(k).n}回）`).join("・");
  return `<details class="panel details" data-sheet>
    <summary><span class="section-title">暫定→確定のずれ<small>${records.length}件</small></span></summary>
    <div class="list">${rows}</div>
    <p class="muted small">カードごとの平均：${e(avg)}。上の「過去のずれを足すと」は、暫定の引き落としにこの平均を当てた額。</p>
  </details>`;
}

function recentSection(data) {
  const list = [...(data.recent ?? [])]
    .sort((a, b) => `${b.date ?? ""} ${b.time ?? ""}`.localeCompare(`${a.date ?? ""} ${a.time ?? ""}`))
    .slice(0, 10);
  if (!list.length) return "";
  const rows = list.map((t) => `<div class="row">
    ${dot(companyKey(t.card))}
    <div class="row-main"><span class="row-name">${e(shopName(t.merchant, 20))}</span><span class="row-sub">${e(fmtMd(t.date))}・${e(shortCard(t.card))}</span></div>
    <span class="row-amt">${e(fmtY(t.amount))}</span>
  </div>`).join("");
  return `<section class="panel">
    <p class="section-title">最近の利用</p>
    <div class="list">${rows}</div>
  </section>`;
}

function notesSection(data) {
  const notes = (data.notes ?? []).filter(Boolean);
  if (!notes.length) return "";
  return `<details class="panel details" data-sheet>
    <summary><span class="section-title">計算の前提<small>${notes.length}件</small></span></summary>
    <ul class="notes-list">${notes.map((n) => `<li>${e(n)}</li>`).join("")}</ul>
  </details>`;
}

export function homePage(root, today = todayJst()) {
  const data = readKakeibo(root);
  if (!data) return emptyPage("ホーム", "home");
  const { records, byCard } = driftInfo(root, data);
  const c = buildCycles(data, today, { drift: byCard });
  const ld = ledgerData(root, data);
  const transfer = transferInfo(root, data, today);
  const showBanner = transfer && (transfer.state === "notyet" || dayNum(today) - dayNum(transfer.date) <= 5);

  const cov = ld?.ledger?.coverage ?? {};
  const upd = dataUpdatedAt(root);
  const reach = [cov.card && `カード ${fmtMd(cov.card)}`, cov.paypay && `PayPay ${fmtMd(cov.paypay)}`, cov.other && `Suica ${fmtMd(cov.other)}`].filter(Boolean).join("／");
  const sync = `<p class="sync-line">${upd ? `${e(upd)} 更新` : ""}${reach ? `・明細は ${e(reach)} まで` : ""}</p>`;
  const body = `
${sync}
${showBanner ? transferBanner(transfer) : ""}
${heroSection(c, today)}
${axesSummary(data, c, ld, today)}
${nextCycleSection(c)}
${chartSection(data, c)}
${driftSection(records, byCard)}
${recentSection(data)}
${notesSection(data)}
`;
  return layout({ title: "ホーム", active: "home", dateLabel: fmtDate(today), body });
}

// ===== カレンダー =====
function dayDetail(day, date, coverageEnd, selected) {
  const t = new Date(`${date}T00:00:00Z`);
  const title = `${t.getUTCMonth() + 1}月${t.getUTCDate()}日（${WDAYS[t.getUTCDay()]}）`;
  const items = day?.items ?? [];
  const loose = day?.loose ?? [];
  const rowHtml = (it) => {
    const subs = [];
    if (it.back > 0) subs.push(`総額 ${fmtY(it.gross)}・割り勘で ${fmtY(it.back)} 戻り`);
    else if (it.share != null && it.share !== it.gross) subs.push(`総額 ${fmtY(it.gross)}・割り勘の本人分`);
    if (it.twin) subs.push(`手入力「${it.twin}」と同じ支払い`);
    if (it.memo) subs.push(it.memo);
    if (it.cat === "分割払い") subs.push("分割払いの今月分");
    if (isParking(it)) subs.push("Suicaの物販（駐輪代と思われる）");
    const k = it.src === "card" ? companyKey(it.via) : it.src;
    return `<div class="row">
      ${dot(k)}
      <div class="row-main"><span class="row-name">${e(itemName(it))}</span>${subs.length ? `<span class="row-sub">${e(subs.join("・"))}</span>` : ""}</div>
      <span class="row-tag">${e(viaLabel(it))}</span>
      <span class="row-amt">${e(fmtY(it.own))}</span>
    </div>`;
  };
  const transport = items.filter(isTransport);
  let rows = "";
  let grouped = false;
  for (const it of items) {
    if (!isTransport(it)) { rows += rowHtml(it); continue; }
    if (grouped) continue;
    grouped = true;
    if (transport.length < 2) { rows += rowHtml(it); continue; }
    const sum = transport.reduce((s2, x) => s2 + x.own, 0);
    rows += `<details class="row row-group"><summary>
        ${dot("suica")}
        <div class="row-main"><span class="row-name">交通費</span><span class="row-sub">${transport.length}件・タップで明細</span></div>
        <span class="row-tag">Suica</span>
        <span class="row-amt">${e(fmtY(sum))}</span>
      </summary><div class="sublist">${transport.map(rowHtml).join("")}</div></details>`;
  }
  const looseRows = loose.map((b) => `<div class="row">
    <span class="dot dot-carry" aria-hidden="true"></span>
    <div class="row-main"><span class="row-name dim">戻ってきたお金（支払い先不明）</span></div>
    <span class="row-amt amt-pos">+${e(fmtY(b.amount))}</span>
  </div>`).join("");
  const empty = date > coverageEnd ? "まだ明細が届いていない日" : "この日の消費はなし";
  return `<div class="day-detail" data-day-detail="${date}"${selected ? "" : " hidden"}>
    <div class="day-detail-head"><p class="day-detail-title">${e(title)}</p>${items.length || loose.length ? `<span class="day-detail-total">${e(fmtY(day.total))}</span>` : ""}</div>
    ${items.length || loose.length ? `<div class="list">${rows}${looseRows}</div>` : `<p class="muted small">${e(empty)}</p>`}
  </div>`;
}

const hasDayActivity = (d) => Boolean(d && (d.items.length > 0 || (d.loose ?? []).some((b) => b.via === "PayPay")));
const ymOk = (m) => /^\d{4}-\d{2}$/.test(String(m ?? ""));
const prevYm = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const nextYm = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

export function calendarPage(root, today = todayJst(), query = {}) {
  const data = readKakeibo(root);
  if (!data) return emptyPage("カレンダー", "calendar");
  const ld = ledgerData(root, data);
  if (!ld || !ld.days.size) return layout({ title: "カレンダー", active: "calendar", body: `<section class="panel"><p class="muted">まだ明細がありません。</p></section>` });
  const { days, ledger } = ld;
  const cov = ledger.coverage;
  const coverageEnd = [cov.card, cov.paypay, cov.other].filter(Boolean).sort().pop() ?? today;
  const first = [...days.keys()].sort()[0].slice(0, 7);
  const last = today.slice(0, 7);
  const daysOf = (m) => [...days.values()].filter((d) => d.date.startsWith(m) && hasDayActivity(d));
  // 月の指定が無く、今月の明細がまだ1件も無い（月初）なら、明細のある前の月を開く
  const ym = ymOk(query.m) && query.m >= first && query.m <= last ? query.m
    : !daysOf(last).length && prevYm(last) >= first ? prevYm(last) : last;
  const [y, mo] = ym.split("-").map(Number);
  const nDays = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7; // 月曜始まり
  const dateOf = (n) => `${ym}-${String(n).padStart(2, "0")}`;
  const monthDays = daysOf(ym);
  const total = monthDays.reduce((s, d) => s + d.total, 0);
  const prevTotal = prevYm(ym) >= first ? daysOf(prevYm(ym)).reduce((s, d) => s + d.total, 0) : null;
  // 使った額の濃淡：月の中で一番多い日を1として、平方根で弱い日も見えるようにする
  const peak = Math.max(0, ...monthDays.map((d) => d.total));
  const heat = (v) => (peak > 0 && v > 0 ? Math.sqrt(v / peak) : 0);
  const pick = /^\d{4}-\d{2}-\d{2}$/.test(String(query.d ?? "")) && String(query.d).startsWith(ym) ? query.d
    : today.startsWith(ym) ? today
      : monthDays.map((d) => d.date).sort().pop() ?? dateOf(1);
  const href = (m, d) => `/calendar?m=${m}${d ? `&d=${d}` : ""}`;

  let cells = "";
  for (let i = 0; i < lead; i++) cells += `<span class="cal-cell cal-blank"></span>`;
  for (let n = 1; n <= nDays; n++) {
    const d = dateOf(n);
    const day = days.get(d);
    const has = day ? hasDayActivity(day) : false;
    const cls = ["cal-cell", d === today ? "is-today" : "", d === pick ? "is-sel" : "", d > today ? "is-future" : "", has ? "has-amt" : ""].filter(Boolean).join(" ");
    const amt = has ? `<span class="cal-amt">${e(fmtY(day.total).replace("¥", ""))}</span>` : "";
    const style = has ? ` style="--h:${heat(day.total).toFixed(3)}"` : "";
    cells += d > today
      ? `<span class="${cls}"><span class="cal-n">${n}</span></span>`
      : `<a class="${cls}"${style} href="${href(ym, d)}" data-day="${d}"><span class="cal-n">${n}</span>${amt}</a>`;
  }
  const details = [];
  for (let n = 1; n <= nDays; n++) {
    const d = dateOf(n);
    if (d <= today) details.push(dayDetail(days.get(d), d, coverageEnd, d === pick));
  }
  const WD = ["月", "火", "水", "木", "金", "土", "日"];
  const nav = (m, label, on) => (on
    ? `<a class="cal-nav" href="${href(m)}" aria-label="${label}" data-swipe="${label === "前の月" ? "prev" : "next"}">${label === "前の月" ? "‹" : "›"}</a>`
    : `<span class="cal-nav is-off" aria-hidden="true">${label === "前の月" ? "‹" : "›"}</span>`);

  const body = `
<section class="panel cal" data-cal>
  <div class="cal-head">
    ${nav(prevYm(ym), "前の月", prevYm(ym) >= first)}
    <div class="cal-month"><p class="cal-ym">${y}年${mo}月${ym !== last ? `<a class="cal-today" href="${href(last)}">今月</a>` : ""}</p><p class="cal-sum">消費 <strong>${e(fmtY(total))}</strong>${prevTotal != null ? `<span class="cal-prev">前の月 ${e(fmtY(prevTotal))}</span>` : ""}</p></div>
    ${nav(nextYm(ym), "次の月", nextYm(ym) <= last)}
  </div>
  <div class="cal-grid">
    ${WD.map((w, i) => `<span class="cal-wd${i === 6 ? " is-sun" : i === 5 ? " is-sat" : ""}">${w}</span>`).join("")}
    ${cells}
  </div>
  ${details.join("\n")}
  ${peak > 0 ? `<div class="cal-legend" aria-hidden="true"><span>少</span>${[0.2, 0.4, 0.6, 0.8, 1].map((h) => `<i style="--h:${h}"></i>`).join("")}<span>多（最大 ${e(fmtY(peak))}）</span></div>` : ""}
  <p class="muted small cal-coverage">明細がある所まで：${[cov.card && `カード ${fmtMd(cov.card)}`, cov.paypay && `PayPay ${fmtMd(cov.paypay)}`, cov.other && `Suica・口座 ${fmtMd(cov.other)}`].filter(Boolean).join("・")}</p>
</section>`;
  return layout({ title: "カレンダー", active: "calendar", dateLabel: `${y}年${mo}月`, body });
}

// ===== カード利用（①支払った額・月別の利用・引き落とし履歴） =====
function paidSection(data) {
  const months = paidMonths(data);
  if (!months.length) return `<section class="panel"><p class="muted small">カード利用：集計中</p></section>`;
  const max = Math.max(...months.map((m) => Number(m.total) || 0), 1);
  const order = (cd) => CARD_ORDER.indexOf(companyKey(cd.card));
  const present = new Set(months.flatMap((m) => (m.by_card ?? []).map((cd) => companyKey(cd.card))));
  const fundingOf = (cd) => Number(cd.funding) || 0;
  const anyFunding = months.some((m) => (Number(m.funding_total) || 0) > 0);
  const legend = CARD_ORDER.filter((k) => present.has(k)).map((k) => `<span class="legend-item">${dot(k)}${e(CARD_NAMES[k])}</span>`).join("")
    + (anyFunding ? `<span class="legend-item"><span class="dot dot-carry" aria-hidden="true"></span>資金移動</span>` : "");

  const rows = months.map((m) => {
    const cards = [...(m.by_card ?? [])].sort((a, b) => order(a) - order(b));
    const funding = Number(m.funding_total) || 0;
    const segs = cards.map((cd) => {
      const v = Number(cd.total) - fundingOf(cd);
      return v > 0 ? `<span class="stack-seg dot-${companyKey(cd.card)}" style="width:${((v / max) * 100).toFixed(2)}%"></span>` : "";
    }).join("") + (funding > 0 ? `<span class="stack-seg stack-seg-funding" style="width:${((funding / max) * 100).toFixed(2)}%"></span>` : "");
    const inProgress = data.this_month?.month === m.month;
    const monthLabel = `${fmtYm(m.month).slice(5)}${inProgress ? "（途中）" : ""}`;
    const detail = cards.map((cd) => {
      const f = fundingOf(cd);
      return `<div class="row">${dot(companyKey(cd.card))}<div class="row-main"><span class="row-name">${e(cd.card)}</span>${f ? `<span class="row-sub">うち資金移動 ${e(fmtY(f))}</span>` : ""}</div><span class="row-tag">${e(cd.count)}件</span><span class="row-amt">${e(fmtY(cd.total))}</span></div>`;
    }).join("");
    return `<details class="row details-row">
      <summary>
        <div class="row-main"><span class="row-name">${e(monthLabel)}</span><span class="stack">${segs}</span></div>
        <span class="row-amt">${e(fmtY(m.total))}</span>
      </summary>
      <div class="sublist">${detail || `<p class="muted small">カード別：集計中</p>`}</div>
    </details>`;
  }).join("");

  return `<section class="panel">
    <p class="section-title">月ごとのカード利用<small>タップで内訳</small></p>
    <div class="legend">${legend}</div>
    <div class="list">${rows}</div>
    <p class="muted small foot-note">金額はカード利用の総額（Suicaチャージ・投信積立＝資金移動、割り勘の立て替えも含む）。カードの速報メール等から集計できた分だけ。</p>
  </section>`;
}

function billChip(b) {
  if (!b?.status) return "";
  const s = String(b.status);
  const cls = s.includes("確定") && !s.includes("未確定") ? "fixed" : s.includes("予定") ? "plan" : "temp";
  let label = s.split("（")[0] || s;
  if (/部分合算/.test(`${s} ${b.basis ?? ""}`) && !label.includes("部分")) label += "・部分のみ";
  return `<span class="chip chip-${cls}">${e(label)}</span>`;
}

function monthlyHistorySection(root, today) {
  const h = readHistory(root);
  const months = [...(h?.months ?? [])].sort((a, b) => String(b.month).localeCompare(String(a.month)));
  if (!months.length) return "";
  const panels = months.map((m) => {
    const usage = new Map((m.usage_by_method ?? []).map((u) => [companyKey(u.method), u]));
    const bills = new Map((m.bills ?? []).map((b) => [companyKey(b.method), b]));
    const keys = CARD_ORDER.filter((k) => usage.has(k) || bills.has(k));
    const rows = keys.map((k) => {
      const u = usage.get(k);
      const b = bills.get(k);
      const name = k === "def" ? (b?.method ?? u?.method ?? CARD_NAMES[k]) : CARD_NAMES[k];
      const amt = b?.amount != null ? fmtY(b.amount) : "—";
      const parts = [];
      if (u) {
        parts.push(u.usage_confirmed_total != null && u.usage_confirmed_total !== u.usage_total
          ? `利用 ${fmtY(u.usage_confirmed_total)}（${u.usage_confirmed_count}件・確定版）`
          : `利用 ${fmtY(u.usage_total)}（${u.usage_count}件）`);
      }
      if (b) parts.push(`引落 ${fmtDate(b.withdraw_date)}`);
      const detail = [
        b ? `請求：${b.status ?? ""}${b.basis ? `／${b.basis}` : ""}` : "",
        u?.usage_basis ? `利用：${u.usage_basis}` : "",
        u && u.usage_confirmed_total != null && u.usage_confirmed_total !== u.usage_total
          ? `速報のみの合算は ${fmtY(u.usage_total)}（${u.usage_count}件）で、確定しなかった分を含むため大きめに出る` : "",
      ].filter(Boolean).join("　");
      return `<details class="row details-row">
        <summary>${dot(k)}<div class="row-main"><span class="row-name">${e(name)}</span>${parts.length ? `<span class="row-sub">${parts.map((x) => `<span class="nw">${e(x)}</span>`).join("・")}</span>` : ""}</div>${billChip(b)}<span class="row-amt">${e(amt)}</span></summary>
        <p class="row-basis">${e(detail)}</p>
      </details>`;
    }).join("");
    const mm = String(m.month).match(/^(\d{4})-(\d{2})/);
    const mlabel = mm ? `${mm[1]}年${Number(mm[2])}月` : String(m.month);
    const collecting = String(m.month) >= today.slice(0, 7);
    return `<section class="panel">
      <p class="section-title">${e(mlabel)}の利用・引き落とし${collecting ? `<small>集計中</small>` : ""}</p>
      <div class="list">${rows}</div>
    </section>`;
  }).join("");
  const coverage = h.coverage ? `<p class="muted small foot-note">遡った範囲：${e(h.coverage)}。請求額の根拠は各行をタップで表示。</p>` : "";
  return `${panels}${coverage}`;
}

export function cardsPage(root, today = todayJst()) {
  const data = readKakeibo(root);
  if (!data) return emptyPage("カード利用", "cards");
  const body = `
${paidSection(data)}
${monthlyHistorySection(root, today)}
`;
  return layout({ title: "カード利用", active: "cards", body });
}

// ===== 消費額 =====
function routeBreakdown(m) {
  const top = Math.max(1, ...Object.values(m.routes));
  const rows = Object.entries(m.routes)
    .filter(([, v]) => v !== 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<div class="route-row">
      <div class="eq-row"><span>${dot(k)}${e(ROUTE_LABELS[k] ?? k)}</span><span>${e(fmtY(v))}</span></div>
      <span class="bar"><span class="bar-fill dot-${k}" style="width:${(Math.max(0, v / top) * 100).toFixed(1)}%"></span></span>
    </div>`)
    .join("");
  return `<div class="hero-eq">${rows}<div class="eq-row eq-total"><span>消費額</span><span>${e(fmtY(m.total))}</span></div></div>`;
}

// 先月の同じ日までと比べる（途中の月を、先月の丸ごとと比べると少なく見えるため）
function samePointCompare(days, ym, uptoDay) {
  const pm = prevYm(ym);
  let prev = 0, has = false;
  for (const [d, day] of days) {
    if (!d.startsWith(pm)) continue;
    has = true;
    if (Number(d.slice(8, 10)) <= uptoDay) prev += day.total;
  }
  return has ? prev : null;
}

export function consumptionPage(root, today = todayJst()) {
  const data = readKakeibo(root);
  if (!data) return emptyPage("消費額", "consumption");
  const ld = ledgerData(root, data);
  const ym = data.this_month?.month ?? today.slice(0, 7);
  if (!ld) return layout({ title: "消費額", active: "consumption", body: `<section class="panel"><p class="muted">集計中</p></section>` });
  const cur = ld.months.get(ym);
  // 比べる範囲＝今月の明細がある最後の日まで
  const curDays = [...ld.days.keys()].filter((d) => d.startsWith(ym) && ld.days.get(d).items.length).sort();
  const uptoDay = curDays.length ? Number(curDays[curDays.length - 1].slice(8, 10)) : 0;
  const prevSame = cur && uptoDay ? samePointCompare(ld.days, ym, uptoDay) : null;
  const compare = prevSame == null ? "" : (() => {
    const diff = cur.total - prevSame;
    const pctTxt = prevSame > 0 ? `（${diff > 0 ? "+" : "−"}${Math.abs(Math.round((diff / prevSame) * 100))}%）` : "";
    return `<p class="hero-sub">先月の${uptoDay}日まで ${e(fmtY(prevSame))}　<span class="${diff > 0 ? "amt-warn" : "amt-good"}">${e(signed(diff))}${pctTxt}</span></p>`;
  })();
  const main = cur == null
    ? `<p class="hero-amt muted">集計中</p>`
    : `<p class="hero-amt">${e(fmtY(cur.total))}</p>${compare}${routeBreakdown(cur)}`;
  const pastMonths = [...ld.months.values()]
    .filter((m) => m.month !== ym)
    .sort((a, b) => b.month.localeCompare(a.month));
  const peak = Math.max(1, ...pastMonths.map((m) => m.total), cur?.total ?? 0);
  const past = pastMonths
    .map((m) => `<details class="row details-row">
      <summary><div class="row-main"><span class="row-name">${e(fmtYm(m.month))}</span><span class="bar"><span class="bar-fill" style="width:${(Math.max(0, m.total / peak) * 100).toFixed(1)}%"></span></span></div><span class="row-amt">${e(fmtY(m.total))}</span></summary>
      ${routeBreakdown(m)}
    </details>`).join("");

  const body = `
<section class="panel hero">
  <p class="hero-label">${e(fmtYm(ym))}の消費額<small>全経路・本人の分</small>${data.this_month?.month === ym ? `<span class="hero-days">途中</span>` : ""}</p>
  ${main}
</section>
${past ? `<section class="panel"><p class="section-title">過去の月</p><div class="list">${past}</div></section>` : ""}
<p class="muted small foot-note">消費カレンダーと同じ台帳（決まり）で計算。割り勘は、実際に戻ってきたお金を引いて本人の分だけにしている。</p>
`;
  return layout({ title: "消費額", active: "consumption", dateLabel: fmtYm(ym), body });
}

// ===== サブスク =====
// 「毎月24日頃」→ 次の請求日（今日以降）。日付が読めなければ null
function nextBill(when, today) {
  const m = String(when ?? "").match(/毎月(\d{1,2})日/);
  if (!m) return null;
  const day = Number(m[1]);
  const [y, mo, d] = today.split("-").map(Number);
  const clamp = (yy, mm) => Math.min(day, new Date(Date.UTC(yy, mm, 0)).getUTCDate());
  const date = d <= clamp(y, mo)
    ? `${y}-${String(mo).padStart(2, "0")}-${String(clamp(y, mo)).padStart(2, "0")}`
    : (() => { const ny = mo === 12 ? y + 1 : y; const nm = mo === 12 ? 1 : mo + 1; return `${ny}-${String(nm).padStart(2, "0")}-${String(clamp(ny, nm)).padStart(2, "0")}`; })();
  return { date, days: dayNum(date) - dayNum(today) };
}

export function subscriptionsPage(root, today = todayJst()) {
  const subs = readSubscriptions(root);
  if (!subs.items.length) return emptyPage("サブスク", "wallet");
  const soon = [];
  const rows = subs.items.map((x) => {
    const nb = nextBill(x.when, today);
    if (nb && nb.days <= 7) soon.push({ x, nb });
    const sub = [x.when, x.note].filter(Boolean).join("・");
    return `<div class="row">
      <div class="row-main">
        <span class="row-name">${e(x.name)}</span>${sub ? `<span class="row-sub">${e(sub)}</span>` : ""}
      </div>
      ${nb && nb.days <= 7 ? `<span class="chip chip-plan">${nb.days === 0 ? "今日" : `あと${nb.days}日`}</span>` : ""}
      <span class="row-amt">${e(fmtY(x.amount))}</span>
    </div>`;
  }).join("");
  soon.sort((a, b) => a.nb.days - b.nb.days);
  const body = `
<section class="panel hero">
  <p class="hero-label">サブスクの月合計<small>${subs.items.length}件</small></p>
  <p class="hero-amt">${e(fmtY(subs.total))}</p>
  <p class="hero-sub">年に直すと ${e(fmtY(subs.total * 12))}</p>
  ${soon.length ? `<div class="hero-eq"><p class="eq-head">7日以内の請求</p>${soon.map(({ x, nb }) => `<div class="eq-row"><span>${e(fmtDate(nb.date))} ${e(x.name)}</span><span>${e(fmtY(x.amount))}</span></div>`).join("")}</div>` : ""}
</section>
<section class="panel">
  <p class="section-title">サブスク一覧<small>高い順</small></p>
  <div class="list">${rows}</div>
</section>
${subs.updatedAt ? `<p class="muted small foot-note">${e(subs.updatedAt)} 時点。領収書メールの自動チェックをもとに表示。</p>` : ""}
`;
  return layout({ title: "サブスク", active: "wallet", body });
}
