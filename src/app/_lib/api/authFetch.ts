"use client";

import { supabase } from "@/app/_lib/supabase/client";
import type { ApiErrorResponse } from "@/app/_types/api";

type AuthFetchOptions = {
  // 指定すると、ログイン中のユーザーがこのIDと一致する場合だけリクエストを送る
  expectedUserId?: string;
};

// HTTPステータスを持つエラー。409（競合）などを呼び出し側で判別するために使う
export class AuthFetchError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthFetchError";
    this.status = status;
  }
}

// 409（他の操作との競合）のエラーかどうか
export const isConflictError = (error: unknown): error is AuthFetchError =>
  error instanceof AuthFetchError && error.status === 409;

const isApiErrorResponse = (body: unknown): body is ApiErrorResponse =>
  typeof body === "object" &&
  body !== null &&
  "message" in body &&
  typeof body.message === "string";

const getMessage = (body: unknown): string | null =>
  isApiErrorResponse(body) ? body.message : null;

// authFetchは、Supabaseのセッションを使用して認証付きのfetchリクエストを行う関数です。
export const authFetch = async <T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: AuthFetchOptions = {},
): Promise<T> => {
  // Supabaseのセッションを取得する
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  // セッションが取得できない場合はエラーを投げる
  if (error || !session?.access_token) {
    throw new Error("ログインが必要です");
  }

  // 画面に表示しているユーザーと、送信時のログインユーザーが違う場合は送信しない
  if (
    options.expectedUserId !== undefined &&
    session.user.id !== options.expectedUserId
  ) {
    throw new Error(
      "ログイン中のアカウントが変わりました。画面を読み込み直してください",
    );
  }

  // AuthorizationヘッダーにBearerトークンを設定する
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);

  const response = await fetch(input, {
    ...init,
    headers,
  });

  if (!response.ok) {
    // JSON以外の応答でも、画面に出すメッセージを固定文言にする
    const errorBody: unknown = await response.json().catch(() => null);

    throw new AuthFetchError(
      getMessage(errorBody) ?? "リクエストに失敗しました",
      response.status,
    );
  }

  // 本文のない成功応答（204/205）だけは、従来どおり本文なしとして通す
  if (response.status === 204 || response.status === 205) {
    return response.json().catch(() => null);
  }

  // 成功したのにJSONとして読めない応答は、壊れたデータをキャッシュしないようエラーにする
  try {
    return await response.json();
  } catch {
    throw new Error("サーバーからの応答を読み取れませんでした");
  }
};
