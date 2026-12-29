/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import {
  constantsOf, isFloat, likeConstants, numberIn, parameterNames, readTokens, valuesAt, writeNumber,
} from '@apps/forge/combat-sim/sourceValues';

const SOURCE = `// float OLD = 1.0;
/* int GONE = 2;
*/ float REACH = 4.0;
int HURTS = -35;
int CALCULATED = HURTS * 2;
void Sweep(object oWho, float fFar = 2.0) {
  int nLocal = 7;
  if (GetDistanceToObject(oWho) <= REACH && GetHitDice(oWho) != 0) Hurt(oWho, HURTS, "3, 4");
  DelayCommand(3.0,
    ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectStunned(), oWho, 2.0 * fFar));
  Turn(-1.5, nLocal - 1); Turn(9.0, 8);
  for (nLocal = 1; nLocal < 5; nLocal++) Turn(6.0, 6);
}`;
const tokens = readTokens(SOURCE);
const at = (line: number, name: string) => valuesAt(tokens, line, name).map(({ token, call, argument, whole }) => [token.text, call, argument, whole]);

describe('values in a script', () => {
  test('constants are the plain numbers outside functions, not in comments', () => {
    expect(constantsOf(tokens).map(({ name, type, token }) => [name, type, token.text, token.line])).toEqual([
      ['REACH', 'float', '4.0', 3], ['HURTS', 'int', '-35', 4],
    ]);
  });

  test('a word is where it says it is', () => {
    const lines = SOURCE.split('\n');
    for (const { text, line, column } of tokens) expect(lines[line - 1].slice(column, column + text.length)).toBe(text);
  });

  test('a comparison gives what it compares with, and not a zero', () => {
    const values = at(8, 'GetDistanceToObject').map(([text]) => text);
    expect(values).toEqual(['oWho', 'REACH', 'oWho', 'oWho', 'HURTS']);
    expect(at(8, 'Hurt')).toContainEqual(['HURTS', 'Hurt', 1, true]);
  });

  test('a statement over several lines is found from either, with each value in its own call', () => {
    for (const line of [9, 10]) {
      const values = at(line, 'ApplyEffectToObject');
      expect(values).toContainEqual(['3.0', 'DelayCommand', 0, true]);
      expect(values).toContainEqual(['2.0', 'ApplyEffectToObject', 3, false]);
    }
  });

  test('a minus belongs to a number only where it is not taken from something', () => {
    expect(at(11, 'Turn')).toEqual([['-1.5', 'Turn', 0, true], ['nLocal', 'Turn', 1, false], ['1', 'Turn', 1, false]]);
  });

  test('the semicolons of a loop do not end it', () => {
    expect(at(12, 'Turn')).toContainEqual(['6.0', 'Turn', 0, true]);
  });

  test('numbers keep their type', () => {
    expect(writeNumber(5, '4.0')).toBe('5.0');
    expect(writeNumber(2.55, '4.0f')).toBe('2.55f');
    expect(writeNumber(2.6, '4')).toBe('3');
    expect(writeNumber(-0.1, '-4.0')).toBe('-0.1');
    expect(isFloat('0x1F')).toBe(false);
    expect([numberIn('4.5f'), numberIn('0x1F'), numberIn('-3'), numberIn('2f')]).toEqual([4.5, 31, -3, 2]);
  });

  test('parameters have the names they are declared with', () => {
    const names = parameterNames('void DelayCommand(float fSeconds, action aToDo);\nint Hits();\n' + SOURCE);
    expect(names.get('DelayCommand')).toEqual(['fSeconds', 'aToDo']);
    expect(names.get('Sweep')).toEqual(['oWho', 'fFar']);
  });

  test('a constant can be changed for one of its kind', () => {
    const all = ['VFX_DUR_A', 'VFX_DUR_B', 'VFX_IMP_C', 'ABILITY_WISDOM', 'ABILITY_CHARISMA', 'DURATION_TYPE_INSTANT', 'DURATION_TYPE_TEMPORARY', 'PI'];
    expect(likeConstants('VFX_DUR_B', all)).toEqual(['VFX_DUR_A', 'VFX_DUR_B']);
    expect(likeConstants('ABILITY_WISDOM', all)).toEqual(['ABILITY_CHARISMA', 'ABILITY_WISDOM']);
    expect(likeConstants('DURATION_TYPE_INSTANT', all)).toEqual([]);
    expect(likeConstants('PI', all)).toEqual([]);
    expect(likeConstants('nLocal', all)).toEqual([]);
  });
});
