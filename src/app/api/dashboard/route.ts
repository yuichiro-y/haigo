import { getCurrentAppUser } from "@/app/_lib/auth/getCurrentAppUser";
import { prisma } from "@/app/_lib/prisma/prisma";
import { NextRequest, NextResponse } from "next/server";
import type { DashboardResponse } from "@/app/_types/dashboard";

export async function GET(request: NextRequest) {
  try{
    const appUser = await getCurrentAppUser(request);

    if (!appUser) {
      return NextResponse.json(
        { message: "認証情報が取得できませんでした"},
        { status: 401 },
      );
    }

    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Tokyo",
    }).format(new Date());

    const workDate = new Date(`${today}T00:00:00.000Z`);

    // 週の開始日を取得する。週の開始日は日曜日
    const weekStart = new Date(workDate);
    weekStart.setUTCDate(
      weekStart.getUTCDate() - weekStart.getUTCDay(),
    );

    // 月の開始日を取得する
    const monthStart = new Date(workDate);
    monthStart.setUTCDate(1);

    // 今日の記録を取得する。記録がない場合はnullを返す
    const dailyRecord = await prisma.dailyRecord.findUnique({
      where: {
        userId_workDate: {
          userId: appUser.id,
          workDate,
        },
      },
      select: {
        id: true,
        workDate: true,
        dailyRecordItems: {
          select: {
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
        customRevenues: {
          select: {
            amount: true,
          },
        },
      },
    });

    // 今日の記録が存在する場合に、今日の収益を計算する。存在しない場合はnull
    const todaySummary = dailyRecord
      ? {
        id: dailyRecord.id,
        workDate: today,
        totalQuantity: dailyRecord.dailyRecordItems.reduce(
          (total, item) => total + item.quantity,
          0,
        ),
        totalRevenue:
          dailyRecord.dailyRecordItems.reduce(
            (total, item) => total + item.quantity * item.unitPriceSnapshot,
            0,
          ) +
          dailyRecord.customRevenues.reduce(
            (total, revenue) => total + revenue.amount,
            0,
          ),
        }
      : null;

    // 前回記録の取得。前回の記録が存在しない場合はnull
    const previousRecord = await prisma.dailyRecord.findFirst({
      where: {
        userId: appUser.id,
        workDate: {
          lt: workDate,
        },
        OR: [
          {
            dailyRecordItems: {
              some: {
                quantity: { gt: 0 },
                unitPriceSnapshot: { gt: 0 },
              },
            },
          },
          {
            customRevenues: {
              some: {
                amount: { gt: 0 },
              },
            },
          },
        ],
      },
      orderBy: {
        workDate: "desc",
      },
      select: {
        workDate: true,
        dailyRecordItems: {
          select: {
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
        customRevenues: {
          select: {
            amount: true,
          },
        },
      },
    });

    // 前回の記録が存在する場合に、前回の収益を計算する
    const previousSummary = previousRecord
    ? {
        workDate: previousRecord.workDate.toISOString().slice(0, 10),
        totalRevenue:
          previousRecord.dailyRecordItems.reduce(
            (total, item) => total + item.quantity * item.unitPriceSnapshot,
            0,
          ) +
          previousRecord.customRevenues.reduce(
            (total, revenue) => total + revenue.amount,
            0,
          ),
      }
    : null;

    // 今日の収益と前回の収益が両方とも存在する場合に差分を計算する
    const revenueDifference =
      todaySummary !== null && previousSummary !== null
        ? todaySummary.totalRevenue - previousSummary.totalRevenue
        : null;

    // 週間の記録を取得する
    const weeklyRecords = await prisma.dailyRecord.findMany({
      where: {
        userId: appUser.id,
        workDate: {
          gte: weekStart,
          lte: workDate,
        },
      },
      select: {
        dailyRecordItems: {
          select: {
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
        customRevenues: {
          select: {
            amount: true,
          },
        },
      },
    });

    // 週間収益
    const weeklyRevenue = weeklyRecords.reduce((total, record) => {
      const deliveryRevenue = record.dailyRecordItems.reduce(
        (sum, item) => sum + item.quantity * item.unitPriceSnapshot,
        0,
      );

      const customRevenue = record.customRevenues.reduce(
        (sum, revenue) => sum + revenue.amount,
        0,
      );

      return total + deliveryRevenue + customRevenue;
    },0);

    // 月間記録の取得
    const monthlyRecords = await prisma.dailyRecord.findMany({
      where: {
        userId: appUser.id,
        workDate: {
          gte: monthStart,
          lte: workDate,
        },
      },
      select: {
        workDate: true,
        dailyRecordItems: {
          select: {
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
        customRevenues: {
          select: {
            amount: true,
          },
        },
      },
    });

    // 月間の配達数の合計
    const monthlyQuantity = monthlyRecords.reduce(
      (total, record) =>
        total + record.dailyRecordItems.reduce(
          (sum, item) => sum + item.quantity,
          0,
        ),
      0,
    );

    // 月間の各日の収益の計算
    const monthlyDays = monthlyRecords.map((record) => {
      const deliveryRevenue = record.dailyRecordItems.reduce(
        (total, item) => total + item.quantity * item.unitPriceSnapshot,
        0,
      );

      // 月間の各日の収益にカスタム収益を加算する
      const customRevenue = record.customRevenues.reduce(
        (total, revenue) => total + revenue.amount,
        0,
      );

      return {
        workDate: record.workDate.toISOString().slice(0, 10),
        totalRevenue: deliveryRevenue + customRevenue,
      };
    });

    // 月間の各日の収益を合計する
    const monthlyRevenue = monthlyDays.reduce(
      (total, day) => total + day.totalRevenue,
      0,
    );

    // 収益が1円以上ある日をカウントする
    const monthlyOperatingDays = monthlyDays.filter(
      (day) => day.totalRevenue > 0,
    ).length;

    // 稼働が0の場合は平均収益を0にする
    const monthlyAverageRevenue =
      monthlyOperatingDays > 0
        ? monthlyRevenue / monthlyOperatingDays
        : 0;

    const monthlyGoal = await prisma.monthlyGoal.findUnique({
      where: {
        userId_targetMonth: {
          userId: appUser.id,
          targetMonth: monthStart,
        },
      },
      select: {
        targetAmount: true,
      },
    });

    const monthlyTargetAmount = monthlyGoal?.targetAmount ?? null;

    const monthlyAchievementRate =
      monthlyTargetAmount !== null && monthlyTargetAmount > 0
        ? (monthlyRevenue / monthlyTargetAmount) * 100
        : null;

    const monthlyRemainingAmount =
      monthlyTargetAmount !== null && monthlyTargetAmount > 0
        ? Math.max(0, monthlyTargetAmount - monthlyRevenue)
        : null;

    const recentRecords = await prisma.dailyRecord.findMany({
      where: {
        userId: appUser.id,
        workDate: {
          lte: workDate,
        },
      },
      orderBy: {
        workDate: "desc",
      },
      take: 10,
      select: {
        id: true,
        workDate: true,
        dailyRecordItems: {
          select: {
            quantity: true,
            unitPriceSnapshot: true,
          },
        },
        customRevenues: {
          select: {
            amount: true,
          },
        },
      },
    });

    const recentSummaries = recentRecords.map((record) => ({
      id: record.id,
      workDate: record.workDate.toISOString().slice(0, 10),
      totalQuantity: record.dailyRecordItems.reduce(
        (total, item) => total + item.quantity,
        0,
      ),
      totalRevenue:
        record.dailyRecordItems.reduce(
          (total, item) => total + item.quantity * item.unitPriceSnapshot,
          0,
        ) +
        record.customRevenues.reduce(
          (total, revenue) => total + revenue.amount,
          0,
        ),
    }));

    const response: DashboardResponse = {
      todaySummary,
      previousSummary,
      revenueDifference,
      weeklyRevenue,
      monthlyQuantity,
      monthlyRevenue,
      monthlyOperatingDays,
      monthlyAverageRevenue,
      monthlyTargetAmount,
      monthlyAchievementRate,
      monthlyRemainingAmount,
      recentSummaries,
    };

    return NextResponse.json(response);
  } catch(error) {
    console.error("ダッシュボード取得エラー:", error);

    return NextResponse.json(
      { message: "ダッシュボード情報の取得に失敗しました" },
      { status: 500 },
    );
  }
}