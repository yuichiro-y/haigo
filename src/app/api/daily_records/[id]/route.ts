import { getCurrentAppUser } from "@/app/_lib/auth/getCurrentAppUser";
import { prisma } from "@/app/_lib/prisma/prisma";
import {
  dailyRecordIdSchema,
  updateDailyRecordSchema,
  type DailyRecord,
} from "@/app/_lib/validation/dailyRecord";
import type { ApiErrorResponse } from "@/app/_types/api";
import { Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";

type RouteContext = {
  params: Promise<{ id: string }>;
};

// 日次記録の選択項目
const dailyRecordSelect = {
  id: true,
  memo: true,
  dailyRecordItems: {
    select: {
      deliveryTypeId: true,
      quantity: true,
      nameSnapshot: true,
      unitPriceSnapshot: true,
    },
  },
  customRevenues: {
    select: {
      name: true,
      amount: true,
    },
  },
} satisfies Prisma.DailyRecordSelect;

// 別の操作と競合したときのPrismaエラーコード
// P2002: 一意制約違反 / P2025: 更新対象なし / P2018: 必要な関連データなし
const conflictErrorCodes = ["P2002", "P2025", "P2018"];

export async function PATCH(
  request: NextRequest,
  context: RouteContext,
): Promise<NextResponse<DailyRecord | ApiErrorResponse>> {
  try {
    // ログイン中のユーザーを取得する
    const appUser = await getCurrentAppUser(request);

    // ユーザーが取得できなければ401を返す
    if (!appUser) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "認証情報が確認できませんでした" },
        { status: 401 },
      );
    }
    // URLから日次記録IDを取得する
    const { id } = await context.params;
    const idResult = dailyRecordIdSchema.safeParse(id);
    // 日次記録IDが正しくない場合は400を返す
    if (!idResult.success) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "日次記録IDが正しくありません" },
        { status: 400 },
      );
    }

    // ログインユーザーが所有する日次記録かどうかを確認する
    const ownedDailyRecord = await prisma.dailyRecord.findFirst({
      where: {
        id: idResult.data,
        userId: appUser.id,
      },
      select: {
        id: true,
        dailyRecordItems: {
          select: {
            deliveryTypeId: true,
          },
        },
      },
    });

    if (!ownedDailyRecord) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "日次記録が見つかりません" },
        { status: 404 },
      );
    }

    // リクエストボディを検証する
    const result = updateDailyRecordSchema.safeParse(await request.json());

    if (!result.success) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "入力内容が正しくありません" },
        { status: 400 },
      );
    }

    const { memo, dailyRecordItems, customRevenues } = result.data;

    // 0の明示も含め、同じIDが複数送られていないか確認する
    const submittedIds = dailyRecordItems.map((item) => item.deliveryTypeId);

    if (new Set(submittedIds).size !== submittedIds.length) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "配送サイズが重複しています" },
        { status: 400 },
      );
    }

    // この記録に保存済みの配送サイズID
    const savedIds = new Set(
      ownedDailyRecord.dailyRecordItems.map((item) => item.deliveryTypeId),
    );

    // 送られなかった明細は触らない。数量0が明示されたものだけを削除対象にする
    const zeroTypeIds = dailyRecordItems
      .filter((item) => item.quantity === 0)
      .map((item) => item.deliveryTypeId);

    const positiveItems = dailyRecordItems.filter((item) => item.quantity > 0);

    // 保存済みの明細は数量だけ更新する。名称・単価のSnapshotは変えない
    const quantityUpdates = positiveItems.filter((item) =>
      savedIds.has(item.deliveryTypeId),
    );

    // 保存されていない明細は新規追加。使用中の自分の配送サイズだけ許可する
    const newItems = positiveItems.filter(
      (item) => !savedIds.has(item.deliveryTypeId),
    );
    const newTypeIds = newItems.map((item) => item.deliveryTypeId);

    const deliveryTypes =
      newTypeIds.length > 0
        ? await prisma.deliveryType.findMany({
            where: {
              id: {
                in: newTypeIds,
              },
              userId: appUser.id,
              isActive: true,
            },
            select: {
              id: true,
              name: true,
              currentUnitPrice: true,
            },
          })
        : [];

    // 見つからない、他人の、非表示の配送サイズがあれば拒否する
    if (deliveryTypes.length !== newTypeIds.length) {
      return NextResponse.json<ApiErrorResponse>(
        { message: "存在しない配送サイズが含まれています" },
        { status: 400 },
      );
    }

    // 新規明細には現在の名称・単価をSnapshotとして保存する
    const newItemsWithSnapshots = [];

    for (const item of newItems) {
      const deliveryType = deliveryTypes.find(
        (type) => type.id === item.deliveryTypeId,
      );

      if (!deliveryType) {
        return NextResponse.json<ApiErrorResponse>(
          { message: "存在しない配送サイズが含まれています" },
          { status: 400 },
        );
      }

      newItemsWithSnapshots.push({
        deliveryTypeId: item.deliveryTypeId,
        quantity: item.quantity,
        nameSnapshot: deliveryType.name,
        unitPriceSnapshot: deliveryType.currentUnitPrice,
      });
    }

    // 日次記録を更新する。明細は送られたIDだけを差分で変更し、他の明細は保持する
    const updatedDailyRecord = await prisma.dailyRecord.update({
      where: {
        id: ownedDailyRecord.id,
        userId: appUser.id,
      },
      data: {
        memo: memo.trim() || null,

        dailyRecordItems: {
          update: quantityUpdates.map((item) => ({
            where: {
              dailyRecordId_deliveryTypeId: {
                dailyRecordId: ownedDailyRecord.id,
                deliveryTypeId: item.deliveryTypeId,
              },
            },
            data: {
              quantity: item.quantity,
            },
          })),
          create: newItemsWithSnapshots,
          // 数量0が明示されたIDだけを、この記録の明細から削除する
          ...(zeroTypeIds.length > 0
            ? {
                deleteMany: {
                  deliveryTypeId: {
                    in: zeroTypeIds,
                  },
                },
              }
            : {}),
        },
        customRevenues: {
          deleteMany: {},
          create: customRevenues,
        },
      },
      select: dailyRecordSelect,
    });

    return NextResponse.json<DailyRecord>(updatedDailyRecord);
  } catch (error) {
    // 別の操作で明細が変わった場合は409を返し、再読み込みを案内する
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      conflictErrorCodes.includes(error.code)
    ) {
      return NextResponse.json<ApiErrorResponse>(
        {
          message:
            "他の操作で記録が変更されました。保存されていません。画面を再読み込みしてからもう一度お試しください",
        },
        { status: 409 },
      );
    }

    console.error("日次記録更新エラー:", error);

    return NextResponse.json<ApiErrorResponse>(
      { message: "日次記録の更新に失敗しました" },
      { status: 500 },
    );
  }
}
