// DBに保存されている月間目標1件分（targetMonthは "YYYY-MM"）
// targetAmount が null の行は「解除」を表す有効な行
export type MonthlyGoalRecord = {
  targetMonth: string;
  targetAmount: number | null;
  version: number;
};

// 参考表示専用の、当月より前の直近の目標金額
export type RecentMonthlyGoal = {
  targetMonth: string;
  targetAmount: number;
};

// 対象月に有効な月間目標の解決結果
// sourceMonth / version は、解決に使った行の月と版（行がなければ null）
export type ResolvedMonthlyGoal = {
  targetMonth: string;
  targetAmount: number | null;
  sourceMonth: string | null;
  version: number | null;
  recentGoal: RecentMonthlyGoal | null;
};

// 金額の設定、または設定の解除のどちらか一方
export type MonthlyGoalChange = { targetAmount: number } | { clear: true };

// 当月の行として保存する値
export type MonthlyGoalValues = {
  targetAmount: number | null;
};
