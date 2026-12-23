import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import {
  clearMonthlyGoal,
  saveMonthlyGoalAmount,
} from "@/app/_lib/api/monthlyGoal";
import { isConflictError } from "@/app/_lib/api/authFetch";
import {
  MONTH_CHANGED_MESSAGE,
  calculateAchievementRate,
  getJstDate,
  getJstMonth,
} from "@/app/_lib/monthlyGoal";
import type { DashboardResponse } from "@/app/_types/dashboard";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";

export const MONTHLY_GOAL_ENDPOINT = "/api/monthly_goals";
export const DASHBOARD_ENDPOINT = "/api/dashboard";

const STALE_REFRESH_FAILED_MESSAGE =
  "また、最新の情報の取得にも失敗しました。画面を読み込み直してください。";

// 保存は成功したが、画面の再取得に失敗した場合は refreshFailed が true になる
export type SaveOutcome = { refreshFailed: boolean };

// 月替わりや他の操作との競合で、編集を始めた時点の月・版では保存できなくなった場合のエラー。
// 入力を保持して再試行しても必ず失敗するため、呼び出し元は編集中のモーダルを閉じて、
// 最新の目標で開き直してもらう。refreshFailed は、その後の最新の情報の取得に失敗したことを表す
export class StaleGoalError extends Error {
  readonly refreshFailed: boolean;

  constructor(message: string, refreshFailed: boolean) {
    super(message);
    this.name = "StaleGoalError";
    this.refreshFailed = refreshFailed;
  }
}

// 親画面に残す案内文。最新の情報の取得に失敗した場合は、保存の失敗とは別の文として添える
export const getStaleGoalNotice = (error: StaleGoalError): string =>
  error.refreshFailed
    ? `${error.message}${STALE_REFRESH_FAILED_MESSAGE}`
    : error.message;

// 保存した目標を、ダッシュボードの既存の集計に反映する。
// 達成率と残額は、キャッシュ済みの今月の売上から再計算して整合させる
const applyGoalToDashboard = (
  current: DashboardResponse,
  saved: ResolvedMonthlyGoal,
): DashboardResponse => {
  if (saved.targetMonth !== current.targetMonth) {
    return current;
  }

  const target = saved.targetAmount;

  return {
    ...current,
    monthlyGoal: saved,
    monthlyTargetAmount: target,
    monthlyAchievementRate: calculateAchievementRate(
      current.monthlyRevenue,
      target,
    ),
    monthlyRemainingAmount:
      target !== null && target > 0
        ? Math.max(0, target - current.monthlyRevenue)
        : null,
  };
};

type EditorOptions = {
  // この画面が使っているSWRのエンドポイント
  endpoint: string;
  userId: string | null;
  // この画面に表示している目標
  goal: ResolvedMonthlyGoal | undefined;
  // この画面のデータを再取得する（失敗時は例外）
  refetch: () => Promise<unknown>;
  // ダッシュボードが集計した日本時間の日付（"YYYY-MM-DD"）。省略時は日付の変化では再取得しない
  dashboardDate?: string;
};

const AUTO_REFRESH_INTERVAL_MILLISECONDS = 30_000;

// 目標の保存と、保存後・画面復帰時・月替わり時の再取得をまとめたフック
export const useMonthlyGoalEditor = ({
  endpoint,
  userId,
  goal,
  refetch,
  dashboardDate,
}: EditorOptions) => {
  // /api/monthly_goals と /api/dashboard の両方のキャッシュを同期するため、キー固定のmutateではなくuseSWRConfigが必要
  const { mutate: mutateCache } = useSWRConfig();
  const [isSaving, setIsSaving] = useState(false);
  // 保存・解除の結果として画面に残す通知
  // isError は、通常の成功（false）と、再取得失敗・競合（true）を呼び出し元が見分けるための区別
  const [noticeState, setNoticeState] = useState({
    message: "",
    isError: false,
  });
  // 連続タップなどで、state更新前に二重送信されるのを防ぐ
  const isSavingRef = useRef(false);
  // 再取得が進行中の間は、重複して取得しない
  const isRefreshingRef = useRef(false);
  const goalMonth = goal?.targetMonth;

  // 画面に戻ったとき、および表示中の月が過ぎたときに最新の目標を取り直す
  useEffect(() => {
    const refresh = () => {
      if (isSavingRef.current || isRefreshingRef.current) {
        return;
      }

      isRefreshingRef.current = true;
      refetch()
        .catch(() => undefined)
        .finally(() => {
          isRefreshingRef.current = false;
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }

      const now = new Date();
      const isMonthChanged =
        goalMonth !== undefined && goalMonth !== getJstMonth(now);
      const isDateChanged =
        dashboardDate !== undefined && dashboardDate !== getJstDate(now);

      if (isMonthChanged || isDateChanged) {
        refresh();
      }
    }, AUTO_REFRESH_INTERVAL_MILLISECONDS);

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [goalMonth, dashboardDate, refetch]);

  // 保存結果を両画面のキャッシュに反映する
  const applySaved = async (
    saved: ResolvedMonthlyGoal,
    savedUserId: string,
  ): Promise<SaveOutcome> => {
    await mutateCache([MONTHLY_GOAL_ENDPOINT, savedUserId], saved, {
      revalidate: false,
    });

    if (endpoint === MONTHLY_GOAL_ENDPOINT) {
      // ダッシュボードのキャッシュは破棄して取り直す。
      // 保存中にダッシュボードへ移動していても、再検証されるので空白のままにならない
      await mutateCache([DASHBOARD_ENDPOINT, savedUserId], undefined, {
        revalidate: true,
      });
      return { refreshFailed: false };
    }

    // 再取得に失敗しても保存済みの目標が表示に残るよう、先に既存の集計へ反映する
    await mutateCache<DashboardResponse>(
      [DASHBOARD_ENDPOINT, savedUserId],
      (current) =>
        current === undefined ? current : applyGoalToDashboard(current, saved),
      { revalidate: false },
    );

    try {
      await refetch();
      return { refreshFailed: false };
    } catch {
      return { refreshFailed: true };
    }
  };

  // 失敗後に表示を最新に戻す。取得に失敗した場合は false
  const refreshAfterFailure = async (): Promise<boolean> => {
    try {
      await refetch();
      return true;
    } catch {
      return false;
    }
  };

  const save = async (
    snapshot: ResolvedMonthlyGoal,
    request: (expectedUserId: string) => Promise<ResolvedMonthlyGoal>,
  ): Promise<SaveOutcome> => {
    if (isSavingRef.current) {
      throw new Error("保存中です。完了するまでお待ちください");
    }

    if (userId === null) {
      throw new Error("ログインが必要です");
    }

    isSavingRef.current = true;
    setIsSaving(true);

    try {
      // 画面を開いた時点の月が過ぎている場合は、送信せずに中断する
      if (getJstMonth(new Date()) !== snapshot.targetMonth) {
        const refreshed = await refreshAfterFailure();
        throw new StaleGoalError(MONTH_CHANGED_MESSAGE, !refreshed);
      }

      let saved: ResolvedMonthlyGoal;

      try {
        saved = await request(userId);
      } catch (error) {
        // 失敗時は表示を最新に戻す
        const refreshed = await refreshAfterFailure();

        // 月替わり・版の競合は、同じ月・版では再試行しても必ず失敗するため区別して伝える
        if (isConflictError(error)) {
          throw new StaleGoalError(error.message, !refreshed);
        }

        throw error;
      }

      return await applySaved(saved, userId);
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  // 今月の目標金額を保存する。snapshot は編集を始めた時点の目標
  const saveAmount = (snapshot: ResolvedMonthlyGoal, targetAmount: number) =>
    save(snapshot, (expectedUserId) =>
      saveMonthlyGoalAmount(snapshot, targetAmount, expectedUserId),
    );

  // 今月以降の目標設定を解除する
  const clearGoal = (snapshot: ResolvedMonthlyGoal) =>
    save(snapshot, (expectedUserId) =>
      clearMonthlyGoal(snapshot, expectedUserId),
    );

  // 保存・解除の結果を通知に変換する。
  // 古い月・版の競合は通知に残して正常終了とし、呼び出し元のモーダルを閉じて開き直してもらう。
  // それ以外の失敗は例外のまま返し、入力を保持した再試行はモーダルに任せる
  const submit = async (
    action: () => Promise<SaveOutcome>,
    notices: { done: string; refreshFailed: string },
  ) => {
    try {
      const outcome = await action();

      // 保存は成功したが、最新の集計の取得に失敗した場合は区別して知らせる
      setNoticeState(
        outcome.refreshFailed
          ? { message: notices.refreshFailed, isError: true }
          : { message: notices.done, isError: false },
      );
    } catch (error) {
      if (error instanceof StaleGoalError) {
        setNoticeState({ message: getStaleGoalNotice(error), isError: true });
        return;
      }

      throw error;
    }
  };

  // successNotice は通常の成功時だけ出す文言。省略時は成功通知を出さない
  const submitAmount = (
    snapshot: ResolvedMonthlyGoal,
    targetAmount: number,
    successNotice?: string,
  ) =>
    submit(() => saveAmount(snapshot, targetAmount), {
      done: successNotice ?? "",
      refreshFailed: "目標は保存しましたが、最新の情報の取得に失敗しました",
    });

  const submitClear = (snapshot: ResolvedMonthlyGoal, successNotice?: string) =>
    submit(() => clearGoal(snapshot), {
      done: successNotice ?? "",
      refreshFailed:
        "目標設定を解除しましたが、最新の情報の取得に失敗しました",
    });

  const clearNotice = () => setNoticeState({ message: "", isError: false });

  return {
    isSaving,
    notice: noticeState.message,
    // true: 再取得失敗・競合（alert）、false: 通常の成功（status）
    noticeIsError: noticeState.isError,
    clearNotice,
    submitAmount,
    submitClear,
  };
};
