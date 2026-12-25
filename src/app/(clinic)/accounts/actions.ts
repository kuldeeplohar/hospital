"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

const mode = z.enum(["CASH", "UPI", "CARD", "BANK"]);

export const expenseAction = clinicAction("expense.add", { permission: "expense.manage", schema: z.strictObject({ date: f.isoDate(), category: f.text(60), amount: f.rupees({ min: 1 }), mode, reference: f.optionalText(60), note: f.optionalText(200) }) }, async (input, ctx) => {
  await ctx.services.accounts.addExpense(ctx.actor, input);
  revalidatePath("/accounts");
  return { ok: true };
});
export const vendorPayAction = clinicAction("vendor.pay", { permission: "vendor.pay", schema: z.strictObject({ supplierId: f.uuid(), date: f.isoDate(), amount: f.rupees({ min: 1 }), mode, reference: f.optionalText(60), note: f.optionalText(200), idempotencyKey: f.idempotencyKey() }) }, async (input, ctx) => {
  await ctx.services.accounts.payVendor(ctx.actor, input);
  revalidatePath("/accounts");
  return { ok: true };
});
