/**
 * The gallery's pieces: every layer of every effect, each look once, and what comes with Forge.
 */
import { describe, expect, it, jest } from '@jest/globals';

const mockRead = jest.fn<(name: string) => Promise<unknown>>();
jest.mock('@apps/forge/KotOR', () => ({ ...jest.requireActual<object>('./modelsOnly'), GameState: { GameKey: 'KOTOR' }, GameEngineType: { TSL: 'TSL' } }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: {} }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({ write: async () => true, ProjectTables: class {} }));
jest.mock('@apps/forge/spell-builder/copyModel', () => ({ readGameModel: (name: string) => mockRead(name) }));

import * as KotOR from '@apps/forge/KotOR';
import { findLayers } from '@apps/forge/spell-designer/layers';
import { forgePieces, loadPieces, plainName } from '@apps/forge/spell-designer/pieces';
import { PRESETS } from '@apps/forge/spell-designer/presets';
import { READY_MADE } from '@apps/forge/spell-designer/readyMade';
import { ECLIPSE } from '@apps/forge/spell-designer/startEffect';

const eclipse = () => KotOR.parseOdysseyModelAscii(ECLIPSE.model);
const start = (model: string, effect?: string, isOwn = false) => ({ model, effect, place: 'feet', isOwn }) as unknown as Parameters<typeof loadPieces>[0][number];

describe('the pieces to add', () => {
  it('are called what their effect is, in words', () => {
    expect(plainName('VFX_FNF_GRENADE_ION')).toBe('Grenade Ion');
    expect(plainName('VFX_IMP_HEAL')).toBe('Heal');
    expect(plainName('VFX_BEAM_COLD_RAY')).toBe('Cold Ray');
  });

  it('have one of each that comes with Forge', () => {
    const all = forgePieces(eclipse().engine);
    expect(all.length).toBeGreaterThan(10);
    for (const { from, layer } of all) expect(layer.parts.every((name) => from.nodes.has(name.toLowerCase()))).toBe(true);
    const names = [...PRESETS.flatMap(({ presets }) => presets), ...READY_MADE.flatMap(({ layers }) => layers)].map(({ name }) => name);
    // An empty point shows nothing and is no layer.
    expect(all.map(({ name }) => name).sort()).toEqual(names.filter((name) => name !== 'Point').sort());
  });

  it('are listed once when two effects have the same, and go on without an effect that can not be read', async () => {
    mockRead.mockImplementation(async (name) => {
      if (name === 'v_broken') throw new Error('It is broken.');
      return eclipse();
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const all = await loadPieces([start('v_one', 'VFX_IMP_ONE'), start('v_two', 'VFX_IMP_TWO'), start('v_broken')], () => true);
    const game = all.filter(({ source }) => source === 'game');
    expect(game).toHaveLength(findLayers(eclipse()).length);
    expect(game.every(({ others, about }) => others === 1 && about.includes('v_two'))).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();

    // The same ones again are not read again.
    mockRead.mockClear();
    await loadPieces([start('v_one', 'VFX_IMP_ONE')], () => true);
    expect(mockRead).not.toHaveBeenCalled();
  });
});
