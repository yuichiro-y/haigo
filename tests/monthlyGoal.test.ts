import assert from "node:assert/strict";
import test from "node:test";
import { getJstMonth, resolveGoal } from "../src/app/_lib/monthlyGoal";
import {
  monthlyGoalAmountRequestSchema,
  monthlyGoalClearRequestSchema,
  monthlyGoalSchema,
} from "../src/app/_lib/validation/monthlyGoal";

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
    const result = monthlyGoalSchema.safeParse({ targetAmount });
    assert.equal(
      result.success,
      [1, 300000, 2147483647].some((n) => n === targetAmount),
    );

    if (!result.success) {
      const issue = result.error.issues.find(
        ({ path }) => path[0] === "targetAmount",
      );
      assert.ok(issue);
      assert.match(issue.message, /[ぁ-んァ-ヶ一-龯]/u);

      if (targetAmount === 2147483648) {
        assert.match(issue.message.normalize("NFKC").replace(/[,\s]/g, ""), /2147483647/);
      }
    }
  });
}

test("フォームは年月なしで金額を受け取り、年月が渡されても結果から除外する", () => {
  const amount = { targetAmount: 300000 };

  assert.deepEqual(monthlyGoalSchema.parse(amount), amount);
  assert.deepEqual(
    monthlyGoalSchema.parse({
      ...amount,
      targetMonth: "invalid",
      sourceMonth: "2026-11",
    }),
    amount,
  );
});

for (const [method, schema, fields] of [
  ["PUT", monthlyGoalAmountRequestSchema, { targetAmount: 1 }],
  ["解除POST", monthlyGoalClearRequestSchema, { action: "clear" }],
] as const) {
  const request = {
    ...fields,
    targetMonth: "2026-12",
    sourceMonth: "2026-11",
    version: 2,
  };

  test(method + " は有効な対象月・参照元月・版を受け取る", () => {
    assert.deepEqual(schema.parse(request), request);
  });

  for (const month of ["2026-13", "2026-00", "2026-1", "invalid"]) {
    test(method + " は不正な年月を拒否する " + month, () => {
      assert.equal(
        schema.safeParse({ ...request, targetMonth: month }).success,
        false,
      );
      assert.equal(
        schema.safeParse({ ...request, sourceMonth: month }).success,
        false,
      );
    });
  }

  test(method + " は対象月または参照元月の欠落を拒否する", () => {
    assert.equal(
      schema.safeParse({
        ...fields,
        sourceMonth: request.sourceMonth,
        version: request.version,
      }).success,
      false,
    );
    assert.equal(
      schema.safeParse({
        ...fields,
        targetMonth: request.targetMonth,
        version: request.version,
      }).success,
      false,
    );
  });
}
