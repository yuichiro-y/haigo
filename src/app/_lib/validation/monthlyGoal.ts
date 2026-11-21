import { z } from "zod";

export const monthlyGoalSchema = z.object({
  targetMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  targetAmount: z.number().int().min(1).max(2147483647),
});

export type MonthlyGoalInput = z.infer<typeof monthlyGoalSchema>;1