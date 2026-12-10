import type { Locale } from '../i18n/translations';
import type { CurrencyCode, Promotion, PromotionStatus } from '../types/merchant';

const CURRENCY_CONFIG: Record<CurrencyCode, { symbol: string }> = {
  USD: { symbol: '$' },
  CNY: { symbol: '¥' },
  SGD: { symbol: 'S$' },
  EUR: { symbol: '€' },
  GBP: { symbol: '£' },
};

// Intl.* construction resolves locale data every time, which is expensive and
// happens per table cell / chart tick / KPI. These formatters are immutable and
// safe to share: identical locale + options always produce identical output.
const CURRENCY_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const NUMBER_FORMATTER = new Intl.NumberFormat('en-US');

const DATE_FORMATTERS = {
  dateEn: new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }),
  timeEn: new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }),
  dateZh: new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }),
  timeZh: new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }),
  shortDateEn: new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }),
  shortDateZh: new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  }),
} as const;

export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'USD',
  options?: { compact?: boolean; signed?: boolean; locale?: Locale }
): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : options?.signed && amount > 0 ? '+' : '';
  const { symbol } = CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.USD;

  if (options?.compact) {
    if (options.locale === 'zh') {
      if (abs >= 100_000_000) {
        const yi = (abs / 100_000_000).toFixed(2).replace(/\.00$/, '');
        return `${sign}${symbol}${yi}亿`;
      }
      if (abs >= 10_000) {
        const wan = (abs / 10_000).toFixed(1).replace(/\.0$/, '');
        return `${sign}${symbol}${wan}万`;
      }
    }
    if (abs >= 1_000_000) {
      const m = (abs / 1_000_000).toFixed(2).replace(/\.00$/, '');
      return `${sign}${symbol}${m}M`;
    }
    if (abs >= 1_000) {
      const k = (abs / 1_000).toFixed(1).replace(/\.0$/, '');
      return `${sign}${symbol}${k}k`;
    }
  }

  const formatted = CURRENCY_FORMATTER.format(abs);

  return `${sign}${symbol}${formatted}`;
}

export function getCurrencySymbol(currency: CurrencyCode = 'USD'): string {
  return (CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.USD).symbol;
}

export function formatNumber(value: number): string {
  return NUMBER_FORMATTER.format(value);
}

export function formatDate(iso: string, includeTime = false, locale: Locale = 'en'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;

  if (locale === 'zh') {
    const datePart = DATE_FORMATTERS.dateZh.format(d);
    if (!includeTime) return datePart;
    const timePart = DATE_FORMATTERS.timeZh.format(d);
    return `${datePart} ${timePart}`;
  }

  const datePart = DATE_FORMATTERS.dateEn.format(d);
  if (!includeTime) return datePart;
  const timePart = DATE_FORMATTERS.timeEn.format(d);
  return `${datePart}, ${timePart}`;
}

export function formatShortDate(iso: string, locale: Locale = 'en'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return locale === 'zh'
    ? DATE_FORMATTERS.shortDateZh.format(d)
    : DATE_FORMATTERS.shortDateEn.format(d);
}

export function calculateMargin(price: number, cost: number): { profit: number; marginPct: number } {
  if (price <= 0) return { profit: 0, marginPct: 0 };
  const profit = Number((price - cost).toFixed(2));
  const marginPct = Number((((price - cost) / price) * 100).toFixed(1));
  return { profit, marginPct };
}

export type PromoErrorMeta =
  | { kind: 'inactive'; code: string; status: PromotionStatus }
  | { kind: 'limit'; code: string }
  | { kind: 'min'; minAmount: number };

export function computePromoDiscount(
  promo: Promotion | undefined,
  subtotal: number,
  shippingFee: number
): { discount: number; adjustedShipping: number; error?: string; errorMeta?: PromoErrorMeta } {
  if (!promo) {
    return { discount: 0, adjustedShipping: shippingFee };
  }
  if (promo.status !== 'active') {
    return {
      discount: 0,
      adjustedShipping: shippingFee,
      error: `Code ${promo.code} is currently ${promo.status}.`,
      errorMeta: { kind: 'inactive', code: promo.code, status: promo.status },
    };
  }
  if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
    return {
      discount: 0,
      adjustedShipping: shippingFee,
      error: `Code ${promo.code} has reached its usage limit.`,
      errorMeta: { kind: 'limit', code: promo.code },
    };
  }
  if (subtotal < promo.minOrderAmount) {
    return {
      discount: 0,
      adjustedShipping: shippingFee,
      error: `Requires a minimum subtotal of ${promo.minOrderAmount.toFixed(2)}.`,
      errorMeta: { kind: 'min', minAmount: promo.minOrderAmount },
    };
  }

  if (promo.type === 'percentage') {
    const discount = Number(((subtotal * promo.value) / 100).toFixed(2));
    return { discount: Math.min(discount, subtotal), adjustedShipping: shippingFee };
  }
  if (promo.type === 'fixed') {
    return { discount: Math.min(promo.value, subtotal), adjustedShipping: shippingFee };
  }
  return { discount: 0, adjustedShipping: 0 };
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const content = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}
