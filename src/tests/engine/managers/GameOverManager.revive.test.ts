/**
 * Where fallen party members get up after a fight.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
const mockSearch = jest.fn();
jest.mock('@engine/pathfinding/openWalkLocation', () => ({
  findOpenWalkLocation: (_area: any, wanted: any, out: any, options: any) => {
    const found: any = mockSearch(wanted.toArray(), options.radius);
    if(found) out.set(found[0], found[1], found[2]);
    return !!found;
  },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/save/SaveGame', () => ({ SaveGame: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
jest.mock('@engine/managers/FactionManager', () => ({ FactionManager: {} }));

import { GameOverManager } from '@engine/managers/GameOverManager';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const member = (x: number, dead: boolean): any => ({
  position: new Vector3(x, 0, 0), dead, isDead(){ return this.dead; }, addEffect(){ this.dead = false; },
});
const revive = (party: any[], solo = false) => {
  Object.assign(GameState as any, {
    SOLOMODE: solo, module: { area: {} },
    PartyManager: { party, getFormationOffsets: () => [{ x: 0, y: 0 }, { x: 1.5, y: -1 }, { x: -1.5, y: -1 }] },
    GameEffectFactory: { EffectResurrection: class { setDurationType(){} } },
  });
  GameOverManager.resurrectDeadPartyMembers();
  return party.map((pm) => pm.position.toArray());
};

beforeEach(() => { mockSearch.mockReset(); });

describe('fallen party members', () => {
  it('get up where they fell when it is free, or when nowhere is', () => {
    mockSearch.mockImplementation((wanted) => wanted);
    expect(revive([member(0, false), member(3, true)])).toEqual([[0, 0, 0], [3, 0, 0]]);
    expect(mockSearch.mock.calls).toEqual([[[3, 0, 0], 5]]);
    mockSearch.mockReturnValue(undefined);
    expect(revive([member(0, false), member(3, true)])[1]).toEqual([3, 0, 0]);
  });

  it('include the leader, who gets up at the nearest free spot', () => {
    mockSearch.mockReturnValue([1, 1, 0]);
    expect(revive([member(0, true), member(3, false)])).toEqual([[1, 1, 0], [3, 0, 0]]);
  });

  it('more than 40 m away join the leader, except in solo mode', () => {
    mockSearch.mockImplementation((wanted) => wanted);
    const [, joined] = revive([member(0, false), member(50, true)]);
    expect(joined[0]).toBeCloseTo(1.5);
    expect(joined[1]).toBeCloseTo(-1);
    expect(mockSearch.mock.calls.map((call) => call[1])).toEqual([5, 5]);
    expect(revive([member(0, false), member(50, true)], true)[1]).toEqual([50, 0, 0]);
  });
});
