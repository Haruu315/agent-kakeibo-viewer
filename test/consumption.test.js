// test/consumption.test.js — 同梱デモフィクスチャ（demo/）による集計ルール・入金サイクル・HTTPルートの検証
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_ROOT, readKakeibo, readSubscriptions, ledgerData, buildCycles, resolveToday } from "../lib/data.js";
import { createHandler, trusted } from "../server.js";

test("デモフィクスチャの月別消費額とサブスク月合計が期待値と一致する", () => {
  const data = readKakeibo(DEMO_ROOT);
  const ld = ledgerData(DEMO_ROOT, data);

  assert.equal(ld.months.get("2026-09")?.total, 31810);
  assert.equal(ld.months.get("2026-10")?.total, 28780);
  assert.equal(ld.months.get("2026-11")?.total, 64000);
  assert.equal(ld.months.get("2026-12")?.total, 15920);

  const subs = readSubscriptions(DEMO_ROOT);
  assert.equal(subs.items.length, 6);
  assert.equal(subs.total, 9350);
});

test("持ち主の原則：資金移動の除外・割り勘控除・サブスク補完重複排除・分割払い・PayPay重複排除が機能する", () => {
  const data = readKakeibo(DEMO_ROOT);
  const { ledger, days } = ledgerData(DEMO_ROOT, data);

  // 資金移動（投信積立・Suicaチャージ）は消費台帳に入らない
  assert.equal(ledger.items.some((x) => /投信積立|Suica チャージ/.test(x.name)), false);

  // 11/22 居酒屋さくら ¥12,000 − PayPay戻り ¥8,000 ＝ 本人分 ¥4,000。同日同額の手入力は二重計上しない
  const day1122 = days.get("2026-11-22");
  assert.equal(day1122.total, 4000);
  assert.equal(day1122.items.length, 1);
  assert.equal(day1122.items[0].back, 8000);
  assert.equal(day1122.items[0].twin, "サークル飲み会(自分分)");

  // 10/18 焼肉だいどころ ¥18,000 は split_overrides で本人分 ¥4,500
  const day1018 = days.get("2026-10-18");
  assert.equal(day1018.total, 4500);

  // サブスク補完：速報に出ない AIアシスタント Plus は補完され、カード明細にある CLOUD STORAGE は重複排除される
  assert.equal(ledger.items.filter((x) => x.name === "AIアシスタント Plus" && x.date === "2026-11-18").length, 1);
  assert.equal(ledger.items.filter((x) => x.date === "2026-11-20" && x.gross === 1300).length, 1);

  // 分割払い（タブレット分割払い）が引き落とし日に計上される
  assert.equal(ledger.items.filter((x) => x.cat === "分割払い").length, 3);

  // 11/21 PayPay ¥740 は CSV 側を採用し manual_purchases 側と二重計上しない
  const pp740 = ledger.items.filter((x) => x.date === "2026-11-21" && x.gross === 740);
  assert.equal(pp740.length, 1);
  assert.equal(pp740[0].src, "paypay");
});

test("入金サイクルと金融機関の営業日調整が正しく計算される", () => {
  const data = readKakeibo(DEMO_ROOT);
  const today = resolveToday(DEMO_ROOT);
  const c = buildCycles(data, today);

  assert.equal(today, "2026-12-08");
  assert.equal(c.left, 120100);
  assert.equal(c.nowOut, 28400);
  assert.equal(c.nextIncome, "2026-12-11");
  // 2027-01-11（成人の日）は前営業日 2027-01-08 へ調整
  assert.equal(c.followingIncome, "2027-01-08");
  // 12/26（土）・12/27（日）のカード引き落としは翌営業日 12/28（月）へ調整
  const smbc = c.next.find((x) => x.key === "smbc");
  const rakuten = c.next.find((x) => x.key === "rakuten");
  assert.equal(smbc?.date, "2026-12-28");
  assert.equal(rakuten?.date, "2026-12-28");
  assert.equal(c.nextInvest, 20000);
});

async function runReq(handler, { url = "/", method = "GET", remoteAddress = "127.0.0.1" } = {}) {
  let status = 0;
  const headers = {};
  const chunks = [];
  const req = { url, method, socket: { remoteAddress } };
  const res = {
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    writeHead(s, h = {}) {
      status = s;
      for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v;
    },
    end(buf) { if (buf) chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf))); },
  };
  await handler(req, res);
  return { status, headers, body: Buffer.concat(chunks).toString("utf-8") };
}

test("全画面・主要アセットが 200 を返し、アクセス制御が機能する", async () => {
  assert.equal(trusted("127.0.0.1"), true);
  assert.equal(trusted("100.80.1.2"), true);
  assert.equal(trusted("192.168.1.10"), false);

  const handler = createHandler({ dataRoot: DEMO_ROOT });
  const denied = await runReq(handler, { url: "/", remoteAddress: "203.0.113.5" });
  assert.equal(denied.status, 403);

  for (const p of ["/", "/calendar", "/cards", "/consumption", "/subscriptions", "/style.css", "/app.js", "/manifest.json", "/sw.js"]) {
    const res = await runReq(handler, { url: p });
    assert.equal(res.status, 200, `${p} should return 200`);
    assert.ok(res.body.length > 0, `${p} body should not be empty`);
  }

  // ズーム無効化メタタグが維持されていること
  const home = await runReq(handler, { url: "/" });
  assert.ok(home.body.includes("maximum-scale=1, user-scalable=no"));

  const missing = await runReq(handler, { url: "/not-found" });
  assert.equal(missing.status, 404);
});
