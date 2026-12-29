/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));

import { ScriptDrafts } from '@apps/forge/combat-sim/ScriptDrafts';
import { tunedValuesAt } from '@apps/forge/combat-sim/tunedValues';
import { editBytes } from '@apps/forge/combat-sim/writeEdits';

const INC = 'float REACH = 4.0;\r\nint HURTS = 35;\r\n';
const BOSS = 'void Sweep() {\n  Turn(1.0, 2, 3.0);\n  if (Far() <= REACH) Hurt(HURTS);\n  Glow(VFX_DUR_A);\n}\n';
const game = { constants: ['VFX_DUR_A', 'VFX_DUR_B'], parameters: new Map([['Turn', ['fHow', 'nMany', 'fLong']]]) };

let drafts: ScriptDrafts;
const load = (inc = INC, boss = BOSS) => drafts.update(new Map([['inc', inc], ['boss', boss]]));
const at = (line: number, name: string) => tunedValuesAt(drafts, game, 'boss', line, name);

beforeEach(() => {
  drafts = new ScriptDrafts();
  load();
});

describe('changed values', () => {
  test('a constant is changed where it is set', () => {
    const [reach, hurts] = at(3, 'Far');
    expect([reach.name, reach.file, reach.uses]).toEqual(['REACH', 'inc', 1]);
    drafts.set(reach.file, reach.token, '5.5');
    drafts.set(hurts.file, hurts.token, '40');
    expect(drafts.text('inc')).toBe('float REACH = 5.5;\r\nint HURTS = 40;\r\n');
    expect(drafts.text('boss')).toBe(BOSS);
    expect(at(3, 'Far')[0].token.text).toBe('5.5');
  });

  test('several on one line do not get in each other’s way, however long they are', () => {
    const [how, many, long] = at(2, 'Turn');
    expect(how.label).toBe('Turn fHow');
    drafts.set('boss', long.token, '30.25');
    drafts.set('boss', how.token, '100.0');
    drafts.set('boss', at(2, 'Turn')[1].token, '20');
    expect(drafts.text('boss')).toContain('Turn(100.0, 20, 30.25);');
    drafts.set('boss', many.token, '2');
    expect(drafts.text('boss')).toContain('Turn(100.0, 2, 30.25);');
    expect(drafts.edits).toHaveLength(2);
    for (const edit of [...drafts.edits]) drafts.undo(edit);
    expect(drafts.text('boss')).toBe(BOSS);
    expect(drafts.edits).toEqual([]);
  });

  test('a name is changed for another', () => {
    const [glow] = at(4, 'Glow');
    expect(glow.options).toEqual(['VFX_DUR_A', 'VFX_DUR_B']);
    drafts.set('boss', glow.token, 'VFX_DUR_B');
    expect(drafts.text('boss')).toContain('Glow(VFX_DUR_B);');
  });

  test('follow their line when the file is saved with others before it, and go when it is gone', () => {
    drafts.set('boss', at(2, 'Turn')[0].token, '9.0');
    expect(load(INC, `// new\n\n${BOSS}`)).toEqual([]);
    expect(drafts.edits[0].line).toBe(4);
    expect(drafts.text('boss')).toContain('Turn(9.0, 2, 3.0);');
    expect(load(INC, BOSS.replace('Turn(1.0', 'Turn(1.5'))).toHaveLength(1);
    expect(drafts.text('boss')).toContain('Turn(1.5, 2, 3.0);');
    expect(drafts.edits).toEqual([]);
  });

  test('a name set in two other files is not guessed at', () => {
    drafts.update(new Map([['inc', INC], ['other', 'float REACH = 1.0;'], ['boss', BOSS]]));
    expect(at(3, 'Far').map((value) => value.name)).toEqual(['HURTS']);
  });

  test('a line is the same place with other values, and not when the lines have moved', () => {
    const before = BOSS.split('\n');
    drafts.set('boss', at(2, 'Turn')[0].token, '9.0');
    expect(drafts.isSamePlace('boss', before, 2)).toBe(true);
    expect(drafts.isSamePlace('boss', [...before.slice(0, 2), 'void main() { Sweep(); }'], 2)).toBe(true);
    load(INC, `int nNew;\n${BOSS}`);
    expect(drafts.isSamePlace('boss', before, 2)).toBe(false);
  });
});

describe('writing to a file', () => {
  const edit = { file: 'inc', line: 2, index: 2, text: 'int HURTS = 35;', from: '35', to: '40' };
  const latin = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

  test.each([
    ['Windows-1252 with either line end', latin('// caf\xe9 \x93x\x94\r\nint HURTS = 35;\r\n\t// end\n'), latin('// caf\xe9 \x93x\x94\r\nint HURTS = 40;\r\n\t// end\n')],
    ['UTF-8', new TextEncoder().encode('// café\nint HURTS = 35;'), new TextEncoder().encode('// café\nint HURTS = 40;')],
    ['UTF-8 with a mark', new TextEncoder().encode('\ufeff// é\nint HURTS = 35;'), new TextEncoder().encode('\ufeff// é\nint HURTS = 40;')],
  ])('changes only the value: %s', (_, before, after) => {
    expect([...editBytes(before, [edit])]).toEqual([...after]);
  });

  test('is refused when the line is another by now', () => {
    expect(() => editBytes(latin('\nint HURTS = 36;'), [edit])).toThrow('not what it was');
  });
});
