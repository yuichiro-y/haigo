import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { MonthlyGoalInput, monthlyGoalSchema } from "@/app/_lib/validation/monthlyGoal";
import { formatMonthLabel } from "@/app/_lib/monthlyGoal";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";
import { useForm } from "react-hook-form";
import { X } from "lucide-react";

// 目標金額の上限（validation/monthlyGoal.ts のスキーマ・DBのINTEGERの上限と同じ）
const MAX_TARGET_AMOUNT = 2147483647;

// Tabキーの移動先にできる要素（無効な要素は含めない）
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

type Props = {
  goal: ResolvedMonthlyGoal;    // モーダルを開いた時点の目標（対象月・参照月・版を保持する）
  onClose: () => void;
  onSubmit: (values: MonthlyGoalInput) => Promise<void>; // 失敗時は例外を投げる
  onClear: () => Promise<void>; // 目標設定の解除。失敗時は例外を投げる
};

export const MonthlyGoalModal = ({
  goal,
  onClose,
  onSubmit,
  onClear,
}: Props) => {
  const [submitError, setSubmitError] = useState("");
  // 編集画面と、解除の確認画面を同じモーダル内で切り替える
  const [view, setView] = useState<"edit" | "confirm">("edit");
  const [isClearing, setIsClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  // 閉じた後にフォーカスを戻す、開く前にフォーカスされていた要素
  const [origin] = useState(() => document.activeElement);
  // state更新前の二重クリックによる、解除の二重送信を防ぐ
  const isClearingRef = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  const backdropInnerRef = useRef<HTMLDivElement>(null);
  const editViewRef = useRef<HTMLDivElement>(null);
  const confirmViewRef = useRef<HTMLDivElement>(null);
  const clearLinkRef = useRef<HTMLButtonElement>(null);
  const cancelClearRef = useRef<HTMLButtonElement>(null);
  const submitClearRef = useRef<HTMLButtonElement>(null);
  const returnToClearLinkRef = useRef(false);
  const pressedTargetRef = useRef<EventTarget | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<MonthlyGoalInput>({
    resolver: zodResolver(monthlyGoalSchema),
    defaultValues: {
      targetMonth: goal.targetMonth,
      targetAmount: goal.targetAmount ?? undefined,
    },
  });

  const isBusy = isSubmitting || isClearing;
  const targetMonthLabel = formatMonthLabel(goal.targetMonth);

  // 未設定のときだけ、参考として直近の目標金額を表示する
  const recentGoal = goal.targetAmount === null ? goal.recentGoal : null;

  // 確認画面から編集画面に戻る。入力中の内容はフォームに保持されたまま
  const backToEdit = useCallback(() => {
    returnToClearLinkRef.current = true;
    setClearError("");
    setView("edit");
  }, []);

  // 背景・Escなどの閉じる操作。処理中は何もしない
  const requestClose = useCallback(() => {
    if (isBusy) {
      return;
    }

    if (view === "confirm") {
      backToEdit();
      return;
    }

    onClose();
  }, [isBusy, view, backToEdit, onClose]);

  // Escで閉じる操作と、Tabキーのフォーカスをモーダル内に閉じ込める
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (event.isComposing) {
          return;
        }

        event.preventDefault();
        requestClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const container =
        view === "edit" ? editViewRef.current : confirmViewRef.current;

      if (container === null) {
        return;
      }

      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      // 処理中などで操作できる要素がないときは、モーダルにフォーカスを留める
      if (first === undefined || last === undefined) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }

      const active = document.activeElement;

      if (!container.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [view, requestClose]);

  // 画面の切替・処理の開始と終了に合わせてフォーカスを移す
  useEffect(() => {
    if (view === "confirm") {
      if (isClearing) {
        dialogRef.current?.focus();
      } else if (clearError) {
        submitClearRef.current?.focus();
      } else {
        // 誤って確定しないよう、最初はキャンセルにフォーカスする
        cancelClearRef.current?.focus();
      }

      return;
    }

    if (returnToClearLinkRef.current) {
      returnToClearLinkRef.current = false;
      clearLinkRef.current?.focus();
    }
  }, [view, isClearing, clearError]);

  // モーダル表示中（編集・確認画面とも）は背景ページの縦スクロールを止め、閉じる・アンマウント時に元のスタイルへ戻す
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const previous = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPaddingRight: body.style.paddingRight,
    };

    // スクロールバーが消えて表示幅が変わらないよう、その幅だけ余白を足す
    const scrollbarWidth = window.innerWidth - html.clientWidth;

    if (scrollbarWidth > 0) {
      const currentPaddingRight =
        parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${currentPaddingRight + scrollbarWidth}px`;
    }

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

    return () => {
      html.style.overflow = previous.htmlOverflow;
      body.style.overflow = previous.bodyOverflow;
      body.style.paddingRight = previous.bodyPaddingRight;
    };
  }, []);

  // モーダルが閉じられたら、開く前にフォーカスされていた要素へフォーカスを戻す
  useEffect(() => {
    const dialog = dialogRef.current;

    return () => {
      if (
        dialog !== null &&
        !dialog.isConnected &&
        origin instanceof HTMLElement
      ) {
        origin.focus();
      }
    };
  }, [origin]);

  // フォーム送信時の処理を定義
  const submitForm = handleSubmit(async (values) => {
    setSubmitError("");

    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "目標の保存に失敗しました",
      );
    }
  });

  const openClearConfirm = () => {
    if (isBusy) {
      return;
    }

    setClearError("");
    setView("confirm");
  };

  // 解除を確定する。成功したときだけ閉じ、失敗したら確認画面内に表示して再試行できるようにする
  const submitClear = async () => {
    if (isClearingRef.current) {
      return;
    }

    isClearingRef.current = true;
    setIsClearing(true);
    setClearError("");

    try {
      await onClear();
      onClose();
    } catch (error) {
      setClearError(
        error instanceof Error ? error.message : "目標設定の解除に失敗しました",
      );
    } finally {
      isClearingRef.current = false;
      setIsClearing(false);
    }
  };

  // 背景のクリック。入力欄から背景までドラッグした操作では閉じない
  const handleBackdropClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const pressed = pressedTargetRef.current;
    pressedTargetRef.current = null;

    const isBackdrop = (target: EventTarget | null) =>
      target === event.currentTarget || target === backdropInnerRef.current;

    if (!isBackdrop(event.target) || (pressed !== null && !isBackdrop(pressed))) {
      return;
    }

    requestClose();
  };

  return (
    // 下部ナビより手前に表示し、画面が低くても全体をスクロールして操作できるようにする
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-black/35"
      role="presentation"
      onMouseDown={(event) => {
        pressedTargetRef.current = event.target;
      }}
      onClick={handleBackdropClick}
    >
      <div
        ref={backdropInnerRef}
        className="flex min-h-full items-center justify-center px-4 py-8"
      >
        <section
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={
            view === "edit" ? "monthly-goal-modal-title" : "monthly-goal-clear-title"
          }
          aria-describedby={
            view === "confirm" ? "monthly-goal-clear-description" : undefined
          }
          aria-busy={isBusy}
          tabIndex={-1}
          className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl outline-none"
        >
          {/* 確認画面の間も、入力中の内容を保持するため編集画面は閉じずに隠す */}
          <div ref={editViewRef} hidden={view !== "edit"}>
            <div className="mb-2 flex items-center justify-between gap-4">
              <h2
                id="monthly-goal-modal-title"
                className="text-lg font-extrabold">
                目標金額の設定
              </h2>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                aria-label="閉じる"
                className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground disabled:opacity-50"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <p className="mb-2 text-sm text-muted-foreground">
              設定対象：{targetMonthLabel}
            </p>

            <form onSubmit={submitForm} className="space-y-4">
              <label className="block text-sm font-bold">
                目標金額
                <span className="relative mt-1 block">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-base font-normal text-muted-foreground md:text-sm"
                  >
                    ¥
                  </span>
                  <input
                    {...register("targetAmount", {
                      valueAsNumber: true,
                    })}
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    placeholder="金額を入力してください"
                    disabled={isSubmitting}
                    autoFocus
                    className="block w-full rounded-xl border-0 bg-input-background py-3 pr-4 pl-9 text-base font-normal outline-none ring-1 ring-transparent transition focus:ring-primary disabled:opacity-50 md:text-sm"
                  />
                </span>
              </label>

              <p className="text-xs text-muted-foreground">
                設定した金額は翌月以降も引き継がれます。
              </p>

              {recentGoal !== null && (
                <div className="flex flex-col items-start gap-2 rounded-xl bg-secondary px-4 py-3">
                  <p className="text-sm text-muted-foreground">
                    直近の目標金額：¥{recentGoal.targetAmount.toLocaleString("ja-JP")}（{formatMonthLabel(recentGoal.targetMonth)}）
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setValue("targetAmount", recentGoal.targetAmount, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                    disabled={isSubmitting}
                    className="shrink-0 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-50"
                  >
                    この金額を使用する
                  </button>
                </div>
              )}

              {errors.targetAmount && (
                <p role="alert" className="text-sm text-destructive">
                  目標金額は1円以上{MAX_TARGET_AMOUNT.toLocaleString("ja-JP")}円以下の整数で入力してください
                </p>
              )}

              {submitError && (
                <p role="alert" className="text-sm text-destructive">
                  {submitError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="rounded-xl border border-border bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? "保存中..." : "保存する"}
                </button>
              </div>
            </form>

            {/* 解除は保存フォームとは独立した操作。設定済みのときだけ表示する */}
            {goal.targetAmount !== null && (
              <div className="mt-4 text-center">
                <button
                  ref={clearLinkRef}
                  type="button"
                  onClick={openClearConfirm}
                  disabled={isSubmitting}
                  className="text-xs font-bold text-destructive underline-offset-2 hover:underline disabled:opacity-50"
                >
                  目標設定を解除する
                </button>
              </div>
            )}
          </div>

          {view === "confirm" && (
            <div ref={confirmViewRef}>
              <div className="mb-2 flex items-center justify-between gap-4">
                <h2
                  id="monthly-goal-clear-title"
                  className="text-lg font-extrabold">
                  目標設定を解除しますか？
                </h2>
                <button
                  type="button"
                  onClick={backToEdit}
                  disabled={isClearing}
                  aria-label="閉じる"
                  className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground disabled:opacity-50"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div
                id="monthly-goal-clear-description"
                className="mb-4 space-y-1 text-sm text-muted-foreground"
              >
                <p>今月以降の目標金額が未設定になります。</p>
                <p>過去の目標金額は変更されません。</p>
              </div>

              {clearError && (
                <p role="alert" className="mb-4 text-sm text-destructive">
                  {clearError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  ref={cancelClearRef}
                  type="button"
                  onClick={backToEdit}
                  disabled={isClearing}
                  className="rounded-xl border border-border bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"
                >
                  キャンセル
                </button>
                <button
                  ref={submitClearRef}
                  type="button"
                  onClick={submitClear}
                  disabled={isClearing}
                  className="rounded-xl bg-destructive px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isClearing ? "解除中..." : "解除する"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
