import { z } from "zod";

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
// 目標金額の上限（DBのINTEGERの上限と同じ）
export const MAX_TARGET_AMOUNT = 2147483647;

const targetAmountSchema = z.number().int().min(1).max(MAX_TARGET_AMOUNT);

// モーダルの入力（対象月と金額）の検証用
export const monthlyGoalSchema = z.object({
  targetMonth: monthSchema,
  targetAmount: targetAmountSchema,
});

export type MonthlyGoalInput = z.infer<typeof monthlyGoalSchema>;

// 保存リクエスト共通の項目。sourceMonth / version は画面が参照していた行の月と版
const saveTargetShape = {
  targetMonth: monthSchema,
  sourceMonth: monthSchema.nullable(),
  version: z.number().int().min(1).max(2147483647).nullable(),
};

// PUT /api/monthly_goals（金額の設定。0 や null は受け付けない）
export const monthlyGoalAmountRequestSchema = z.strictObject({
  ...saveTargetShape,
  targetAmount: targetAmountSchema,
});

// POST /api/monthly_goals（設定の解除）
export const monthlyGoalClearRequestSchema = z.strictObject({
  action: z.literal("clear"),
  ...saveTargetShape,
});

export type MonthlyGoalAmountRequest = z.infer<
  typeof monthlyGoalAmountRequestSchema
>;
export type MonthlyGoalClearRequest = z.infer<
  typeof monthlyGoalClearRequestSchema
>;
