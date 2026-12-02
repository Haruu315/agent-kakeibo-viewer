// lib/data.js — データディレクトリ（既定は同梱の demo/、環境変数 KAKEIBO_DATA_DIR で差し替え可能）から読む・集計する。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { companyKey } from "./format.js";
import { dailyLedger, byDay } from "./ledger.js";
import { buildCycles, incomeDateOf, withdrawalDateOf, monthBlocks } from "./cycles.js";
import { readSnapshots, driftRecords, driftByCard, transferCheck } from "./history.js";
import { addDays } from "./jp-calendar.js";

export { buildCycles };

const PKG_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DEMO_ROOT = path.join(PKG_ROOT, "demo");
export const DATA_ROOT = process.env.KAKEIBO_DATA_DIR
  ? path.resolve(process.env.KAKEIBO_DATA_DIR)
  : DEMO_ROOT;

function readJson(abs) {
  try { return JSON.parse(fs.readFileSync(abs, "utf-8")); } catch { return null; }
}

export function readKakeibo(root = DATA_ROOT) {
  return readJson(path.join(root, "data.json"));
}

// 月別の利用・引き落とし履歴（history.json）
export function readHistory(root = DATA_ROOT) {
  return readJson(path.join(root, "history.json"));
}

// 暫定→確定のずれ（data.json の Git 履歴がある場合のみ算出）。カードごとの平均つき
const isFixedStatus = (s) => /確定/.test(String(s ?? ""));
export function driftInfo(root = DATA_ROOT, data) {
  if (!data) return { records: [], byCard: new Map() };
  const snapshots = readSnapshots(root, "data.json");
  const records = driftRecords([...snapshots, { data }], isFixedStatus);
  const byCard = driftByCard(records, companyKey);
  return { records, byCard };
}

// 定期入金の移し替え確認（振込先口座→引き落とし口座）
export function transferInfo(root = DATA_ROOT, data, today) {
  if (!data) return null;
  const snapshots = readSnapshots(root, "data.json");
  return transferCheck(snapshots, data, {
    since: addDays(data.bank?.as_of ?? today, -10),
    incomeDate: incomeDateOf,
    outDate: withdrawalDateOf,
  });
}

// ①支払った額：this_month / last_month / history を月ごとに1つにまとめて新しい順に
export function paidMonths(data) {
  if (!data) return [];
  return monthBlocks(data).filter((m) => m.total != null && !Number.isNaN(Number(m.total)));
}

export function readSubscriptions(root = DATA_ROOT) {
  const subs = readJson(path.join(root, "subscriptions.json"));
  const items = (subs?.items ?? []).filter((x) => x.cycle === "monthly" && x.amount != null)
    .sort((a, b) => Number(b.amount) - Number(a.amount));
  const total = items.reduce((t, x) => t + Number(x.amount), 0);
  return { items, total, updatedAt: subs?.updated_at ?? null };
}

// 日ごと・月ごとの消費額（消費カレンダーと同じ日次台帳から算出）
export function ledgerData(root = DATA_ROOT, data) {
  if (!data) return null;
  let ledger;
  try { ledger = dailyLedger(root, data, []); } catch { return null; }
  const days = byDay(ledger);
  const months = new Map();
  for (const [d, day] of days) {
    const ym = d.slice(0, 7);
    if (!months.has(ym)) months.set(ym, { month: ym, total: 0, routes: {} });
    const m = months.get(ym);
    m.total += day.total;
    for (const it of day.items) m.routes[it.src] = (m.routes[it.src] ?? 0) + it.own;
  }
  return { ledger, days, months };
}

// data.json を最後に更新した時刻（"12/8 09:30"）
export function dataUpdatedAt(root = DATA_ROOT) {
  try {
    const t = fs.statSync(path.join(root, "data.json")).mtime;
    const p = Object.fromEntries(new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t).map((x) => [x.type, x.value]));
    return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
  } catch { return null; }
}

export function todayJst() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date()).slice(0, 10);
}

// 基準日：環境変数 KAKEIBO_TODAY > デモデータ固有の demo_today > 当日（JST）
export function resolveToday(root = DATA_ROOT) {
  if (process.env.KAKEIBO_TODAY) return process.env.KAKEIBO_TODAY;
  const data = readKakeibo(root);
  if (data?.demo_today) return data.demo_today;
  return todayJst();
}
