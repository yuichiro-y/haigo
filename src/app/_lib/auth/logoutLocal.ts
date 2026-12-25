// supabase.auth を渡して使う最小構造型。this を保つためメソッド呼び出しのまま使う。
type LogoutAuth = {
  signOut(options: { scope: "local" }): Promise<{ error: unknown }>;
  getSession(): Promise<{ data: { session: unknown }; error: unknown }>;
};

// logoutLocal 自身が返す結果
export type LogoutRaw = "success" | "retry" | "partial" | "unknown";

// 呼び出し側（SessionProvider）が返す結果。logoutLocal は次の2つを返さない。
// "stale": 開始後に別のセッション世代が確立したため結果を適用しなかった。
// "busy": 前回のSDK呼び出しが未完了のため新たに開始しなかった（再試行可能）。
export type LogoutResult = LogoutRaw | "stale" | "busy";

// ---- 以下は SessionProvider の判断を切り出した純粋関数（単体テスト可能） ----
// セッション同一性は UI の相関専用。JWT をデコードするが、認可判断には使わない。
// トークンは保持・出力しない。

export type SessionLike = {
  access_token: string;
  user?: { id?: string } | null;
};

// sid: JWT の session_id。欠落・不正なら null（識別不能）
export type SessionIdentity = { uid: string; sid: string | null };

export function sessionIdentity(
  s: SessionLike | null | undefined,
): SessionIdentity | null {
  if (!s) return null;
  let sid: string | null = null;
  try {
    const seg = (s.access_token.split(".")[1] ?? "")
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const claims: unknown = JSON.parse(
      atob(seg.padEnd(Math.ceil(seg.length / 4) * 4, "=")),
    );
    const v = (claims as { session_id?: unknown } | null)?.session_id;
    if (typeof v === "string" && v) sid = v;
  } catch {
    // 不正なトークンは識別不能として扱う
  }
  return { uid: s.user?.id ?? "", sid };
}

// 認証世代。「別のセッションが確立した」ときだけ epoch が進む。
// サインアウト（id: null）では進めない。自分のログアウトが世代交代に見えてしまうため。
export type AuthTrack = { epoch: number; id: SessionIdentity | null };
export const INITIAL_AUTH_TRACK: AuthTrack = { epoch: 0, id: null };

function continuesSession(
  prev: SessionIdentity,
  next: SessionIdentity,
  event: string,
): boolean {
  if (prev.uid !== next.uid) return false;
  if (prev.sid && next.sid) return prev.sid === next.sid;
  // どちらかの session_id が識別不能。同一ユーザーの別セッションを同一視しないため、
  // SDK が「現在のセッションの更新」として通知するイベントだけ同一とみなす。
  // 既知の限界: session_id の無いトークンで SDK が同一セッションに SIGNED_IN を
  // 再通知（タブ復帰など）すると新世代と判定する。結果は stale（再試行可能）と
  // unknown 表示の解除に留まる。通常の Supabase JWT は session_id を持つ。
  return event === "TOKEN_REFRESHED" || event === "USER_UPDATED";
}

export function trackAuthEvent(
  prev: AuthTrack,
  event: string,
  next: SessionLike | null,
): AuthTrack {
  const id = sessionIdentity(next);
  if (!id) return { epoch: prev.epoch, id: null };
  if (prev.id && continuesSession(prev.id, id, event)) {
    // 更新で session_id が欠落しても、既知の値を引き継ぐ
    return { epoch: prev.epoch, id: { uid: id.uid, sid: id.sid ?? prev.id.sid } };
  }
  return { epoch: prev.epoch + 1, id };
}

// unknown 表示の解除条件。SIGNED_OUT（SDK イベントはフィルタしない）か、
// unknown の原因となった世代と別の世代が確立したとき。同一セッションの更新では解除しない。
export function shouldClearUnknown(
  unknownEpoch: number | null,
  event: string,
  epoch: number,
): boolean {
  return unknownEpoch !== null && (event === "SIGNED_OUT" || epoch !== unknownEpoch);
}

type AttemptView = { attemptEpoch: number; epoch: number; signedOut: boolean };

// 待機上限に達したとき。別世代なら完了時と同様に stale（内容を隠さない）。
// サインアウト観測済みなら partial（端末は未ログイン、サーバー失効は未確認）。
export function decideRelease(v: AttemptView): "stale" | "partial" | "unknown" {
  if (v.epoch !== v.attemptEpoch) return "stale";
  return v.signedOut ? "partial" : "unknown";
}

// SDK 呼び出しの完了時（遅延完了を含む）。
export function decideSettle(v: AttemptView, raw: LogoutRaw): LogoutResult {
  if (v.epoch !== v.attemptEpoch) return "stale";
  return v.signedOut && raw !== "success" ? "partial" : raw;
}

// 実行中の SDK 呼び出しがあるときの新規 logout()。重ねて呼ばない。
// 待機中ならそのUI Promiseを共有、待機を解放済みなら busy を即時に返す。
export function liveAttemptAction(released: boolean): "share" | "busy" {
  return released ? "busy" : "share";
}

// partial 警告を割り当ててよいか。一度だけ、同じ世代のみ、
// 無関係な公開ページ（/login 以外）では割り当てない。
export function canAssignPartialNotice(v: {
  notified: boolean;
  superseded: boolean;
  path: string;
  isPublic: boolean;
}): boolean {
  if (v.notified || v.superseded) return false;
  return !v.isPublic || v.path === "/login";
}

export async function logoutLocal(auth: LogoutAuth): Promise<LogoutRaw> {
  try {
    const { error } = await auth.signOut({ scope: "local" });
    if (error === null) return "success";
  } catch {
    // 例外時もセッションの残存を確認する
  }

  try {
    const { data, error } = await auth.getSession();
    if (error !== null && error !== undefined) return "unknown";
    return data.session ? "retry" : "partial";
  } catch {
    return "unknown";
  }
}
