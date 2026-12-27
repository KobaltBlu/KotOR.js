/**
 * Stealth XP starts full and stays within the area's maximum; the party can
 * have fifteen mines on the ground in one area.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ActionType } from '@core/enums/actions/ActionType';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { Area } from '@engine/module/area/Area';
import { GameState } from '@engine/runtime/GameState';

const area = (fields: object = {}): any => Object.assign(Object.create(Area.prototype), { stealthXP: 0, stealthXPMax: 0, triggers: [] }, fields);
const mine = (fields: object = {}) => ({ type: ModuleTriggerType.TRAP, setByPlayerParty: 1, ...fields });
const mines = (count: number) => Array.from({ length: count }, () => mine());

describe('stealth XP', () => {
  it('never holds more than the maximum', () => {
    const a = area({ stealthXPMax: 100 });
    a.setStealthXP(250);
    expect(a.stealthXP).toBe(100);
    a.setStealthXP(40);
    expect(a.stealthXP).toBe(40);
  });

  it('drops with a lower maximum and does not rise with a higher one', () => {
    const a = area({ stealthXP: 80, stealthXPMax: 100 });
    a.setStealthXPMax(50);
    expect([a.stealthXP, a.stealthXPMax]).toEqual([50, 50]);
    a.setStealthXPMax(200);
    expect([a.stealthXP, a.stealthXPMax]).toEqual([50, 200]);
  });
});

describe('mine limit', () => {
  it('allows the fifteenth mine and refuses the sixteenth', () => {
    expect(area({ triggers: mines(14) }).canPartySetMines()).toBe(true);
    expect(area({ triggers: mines(15) }).canPartySetMines()).toBe(false);
  });

  it('counts only the party\'s own mines on the ground', () => {
    const others = [mine({ setByPlayerParty: 0 }), mine({ linkedToObject: {} }), { type: ModuleTriggerType.GENERIC, setByPlayerParty: 1 }];
    expect(area({ triggers: [...mines(14), ...others] }).canPartySetMines()).toBe(true);
  });

  it('refuses the menu entry, and TSL explains it for a container', () => {
    const G = GameState as any;
    const fromStringRef = jest.fn();
    G.MenuManager = { InGameConfirm: { fromStringRef } };
    const pc: any = { area: area({ triggers: mines(15) }), actionQueue: { addFront: jest.fn() }, clearAllActions: jest.fn() };
    (ActionMenuManager as any).oPC = pc;
    const onObject: any = { action: { type: ActionType.ActionSetMine } };
    const onGround: any = { item: { properties: [{ is: (type: number) => type === ModuleItemProperty.Trap }], useItemOnObject: jest.fn() } };
    const box: any = { objectType: GameObjectType.Placeable };

    G.GameKey = GameEngineType.KOTOR;
    ActionMenuManager.activateMenuItem(onObject, box);
    expect(fromStringRef).not.toHaveBeenCalled();
    G.GameKey = GameEngineType.TSL;
    ActionMenuManager.activateMenuItem(onObject, box);
    expect(fromStringRef).toHaveBeenCalledTimes(1);
    ActionMenuManager.activateMenuItem(onGround, pc);
    expect(fromStringRef).toHaveBeenCalledTimes(1);
    expect(onGround.item.useItemOnObject).not.toHaveBeenCalled();
    expect(pc.actionQueue.addFront).not.toHaveBeenCalled();
    expect(pc.clearAllActions).not.toHaveBeenCalled();
  });
});
