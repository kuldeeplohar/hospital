import type { Batch, Item, StockRow } from "../domain/types";

export interface PharmacyRepository {
  items(params: { q?: string; kind?: "MEDICINE" | "GENERAL"; activeOnly?: boolean }): Promise<Item[]>;
  findItem(id: string): Promise<Item | null>;
  saveItem(data: Omit<Item, "id" | "version"> & { id?: string; version?: number }, actorId: string): Promise<Item>;
  suppliers(): Promise<{ id: string; name: string; phone: string | null; gstin: string | null }[]>;
  createSupplier(data: { name: string; phone: string | null; gstin: string | null; address: string | null }, actorId: string): Promise<{ id: string }>;
  stock(params: { q?: string; kind?: "MEDICINE" | "GENERAL" }): Promise<StockRow[]>;
  batchesForItem(itemId: string, branchId: string): Promise<Batch[]>;
  /** Locks the item's batches (FOR UPDATE) for the rest of the transaction. */
  lockBatchesForItem(itemId: string, branchId: string): Promise<Batch[]>;
  lockBatch(batchId: string): Promise<Batch | null>;
  /** Finds or creates the batch (same item + batch number) and returns it locked. */
  upsertBatch(data: { branchId: string; itemId: string; batchNo: string; expiryDate: string | null; mfgDate: string | null; mrpPaise: number; salePricePaise: number; costPaise: number }, actorId: string): Promise<Batch>;
  /** Changes the cached quantity and writes the ledger row. Throws on negative stock (DB check). */
  move(data: { branchId: string; batchId: string; itemId: string; type: string; quantity: number; refType: string; refId: string | null; reason: string | null }, actorId: string): Promise<void>;
  createPurchase(data: { branchId: string; number: string; supplierId: string; invoiceNo: string; invoiceDate: string; totalPaise: number; lines: { itemId: string; batchId: string; quantity: number; costPaise: number }[] }, actorId: string): Promise<{ id: string }>;
  createSale(data: { branchId: string; number: string; patientId: string | null; prescriptionId: string | null; encounterId: string | null; totalPaise: number; idempotencyKey: string; lines: { itemId: string; batchId: string; quantity: number; unitPricePaise: number; taxRateBp: number }[] }, actorId: string): Promise<{ id: string }>;
  saleByKey(key: string): Promise<{ id: string } | null>;
  setSaleInvoice(saleId: string, invoiceId: string, encounterId: string): Promise<void>;
  findSale(id: string): Promise<{ id: string; number: string; patientId: string | null; invoiceId: string | null; totalPaise: number; createdAt: Date; lines: { id: string; itemId: string; itemName: string; batchId: string; batchNo: string; quantity: number; unitPricePaise: number; taxRateBp: number; returnedQty: number }[] } | null>;
  addReturned(saleLineId: string, quantity: number): Promise<boolean>;
  recentSales(limit: number): Promise<{ id: string; number: string; patientId: string | null; totalPaise: number; createdAt: Date }[]>;
  movements(batchId: string): Promise<{ type: string; quantity: number; refType: string; reason: string | null; createdAt: Date }[]>;
}
