import { getCurrentAppUser } from "@/app/_lib/auth/getCurrentAppUser";
import { monthlyGoalSchema } from "@/app/_lib/validation/monthlyGoal";
import { NextRequest, NextResponse } from "next/server";


export async function PUT(request: NextRequest) {
  try {
    const appUser = await getCurrentAppUser(request);

    if (!appUser) {
      return NextResponse.json(
        { message: "認証情報が取得できませんでした" },
        { status: 401 },
      );
    }

    const result = monthlyGoalSchema.safeParse(await request.json());

    if (!result.success) {
      return NextResponse.json(
        { message: "入力内容が正しくありません" },
        { status: 400 },
      );
    }

    const { targetMonth, targetAmount } = result.data;


  } catch (error) {
    console.error("月次目標の保存エラー:", error);

    return NextResponse.json(
      { message: "月次目標の保存に失敗しました" },
      { status: 500 },
    );
  }
}