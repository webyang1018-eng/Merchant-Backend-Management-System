import { describe, expect, it } from 'vitest';
import type { CurrencyCode } from '../types/merchant';
import { formatCurrency, formatDate, formatNumber, formatShortDate } from './format';

const DATE_OPTIONS_EN = { month: 'short', day: 'numeric', year: 'numeric' } as const;
const TIME_OPTIONS_EN = { hour: '2-digit', minute: '2-digit', hour12: true } as const;
const DATE_OPTIONS_ZH = { year: 'numeric', month: 'numeric', day: 'numeric' } as const;
const TIME_OPTIONS_ZH = { hour: '2-digit', minute: '2-digit', hour12: false } as const;

const SAMPLE_AMOUNTS = [0, 0.004, 0.5, 1, 999.995, 1000, 1234.56, 999999, 1234567.89, -1234.5];

function referenceCurrency(amount: number, currency: CurrencyCode, signed = false): string {
  const symbols: Record<CurrencyCode, string> = {
    USD: '$',
    CNY: '¥',
    SGD: 'S$',
    EUR: '€',
    GBP: '£',
  };
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : signed && amount > 0 ? '+' : '';
  const body = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${symbols[currency]}${body}`;
}

describe('format helpers stay identical to native Intl formatting', () => {
  it('formats currency exactly like a freshly constructed Intl.NumberFormat', () => {
    for (const amount of SAMPLE_AMOUNTS) {
      for (const currency of ['USD', 'CNY', 'SGD', 'EUR', 'GBP'] as CurrencyCode[]) {
        expect(formatCurrency(amount, currency)).toBe(referenceCurrency(amount, currency));
        expect(formatCurrency(amount, currency, { signed: true })).toBe(
          referenceCurrency(amount, currency, true)
        );
      }
    }
    expect(formatCurrency(1234.56, 'USD', { compact: true })).toBe('$1.2k');
    expect(formatCurrency(2500000, 'USD', { compact: true })).toBe('$2.50M');
    expect(formatCurrency(350000, 'CNY', { compact: true, locale: 'zh' })).toBe('¥35万');
    expect(formatCurrency(0, 'USD', { signed: true })).toBe('$0.00');
  });

  it('formats numbers with the default en-US grouping', () => {
    for (const value of [0, 1, 999, 1000, 1234567, 9876543210, -42, 3.7]) {
      expect(formatNumber(value)).toBe(new Intl.NumberFormat('en-US').format(value));
    }
  });

  it('formats English dates identically to Date#toLocaleDateString/TimeString', () => {
    for (const iso of [
      '2026-11-18T12:00:00Z',
      '2026-01-01T00:00:00Z',
      '2024-02-29T06:30:00Z',
      '1970-01-01T00:00:00Z',
      '2026-06-15T18:45:00-05:00',
    ]) {
      const d = new Date(iso);
      expect(formatDate(iso, false, 'en')).toBe(d.toLocaleDateString('en-US', DATE_OPTIONS_EN));
      expect(formatDate(iso, true, 'en')).toBe(
        `${d.toLocaleDateString('en-US', DATE_OPTIONS_EN)}, ${d.toLocaleTimeString('en-US', TIME_OPTIONS_EN)}`
      );
      expect(formatShortDate(iso, 'en')).toBe(
        d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      );
    }
  });

  it('formats Chinese dates identically to Date#toLocaleDateString/TimeString', () => {
    for (const iso of ['2026-11-18T12:00:00Z', '2026-01-01T00:00:00Z', '2024-02-29T06:30:00Z']) {
      const d = new Date(iso);
      expect(formatDate(iso, false, 'zh')).toBe(d.toLocaleDateString('zh-CN', DATE_OPTIONS_ZH));
      expect(formatDate(iso, true, 'zh')).toBe(
        `${d.toLocaleDateString('zh-CN', DATE_OPTIONS_ZH)} ${d.toLocaleTimeString('zh-CN', TIME_OPTIONS_ZH)}`
      );
      expect(formatShortDate(iso, 'zh')).toBe(
        d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
      );
    }
  });

  it('passes through invalid dates untouched', () => {
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatShortDate('not-a-date')).toBe('not-a-date');
  });
});
