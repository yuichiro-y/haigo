import { getCurrentAppUser } from "@/app/_lib/auth/getCurrentAppUser";
import { prisma } from "@/app/_lib/prisma/prisma";
import { MONTH_CHANGED_MESSAGE, getJstMonth } from "@/app/_lib/monthlyGoal";
import {
  getMonthlyGoal,
  saveMonthlyGoal,
  type SaveMonthlyGoalInput,
} from "@/app/_lib/server/monthlyGoal";
import {
  monthlyGoalAmountRequestSchema,
  monthlyGoalClearRequestSchema,
} from "@/app/_lib/validation/monthlyGoal";
import type { ApiErrorResponse } from "@/app/_types/api";
import type { ResolvedMonthlyGoal } from "@/app/_types/monthlyGoal";
import { NextRequest, NextResponse } from "next/server";

type ParsedRequest = Omit<SaveMonthlyGoalInput, "userId">;

// 本人の目標なので、共有キャッシュやブラウザに保存させない
const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

// 例外の本体にはクエリの値などが含まれ得るため、種類だけを記録する
const describeError = (error: unknown): string =>
  error instanceof Error ? error.name : "UnknownError";

const unauthorizedResponse = () =>
  NextResponse.json<ApiErrorResponse>(
    { message: "認証情報が取得できませんでした" },
    { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
  );

const invalidResponse = () =>
  NextResponse.json<ApiErrorResponse>(
    { message: "入力内容が正しくありません" },
    { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
  );

// PUT: 金額の変更。想定外の項目（userIdなど）が含まれる場合は不正として扱う
const parseAmountRequest = (body: unknown): ParsedRequest | null => {
  const result = monthlyGoalAmountRequestSchema.safeParse(body);

  if (!result.success) {
    return null;
  }

  const { targetAmount, ...target } = result.data;

  return { ...target, change: { targetAmount } };
};

// POST: 設定の解除。想定外の項目が含まれる場合は不正として扱う
const parseClearRequest = (body: unknown): ParsedRequest | null => {
  const result = monthlyGoalClearRequestSchema.safeParse(body);

  if (!result.success) {
    return null;
  }

  const { targetMonth, sourceMonth, version } = result.data;

  return { targetMonth, sourceMonth, version, change: { clear: true } };
};

const save = async (
  request: NextRequest,
  parse: (body: unknown) => ParsedRequest | null,
) => {
  try {
    const appUser = await getCurrentAppUser(request);

    if (!appUser) {
      return unauthorizedResponse();
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return invalidResponse();
    }

    const parsed = parse(body);

    if (parsed === null) {
      return invalidResponse();
    }

    const result = await saveMonthlyGoal(prisma, {
      ...parsed,
      userId: appUser.id,
    });

    if (result.status === "month_changed") {
      return NextResponse.json<ApiErrorResponse>(
        { message: MONTH_CHANGED_MESSAGE },
        { status: 409, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    if (result.status === "conflict") {
      return NextResponse.json<ApiErrorResponse>(
        {
          message:
            "目標が他の操作で更新されました。最新の情報を確認して、もう一度設定してください。",
        },
        { status: 409, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    return NextResponse.json<ResolvedMonthlyGoal>(result.goal, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (error) {
    console.error("月次目標の保存エラー:", describeError(error));

    return NextResponse.json<ApiErrorResponse>(
      { message: "月次目標の保存に失敗しました" },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
};

// 今月の目標を取得する
export async function GET(request: NextRequest) {
  try {
    const appUser = await getCurrentAppUser(request);

    if (!appUser) {
      return unauthorizedResponse();
    }

    const goal = await getMonthlyGoal(
      prisma,
      appUser.id,
      getJstMonth(new Date()),
    );

    return NextResponse.json<ResolvedMonthlyGoal>(goal, {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (error) {
    console.error("月次目標の取得エラー:", describeError(error));

    return NextResponse.json<ApiErrorResponse>(
      { message: "月次目標の取得に失敗しました" },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
}

// 今月の目標金額を保存する
export async function PUT(request: NextRequest) {
  return save(request, parseAmountRequest);
}

// 今月以降の目標設定を解除する
export async function POST(request: NextRequest) {
  return save(request, parseClearRequest);
}
