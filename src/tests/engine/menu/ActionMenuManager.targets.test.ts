/**
 * What the action bar offers on locked objects and mines.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { ActionMenuItem } from '@engine/menu/ActionMenuItem';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { ActionMenuPanel } from '@engine/menu/ActionMenuPanel';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const M = ActionMenuManager as any;
class GameObject {}
class Creature extends GameObject {}
class Door extends GameObject {}
class Placeable extends GameObject {}
class Trigger extends GameObject {}
class FakeAction { type = ActionType.ActionUnlockObject; setOwner(){} setParameter(){} }

let pc: any, spikes: any;
const make = (type: any, over: any) => Object.assign(new type(), { objectType: type === Placeable ? GameObjectType.Placeable : GameObjectType.Door, isHostile: () => false, position: { x: 0, y: 0, z: 0 } }, over);
const bar = (target: any): string[][] => { M.oTarget = target; M.UpdateMenuActions(); return M.ActionPanels.targetPanels.map((p: any) => p.actions.map((a: any) => a.name)); };

beforeEach(() => {
  G.GameKey = GameEngineType.KOTOR;
  G.Module = { Area: { GameObject, Creature, Door, Placeable, Trigger } };
  G.ActionFactory = { ActionUnlockObject: FakeAction, ActionDisarmMine: FakeAction, ActionRecoverMine: FakeAction };
  G.ActionMenuManager = { ActionMenuItem, ActionMenuPanel };
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `#${id}` }) };
  G.PartyManager = { party: [] };
  G.TutorialManager = undefined;
  M.InitActionPanels?.();
  M.ActionPanels = { targetPanels: [0, 1, 2].map(() => new ActionMenuPanel()), selfPanels: [0, 1, 2, 3, 4, 5].map(() => new ActionMenuPanel()) };
  spikes = undefined;
  pc = {
    skills: Array.from({ length: 8 }, () => ({ getIcon: () => '' })), getCanUseSkill: () => true, getInventory: () => spikes ? [spikes] : [],
    combatData: { combatState: true }, clearAllActions: jest.fn(), actionQueue: { addFront: jest.fn() }, equipment: {}, area: {},
  };
  M.oPC = pc;
  for(const own of ['populateSelfForcePowers', 'populateUsableItems', 'populateBehaviors', 'populateStances', 'revertActionBarStates']) jest.spyOn(M, own).mockImplementation(() => {});
  jest.spyOn(M, 'populateHostileForcePowers').mockImplementation(() => { M.ActionPanels.targetPanels[1].addAction(new ActionMenuItem({ name: 'power' } as any)); });
});

describe('locked placeables', () => {
  const locked = (over: any) => make(Placeable, { isLocked: () => true, plot: false, getAppearance: () => ({ hostile: true }), ...over });

  it('offer Security only when they hold things', () => {
    expect(bar(locked({ hasInventory: true }))).toEqual([['#368'], ['#329'], []]);
    expect(bar(locked({ hasInventory: false }))).toEqual([['#368'], [], []]);
  });

  it('take powers when hostile and holding nothing', () => {
    expect(bar(locked({ hasInventory: false, isHostile: () => true }))).toEqual([['#368'], ['power'], []]);
  });
});

describe('mines', () => {
  const mine = (over: any) => make(Trigger, { type: ModuleTriggerType.TRAP, ...over });

  it('show Disable Mine when hostile, also when it cannot be disarmed', () => {
    expect(bar(mine({ isHostile: () => true, trapDisarmable: false }))).toEqual([['#370'], ['#1531'], []]);
    expect(bar(mine({ trapDisarmable: true }))).toEqual([[], ['#1531'], []]);
  });
});

it('only picking the lock of a door drops the orders given in a fight', () => {
  const pick = { action: new FakeAction() } as any;
  ActionMenuManager.activateMenuItem(pick, make(Placeable, {}));
  expect(pc.clearAllActions).not.toHaveBeenCalled();
  ActionMenuManager.activateMenuItem(pick, make(Door, {}));
  expect(pc.clearAllActions).toHaveBeenCalledTimes(1);
});
