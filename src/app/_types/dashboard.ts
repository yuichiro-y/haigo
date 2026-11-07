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
};