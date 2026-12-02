// lib/jp-calendar.js — 日本の祝日と金融機関の営業日（入金日・引き落とし日の営業日調整）
//
// 祝日：固定日・ハッピーマンデー・春分/秋分（近似式・2099年まで有効）・振替休日・国民の休日。
// 金融機関の休業日：土日・祝日・12/31〜1/3。
// 奨学金（JASSO）等の定期振込：毎月11日（4月は21日・5月は16日）、休業日なら前営業日。

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const toDate = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)));
const fromDate = (t) => iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
export const addDays = (s, n) => fromDate(new Date(toDate(s).getTime() + n * 86400000));
const weekday = (s) => toDate(s).getUTCDay();

// その月の第n月曜
function nthMonday(y, m, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((8 - first) % 7) + (n - 1) * 7);
}

const cache = new Map();
export function holidays(y) {
  if (cache.has(y)) return cache.get(y);
  const base = [
    iso(y, 1, 1), nthMonday(y, 1, 2), iso(y, 2, 11), iso(y, 2, 23),
    iso(y, 3, Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))),
    iso(y, 4, 29), iso(y, 5, 3), iso(y, 5, 4), iso(y, 5, 5),
    nthMonday(y, 7, 3), iso(y, 8, 11), nthMonday(y, 9, 3),
    iso(y, 9, Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))),
    nthMonday(y, 10, 2), iso(y, 11, 3), iso(y, 11, 23),
  ];
  const set = new Set(base);
  // 国民の休日：前後が祝日の平日（9月の敬老の日と秋分の日の間など）
  for (const d of base) {
    const mid = addDays(d, 1), next = addDays(d, 2);
    if (set.has(next) && !set.has(mid) && weekday(mid) !== 0) set.add(mid);
  }
  // 振替休日：日曜の祝日の後の、最初の祝日でない日
  for (const d of [...set].sort()) {
    if (weekday(d) !== 0) continue;
    let s = addDays(d, 1);
    while (set.has(s)) s = addDays(s, 1);
    set.add(s);
  }
  cache.set(y, set);
  return set;
}

export const isHoliday = (s) => holidays(+s.slice(0, 4)).has(s);

// 金融機関の休業日：土日・祝日・年末年始（12/31〜1/3）
export function isBankHoliday(s) {
  const w = weekday(s);
  const md = s.slice(5);
  return w === 0 || w === 6 || isHoliday(s) || md === "12-31" || md === "01-02" || md === "01-03";
}

export function nextBusinessDay(s) {
  let d = s;
  while (isBankHoliday(d)) d = addDays(d, 1);
  return d;
}

export function prevBusinessDay(s) {
  let d = s;
  while (isBankHoliday(d)) d = addDays(d, -1);
  return d;
}

// "2027-01" → 定期振込日（休業日なら前営業日） "2027-01-08"
export function jassoDate(ym) {
  const m = +ym.slice(5, 7);
  const day = m === 4 ? 21 : m === 5 ? 16 : 11;
  return prevBusinessDay(`${ym}-${pad(day)}`);
}

// "2026-12" → "2027-01"
export function nextYm(ym) {
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}
