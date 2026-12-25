import assert from "node:assert/strict";
import test from "node:test";
import { logoutLocal } from "../src/app/_lib/auth/logoutLocal";

const failure = new Error("network");
const results = {
  signedOut: { data: { session: null }, error: null },
  active: { data: { session: { user: { id: "a" } } }, error: null },
  uncertain: { data: { session: null }, error: failure },
};

test("ログアウトは現在のセッションのみ。成功時に再問い合わせしない", async () => {
  const calls: unknown[] = [];
  let sessionChecks = 0;
  const result = await logoutLocal({
    signOut: async (options) => {
      calls.push(options);
      return { error: null };
    },
    getSession: async () => {
      sessionChecks += 1;
      throw new Error("unexpected");
    },
  });
  assert.deepEqual(calls, [{ scope: "local" }]);
  assert.equal(result, "success");
  assert.equal(sessionChecks, 0);
});

for (const mode of ["throw", "error"] as const) {
  for (const [state, expected] of [
    ["signedOut", "partial"],
    ["active", "retry"],
    ["uncertain", "unknown"],
    ["throw", "unknown"],
  ] as const) {
    test(`ログアウト失敗(${mode})後のセッション ${state} → ${expected}`, async () => {
      const result = await logoutLocal({
        signOut: async () => {
          if (mode === "throw") throw failure;
          return { error: failure };
        },
        getSession: async () => {
          if (state === "throw") throw failure;
          return results[state];
        },
      });
      assert.equal(result, expected);
    });
  }
}
