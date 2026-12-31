import { describe, expect, test } from '@jest/globals';
import { callableFunctions, withCall } from '@apps/forge/combat-sim/scriptCall';

const SOURCE = `#include "k_inc"
// void Old() { }
void Sweep();
void Sweep() {
  PrintString("main() {");
}
int Hit(object oWho, int nTimes = 1) {
  return 1;
}
void Throw(int nPower) {
}
void main()
{
  Sweep();
}`;

describe('callableFunctions', () => {
  test('lists what can be called without knowing more than who is aimed at', () => {
    expect(callableFunctions(SOURCE)).toEqual(['Sweep()', 'Hit(oTarget)']);
  });
});

describe('withCall', () => {
  test('puts the script’s own start aside and calls the one function, moving no line', () => {
    const lines = withCall(SOURCE, 'Sweep').split('\n');
    expect(lines[11]).toBe('void main_aside()');
    expect(lines.slice(0, 11)).toEqual(SOURCE.split('\n').slice(0, 11));
    expect(lines[SOURCE.split('\n').length]).toBe('void main() { object oTarget = GetSpellTargetObject(); Sweep(); }');
  });

  test('takes a call as it is written', () => {
    expect(withCall('', 'Hit(oTarget, 3);')).toContain('Hit(oTarget, 3); }');
  });
});
