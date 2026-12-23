import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  MonthlyGoalInput,
  monthlyGoalSchema,
} from "@/app/_lib/validation/monthlyGoal";
import { formatMonthLabel } from "@/app/_lib/monthlyGoal";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";
import { useForm } from "react-hook-form";
import { X } from "lucide-react";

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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const clearLinkRef = useRef<HTMLButtonElement>(null);
  const retryClearRef = useRef<HTMLButtonElement>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<MonthlyGoalInput>({
    resolver: zodResolver(monthlyGoalSchema),
    defaultValues: {
      targetAmount: goal.targetAmount ?? undefined,
    },
  });

  const isBusy = isSubmitting || isClearing;
  const targetMonthLabel = formatMonthLabel(goal.targetMonth);

  // 未設定のときだけ、参考として直近の目標金額を表示する
  const recentGoal = goal.targetAmount === null ? goal.recentGoal : null;

  // ネイティブdialogをモーダルとして開く。背景の操作無効化・Tabの閉じ込め・閉じた後のフォーカス復帰はブラウザが行う。
  // 開いた直後は金額欄にフォーカスする（StrictModeで2回実行されても二重に開かない）
  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog !== null && !dialog.open) {
      dialog.showModal();
    }

    setFocus("targetAmount");
  }, [setFocus]);

  // 閉じるとdialogが開く前のフォーカス位置へ戻し、nativeのcloseイベントで親が閉じる
  const closeDialog = () => dialogRef.current?.close();

  // 確認画面から編集画面に戻る。入力中の内容はフォームに保持されたまま
  const backToEdit = () => {
    setClearError("");
    // 解除リンクは隠れているため、表示に反映してからフォーカスを戻す
    flushSync(() => setView("edit"));
    clearLinkRef.current?.focus();
  };

  // Escキー。処理中は閉じず、確認画面では編集画面に戻す（それ以外はブラウザの標準動作で閉じる）
  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (isBusy) {
      event.preventDefault();
    } else if (view === "confirm") {
      event.preventDefault();
      backToEdit();
    }
  };

  // 背景（dialog自身）のクリック。処理中は閉じず、確認画面では編集画面に戻す
  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget || isBusy) {
      return;
    }

    if (view === "confirm") {
      backToEdit();
    } else {
      closeDialog();
    }
  };

  // フォーム送信時に handleSubmit を生成して呼ぶ（render中にコールバックを作らない）
  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    void handleSubmit(async (values) => {
      setSubmitError("");

      try {
        await onSubmit(values);
        closeDialog();
      } catch (error) {
        setSubmitError(
          error instanceof Error ? error.message : "目標の保存に失敗しました",
        );
      }
    })(event);
  };

  // 解除失敗後、再有効化された再試行ボタンにフォーカスを戻す
  useEffect(() => {
    if (view === "confirm" && clearError !== "" && !isClearing) {
      retryClearRef.current?.focus();
    }
  }, [view, clearError, isClearing]);

  const openClearConfirm = () => {
    setClearError("");
    setView("confirm");
  };

  // 解除を確定する。成功したときだけ閉じ、失敗したら確認画面内に表示して再試行できるようにする
  const submitClear = async () => {
    // クリックはstate更新が反映されてから次の操作を受け付けるため、stateだけで二重送信を防げる
    if (isClearing) {
      return;
    }

    setIsClearing(true);
    setClearError("");

    try {
      await onClear();
      closeDialog();
    } catch (error) {
      setClearError(
        error instanceof Error ? error.message : "目標設定の解除に失敗しました",
      );
    } finally {
      setIsClearing(false);
    }
  };

  return (
    // dialog自体を画面全体の背景にし、パネルは内側のdivに分ける（背景クリックの判定用）
    <dialog
      ref={dialogRef}
      onCancel={handleCancel}
      onClose={onClose}
      onClick={handleBackdropClick}
      aria-labelledby={
        view === "edit" ? "monthly-goal-modal-title" : "monthly-goal-clear-title"
      }
      aria-describedby={
        view === "confirm" ? "monthly-goal-clear-description" : undefined
      }
      aria-busy={isBusy}
      className="m-0 h-full max-h-none w-full max-w-none items-center justify-center bg-transparent p-4 backdrop:bg-black/35 open:flex"
    >
      <div className="max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 shadow-xl">
      {/* 確認画面の間も、入力中の内容を保持するため編集画面は閉じずに隠す */}
      <div hidden={view !== "edit"}>
        <div className="mb-2 flex items-center justify-between gap-4">
          <h2 id="monthly-goal-modal-title" className="text-lg font-extrabold">
            目標金額の設定
          </h2>
          <button
            type="button"
            onClick={closeDialog}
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

        <form onSubmit={submitForm} noValidate className="space-y-4">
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
              {errors.targetAmount.message}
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
              onClick={closeDialog}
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
        <div>
          <div className="mb-2 flex items-center justify-between gap-4">
            <h2 id="monthly-goal-clear-title" className="text-lg font-extrabold">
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
            {/* 誤って解除しないよう、表示時はキャンセルにフォーカスする */}
            <button
              type="button"
              onClick={backToEdit}
              disabled={isClearing}
              autoFocus
              className="rounded-xl border border-border bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"
            >
              キャンセル
            </button>
            <button
              ref={retryClearRef}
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
      </div>
    </dialog>
  );
};
