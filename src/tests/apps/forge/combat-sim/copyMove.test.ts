import { describe, expect, test } from '@jest/globals';
import { copyFunction, copyPowerScript } from '@apps/forge/combat-sim/copyMove';

const NUMBERS: Record<string, number> = { POWER_PUSH: 7, POWER_STUN: 8, POWER_STUN_TWO: 9 };
const valueOf = (name: string) => NUMBERS[name];
const SHARED = `void Run()
{
    object oTarget = GetSpellTargetObject();
    if (GetSpellId() == POWER_STUN) return;
    HARM = TRUE;
    switch (GetSpellId())
    {
        case POWER_PUSH:
        {
            if (GetIsDead(oTarget))
            {
                break;
            }
            while (nTry < 3) { nTry++; if (Hits()) break; }
            SignalEvent(oTarget, EventSpellCastAt(OBJECT_SELF, GetSpellId(), HARM));
            Push(oTarget, GetSpellId());
        }
        break;
        case POWER_STUN:
        case POWER_STUN_TWO:
            Stun(oTarget);
        break;
        case 131:
            Speed();
        break;
    }
}`;
const SCRIPT = '#include "k_inc"\nvoid main()\n{\n    Run();\n}\n';
const copy = (power: number, script = SCRIPT) => copyPowerScript({ script, includes: new Map([['k_inc', SHARED]]), power, valueOf });

describe('a copy of a power that shares its script', () => {
  test('is what is done for that power, whatever the new one’s number', () => {
    const text = copy(7);
    expect(text).toMatch(/^#include "k_inc"\n\nvoid main\(\)\n\{\n    object oTarget/);
    expect(text).toContain('Push(oTarget, POWER_PUSH);');
    expect(text).not.toMatch(/Stun|Speed|switch/);
    // Those it is used on are told of the new one.
    expect(text).toContain('EventSpellCastAt(OBJECT_SELF, GetSpellId(), HARM)');
  });

  test('ends where the original left its part early', () => {
    const text = copy(7);
    expect(text).toMatch(/if \(GetIsDead\(oTarget\)\)\s*\{\s*return;/);
    expect(text).toContain('if (Hits()) break;');
  });

  test('takes a part that several share, and one that goes by a number', () => {
    expect(copy(8)).toContain('Stun(oTarget);');
    expect(copy(9)).toContain('Stun(oTarget);');
    expect(copy(131)).toContain('Speed();');
  });

  test('is refused when the script has no part for it', () => {
    expect(() => copy(50)).toThrow('does nothing for that power');
  });
});

test('a power with a script of its own is copied whole', () => {
  expect(copy(12, 'void main()\n{\n    Hurt(GetSpellId());\n    Shake();\n}\n')).toBe('void main()\n{\n    Hurt(12);\n    Shake();\n}\n');
});

test('a function is copied with all it uses and nothing else', () => {
  const source = '#include "k_inc"\nint A = 1;\nint B = 2;\nvoid Other() { B; }\nint Helps() { return A; }\n// The move.\nvoid Sweep(object oTarget) { Helps(); DelayCommand(1.0, Sweep(oTarget)); }\n';
  const { text, takesTarget } = copyFunction(source, 'Sweep', 'StartMine')!;
  expect(takesTarget).toBe(true);
  expect(text).toContain('int A = 1;');
  expect(text).not.toMatch(/\bB\b|Other|Sweep/);
  expect(text).toContain('// The move.\nvoid StartMine(object oTarget) { Helps(); DelayCommand(1.0, StartMine(oTarget)); }');
  expect(copyFunction(source, 'Missing', 'X')).toBeUndefined();
});
