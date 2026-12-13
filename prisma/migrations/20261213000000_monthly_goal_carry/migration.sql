-- 月間目標: 金額を未設定(NULL)可にし、翌月以降の引き継ぎ方式と楽観ロック用の版を追加する。
-- 既存行の金額は保持し、データの削除・書き換えは行わない。
-- 対象月は必ず月初日、金額は未設定(NULL)または正の値、版は正の値とする。
-- 制約の追加に失敗したときに列の変更だけが残らないよう、1つのALTER TABLEにまとめる。

-- AlterTable
ALTER TABLE "monthly_goals"
  ALTER COLUMN "target_amount" DROP NOT NULL,
  ADD COLUMN "carry_forward" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "monthly_goals_target_month_first_day_check"
    CHECK (EXTRACT(DAY FROM "target_month") = 1),
  ADD CONSTRAINT "monthly_goals_target_amount_positive_check"
    CHECK ("target_amount" IS NULL OR "target_amount" > 0),
  ADD CONSTRAINT "monthly_goals_version_positive_check"
    CHECK ("version" > 0);
