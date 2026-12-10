import { describe, expect, it } from 'vitest';
import { translateContent } from './translations';

describe('translateContent', () => {
  it('uses the exact-match fast path for static system events', () => {
    expect(translateContent('Internal note added', 'zh')).toBe('添加了内部备注');
    expect(translateContent('Order marked as delivered', 'zh')).toBe('订单已标记为签收');
  });

  it('keeps dynamic timeline and ledger templates localized', () => {
    expect(translateContent('Order placed via Online Store', 'zh')).toBe(
      '通过官方商城提交订单'
    );
    expect(translateContent('Apple Pay capture — Clara Tan', 'zh')).toBe(
      'Apple Pay 订单收款 — Clara Tan'
    );
  });

  it('passes through English and unknown content unchanged', () => {
    expect(translateContent('Internal note added', 'en')).toBe('Internal note added');
    expect(translateContent('Merchant-generated unknown event', 'zh')).toBe(
      'Merchant-generated unknown event'
    );
  });
});
