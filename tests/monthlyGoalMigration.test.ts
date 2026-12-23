import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

test("移行SQLはJST境界・排他・既存行保護・停止行作成と列削除の原子性を備える", () => {
  const sql = readFileSync(
    "prisma/migrations/20261213010000_monthly_goal_clear/migration.sql",
    "utf8",
  )
    .replace(/--.*/g, "")
    .replaceAll('"', "")
    .replace(/\s+/g, " ")
    .trim();
  assert.match(
    sql,
    /^BEGIN;.*LOCK TABLE monthly_goals.*INSERT INTO monthly_goals.*DROP COLUMN carry_forward.*COMMIT;$/i,
  );
  for (const pattern of [
    /Asia\/Tokyo/i,
    /gen_random_uuid\(\)/i,
    /updated_at/i,
    /interval '1 month'/i,
    /on conflict *\(user_id, *target_month\) do nothing/i,
    /raise exception/i,
    /target_amount is not null|target_amount > 0/i,
    /carry_forward (?:is|=) false|not (?:\w+\.)?carry_forward/i,
  ])
    assert.match(sql, pattern);
  assert.doesNotMatch(sql, /DELETE FROM|TRUNCATE|DROP TABLE|DO UPDATE/i);
});

// 適用せず、旧方式の失効月を停止行に変換した場合の期待値を検証する。
type Legacy = {
  user: string;
  month: string;
  amount: number | null;
  monthly: boolean;
};
function convert(rows: Legacy[], cutover: string) {
  if (rows.some((r) => r.month > cutover)) throw Error("未来行");
  const result = rows.slice();
  for (const row of rows) {
    if (!row.monthly || row.amount === null || row.month >= cutover) continue;
    const date = new Date(row.month + "-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth() + 1);
    const month = date.toISOString().slice(0, 7);
    if (!rows.some((r) => r.user === row.user && r.month === month))
      result.push({ ...row, month, amount: null, monthly: false });
  }
  return result;
}
const old = { user: "A", month: "2026-12", amount: 300000, monthly: true };
test("旧単月目標の年越し・履歴の空白・他人の翌月行", () => {
  const other = { ...old, user: "B", month: "2027-01", monthly: false };
  const rows = convert([old, other], "2027-04");
  assert.deepEqual(rows, [
    old,
    other,
    { ...old, month: "2027-01", amount: null, monthly: false },
  ]);
});
test("翌月の既存額・NULLを上書きせず、切替月からは自動継続", () => {
  for (const amount of [400000, null]) {
    const next = { ...old, month: "2027-01", amount };
    assert.deepEqual(convert([old, next], "2027-01"), [old, next]);
  }
  assert.deepEqual(convert([old], "2026-12"), [old]);
  assert.deepEqual(convert([{ ...old, amount: null }], "2027-05"), [
    { ...old, amount: null },
  ]);
});
test("切替時点で未来行があれば保留", () => {
  assert.throws(() => convert([old], "2026-11"), /未来行/);
});
