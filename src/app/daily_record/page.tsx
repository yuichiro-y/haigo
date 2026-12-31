"use client";

import { useFetch } from "@/app/_hooks/useFetch";
import { DeliveryType } from "@/app/_lib/validation/deliveryType";
import { DailyRecord } from "@/app/_lib/validation/dailyRecord";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  CreateDailyRecordInput,
  UpdateDailyRecordInput,
} from "@/app/_lib/validation/dailyRecord";
import { authFetch } from "@/app/_lib/api/authFetch";
import { DailyRecordForm } from "../_components/DailyRecord/DailyRecordForm";
import {
  cacheSavedDailyRecord,
  getDailyRecordKey,
} from "../_components/DailyRecord/dailyRecordItems";
import { useSWRConfig } from "swr";
import { MobileNavigation } from "@/app/_components/Navigation/MobileNavigation";
import { useRouter, useSearchParams } from "next/navigation";
import { addDays, format, parseISO, subDays } from "date-fns";
import { ja } from "date-fns/locale"
import { DateNavigationButton } from "../_components/Button/DateNavigationButton";

function DailyRecordContent() {
  // 日本時間の今日を、日次記録APIが受け取るYYYY-MM-DD形式にする
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
  }).format(new Date());

  const router = useRouter();
  const searchParams = useSearchParams();
  const dateFromUrl = searchParams.get("date");
  const targetDate = dateFromUrl ?? today;

  // 入力欄に表示する配送サイズを、非表示も含めて全て取得する（設定画面と同じキー）
  // 非表示サイズのうち、この記録に存在するものだけをフォーム側で表示する
  const {
    data: deliveryTypes,
    error: deliveryTypesError,
    isLoading: isDeliveryTypesLoading,
  } = useFetch<DeliveryType[]>("/api/delivery_types");

  // 今日の保存済み記録を取得する。未登録の場合はnullが返る
  const {
    data: dailyRecord,
    error: dailyRecordError,
    isLoading: isDailyRecordLoading,
  } = useFetch<DailyRecord | null>(getDailyRecordKey(targetDate));

  // 保存開始時の日付のキーへ反映するために使う
  const { mutate } = useSWRConfig();

  // 保存・更新の結果を画面へ表示するために保持する
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  // 保存中に日付を移動した場合、移動先の画面へ結果を出さないために最新の日付を保持する
  const latestTargetDate = useRef(targetDate);

  useEffect(() => {
    latestTargetDate.current = targetDate;
  }, [targetDate]);

  // 配送サイズと今日の記録を取得している間はフォームを表示しない
  if (isDailyRecordLoading || isDeliveryTypesLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p className="text-sm text-muted-foreground">読み込み中...</p>
      </main>
    );
  }

  // どちらかの取得に失敗した場合は、先に見つかったエラーを表示する
  if (dailyRecordError || deliveryTypesError) {
    const fetchError = dailyRecordError ?? deliveryTypesError;

    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p
          className="w-full max-w-md rounded-xl border border-destructive/30 bg-card px-4 py-3 text-sm text-destructive shadow-sm"
          role="alert"
        >
          {fetchError instanceof Error
            ? fetchError.message
            : "情報の取得に失敗しました"}
        </p>
      </main>
    );
  }

  // undefinedは取得未完了、nullは今日の記録が未登録という正常な状態
  if (!deliveryTypes || dailyRecord === undefined) {
    return null;
  }

  // 新しい保存処理を始める前に、前回の結果表示を消す
  const clearActionMessage = () => {
    setActionError("");
    setActionMessage("");
  };

  // 保存で返された確定結果を、保存開始時の日付のキーだけへ反映する（再取得はしない）
  // 例外: bound mutateは保存中に移動した先のキーへ書くため、日付指定のglobal mutateを使う
  const cacheSavedRecord = (saveDate: string, saved: DailyRecord) =>
    cacheSavedDailyRecord(
      (key, data, options) => mutate<DailyRecord | null>(key, data, options),
      saveDate,
      saved,
    );

  // 未登録の日次記録をPOSTで新規作成する。成功時は確定した記録、失敗時はnullを返す
  const handleCreate = async (values: CreateDailyRecordInput) => {
    clearActionMessage();
    const saveDate = values.workDate;

    try {
      const created = await authFetch<DailyRecord>("/api/daily_records", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      await cacheSavedRecord(saveDate, created);

      if (latestTargetDate.current === saveDate) {
        setActionMessage("今日の記録を保存しました");
      }
      return created;
    } catch (createError) {
      if (latestTargetDate.current === saveDate) {
        setActionError(
          createError instanceof Error
            ? createError.message
            : "今日の記録の保存に失敗しました",
        );
      }
      return null;
    }
  };

  // 保存済みの日次記録をID指定のPATCHで更新する。成功時は確定した記録、失敗時はnullを返す
  const handleUpdate = async (id: string, values: UpdateDailyRecordInput) => {
    clearActionMessage();
    const saveDate = targetDate;

    try {
      const updated = await authFetch<DailyRecord>(`/api/daily_records/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      await cacheSavedRecord(saveDate, updated);

      if (latestTargetDate.current === saveDate) {
        setActionMessage("今日の記録を更新しました");
      }
      return updated;
    } catch (updateError) {
      if (latestTargetDate.current === saveDate) {
        setActionError(
          updateError instanceof Error
            ? updateError.message
            : "今日の記録の更新に失敗しました",
        );
      }
      return null;
    }
  };

  // フォームが基準にしている記録があるかどうかで、POSTとPATCHを振り分ける
  const handleSave = async (
    target: DailyRecord | null,
    values: UpdateDailyRecordInput,
  ) => {
    if (target) {
      return handleUpdate(target.id, values);
    }

    return handleCreate({
      ...values,
      workDate: targetDate,
    });
  };

  const handlePreviousDay = () => {
    const previousDay = subDays(parseISO(targetDate), 1);

    clearActionMessage();
    router.replace(
      `/daily_record?date=${format(previousDay, "yyyy-MM-dd")}`,
      { scroll: true },
    );
  };

  const handleNextDay = () => {
    const nextDay = addDays(parseISO(targetDate), 1);

    clearActionMessage();
    router.replace(
      `/daily_record?date=${format(nextDay, "yyyy-MM-dd")}`,
      { scroll: true },
    );
  };

  return (
    <>
      <main className="min-h-screen bg-background px-3 pb-28 sm:px-6">
        <div className="mx-auto w-full max-w-[470px]">
          <header className="sticky top-0 z-20 -mx-3 mb-2 pt-4 pb-2 flex items-center justify-between border-b border-border bg-background">
            <DateNavigationButton
              direction="previous"
              label="前日の記録を表示"
              onClick={handlePreviousDay}
            />

            <div className="text-center">
              <h1 className="text-sm font-bold">
                {targetDate === today ? "今日の記録" : "配達履歴"}
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {format(
                  parseISO(targetDate),
                  targetDate === today ? "yyyy年M月d日" : "yyyy年M月d日（EEE）",
                  { locale: ja },
                )}
              </p>
            </div>

            <DateNavigationButton
              direction="next"
              label="翌日の記録を表示"
              onClick={handleNextDay}
            />
          </header>

          {actionError && (
            <p
              className="mb-3 rounded-xl border border-destructive/30 bg-card px-4 py-3 text-sm text-destructive shadow-sm"
              role="alert"
            >
              {actionError}
            </p>
          )}

          {actionMessage && (
            <p
              className="mb-3 rounded-xl border border-border bg-card px-4 py-3 text-sm text-[var(--chart-green)] shadow-sm"
              role="status"
            >
              {actionMessage}
            </p>
          )}

          <DailyRecordForm
            key={targetDate}
            deliveryTypes={deliveryTypes}
            dailyRecord={dailyRecord}
            onSave={handleSave}
          />
        </div>
      </main>
      <MobileNavigation />
    </>
  );
}

export default function DailyRecordPage() {
  return (
    <Suspense fallback={<p>読み込み中...</p>}>
      <DailyRecordContent />
    </Suspense>
  );
}
