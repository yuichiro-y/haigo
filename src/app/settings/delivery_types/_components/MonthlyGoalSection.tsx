"use client";

import { useState } from "react";
import { ChevronRight, CircleAlert, CircleCheck } from "lucide-react";
import { MonthlyGoalModal } from "@/app/_components/Modal/MonthlyGoalModal";
import {
  StaleGoalError,
  getStaleGoalNotice,
} from "@/app/_hooks/useMonthlyGoalEditor";
import { useMonthlyGoal } from "@/app/settings/delivery_types/_hooks/useMonthlyGoal";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";

const REFRESH_FAILED_MESSAGE =
  "保存しました。ただし、最新の情報の取得に失敗しました";

const CLEAR_REFRESH_FAILED_MESSAGE =
  "解除しました。ただし、最新の情報の取得に失敗しました";

// 設定画面の月間目標設定セクション
export const MonthlyGoalSection = () => {
  const { goal, error, isLoading, isSaving, saveAmount, clearGoal } =
    useMonthlyGoal();
  // モーダルを開いた時点の目標（月と版を保持する）
  const [modalGoal, setModalGoal] = useState<ResolvedMonthlyGoal | null>(null);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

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
            setActionError("");
            setActionMessage("");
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

      {(actionError || actionMessage) && (
        <div
          role={actionError ? "alert" : "status"}
          className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
            actionError
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-orange-200 bg-orange-50 text-orange-700"
          }`}
        >
          {actionError ? (
            <CircleAlert size={18} aria-hidden="true" />
          ) : (
            <CircleCheck size={18} aria-hidden="true" />
          )}
          {actionError || actionMessage}
        </div>
      )}

      {modalGoal !== null && (
        <MonthlyGoalModal
          goal={modalGoal}
          onClose={() => setModalGoal(null)}
          onSubmit={async (values) => {
            try {
              const outcome = await saveAmount(modalGoal, values.targetAmount);

              if (outcome.refreshFailed) {
                setActionError(REFRESH_FAILED_MESSAGE);
              } else {
                setActionMessage("今月の目標金額を保存しました");
              }
            } catch (saveError) {
              if (saveError instanceof StaleGoalError) {
                // 古い月・版のモーダルは閉じ、案内を残して最新の目標で開き直してもらう
                setModalGoal(null);
                setActionMessage("");
                setActionError(getStaleGoalNotice(saveError));
                return;
              }

              // 通常の保存失敗は、入力を保持したままモーダル内に表示する
              throw saveError;
            }
          }}
          onClear={async () => {
            try {
              const outcome = await clearGoal(modalGoal);

              if (outcome.refreshFailed) {
                setActionError(CLEAR_REFRESH_FAILED_MESSAGE);
              } else {
                setActionMessage("目標設定を解除しました");
              }
            } catch (clearError) {
              if (clearError instanceof StaleGoalError) {
                // 古い月・版のモーダルは閉じ、案内を残して最新の目標で開き直してもらう
                setModalGoal(null);
                setActionMessage("");
                setActionError(getStaleGoalNotice(clearError));
                return;
              }

              // 通常の解除失敗は、確認画面内に表示して再試行できるようにする
              throw clearError;
            }
          }}
        />
      )}
    </section>
  );
};
