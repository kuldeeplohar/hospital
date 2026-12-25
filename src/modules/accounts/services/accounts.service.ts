import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { diffDays, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, ValidationError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import type { AccountsRepository, LedgerLine } from "../repositories/accounts.repository";

type Repos = Pick<CoreRepositories, "audit"> & { accounts: AccountsRepository };

export class AccountsService {
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos>) {}

  async addExpense(actor: Actor, input: { date: IsoDate; category: string; amount: number; mode: string; reference?: string; note?: string }) {
    if ((input.mode === "UPI" || input.mode === "CARD") && !input.reference) throw new ValidationError({ reference: ["v.billing.referenceRequired"] });
    return this.uow.run(async (r) => {
      const e = await r.accounts.addExpense({ branchId: actor.branchId, date: input.date, category: input.category, amountPaise: input.amount, mode: input.mode, reference: input.reference ?? null, note: input.note ?? null }, actor.id);
      await r.audit.append(actor, { action: "expense.add", entity: "Expense", entityId: e.id, after: { amount: input.amount, category: input.category } });
      return e;
    });
  }

  /** Vendor payment. Block: more than the purchase still owes. Idempotent. */
  async payVendor(actor: Actor, input: { supplierId: string; purchaseId?: string; date: IsoDate; amount: number; mode: string; reference?: string; note?: string; idempotencyKey: string }) {
    if (input.purchaseId) {
      const due = await this.repos.accounts.purchaseDue(input.purchaseId);
      if (!due) throw new NotFoundError("purchase");
      if (input.amount > due.totalPaise - due.paidPaise) throw new BlockedError("ABOVE_PURCHASE_DUE", "v.accounts.aboveDue", "amount");
    }
    return this.uow.run(async (r) => {
      const p = await r.accounts.payVendor({ branchId: actor.branchId, supplierId: input.supplierId, purchaseId: input.purchaseId ?? null, date: input.date, amountPaise: input.amount, mode: input.mode, reference: input.reference ?? null, note: input.note ?? null, idempotencyKey: input.idempotencyKey }, actor.id);
      if (!p.duplicate) await r.audit.append(actor, { action: "vendor.pay", entity: "VendorPayment", entityId: p.id, after: { amount: input.amount } });
      return p;
    });
  }

  /** Profit report: every figure is the sum of listed source entries (payments, refunds, expenses, vendor payments, salaries, commissions). */
  async profit(from: IsoDate, to: IsoDate) {
    if (to < from) throw new ValidationError({ to: ["v.schedule.endBeforeStart"] });
    if (diffDays(from, to) > 366) throw new ValidationError({ to: ["v.report.rangeTooLong"] });
    const [income, expenses] = await Promise.all([this.repos.accounts.incomeLines(from, to), this.repos.accounts.expenseLines(from, to)]);
    const sum = (l: LedgerLine[]) => l.reduce((a, x) => a + x.amountPaise, 0);
    const byType = (l: LedgerLine[]) => Object.entries(l.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x.sourceType]: (acc[x.sourceType] ?? 0) + x.amountPaise }), {})).map(([type, amountPaise]) => ({ type, amountPaise }));
    return { income, expenses, incomeTotal: sum(income), expenseTotal: sum(expenses), profit: sum(income) - sum(expenses), incomeByType: byType(income), expensesByType: byType(expenses) };
  }
}
