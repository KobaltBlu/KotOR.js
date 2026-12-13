import { describe, expect, test } from "@jest/globals";
import { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";
import { NWScriptExpression } from "@core/nwscript/decompiler/NWScriptExpression";

describe('NWScriptExpression NSS emission', () => {
  test('uses the VM object constant mapping', () => {
    expect(NWScriptExpression.constant(0, NWScriptDataType.OBJECT).toNSS()).toBe('OBJECT_SELF');
    expect(NWScriptExpression.constant(1, NWScriptDataType.OBJECT).toNSS()).toBe('OBJECT_INVALID');
  });

  test('escapes NSS string literals', () => {
    const expression = NWScriptExpression.constant(
      'quote: " slash: \\ newline:\n tab:\t',
      NWScriptDataType.STRING
    );
    expect(expression.toNSS()).toBe('"quote: \\" slash: \\\\ newline:\\n tab:\\t"');
  });

  test('emits constant vectors as literals and others as constructors', () => {
    const vector = NWScriptExpression.vector([
      NWScriptExpression.constant(1, NWScriptDataType.FLOAT),
      NWScriptExpression.constant(2, NWScriptDataType.FLOAT),
      NWScriptExpression.constant(3, NWScriptDataType.FLOAT),
    ]);
    expect(vector.toNSS()).toBe('[1.0f, 2.0f, 3.0f]');
    const mixed = NWScriptExpression.vector([
      NWScriptExpression.variable('fX', NWScriptDataType.FLOAT),
      NWScriptExpression.constant(2, NWScriptDataType.FLOAT),
      NWScriptExpression.constant(-3, NWScriptDataType.FLOAT),
    ]);
    expect(mixed.toNSS()).toBe('Vector(fX, 2.0f, -3.0f)');
  });

  test('unknown values remain visibly invalid instead of becoming a valid literal', () => {
    expect(NWScriptExpression.unknown('underflow').toNSS())
      .toBe('__NCS_DECOMPILER_UNKNOWN_VALUE__ /* underflow */');
    expect(NWScriptExpression.constant(Number.NaN, NWScriptDataType.FLOAT).toNSS())
      .toBe('__NCS_DECOMPILER_NONFINITE_FLOAT__');
  });

  it('writes a float as the text the retail compiler reads back to the same value', () => {
    // `3.67` read digit by digit stores 3.6699998, one step below the nearest float to 3.67.
    expect(NWScriptExpression.constant(3.669999837875366, NWScriptDataType.FLOAT).toNSS()).toBe('3.67f');
    expect(NWScriptExpression.constant(1.5, NWScriptDataType.FLOAT).toNSS()).toBe('1.5f');
  });
});
