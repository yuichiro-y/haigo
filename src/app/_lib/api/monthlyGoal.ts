"use client";

import { authFetch } from "./authFetch";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";

const MONTHLY_GOAL_PATH = "/api/monthly_goals";

// 画面が参照していた目標（対象月・参照月・版）を保存リクエストの形にする
const toSaveTarget = (goal: ResolvedMonthlyGoal) => ({
  targetMonth: goal.targetMonth,
  sourceMonth: goal.sourceMonth,
  version: goal.version,
});

const send = (method: "PUT" | "POST", body: object, expectedUserId: string) =>
  authFetch<ResolvedMonthlyGoal>(
    MONTHLY_GOAL_PATH,
    {
      method,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    { expectedUserId },
  );

// 今月の目標金額を保存し、最新の解決結果を返す
export const saveMonthlyGoalAmount = (
  goal: ResolvedMonthlyGoal,
  targetAmount: number,
  expectedUserId: string,
) => send("PUT", { ...toSaveTarget(goal), targetAmount }, expectedUserId);

// 今月以降の目標設定を解除し、最新の解決結果を返す
export const clearMonthlyGoal = (
  goal: ResolvedMonthlyGoal,
  expectedUserId: string,
) => send("POST", { action: "clear", ...toSaveTarget(goal) }, expectedUserId);
