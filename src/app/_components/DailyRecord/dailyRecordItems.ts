import type {
  DailyRecord,
  UpdateDailyRecordInput,
} from "@/app/_lib/validation/dailyRecord";
import type { DeliveryType } from "@/app/_lib/validation/deliveryType";

type DailyRecordItemInput = UpdateDailyRecordInput["dailyRecordItems"][number];

// 画面に表示する1行分。配送サイズIDで行を固定し、名称・単価はその行の表示用に持つ
export type DailyRecordRow = {
  deliveryTypeId: string;
  name: string;
  unitPrice: number;
  isHidden: boolean;
};

// フォームが編集中も保持する基準。行の並びと初期値はここから作る
export type DailyRecordFormBase = {
  dailyRecord: DailyRecord | null;
  rows: DailyRecordRow[];
  values: UpdateDailyRecordInput;
};

// 表示する行を作る。使用中の配送サイズ全てと、この記録に存在する非表示サイズだけを出す
export const buildDailyRecordRows = (
  deliveryTypes: DeliveryType[],
  dailyRecord: DailyRecord | null,
): DailyRecordRow[] => {
  const recordedItems = dailyRecord?.dailyRecordItems ?? [];
  const rows: DailyRecordRow[] = [];

  for (const deliveryType of deliveryTypes) {
    const recordedItem = recordedItems.find(
      (item) => item.deliveryTypeId === deliveryType.id,
    );

    if (recordedItem) {
      // 保存済みの明細は、保存時の名称・単価で表示する
      rows.push({
        deliveryTypeId: deliveryType.id,
        name: recordedItem.nameSnapshot,
        unitPrice: recordedItem.unitPriceSnapshot,
        isHidden: !deliveryType.isActive,
      });
    } else if (deliveryType.isActive) {
      // 未登録の使用中サイズは、現在の名称・単価で新しく入力できるようにする
      rows.push({
        deliveryTypeId: deliveryType.id,
        name: deliveryType.name,
        unitPrice: deliveryType.currentUnitPrice,
        isHidden: false,
      });
    }
  }

  // 配送サイズ一覧に無い保存済み明細も、金額を一致させるため非表示扱いで残す
  for (const recordedItem of recordedItems) {
    if (!rows.some((row) => row.deliveryTypeId === recordedItem.deliveryTypeId)) {
      rows.push({
        deliveryTypeId: recordedItem.deliveryTypeId,
        name: recordedItem.nameSnapshot,
        unitPrice: recordedItem.unitPriceSnapshot,
        isHidden: true,
      });
    }
  }

  return rows;
};

// 配送サイズ一覧と保存済み記録から、行・初期値・基準記録をまとめて作る
export const createDailyRecordFormBase = (
  deliveryTypes: DeliveryType[],
  dailyRecord: DailyRecord | null,
): DailyRecordFormBase => {
  const rows = buildDailyRecordRows(deliveryTypes, dailyRecord);

  return {
    dailyRecord,
    rows,
    values: {
      memo: dailyRecord?.memo ?? "",
      dailyRecordItems: rows.map((row) => ({
        deliveryTypeId: row.deliveryTypeId,
        quantity:
          dailyRecord?.dailyRecordItems.find(
            (item) => item.deliveryTypeId === row.deliveryTypeId,
          )?.quantity ?? 0,
      })),
      customRevenues: dailyRecord?.customRevenues ?? [],
    },
  };
};

const toSafeQuantity = (quantity: number | undefined) =>
  typeof quantity === "number" && Number.isFinite(quantity) ? quantity : 0;

// 日次記録のSWRキャッシュキー。useFetchで取得するキーと同じ形にする
export const getDailyRecordKey = (date: string) =>
  `/api/daily_records?date=${date}`;

// 保存開始時に確定した日付のキーだけへ、保存結果を反映する（再取得はしない）
// 保存中に別の日付へ移動しても、移動先のキャッシュを汚さない
// 保存は成功済みのため、キャッシュ反映の失敗は握りつぶす（保存失敗として扱わない）
export const cacheSavedDailyRecord = async (
  mutate: (
    key: string,
    data: DailyRecord,
    options: { revalidate: false },
  ) => Promise<unknown>,
  saveDate: string,
  saved: DailyRecord,
) => {
  try {
    await mutate(getDailyRecordKey(saveDate), saved, { revalidate: false });
  } catch {
    // 保存は成功しているため、キャッシュ反映の失敗を保存失敗として扱わない
  }
};

// 入力中の数量を、配送サイズIDから引けるようにする
export const getQuantityMap = (items: DailyRecordItemInput[] | undefined) =>
  new Map(
    (items ?? []).map((item) => [
      item.deliveryTypeId,
      toSafeQuantity(item.quantity),
    ]),
  );

// 各行の単価と数量から配送売上を計算する
export const calculateDeliveryRevenue = (
  rows: DailyRecordRow[],
  items: DailyRecordItemInput[] | undefined,
) => {
  const quantities = getQuantityMap(items);

  return rows.reduce(
    (total, row) =>
      total + row.unitPrice * (quantities.get(row.deliveryTypeId) ?? 0),
    0,
  );
};

// 更新時に送る明細。保存済み記録から数量が変わったIDだけを返す
// 変更なしは空配列。保存済みの数量を0にした場合は0を明示して送る
export const getChangedItems = (
  dailyRecord: DailyRecord,
  items: DailyRecordItemInput[],
): DailyRecordItemInput[] =>
  items
    .map((item) => ({
      deliveryTypeId: item.deliveryTypeId,
      quantity: toSafeQuantity(item.quantity),
    }))
    .filter((item) => {
      const savedQuantity =
        dailyRecord.dailyRecordItems.find(
          (saved) => saved.deliveryTypeId === item.deliveryTypeId,
        )?.quantity ?? 0;

      return item.quantity !== savedQuantity;
    });
