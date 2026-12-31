"use client";

import {
  DailyRecord,
  UpdateDailyRecordInput,
  updateDailyRecordSchema,
} from "@/app/_lib/validation/dailyRecord";
import { DeliveryType } from "@/app/_lib/validation/deliveryType";
import { Button } from "@/app/_components/Button/Button";
import { Input } from "@/app/_components/Input/Input";
import { zodResolver } from "@hookform/resolvers/zod";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import {
  calculateDeliveryRevenue,
  createDailyRecordFormBase,
  getChangedItems,
  getQuantityMap,
} from "./dailyRecordItems";

type DailyRecordFormProps = {
  deliveryTypes: DeliveryType[];
  dailyRecord: DailyRecord | null;
  // target: 更新対象の保存済み記録（未登録ならnull）。成功時は確定した記録、失敗時はnullを返す
  onSave: (
    target: DailyRecord | null,
    values: UpdateDailyRecordInput,
  ) => Promise<DailyRecord | null>;
};

export const DailyRecordForm = ({
  deliveryTypes,
  dailyRecord,
  onSave,
}: DailyRecordFormProps) => {
  // 編集の基準にする行と記録。編集中は props が変わっても差し替えない
  const [base, setBase] = useState(() =>
    createDailyRecordFormBase(deliveryTypes, dailyRecord),
  );
  // 基準を作ったときの props。新しい props が来たか判定するために保持する
  const [source, setSource] = useState({ deliveryTypes, dailyRecord });
  const isSavingRef = useRef(false);

  // 入力値の管理とZodによる送信前の検証を設定する
  // values は基準が変わったときだけ変わるため、編集中の入力は上書きされない
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    reset,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UpdateDailyRecordInput>({
    resolver: zodResolver(updateDailyRecordSchema),
    defaultValues: base.values,
    values: base.values,
  });

  // 未編集かつ保存中でないときだけ、再取得された最新の内容を基準に取り込む
  if (
    !isDirty &&
    !isSubmitting &&
    (source.deliveryTypes !== deliveryTypes ||
      source.dailyRecord !== dailyRecord)
  ) {
    setSource({ deliveryTypes, dailyRecord });
    setBase(createDailyRecordFormBase(deliveryTypes, dailyRecord));
  }

  // ユーザーが自由に追加・削除できる追加収益欄を管理する
  const { fields, append, remove } = useFieldArray({
    control,
    name: "customRevenues",
  });

  // ＋－ボタンで数量を変更し、0件未満にならないようにする
  const changeQuantity = (index: number, difference: number) => {
    const currentQuantity = getValues(`dailyRecordItems.${index}.quantity`);
    const safeQuantity = Number.isFinite(currentQuantity) ? currentQuantity : 0;

    setValue(
      `dailyRecordItems.${index}.quantity`,
      Math.max(0, safeQuantity + difference),
      {
        shouldDirty: true,
        shouldValidate: true,
      },
    );
  };

  // 数量の変更を監視し、小計と配送売上をリアルタイムで再計算する
  const watchedItems = useWatch({
    control,
    name: "dailyRecordItems",
  });

  const quantities = getQuantityMap(watchedItems);
  const deliveryRevenue = calculateDeliveryRevenue(base.rows, watchedItems);

  // 追加収益の変更を監視し、追加収益合計をリアルタイムで再計算する
  const watchedCustomRevenues = useWatch({
    control,
    name: "customRevenues",
  });

  const customRevenueTotal = (watchedCustomRevenues ?? []).reduce(
    (total, customRevenue) => {
      const amount = customRevenue?.amount;

      return total + (Number.isFinite(amount) ? amount : 0);
    },
    0,
  );

  // 配送売上と追加収益を合算して、本日の売上合計を作る
  const totalRevenue = deliveryRevenue + customRevenueTotal;

  // 保存済みなら変更した数量だけ、未登録なら全行を送る。成功したときだけ確定結果で入力を作り直す
  const submit = async (values: UpdateDailyRecordInput) => {
    // 保存中の連打（Enterキーなど）を防ぐ
    if (isSavingRef.current) {
      return;
    }

    isSavingRef.current = true;

    try {
      const savedDailyRecord = await onSave(base.dailyRecord, {
        ...values,
        dailyRecordItems: base.dailyRecord
          ? getChangedItems(base.dailyRecord, values.dailyRecordItems)
          : values.dailyRecordItems,
      });

      // 失敗時は入力を保持する
      if (!savedDailyRecord) {
        return;
      }

      const nextBase = createDailyRecordFormBase(
        deliveryTypes,
        savedDailyRecord,
      );

      setBase(nextBase);
      reset(nextBase.values);
    } finally {
      isSavingRef.current = false;
    }
  };

  return (
    <form className="space-y-3 pb-4" onSubmit={(event) => void handleSubmit(submit)(event)}>
      {base.rows.map((row, index) => {
        // 配送サイズごとの数量と単価から、その行の小計を計算する
        const safeQuantity = quantities.get(row.deliveryTypeId) ?? 0;

        const subtotal = row.unitPrice * safeQuantity;

        return (
          <div
            key={row.deliveryTypeId}
            className={`rounded-xl border-2 p-4 shadow-sm transition-colors ${
              safeQuantity > 0
                ? "border-primary/40 bg-secondary"
                : "border-border bg-card"
            }`}
          >
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2 border-b border-dashed border-border pb-1">
                <p className="min-w-0 break-words text-sm font-bold">
                  {row.name}
                </p>
                {row.isHidden && (
                  <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                    非表示中
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <span>¥</span>
                <span className="min-w-16 rounded-full bg-muted px-3 py-1 text-center font-bold text-foreground">
                  {row.unitPrice.toLocaleString("ja-JP")}
                </span>
                <span>/件</span>
                <p className="font-semibold text-primary">
                  ¥{subtotal.toLocaleString("ja-JP")}
                </p>
                <Trash2
                  size={15}
                  aria-hidden="true"
                  className="ml-0.5 text-muted-foreground"
                />
              </div>
            </div>

            <div className="mt-3 flex h-14 items-center justify-between">
              <Button
                type="button"
                variant="secondary"
                onClick={() => changeQuantity(index, -1)}
                disabled={isSubmitting}
                aria-label={`${row.name}を1件減らす`}
                className="size-13 rounded-xl"
              >
                <Minus size={22} aria-hidden="true" />
              </Button>

              <input
                type="hidden"
                {...register(`dailyRecordItems.${index}.deliveryTypeId`)}
              />
              <input
                {...register(`dailyRecordItems.${index}.quantity`, {
                  valueAsNumber: true,
                })}
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                disabled={isSubmitting}
                aria-label={`${row.name}の件数`}
                onFocus={(event) => event.currentTarget.select()}
                className={`w-24 bg-transparent px-3 py-2 text-center text-3xl font-bold outline-none disabled:opacity-50 ${
                  safeQuantity > 0 ? "text-primary" : "text-muted-foreground/30"
                }
                [appearance:textfield]
                [&::-webkit-inner-spin-button]:appearance-none
                [&::-webkit-outer-spin-button]:appearance-none`}
              />

              <Button
                type="button"
                onClick={() => changeQuantity(index, 1)}
                disabled={isSubmitting}
                aria-label={`${row.name}を1件増やす`}
                className="size-13 rounded-xl"
              >
                <Plus size={22} aria-hidden="true" />
              </Button>
            </div>
          </div>
        );
      })}

      {/* 追加された収益の数だけ、名称・金額・削除ボタンを表示する */}
      {fields.map((field, index) => (
        <div
          key={field.id}
          className="rounded-xl border border-border bg-card p-3 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Input
              {...register(`customRevenues.${index}.name`)}
              type="text"
              placeholder="追加収益名"
              disabled={isSubmitting}
              className="min-w-0 flex-1"
            />

            <span className="text-sm text-muted-foreground">¥</span>
            <Input
              {...register(`customRevenues.${index}.amount`, {
                valueAsNumber: true,
              })}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              placeholder="金額"
              disabled={isSubmitting}
              className="w-24 text-right font-bold"
            />

            <Button
              type="button"
              variant="ghost"
              onClick={() => remove(index)}
              disabled={isSubmitting}
              aria-label="追加収益を削除"
              className="size-9 shrink-0 rounded-lg"
            >
              <Trash2 size={17} aria-hidden="true" />
            </Button>
          </div>

          {errors.customRevenues?.[index]?.name && (
            <p className="mt-2 text-xs text-destructive" role="alert">
              {errors.customRevenues[index]?.name?.message}
            </p>
          )}

          {errors.customRevenues?.[index]?.amount && (
            <p className="mt-2 text-xs text-destructive" role="alert">
              {errors.customRevenues[index]?.amount.message}
            </p>
          )}
        </div>
      ))}

      {/* 追加収益の入力欄を1行増やす */}
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          append({
            name: "",
            amount: 0,
          })
        }
        disabled={isSubmitting}
        className="w-full gap-1 rounded-xl px-4 py-3 text-sm font-medium"
      >
        <Plus size={16} aria-hidden="true" />
        追加収益を追加
      </Button>

      {/* メモ欄 */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <label
          htmlFor="memo"
          className="mb-2 block text-xs font-medium text-muted-foreground"
        >
          メモ
        </label>

        <textarea
          id="memo"
          {...register("memo")}
          disabled={isSubmitting}
          placeholder="今日のメモを入力"
          rows={3}
          className="w-full resize-none bg-transparent text-base md:text-sm outline-none placeholder:text-border disabled:opacity-50"
        />
      </div>

      <div className="mt-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="space-y-1 text-xs text-muted-foreground">
          <p className="flex items-center justify-between">
            <span>配送売上</span>
            <span>¥{deliveryRevenue.toLocaleString("ja-JP")}</span>
          </p>

          <p className="flex items-center justify-between">
            <span>追加収益</span>
            <span>¥{customRevenueTotal.toLocaleString("ja-JP")}</span>
          </p>
        </div>

        <p className="mt-3 flex items-center justify-between border-t border-border pt-3">
          <span className="text-sm text-muted-foreground">本日合計</span>
          <span className="text-2xl font-bold text-primary">
            ¥{totalRevenue.toLocaleString("ja-JP")}
          </span>
        </p>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="mt-3 w-full rounded-xl px-4 py-3.5 text-sm font-bold"
        >
          {isSubmitting
            ? "保存中..."
            : base.dailyRecord
              ? "更新する"
              : "保存する"}
        </Button>
      </div>
    </form>
  );
};
