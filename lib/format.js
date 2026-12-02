// lib/format.js — 画面表示用のフォーマット・表示ルール（UIUXの一部。計算は lib/data.js 側）
export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export const e = escapeHtml;

// 12800 → "¥12,800"。null は "—"
export function fmtY(n) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  const v = Number(n);
  return `${v < 0 ? "−" : ""}¥${Math.abs(v).toLocaleString("ja-JP")}`;
}

// 符号つき："+¥120,000" / "−¥30,000"
export function signed(n) {
  return `${Number(n) >= 0 ? "+" : "−"}¥${Math.abs(Number(n)).toLocaleString("ja-JP")}`;
}

const WDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// "2026-11-27" → "11/27（金）"
export function fmtDate(d) {
  if (!d) return "";
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return String(d);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${WDAYS[t.getUTCDay()]}）`;
}

// "2026-11-27" → "11/27"
export function fmtMd(d) {
  const m = String(d ?? "").match(/^\d{4}-(\d{2})-(\d{2})/);
  return m ? `${Number(m[1])}/${Number(m[2])}` : String(d ?? "");
}

// "2026-11" → "2026年11月"
export function fmtYm(m) {
  const mm = String(m ?? "").match(/^(\d{4})-(\d{2})/);
  return mm ? `${mm[1]}年${Number(mm[2])}月` : String(m ?? "");
}

export { WDAYS };

// 日数差（UTC通し番号）
export const dayNum = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

// 会社ごとのキー（色分け・短い名前に使う。viewer の companyKey と同じ判定）
export function companyKey(name) {
  const c = String(name ?? "");
  if (c.includes("三井住友")) return "smbc";
  if (c.includes("JCB") || c.includes("JAL")) return "jcb";
  if (c.includes("楽天")) return "rakuten";
  if (c.includes("Paidy")) return "paidy";
  return "def";
}
export const CARD_NAMES = { smbc: "三井住友", jcb: "JALnavi", rakuten: "楽天", paidy: "Paidy", def: "その他" };
export const CARD_ORDER = ["smbc", "jcb", "rakuten", "paidy", "def"];
export function shortCard(card) {
  const k = companyKey(card);
  return k === "def" ? String(card ?? "") : CARD_NAMES[k];
}

// 状態文言を3つに丸める：確定／予定／暫定
export function statusKind(status) {
  const s = String(status ?? "");
  if (/暫定|未確定|速報|集計中|不完全|見込み/.test(s)) return { cls: "temp", label: "暫定" };
  if (s.includes("確定")) return { cls: "fixed", label: "確定" };
  if (s.includes("予定")) return { cls: "plan", label: "予定" };
  return s ? { cls: "plan", label: s } : null;
}

// 店名の整形
export function shopName(s, max) {
  const t = String(s ?? "（店名なし）").normalize("NFKC").replace(/\s+/g, " ").trim()
    // 「GOOGLE PLAY JAPAN」→「Google Play Japan」（大文字だけの英単語は読みにくい）
    .replace(/\b[A-Z][A-Z0-9'&.-]{2,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

// ===== 消費カレンダーの表示ルール =====
// Suicaの少額の物販（¥300以下）は駐輪代とみられる
export const isParking = (it) => it.src === "suica" && /^物販/.test(String(it.name)) && it.gross <= 300;
export const isTransport = (it) => it.src === "suica";
// Suicaの乗車「*入 新宿 出 渋谷」→「新宿→渋谷」
export function rideName(it) {
  const m = it.src === "suica" ? String(it.name).match(/^\*?入 (.+?) 出 (.+)$/) : null;
  return m ? `${m[1]}→${m[2]}` : it.name;
}
export function itemName(it) {
  return isParking(it) ? "駐輪代" : shopName(rideName(it), 22);
}

export const ROUTE_LABELS = { card: "カード", suica: "交通費（Suica）", paypay: "PayPay", bank: "口座（Paidy引き落とし等）", manual: "手入力", other: "現金・その他" };
const VIA_SHORT = { suica: "Suica", paypay: "PayPay", bank: "口座", manual: "手入力" };
export function viaLabel(it) {
  return it.src === "card" ? (CARD_NAMES[companyKey(it.via)] ?? it.via) : (VIA_SHORT[it.src] ?? it.via);
}
