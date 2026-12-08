import { describe, expect, test } from '@jest/globals';
import { formatNumberForField, parseNumberDraft } from '@apps/forge/components/ui/ForgeNumberField';

describe('number field drafts', () => {
  test('incomplete input is not applied', () => {
    for (const text of ['', '-', '+', '.', '-.', '1e', '1e-', 'abc', '1.2.3']) {
      expect(parseNumberDraft(text)).toBeNull();
    }
  });

  test('complete numbers are applied as typed', () => {
    expect(parseNumberDraft('-6')).toBe(-6);
    expect(parseNumberDraft('0')).toBe(0);
    expect(parseNumberDraft('1.')).toBe(1);
    expect(parseNumberDraft('-.5')).toBe(-0.5);
    expect(parseNumberDraft('59.157')).toBe(59.157);
    expect(parseNumberDraft('1e3')).toBe(1000);
  });
});

describe('number field display', () => {
  test('shows single-precision digits, not float noise', () => {
    expect(formatNumberForField(15.422656059265137)).toBe('15.42266');
    expect(formatNumberForField(-14.437963485717773)).toBe('-14.43796');
    expect(formatNumberForField(36.39500045776367)).toBe('36.395');
  });

  test('keeps integers and small values readable', () => {
    expect(formatNumberForField(42)).toBe('42');
    expect(formatNumberForField(0.001234567)).toBe('0.001234567');
    expect(formatNumberForField(NaN)).toBe('0');
  });
});
