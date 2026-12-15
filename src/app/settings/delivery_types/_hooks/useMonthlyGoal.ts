import {
  MONTHLY_GOAL_ENDPOINT,
  useMonthlyGoalEditor,
} from "@/app/_hooks/useMonthlyGoalEditor";
import { useFetch } from "@/app/_hooks/useFetch";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";

// 設定画面用：今月の目標の取得と保存
export const useMonthlyGoal = () => {
  const { data, error, isLoading, refetch, userId } =
    useFetch<ResolvedMonthlyGoal>(MONTHLY_GOAL_ENDPOINT, {
      userScoped: true,
    });

  const editor = useMonthlyGoalEditor({
    endpoint: MONTHLY_GOAL_ENDPOINT,
    userId,
    goal: data,
    refetch,
  });

  return { goal: data, error, isLoading, ...editor };
};
