// scripts/make-demo-data.js — ポートフォリオ公開用の架空デモデータを決定論的に生成する。
// 複数カード・投信積立（資金移動）・サブスク補完・分割払い・割り勘の戻り・Suica・PayPay・手入力など、
// すべての集計経路と重複排除ルールが画面に現れる構成を demo/ 配下へ出力する。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEMO_DIR = path.join(ROOT, "demo");
fs.mkdirSync(DEMO_DIR, { recursive: true });

const transactions = [
  // 2026-11（mf_daily.json のカード実績最終日 2026-11-15 より後＝速報メール集計区間）
  { date: "2026-11-16", time: "12:30", merchant: "ベーカリーカフェ", amount: 1180, card: "三井住友カード" },
  { date: "2026-11-17", time: "18:45", merchant: "スーパーマーケット中央", amount: 3420, card: "三井住友カード" },
  { date: "2026-11-18", time: "09:00", merchant: "SBI証券 投信積立", amount: 20000, card: "三井住友カード", kind: "investment" },
  { date: "2026-11-19", time: "14:20", merchant: "ブックストア駅前", amount: 2640, card: "楽天カード" },
  { date: "2026-11-20", time: "10:15", merchant: "CLOUD STORAGE 2TB", amount: 1300, card: "楽天カード" },
  { date: "2026-11-21", time: "19:05", merchant: "ドラッグストア南口", amount: 1860, card: "三井住友カード" },
  { date: "2026-11-22", time: "19:10", merchant: "居酒屋さくら", amount: 12000, card: "三井住友カード" },
  { date: "2026-11-24", time: "08:12", merchant: "モバイルSuica チャージ", amount: 3000, card: "三井住友カード", funding: true },
  { date: "2026-11-25", time: "13:40", merchant: "コーヒーロースタリー", amount: 890, card: "JALカード(JCB)" },
  { date: "2026-11-27", time: "20:15", merchant: "スーパーマーケット中央", amount: 4150, card: "三井住友カード" },
  { date: "2026-11-29", time: "15:30", merchant: "アパレルショップ西口", amount: 6800, card: "楽天カード" },
  // 2026-12（進行中の月：デモ基準日 2026-12-08 まで）
  { date: "2026-12-01", time: "12:20", merchant: "定食屋ひまわり", amount: 1120, card: "三井住友カード" },
  { date: "2026-12-03", time: "18:50", merchant: "スーパーマーケット中央", amount: 3680, card: "三井住友カード" },
  { date: "2026-12-05", time: "16:10", merchant: "家電量販店オンライン", amount: 5400, card: "楽天カード" },
  { date: "2026-12-06", time: "11:45", merchant: "ブックストア駅前", amount: 1980, card: "JALカード(JCB)" },
  { date: "2026-12-07", time: "19:20", merchant: "ドラッグストア南口", amount: 1420, card: "三井住友カード" },
];

const data = {
  demo_today: "2026-12-08",
  updated_at: "2026-12-08",
  bank: {
    total: 148500,
    as_of: "2026-12-08",
    accounts: [
      { name: "引き落とし口座", balance: 148500 },
    ],
  },
  income: [
    {
      name: "奨学金・定期入金",
      date: "2026-12-11",
      amount: 135000,
      status: "予定",
      basis: "毎月の定期入金（休業日の場合は前営業日）",
    },
    {
      name: "奨学金・定期入金",
      date: "2027-01-11",
      amount: 135000,
      status: "予定",
      basis: "毎月の定期入金（1/11は祝日のため前営業日 1/8 へ調整）",
    },
  ],
  planned_transfers: [
    {
      name: "定期積立・返済振替",
      date: "2026-12-11",
      amount: 25000,
      status: "予定",
      basis: "入金日に別口座へ定額振替",
    },
  ],
  withdrawals: [
    {
      company: "JALカード(JCB)",
      date: "2026-12-10",
      nominal_date: "2026-12-10",
      amount: 28400,
      status: "確定",
      basis: "10/16〜11/15 利用分の確定請求書",
    },
    {
      company: "三井住友カード",
      date: "2026-12-26",
      nominal_date: "2026-12-26",
      amount: 64200,
      status: "暫定（速報合算）",
      basis: "11月利用分の速報合算（うち投信積立 ¥20,000・タブレット分割 ¥4,200 を含む）",
      investment: 20000,
    },
    {
      company: "楽天カード",
      date: "2026-12-27",
      nominal_date: "2026-12-27",
      amount: 21800,
      status: "暫定（速報合算）",
      basis: "11月利用分の速報メール合算",
    },
    {
      company: "Paidy",
      date: "2026-12-27",
      nominal_date: "2026-12-27",
      amount: 11400,
      status: "確定",
      basis: "11月分あと払い確定請求",
    },
    {
      company: "JALカード(JCB)",
      date: "2027-01-10",
      nominal_date: "2027-01-10",
      amount: 19600,
      status: "暫定（集計中）",
      basis: "11/16〜12/15 利用分の途中集計",
    },
  ],
  outlook: {
    horizon_end: "2027-01-15",
  },
  this_month: {
    month: "2026-12",
    total: 13600,
    count: 5,
    funding_total: 0,
    by_card: [
      { card: "三井住友カード", total: 6220, count: 3, funding: 0 },
      { card: "楽天カード", total: 5400, count: 1, funding: 0 },
      { card: "JALカード(JCB)", total: 1980, count: 1, funding: 0 },
    ],
  },
  last_month: {
    month: "2026-11",
    total: 109400,
    count: 23,
    funding_total: 23000,
    by_card: [
      { card: "三井住友カード", total: 64200, count: 12, funding: 23000 },
      { card: "楽天カード", total: 21800, count: 6, funding: 0 },
      { card: "JALカード(JCB)", total: 12000, count: 3, funding: 0 },
      { card: "Paidy", total: 11400, count: 2, funding: 0 },
    ],
  },
  history: [
    {
      month: "2026-10",
      total: 118500,
      count: 25,
      funding_total: 23000,
      by_card: [
        { card: "三井住友カード", total: 58900, count: 11, funding: 23000 },
        { card: "JALカード(JCB)", total: 28400, count: 6, funding: 0 },
        { card: "楽天カード", total: 21600, count: 6, funding: 0 },
        { card: "Paidy", total: 9600, count: 2, funding: 0 },
      ],
    },
    {
      month: "2026-09",
      total: 98200,
      count: 21,
      funding_total: 20000,
      by_card: [
        { card: "三井住友カード", total: 52400, count: 10, funding: 20000 },
        { card: "JALカード(JCB)", total: 18600, count: 4, funding: 0 },
        { card: "楽天カード", total: 19400, count: 5, funding: 0 },
        { card: "Paidy", total: 7800, count: 2, funding: 0 },
      ],
    },
  ],
  transactions,
  recent: transactions.slice(-10),
  installments: [
    { date: "2026-09-28", merchant: "タブレット分割払い（2/12回）", amount: 4200, card: "三井住友カード" },
    { date: "2026-10-26", merchant: "タブレット分割払い（3/12回）", amount: 4200, card: "三井住友カード" },
    { date: "2026-11-26", merchant: "タブレット分割払い（4/12回）", amount: 4200, card: "三井住友カード" },
  ],
  split_overrides: [
    // 10/18 焼肉店 ¥18,000 のうち現金で ¥13,500 戻り、本人負担は ¥4,500
    { date: "2026-10-18", amount: 18000, share: 4500 },
  ],
  manual_purchases: [
    // PayPay CSV（11/21 ¥740）と同日同額 → 持ち主の原則で二重計上されない
    { date: "2026-11-21", merchant: "コンビニランチ", amount: 740, pay: "PayPay" },
    { date: "2026-11-25", merchant: "フリマアプリ（技術書）", amount: 2400, pay: "メルペイ" },
    { date: "2026-12-04", merchant: "町のベーカリー（現金）", amount: 680, pay: "現金" },
  ],
  notes: [
    "これは公開デモ用の架空データです（基準日：2026-12-08）。",
    "消費額は「1つの経路につき持ち主は1つ」の原則で集計し、Suicaチャージ・投信積立・割り勘の他人分を除外しています。",
    "カード引き落とし日が土日祝にあたる場合は翌営業日へ、定期入金日が土日祝にあたる場合は前営業日へ自動調整します。",
  ],
};

const mfDaily = {
  last: {
    card: "2026-11-15",
    other: "2026-12-06",
    manual: "2026-12-05",
  },
  items: [
    // 2026-09（家計簿サービスの実績）
    { date: "2026-09-05", name: "スーパーマーケット中央", amount: -4850, ch: "card", acc: "三井住友カード", cat: "食費" },
    { date: "2026-09-12", name: "家電アクセサリー店", amount: -8200, ch: "card", acc: "楽天カード", cat: "日用品" },
    { date: "2026-09-18", name: "レストラン港", amount: -6400, ch: "card", acc: "JALカード(JCB)", cat: "外食" },
    { date: "2026-09-20", name: "*入 新宿 出 渋谷", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-09-20", name: "*入 渋谷 出 新宿", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-09-28", name: "Paidy口座振替", amount: -7800, ch: "other", acc: "引き落とし口座", cat: "後払い・中身不明のカード" },

    // 2026-10（家計簿サービスの実績＋割り勘上書き対象）
    { date: "2026-10-04", name: "スーパーマーケット中央", amount: -5200, ch: "card", acc: "三井住友カード", cat: "食費" },
    { date: "2026-10-10", name: "オンライン書店", amount: -4950, ch: "card", acc: "楽天カード", cat: "教養" },
    { date: "2026-10-18", name: "焼肉だいどころ", amount: -18000, ch: "card", acc: "JALカード(JCB)", cat: "交際" },
    { date: "2026-10-21", name: "*入 新宿 出 池袋", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-10-21", name: "物販 駅前", amount: -150, ch: "other", acc: "モバイルSuica", cat: "その他" },
    { date: "2026-10-27", name: "Paidy口座振替", amount: -9600, ch: "other", acc: "引き落とし口座", cat: "後払い・中身不明のカード" },

    // 2026-11（カード実績 11/15 まで＋Suica＋Paidy＋手入力）
    { date: "2026-11-03", name: "スーパーマーケット中央", amount: -4600, ch: "card", acc: "三井住友カード", cat: "食費" },
    { date: "2026-11-08", name: "ドラッグストア南口", amount: -2350, ch: "card", acc: "楽天カード", cat: "日用品" },
    { date: "2026-11-12", name: "カフェテラス", amount: -1450, ch: "card", acc: "JALカード(JCB)", cat: "外食" },
    { date: "2026-11-15", name: "*入 新宿 出 渋谷", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-11-15", name: "*入 渋谷 出 池袋", amount: -210, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-11-15", name: "物販 駅前", amount: -150, ch: "other", acc: "モバイルSuica", cat: "その他" },
    { date: "2026-11-19", name: "古着ショップ（現金）", amount: -3800, ch: "manual", acc: "なし", cat: "衣服" },
    // 11/22 居酒屋さくらの本人分 ¥4,000 と同額の手入力 → §5 重複排除で1回だけ数え、メモを引き継ぐ
    { date: "2026-11-22", name: "サークル飲み会（自分分）", amount: -4000, ch: "manual", acc: "なし", cat: "交際" },
    { date: "2026-11-27", name: "Paidy口座振替", amount: -11400, ch: "other", acc: "引き落とし口座", cat: "後払い・中身不明のカード" },

    // 2026-12（Suica 移動）
    { date: "2026-12-03", name: "*入 新宿 出 渋谷", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-12-03", name: "*入 渋谷 出 新宿", amount: -180, ch: "other", acc: "モバイルSuica", cat: "交通" },
    { date: "2026-12-06", name: "物販 駅前", amount: -150, ch: "other", acc: "モバイルSuica", cat: "その他" },
  ],
};

const subscriptions = {
  updated_at: "2026-12-08",
  items: [
    { key: "ai-plus", name: "AIアシスタント Plus", amount: 3000, cycle: "monthly", when: "毎月10日頃", card: "三井住友カード", note: "領収書メールから補完", merchant_patterns: ["AI ASSISTANT"] },
    { key: "code-assist", name: "コード補完ツール", amount: 1500, cycle: "monthly", when: "毎月14日頃", card: "三井住友カード", note: "開発環境", merchant_patterns: ["CODE ASSIST"] },
    { key: "video-std", name: "動画配信スタンダード", amount: 1490, cycle: "monthly", when: "毎月22日頃", card: "楽天カード", note: "月額プラン", merchant_patterns: ["VIDEO STREAM"] },
    { key: "cloud-2tb", name: "クラウドストレージ 2TB", amount: 1300, cycle: "monthly", when: "毎月20日頃", card: "楽天カード", note: "バックアップ用", merchant_patterns: ["CLOUD STORAGE"] },
    { key: "music-stream", name: "音楽ストリーミング", amount: 1080, cycle: "monthly", when: "毎月25日頃", card: "JALカード(JCB)", note: "個人プラン", merchant_patterns: ["MUSIC STREAM"] },
    { key: "news-daily", name: "デジタル新聞購読", amount: 980, cycle: "monthly", when: "毎月1日頃", card: "三井住友カード", note: "電子版", merchant_patterns: ["NEWS DAILY"] },
  ],
  charges: [
    // カード速報に出ない課金 → サブスク台帳から補完
    { date: "2026-11-18", month: "2026-11", key: "ai-plus", merchant: "AIアシスタント Plus", amount: 3000, card: "三井住友カード", source: "receipt", provisional: false },
    // カード明細（11/20 CLOUD STORAGE 2TB）とパターン一致 → 自動で重複排除
    { date: "2026-11-20", month: "2026-11", key: "cloud-2tb", merchant: "クラウドストレージ 2TB", amount: 1300, card: "楽天カード", source: "receipt", provisional: false },
    // 確定版が遅れる課金 → 暫定補完として計上
    { date: "2026-11-25", month: "2026-11", key: "music-stream", merchant: "音楽ストリーミング", amount: 1080, card: "JALカード(JCB)", source: "receipt", provisional: true },
    // 12月分の補完
    { date: "2026-12-01", month: "2026-12", key: "news-daily", merchant: "デジタル新聞購読", amount: 980, card: "三井住友カード", source: "receipt", provisional: false },
  ],
};

const history = {
  coverage: "2026-09〜2026-11",
  generated_at: "2026-12-08",
  months: [
    {
      month: "2026-11",
      usage_by_method: [
        { method: "三井住友カード", usage_count: 12, usage_total: 64200, usage_basis: "速報メール合算＋投信積立" },
        { method: "楽天カード", usage_count: 6, usage_total: 21800, usage_basis: "速報メール合算" },
        { method: "JALカード(JCB)", usage_count: 3, usage_total: 12000, usage_basis: "11/1〜11/30 利用集計" },
        { method: "Paidy", usage_count: 2, usage_total: 11400, usage_basis: "11月利用確定分" },
      ],
      bills: [
        { method: "三井住友カード", amount: 64200, withdraw_date: "2026-12-28", status: "暫定（速報合算）", basis: "12/26が土曜のため翌営業日12/28引落予定" },
        { method: "楽天カード", amount: 21800, withdraw_date: "2026-12-28", status: "暫定（速報合算）", basis: "12/27が日曜のため翌営業日12/28引落予定" },
        { method: "JALカード(JCB)", amount: 28400, withdraw_date: "2026-12-10", status: "確定", basis: "10/16〜11/15 利用分の確定請求書" },
        { method: "Paidy", amount: 11400, withdraw_date: "2026-12-27", status: "確定", basis: "11月分あと払い確定請求" },
      ],
    },
    {
      month: "2026-10",
      usage_by_method: [
        { method: "三井住友カード", usage_count: 11, usage_total: 58900, usage_basis: "確定請求書" },
        { method: "JALカード(JCB)", usage_count: 6, usage_total: 28400, usage_basis: "確定請求書" },
        { method: "楽天カード", usage_count: 7, usage_total: 23400, usage_confirmed_count: 6, usage_confirmed_total: 21600, usage_basis: "確定版メール" },
        { method: "Paidy", usage_count: 2, usage_total: 9600, usage_basis: "10月利用確定分" },
      ],
      bills: [
        { method: "三井住友カード", amount: 58900, withdraw_date: "2026-11-26", status: "確定", basis: "10月利用分の確定請求書" },
        { method: "JALカード(JCB)", amount: 28400, withdraw_date: "2026-11-10", status: "確定", basis: "9/16〜10/15 利用分の確定請求書" },
        { method: "楽天カード", amount: 21600, withdraw_date: "2026-11-27", status: "確定", basis: "10月利用分の確定請求書" },
        { method: "Paidy", amount: 9600, withdraw_date: "2026-11-27", status: "確定", basis: "10月分あと払い確定請求" },
      ],
    },
    {
      month: "2026-09",
      usage_by_method: [
        { method: "三井住友カード", usage_count: 10, usage_total: 52400, usage_basis: "確定請求書" },
        { method: "JALカード(JCB)", usage_count: 4, usage_total: 18600, usage_basis: "確定請求書" },
        { method: "楽天カード", usage_count: 5, usage_total: 19400, usage_basis: "確定請求書" },
        { method: "Paidy", usage_count: 2, usage_total: 7800, usage_basis: "9月利用確定分" },
      ],
      bills: [
        { method: "三井住友カード", amount: 52400, withdraw_date: "2026-10-26", status: "確定", basis: "9月利用分の確定請求書" },
        { method: "JALカード(JCB)", amount: 18600, withdraw_date: "2026-10-13", status: "確定", basis: "10/10が土曜・10/12がスポーツの日のため10/13引落" },
        { method: "楽天カード", amount: 19400, withdraw_date: "2026-10-27", status: "確定", basis: "9月利用分の確定請求書" },
        { method: "Paidy", amount: 7800, withdraw_date: "2026-10-27", status: "確定", basis: "9月分あと払い確定請求" },
      ],
    },
  ],
};

const paypayCsv = [
  "取引日,出金金額（円）,入金金額（円）,海外出金金額,通貨,変換レート（円）,利用国,取引内容,取引先,取引方法,支払い区分,利用者,取引番号",
  "2026/11/21 12:15:00,740,-,-,-,-,-,支払い,コンビニA,PayPay残高,-,-,DEMO-PP-0001",
  "2026/11/21 12:15:00,-,7,-,-,-,-,ポイント、残高の獲得,PayPayポイント,-,-,-,DEMO-PP-0001",
  "2026/11/22 20:05:00,-,4000,-,-,-,-,受け取った金額,友人A,PayPay残高,-,-,DEMO-PP-0002",
  "2026/11/22 20:12:00,-,4000,-,-,-,-,受け取った金額,友人B,PayPay残高,-,-,DEMO-PP-0003",
  "2026/11/28 18:30:00,2200,-,-,-,-,-,送った金額,友人C,PayPay残高,-,-,DEMO-PP-0004",
  "2026/12/02 12:40:00,1150,-,-,-,-,-,支払い,カレー店スパイス,PayPay残高,-,-,DEMO-PP-0005",
  "2026/12/05 14:10:00,-,1000,-,-,-,-,受け取った金額,友人D,PayPay残高,-,-,DEMO-PP-0006",
].join("\n") + "\n";

fs.writeFileSync(path.join(DEMO_DIR, "data.json"), JSON.stringify(data, null, 2) + "\n", "utf-8");
fs.writeFileSync(path.join(DEMO_DIR, "mf_daily.json"), JSON.stringify(mfDaily, null, 2) + "\n", "utf-8");
fs.writeFileSync(path.join(DEMO_DIR, "subscriptions.json"), JSON.stringify(subscriptions, null, 2) + "\n", "utf-8");
fs.writeFileSync(path.join(DEMO_DIR, "history.json"), JSON.stringify(history, null, 2) + "\n", "utf-8");
fs.writeFileSync(path.join(DEMO_DIR, "paypay-2026-11.csv"), paypayCsv, "utf-8");

console.log("Generated demo data in:", DEMO_DIR);
