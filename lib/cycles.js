// lib/cycles.js — 入金サイクル（銀行残高・引き落とし見通し）と月ブロック集計
import { companyKey, CARD_NAMES, statusKind } from "./format.js";
import { nextBusinessDay, jassoDate, nextYm } from "./jp-calendar.js";

// 引き落としの決まり：day＝名目の日、close＝締め日（null は月末）、shift＝休業日なら翌営業日
const CARD_RULES = {
  smbc: { day: 26, close: null, shift: true },
  rakuten: { day: 27, close: null, shift: true },
  jcb: { day: 10, close: 15, shift: true },
  paidy: { day: 27, close: null, shift: false },
};

// 利用日 → 引き落としの月（名目）
function billingYm(card, date) {
  const rule = CARD_RULES[companyKey(card)];
  const ym = String(date).slice(0, 7);
  if (rule?.close && +String(date).slice(8, 10) > rule.close) return nextYm(nextYm(ym));
  return nextYm(ym);
}

// 投信積立か（データに kind が付いていればそれ、無ければ店名から判定）
const INVEST_RE = /証券|投信|積立/;
const isInvestment = (t) => t.kind === "investment" || t.kind === "投資" || INVEST_RE.test(String(t.merchant ?? "").normalize("NFKC"));

// 実際に動く日：奨学金は前営業日、カードは翌営業日
export const isJasso = (name) => /奨学金|JASSO/.test(String(name ?? ""));
export const incomeDateOf = (i) => (isJasso(i.name) && /^\d{4}-\d{2}/.test(String(i.date)) ? jassoDate(String(i.date).slice(0, 7)) : i.date);
export const withdrawalDateOf = (w) => (CARD_RULES[companyKey(w.company)]?.shift ? nextBusinessDay(String(w.date).slice(0, 10)) : w.date);

// this_month / last_month / history を月ごとに1つにまとめて新しい順に並べる
export function monthBlocks(data) {
  const byMonth = new Map();
  for (const m of [data.this_month, data.last_month, ...(data.history ?? [])]) {
    if (m?.month && !byMonth.has(m.month)) byMonth.set(m.month, m);
  }
  return [...byMonth.values()].sort((a, b) => String(b.month).localeCompare(String(a.month)));
}

// ===== 入金サイクルの計算 =====
// events：引き落とし（−）・入金（＋）・振替（−）を実際に動く日の順に並べる。同じ日は 入金→振替→引き落とし の順。
// opts.drift：カードごとの平均のずれ（Map key→{avg,n}）。暫定の引き落としに当てた見込みを出す。
export function buildCycles(data, today, opts = {}) {
  const asOf = data.bank?.as_of ?? today;
  const KIND_ORDER = { income: 0, transfer: 1, withdrawal: 2 };
  const recent = data.transactions ?? data.recent ?? [];
  const valid = (x) => /^\d{4}-\d{2}-\d{2}/.test(String(x.date ?? ""));

  const withdrawals = (data.withdrawals ?? []).filter(valid).map((x) => {
    const key = companyKey(x.company);
    const nominal = x.nominal_date ?? x.date;
    const nominalYm = String(nominal).slice(0, 7);
    const investment = x.investment != null
      ? Number(x.investment) || 0
      : recent.filter((t) => isInvestment(t) && companyKey(t.card) === key && billingYm(t.card, t.date) === nominalYm).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    return { kind: "withdrawal", name: x.company, nominal, date: withdrawalDateOf(x), amount: -Math.abs(Number(x.amount) || 0), status: x.status, basis: x.basis, key, investment };
  });
  const income = (data.income ?? []).filter(valid).map((x) => ({ kind: "income", name: x.name, nominal: x.date, date: incomeDateOf(x), amount: Math.abs(Number(x.amount) || 0), status: x.status, basis: x.basis, key: "income" }));
  const transfers = (data.planned_transfers ?? []).filter(valid).map((x) => ({ kind: "transfer", name: x.name, nominal: x.date, date: x.date, amount: -Math.abs(Number(x.amount) || 0), status: x.status, basis: x.basis, key: "transfer" }));

  const events = [...withdrawals, ...income, ...transfers]
    // 残高の時点より前の予定は、すでに残高へ反映済みとみなして外す
    .filter((x) => String(x.date) >= String(asOf))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  const incomeEvents = events.filter((x) => x.kind === "income");
  const incomeDates = [...new Set(incomeEvents.map((x) => x.date))];
  const nextIncome = incomeDates[0] ?? null;
  // 次の次の入金：データに無ければ定期入金の決まりから算出する
  const followingIncome = incomeDates[1]
    ?? (nextIncome && incomeEvents.some((x) => x.date === nextIncome && isJasso(x.name)) ? jassoDate(nextYm(nextIncome.slice(0, 7))) : null);

  const now = events.filter((x) => !nextIncome || x.date < nextIncome);
  const next = nextIncome ? events.filter((x) => x.date >= nextIncome && (!followingIncome || x.date < followingIncome)) : [];

  const bank = data.bank?.total != null ? Number(data.bank.total) : null;
  const sum = (list) => list.reduce((s, x) => s + x.amount, 0);
  const outs = (list) => list.filter((x) => x.kind === "withdrawal");
  const nowOut = -sum(outs(now));
  const left = bank == null ? null : bank + sum(now);
  const nextEnd = left == null ? null : left + sum(next);
  const invest = (list) => outs(list).reduce((s, x) => s + x.investment, 0);

  const drift = opts.drift ?? new Map();
  const driftOf = (list) => outs(list).filter((x) => statusKind(x.status)?.cls === "temp").reduce((s, x) => s + (drift.get(x.key)?.avg ?? 0), 0);
  const nowDrift = driftOf(now);
  const nextDrift = driftOf(next);

  // 決まりの上ではこのサイクルに引き落としがあるのに、データにまだ無いカード
  const cards = [...new Set(withdrawals.map((x) => x.key))].filter((k) => CARD_RULES[k]);
  const missingIn = (start, end) => {
    if (!start || !end) return [];
    const res = [];
    for (let ym = start.slice(0, 7); ym <= end.slice(0, 7); ym = nextYm(ym)) {
      for (const k of cards) {
        const r = CARD_RULES[k];
        const nominal = `${ym}-${String(r.day).padStart(2, "0")}`;
        const actual = r.shift ? nextBusinessDay(nominal) : nominal;
        if (actual < start || actual >= end || actual < asOf) continue;
        if (withdrawals.some((w) => w.key === k && String(w.nominal).slice(0, 7) === ym)) continue;
        res.push({ key: k, name: CARD_NAMES[k], date: actual });
      }
    }
    return res;
  };

  return {
    events, now, next, nextIncome, followingIncome, bank, asOf, nowOut, left, nextEnd,
    nowInvest: invest(now), nextInvest: invest(next), nowDrift, nextDrift,
    missingNow: missingIn(asOf, nextIncome),
    missingNext: missingIn(nextIncome, followingIncome),
  };
}
