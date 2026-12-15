import type {
  MonthlyGoalChange,
  MonthlyGoalRecord,
  MonthlyGoalValues,
  RecentMonthlyGoal,
  ResolvedMonthlyGoal,
} from "@/app/_types/monthlyGoal";

export const MONTH_CHANGED_MESSAGE =
  "月が変わりました。最新の情報を確認して、もう一度設定してください。";

const JST_OFFSET_MILLISECONDS = 9 * 60 * 60 * 1000;

// 日本時間での日付（"YYYY-MM-DD"）を返す
export const getJstDate = (date: Date): string =>
  new Date(date.getTime() + JST_OFFSET_MILLISECONDS)
    .toISOString()
    .slice(0, 10);

// 日本時間での年月（"YYYY-MM"）を返す
export const getJstMonth = (date: Date): string =>
  getJstDate(date).slice(0, 7);

// 目標が正の値のときだけ達成率（%）を返す。それ以外は null
export const calculateAchievementRate = (
  revenue: number,
  target: number | null,
): number | null =>
  target !== null && target > 0 ? (revenue * 100) / target : null;

// "2026-12" を "2026年12月" に変換する
export const formatMonthLabel = (month: string): string => {
  const [year, monthNumber] = month.split("-");
  return `${year}年${Number(monthNumber)}月`;
};

// 対象月以前の最新1件から、対象月に有効な目標を解決する
// - 最新の行の金額をそのまま使う。金額が未設定（解除）の行も有効で、さらに過去の行は参照しない
// - 当月の有効額が未設定のときだけ、参考用に直近の金額を添える
export const resolveGoal = (
  month: string,
  latest: MonthlyGoalRecord | null,
  recentGoal: RecentMonthlyGoal | null,
): ResolvedMonthlyGoal => {
  const source = latest !== null && latest.targetMonth <= month ? latest : null;
  const targetAmount = source?.targetAmount ?? null;

  return {
    targetMonth: month,
    targetAmount,
    sourceMonth: source?.targetMonth ?? null,
    version: source?.version ?? null,
    recentGoal: targetAmount === null ? recentGoal : null,
  };
};

// 変更後に当月の行へ保存する値を返す
export const nextGoal = (change: MonthlyGoalChange): MonthlyGoalValues => {
  if ("targetAmount" in change) {
    return { targetAmount: change.targetAmount };
  }

  return { targetAmount: null };
};
