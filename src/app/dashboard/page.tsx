"use client";

import Link from "next/link";
import { MobileNavigation } from "../_components/Navigation/MobileNavigation";
import { useFetch } from "../_hooks/useFetch";
import { DashboardResponse } from "../_types/dashboard";
import { format, parseISO } from "date-fns";
import { ja } from "date-fns/locale";
import { StatisticsSummaryCard } from "../_components/Statistics/StatisticsSummaryCard";
import { MonthlyGoalChart } from "../_components/Dashboard/MonthlyGoalChart";

export default function DashboardContent() {

  // ダッシュボードデータを取得する
  const {
    data,
    error,
    isLoading,
  } = useFetch<DashboardResponse>("/api/dashboard");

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

  return (
    <>
      <main className="min-h-screen bg-background px-4 pb-28 sm:px-6 md:pb-10">
        <div className="mx-auto w-full max-w-7xl space-y-3 md:space-y-4">
          {/* ページヘッダー */}
          <header className="pt-4 md:pt-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">{format(new Date(), "yyyy年M月d日（eee）",{ locale: ja })}</p>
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
              <p className="text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">今日の収益：¥
                {data.todaySummary.totalRevenue.toLocaleString("ja-JP")}
              </p>
              <p className="mt-2 text-sm font-semibold">
                配達個数：{data.todaySummary.totalQuantity.toLocaleString("ja-JP")} 個
              </p>

              {data.previousSummary !== null &&
                data.revenueDifference !== null && (
                  <p className="mt-1 text-xs font-medium">
                    前回({format(
                      new Date(data.previousSummary.workDate),
                      "M月d日",
                      )})比：
                    {data.revenueDifference.toLocaleString("ja-JP", {
                      style: "currency",
                      currency: "JPY",
                      signDisplay: "always",
                    })}
                  </p>
                )}
              <Link href="/daily_record" className="mt-4 inline-block rounded-full bg-black/15 px-4 py-2 text-xs font-bold hover:bg-black/25 focus-visible:outline-2 focus-visible:outline-offset-2">
                今日の記録を編集する
              </Link>
            </section>
          )}

          {/* 今月の目標 */}
          <section className="grid items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-card p-4 shadow-sm has-[>div]:grid-cols-[auto_minmax(0,1fr)] sm:p-5 [&>div]:col-start-1 [&>div]:row-start-2 [&>div]:row-span-3 [&>div]:[zoom:.7] sm:[&>div]:[zoom:.75] has-[>div]:[&>p]:col-start-2">
            <h2 className="col-span-full mb-1 text-sm font-bold">今月の目標</h2>
            <p className="text-lg font-extrabold tracking-tight tabular-nums sm:text-2xl">
              現在の売上：¥{data.monthlyRevenue.toLocaleString("ja-JP")}
            </p>

            {data.monthlyTargetAmount === null ? (
              <p className="text-sm text-muted-foreground">今月の目標は未設定です</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                目標：¥{data.monthlyTargetAmount.toLocaleString("ja-JP")}
              </p>
            )}

            {data.monthlyRemainingAmount !== null && (
              <p className="text-sm font-bold text-accent-foreground">
                目標まであと ¥
                {data.monthlyRemainingAmount.toLocaleString("ja-JP")}
              </p>
            )}

            {data.monthlyAchievementRate !== null && (
              <MonthlyGoalChart achievementRate={data.monthlyAchievementRate} />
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



        </div>
      </main>
      <MobileNavigation />
    </>
  );
}
