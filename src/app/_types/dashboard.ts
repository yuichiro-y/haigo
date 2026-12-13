import type { ResolvedMonthlyGoal } from "./monthlyGoal";

export type TodaySummary = {
  id: string;
  workDate: string;
  totalQuantity: number;
  totalRevenue: number;
};

export type DashboardResponse = {
  todaySummary: TodaySummary | null;
  previousSummary: {
    workDate: string;
    totalRevenue: number;
  } | null;
  revenueDifference: number | null;
  weeklyRevenue: number;
  monthlyQuantity: number;
  monthlyRevenue: number;
  monthlyOperatingDays: number;
  monthlyAverageRevenue: number;
  monthlyTargetAmount: number | null;
  monthlyAchievementRate: number | null;
  monthlyRemainingAmount: number | null;
  recentSummaries: {
    id: string;
    workDate: string;
    totalQuantity: number;
    totalRevenue: number;
  }[];
  today: string;
  targetMonth: string;
  monthlyGoal: ResolvedMonthlyGoal;
};