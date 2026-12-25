"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { SWRConfig } from "swr";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/app/_lib/supabase/client";
import {
  INITIAL_AUTH_TRACK,
  canAssignPartialNotice,
  decideRelease,
  decideSettle,
  liveAttemptAction,
  logoutLocal,
  shouldClearUnknown,
  trackAuthEvent,
  type LogoutRaw,
  type LogoutResult,
} from "@/app/_lib/auth/logoutLocal";

const PUBLIC_PATHS = ["/login", "/sign_up"];
const isPublicPath = (path: string) => PUBLIC_PATHS.includes(path);

// ユーザーごとに新しい Map を作り、別ユーザーのキャッシュを持ち越さない
const swrConfig = { provider: () => new Map() };

// signOut + 読み戻しをUIが待つ上限。SDK呼び出し自体は中断できないので継続させる
const LOGOUT_WAIT_MS = 15000;

// SDK への signOut 呼び出し1回分。完了（遅延完了を含む）まで attemptRef に残る。
// SDK 呼び出しは中断できないため、残っている間は新たな呼び出しを重ねない。
type Attempt = {
  epoch: number; // 開始時の認証世代
  released: boolean; // UIの待機を打ち切った（SDK呼び出しは継続中）
  notified: boolean; // partial 警告を割り当て済み（重複防止）
  ui: Promise<LogoutResult>; // 待機中の呼び出しが共有するPromise
};

export type SessionContextValue = {
  // undefined: 確認中, null: 未ログイン
  session: Session | null | undefined;
  token: string | null;
  userId: string | null;
  isLoading: boolean;
  // サーバー失効未確認の通知を /login で一度だけ表示する
  partialNotice: boolean;
  logout: () => Promise<LogoutResult>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isPublic = isPublicPath(pathname);
  const [session, setSession] = useState<Session | null | undefined>(
    undefined,
  );
  const [partialNotice, setPartialNotice] = useState(false);
  // unknown 表示の原因となった認証世代。null なら表示しない
  const [unknownEpoch, setUnknownEpoch] = useState<number | null>(null);
  const isUnknown = unknownEpoch !== null;
  // UIがログアウト結果を待っている間だけ true。未ログイン遷移を保留する
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  // アプリ側の認証状態（認証世代と現在のセッション同一性）。SDKイベントから導出する
  const trackRef = useRef(INITIAL_AUTH_TRACK);
  const attemptRef = useRef<Attempt | null>(null);
  const [prevPath, setPrevPath] = useState(pathname);
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const applySession = useCallback((event: string, next: Session | null) => {
    trackRef.current = trackAuthEvent(trackRef.current, event, next);
    setSession(next);
  }, []);

  // partial 警告の割り当て。リダイレクトを許す遷移と同じ同期ブロックで呼ぶこと
  // （警告が遷移より先にコミットされる）。同一試行で一度だけ、別世代・無関係な公開ページでは付けない
  const notifyPartial = useCallback((a: Attempt) => {
    const path = pathRef.current;
    if (
      !canAssignPartialNotice({
        notified: a.notified,
        superseded: trackRef.current.epoch !== a.epoch,
        path,
        isPublic: isPublicPath(path),
      })
    ) {
      return;
    }
    a.notified = true;
    setPartialNotice(true);
  }, []);

  // /login を離れたら通知を破棄する（表示は一度だけ）
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    if (pathname !== "/login") setPartialNotice(false);
  }

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // 同期処理のみ。SDKイベントは握りつぶさず（SIGNED_OUT も含め）アプリ状態へ写す。
      // 別アカウントのセッションも捨てず画面とずらさない
      applySession(event, next);

      // 別世代の確立／SIGNED_OUT を観測したら unknown を解除する
      const { epoch } = trackRef.current;
      setUnknownEpoch((u) => (shouldClearUnknown(u, event, epoch) ? null : u));

      // UIの待機を解放済みの試行が残っている間のサインアウトは、
      // 端末は未ログインだがサーバー失効が未確認。リダイレクト前に警告を割り当てる。
      // 注: SDK は通常 signOut 完了の直前に SIGNED_OUT を通知するため、
      // 解放後にそのまま成功した場合も暫定の警告が残りうる（安全側）
      const a = attemptRef.current;
      if (event === "SIGNED_OUT" && a?.released) notifyPartial(a);
    });

    return () => data.subscription.unsubscribe();
  }, [applySession, notifyPartial]);

  // 遷移はここだけで行う。ログアウト実行中・unknown時は保留する
  useEffect(() => {
    if (!isPublic && session === null && !isLoggingOut && !isUnknown) {
      router.replace("/login");
    }
  }, [isPublic, session, isLoggingOut, isUnknown, router]);

  // BFCache対策：保護ページ離脱時に即時非表示、そのエントリの復元時のみ再読込
  useEffect(() => {
    let hiddenProtected = false;
    const onPageHide = () => {
      hiddenProtected = !isPublicPath(window.location.pathname);
      if (hiddenProtected) {
        document.documentElement.style.visibility = "hidden";
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && hiddenProtected) {
        // 読み込み完了まで非表示を維持する
        window.location.reload();
        return;
      }
      hiddenProtected = false;
      document.documentElement.style.visibility = "";
    };

    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // 既知のSDK競合（回避不能）:
  // - signOut は中断できない。別セッションが確立した後も、未開始の読み取りが
  //   新しいセッションに作用しうる。ここでは呼び出しを重ねないことだけ保証し、
  //   その結果の SIGNED_OUT は通常どおり処理する（握りつぶさない）。
  // - SDK は通常 SIGNED_OUT を signOut 完了の直前に通知する。逆順でも
  //   完了時に success なら自分でセッションを破棄する。
  const logout = useCallback((): Promise<LogoutResult> => {
    const live = attemptRef.current;
    if (live) {
      // 待機中なら共有、解放済み（SDK継続中）なら重ねず busy を返す（再試行可能）
      return liveAttemptAction(live.released) === "share"
        ? live.ui
        : Promise.resolve("busy");
    }

    const attempt = {
      epoch: trackRef.current.epoch,
      released: false,
      notified: false,
    } as Attempt; // ui は直下で代入する
    const view = () => ({
      attemptEpoch: attempt.epoch,
      epoch: trackRef.current.epoch,
      signedOut: trackRef.current.id === null,
    });

    attempt.ui = new Promise<LogoutResult>((resolve) => {
      const timer = setTimeout(() => {
        // UIだけ解放する。SDK呼び出しは継続し、遅延結果は下の完了処理で突き合わせる。
        // 別世代なら stale（内容は隠さない）、サインアウト観測済みなら警告を付けて遷移に任せる
        attempt.released = true;
        setIsLoggingOut(false);
        const result = decideRelease(view());
        if (result === "partial") notifyPartial(attempt);
        else if (result === "unknown") setUnknownEpoch(attempt.epoch);
        resolve(result);
      }, LOGOUT_WAIT_MS);

      logoutLocal(supabase.auth)
        .catch((): LogoutRaw => "unknown")
        .then((raw) => {
          // 通常完了・解放後の遅延完了の両方。最新の認証状態と突き合わせる
          clearTimeout(timer);
          attemptRef.current = null;
          const result = decideSettle(view(), raw);
          if (result === "partial") notifyPartial(attempt);
          if (result === "success" || result === "partial") {
            applySession("SIGNED_OUT", null);
          }
          // 別世代の stale では触らない（unknown は世代交代時に解除済み）
          if (result !== "stale") {
            setUnknownEpoch(result === "unknown" ? attempt.epoch : null);
          }
          setIsLoggingOut(false);
          resolve(result);
        });
    });

    attemptRef.current = attempt;
    setIsLoggingOut(true);
    return attempt.ui;
  }, [applySession, notifyPartial]);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      token: session?.access_token ?? null,
      userId: session?.user.id ?? null,
      isLoading: session === undefined,
      partialNotice,
      logout,
    }),
    [session, partialNotice, logout],
  );

  let content: React.ReactNode = null;
  if (isPublic) {
    // 公開ページはセッション発行時もマウントを維持する
    content = children;
  } else if (isUnknown) {
    content = (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4">
        <p className="text-sm text-muted-foreground">
          ログアウトの状態を確認できませんでした。ページを再読み込みしてください。
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
        >
          再読み込み
        </button>
      </main>
    );
  } else if (session) {
    content = children;
  } else {
    // 確認中・ログイン画面への遷移中。個人情報を含まない固定文言のみ表示する
    content = (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p role="status" className="text-sm text-muted-foreground">
          {session === undefined ? "読み込み中..." : "ログイン画面へ移動中..."}
        </p>
      </main>
    );
  }

  const scopeKey = isPublic ? "public" : (session?.user.id ?? "none");

  return (
    <SessionContext.Provider value={value}>
      <SWRConfig key={scopeKey} value={swrConfig}>
        {content}
      </SWRConfig>
    </SessionContext.Provider>
  );
}
