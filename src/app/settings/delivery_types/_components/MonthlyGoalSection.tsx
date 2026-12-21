"use client";

import { useState } from "react";
import { ChevronRight, CircleAlert, CircleCheck } from "lucide-react";
import { MonthlyGoalModal } from "@/app/_components/Modal/MonthlyGoalModal";
import { useMonthlyGoal } from "@/app/settings/delivery_types/_hooks/useMonthlyGoal";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";

// 設定画面の月間目標設定セクション
export const MonthlyGoalSection = () => {
  const {
    goal,
    error,
    isLoading,
    isSaving,
    notice,
    noticeIsError,
    clearNotice,
    submitAmount,
    submitClear,
  } = useMonthlyGoal();
  // モーダルを開いた時点の目標（月と版を保持する）
  const [modalGoal, setModalGoal] = useState<ResolvedMonthlyGoal | null>(null);

  const renderBody = () => {
    if (isLoading) {
      return (
        <p className="px-4 py-3 text-sm text-muted-foreground">読み込み中...</p>
      );
    }

    if (goal === undefined) {
      return (
        <p role="alert" className="px-4 py-3 text-sm text-destructive">
          {error instanceof Error
            ? error.message
            : "月間目標の取得に失敗しました"}
        </p>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={() => {
            clearNotice();
            setModalGoal(goal);
          }}
          disabled={isSaving}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left disabled:opacity-50"
        >
          <span className="text-sm font-bold">今月の目標金額</span>
          <span className="flex items-center gap-1 text-sm font-bold tabular-nums text-muted-foreground">
            {goal.targetAmount === null
              ? "未設定"
              : `¥${goal.targetAmount.toLocaleString("ja-JP")}`}
            <ChevronRight size={16} aria-hidden="true" />
          </span>
        </button>

        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          設定した金額は翌月以降も引き継がれます。
        </p>
      </>
    );
  };

  return (
    <section aria-labelledby="monthly-goal-settings-heading" className="mt-6">
      <p className="mb-2 text-xs font-bold text-muted-foreground">
        月間目標設定
      </p>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <h2 id="monthly-goal-settings-heading" className="sr-only">
          月間目標設定
        </h2>
        {renderBody()}
      </div>

      {notice && (
        <div
          role={noticeIsError ? "alert" : "status"}
          className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
            noticeIsError
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-orange-200 bg-orange-50 text-orange-700"
          }`}
        >
          {noticeIsError ? (
            <CircleAlert size={18} aria-hidden="true" />
          ) : (
            <CircleCheck size={18} aria-hidden="true" />
          )}
          {notice}
        </div>
      )}

      {modalGoal !== null && (
        <MonthlyGoalModal
          goal={modalGoal}
          onClose={() => setModalGoal(null)}
          // 競合は通知に残して正常終了するため、モーダルは閉じて開き直してもらう。
          // それ以外の失敗は例外のまま、入力を保持したままモーダル内に表示する
          onSubmit={(values) =>
            submitAmount(
              modalGoal,
              values.targetAmount,
              "今月の目標金額を保存しました",
            )
          }
          onClear={() => submitClear(modalGoal, "目標設定を解除しました")}
        />
      )}
    </section>
  );
};
