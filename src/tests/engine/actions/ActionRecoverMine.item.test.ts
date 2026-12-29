/**
 * Recovering a mine gives the item template named by the trap's traps.2da
 * row, and a party member puts it in the party inventory.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const loaded: string[] = [];
const acquired: unknown[] = [];
const party: unknown[] = [];
const objects = new Map<number, unknown>();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { party },
    GameObjectManager: {
      GetClientObjectById: (id: number) => objects.get(id),
      GetObjectById: (id: number) => objects.get(id),
    },
    InventoryManager: { acquireItem: (i: unknown) => { acquired.push(i); } },
    GUITimingBarManager: { stopFor: () => {}, startMs: () => {} },
    Module: {
      Area: {
        Item: class {
          loadedFrom: unknown;
          load = jest.fn();
          constructor(gff: unknown){ this.loadedFrom = gff; }
        },
      },
    },
  },
}));

jest.mock('@core/loaders/ResourceLoader', () => ({
  ResourceLoader: {
    loadCachedResource: (type: number, resRef: string) => {
      loaded.push(type + ':' + resRef);
      return new Uint8Array(1);
    },
  },
}));

jest.mock('@core/resource/GFFObject', () => ({
  GFFObject: class { constructor(public buffer: unknown){} },
}));

jest.mock('@engine/actions/useRange', () => ({ queueMoveIntoUseRange: () => false }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => true }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));

jest.mock('@engine/actions/mineSkill', () => ({
  isFixedMine: (target: any) => !target.trapDisarmable,
  MineSkillResult: { SUCCESS: 0, FAIL: 1, FAIL_TRIGGER: 2, OWNED: 3 },
  resolveMineSkillCheck: () => ({ result: 0 }),
  reportMineCheck: () => {},
  awardMineExperience: () => {},
  signalTrapDisarm: () => {},
  signalTrapTriggered: () => {},
  runTriggerOnDisarmScript: () => {},
}));

import { ActionRecoverMine } from '@engine/actions/ActionRecoverMine';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ResourceTypes } from '@core/resource/ResourceTypes';

describe('ActionRecoverMine', () => {
  beforeEach(() => {
    loaded.length = 0;
    acquired.length = 0;
    party.length = 0;
  });

  function run(inParty: boolean){
    const owner = { addItem: jest.fn(), setFacingObject: () => {} };
    if(inParty) party.push(owner);
    const trap = { id: 77, type: 2, trapResRef: 'g_i_trapkit004', templateResRef: 'g_t_trap004', trapDisarmable: true, shutDown: () => {} };
    objects.set(77, trap);
    const action = new ActionRecoverMine();
    (action as any).owner = owner;
    (action as any).animQueued = true;
    action.setParameter(0, ActionParameterType.DWORD, trap.id);
    const status = action.update(0);
    return { owner, status };
  }

  it('loads the traps.2da kit as an item template', () => {
    expect(run(true).status).toBe(ActionStatus.COMPLETE);
    expect(loaded).toEqual([ResourceTypes['uti'] + ':g_i_trapkit004']);
  });

  it('puts the mine in the party inventory for a party member', () => {
    const { owner } = run(true);
    expect(acquired).toHaveLength(1);
    expect(owner.addItem).not.toHaveBeenCalled();
  });

  it('gives a non-party recoverer the mine directly', () => {
    const { owner } = run(false);
    expect(acquired).toHaveLength(0);
    expect(owner.addItem).toHaveBeenCalledTimes(1);
  });
});
