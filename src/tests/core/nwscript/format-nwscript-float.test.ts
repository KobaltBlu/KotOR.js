/**
 * FloatToString matches the game's printf("%<width>.<decimals>f\n").
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { formatNWScriptFloat } from '@core/nwscript/format-nwscript-float';

describe('formatNWScriptFloat', () => {
  it('ends in a newline, which the swoop meter script trims off', () => {
    const name = 'meter' + formatNWScriptFloat(5, 1, 0);
    expect(name.substring(0, name.length - 1)).toBe('meter5');
  });

  it('pads to the width with spaces', () => {
    expect(formatNWScriptFloat(1.5)).toBe('       1.500000000\n');
    expect(formatNWScriptFloat(1.5, 6, 2)).toBe('  1.50\n');
    expect(formatNWScriptFloat(-2, 0, 1)).toBe('-2.0\n');
  });

  it('rounds to the decimals rather than truncating', () => {
    expect(formatNWScriptFloat(5.6, 1, 0)).toBe('6\n');
    expect(formatNWScriptFloat(0.999, 0, 2)).toBe('1.00\n');
  });

  it('clamps width and decimals', () => {
    expect(formatNWScriptFloat(1, 40, 20)).toBe('       1.000000000\n');
    expect(formatNWScriptFloat(1, -3, -1)).toBe('1\n');
  });
});
