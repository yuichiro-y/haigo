"use client";

import Link from "next/link";
import { MobileNavigation } from "../_components/Navigation/MobileNavigation";
import { useFetch } from "../_hooks/useFetch";
import { DashboardResponse } from "../_types/dashboard";
import { format, parseISO } from "date-fns";
import { ja } from "date-fns/locale";
import { StatisticsSummaryCard } from "../_components/Statistics/StatisticsSummaryCard";
import { useState } from "react";
import { MonthlyGoalModal } from "../_components/Modal/MonthlyGoalModal";
import {
  DASHBOARD_ENDPOINT,
  StaleGoalError,
  getStaleGoalNotice,
  useMonthlyGoalEditor,
} from "@/app/_hooks/useMonthlyGoalEditor";
import type { ResolvedMonthlyGoal } from "../_types/monthlyGoal";
import { Pencil, Sparkles, Trophy } from "lucide-react";

export default function DashboardContent() {
  // モーダルを開いた時点の目標（月と版を保持する）。閉じている間は null
  const [modalGoal, setModalGoal] = useState<ResolvedMonthlyGoal | null>(null);
  const [goalNotice, setGoalNotice] = useState("");

  // ダッシュボードデータを取得する（キャッシュは本人ごとに分ける）
  const {
    data,
    error,
    isLoading,
    refetch,
    userId,
  } = useFetch<DashboardResponse>(DASHBOARD_ENDPOINT, { userScoped: true });

  const { saveAmount, clearGoal } = useMonthlyGoalEditor({
    endpoint: DASHBOARD_ENDPOINT,
    userId,
    goal: data?.monthlyGoal,
    dashboardDate: data?.today,
    refetch,
  });

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p className="text-sm text-muted-foreground">読み込み中...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p
          className="w-full max-w-md rounded-xl border border-destructive/30 bg-card px-4 py-3 text-sm text-destructive shadow-sm"
          role="alert"
        >
          {error instanceof Error
            ? error.message
            : "情報の取得に失敗しました"}
        </p>
      </main>
    );
  }

  if (data === undefined) {
    return null;
  }

  const { monthlyTargetAmount, monthlyAchievementRate, monthlyRemainingAmount } = data;
  const goalSurplus =
    monthlyTargetAmount === null ? null : data.monthlyRevenue - monthlyTargetAmount;
  const isGoalAchieved = goalSurplus !== null && goalSurplus >= 0;
  const goalProgress = Math.min(100, Math.max(0, monthlyAchievementRate ?? 0));

  const openGoalModal = (goal: ResolvedMonthlyGoal) => {
    setGoalNotice("");
    setModalGoal(goal);
  };

  return (
    <>
      <main className="min-h-screen bg-background px-4 pb-28 sm:px-6 md:pb-10">
        <div className="mx-auto w-full max-w-7xl space-y-3 md:space-y-4">
          {/* ページヘッダー */}
          <header className="pt-4 md:pt-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">{format(parseISO(data.today), "yyyy年M月d日（eee）",{ locale: ja })}</p>
                <h1 className="mt-1 text-xl font-extrabold tracking-tight">ダッシュボード</h1>
              </div>
              <div>
                <p className="rounded-full border border-orange-200 bg-secondary px-3 py-1 text-xs font-bold text-accent-foreground">{data.monthlyOperatingDays} 日稼働</p>
              </div>
            </div>
          </header>

          {/* 今日の記録 */}
          {data.todaySummary === null ? (
            <section className="flex min-h-40 flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-orange-300 bg-secondary px-4 py-6 text-center">
              <p className="text-sm font-semibold text-muted-foreground">今日の記録はまだありません</p>
              <Link href="/daily_record" className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2">
                今日の記録を入力する
              </Link>
            </section>
          ) : (
            <section className="relative isolate overflow-hidden rounded-2xl bg-linear-to-br from-orange-500 to-orange-600 p-5 text-white shadow-md before:absolute before:-top-10 before:-right-8 before:-z-10 before:size-32 before:rounded-full before:bg-white/10 after:absolute after:-right-12 after:-bottom-16 after:-z-10 after:size-40 after:rounded-full after:bg-white/5">
              <div className="flex justify-between gap-4">
                <p className="text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">
                  今日の収益：¥{data.todaySummary.totalRevenue.toLocaleString("ja-JP")}
                </p>
                <Link href="/daily_record" aria-label="今日の記録を編集" className="inline-block size-8 rounded-full bg-black/15 p-2 font-semibold hover:bg-black/25 focus-visible:outline-2 focus-visible:outline-offset-2">
                  <Pencil size={15} aria-hidden="true" />
                </Link>
              </div>
              <p className="mt-2 text-sm font-semibold">
                配達個数：{data.todaySummary.totalQuantity.toLocaleString("ja-JP")} 個
              </p>

              {data.previousSummary !== null &&
                data.revenueDifference !== null && (
                  <p className="mt-1 text-xs font-medium">
                    前回({format(
                      parseISO(data.previousSummary.workDate),
                      "M月d日",
                      )})比：
                    {data.revenueDifference.toLocaleString("ja-JP", {
                      style: "currency",
                      currency: "JPY",
                      signDisplay: "always",
                    })}
                  </p>
                )}
            </section>
          )}

          {/* 今月の目標 */}
          <section
            className={`rounded-2xl border bg-card p-4 shadow-sm sm:p-6 ${
              isGoalAchieved
                ? "border-amber-300 bg-[linear-gradient(to_top_left,white,var(--color-amber-50))]"
                : "border-border"
            }`}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-1">
              <h2 className={`text-lg font-extrabold sm:text-xl ${isGoalAchieved ? "text-yellow-900" : ""}`}>今月の目標</h2>
              <button
                type="button"
                onClick={() => openGoalModal(data.monthlyGoal)}
                aria-label={monthlyTargetAmount === null ? "今月の目標を設定" : "今月の目標を編集"}
                className={`flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 ${isGoalAchieved ? "text-yellow-700 bg-yellow-100" : ""}`}
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
            </div>
            {goalNotice && (
              <p role="alert" className="mt-2 text-xs font-semibold text-destructive">
                {goalNotice}
              </p>
            )}
            <div className="mt-2">
              <p className="text-sm font-semibold text-muted-foreground">今月の売上</p>
              <p className={`text-[clamp(1.875rem,8vw,3.5rem)] leading-tight font-extrabold tracking-tight break-words tabular-nums ${isGoalAchieved ? "text-accent-foreground" : ""}`}>
                ¥{data.monthlyRevenue.toLocaleString("ja-JP")}
              </p>
            </div>

            {monthlyTargetAmount === null ? (
              <button
                type="button"
                onClick={() => openGoalModal(data.monthlyGoal)}
                className="mt-4 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                目標を設定
              </button>
            ) : monthlyAchievementRate !== null && (
              <div className="mt-1 sm:mt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums">
                  <p className={`text-sm font-semibold sm:text-base ${isGoalAchieved ? "text-yellow-900" : ""}`}>
                    目標 ¥{monthlyTargetAmount.toLocaleString("ja-JP")}
                  </p>
                  <p className={`ml-auto text-lg font-extrabold sm:text-xl ${isGoalAchieved ? "text-amber-500" : ""}`}>
                    {Math.floor(monthlyAchievementRate).toLocaleString("ja-JP")}%
                  </p>
                </div>
                <div
                  role="progressbar"
                  aria-label="今月の目標の進捗"
                  aria-valuenow={goalProgress}
                  aria-valuetext={`${Math.floor(monthlyAchievementRate)}%`}
                  className="mt-1 h-2.5 overflow-hidden rounded-full bg-border"
                >
                  <div
                    className={`h-full rounded-full motion-safe:transition-[width] ${isGoalAchieved ? "bg-amber-400" : "bg-primary"}`}
                    style={{ width: `${goalProgress}%` }}
                  />
                </div>
                {!isGoalAchieved && monthlyRemainingAmount !== null && (
                  <p className="mt-1 text-right text-sm font-semibold text-muted-foreground sm:text-base">
                    あと <span className="text-lg font-extrabold tabular-nums sm:text-xl">¥{monthlyRemainingAmount.toLocaleString("ja-JP")}</span>
                  </p>
                )}
                {isGoalAchieved && goalSurplus !== null && (
                  <div className="rounded-2xl bg-yellow-100 p-2 mt-4 flex items-center gap-3 text-amber-950">
                    <div className="relative shrink-0 px-2 text-yellow-900" aria-hidden="true">
                      <Trophy className="size-8 sm:size-10" />
                      <Sparkles className="absolute -top-1 -right-1 size-4 text-amber-600" />
                    </div>
                    <div>
                      <p className="text-base	text-yellow-900 font-extrabold sm:text-lg">今月の目標達成！</p>
                      {goalSurplus > 0 && (
                        <p className="mt-0.5 text-sm font-medium text-yellow-700">
                          目標を ¥{goalSurplus.toLocaleString("ja-JP")} 上回りました！
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 今月の統計 */}
          <div className="grid grid-cols-3 gap-2 md:gap-3">
            <StatisticsSummaryCard
              label="今週の売上"
              value={`¥${data.weeklyRevenue.toLocaleString("ja-JP")}`}
              sub="日曜〜今日"
            />
            <StatisticsSummaryCard
              label="今月の配達個数"
              value={`${data.monthlyQuantity.toLocaleString("ja-JP")}個`}
              sub="今月1日〜今日"
            />
            <StatisticsSummaryCard
              label="今月の日平均"
              value={`¥${Math.floor(data.monthlyAverageRevenue).toLocaleString("ja-JP")}`}
              sub={`稼働${data.monthlyOperatingDays}日`}
            />
          </div>

          <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <h2 className="px-4 py-3 text-sm font-bold">最近の記録</h2>

            {data.recentSummaries.length === 0 ? (
              <p className="border-t border-border px-4 py-5 text-sm text-muted-foreground">配達履歴はまだありません</p>
            ) : (
              data.recentSummaries.map((record) => (
                <div key={record.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-border px-4 py-3">
                  <p className="flex size-12 items-center justify-center rounded-full bg-secondary text-center text-xs font-bold text-accent-foreground">{format(parseISO(record.workDate), "M月d日")}</p>
                  <p className="text-sm font-semibold tabular-nums">{record.totalQuantity.toLocaleString("ja-JP")} 個</p>
                  <p className="text-base font-extrabold tabular-nums text-accent-foreground">¥{record.totalRevenue.toLocaleString("ja-JP")}</p>
                </div>
              ))
            )}
          </section>

          {modalGoal !== null && (
            <MonthlyGoalModal
              goal={modalGoal}
              onClose={() => setModalGoal(null)}
              onSubmit={async (values) => {
                try {
                  const outcome = await saveAmount(modalGoal, values.targetAmount);

                  // 保存は成功したが、最新の集計の取得に失敗した場合は区別して知らせる
                  // （保存した目標と、既存の売上から再計算した達成率・残額は表示済み）
                  if (outcome.refreshFailed) {
                    setGoalNotice("目標は保存しましたが、最新の情報の取得に失敗しました");
                  }
                } catch (saveError) {
                  if (saveError instanceof StaleGoalError) {
                    // 古い月・版のモーダルは閉じ、案内を残して最新の目標で開き直してもらう
                    setModalGoal(null);
                    setGoalNotice(getStaleGoalNotice(saveError));
                    return;
                  }

                  // 通常の保存失敗は、入力を保持したままモーダル内に表示する
                  throw saveError;
                }
              }}
              onClear={async () => {
                try {
                  const outcome = await clearGoal(modalGoal);

                  // 解除は成功したが、最新の集計の取得に失敗した場合は区別して知らせる
                  if (outcome.refreshFailed) {
                    setGoalNotice("目標設定を解除しましたが、最新の情報の取得に失敗しました");
                  }
                } catch (clearError) {
                  if (clearError instanceof StaleGoalError) {
                    // 古い月・版のモーダルは閉じ、案内を残して最新の目標で開き直してもらう
                    setModalGoal(null);
                    setGoalNotice(getStaleGoalNotice(clearError));
                    return;
                  }

                  // 通常の解除失敗は、確認画面内に表示して再試行できるようにする
                  throw clearError;
                }
              }}
            />
          )}

        </div>
      </main>
      <MobileNavigation />
    </>
  );
}
