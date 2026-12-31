import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDailyRecordRows,
  cacheSavedDailyRecord,
  calculateDeliveryRevenue,
  createDailyRecordFormBase,
  getChangedItems,
  getDailyRecordKey,
} from "../src/app/_components/DailyRecord/dailyRecordItems";

const TYPE_60 = "00000000-0000-4000-8000-000000000060";
const TYPE_80 = "00000000-0000-4000-8000-000000000080";
const TYPE_100 = "00000000-0000-4000-8000-000000000100";
const TYPE_120 = "00000000-0000-4000-8000-000000000120";

const deliveryTypes = [
  { id: TYPE_60, name: "60サイズ", currentUnitPrice: 120, sortOrder: 1, isActive: true },
  { id: TYPE_80, name: "80サイズ", currentUnitPrice: 220, sortOrder: 2, isActive: true },
  // 保存後に非表示にした配送サイズ
  { id: TYPE_100, name: "100サイズ", currentUnitPrice: 210, sortOrder: 3, isActive: false },
  // 一度も使われていない非表示の配送サイズ
  { id: TYPE_120, name: "120サイズ", currentUnitPrice: 300, sortOrder: 4, isActive: false },
];

const savedRecord = {
  id: "00000000-0000-4000-8000-000000000101",
  memo: null,
  dailyRecordItems: [
    { deliveryTypeId: TYPE_60, quantity: 30, nameSnapshot: "60サイズ", unitPriceSnapshot: 120 },
    { deliveryTypeId: TYPE_80, quantity: 20, nameSnapshot: "80サイズ", unitPriceSnapshot: 220 },
    { deliveryTypeId: TYPE_100, quantity: 10, nameSnapshot: "100サイズ", unitPriceSnapshot: 210 },
  ],
  customRevenues: [],
};

describe("buildDailyRecordRows", () => {
  it("使用中の全サイズと、この記録に存在する非表示サイズだけを出す", () => {
    const rows = buildDailyRecordRows(deliveryTypes, savedRecord);

    assert.deepEqual(
      rows.map((row) => [row.deliveryTypeId, row.isHidden]),
      [
        [TYPE_60, false],
        [TYPE_80, false],
        [TYPE_100, true],
      ],
    );
  });

  it("新規記録では非表示サイズを出さない", () => {
    const rows = buildDailyRecordRows(deliveryTypes, null);

    assert.deepEqual(
      rows.map((row) => row.deliveryTypeId),
      [TYPE_60, TYPE_80],
    );
  });

  it("保存済みの明細は保存時の名称・単価、未登録の使用中サイズは現在の名称・単価で出す", () => {
    const changedTypes = [
      { ...deliveryTypes[0], name: "60サイズ(新)", currentUnitPrice: 185 },
      { ...deliveryTypes[1], name: "80サイズ(新)", currentUnitPrice: 250 },
      { ...deliveryTypes[2], name: "100サイズ(新)", currentUnitPrice: 230 },
    ];
    const record = {
      ...savedRecord,
      dailyRecordItems: [
        { deliveryTypeId: TYPE_60, quantity: 11, nameSnapshot: "60サイズ", unitPriceSnapshot: 180 },
        { deliveryTypeId: TYPE_100, quantity: 11, nameSnapshot: "100サイズ", unitPriceSnapshot: 210 },
      ],
    };
    const rows = buildDailyRecordRows(changedTypes, record);

    assert.deepEqual(rows[0], {
      deliveryTypeId: TYPE_60,
      name: "60サイズ",
      unitPrice: 180,
      isHidden: false,
    });
    // 未登録の使用中サイズは現在の値
    assert.deepEqual(rows[1], {
      deliveryTypeId: TYPE_80,
      name: "80サイズ(新)",
      unitPrice: 250,
      isHidden: false,
    });
    assert.deepEqual(rows[2], {
      deliveryTypeId: TYPE_100,
      name: "100サイズ",
      unitPrice: 210,
      isHidden: true,
    });

    // 過去の11個は現在単価230ではなく保存時の210で 2,310円
    const base = createDailyRecordFormBase(
      changedTypes,
      { ...record, dailyRecordItems: [record.dailyRecordItems[1]] },
    );
    assert.equal(
      calculateDeliveryRevenue(base.rows, base.values.dailyRecordItems),
      2310,
    );
  });

  it("配送サイズ一覧に無い保存済み明細も非表示行として残す", () => {
    const rows = buildDailyRecordRows([deliveryTypes[0]], savedRecord);

    assert.deepEqual(
      rows.map((row) => [row.deliveryTypeId, row.isHidden]),
      [
        [TYPE_60, false],
        [TYPE_80, true],
        [TYPE_100, true],
      ],
    );
  });
});

describe("createDailyRecordFormBase / calculateDeliveryRevenue", () => {
  it("非表示サイズを含めて保存済みの 10,100円 を再現する", () => {
    const base = createDailyRecordFormBase(deliveryTypes, savedRecord);

    assert.equal(
      calculateDeliveryRevenue(base.rows, base.values.dailyRecordItems),
      10100,
    );
  });

  it("新規記録の初期数量は全て0で合計も0円", () => {
    const base = createDailyRecordFormBase(deliveryTypes, null);

    assert.deepEqual(
      base.values.dailyRecordItems.map((item) => item.quantity),
      [0, 0],
    );
    assert.equal(
      calculateDeliveryRevenue(base.rows, base.values.dailyRecordItems),
      0,
    );
  });

  it("非表示サイズの数量を変えると、その行の保存時単価で合計が変わる", () => {
    const base = createDailyRecordFormBase(deliveryTypes, savedRecord);
    const edited = base.values.dailyRecordItems.map((item) =>
      item.deliveryTypeId === TYPE_100 ? { ...item, quantity: 12 } : item,
    );

    assert.equal(calculateDeliveryRevenue(base.rows, edited), 10520);
  });
});

describe("cacheSavedDailyRecord", () => {
  // SWRのglobal mutateを模した、キー指定で書き込むだけのキャッシュ
  const createCache = () => {
    const cache = new Map<string, unknown>();
    const mutate = async (key: string, data: unknown) => {
      cache.set(key, data);
    };
    return { cache, mutate };
  };

  const recordB = { ...savedRecord, id: "00000000-0000-4000-8000-000000000102" };
  const savedA = { ...savedRecord, memo: "A保存後" };

  it("キーは日付ごとに /api/daily_records?date=日付 になる", () => {
    assert.equal(getDailyRecordKey("2026-12-25"), "/api/daily_records?date=2026-12-25");
  });

  it("日付Aの保存応答が、日付Bへ先に移動した後に届いてもAのキーだけ更新される", async () => {
    const { cache, mutate } = createCache();
    cache.set(getDailyRecordKey("2026-12-25"), null);
    cache.set(getDailyRecordKey("2026-12-26"), recordB);

    // 日付Aで保存開始 → 日付Bへ移動済み → Aの応答が遅れて到着
    await cacheSavedDailyRecord(mutate, "2026-12-25", savedA);

    assert.equal(cache.get(getDailyRecordKey("2026-12-25")), savedA);
    assert.equal(cache.get(getDailyRecordKey("2026-12-26")), recordB);
  });

  it("再取得せず、キャッシュ反映の失敗は握りつぶす（保存失敗にしない）", async () => {
    let options: unknown;

    await cacheSavedDailyRecord(
      async (_key, _data, passed) => {
        options = passed;
        throw new Error("cache failure");
      },
      "2026-12-25",
      savedA,
    );

    assert.deepEqual(options, { revalidate: false });
  });
});

describe("getChangedItems", () => {
  it("変更なしは空配列（未送信の明細は保持される）", () => {
    const base = createDailyRecordFormBase(deliveryTypes, savedRecord);

    assert.deepEqual(
      getChangedItems(savedRecord, base.values.dailyRecordItems),
      [],
    );
  });

  it("数量を変えたIDだけを返す", () => {
    const base = createDailyRecordFormBase(deliveryTypes, savedRecord);
    const edited = base.values.dailyRecordItems.map((item) =>
      item.deliveryTypeId === TYPE_80 ? { ...item, quantity: 25 } : item,
    );

    assert.deepEqual(getChangedItems(savedRecord, edited), [
      { deliveryTypeId: TYPE_80, quantity: 25 },
    ]);
  });

  it("保存済みを0にしたIDは0を明示し、未保存のままの0は送らない", () => {
    const record = {
      ...savedRecord,
      dailyRecordItems: [savedRecord.dailyRecordItems[0]],
    };
    const items = [
      { deliveryTypeId: TYPE_60, quantity: 0 },
      { deliveryTypeId: TYPE_80, quantity: 0 },
    ];

    assert.deepEqual(getChangedItems(record, items), [
      { deliveryTypeId: TYPE_60, quantity: 0 },
    ]);
  });

  it("未保存のサイズに正の数量を入れると新規として返す", () => {
    const record = {
      ...savedRecord,
      dailyRecordItems: [savedRecord.dailyRecordItems[0]],
    };

    assert.deepEqual(
      getChangedItems(record, [{ deliveryTypeId: TYPE_80, quantity: 3 }]),
      [{ deliveryTypeId: TYPE_80, quantity: 3 }],
    );
  });
});
