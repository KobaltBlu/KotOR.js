/**
 * @jest-environment node
 *
 * TSL duels: breaking a rule the script set is recorded and sent to the area.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const addEvent = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { ForfeitConditions: 0, LastForfeitViolation: 0 },
    GameEventFactory: {
      EventSignalEvent: class {
        event: any; object: any;
        setCaller(){} setDay(){} setTime(){}
        setObject(o: any){ this.object = o; }
        setEvent(e: any){ this.event = e; }
      },
    },
  },
}));

import { GameState } from '@engine/runtime/GameState';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { checkForfeitOnEquip, checkForfeitOnForcePower, checkForfeitOnItemUse } from '@engine/combat/battleCircle';

const area = { id: 7 };
const leader: any = { isPartyMember: () => true };
const foe: any = { isPartyMember: () => false };
const thing = (over: any = {}): any => ({
  baseItem: { itemType: 0x19 }, getTag: () => 'x', isRangedWeapon: () => false, isLightsaber: () => false, ...over,
});

/** The violation left by an act while the given rules hold. */
function broken(conditions: number, act: () => void): number {
  const party = GameState.PartyManager;
  party.ForfeitConditions = conditions;
  party.LastForfeitViolation = 0;
  addEvent.mockClear();
  act();
  expect(addEvent).toHaveBeenCalledTimes(party.LastForfeitViolation ? 1 : 0);
  return party.LastForfeitViolation;
}

beforeEach(() => { (GameState as any).module = { area, addEvent }; });

describe('battle circle rules', () => {
  it('tells the area with user-defined event 4001', () => {
    broken(2, () => checkForfeitOnItemUse(leader, thing(), true));
    const sent: any = addEvent.mock.calls[0][0];
    expect(sent.object).toBe(area);
    expect(sent.event.getInt(0)).toBe(4001);
  });

  it('covers Force powers', () => {
    expect(broken(1, () => checkForfeitOnForcePower(leader))).toBe(1);
    expect(broken(6, () => checkForfeitOnForcePower(leader))).toBe(0);
    expect(broken(1, () => checkForfeitOnForcePower(foe))).toBe(0);
  });

  it('covers used items', () => {
    const shield = thing({ baseItem: { itemType: 0x14 } });
    expect(broken(2, () => checkForfeitOnItemUse(leader, shield, false))).toBe(2);
    expect(broken(0x80, () => checkForfeitOnItemUse(leader, thing(), false))).toBe(0x80);
    expect(broken(0x80, () => checkForfeitOnItemUse(leader, shield, false))).toBe(0);
    expect(broken(0x80, () => checkForfeitOnItemUse(leader, thing(), true))).toBe(0);
    expect(broken(0xff, () => checkForfeitOnItemUse(foe, thing(), false))).toBe(0);
    expect(broken(0, () => checkForfeitOnItemUse(leader, thing(), false))).toBe(0);
  });

  it('covers weapons and armour put on', () => {
    const { RIGHTHAND, LEFTHAND, RIGHTHAND2, ARMOR, HEAD } = ModuleCreatureArmorSlot;
    const equip = (conditions: number, slot: number, item = thing()) =>
      broken(conditions, () => checkForfeitOnEquip(leader, slot, item));
    expect(equip(4, RIGHTHAND)).toBe(4);
    expect(equip(4, RIGHTHAND2)).toBe(0);
    expect(equip(8, LEFTHAND)).toBe(8);
    expect(equip(8, RIGHTHAND, thing({ getTag: () => 'PL_Sword' }))).toBe(0);
    expect(equip(0x20, RIGHTHAND)).toBe(0);
    expect(equip(0x20, RIGHTHAND, thing({ isRangedWeapon: () => true }))).toBe(0x20);
    expect(equip(0x40, RIGHTHAND, thing({ isLightsaber: () => true }))).toBe(0x40);
    expect(equip(0x10, ARMOR)).toBe(0x10);
    expect(equip(0x10, HEAD)).toBe(0);
    expect(equip(4, ARMOR)).toBe(0);
  });
});
