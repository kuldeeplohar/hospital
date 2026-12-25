import type { IsoDate } from "@/shared/dates";

export interface Item {
  id: string; code: string; kind: "MEDICINE" | "GENERAL"; name: string; genericName: string | null; form: string | null; strength: string | null;
  unit: string; hsnCode: string | null; taxRateBp: number; rxOnly: boolean; reorderLevel: number; active: boolean; version: number;
}

export interface Batch {
  id: string; itemId: string; batchNo: string; expiryDate: IsoDate | null; mfgDate: IsoDate | null; mrpPaise: number; salePricePaise: number;
  costPaise: number; quantity: number; createdAt: Date;
}

export interface StockRow extends Item {
  totalQuantity: number;
  nearestExpiry: IsoDate | null;
}

export const EXPIRY_WARNING_DAYS = 30;

/** A batch is usable only before its expiry date. */
export function isExpired(b: Pick<Batch, "expiryDate">, today: IsoDate): boolean {
  return b.expiryDate !== null && b.expiryDate <= today;
}

/**
 * First-expiry-first-out: take from the earliest-expiring valid batch first,
 * never from an expired batch, never more than a batch holds.
 */
export function allocateFefo(batches: Pick<Batch, "id" | "expiryDate" | "quantity" | "createdAt">[], quantity: number, today: IsoDate): { allocations: { batchId: string; quantity: number }[]; shortBy: number } {
  const usable = batches
    .filter((b) => b.quantity > 0 && !isExpired(b, today))
    .sort((a, b) => (a.expiryDate ?? "9999-12-31").localeCompare(b.expiryDate ?? "9999-12-31") || a.createdAt.getTime() - b.createdAt.getTime());
  const allocations: { batchId: string; quantity: number }[] = [];
  let left = quantity;
  for (const b of usable) {
    if (left <= 0) break;
    const take = Math.min(b.quantity, left);
    allocations.push({ batchId: b.id, quantity: take });
    left -= take;
  }
  return { allocations, shortBy: Math.max(0, left) };
}
