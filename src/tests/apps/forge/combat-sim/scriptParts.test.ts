import { describe, expect, test } from '@jest/globals';
import { insertStep, outerBreaks, placeForStep, scriptParts } from '@apps/forge/combat-sim/scriptParts';

const SCRIPT = `#include "k_inc"
int HURTS = 5;
void Lands();

// Hits everyone near.
void Lands()
{
    object oHit = GetFirstObjectInShape(4, 5.0, GetLocation(OBJECT_SELF));
    while (GetIsObjectValid(oHit))
    {
        if (GetIsEnemy(oHit)) Hurt(oHit, "}"); // {
        oHit = GetNextObjectInShape(4, 5.0, GetLocation(OBJECT_SELF));
    }
}

void Start(object oTarget)
{
    if (GetIsDead(oTarget))
        return;
    DelayCommand(1.5, Lands()); // after the wind-up
}
`;
const lineOf = (text: string) => SCRIPT.slice(0, SCRIPT.indexOf(text)).split('\n').length;

describe('reading a script', () => {
  test('finds what it declares, and is not misled by braces in text and comments', () => {
    expect(scriptParts(SCRIPT).map(({ kind, names }) => [kind, names[0]])).toEqual([
      ['global', 'HURTS'], ['prototype', 'Lands'], ['function', 'Lands'], ['function', 'Start'],
    ]);
  });

  test('tells a break out of the code from one inside a loop of its own', () => {
    const code = 'if (a) break; while (b) { break; } switch (c) { case 1: break; } { break; }';
    expect(outerBreaks(code)).toEqual([code.indexOf('break'), code.lastIndexOf('break')]);
  });
});

describe('where a step goes', () => {
  test('is after the statement on a line, with who has a name there', () => {
    const place = placeForStep(SCRIPT, { line: lineOf('if (GetIsEnemy') })!;
    expect(place).toMatchObject({ function: 'Lands', indent: '        ', objects: ['oHit'] });
    expect(insertStep(SCRIPT, place, ['Shake();'])).toContain('"}"); // {\n        Shake();\n        oHit = GetNext');
  });

  test('does not offer someone a finished loop has run out of', () => {
    expect(placeForStep(SCRIPT, { function: 'Lands' })!.objects).toEqual([]);
  });

  test('is never after a return', () => {
    const script = 'void Go(object oTarget)\n{\n    Hit(oTarget);\n    return;\n}\n';
    const place = placeForStep(script, { function: 'Go' })!;
    expect(place.objects).toEqual(['oTarget']);
    expect(insertStep(script, place, ['Shake();'])).toBe('void Go(object oTarget)\n{\n    Hit(oTarget);\n    Shake();\n    return;\n}\n');
  });

  test('is inside the braces of a function that has nothing in it yet', () => {
    const place = placeForStep('void Go() { }', { function: 'Go' })!;
    expect(insertStep('void Go() { }', place, ['Shake();'])).toMatch(/^void Go\(\) \{\n\s*Shake\(\);\n\s*\}$/);
  });

  test('brings its helper along once, above the comment of the function, in the line endings of the file', () => {
    const windows = SCRIPT.replace(/\n/g, '\r\n');
    const helper = { name: 'Near', text: 'void Near()\n{\n}\n' };
    const once = insertStep(windows, placeForStep(windows, { function: 'Lands' })!, ['Near();'], helper);
    expect(once).toContain('void Near()\r\n{\r\n}\r\n\r\n// Hits everyone near.\r\nvoid Lands()');
    expect(once.replace(/\r\n/g, '')).not.toContain('\n');
    const twice = insertStep(once, placeForStep(once, { function: 'Start' })!, ['Near();'], helper);
    expect(twice.match(/void Near\(\)/g)).toHaveLength(1);
  });
});
