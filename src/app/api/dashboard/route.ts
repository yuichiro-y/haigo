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

    const revenueDifference =
      todaySummary !== null && previousSummary !== null
        ? todaySummary.totalRevenue - previousSummary.totalRevenue
        : null;

    const response: DashboardResponse = {
      todaySummary,
      previousSummary,
      revenueDifference,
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