import { describe, expect, it, jest } from '@jest/globals';
import { readCombatScenario, readHeroBuild } from '@engine/combat-sim/readCombatScenario';

const files: Record<string, string> = {};
jest.mock('@apps/forge/KotOR', () => ({ readCombatScenario: (text: string) => readCombatScenario(text), readHeroBuild: (text: string) => readHeroBuild(text) }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { readFile: async (name: string) => {
    if (!(name in files)) throw new Error('missing');
    return new TextEncoder().encode(files[name]);
  } },
}));
jest.mock('@apps/forge/helpers/editorFileProjectPath', () => ({ normalizeProjectRel: (name: string) => name.replace(/^\.\//, '') }));

import { loadScenario } from '@apps/forge/combat-sim/loadScenario';

const soldier = '{ "name": "One", "class": "Soldier", "level": 4 }';
const fight = (...heroes: unknown[]) => JSON.stringify({ game: 'k1', module: 'lev_m40ac', heroes });

describe('loading a scenario with two heroes', () => {
  it('reads each hero from its file or from the scenario, in order', async () => {
    files['fights/malak.combat'] = fight({ build: '../heroes/one.hero' }, { build: { name: 'Two', class: 'Scout', level: 2 } });
    files['heroes/one.hero'] = soldier;
    const { builds, heroPaths, problems } = await loadScenario('fights/malak.combat');
    expect(problems).toEqual([]);
    expect(builds!.map(({ name }) => name)).toEqual(['One', 'Two']);
    expect(heroPaths).toEqual(['heroes/one.hero']);
  });

  it('has no heroes at all when one of them can\'t be read, and names the file once', async () => {
    files['malak.combat'] = fight({ build: 'gone.hero' }, { build: 'gone.hero' });
    const { builds, problems } = await loadScenario('malak.combat');
    expect(builds).toBeUndefined();
    expect(problems).toEqual(['The hero\'s file "gone.hero" can\'t be read.']);
  });
});
