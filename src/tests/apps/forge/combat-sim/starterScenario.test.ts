import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => ({}));
jest.mock('@apps/forge/EditorFile', () => ({}));
jest.mock('@apps/forge/FileTypeManager', () => ({}));
jest.mock('@apps/forge/ProjectFileSystem', () => ({}));
jest.mock('@apps/forge/messages/ForgeMessages', () => ({}));

import { starterScenario } from '@apps/forge/combat-sim/createCombatScenario';
import { readCombatScenario } from '@engine/combat-sim/readCombatScenario';

describe('a new scenario', () => {
  test.each(['k1', 'k2'] as const)('is one that can be read, for %s', (game) => {
    const { value, problems } = readCombatScenario(starterScenario(game));
    expect(problems).toEqual([]);
    expect(value).toMatchObject({ game, scripts: [], foes: [{ hostile: true, offset: [0, 6] }], casts: [{ by: 'hero', power: 'Force Push' }] });
  });

  test('can have a power to try in it', () => {
    const { value, problems } = readCombatScenario(starterScenario('k2', { name: 'My "Shock"', folder: 'scripts', power: 290, onSelf: false }));
    expect(problems).toEqual([]);
    expect(value).toMatchObject({ name: 'My "Shock"', scripts: ['scripts'], casts: [{ name: 'My "Shock"', by: 'hero', power: 290 }] });
    const inProject = readCombatScenario(starterScenario('k1', { name: 'Shock', folder: '', power: 132, onSelf: true }));
    expect(inProject).toMatchObject({ problems: [], value: { scripts: ['.'], casts: [{ by: 'hero', at: 'hero' }] } });
  });
});
