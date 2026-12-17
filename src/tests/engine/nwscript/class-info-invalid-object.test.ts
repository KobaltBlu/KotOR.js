/**
 * GetClassByPosition, GetLevelByPosition and GetLevelByClass return 0 when the
 * object is not a creature (both games). Darth Bandon's combat script asks for
 * class levels through delayed commands on thugs that may already be gone.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');

function block(name: string): string {
  return src.match(new RegExp(`name: "${name}"[\\s\\S]*?\\r?\\n  \\},`))?.[0] ?? '';
}

/** Build the opcode's action from source with a stubbed isCreature guard. */
function action(name: string): (args: any[]) => number {
  const body = block(name).match(/action: function\([^)]*\)\{([\s\S]*)\r?\n    \}\r?\n  \},/)?.[1] ?? '';
  const js = body.replace(/ as Creature/g, '');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fn = new Function('isCreature', 'CreatureClassType', 'args', js);
  return (args: any[]) => fn((o: any) => !!o?.isCreatureMock, { INVALID: 255 }, args);
}

const soldier = {
  isCreatureMock: true,
  classes: [{ id: 0, level: 6 }],
  getClassLevel: (id: number) => (id === 0 ? 6 : 0),
};

describe('class queries on something that is not a creature', () => {
  for (const name of ['GetClassByPosition', 'GetLevelByPosition', 'GetLevelByClass']) {
    it(`${name} returns 0 for an invalid object instead of throwing`, () => {
      expect(block(name)).toMatch(/if\(!isCreature\(args\[1\]\)\) return 0;/);
      const run = action(name);
      expect(run([1, undefined])).toBe(0);
      expect(run([1, { getTag: () => 'door' }])).toBe(0);
    });
  }

  it('creatures still report their classes and levels', () => {
    expect(action('GetClassByPosition')([1, soldier])).toBe(0); // Soldier is class 0
    expect(action('GetClassByPosition')([2, soldier])).toBe(255);
    expect(action('GetLevelByPosition')([1, soldier])).toBe(6);
    expect(action('GetLevelByPosition')([2, soldier])).toBe(0);
    expect(action('GetLevelByClass')([0, soldier])).toBe(6);
  });
});
