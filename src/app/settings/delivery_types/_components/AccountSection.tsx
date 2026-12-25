"use client";

import { LogOut, X } from "lucide-react";
import { useRef, useState } from "react";
import { useSupabaseSession } from "@/app/_hooks/useSupabaseSession";
import type { LogoutResult } from "@/app/_lib/auth/logoutLocal";

// 遷移が起きず、再試行できる結果
const RECOVERABLE_MESSAGES: Partial<Record<LogoutResult, string>> = {
  retry:
    "ログアウトできませんでした。もう一度お試しいただくか、ページを再読み込みしてください。",
  // 別のセッションでログイン済み
  stale:
    "ログイン状態が更新されたため、ログアウトを中止しました。続ける場合はもう一度お試しください。",
  // 前回のSDK呼び出しが未完了
  busy: "前回のログアウト処理がまだ完了していません。しばらくしてからもう一度お試しいただくか、ページを再読み込みしてください。",
};

export function AccountSection() {
  const { logout } = useSupabaseSession();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState("");

  // 開閉はネイティブdialogの状態に任せる。処理中は閉じない
  const requestClose = () => {
    if (!isPending) dialogRef.current?.close();
  };

  const handleLogout = async () => {
    if (isPending) return;

    setIsPending(true);
    setError("");

    let result: LogoutResult;
    try {
      result = await logout();
    } catch {
      result = "retry";
    }

    // 成功・partial・unknownは遷移や表示切替が行われるため、処理中のままにする。
    // それ以外は遷移が起きないので、メッセージを出して処理中を解除する
    const message = RECOVERABLE_MESSAGES[result];
    if (message) {
      setError(message);
      setIsPending(false);
    }
  };

  return (
    <section aria-labelledby="account-heading" className="mt-6">
      <h2
        id="account-heading"
        className="mb-2 text-xs font-bold text-muted-foreground"
      >
        アカウント
      </h2>

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            setError("");
            dialogRef.current?.showModal();
          }}
          className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-bold text-red-600"
        >
          <LogOut size={18} aria-hidden="true" />
          ログアウト
        </button>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="logout-dialog-title"
        aria-describedby="logout-dialog-description"
        onCancel={(event) => {
          // Escは処理中だけ止める。それ以外はブラウザ標準で閉じる
          if (isPending) event.preventDefault();
        }}
        onClose={(event) => {
          // cancelを止めてもブラウザによっては反復Escで閉じるため、処理中は開き直す
          if (isPending) {
            event.currentTarget.showModal();
          } else {
            // 全ての閉じる経路で、元のログアウトボタンへフォーカスを戻す
            triggerRef.current?.focus();
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) requestClose();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border-0 bg-white p-0 text-foreground shadow-xl backdrop:bg-black/50"
      >
        <div className="relative px-5 pb-5 pt-5 text-left">
          <button
            type="button"
            aria-label="閉じる"
            disabled={isPending}
            onClick={requestClose}
            className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-gray-100 text-gray-500 disabled:opacity-50"
          >
            <X size={16} aria-hidden="true" />
          </button>

          <h2
            id="logout-dialog-title"
            className="pr-10 text-lg font-extrabold"
          >
            ログアウトしますか？
          </h2>
          <p
            id="logout-dialog-description"
            className="mt-2 text-sm text-muted-foreground"
          >
            再度利用するにはログインが必要です。
          </p>

          {error && (
            <p role="alert" className="mt-3 text-sm font-bold text-red-600">
              {error}
            </p>
          )}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              disabled={isPending}
              onClick={requestClose}
              className="flex-1 rounded-xl border border-border bg-white py-3 text-sm font-bold disabled:opacity-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={handleLogout}
              className="flex-1 rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {isPending ? "ログアウト中..." : error ? "再試行" : "ログアウト"}
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
