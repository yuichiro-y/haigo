-- 月間目標の「方式」(carry_forward) を廃止し、設定した金額を翌月以降も自動で引き継ぐ仕様にする。
-- 解除は金額 NULL の当月行で表すため、旧「毎月設定する」の過去行は、翌月に金額 NULL の停止行を作って
-- 従来どおり翌月から未設定になるようにしてから、列を削除する。

BEGIN;

LOCK TABLE "monthly_goals" IN ACCESS EXCLUSIVE MODE;

-- 日本時間の当月より後の行が既にある場合は、停止行の意味が変わってしまうため中断する
DO $$
DECLARE
  jst_month_start DATE := date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo')::date;
BEGIN
  IF EXISTS (
    SELECT 1 FROM "monthly_goals" WHERE "target_month" > jst_month_start
  ) THEN
    RAISE EXCEPTION 'monthly_goals has rows after the current JST month (%); aborting migration', jst_month_start;
  END IF;
END
$$;

-- 旧「毎月設定する」(carry_forward = false) で金額が正の過去行について、
-- 翌月が日本時間の当月以前で、同じユーザーの翌月行がまだ無いときだけ、金額 NULL の停止行を作る。
-- 当月の行は翌月が未来になるため停止行を作らず、そのまま継続する。既存行は ON CONFLICT で保護する。
WITH jst AS (
  SELECT date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo')::date AS month_start
)
INSERT INTO "monthly_goals" ("id", "user_id", "target_month", "target_amount", "updated_at")
SELECT
  gen_random_uuid(),
  g."user_id",
  (g."target_month" + INTERVAL '1 month')::date,
  NULL::integer,
  CURRENT_TIMESTAMP
FROM "monthly_goals" AS g
CROSS JOIN jst
WHERE g."carry_forward" = false
  AND g."target_amount" > 0
  AND g."target_month" < jst.month_start
  AND (g."target_month" + INTERVAL '1 month')::date <= jst.month_start
  AND NOT EXISTS (
    SELECT 1
    FROM "monthly_goals" AS n
    WHERE n."user_id" = g."user_id"
      AND n."target_month" = (g."target_month" + INTERVAL '1 month')::date
  )
ON CONFLICT ("user_id", "target_month") DO NOTHING;

ALTER TABLE "monthly_goals" DROP COLUMN "carry_forward";

COMMIT;
