import { z } from "zod";

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
// 目標金額の上限（DBのINTEGERの上限と同じ）
export const MAX_TARGET_AMOUNT = 2147483647;

// 画面に表示するエラーは、原因と次の行動が分かる文にする（未入力・数字以外は同じ案内）
const targetAmountSchema = z
  .number({ message: "目標金額は1円以上の数字で入力してください。" })
  .int("目標金額は小数点を使わず、整数で入力してください。")
  .min(1, "目標金額は1円以上で入力してください。")
  .max(
    MAX_TARGET_AMOUNT,
    `目標金額は${MAX_TARGET_AMOUNT.toLocaleString("ja-JP")}円以下で入力してください。`,
  );

// モーダルの入力（金額のみ）の検証用。対象月は画面側で保持し、フォームの値には含めない
export const monthlyGoalSchema = z.object({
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
