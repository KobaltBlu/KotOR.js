/**
 * Medical and repair items in the action menu: KotOR asks whether the leader
 * can use them, TSL whether anyone in the party could take them.
 * @jest-environment node
 */
import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums';
import { UsableItemMask, isLeaderUsableItem } from '@engine/menu/actionMenuUsable';

const DROID = 5, HUMAN = 6;
/** baseitems.2da itemtype of each kind. */
const STIM = 25, REPAIR_KIT = 26, MEDPAC = 45, SQUAD_KIT = 47;

const member = (race: number): any => ({
  getRace: () => race, getSubRace: () => 0, subrace: 0, getGoodEvil: () => 50, goodEvil: 50, classes: [],
  getHasFeat: () => false, area: { restrictMode: 0 },
});
const item = (itemType: number, useable = true): any => {

  const properties: any[] = [{
    propertyName: ModuleItemProperty.CastSpell, subType: 1, isUseable: () => useable,
    is: (type: number) => type === ModuleItemProperty.CastSpell,
  }];
  return { plot: 0, baseItem: { itemType, droidOrHuman: itemType === REPAIR_KIT ? 2 : 1 },
    properties, getProperties: () => properties };
};
function party(game: GameEngineType, ...races: number[]){
  const members = races.map(member);
  Object.assign(GameState as any, { GameKey: game, PartyManager: { party: members }, SWRuleSet: { spells: [] } });
  return members[0];
}
const lists = (leader: any, type: number, mask: number) => isLeaderUsableItem(leader, item(type), false, mask);

describe('TSL', () => {
  const { TSL } = GameEngineType;
  test('a droid leader lists medical items while a human is along', () => {
    const t3 = party(TSL, DROID, HUMAN);
    for(const type of [STIM, MEDPAC, SQUAD_KIT, REPAIR_KIT]) expect(lists(t3, type, UsableItemMask.MEDICAL)).toBe(true);
  });
  test('a human alone lists no repair kits, a droid alone nothing but them', () => {
    const human = party(TSL, HUMAN);
    expect(lists(human, REPAIR_KIT, UsableItemMask.MEDICAL)).toBe(false);
    expect(lists(human, MEDPAC, UsableItemMask.MEDICAL)).toBe(true);
    const droid = party(TSL, DROID);
    expect(lists(droid, REPAIR_KIT, UsableItemMask.MEDICAL)).toBe(true);
    expect(lists(droid, MEDPAC, UsableItemMask.MEDICAL)).toBe(false);
  });
  test('stims are in the medical slot', () => {
    expect(lists(party(TSL, HUMAN), STIM, UsableItemMask.OTHER)).toBe(false);
  });
  test('a spent item and a restricted area still rule it out', () => {
    const human = party(TSL, HUMAN);
    expect(isLeaderUsableItem(human, item(MEDPAC, false), false, UsableItemMask.MEDICAL)).toBe(false);
    human.area.restrictMode = 1;
    expect(lists(human, MEDPAC, UsableItemMask.MEDICAL)).toBe(false);
  });
});

describe('KotOR', () => {
  test('goes by the leader alone, and keeps stims in the other slot', () => {
    const { KOTOR } = GameEngineType;
    const droid = party(KOTOR, DROID, HUMAN);
    expect(lists(droid, MEDPAC, UsableItemMask.MEDICAL)).toBe(false);
    expect(lists(droid, REPAIR_KIT, UsableItemMask.MEDICAL)).toBe(true);
    const human = party(KOTOR, HUMAN, DROID);
    expect(lists(human, REPAIR_KIT, UsableItemMask.MEDICAL)).toBe(false);
    expect(lists(human, STIM, UsableItemMask.OTHER)).toBe(true);
    expect(lists(human, STIM, UsableItemMask.MEDICAL)).toBe(false);
  });
});
