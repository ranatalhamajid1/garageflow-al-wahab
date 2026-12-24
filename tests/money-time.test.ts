import { describe, expect, it } from 'vitest';
import {
  calculateTaxPaisa,
  calculateTotals,
  formatPkr,
  paisaToPkr,
  pkrToPaisa,
} from '../src/shared/money.js';
import {
  buildWhatsAppUrl,
  karachiDateString,
  karachiDayBoundsUtc,
  nextOpeningLocal,
  normalizePakistanPhoneForWhatsApp,
} from '../src/shared/time.js';

describe('Financial integer-paisa calculations', () => {
  it('converts PKR to paisa and back without floating-point drift', () => {
    expect(pkrToPaisa(1800)).toBe(180000);
    expect(pkrToPaisa(19.99)).toBe(1999);
    expect(paisaToPkr(1999)).toBe(19.99);
  });

  it('formats PKR accurately', () => {
    expect(formatPkr(1250000)).toBe('PKR 12,500');
    expect(formatPkr(1250050)).toBe('PKR 12,500.50');
    expect(formatPkr(-50000)).toBe('-PKR 500');
  });

  it('calculates totals, clamped discounts, and integer bps tax cleanly', () => {
    const res = calculateTotals({
      labourPaisa: pkrToPaisa(2500),
      partsPaisa: pkrToPaisa(6800),
      discountPaisa: pkrToPaisa(300),
      taxRateBps: 1600, // 16%
    });
    expect(res.subtotalPaisa).toBe(930000);
    expect(res.discountPaisa).toBe(30000);
    expect(res.taxablePaisa).toBe(900000);
    expect(res.taxPaisa).toBe(144000);
    expect(res.grandTotalPaisa).toBe(1044000);

    // Discount cannot exceed subtotal
    const clamped = calculateTotals({
      labourPaisa: 10000,
      partsPaisa: 0,
      discountPaisa: 50000,
      taxRateBps: 1600,
    });
    expect(clamped.discountPaisa).toBe(10000);
    expect(clamped.taxablePaisa).toBe(0);
    expect(clamped.grandTotalPaisa).toBe(0);
    expect(calculateTaxPaisa(100, 1550)).toBe(16);
  });
});

describe('Asia/Karachi timezone and Pakistani WhatsApp links', () => {
  it('computes Asia/Karachi calendar date and UTC bounds accurately', () => {
    // 2026-06-15 21:00 UTC is 2026-06-16 02:00 Asia/Karachi (+05:00)
    const utcDate = new Date('2026-06-15T21:00:00.000Z');
    expect(karachiDateString(utcDate)).toBe('2026-06-16');

    const bounds = karachiDayBoundsUtc('2026-06-16');
    expect(bounds.startIso).toBe('2026-06-15T19:00:00.000Z');
    expect(bounds.endIso).toBe('2026-06-16T18:59:59.999Z');
  });

  it('offers the first open day and skips the day off', () => {
    const slot = { open: '11:00', close: '21:00' };
    const hours = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [d, slot]));
    const thursday = new Date('2026-12-24T10:00:00.000Z');
    expect(nextOpeningLocal(hours, ['friday'], thursday)).toBe('2026-12-26T11:00');
    expect(nextOpeningLocal(hours, [], thursday)).toBe('2026-12-25T11:00');
    // 20:00 UTC is already the next day in Pakistan
    expect(nextOpeningLocal(hours, [], new Date('2026-12-24T20:00:00.000Z'))).toBe('2026-12-26T11:00');
    expect(nextOpeningLocal({}, [], thursday)).toBe('2026-12-25T11:00');
  });

  it('normalizes Pakistani phone numbers into wa.me links', () => {
    expect(normalizePakistanPhoneForWhatsApp('0300-1234567')).toBe('923001234567');
    expect(normalizePakistanPhoneForWhatsApp('+92 321 9876543')).toBe('923219876543');
    expect(normalizePakistanPhoneForWhatsApp('3331234567')).toBe('923331234567');

    const url = buildWhatsAppUrl('0300-1234567', 'Hello Workshop');
    expect(url).toBe('https://wa.me/923001234567?text=Hello%20Workshop');
  });
});
