// lib/ledger.js — 消費カレンダー用の日次台帳。経路ごとの持ち主の原則に従って「本人のために消えたお金」だけを集計する。
//
// 原則：
//   §1 LEDGER_START 以降を集計対象とする。
//   §2 出どころは経路ごとに1つだけ（カード＝data.json の transactions/recent、過去区間は家計簿サービス実績／
//      PayPay＝取引履歴CSV／Suica・口座・手入力＝家計簿サービス日次データ／カード外買い物＝manual_purchases／
//      メールに出ない・遅れるサブスク＝subscriptions.json の charges で補完し、カード明細があれば重複排除）。
//   §3 入れないもの：資金移動（Suicaチャージ・投信積立・自己送金・ATM・カード引き落とし）・返済・収入。
//      分割払いは毎月の引き落とし日の消費として計上（installments / 後払い口座引落）。
//   §4 割り勘：同日または翌日の戻りを時刻の最も近い支払いに当てて本人分のみ算出。split_overrides / split_share を優先。
//   §5 手入力との重複排除：PayPay CSV と同日同額、または同日の割り勘本人分と同額の手入力は二重計上しない。

import fs from "node:fs";
import path from "node:path";

export const LEDGER_START = "2026-04-01";

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? ""));
const nfkc = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

// 資金移動・投資（カードの明細の中で消費ではないもの）
const FUNDING_RE = /チャージ|証券|投信|積立/;
const isFunding = (t) => t.funding === true || ["investment", "funding", "投資"].includes(t.kind) || FUNDING_RE.test(nfkc(t.merchant ?? t.name));

function readJson(abs) {
  try { return JSON.parse(fs.readFileSync(abs, "utf-8")); } catch { return null; }
}

// ===== PayPay の取引履歴CSV（列がずれる行があるため「取引内容」は語で探す） =====
const PAYPAY_KINDS = ["支払い", "請求書払い", "送った金額", "受け取った金額", "口座送金", "投資", "ポイント、残高の獲得", "チャージ", "期間限定ポイントの期限切れ"];
function splitCsvLine(line) {
  const out = [];
  let cur = "", q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
const yen = (s) => Number(String(s ?? "").replace(/[,円]/g, "")) || 0;

export function readPaypay(root) {
  const seen = new Set();
  const rows = [];
  let files = [];
  try { files = fs.readdirSync(root).filter((f) => /^paypay-.*\.csv$/.test(f)).sort(); } catch { return []; }
  for (const f of files) {
    const lines = fs.readFileSync(path.join(root, f), "utf-8").replace(/^\uFEFF/, "").split(/\r?\n/).slice(1);
    for (const line of lines) {
      const c = splitCsvLine(line);
      const m = String(c[0]).match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2})/);
      const k = c.findIndex((x) => PAYPAY_KINDS.includes(x));
      if (!m || k < 0) continue;
      // 支払いとそのポイント付与が同じ取引番号になるため、番号と種類の組で重複を落とす
      const kind = c[k];
      const id = c[c.length - 1];
      if (seen.has(`${id}|${kind}`)) continue;
      seen.add(`${id}|${kind}`);
      rows.push({ date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4], kind, who: c[k + 1], amount: kind === "受け取った金額" || kind === "ポイント、残高の獲得" ? yen(c[2]) : yen(c[1]), id });
    }
  }
  return rows;
}

// ===== カード明細：現在の data.json と過去のスナップショットをマージ =====
export function cardItemsFromData(data, snapshots = []) {
  const versions = [...snapshots.map((s) => s.data), data].filter(Boolean).reverse(); // 新しい順
  const byDate = new Map();
  const edge = new Map();
  for (const v of versions) {
    const list = [...(v.transactions ?? v.recent ?? [])].filter((t) => isDate(t.date));
    if (!list.length) continue;
    const lo = list.reduce((m, t) => (t.date < m ? t.date : m), list[0].date);
    const days = new Map();
    for (const t of list) days.set(t.date, [...(days.get(t.date) ?? []), t]);
    for (const [d, ts] of days) {
      if (d > lo || v.transactions) {
        if (!byDate.has(d)) byDate.set(d, ts);
      } else if (!edge.has(d) || edge.get(d).length < ts.length) {
        edge.set(d, ts);
      }
    }
  }
  for (const [d, ts] of edge) if (!byDate.has(d)) byDate.set(d, ts);
  return [...byDate.values()].flat();
}

function cardKey(name) {
  const c = String(name ?? "");
  if (c.includes("三井住友")) return "smbc";
  if (c.includes("JCB") || c.includes("JAL")) return "jcb";
  if (c.includes("楽天")) return "rakuten";
  if (c.includes("Paidy")) return "paidy";
  return "def";
}

// ===== サブスクの補完実績（§2）=====
// subscriptions.json の charges（または data.json の subscription_charges）から読み込む
export function subscriptionCharges(root, data) {
  const subs = readJson(path.join(root, "subscriptions.json"));
  const itemsByKey = new Map((subs?.items ?? []).filter((x) => x?.key).map((x) => [x.key, x]));
  const seen = new Set();
  const out = [];
  for (const raw of [...(subs?.charges ?? []), ...(data?.subscription_charges ?? [])]) {
    if (!isDate(raw?.date) || !(Number(raw.amount) > 0)) continue;
    const k = `${raw.key ?? raw.merchant}|${raw.month ?? raw.date.slice(0, 7)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const meta = raw.key ? itemsByKey.get(raw.key) : null;
    const patterns = raw.patterns?.length ? raw.patterns : (meta?.merchant_patterns ?? []);
    const card = raw.card ?? meta?.card ?? "";
    out.push({ ...raw, card, patterns });
  }
  return out;
}

const dayNum = (d) => Date.parse(`${d}T00:00:00Z`) / 86400000;
const upper = (s) => nfkc(s).toUpperCase();
// カード明細の側に同じ課金があるか：同じ月（か7日以内）で店名パターン一致、または同じカード・5日以内・金額差5%以内
export function cardHasCharge(cards, c) {
  const pats = (c.patterns ?? []).map(upper).filter(Boolean);
  const month = c.month ?? c.date.slice(0, 7);
  const amt = Number(c.amount);
  const ck = cardKey(c.card);
  return cards.some((x) => {
    const near = Math.abs(dayNum(x.date) - dayNum(c.date));
    if ((x.date.slice(0, 7) === month || near <= 7) && pats.some((p) => upper(x.name).includes(p))) return true;
    return ck !== "def" && x.key === ck && near <= 5 && Math.abs(x.gross - amt) * 100 <= amt * 5;
  });
}

// ===== 明細を1本に統合 =====
//   item: { date, time, name, gross, own, back, src, key, via, cat, share?, memo? }
//   src：card / paypay / suica / bank / manual / other　key：色　via：画面に出す払い方
export function dailyLedger(root, data, snapshots = [], start = LEDGER_START) {
  const mf = readJson(path.join(root, "mf_daily.json")) ?? { last: {}, items: [] };
  const last = { card: mf.last?.card ?? "", other: mf.last?.other ?? "", manual: mf.last?.manual ?? mf.last?.paypay ?? "" };
  const spends = [];
  const backs = [];
  const on = (d) => isDate(d) && d >= start;

  // PayPay：取引履歴CSV
  const paypay = readPaypay(root).filter((p) => on(p.date));
  const ppKey = (date, amount) => `${date}|${amount}`;
  const ppSeen = new Set(paypay.filter((p) => p.kind !== "受け取った金額").map((p) => ppKey(p.date, -p.amount))
    .concat(paypay.filter((p) => p.kind === "受け取った金額" || p.kind === "ポイント、残高の獲得").map((p) => ppKey(p.date, p.amount))));
  const memos = new Map();

  // 家計簿サービスの日次実績（§2：カードは速報メール区間より前、Suica・口座・手入力）
  for (const r of mf.items ?? []) {
    if (!on(r.date)) continue;
    const manual = r.ch === "manual" || r.ch === "paypay";
    // §5 手入力のうち PayPay CSV と同じ取引は CSV 側を採用し、メモだけ引き継ぐ
    if (manual && ppSeen.has(ppKey(r.date, r.amount))) {
      if (r.memo) memos.set(ppKey(r.date, r.amount), r.memo);
      continue;
    }
    const acc = String(r.acc ?? "");
    const src = r.ch === "card" ? "card" : manual ? "manual" : /Suica/i.test(acc) ? "suica" : "bank";
    const key = src === "card" ? cardKey(acc) : src;
    const via = src === "card" ? acc.replace(/\s*\(.*\)$/, "") : src === "manual" ? "手入力" : src === "suica" ? "Suica" : acc;
    if (r.amount < 0) spends.push({ date: r.date, time: "", name: nfkc(r.name) || "（内容なし）", gross: -r.amount, src, key, via, cat: r.cat, memo: r.memo ?? "" });
    else if (r.amount > 0) backs.push({ date: r.date, time: "", who: nfkc(r.name), amount: r.amount, via });
  }

  // カード速報・確定メール集計（家計簿サービスの実績最終日より後だけ）
  let cardEnd = last.card;
  for (const t of cardItemsFromData(data, snapshots)) {
    if (!on(t.date) || t.date <= last.card || isFunding(t)) continue;
    const amount = Number(t.amount) || 0;
    if (amount <= 0) continue;
    const share = t.split_share != null ? Number(t.split_share) : null;
    spends.push({ date: t.date, time: t.time ?? "", name: nfkc(t.merchant) || "（店名なし）", gross: amount, src: "card", key: cardKey(t.card), via: String(t.card ?? "").replace(/\(.*\)$/, ""), share });
    if (t.date > cardEnd) cardEnd = t.date;
  }

  // §2 サブスクの補完：カードの速報に出ない／遅れて出る課金をサブスク台帳の実績で補う（カード明細があれば二重排除）
  const cardSpends = spends.filter((x) => x.src === "card");
  for (const c of subscriptionCharges(root, data)) {
    if (!on(c.date) || c.date <= last.card || cardHasCharge(cardSpends, c)) continue;
    spends.push({
      date: c.date,
      time: "",
      name: nfkc(c.merchant) || "サブスク",
      gross: Number(c.amount),
      src: "card",
      key: cardKey(c.card),
      via: String(c.card ?? "").replace(/\(.*\)$/, ""),
      cat: "通信・サブスク",
      sub: c.key ?? "",
      provisional: Boolean(c.provisional),
      memo: c.provisional ? "領収書から暫定計上・カード確定版で置換予定" : "サブスク台帳から補完（カード速報に出ない課金）",
    });
  }

  const ppSpendRefs = new Map();
  for (const p of paypay) {
    if (p.kind === "受け取った金額") backs.push({ date: p.date, time: p.time, who: p.who, amount: p.amount, via: "PayPay" });
    else if (p.kind === "支払い" || p.kind === "請求書払い" || p.kind === "送った金額") {
      const memo = memos.get(ppKey(p.date, -p.amount)) ?? "";
      const name = p.kind === "送った金額" ? `${p.who}へ送金` : nfkc(p.who).split(" - ")[0];
      const item = { date: p.date, time: p.time, name, gross: p.amount, src: "paypay", key: "paypay", via: "PayPay", cat: p.kind === "送った金額" ? "交際" : null, memo };
      spends.push(item);
      const rk = ppKey(p.date, p.amount);
      ppSpendRefs.set(rk, [...(ppSpendRefs.get(rk) ?? []), item]);
    }
  }
  const paypayIds = new Set(paypay.map((p) => p.id));
  const ppTo = readPaypay(root).reduce((m, p) => (p.date > m ? p.date : m), "");

  // カード外の買い物（manual_purchases。PayPay CSV と重複する取引は持ち主の原則で除外）
  const ppMatched = new Set();
  for (const p of data?.manual_purchases ?? []) {
    if (!on(p.date) || (p.tx_id && paypayIds.has(p.tx_id)) || p.auto === "paypay-csv") continue;
    const amt = Number(p.amount) || 0;
    if (/PayPay/i.test(String(p.pay ?? ""))) {
      const csvHit = (ppSpendRefs.get(ppKey(p.date, amt)) ?? []).find((x) => !ppMatched.has(x));
      if (csvHit) {
        ppMatched.add(csvHit);
        if (!csvHit.memo && p.merchant) csvHit.memo = nfkc(p.merchant);
        continue;
      }
    }
    spends.push({ date: p.date, time: "", name: nfkc(p.merchant) || "（内容なし）", gross: amt, src: "other", key: "def", via: p.pay ?? "手入力" });
  }

  // 申告による割り勘本人分（split_overrides）
  const usedOverrides = new Set();
  for (const o of data?.split_overrides ?? []) {
    const amt = Number(o.amount);
    const share = Number(o.share);
    const already = spends.find((x) => !usedOverrides.has(x) && x.date === o.date && x.gross === amt && x.share === share);
    if (already) { usedOverrides.add(already); continue; }
    const hit = spends.find((x) => !usedOverrides.has(x) && x.date === o.date && x.gross === amt && x.share == null);
    if (hit) { hit.share = share; usedOverrides.add(hit); }
  }

  // §3 分割払い：毎月の支払いを引き落とし日の消費として計上
  for (const p of data?.installments ?? []) {
    if (!on(p.date)) continue;
    spends.push({ date: p.date, time: "", name: nfkc(p.merchant) || "分割払い", gross: Number(p.amount) || 0, src: "card", key: cardKey(p.card), via: String(p.card ?? "").replace(/\(.*\)$/, ""), cat: "分割払い" });
  }

  const { items, loose } = settle(spends, backs);
  // §5 手入力の行が同じ日の割り勘の本人分と同額なら二重計上を防ぐ（名前を支払い側へ写す）
  const kept = items.filter((m) => {
    if (m.src !== "manual") return true;
    const twin = items.find((x) => x !== m && x.src !== "manual" && x.date === m.date && (x.back > 0 || x.share != null) && x.own === m.gross && !x.twin);
    if (!twin) return true;
    twin.twin = m.name;
    return false;
  });
  return { items: kept, loose, coverage: { card: cardEnd, paypay: ppTo, other: last.other, manual: last.manual }, start };
}

const minutes = (t) => {
  const m = String(t ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const prevDay = (d) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

// 割り勘の対象外（Suica・送金・サブスク・ネット通販・後払い引き落とし）
const SOLO_RE = /ANTHROPIC|OPENAI|GOOGLE|APPLE|アツプル|AMAZON|NETFLIX|SPOTIFY|YOUTUBE|ヤフ|Yahoo/i;
const canShare = (s) => s.src !== "suica" && !String(s.name).endsWith("へ送金") && !["通信・サブスク", "後払い・中身不明のカード"].includes(s.cat) && !SOLO_RE.test(s.name);

// 戻ってきたお金を支払いに当てる（同日→前日、時刻の最も近いもの、同日かつ時刻ありは3時間以内）
export function settle(spends, backs) {
  const items = spends.map((s) => ({ ...s, back: 0, room: s.share != null ? Math.max(0, s.gross - s.share) : s.gross }));
  const byDate = new Map();
  for (const it of items) byDate.set(it.date, [...(byDate.get(it.date) ?? []), it]);
  const loose = [];
  const sorted = [...backs].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  for (const b of sorted) {
    let hit = null;
    for (const d of [b.date, prevDay(b.date)]) {
      const bm0 = minutes(b.time);
      const cands = (byDate.get(d) ?? []).filter((s) => {
        if (!canShare(s) || s.room - s.back < b.amount) return false;
        const sm = minutes(s.time);
        return d !== b.date || bm0 == null || sm == null || Math.abs(sm - bm0) <= 180;
      });
      if (!cands.length) continue;
      const bm = d === b.date ? minutes(b.time) : null;
      const score = (s) => {
        const sm = minutes(s.time);
        return bm != null && sm != null ? Math.abs(sm - bm) : 100000 - (s.room - s.back) / 1e6;
      };
      hit = cands.reduce((m, s) => (score(s) < score(m) ? s : m));
      break;
    }
    if (hit) {
      hit.back += b.amount;
      (hit.backs ??= []).push(b);
    } else loose.push(b);
  }
  for (const it of items) it.own = it.share != null ? it.share : it.gross - it.back;
  return { items, loose };
}

// 日ごとに集計
export function byDay(ledger) {
  const days = new Map();
  const get = (d) => {
    if (!days.has(d)) days.set(d, { date: d, total: 0, items: [], loose: [] });
    return days.get(d);
  };
  for (const it of ledger.items) {
    const day = get(it.date);
    day.items.push(it);
    day.total += it.own;
  }
  for (const b of ledger.loose) {
    const day = get(b.date);
    day.loose.push(b);
    // PayPay の受け取りは立て替えの戻りとして消費額から差し引く（§4）
    if (b.via === "PayPay") day.total -= b.amount;
  }
  for (const day of days.values()) day.items.sort((a, b) => b.own - a.own || String(a.time).localeCompare(String(b.time)));
  return days;
}
