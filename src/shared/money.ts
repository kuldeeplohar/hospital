/**
 * Money is always an integer number of paise. No floating point anywhere in
 * calculations. Tax rates are basis points (1800 = 18%).
 */
export type Paise = number;

export function assertPaise(value: number, label = "amount"): asserts value is Paise {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be an integer number of paise`);
}

/** Parses "1,234.50" or "1234.5" rupees into paise without floating point. */
export function rupeesToPaise(input: string): Paise {
  const clean = input.replace(/[,\s₹]/g, "");
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) throw new RangeError("Invalid rupee amount");
  const rupees = BigInt(m[2]!);
  const fraction = BigInt((m[3] ?? "").padEnd(2, "0") || "0");
  const total = rupees * 100n + fraction;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Amount too large");
  return Number(m[1] ? -total : total);
}

export function formatPaise(paise: Paise, opts: { symbol?: boolean } = {}): string {
  assertPaise(paise);
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  // Indian digit grouping: 12,34,567.89
  const s = String(rupees);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${negative ? "-" : ""}${opts.symbol === false ? "" : "₹"}${grouped}.${fraction}`;
}

/** Rounds a rational a/b to the nearest integer, half away from zero (integer-only). */
export function divRound(a: number, b: number): number {
  if (b === 0) throw new RangeError("Division by zero");
  const sign = Math.sign(a) * Math.sign(b);
  const A = BigInt(Math.abs(a));
  const B = BigInt(Math.abs(b));
  const q = A / B;
  const r = A % B;
  const rounded = r * 2n >= B ? q + 1n : q;
  return sign * Number(rounded);
}

/** Tax on a taxable value at a basis-point rate. */
export function taxOn(taxable: Paise, rateBp: number): Paise {
  assertPaise(taxable);
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) throw new RangeError("Invalid tax rate");
  return divRound(taxable * rateBp, 10_000);
}

/** Splits an amount into parts proportional to weights; parts always sum exactly to total. */
export function allocate(total: Paise, weights: number[]): Paise[] {
  assertPaise(total);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - raw.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, frac: (total * w) % sum }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    raw[i] = raw[i]! + 1;
    remainder--;
  }
  return raw;
}

export interface LineInput {
  quantity: number;
  unitPricePaise: Paise;
  discountPaise: Paise;
  taxRateBp: number;
  /** true when supplier and place of supply are in different states. */
  interState: boolean;
}

export interface LineTotals {
  grossPaise: Paise;
  discountPaise: Paise;
  taxableValuePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  totalPaise: Paise;
}

export function computeLine(input: LineInput): LineTotals {
  const { quantity, unitPricePaise, discountPaise, taxRateBp, interState } = input;
  if (!Number.isInteger(quantity) || quantity <= 0) throw new RangeError("Quantity must be a positive integer");
  assertPaise(unitPricePaise);
  assertPaise(discountPaise);
  const gross = quantity * unitPricePaise;
  assertPaise(gross, "gross");
  if (discountPaise < 0 || discountPaise > gross) throw new RangeError("Discount out of range");
  const taxable = gross - discountPaise;
  const tax = taxOn(taxable, taxRateBp);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (interState) igst = tax;
  else {
    cgst = Math.floor(tax / 2);
    sgst = tax - cgst;
  }
  return {
    grossPaise: gross,
    discountPaise,
    taxableValuePaise: taxable,
    cgstPaise: cgst,
    sgstPaise: sgst,
    igstPaise: igst,
    totalPaise: taxable + cgst + sgst + igst,
  };
}
