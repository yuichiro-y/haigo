import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { beforeEach, describe, it } from "node:test";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client";
import { NextRequest } from "next/server";

const require = createRequire(import.meta.url);

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000002";
const RECORD_ID = "00000000-0000-4000-8000-000000000101";
const OTHER_RECORD_ID = "00000000-0000-4000-8000-000000000102";
const TYPE_60 = "00000000-0000-4000-8000-000000000060";
const TYPE_80 = "00000000-0000-4000-8000-000000000080";
const TYPE_100 = "00000000-0000-4000-8000-000000000100";
const TYPE_HIDDEN_NEW = "00000000-0000-4000-8000-000000000120";
const TYPE_OTHER_USER = "00000000-0000-4000-8000-000000000999";
const TYPE_MISSING = "00000000-0000-4000-8000-000000000998";

type Item = {
  deliveryTypeId: string;
  quantity: number;
  nameSnapshot: string;
  unitPriceSnapshot: number;
};
type DeliveryTypeRow = {
  id: string;
  userId: string;
  name: string;
  currentUnitPrice: number;
  isActive: boolean;
};
type RecordRow = {
  id: string;
  userId: string;
  memo: string | null;
  items: Item[];
  customRevenues: { name: string; amount: number }[];
};
type UpdateArgs = {
  where: { id: string; userId: string };
  data: {
    memo: string | null;
    dailyRecordItems: {
      update: {
        where: {
          dailyRecordId_deliveryTypeId: {
            dailyRecordId: string;
            deliveryTypeId: string;
          };
        };
        data: { quantity: number };
      }[];
      create: Item[];
      deleteMany?: { deliveryTypeId: { in: string[] } };
    };
    customRevenues: {
      deleteMany: object;
      create: { name: string; amount: number }[];
    };
  };
};
type CreateArgs = {
  data: {
    userId: string;
    memo: string | null;
    dailyRecordItems: { create: Item[] };
    customRevenues: { create: { name: string; amount: number }[] };
  };
};
type FindManyArgs = {
  where: { id: { in: string[] }; userId: string; isActive?: boolean };
};

const state = {
  appUser: null as { id: string } | null,
  record: null as unknown as RecordRow,
  otherRecord: null as unknown as RecordRow,
  deliveryTypes: [] as DeliveryTypeRow[],
  updateCalls: [] as UpdateArgs[],
  createCalls: [] as CreateArgs[],
  findManyCalls: [] as FindManyArgs[],
  // findFirstの後、updateの直前に別リクエストが書き込んだ状態を再現する
  beforeUpdate: null as (() => void) | null,
  createError: null as Error | null,
};

const conflictError = (code: string) =>
  new PrismaClientKnownRequestError("conflict", {
    code,
    clientVersion: "test",
  });

const copyItems = (items: Item[]) => items.map((item) => ({ ...item }));

// 本物の認証・DBは起動せず、モジュールを完全に差し替える
const stubModule = (id: string, exports: Record<string, unknown>) => {
  const replacement = new Module(id);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[id] = replacement;
};

stubModule(require.resolve("../src/app/_lib/auth/getCurrentAppUser"), {
  getCurrentAppUser: async () => state.appUser,
});

stubModule(require.resolve("../src/app/_lib/prisma/prisma"), {
  prisma: {
    dailyRecord: {
      findFirst: async (args: { where: { id: string; userId: string } }) => {
        const found = [state.record, state.otherRecord].find(
          (row) =>
            row.id === args.where.id && row.userId === args.where.userId,
        );

        return found
          ? {
              id: found.id,
              dailyRecordItems: found.items.map((item) => ({
                deliveryTypeId: item.deliveryTypeId,
              })),
            }
          : null;
      },
      update: async (args: UpdateArgs) => {
        state.updateCalls.push(args);
        state.beforeUpdate?.();

        assert.equal(args.where.id, RECORD_ID);
        assert.equal(args.where.userId, USER_ID);

        const itemOps = args.data.dailyRecordItems;
        const deleteMany = itemOps.deleteMany;

        // 全件削除（条件なし・空）は許さない
        if (deleteMany !== undefined) {
          assert.ok(
            Array.isArray(deleteMany.deliveryTypeId?.in) &&
              deleteMany.deliveryTypeId.in.length > 0,
            "明細のdeleteManyは数量0が明示されたIDに限定する",
          );
        }

        // 書き込み前に全ての操作を検証し、失敗時は何も変更しない（atomic）
        const next = copyItems(state.record.items);

        for (const op of itemOps.update) {
          assert.deepEqual(Object.keys(op.data), ["quantity"]);
          assert.equal(
            op.where.dailyRecordId_deliveryTypeId.dailyRecordId,
            RECORD_ID,
          );
          const target = next.find(
            (item) =>
              item.deliveryTypeId ===
              op.where.dailyRecordId_deliveryTypeId.deliveryTypeId,
          );
          if (!target) throw conflictError("P2025");
          target.quantity = op.data.quantity;
        }

        const remaining = deleteMany
          ? next.filter(
              (item) => !deleteMany.deliveryTypeId.in.includes(item.deliveryTypeId),
            )
          : next;

        for (const created of itemOps.create) {
          if (
            remaining.some(
              (item) => item.deliveryTypeId === created.deliveryTypeId,
            )
          ) {
            throw conflictError("P2002");
          }
          remaining.push({ ...created });
        }

        state.record.items = remaining;
        state.record.memo = args.data.memo;
        state.record.customRevenues = args.data.customRevenues.create;

        return {
          id: state.record.id,
          memo: state.record.memo,
          dailyRecordItems: copyItems(state.record.items),
          customRevenues: state.record.customRevenues,
        };
      },
      create: async (args: CreateArgs) => {
        state.createCalls.push(args);
        if (state.createError) throw state.createError;

        return {
          id: RECORD_ID,
          memo: args.data.memo,
          dailyRecordItems: args.data.dailyRecordItems.create,
          customRevenues: args.data.customRevenues.create,
        };
      },
    },
    deliveryType: {
      findMany: async (args: FindManyArgs) => {
        state.findManyCalls.push(args);

        return state.deliveryTypes.filter(
          (type) =>
            args.where.id.in.includes(type.id) &&
            type.userId === args.where.userId &&
            (args.where.isActive === undefined ||
              type.isActive === args.where.isActive),
        );
      },
    },
  },
});

const idRoute = require("../src/app/api/daily_records/[id]/route") as typeof import("../src/app/api/daily_records/[id]/route");
const listRoute = require("../src/app/api/daily_records/route") as typeof import("../src/app/api/daily_records/route");

const callPatch = (body: unknown, id: string = RECORD_ID) =>
  idRoute.PATCH(
    new NextRequest(`http://localhost/api/daily_records/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const callPost = (body: unknown) =>
  listRoute.POST(
    new NextRequest("http://localhost/api/daily_records", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const patchBody = (
  dailyRecordItems: { deliveryTypeId: string; quantity: number }[],
  memo = "メモ",
) => ({ memo, dailyRecordItems, customRevenues: [] });

const total = (items: Item[]) =>
  items.reduce((sum, item) => sum + item.quantity * item.unitPriceSnapshot, 0);

const quantityOf = (id: string) =>
  state.record.items.find((item) => item.deliveryTypeId === id)?.quantity;

const snapshotOf = (id: string) => {
  const item = state.record.items.find((row) => row.deliveryTypeId === id);
  return item && [item.nameSnapshot, item.unitPriceSnapshot];
};

beforeEach(() => {
  state.appUser = { id: USER_ID };
  // 10,100円: 60サイズ120円×30 + 80サイズ220円×20 + 100サイズ210円×10
  state.record = {
    id: RECORD_ID,
    userId: USER_ID,
    memo: "元のメモ",
    items: [
      { deliveryTypeId: TYPE_60, quantity: 30, nameSnapshot: "60サイズ", unitPriceSnapshot: 120 },
      { deliveryTypeId: TYPE_80, quantity: 20, nameSnapshot: "80サイズ", unitPriceSnapshot: 220 },
      { deliveryTypeId: TYPE_100, quantity: 10, nameSnapshot: "100サイズ", unitPriceSnapshot: 210 },
    ],
    customRevenues: [{ name: "チップ", amount: 500 }],
  };
  state.otherRecord = {
    id: OTHER_RECORD_ID,
    userId: OTHER_USER_ID,
    memo: null,
    items: [
      { deliveryTypeId: TYPE_OTHER_USER, quantity: 7, nameSnapshot: "他人", unitPriceSnapshot: 100 },
    ],
    customRevenues: [],
  };
  state.deliveryTypes = [
    { id: TYPE_60, userId: USER_ID, name: "60サイズ", currentUnitPrice: 120, isActive: true },
    { id: TYPE_80, userId: USER_ID, name: "80サイズ", currentUnitPrice: 220, isActive: true },
    // 保存後に非表示にした100サイズ
    { id: TYPE_100, userId: USER_ID, name: "100サイズ", currentUnitPrice: 210, isActive: false },
    { id: TYPE_HIDDEN_NEW, userId: USER_ID, name: "120サイズ", currentUnitPrice: 300, isActive: false },
    { id: TYPE_OTHER_USER, userId: OTHER_USER_ID, name: "他人", currentUnitPrice: 100, isActive: true },
  ];
  state.updateCalls = [];
  state.createCalls = [];
  state.findManyCalls = [];
  state.beforeUpdate = null;
  state.createError = null;
});

describe("PATCH /api/daily_records/[id]", () => {
  it("メモのみ（明細が空配列）の保存で、非表示を含む全明細と10,100円を保持する", async () => {
    const response = await callPatch(patchBody([], "新しいメモ"));

    assert.equal(response.status, 200);
    assert.equal(state.record.memo, "新しいメモ");
    assert.equal(total(state.record.items), 10100);
    assert.equal(state.updateCalls[0].data.dailyRecordItems.deleteMany, undefined);
    assert.deepEqual(state.updateCalls[0].data.dailyRecordItems.create, []);
    assert.deepEqual(state.updateCalls[0].data.dailyRecordItems.update, []);
    // 配送サイズの検索自体が不要（新規明細なし）
    assert.equal(state.findManyCalls.length, 0);

    const body = await response.json();
    assert.equal(body.dailyRecordItems.length, 3);
  });

  it("他のタイプだけを変更しても、欠落した非表示明細は保持される", async () => {
    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_80, quantity: 25 }]));

    assert.equal(response.status, 200);
    assert.equal(quantityOf(TYPE_80), 25);
    assert.equal(quantityOf(TYPE_60), 30);
    assert.equal(quantityOf(TYPE_100), 10);
    assert.equal(total(state.record.items), 10100 + 5 * 220);
  });

  it("非表示サイズの数量だけを更新し、名称・単価のsnapshotは変えない", async () => {
    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_100, quantity: 12 }]));

    assert.equal(response.status, 200);
    assert.equal(quantityOf(TYPE_100), 12);
    assert.deepEqual(snapshotOf(TYPE_100), ["100サイズ", 210]);
    assert.deepEqual(
      state.updateCalls[0].data.dailyRecordItems.update[0].where,
      {
        dailyRecordId_deliveryTypeId: {
          dailyRecordId: RECORD_ID,
          deliveryTypeId: TYPE_100,
        },
      },
    );
  });

  it("明示された0だけを削除し、送られていない明細は残す", async () => {
    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_100, quantity: 0 }]));

    assert.equal(response.status, 200);
    assert.deepEqual(
      state.record.items.map((item) => item.deliveryTypeId),
      [TYPE_60, TYPE_80],
    );
    assert.deepEqual(state.updateCalls[0].data.dailyRecordItems.deleteMany, {
      deliveryTypeId: { in: [TYPE_100] },
    });
  });

  it("過去の記録の単価・名称が現在と違っても、保存済みsnapshotのまま数量だけ更新する", async () => {
    // 60サイズ: 保存時180円→現在185円
    state.record.items[0] = {
      deliveryTypeId: TYPE_60,
      quantity: 10,
      nameSnapshot: "60サイズ",
      unitPriceSnapshot: 180,
    };
    state.deliveryTypes[0].currentUnitPrice = 185;
    // 100サイズ: 保存時の名称・210円→現在は名称変更・230円
    state.record.items = [
      state.record.items[0],
      {
        deliveryTypeId: TYPE_100,
        quantity: 10,
        nameSnapshot: "100サイズ",
        unitPriceSnapshot: 210,
      },
    ];
    state.deliveryTypes[2].name = "100サイズ(改)";
    state.deliveryTypes[2].currentUnitPrice = 230;

    const response = await callPatch(
      patchBody([
        { deliveryTypeId: TYPE_60, quantity: 11 },
        { deliveryTypeId: TYPE_100, quantity: 11 },
      ]),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(snapshotOf(TYPE_60), ["60サイズ", 180]);
    assert.deepEqual(snapshotOf(TYPE_100), ["100サイズ", 210]);
    // 100サイズ11個は現在単価でなく210円で 2,310円
    assert.equal(11 * 210, 2310);
    assert.equal(total(state.record.items), 11 * 180 + 2310);
    // 保存済みの明細のため、配送サイズの現在値は参照しない
    assert.equal(state.findManyCalls.length, 0);
  });

  it("新規の正数明細は使用中の自分のタイプを検索し、現在の名称・単価をsnapshotにする", async () => {
    state.record.items = state.record.items.filter(
      (item) => item.deliveryTypeId !== TYPE_80,
    );
    state.deliveryTypes[1].name = "80サイズ(新)";
    state.deliveryTypes[1].currentUnitPrice = 250;

    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_80, quantity: 5 }]));

    assert.equal(response.status, 200);
    assert.deepEqual(state.findManyCalls[0].where, {
      id: { in: [TYPE_80] },
      userId: USER_ID,
      isActive: true,
    });
    assert.deepEqual(snapshotOf(TYPE_80), ["80サイズ(新)", 250]);
    assert.equal(quantityOf(TYPE_80), 5);
    assert.equal(quantityOf(TYPE_100), 10);
  });

  it("非表示・他人・存在しないタイプの新規正数は400で、何も保存しない", async () => {
    for (const deliveryTypeId of [TYPE_HIDDEN_NEW, TYPE_OTHER_USER, TYPE_MISSING]) {
      const before = JSON.stringify(state.record);
      const response = await callPatch(patchBody([{ deliveryTypeId, quantity: 3 }]));

      assert.equal(response.status, 400, deliveryTypeId);
      assert.equal(JSON.stringify(state.record), before);
    }
    assert.equal(state.updateCalls.length, 0);
  });

  it("不在・他人タイプの明示0はno-opで、親記録と他人の明細以外を変更しない", async () => {
    const otherBefore = JSON.stringify(state.otherRecord);
    const itemsBefore = JSON.stringify(state.record.items);

    const response = await callPatch(
      patchBody([
        { deliveryTypeId: TYPE_MISSING, quantity: 0 },
        { deliveryTypeId: TYPE_OTHER_USER, quantity: 0 },
      ]),
    );

    assert.equal(response.status, 200);
    assert.equal(JSON.stringify(state.record.items), itemsBefore);
    assert.equal(JSON.stringify(state.otherRecord), otherBefore);
    // 削除条件は親記録の中の、送信された0のIDだけ
    assert.deepEqual(state.updateCalls[0].data.dailyRecordItems.deleteMany, {
      deliveryTypeId: { in: [TYPE_MISSING, TYPE_OTHER_USER] },
    });
  });

  it("0を含む全てのIDの重複は400で、何も保存しない", async () => {
    const duplicates = [
      [
        { deliveryTypeId: TYPE_60, quantity: 0 },
        { deliveryTypeId: TYPE_60, quantity: 5 },
      ],
      [
        { deliveryTypeId: TYPE_60, quantity: 0 },
        { deliveryTypeId: TYPE_60, quantity: 0 },
      ],
      [
        { deliveryTypeId: TYPE_60, quantity: 3 },
        { deliveryTypeId: TYPE_60, quantity: 4 },
      ],
    ];

    for (const items of duplicates) {
      const response = await callPatch(patchBody(items));
      assert.equal(response.status, 400);
    }
    assert.equal(state.updateCalls.length, 0);
    assert.equal(total(state.record.items), 10100);
  });

  it("未ログインは401、他人の記録は404、不正な入力は400", async () => {
    state.appUser = null;
    assert.equal((await callPatch(patchBody([]))).status, 401);
    state.appUser = { id: USER_ID };

    assert.equal((await callPatch(patchBody([]), OTHER_RECORD_ID)).status, 404);
    assert.equal((await callPatch(patchBody([]), "not-a-uuid")).status, 400);
    assert.equal(
      (await callPatch(patchBody([{ deliveryTypeId: TYPE_60, quantity: -1 }]))).status,
      400,
    );
    assert.equal(
      (await callPatch(patchBody([{ deliveryTypeId: "x", quantity: 1 }]))).status,
      400,
    );
    assert.equal(state.updateCalls.length, 0);
    assert.equal(state.otherRecord.items[0].quantity, 7);
  });

  it("保存と同時に追加された送信外の明細は、成功した保存でも維持される", async () => {
    state.beforeUpdate = () => {
      state.record.items.push({
        deliveryTypeId: TYPE_HIDDEN_NEW,
        quantity: 4,
        nameSnapshot: "120サイズ",
        unitPriceSnapshot: 300,
      });
    };

    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_60, quantity: 31 }]));

    assert.equal(response.status, 200);
    assert.equal(quantityOf(TYPE_60), 31);
    assert.equal(quantityOf(TYPE_HIDDEN_NEW), 4);
  });

  it("更新対象が同時に消えた（P2025）場合は409で、何も保存しない", async () => {
    state.beforeUpdate = () => {
      state.record.items = state.record.items.filter(
        (item) => item.deliveryTypeId !== TYPE_100,
      );
      // 競合に関係ない送信外の明細が追加された状態
      state.record.items.push({
        deliveryTypeId: TYPE_HIDDEN_NEW,
        quantity: 4,
        nameSnapshot: "120サイズ",
        unitPriceSnapshot: 300,
      });
    };

    const response = await callPatch(
      patchBody([
        { deliveryTypeId: TYPE_60, quantity: 31 },
        { deliveryTypeId: TYPE_100, quantity: 12 },
      ], "競合メモ"),
    );

    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /再読み込み/);
    assert.equal(state.record.memo, "元のメモ");
    assert.equal(quantityOf(TYPE_60), 30);
    assert.equal(quantityOf(TYPE_HIDDEN_NEW), 4);
    // 別リクエストが消した明細は復活させない
    assert.equal(quantityOf(TYPE_100), undefined);
  });

  it("新規明細が同時に作られた（P2002）場合は409で、何も保存せず送信外の明細も維持する", async () => {
    state.record.items = state.record.items.filter(
      (item) => item.deliveryTypeId !== TYPE_80,
    );
    state.beforeUpdate = () => {
      state.record.items.push({
        deliveryTypeId: TYPE_80,
        quantity: 9,
        nameSnapshot: "80サイズ",
        unitPriceSnapshot: 220,
      });
    };

    const response = await callPatch(patchBody([{ deliveryTypeId: TYPE_80, quantity: 5 }], "競合メモ"));

    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /再読み込み/);
    assert.equal(state.record.memo, "元のメモ");
    // 別リクエストが作った明細は変更されない
    assert.equal(quantityOf(TYPE_80), 9);
    assert.equal(quantityOf(TYPE_100), 10);
  });

  it("完全なcustomRevenues配列を送って数量だけ変更しても、既存の追加収益2件の名称・金額と合計を保持する", async () => {
    state.record.customRevenues = [
      { name: "チップ", amount: 500 },
      { name: "深夜手当", amount: 1200 },
    ];
    const customRevenues = state.record.customRevenues.map((revenue) => ({ ...revenue }));

    const response = await callPatch({
      ...patchBody([{ deliveryTypeId: TYPE_80, quantity: 25 }]),
      customRevenues,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(state.updateCalls[0].data.customRevenues.create, customRevenues);
    assert.deepEqual(state.record.customRevenues, [
      { name: "チップ", amount: 500 },
      { name: "深夜手当", amount: 1200 },
    ]);

    const body = await response.json();
    assert.deepEqual(body.customRevenues, [
      { name: "チップ", amount: 500 },
      { name: "深夜手当", amount: 1200 },
    ]);

    const revenueTotal = state.record.customRevenues.reduce(
      (sum, revenue) => sum + revenue.amount,
      0,
    );
    assert.equal(revenueTotal, 1700);
    // 配送 10,100円 + 80サイズ5個増(220円) + 追加収益 1,700円
    assert.equal(total(state.record.items) + revenueTotal, 10100 + 5 * 220 + 1700);
  });

  it("同一PATCHの数量変更・新規追加・明示0削除で、欠落した非表示明細を保持し各snapshotと合計が正しい", async () => {
    // 既存: 60サイズ(変更)・100サイズ(非表示・送信しない)・120サイズ(明示0で削除)。80サイズは未保存
    state.record.items = [
      { deliveryTypeId: TYPE_60, quantity: 30, nameSnapshot: "60サイズ", unitPriceSnapshot: 120 },
      { deliveryTypeId: TYPE_100, quantity: 10, nameSnapshot: "100サイズ", unitPriceSnapshot: 210 },
      { deliveryTypeId: TYPE_HIDDEN_NEW, quantity: 4, nameSnapshot: "120サイズ", unitPriceSnapshot: 300 },
    ];
    state.deliveryTypes[0].currentUnitPrice = 125;
    state.deliveryTypes[1].name = "80サイズ(新)";
    state.deliveryTypes[1].currentUnitPrice = 250;

    const response = await callPatch({
      ...patchBody([
        { deliveryTypeId: TYPE_60, quantity: 35 },
        { deliveryTypeId: TYPE_80, quantity: 5 },
        { deliveryTypeId: TYPE_HIDDEN_NEW, quantity: 0 },
      ]),
      customRevenues: [{ name: "チップ", amount: 500 }],
    });

    assert.equal(response.status, 200);
    const itemOps = state.updateCalls[0].data.dailyRecordItems;
    assert.deepEqual(itemOps.deleteMany, { deliveryTypeId: { in: [TYPE_HIDDEN_NEW] } });
    assert.deepEqual(state.findManyCalls[0].where, {
      id: { in: [TYPE_80] },
      userId: USER_ID,
      isActive: true,
    });

    assert.deepEqual(
      state.record.items.map((item) => item.deliveryTypeId).sort(),
      [TYPE_60, TYPE_80, TYPE_100].sort(),
    );
    // 既存の正数は数量のみ更新し、snapshotは保存済みのまま
    assert.equal(quantityOf(TYPE_60), 35);
    assert.deepEqual(snapshotOf(TYPE_60), ["60サイズ", 120]);
    // 新規の有効タイプは現在の名称・単価
    assert.equal(quantityOf(TYPE_80), 5);
    assert.deepEqual(snapshotOf(TYPE_80), ["80サイズ(新)", 250]);
    // 送信されなかった非表示明細は数量・snapshotとも不変
    assert.equal(quantityOf(TYPE_100), 10);
    assert.deepEqual(snapshotOf(TYPE_100), ["100サイズ", 210]);
    // 明示0は削除
    assert.equal(quantityOf(TYPE_HIDDEN_NEW), undefined);

    // 35×120 + 5×250 + 10×210
    assert.equal(total(state.record.items), 4200 + 1250 + 2100);
    assert.deepEqual(state.record.customRevenues, [{ name: "チップ", amount: 500 }]);
  });
});

describe("POST /api/daily_records", () => {
  const postBody = (dailyRecordItems: { deliveryTypeId: string; quantity: number }[]) => ({
    workDate: "2026-12-26",
    memo: "",
    dailyRecordItems,
    customRevenues: [],
  });

  it("使用中の自分のタイプだけを検索し、現在の名称・単価をsnapshotにして201を返す", async () => {
    const response = await callPost(
      postBody([
        { deliveryTypeId: TYPE_60, quantity: 2 },
        { deliveryTypeId: TYPE_80, quantity: 0 },
      ]),
    );

    assert.equal(response.status, 201);
    assert.deepEqual(state.findManyCalls[0].where, {
      id: { in: [TYPE_60] },
      userId: USER_ID,
      isActive: true,
    });
    assert.deepEqual(state.createCalls[0].data.dailyRecordItems.create, [
      { deliveryTypeId: TYPE_60, quantity: 2, nameSnapshot: "60サイズ", unitPriceSnapshot: 120 },
    ]);
  });

  it("非表示・他人のタイプの正数は400で、作成しない", async () => {
    for (const deliveryTypeId of [TYPE_100, TYPE_OTHER_USER, TYPE_MISSING]) {
      const response = await callPost(postBody([{ deliveryTypeId, quantity: 1 }]));
      assert.equal(response.status, 400, deliveryTypeId);
    }
    assert.equal(state.createCalls.length, 0);
  });

  it("0を含む重複IDは400", async () => {
    const response = await callPost(
      postBody([
        { deliveryTypeId: TYPE_60, quantity: 0 },
        { deliveryTypeId: TYPE_60, quantity: 3 },
      ]),
    );

    assert.equal(response.status, 400);
    assert.equal(state.createCalls.length, 0);
  });

  it("未ログインは401、不正な入力は400、同じ日付の重複は409", async () => {
    state.appUser = null;
    assert.equal((await callPost(postBody([]))).status, 401);
    state.appUser = { id: USER_ID };

    assert.equal((await callPost({ workDate: "bad" })).status, 400);

    state.createError = conflictError("P2002");
    assert.equal((await callPost(postBody([]))).status, 409);
  });
});
