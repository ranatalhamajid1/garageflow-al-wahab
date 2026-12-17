/**
 * Financial calculations in integer paisa (1 PKR = 100 paisa) and
 * basis points (1% = 100 bps) to avoid floating-point rounding errors.
 */

export function pkrToPaisa(pkr: number): number {
  if (!Number.isFinite(pkr)) {
    throw new RangeError(`Invalid PKR amount: ${pkr}`);
  }
  return Math.round(pkr * 100);
}

export function paisaToPkr(paisa: number): number {
  return paisa / 100;
}

export function formatPkr(paisa: number): string {
  const safe = Number.isFinite(paisa) ? Math.trunc(paisa) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeFormatted = whole.toLocaleString('en-PK');
  if (frac === 0) {
    return `${sign}PKR ${wholeFormatted}`;
  }
  return `${sign}PKR ${wholeFormatted}.${String(frac).padStart(2, '0')}`;
}

export function calculateTaxPaisa(taxablePaisa: number, taxRateBps: number): number {
  if (taxablePaisa <= 0 || taxRateBps <= 0) {
    return 0;
  }
  return Math.round((taxablePaisa * taxRateBps) / 10000);
}

export interface TotalsInput {
  labourPaisa: number;
  partsPaisa: number;
  discountPaisa: number;
  taxRateBps: number;
}

export interface TotalsResult {
  labourPaisa: number;
  partsPaisa: number;
  subtotalPaisa: number;
  discountPaisa: number;
  taxablePaisa: number;
  taxRateBps: number;
  taxPaisa: number;
  grandTotalPaisa: number;
}

export function calculateTotals(input: TotalsInput): TotalsResult {
  const labourPaisa = Math.max(0, Math.round(input.labourPaisa));
  const partsPaisa = Math.max(0, Math.round(input.partsPaisa));
  const subtotalPaisa = labourPaisa + partsPaisa;
  const requestedDiscount = Math.max(0, Math.round(input.discountPaisa));
  const discountPaisa = Math.min(requestedDiscount, subtotalPaisa);
  const taxablePaisa = subtotalPaisa - discountPaisa;
  const taxRateBps = Math.max(0, Math.round(input.taxRateBps));
  const taxPaisa = calculateTaxPaisa(taxablePaisa, taxRateBps);
  const grandTotalPaisa = taxablePaisa + taxPaisa;

  return {
    labourPaisa,
    partsPaisa,
    subtotalPaisa,
    discountPaisa,
    taxablePaisa,
    taxRateBps,
    taxPaisa,
    grandTotalPaisa,
  };
}
