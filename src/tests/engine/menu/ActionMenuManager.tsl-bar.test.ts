/**
 * TSL action bar: which powers and forms are listed, who a healing item goes to,
 * and what the bar says.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { getUsableItemDisabledReason, getUsableItemMenuName, isGrenadeHostileItem } from '@engine/menu/actionMenuUsable';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const M = ActionMenuManager as any;
const spell = (id: number, forcefriendly: number, forcepriority = 0, forcehostile = -1): any => ({ id, forcefriendly, forcepriority, forcehostile, exclusion: 0 });
const ids = (list: any[]) => list.map((e) => e.spell.id);

beforeEach(() => {
  G.GameKey = GameEngineType.TSL;
  G.controls = undefined;
  G.MenuManager = undefined;
  G.TutorialManager = { showWindow: jest.fn(() => true) };
  M.partyItem = undefined;
  M.feedbackTimer = M.targetFeedbackTimer = 0;
});

describe('powers and forms', () => {
  const known = [spell(265, 29), spell(259, 23), spell(258, 22), spell(10, 3)];

  it('keeps forms out of the power slot and sorts them in their own', () => {
    expect(ids(ActionMenuManager.buildForceMenuSpellList(known, 'friendly'))).toEqual([10]);
    expect(ids(ActionMenuManager.buildForceMenuSpellList(known, 'friendly', 0, { forms: true }))).toEqual([258, 259, 265]);
  });

  it('Inspire Followers needs alignment 60, Crush Opposition 40 or less', () => {
    const inspire = [spell(169, 16, 2)], crush = [spell(146, -1, 2, 20)];
    const list = (mode: any, spells: any[], goodEvil: number) => ids(ActionMenuManager.buildForceMenuSpellList(spells, mode, 0, { goodEvil }));
    expect([59, 60].map((v) => list('friendly', inspire, v))).toEqual([[], [169]]);
    expect([41, 40].map((v) => list('hostile', crush, v))).toEqual([[], [146]]);
  });

  it('level IV and up take the place of level III', () => {
    expect(ids(ActionMenuManager.buildForceMenuSpellList([spell(169, 16, 2), spell(170, 17)], 'friendly', 0, { goodEvil: 80 }))).toEqual([170]);
  });

  it('offers Shield Breaker in melee only, and only in TSL', () => {
    const has = (id: number) => id === 220;
    expect(ActionMenuManager.getCombatMenuFeatIds(has, false)).toEqual([220]);
    expect(ActionMenuManager.getCombatMenuFeatIds(has, true)).toEqual([]);
    G.GameKey = GameEngineType.KOTOR;
    expect(ActionMenuManager.getCombatMenuFeatIds(has, false)).toEqual([]);
  });
});

describe('healing items', () => {
  let item: any, pc: any, friend: any;
  const person = (): any => ({ race: 6, getHP: () => 20, getMaxHP: () => 20, isPoisoned: () => false, combatData: { combatState: false }, clearAllActions: jest.fn(), getInventory: () => [item], classes: [] });

  beforeEach(() => {
    item = { id: 9, baseItem: { itemType: 0x2d }, properties: [], useItemOnObject: jest.fn(), getName: () => 'Medpac' };
    pc = person();
    friend = person();
    G.PartyManager = { party: [pc, friend] };
    M.oPC = pc;
  });
  const click = () => ActionMenuManager.activateMenuItem({ item, target: pc, partyUse: true } as any, pc);

  it('waits for a portrait and goes to that person', () => {
    click();
    expect(item.useItemOnObject).not.toHaveBeenCalled();
    expect(ActionMenuManager.givePartyItem(2)).toBe(true);
    expect(item.useItemOnObject).toHaveBeenCalledWith(pc, friend, { isUserAction: true });
    expect(ActionMenuManager.givePartyItem(1)).toBe(false);
  });

  it('is not given to someone who cannot use it', () => {
    item.baseItem.droidOrHuman = 2;
    click();
    expect(ActionMenuManager.givePartyItem(1)).toBe(true);
    expect(item.useItemOnObject).not.toHaveBeenCalled();
  });

  it('is used at once alone, and a squad kit always', () => {
    G.PartyManager.party = [pc];
    click();
    expect(item.useItemOnObject).toHaveBeenCalledWith(pc, pc, { isUserAction: true });
    G.PartyManager.party = [pc, friend];
    item.baseItem.itemType = 0x2f;
    click();
    expect(item.useItemOnObject).toHaveBeenCalledTimes(2);
  });

  it('another slot forgets the item', () => {
    click();
    M.ActionPanels = { selfPanels: [{ getSelectedAction: (): any => undefined }], targetPanels: [] };
    ActionMenuManager.onSelfMenuAction(0);
    expect(ActionMenuManager.givePartyItem(1)).toBe(false);
  });

  it('greys a medpac at full health in K1 only, and not while poisoned', () => {
    expect(getUsableItemDisabledReason(pc, item)).toBe(0);
    G.GameKey = GameEngineType.KOTOR;
    expect(getUsableItemDisabledReason(pc, item)).toBe(5);
    pc.isPoisoned = () => true;
    expect(getUsableItemDisabledReason(pc, item)).toBe(0);
  });

  it('marks only worn items (Self) in TSL, every item in K1', () => {
    G.TLKManager = { GetStringById: () => ({ Value: 'Self' }) };
    expect([false, true].map((worn) => getUsableItemMenuName(item, worn))).toEqual(['Medpac', 'Medpac (Self)']);
    G.GameKey = GameEngineType.KOTOR;
    expect(getUsableItemMenuName(item, false)).toBe('Medpac (Self)');
  });

  it('a plot grenade can be thrown', () => {
    expect(isGrenadeHostileItem({ plot: true, baseItem: { itemType: 6 } } as any)).toBe(true);
  });
});

describe('what the bar says', () => {
  it('confirms a behavior and a form', () => {
    const pc: any = { classes: [{ isJedi: () => false }], setCurrentForm: jest.fn() };
    M.oPC = pc;
    ActionMenuManager.activateMenuItem({ aiState: 13 } as any);
    expect([pc.aiState, M.feedbackStrRef, M.feedbackTimer]).toEqual([13, 126054, 4]);
    expect(G.TutorialManager.showWindow).toHaveBeenLastCalledWith(66);
    pc.classes = [{ isJedi: () => true }];
    ActionMenuManager.activateMenuItem({ aiState: 13 } as any);
    expect(M.feedbackStrRef).toBe(126014);
    ActionMenuManager.activateMenuItem({ formId: 259 } as any);
    expect(M.feedbackStrRef).toBe(124099);
  });

  it('says why a greyed power on an enemy is refused', () => {
    M.oPC = {};
    M.ActionPanels = { selfPanels: [], targetPanels: [undefined, { getSelectedAction: () => ({ enabled: false, disabledReason: 1 }) }] };
    ActionMenuManager.onTargetMenuAction(1);
    expect([M.targetFeedbackStrRef, M.targetFeedbackTimer]).toEqual([38613, 5]);
  });

  it('greys an empty droid device, but not one that never runs out', () => {
    const device = (costValue: number, left: number): any => ({ getActiveCastSpellProperty: () => ({ costValue }), getUsedActivePropertyUsesLeft: () => left });
    const reason = (item: any) => ActionMenuManager.getDeviceDisabledReason({ range: 'W' } as any, item, 0);
    expect([reason(device(6, 0)), reason(device(6, 3)), reason(device(13, 0))]).toEqual([1, 0, 0]);
  });
});
