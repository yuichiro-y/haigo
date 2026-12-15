import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client";

// tsx の CommonJS 読み込み前に境界を置き換え、実認証・実DBを起動しない。
const load = createRequire(import.meta.url);
function stub(path: string, exports: object) {
  const id = load.resolve(path);
  const replacement = new Module(id);
  replacement.exports = exports;
  replacement.loaded = true;
  load.cache[id] = replacement;
}

type Row = {
  userId: string;
  targetMonth: Date;
  targetAmount: number | null;
  version: number;
};
type Filter = {
  userId: string;
  targetMonth: { lt?: Date; lte?: Date };
  targetAmount?: { not: null };
};
let rows: Row[] = [];
let userId: string | null = null;
let forceConflict = false;
let beforeTransaction: (() => void) | undefined;
const monthlyGoal = {
  async findFirst({
    where,
    orderBy,
  }: {
    where: Filter;
    orderBy: { targetMonth: string };
  }) {
    assert.equal(orderBy.targetMonth, "desc");
    return (
      rows
        .filter(
          (row) =>
            row.userId === where.userId &&
            (!where.targetMonth.lt || row.targetMonth < where.targetMonth.lt) &&
            (!where.targetMonth.lte ||
              row.targetMonth <= where.targetMonth.lte) &&
            (!where.targetAmount || row.targetAmount !== null),
        )
        .sort((a, b) => b.targetMonth.getTime() - a.targetMonth.getTime())[0] ??
      null
    );
  },
  async create({ data }: { data: Row }) {
    assert.equal(data.userId, userId);
    const duplicate = rows.some(
      (row) =>
        row.userId === data.userId &&
        row.targetMonth.getTime() === data.targetMonth.getTime(),
    );
    if (duplicate) {
      throw new PrismaClientKnownRequestError("Concurrent insert", {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: { target: ["user_id", "target_month"] },
      });
    }
    const row = { ...data, version: data.version ?? 1 };
    rows.push(row);
    return row;
  },
  async updateMany({
    where,
    data,
  }: {
    where: Pick<Row, "userId" | "targetMonth" | "version">;
    data: Pick<Row, "targetAmount"> & {
      version: { increment: number };
    };
  }) {
    const row = rows.find(
      (item) =>
        item.userId === where.userId &&
        item.targetMonth.getTime() === where.targetMonth.getTime() &&
        item.version === where.version,
    );
    if (!row || forceConflict) return { count: 0 };
    Object.assign(row, data, { version: row.version + data.version.increment });
    return { count: 1 };
  },
};

stub("../src/app/_lib/auth/getCurrentAppUser", {
  getCurrentAppUser: async () => (userId ? { id: userId } : null),
});
stub("../src/app/_lib/supabase/client", {
  supabase: {
    auth: {
      getSession: async () => ({
        data: {
          session: { user: { id: userId }, access_token: "synthetic" },
        },
      }),
    },
  },
});
const { authFetch }: typeof import("../src/app/_lib/api/authFetch") = load(
  "../src/app/_lib/api/authFetch",
);
stub("../src/app/_lib/prisma/prisma", {
  prisma: {
    monthlyGoal,
    dailyRecord: {
      findUnique: async () => null,
      findFirst: async () => null,
      findMany: async ({ where }: { where: { userId: string } }) => {
        assert.equal(where.userId, userId);
        return [
          {
            id: "sample",
            workDate: new Date(),
            dailyRecordItems: [{ quantity: 2, unitPriceSnapshot: 150 }],
            customRevenues: [{ amount: 50 }],
          },
        ];
      },
    },
    $transaction: async (
      fn: (tx: { monthlyGoal: typeof monthlyGoal }) => Promise<unknown>,
    ) => {
      beforeTransaction?.();
      return fn({ monthlyGoal });
    },
  },
});
const api: typeof import("../src/app/api/monthly_goals/route") = load(
  "../src/app/api/monthly_goals/route",
);
const dashboard: typeof import("../src/app/api/dashboard/route") = load(
  "../src/app/api/dashboard/route",
);
const current = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" })
  .format(new Date())
  .slice(0, 7);
const initial = { targetMonth: current, sourceMonth: null, version: null };
function request(method: string, body?: object) {
  return new NextRequest("http://localhost/api/monthly_goals", {
    method,
    body: JSON.stringify(body),
  });
}
beforeEach(() => {
  userId = "alice";
  rows = [];
  forceConflict = false;
  beforeTransaction = undefined;
});

test("未認証の取得・金額保存・解除を拒否", async () => {
  userId = null;
  assert.equal((await dashboard.GET(request("GET"))).status, 401);
  assert.equal((await api.GET(request("GET"))).status, 401);
  assert.equal(
    (await api.PUT(request("PUT", { ...initial, targetAmount: 1 }))).status,
    401,
  );
  assert.equal(
    (await api.POST(request("POST", { ...initial, action: "clear" }))).status,
    401,
  );
  assert.equal(rows.length, 0);
});

for (const amount of [null, 700, 350, 250]) {
  test("配送売上＋その他売上と両画面の整合性 " + amount, async () => {
    if (amount !== null) {
      rows.push({
        userId: "alice",
        targetMonth: new Date("2020-01-01Z"),
        targetAmount: amount,
        version: 1,
      });
    }
    const summary = await (await dashboard.GET(request("GET"))).json();
    const goal = await (await api.GET(request("GET"))).json();
    assert.deepEqual(summary.monthlyGoal, goal);
    assert.equal(summary.monthlyRevenue, 350);
    assert.equal(summary.monthlyQuantity, 2);
    assert.equal(summary.monthlyTargetAmount, amount);
    assert.equal(
      summary.monthlyAchievementRate,
      amount ? (350 / amount) * 100 : null,
    );
    assert.equal(
      summary.monthlyRemainingAmount,
      amount ? Math.max(0, amount - 350) : null,
    );
  });
}

test("本人の目標・売上をHTTPキャッシュに保存しない", async () => {
  for (const route of [api, dashboard]) {
    const response = await route.GET(request("GET"));
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  }
});

test("編集開始後にアカウントが変わったら送信しない", async (t) => {
  const send = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}),
  );
  userId = "bob";
  await assert.rejects(
    authFetch(
      "/api/monthly_goals",
      { method: "PUT" },
      { expectedUserId: "alice" },
    ),
    /アカウント/,
  );
  assert.equal(send.mock.callCount(), 0);
});

test("壊れた成功応答を保存結果として扱わない", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("invalid"));
  await assert.rejects(authFetch("/api/monthly_goals", { method: "PUT" }));
});

const latest = { targetMonth: current, sourceMonth: current, version: 1 };
const clear = (snapshot: typeof initial | typeof latest) =>
  api.POST(request("POST", { ...snapshot, action: "clear" }));
const put = (snapshot: typeof initial | typeof latest, targetAmount: number) =>
  api.PUT(request("PUT", { ...snapshot, targetAmount }));

test("方式PATCHを廃止し、解除には明示的な操作を要求", async () => {
  assert.equal("PATCH" in api, false);
  for (const body of [
    initial,
    { ...initial, action: "clear", userId: "bob" },
    { ...initial, action: "clear", targetAmount: 0 },
  ]) {
    assert.equal((await api.POST(request("POST", body))).status, 400);
  }
  for (const targetAmount of [null, 0, -1, 0.5, 2147483648]) {
    assert.equal(
      (await api.PUT(request("PUT", { ...initial, targetAmount }))).status,
      400,
    );
  }
  assert.equal(rows.length, 0);
});

test("当月の登録・変更・解除・再登録は同じ1行で、解除後は当月額を候補にしない", async () => {
  assert.equal((await put(initial, 300000)).status, 200);
  assert.equal((await put(latest, 400000)).status, 200);
  const response = await clear({ ...latest, version: 2 });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ...latest,
    version: 3,
    targetAmount: null,
    recentGoal: null,
  });
  assert.equal(rows[0].targetAmount, null);
  assert.equal((await put({ ...latest, version: 3 }, 350000)).status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].targetAmount, 350000);
  assert.equal(rows[0].version, 4);
});

test("引継ぎ額を解除しても過去行と他人の同月行は不変、解除直後から前月以前を参照", async () => {
  const inherited = {
    userId: "alice",
    targetMonth: new Date("2020-12-01Z"),
    targetAmount: 300000,
    version: 3,
  };
  const other = {
    userId: "bob",
    targetMonth: new Date(current + "-01Z"),
    targetAmount: 500000,
    version: 5,
  };
  rows.push({ ...inherited }, { ...other });
  const response = await clear({
    ...latest,
    sourceMonth: "2020-12",
    version: 3,
  });
  assert.equal(response.status, 200);
  const expected = {
    ...latest,
    targetAmount: null,
    recentGoal: { targetMonth: "2020-12", targetAmount: 300000 },
  };
  assert.deepEqual(await response.json(), expected);
  assert.deepEqual(rows.slice(0, 2), [inherited, other]);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].targetAmount, null);
  assert.equal(rows[2].userId, "alice");
  assert.equal(rows[2].targetMonth.toISOString().slice(0, 7), current);
  assert.deepEqual(await (await api.GET(request("GET"))).json(), expected);
  assert.deepEqual(
    (await (await dashboard.GET(request("GET"))).json()).monthlyGoal,
    expected,
  );
  await put(latest, 500000);
  const cleared = await clear({ ...latest, version: 2 });
  assert.deepEqual((await cleared.json()).recentGoal, expected.recentGoal);
});

test("前月から引継ぎ中の初回作成で保存と解除が競合、片方だけ成功", async () => {
  rows.push({
    userId: "alice",
    targetMonth: new Date("2020-12-01Z"),
    targetAmount: 300000,
    version: 1,
  });
  const base = { ...latest, sourceMonth: "2020-12" };
  const responses = await Promise.all([put(base, 400000), clear(base)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].targetAmount, 300000);
});

test("解除と金額保存は双方の古い版を拒否する", async () => {
  await put(initial, 100);
  assert.equal((await clear(initial)).status, 409);
  assert.equal((await put(latest, 200)).status, 200);
  assert.equal((await clear(latest)).status, 409);
  assert.equal(rows[0].targetAmount, 200);
  const version2 = { ...latest, version: 2 };
  assert.equal((await clear(version2)).status, 200);
  assert.equal((await put(version2, 300)).status, 409);
  assert.equal(rows[0].targetAmount, null);
});

test("解除時の条件付き更新失敗は409、再確認後に再試行可能", async () => {
  await put(initial, 100);
  forceConflict = true;
  assert.equal((await clear(latest)).status, 409);
  assert.equal(rows[0].targetAmount, 100);
  forceConflict = false;
  assert.equal((await clear(latest)).status, 200);
  assert.equal(rows[0].targetAmount, null);
});

test("不正JSON・型違い・版省略は書き込まない", async () => {
  const invalid = new NextRequest("http://localhost/api/monthly_goals", {
    method: "PUT",
    body: "{",
  });
  assert.equal((await api.PUT(invalid)).status, 400);
  assert.equal(
    (await api.POST(request("POST", { ...initial, action: "invalid" }))).status,
    400,
  );
  assert.equal(
    (await api.PUT(request("PUT", { targetMonth: current, targetAmount: 30 })))
      .status,
    400,
  );
  assert.equal(rows.length, 0);
});

test("他人の目標は取得・更新・参考表示の対象外", async () => {
  rows.push({
    userId: "bob",
    targetMonth: new Date("2020-01-01Z"),
    targetAmount: 100,
    version: 1,
  });
  const response = await api.GET(request("GET"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.targetAmount, null);
  assert.equal(data.recentGoal, null);
  const forged = await api.PUT(
    request("PUT", { ...initial, targetAmount: 2, userId: "bob" }),
  );
  assert.equal(forged.status, 400);
  assert.equal(
    (await api.PUT(request("PUT", { ...initial, targetAmount: 2 }))).status,
    200,
  );
  assert.deepEqual(
    rows.map((row) => [row.userId, row.targetAmount]),
    [
      ["bob", 100],
      ["alice", 2],
    ],
  );
});

test("金額なしの最新行を越えて本人の直近額だけを参考表示", async () => {
  for (const [year, amount] of [
    [2019, 100],
    [2020, 250],
    [2021, null],
  ] as const) {
    rows.push({
      userId: "alice",
      targetMonth: new Date(year + "-01-01Z"),
      targetAmount: amount,
      version: 1,
    });
  }
  const data = await (await api.GET(request("GET"))).json();
  assert.equal(data.targetAmount, null);
  assert.deepEqual(data.recentGoal, {
    targetMonth: "2020-01",
    targetAmount: 250,
  });
  assert.equal(rows.length, 3);
});

test("過去・未来への保存は月替わりメッセージ付きで拒否", async () => {
  for (const targetMonth of ["2000-01", "2099-12"]) {
    const base = { ...initial, targetMonth };
    const responses = [
      await api.PUT(request("PUT", { ...base, targetAmount: 1 })),
      await api.POST(request("POST", { ...base, action: "clear" })),
    ];
    for (const response of responses) {
      assert.equal(response.status, 409);
      assert.equal(
        (await response.json()).message,
        "月が変わりました。最新の情報を確認して、もう一度設定してください。",
      );
    }
  }
  assert.equal(rows.length, 0);
});

test("読み取り後に競合した場合も更新件数0を成功扱いしない", async () => {
  await api.PUT(request("PUT", { ...initial, targetAmount: 30 }));
  forceConflict = true;
  const response = await api.PUT(
    request("PUT", {
      targetMonth: current,
      sourceMonth: current,
      version: 1,
      targetAmount: 40,
    }),
  );
  assert.equal(response.status, 409);
  assert.equal(rows[0].targetAmount, 30);
});

for (const method of ["PUT", "POST"]) {
  test(
    method + " の処理中にJST年越しが起きたら直前の再確認で拒否",
    async (t) => {
      t.mock.timers.enable({
        apis: ["Date"],
        now: Date.parse("2026-12-31T14:59:59.999Z"),
      });
      rows.push({
        userId: "alice",
        targetMonth: new Date("2026-12-01T00:00:00Z"),
        targetAmount: 300000,
        version: 1,
      });
      beforeTransaction = () => t.mock.timers.tick(1);
      const snapshot = {
        targetMonth: "2026-12",
        sourceMonth: "2026-12",
        version: 1,
      };
      const response =
        method === "PUT" ? await put(snapshot, 400000) : await clear(snapshot);
      assert.equal(response.status, 409);
      assert.equal(
        (await response.json()).message,
        "月が変わりました。最新の情報を確認して、もう一度設定してください。",
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].targetAmount, 300000);
      assert.equal(rows[0].version, 1);
    },
  );
}
