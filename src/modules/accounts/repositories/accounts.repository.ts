export interface LedgerLine { date: string; sourceType: string; sourceId: string; label: string; amountPaise: number }

export interface AccountsRepository {
  addExpense(data: { branchId: string; date: string; category: string; amountPaise: number; mode: string; reference: string | null; note: string | null }, actorId: string): Promise<{ id: string }>;
  payVendor(data: { branchId: string; supplierId: string; purchaseId: string | null; date: string; amountPaise: number; mode: string; reference: string | null; note: string | null; idempotencyKey: string }, actorId: string): Promise<{ id: string; duplicate: boolean }>;
  purchaseDue(purchaseId: string): Promise<{ totalPaise: number; paidPaise: number } | null>;
  incomeLines(from: string, to: string): Promise<LedgerLine[]>;
  expenseLines(from: string, to: string): Promise<LedgerLine[]>;
}
