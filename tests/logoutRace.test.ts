import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INITIAL_AUTH_TRACK,
  canAssignPartialNotice,
  decideRelease,
  decideSettle,
  liveAttemptAction,
  logoutLocal,
  sessionIdentity,
  shouldClearUnknown,
  trackAuthEvent,
  type AuthTrack,
  type LogoutRaw,
  type SessionLike,
} from '../src/app/_lib/auth/logoutLocal';

function session(sid: string | undefined, revision = 0): SessionLike {
  const claims = { session_id: sid, revision };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return { access_token: `fixture.${payload}.fixture`, user: { id: 'user-1' } };
}

function attemptView(attemptEpoch: number, current: AuthTrack) {
  return { attemptEpoch, epoch: current.epoch, signedOut: current.id === null };
}

test('同じユーザーの新規セッションに切り替わるとタイムアウトは stale になる', () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'INITIAL_SESSION', session('first'));
  const current = trackAuthEvent(start, 'SIGNED_IN', session('second'));

  assert.deepEqual(current.id, { uid: 'user-1', sid: 'second' });
  assert.ok(current.epoch > start.epoch);
  assert.equal(decideRelease(attemptView(start.epoch, current)), 'stale');
});

test('タイムアウト後に古い SDK 呼び出しが成功しても完了判定は stale になる', async () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'INITIAL_SESSION', session('first'));
  let current = start;
  let finishSignOut!: (value: { error: null }) => void;
  const signOutResponse = new Promise<{ error: null }>((resolve) => {
    finishSignOut = resolve;
  });
  const settlement = logoutLocal({
    signOut: () => signOutResponse,
    getSession: async () => assert.fail('成功時の読み戻しは不要'),
  }).then((raw) => {
    assert.equal(raw, 'success');
    return decideSettle(attemptView(start.epoch, current), raw);
  });

  assert.equal(decideRelease(attemptView(start.epoch, current)), 'unknown');
  current = trackAuthEvent(current, 'SIGNED_IN', session('second'));
  assert.equal(shouldClearUnknown(start.epoch, 'SIGNED_IN', current.epoch), true);
  finishSignOut({ error: null });
  assert.equal(await settlement, 'stale');
});

test('古い試行の非成功結果は新しい認証世代に適用しない', () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'SIGNED_IN', session('first'));
  const current = trackAuthEvent(start, 'SIGNED_IN', session('second'));
  const view = attemptView(start.epoch, current);
  const results: LogoutRaw[] = ['retry', 'partial', 'unknown'];

  for (const raw of results) {
    assert.equal(decideSettle(view, raw), 'stale', raw);
  }
});

test('同じ session_id のトークン更新は認証世代と unknown を維持する', () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'SIGNED_IN', session('first'));
  const current = trackAuthEvent(start, 'TOKEN_REFRESHED', session('first', 1));

  assert.equal(current.epoch, start.epoch);
  assert.equal(shouldClearUnknown(start.epoch, 'TOKEN_REFRESHED', current.epoch), false);
  assert.equal(decideRelease(attemptView(start.epoch, current)), 'unknown');
});

test('session_id 欠落時は更新で既知の識別子を保持し、SIGNED_IN は新世代にする', () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'SIGNED_IN', session('first'));
  const missing = session(undefined);
  assert.deepEqual(sessionIdentity(missing), { uid: 'user-1', sid: null });

  for (const event of ['TOKEN_REFRESHED', 'USER_UPDATED']) {
    assert.deepEqual(trackAuthEvent(start, event, missing), start);
  }

  const current = trackAuthEvent(start, 'SIGNED_IN', missing);
  assert.deepEqual(current.id, { uid: 'user-1', sid: null });
  assert.ok(current.epoch > start.epoch);
  assert.equal(decideRelease(attemptView(start.epoch, current)), 'stale');
});

test('SIGNED_OUT は同じ世代で unknown を解除し、未確認の失効を partial と判定する', () => {
  const start = trackAuthEvent(INITIAL_AUTH_TRACK, 'SIGNED_IN', session('first'));
  const signedOut = trackAuthEvent(start, 'SIGNED_OUT', null);
  const view = attemptView(start.epoch, signedOut);

  assert.equal(signedOut.id, null);
  assert.equal(signedOut.epoch, start.epoch);
  assert.equal(shouldClearUnknown(start.epoch, 'SIGNED_OUT', signedOut.epoch), true);
  assert.equal(decideRelease(view), 'partial');
  assert.equal(decideSettle(view, 'unknown'), 'partial');
  assert.equal(decideSettle(view, 'retry'), 'partial');
  assert.equal(decideSettle(view, 'success'), 'success');

  const signedInAgain = trackAuthEvent(signedOut, 'SIGNED_IN', session('first'));
  assert.ok(signedInAgain.epoch > start.epoch);
});

test('partial 警告は同じ世代で一度だけ、保護ページまたはログイン画面に割り当てる', () => {
  const eligible = { notified: false, superseded: false, path: '/login', isPublic: true };

  assert.equal(canAssignPartialNotice(eligible), true);
  assert.equal(canAssignPartialNotice({ ...eligible, path: '/settings', isPublic: false }), true);
  assert.equal(canAssignPartialNotice({ ...eligible, notified: true }), false);
  assert.equal(canAssignPartialNotice({ ...eligible, superseded: true }), false);
  assert.equal(canAssignPartialNotice({ ...eligible, path: '/sign_up' }), false);
});

test('進行中の試行は待機中だけ共有し、タイムアウト後は busy を返す', () => {
  assert.equal(liveAttemptAction(false), 'share');
  assert.equal(liveAttemptAction(true), 'busy');
});
