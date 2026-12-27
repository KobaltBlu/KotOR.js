/**
 * GiveXPToCreature pays the whole party, not just the creature a script names:
 * talking the Sith thugs down on Korriban earns the companions their share too.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { StatusUpdate } from '@engine/rules/StatusSummary';

describe('GiveXPToCreature', () => {
  const G = GameState as any;
  const giveXP = (target: any, amount: number) => (NWScriptDefK1 as any).Actions[393].action.call({}, [target, amount]);
  const creature = (inParty: boolean) => ({
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    isPartyMember: () => inParty,
    addXP: jest.fn(),
  });

  const prev = { PartyManager: G.PartyManager, StatusSummaryManager: G.StatusSummaryManager };
  afterEach(() => { Object.assign(G, prev); });

  beforeEach(() => {
    G.PartyManager = { GiveXP: jest.fn() };
    G.StatusSummaryManager = { UpdateStatus: jest.fn() };
  });

  it('is the same command in both games', () => {
    expect((NWScriptDefK1 as any).Actions[393].name).toBe('GiveXPToCreature');
    expect((NWScriptDefK2 as any).Actions[393].action).toBe((NWScriptDefK1 as any).Actions[393].action);
  });

  it('gives the party the XP once and announces it once', () => {
    const pc = creature(true);
    giveXP(pc, 200);
    expect(G.PartyManager.GiveXP.mock.calls).toEqual([[200]]);
    expect(pc.addXP).not.toHaveBeenCalled();
    expect(G.StatusSummaryManager.UpdateStatus.mock.calls).toEqual([[StatusUpdate.XP, 200]]);
  });

  it('still pays the party, without the notice, when someone outside it is named', () => {
    giveXP(creature(false), 200);
    expect(G.PartyManager.GiveXP).toHaveBeenCalledWith(200);
    expect(G.StatusSummaryManager.UpdateStatus).not.toHaveBeenCalled();
  });

  it('does nothing for an invalid target, an object that is no creature, or no XP', () => {
    giveXP(undefined, 200);
    giveXP({ objectType: GameObjectType.GameObject | GameObjectType.Placeable }, 200);
    giveXP(creature(true), 0);
    giveXP(creature(true), -50);
    expect(G.PartyManager.GiveXP).not.toHaveBeenCalled();
  });
});

describe('SetXP', () => {
  it('raises experience but never lowers it', () => {
    const c: any = {
      objectType: GameObjectType.GameObject | GameObjectType.Creature, xp: 1000,
      getXP(){ return this.xp; }, setXP(value: number){ this.xp = value; },
    };
    const setXP = (amount: number) => (NWScriptDefK1 as any).Actions[394].action.call({}, [c, amount]);
    setXP(400);
    setXP(-5);
    expect(c.xp).toBe(1000);
    setXP(3000);
    expect(c.xp).toBe(3000);
  });
});
