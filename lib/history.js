// lib/history.js — data.json の過去版（Git履歴）から暫定→確定のずれと入金移し替えを推定する
//
// データディレクトリが Git 管理下でない場合（デモデータなど）は空配列を返して安全に動作する。

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CACHE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".cache", "kakeibo-history.json");

function defaultCompanyKey(name) {
  const c = String(name ?? "");
  if (c.includes("三井住友")) return "smbc";
  if (c.includes("JCB") || c.includes("JAL")) return "jcb";
  if (c.includes("楽天")) return "rakuten";
  if (c.includes("Paidy")) return "paidy";
  return c;
}

function prevYm(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  if (!y || !m) return "";
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function extractByCardByMonth(d) {
  const out = {};
  for (const m of [d?.this_month, d?.last_month, ...(d?.history ?? [])]) {
    if (!m?.month || out[m.month] || !Array.isArray(m.by_card)) continue;
    const by = {};
    for (const cd of m.by_card) {
      const k = defaultCompanyKey(cd.card);
      by[k] = (by[k] ?? 0) + (Number(cd.total) || 0);
    }
    out[m.month] = by;
  }
  return out;
}

const pickTx = (t) => ({
  date: t.date, time: t.time ?? "", merchant: t.merchant, amount: t.amount, card: t.card,
  ...(t.split_share != null ? { split_share: t.split_share } : {}),
  ...(t.kind ? { kind: t.kind } : {}),
});

const pick = (d) => ({
  bank: d?.bank ? { total: d.bank.total ?? null, as_of: d.bank.as_of ?? null, accounts: d.bank.accounts ?? [] } : null,
  withdrawals: (d?.withdrawals ?? []).map((w) => ({
    company: w.company, date: w.date, amount: w.amount, status: w.status ?? "",
    ...(w.nominal_date ? { nominal_date: w.nominal_date } : {}),
    ...(w.fixed_included != null ? { fixed_included: Number(w.fixed_included) || 0 } : {}),
  })),
  income: (d?.income ?? []).map((i) => ({ name: i.name, date: i.date, amount: i.amount })),
  planned_transfers: (d?.planned_transfers ?? []).map((t) => ({ name: t.name, date: t.date, amount: t.amount })),
  recent: (d?.recent ?? []).map(pickTx),
  ...(Array.isArray(d?.transactions) ? { transactions: d.transactions.map(pickTx) } : {}),
  byCardByMonth: extractByCardByMonth(d),
});

// 古い順の [{ hash, time, data }]
export function readSnapshots(root, file) {
  let log;
  try {
    log = execFileSync("git", ["-C", root, "log", "--reverse", "--format=%H %cI", "--", file], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return [];
  }
  if (!log.trim()) return [];
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, "utf-8")); } catch { /* 初回 */ }
  let changed = false;
  const out = [];
  for (const line of log.trim().split("\n").filter(Boolean)) {
    const [hash, time] = line.split(" ");
    if (!cache[hash]) {
      try {
        cache[hash] = pick(JSON.parse(execFileSync("git", ["-C", root, "show", `${hash}:${file}`], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 })));
      } catch {
        cache[hash] = null;
      }
      changed = true;
    }
    if (cache[hash]) out.push({ hash, time, data: cache[hash] });
  }
  if (changed) {
    try {
      fs.mkdirSync(path.dirname(CACHE), { recursive: true });
      fs.writeFileSync(CACHE, JSON.stringify(cache));
    } catch { /* 書けなくても表示は継続 */ }
  }
  return out;
}

const PROVISIONAL_RE = /暫定|未確定|速報|集計中|不完全|見込み/;

function fixedIncludedOf(snapData, w, cardK) {
  if (w.fixed_included != null) return Number(w.fixed_included) || 0;
  if (cardK !== "smbc" && cardK !== "rakuten") return 0;
  const byMonth = snapData?.byCardByMonth ?? extractByCardByMonth(snapData);
  const usageYm = prevYm(String(w.nominal_date ?? w.date).slice(0, 7));
  const usage = byMonth?.[usageYm]?.[cardK];
  if (usage == null) return 0;
  return Math.max(0, (Number(w.amount) || 0) - usage);
}

// 暫定・予定 → 確定 に変わった引き落としの差（確定 − 確定直前の暫定）
export function driftRecords(snapshots, isFixed, opts = {}) {
  const keyOf = opts.keyOf ?? defaultCompanyKey;
  const isTrueFixed = (status) => !PROVISIONAL_RE.test(String(status ?? "")) && Boolean(isFixed(status));
  const last = new Map();
  const done = new Set();
  const records = [];
  for (const s of snapshots) {
    for (const w of s.data?.withdrawals ?? []) {
      const cardK = keyOf(w.company);
      const ym = String(w.nominal_date ?? w.date).slice(0, 7);
      const key = `${cardK}|${ym}`;
      const amount = Number(w.amount) || 0;
      if (isTrueFixed(w.status)) {
        const prev = last.get(key);
        if (prev && !done.has(key)) {
          records.push({
            company: w.company, date: w.date, temp: prev.amount, tempStatus: prev.status,
            fixed: amount, diff: amount - prev.amount, tempFixed: prev.fixedIncluded,
          });
          done.add(key);
        }
      } else if (!done.has(key)) {
        last.set(key, { amount, status: w.status, fixedIncluded: fixedIncludedOf(s.data, w, cardK) });
      }
    }
  }
  const latestData = snapshots[snapshots.length - 1]?.data;
  const latestFixed = new Map();
  for (const w of latestData?.withdrawals ?? []) {
    if (isTrueFixed(w.status)) continue;
    const cardK = keyOf(w.company);
    const f = fixedIncludedOf(latestData, w, cardK);
    if (f > (latestFixed.get(cardK) ?? 0)) latestFixed.set(cardK, f);
  }
  for (const r of records) {
    const cardK = keyOf(r.company);
    const curFixed = latestFixed.get(cardK) ?? 0;
    const addedSince = Math.max(0, curFixed - (r.tempFixed ?? 0));
    const fixedCovered = r.diff > 0 ? Math.min(r.diff, addedSince) : 0;
    r.fixedCovered = fixedCovered;
    r.effectiveDiff = r.diff - fixedCovered;
  }
  return records;
}

export function driftByCard(records, keyOf) {
  const m = new Map();
  for (const r of records) {
    const k = keyOf(r.company);
    const v = m.get(k) ?? { sum: 0, n: 0 };
    v.sum += r.effectiveDiff ?? r.diff;
    v.n += 1;
    m.set(k, v);
  }
  return new Map([...m].map(([k, v]) => [k, { avg: Math.round(v.sum / v.n), n: v.n }]));
}

// 定期入金（奨学金など）が振込先口座から引き落とし口座へ移っているかを確認する
export function transferCheck(snapshots, latest, { since, incomeDate = (i) => i.date, outDate = (w) => w.date }) {
  const asOf = latest?.bank?.as_of;
  if (!asOf || latest.bank.total == null) return null;
  const incomes = new Map();
  for (const s of [...snapshots.map((x) => x.data), latest]) {
    for (const i of s.income ?? []) {
      if (!/奨学金|JASSO/.test(String(i.name))) continue;
      const date = incomeDate(i);
      incomes.set(date, { ...i, date });
    }
  }
  const past = [...incomes.values()].filter((i) => i.date <= asOf && i.date >= since).sort((a, b) => b.date.localeCompare(a.date));
  const inc = past[0];
  if (!inc) return null;
  const amount = Number(inc.amount) || 0;

  // 振込先口座（role: "source"）が残高一覧にある場合は残高から直接判定する
  const sourceAcc = (latest.bank.accounts ?? []).find((a) => a.role === "source");
  if (sourceAcc) {
    return { ...inc, amount, state: Number(sourceAcc.balance) >= amount * 0.8 ? "notyet" : "done", via: "振込先口座の残高" };
  }

  const pre = [...snapshots.map((x) => x.data)].reverse().find((d) => d.bank?.total != null && d.bank.as_of && d.bank.as_of < inc.date);
  if (!pre) return null;
  const outs = [...(pre.withdrawals ?? []), ...(pre.planned_transfers ?? [])]
    .filter((w) => { const d = outDate(w); return d > pre.bank.as_of && d <= asOf; })
    .reduce((s, w) => s + Math.abs(Number(w.amount) || 0), 0);
  const withoutTransfer = Number(pre.bank.total) - outs;
  const state = Number(latest.bank.total) >= withoutTransfer + amount / 2 ? "done" : "notyet";
  return { ...inc, amount, state, via: "引き落とし口座の残高推移" };
}
