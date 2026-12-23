import assert from "node:assert/strict";
import test from "node:test";
import { calculateAchievementRate, getJstDate } from "../src/app/_lib/monthlyGoal";

test("達成率は整数の境界で1ポイント過小にならず、小数も保持する", () => {
  assert.equal(calculateAchievementRate(87000, 300000), 29);
  assert.equal(Math.floor(calculateAchievementRate(86999, 300000)!), 28);
  assert.equal(calculateAchievementRate(301, 200), 150.5);
  assert.equal(calculateAchievementRate(0, 200), 0);
  assert.equal(calculateAchievementRate(100, null), null);
  assert.equal(calculateAchievementRate(100, 0), null);
});

test("日本時間の午前0時に集計日が変わる（月内と年越し）", () => {
  assert.equal(getJstDate(new Date("2026-12-13T14:59:59Z")), "2026-12-13");
  assert.equal(getJstDate(new Date("2026-12-13T15:00:00Z")), "2026-12-14");
  assert.equal(getJstDate(new Date("2026-12-31T15:00:00Z")), "2027-01-01");
});
