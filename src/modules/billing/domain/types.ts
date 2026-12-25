import { allocate, computeLine, type Paise } from "@/shared/money";
import type { IsoDate } from "@/shared/dates";

export type ChargeCategory = "CONSULTATION" | "PROCEDURE" | "LAB" | "RADIOLOGY" | "PHARMACY" | "OT" | "BED" | "NURSING" | "OTHER";
export type PaymentMode = "CASH" | "UPI" | "CARD" | "BANK" | "ADVANCE" | "INSURANCE";

export interface TaxRate { id: string; name: string; rateBp: number; active: boolean }
export interface ServiceItem { id: string; code: string; name: string; category: ChargeCategory; pricePaise: Paise; hsnSac: string | null; taxRateId: string | null; taxExempt: boolean; active: boolean; version: number }

export interface Charge {
  id: string;
  encounterId: string;
  patientId: string;
  category: ChargeCategory;
  description: string;
  hsnSac: string | null;
  quantity: number;
  unitPricePaise: Paise;
  taxRateBp: number;
  sourceType: string;
  sourceId: string | null;
  invoiceId: string | null;
  status: "PENDING" | "BILLED" | "CANCELLED";
  createdAt: Date;
}

export interface InvoiceLine {
  id?: string;
  chargeId: string | null;
  category: ChargeCategory;
  description: string;
  hsnSac: string | null;
  quantity: number;
  unitPricePaise: Paise;
  grossPaise: Paise;
  discountPaise: Paise;
  taxableValuePaise: Paise;
  taxRateBp: number;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  totalPaise: Paise;
}

export interface Invoice {
  id: string;
  branchId: string;
  number: string | null;
  patientId: string;
  encounterId: string | null;
  status: "DRAFT" | "FINAL" | "CANCELLED";
  subtotalPaise: Paise;
  discountPaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
  paidPaise: Paise;
  refundedPaise: Paise;
  creditedPaise: Paise;
  duePaise: Paise;
  discountReason: string | null;
  buyerGstin: string | null;
  placeOfSupply: string | null;
  finalizedAt: Date | null;
  businessDate: IsoDate;
  version: number;
  createdAt: Date;
  lines: InvoiceLine[];
}

export interface Payment {
  id: string;
  receiptNumber: string;
  patientId: string;
  invoiceId: string | null;
  kind: "PAYMENT" | "ADVANCE";
  mode: PaymentMode;
  amountPaise: Paise;
  reference: string | null;
  counter: string;
  businessDate: IsoDate;
  createdAt: Date;
  createdBy: string;
}

export interface Refund {
  id: string;
  number: string;
  patientId: string;
  invoiceId: string | null;
  mode: PaymentMode;
  amountPaise: Paise;
  reference: string | null;
  reason: string;
  fromAdvance: boolean;
  businessDate: IsoDate;
  createdAt: Date;
}

export interface Totals {
  subtotalPaise: Paise;
  discountPaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
}

/**
 * Builds invoice lines from charges: the invoice discount is shared across
 * lines in proportion to their gross value (exact to the paisa), then tax is
 * computed per line on the discounted value.
 */
export function buildLines(charges: Pick<Charge, "id" | "category" | "description" | "hsnSac" | "quantity" | "unitPricePaise" | "taxRateBp">[], invoiceDiscount: Paise, interState: boolean): { lines: InvoiceLine[]; totals: Totals } {
  const grosses = charges.map((c) => c.quantity * c.unitPricePaise);
  const subtotal = grosses.reduce((a, b) => a + b, 0);
  if (invoiceDiscount < 0 || invoiceDiscount > subtotal) throw new RangeError("Discount out of range");
  const shares = allocate(invoiceDiscount, grosses);
  const lines = charges.map((c, i) => {
    const t = computeLine({ quantity: c.quantity, unitPricePaise: c.unitPricePaise, discountPaise: shares[i]!, taxRateBp: c.taxRateBp, interState });
    return { chargeId: c.id, category: c.category, description: c.description, hsnSac: c.hsnSac, quantity: c.quantity, unitPricePaise: c.unitPricePaise, taxRateBp: c.taxRateBp, ...t };
  });
  const totals = {
    subtotalPaise: subtotal,
    discountPaise: lines.reduce((a, l) => a + l.discountPaise, 0),
    taxPaise: lines.reduce((a, l) => a + l.cgstPaise + l.sgstPaise + l.igstPaise, 0),
    totalPaise: 0,
  };
  totals.totalPaise = totals.subtotalPaise - totals.discountPaise + totals.taxPaise;
  return { lines, totals };
}

/** The money invariant the database also enforces. */
export function dueOf(i: Pick<Invoice, "totalPaise" | "creditedPaise" | "paidPaise" | "refundedPaise">): Paise {
  return i.totalPaise - i.creditedPaise - i.paidPaise + i.refundedPaise;
}

/** Indian financial year label (April–March), e.g. 2026-12-25 -> "2627". */
export function financialYear(date: IsoDate): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}

export function isInterState(clinicState: string | null | undefined, buyerGstin: string | null | undefined, placeOfSupply: string | null | undefined): boolean {
  const buyer = buyerGstin?.slice(0, 2) ?? placeOfSupply ?? null;
  return !!clinicState && !!buyer && buyer !== clinicState;
}
