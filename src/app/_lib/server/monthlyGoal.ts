import type { PrismaClient } from "@/generated/prisma/client";
import { getJstMonth, nextGoal, resolveGoal } from "@/app/_lib/monthlyGoal";
import type {
  MonthlyGoalChange,
  RecentMonthlyGoal,
  ResolvedMonthlyGoal,
} from "@/app/_types/monthlyGoal";

// 月間目標の読み書きに使うPrismaの操作だけを切り出した型
export type MonthlyGoalDb = {
  monthlyGoal: Pick<
    PrismaClient["monthlyGoal"],
    "findFirst" | "create" | "updateMany"
  >;
};

export type MonthlyGoalTransactionClient = MonthlyGoalDb & {
  $transaction: <T>(run: (tx: MonthlyGoalDb) => Promise<T>) => Promise<T>;
};

export type SaveMonthlyGoalInput = {
  userId: string;
  targetMonth: string;
  sourceMonth: string | null;
  version: number | null;
  change: MonthlyGoalChange;
};

export type SaveMonthlyGoalResult =
  | { status: "saved"; goal: ResolvedMonthlyGoal }
  | { status: "month_changed" }
  | { status: "conflict" };

const toMonthStartDate = (month: string): Date =>
  new Date(`${month}-01T00:00:00.000Z`);

const toMonth = (date: Date): string => date.toISOString().slice(0, 7);

// 本人の、対象月より前にある金額が設定された最新の目標を探す（参考表示用）
const findRecentGoal = async (
  db: MonthlyGoalDb,
  userId: string,
  monthStart: Date,
): Promise<RecentMonthlyGoal | null> => {
  const recentRow = await db.monthlyGoal.findFirst({
    where: {
      userId,
      targetMonth: { lt: monthStart },
      targetAmount: { not: null },
    },
    orderBy: { targetMonth: "desc" },
    select: { targetMonth: true, targetAmount: true },
  });

  return recentRow === null || recentRow.targetAmount === null
    ? null
    : {
        targetMonth: toMonth(recentRow.targetMonth),
        targetAmount: recentRow.targetAmount,
      };
};

// 対象月に有効な本人の月間目標を取得する
export const getMonthlyGoal = async (
  db: MonthlyGoalDb,
  userId: string,
  month: string,
): Promise<ResolvedMonthlyGoal> => {
  const monthStart = toMonthStartDate(month);

  // 対象月以前の最新1件（当月の行がなければ過去の行）。金額が未設定（解除）の行も有効
  const latestRow = await db.monthlyGoal.findFirst({
    where: { userId, targetMonth: { lte: monthStart } },
    orderBy: { targetMonth: "desc" },
    select: {
      targetMonth: true,
      targetAmount: true,
      version: true,
    },
  });

  const latest =
    latestRow === null
      ? null
      : {
          targetMonth: toMonth(latestRow.targetMonth),
          targetAmount: latestRow.targetAmount,
          version: latestRow.version,
        };

  const resolved = resolveGoal(month, latest, null);

  if (resolved.targetAmount !== null) {
    return resolved;
  }

  // 当月の有効額が未設定のときだけ、参考用に当月より前の最新の金額を探す
  const recentGoal = await findRecentGoal(db, userId, monthStart);

  return resolveGoal(month, latest, recentGoal);
};

const hasErrorCode = (error: unknown, code: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === code;

// 当月の月間目標を保存（金額の設定・解除）する。過去月の行は書き換えず、行も削除しない
export const saveMonthlyGoal = async (
  db: MonthlyGoalTransactionClient,
  input: SaveMonthlyGoalInput,
  getNow: () => Date = () => new Date(),
): Promise<SaveMonthlyGoalResult> => {
  const { userId, targetMonth } = input;

  if (getJstMonth(getNow()) !== targetMonth) {
    return { status: "month_changed" };
  }

  try {
    return await db.$transaction(
      async (tx): Promise<SaveMonthlyGoalResult> => {
        // 最新の状態を読み直し、画面が参照していた月と版から変わっていないか確認する
        const current = await getMonthlyGoal(tx, userId, targetMonth);

        if (
          current.sourceMonth !== input.sourceMonth ||
          current.version !== input.version
        ) {
          return { status: "conflict" };
        }

        const next = nextGoal(input.change);
        const monthStart = toMonthStartDate(targetMonth);

        // 解除後も参考表示できるよう、当月より前の行だけから直近の金額を探す
        const recentGoal =
          next.targetAmount === null
            ? await findRecentGoal(tx, userId, monthStart)
            : null;

        // 書き込み直前にも月が変わっていないか確認する
        if (getJstMonth(getNow()) !== targetMonth) {
          return { status: "month_changed" };
        }

        let savedVersion = 1;

        if (current.sourceMonth === targetMonth && current.version !== null) {
          // 当月の行がある場合は、版が一致するときだけ更新する
          const { count } = await tx.monthlyGoal.updateMany({
            where: {
              userId,
              targetMonth: monthStart,
              version: current.version,
            },
            data: {
              targetAmount: next.targetAmount,
              version: { increment: 1 },
            },
          });

          if (count === 0) {
            return { status: "conflict" };
          }

          savedVersion = current.version + 1;
        } else {
          await tx.monthlyGoal.create({
            data: {
              userId,
              targetMonth: monthStart,
              targetAmount: next.targetAmount,
            },
          });
        }

        return {
          status: "saved",
          goal: {
            targetMonth,
            targetAmount: next.targetAmount,
            sourceMonth: targetMonth,
            version: savedVersion,
            recentGoal,
          },
        };
      },
    );
  } catch (error) {
    // 同時に当月の行が作られた場合（複合一意制約違反）も競合として扱う
    if (hasErrorCode(error, "P2002")) {
      return { status: "conflict" };
    }

    throw error;
  }
};
