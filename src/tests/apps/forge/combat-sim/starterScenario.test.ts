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
});
