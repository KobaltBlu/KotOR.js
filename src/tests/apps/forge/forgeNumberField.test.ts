import { describe, expect, test } from '@jest/globals';
import { parseNumberDraft } from '@apps/forge/components/ui/ForgeNumberField';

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
