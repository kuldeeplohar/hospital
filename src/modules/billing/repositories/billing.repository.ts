import type { Page } from "@/modules/core/domain/types";
import type { Charge, ChargeCategory, Invoice, InvoiceLine, Payment, PaymentMode, Refund, ServiceItem, TaxRate, Totals } from "../domain/types";

export interface NewCharge {
  branchId: string;
  encounterId: string;
  patientId: string;
  serviceItemId: string | null;
  category: ChargeCategory;
  description: string;
  hsnSac: string | null;
  quantity: number;
  unitPricePaise: number;
  taxRateBp: number;
  sourceType: string;
  sourceId: string | null;
}

export interface InvoiceListItem extends Omit<Invoice, "lines"> {
  patientName: string;
  patientUhid: string;
}

export interface BillingRepository {
  taxRates(): Promise<TaxRate[]>;
  createTaxRate(name: string, rateBp: number, actorId: string): Promise<TaxRate>;
  serviceItems(activeOnly?: boolean): Promise<ServiceItem[]>;
  findServiceItem(id: string): Promise<ServiceItem | null>;
  findServiceItemByCode(code: string): Promise<ServiceItem | null>;
  saveServiceItem(data: Omit<ServiceItem, "id" | "version"> & { id?: string; version?: number }, actorId: string): Promise<ServiceItem>;

  /** Idempotent on (sourceType, sourceId). */
  addCharge(data: NewCharge, actorId: string): Promise<Charge>;
  findCharge(id: string): Promise<Charge | null>;
  cancelCharge(id: string): Promise<void>;
  pendingCharges(params: { encounterId?: string; patientId?: string }): Promise<Charge[]>;
  chargesForInvoice(invoiceId: string): Promise<Charge[]>;
  attachCharges(chargeIds: string[], invoiceId: string): Promise<void>;
  markChargesBilled(invoiceId: string): Promise<void>;

  createInvoice(data: { branchId: string; patientId: string; encounterId: string | null; businessDate: string }, actorId: string): Promise<Invoice>;
  findInvoice(id: string): Promise<Invoice | null>;
  /** Row lock for the rest of the transaction. */
  lockInvoice(id: string): Promise<Invoice | null>;
  draftForEncounter(encounterId: string): Promise<Invoice | null>;
  saveDraft(id: string, expectedVersion: number, data: { lines: InvoiceLine[]; totals: Totals; discountReason: string | null; buyerGstin: string | null }): Promise<Invoice>;
  finalize(id: string, expectedVersion: number, number: string, by: string, at: Date): Promise<Invoice>;
  applyPayment(invoiceId: string, amountPaise: number): Promise<boolean>;
  applyRefund(invoiceId: string, amountPaise: number): Promise<boolean>;
  applyCredit(invoiceId: string, amountPaise: number): Promise<boolean>;
  listInvoices(params: { patientId?: string; withDues?: boolean; businessDate?: string; cursor?: string; limit: number; branchId?: string }): Promise<Page<InvoiceListItem>>;
  patientDues(patientIds: string[], excludeInvoiceId?: string): Promise<number>;
  /** Final invoices with a due, per invoice (for splitting insurer and patient parts). */
  invoiceDues(patientIds: string[], excludeInvoiceId?: string): Promise<{ id: string; due: number }[]>;
  /** Sum of INSURANCE-mode payments on an invoice. */
  insurerPaid(invoiceId: string): Promise<number>;

  createPayment(data: { branchId: string; receiptNumber: string; patientId: string; invoiceId: string | null; kind: Payment["kind"]; mode: PaymentMode; amountPaise: number; reference: string | null; counter: string; businessDate: string; idempotencyKey: string }, actorId: string): Promise<Payment>;
  paymentByKey(idempotencyKey: string): Promise<Payment | null>;
  paymentById(id: string): Promise<Payment | null>;
  paymentsForInvoice(invoiceId: string): Promise<Payment[]>;
  paymentsForPatient(patientIds: string[], limit: number): Promise<Payment[]>;
  createRefund(data: { branchId: string; number: string; patientId: string; invoiceId: string | null; paymentId: string | null; mode: PaymentMode; amountPaise: number; reference: string | null; reason: string; fromAdvance: boolean; counter: string; businessDate: string; idempotencyKey: string }, actorId: string): Promise<Refund>;
  refundByKey(idempotencyKey: string): Promise<Refund | null>;
  refundsForInvoice(invoiceId: string): Promise<Refund[]>;
  createCreditNote(data: { branchId: string; number: string; invoiceId: string; amountPaise: number; reason: string }, actorId: string): Promise<{ id: string; number: string }>;
  creditNotesForInvoice(invoiceId: string): Promise<{ id: string; number: string; amountPaise: number; reason: string; createdAt: Date }[]>;
  /** Serialises advance-balance changes for one patient inside the transaction. */
  lockPatientMoney(patientId: string): Promise<void>;
  advanceBalance(patientIds: string[]): Promise<number>;

  cashTotals(businessDate: string, counter: string): Promise<{ cashIn: number; cashOut: number; byMode: Record<string, number> }>;
  createCashClosing(data: { branchId: string; counter: string; businessDate: string; systemCashPaise: number; countedCashPaise: number; differencePaise: number; reason: string | null }, actorId: string): Promise<{ id: string }>;
  cashClosings(businessDate: string): Promise<{ id: string; counter: string; systemCashPaise: number; countedCashPaise: number; differencePaise: number; reason: string | null; createdBy: string; createdAt: Date }[]>;
}
