import assert from "node:assert/strict";
import test from "node:test";
import { getJstMonth, resolveGoal } from "../src/app/_lib/monthlyGoal";
import { monthlyGoalSchema } from "../src/app/_lib/validation/monthlyGoal";

test("初回は未設定、参考額も参照元もなし", () => {
  assert.deepEqual(resolveGoal("2026-12", null, null), {
    targetMonth: "2026-12",
    targetAmount: null,
    sourceMonth: null,
    version: null,
    recentGoal: null,
  });
});

const history = [
  { targetMonth: "2026-12", targetAmount: 300000, version: 1 },
  { targetMonth: "2027-03", targetAmount: 400000, version: 1 },
  { targetMonth: "2027-05", targetAmount: null, version: 1 },
  { targetMonth: "2027-08", targetAmount: 350000, version: 1 },
];

for (const [month, expected] of [
  ["2026-12", 300000],
  ["2027-01", 300000],
  ["2027-02", 300000],
  ["2027-03", 400000],
  ["2027-04", 400000],
  ["2027-05", null],
  ["2027-06", null],
  ["2027-07", null],
  ["2027-08", 350000],
  ["2029-12", 350000],
] as const) {
  test(month + " 未アクセス・解除・再登録後も対象月の履歴を維持", () => {
    const latest = history.filter((r) => r.targetMonth <= month).at(-1) ?? null;
    const reference = { targetMonth: "2027-03", targetAmount: 400000 };
    const goal = resolveGoal(month, latest, reference);
    assert.equal(goal.targetAmount, expected);
    assert.equal(goal.sourceMonth, latest?.targetMonth);
    assert.deepEqual(goal.recentGoal, expected === null ? reference : null);
  });
}

test("JSTの年越しと月替わり", () => {
  assert.equal(getJstMonth(new Date("2026-12-31T14:59:59.999Z")), "2026-12");
  assert.equal(getJstMonth(new Date("2026-12-31T15:00:00Z")), "2027-01");
  assert.equal(getJstMonth(new Date("2028-02-29T15:00:00Z")), "2028-03");
});

for (const targetAmount of [
  1,
  300000,
  2147483647,
  undefined,
  null,
  "",
  0,
  -1,
  1.5,
  2147483648,
]) {
  test("目標入力 " + JSON.stringify(targetAmount), () => {
    const result = monthlyGoalSchema.safeParse({
      targetMonth: "2026-12",
      targetAmount,
    });
    assert.equal(
      result.success,
      [1, 300000, 2147483647].some((n) => n === targetAmount),
    );
  });
}

for (const targetMonth of ["2026-13", "2026-00", "2026-1", "invalid"]) {
  test("年月を拒否 " + targetMonth, () => {
    assert.equal(
      monthlyGoalSchema.safeParse({ targetMonth, targetAmount: 1 }).success,
      false,
    );
  });
}
