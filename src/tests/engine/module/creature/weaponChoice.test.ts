/**
 * @jest-environment node
 *
 * Which weapon a creature draws when told to use its most damaging one, what
 * happens to the off hand when the main weapon is taken off, and the stealth
 * field when its generator is.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { GameState } from '@engine/runtime/GameState';
import { EffectDamageIncrease } from '@engine/effects/EffectDamageIncrease';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { WeaponWield } from '@core/enums/combat/WeaponWield';

const SLASHING = 4;
const COLD = 32;
const MAIN = ModuleCreatureArmorSlot.RIGHTHAND;
const OFF = ModuleCreatureArmorSlot.LEFTHAND;

function weapon(name: string, options: any = {}){
  const wield = options.wield ?? WeaponWield.ONE_HANDED_SWORD;
  const item: any = {
    name,
    baseItemId: options.baseItemId ?? 1,
    getName: () => name,
    getWeaponWield: () => wield,
    getSTRBonus: () => 0,
    properties: options.properties ?? [],
    onUnEquip: jest.fn((creature: any) => {
      if(!item.removingFromPossessor) creature.inventory.push(item);
    }),
    baseItem: {
      weaponType: options.weaponType ?? 4,
      rangedWeapon: !!options.ranged,
      weaponWield: wield,
      weaponSize: options.size ?? 3,
      numDice: 1,
      dieToRoll: options.die ?? 8,
      damageFlags: options.damageFlags ?? SLASHING,
      equipableSlots: options.slots ?? 0x30,
      itemType: options.itemType ?? 0,
      droidOrHuman: 0,
      denySubrace: 0,
      requiredFeat0: -1, requiredFeat1: -1, requiredFeat2: -1, requiredFeat3: -1, requiredFeat4: -1,
    },
  };
  return item;
}

const blaster = (name: string, bonus = 0) => {
  const item = weapon(name, { ranged: true, wield: WeaponWield.BLASTER_PISTOL });
  item.bonus = bonus;
  return item;
};

function damageBonus(amount: number, damageType: number){
  return {
    propertyName: ModuleItemProperty.Damage,
    subType: Math.log2(damageType),
    costValue: amount,
    isUseable: () => true,
    is: (kind: number) => kind === ModuleItemProperty.Damage,
    getValue: () => amount,
    getSubtype: () => Math.log2(damageType),
  };
}

function makeHost(inventory: any[], held: any = {}){
  const host: any = {
    inventory,
    equipment: { RIGHTHAND: held.main, LEFTHAND: held.off },
    classes: [], race: 6, subraceIndex: 0, goodEvil: 50,
    effects: [],
    combatData: { combatState: false },
    combatRound: {
      addEquipAction: jest.fn(),
      // The bonus of the weapon in hand, less two while the other hand holds one.
      getAttackModifierVersus: (creature: any, item: any) => item.bonus - (creature.equipment.LEFTHAND ? 2 : 0),
    },
    getInventory: () => inventory,
    getHasFeat: () => false,
    getSTR: () => 10,
    getAppearance: () => ({ sizecategory: 3 }),
    stealthMode: false,
    setStealthMode: jest.fn((on: boolean) => { host.stealthMode = on; }),
  };
  const service = new CreatureEquipmentService(host, createTestRuntimeContext());
  host.unequipSlot = (slot: number) => service.unequipSlot(slot, false);
  host.equipItem = jest.fn((slot: number, item: any) => {
    host.equipment[slot === MAIN ? 'RIGHTHAND' : (slot === OFF ? 'LEFTHAND' : 'RIGHTHAND2')] = item;
  });
  host.combatData.combatState = true;
  return { host, service };
}

function immunity(damageFlags: number, percent: number): any {
  return { type: GameEffectType.EffectDamageImmunityIncrease, applied: true, getInt: (i: number) => [damageFlags, percent][i] ?? 0 };
}

function resistance(damageFlags: number, amount: number, limit: number): any {
  const ints = [damageFlags, amount, limit];
  return {
    type: GameEffectType.EffectDamageResistance, applied: true, ints,
    getInt: (i: number) => ints[i] ?? 0, setInt: (i: number, value: number) => { ints[i] = value; }, getSpellId: () => -1,
  };
}

beforeEach(() => {
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState as any).SWRuleSet = { racialTypeCount: 7 };
  (GameState as any).PartyManager = { party: [] };
  (GameState as any).GameEffectFactory = { EffectDamageIncrease };
});

describe('most damaging melee weapon', () => {
  it('counts the elemental bonus a weapon gives, but not a physical one', () => {
    const plain = weapon('plain', { die: 10 });
    const cold = weapon('cold', { die: 8, properties: [damageBonus(5, COLD)] });
    const sharp = weapon('sharp', { die: 8, properties: [damageBonus(5, SLASHING)] });
    const target: any = { effects: [] };
    expect(makeHost([cold, plain]).service.findMostDamagingMelee(target)?.item).toBe(cold);
    expect(makeHost([sharp, plain]).service.findMostDamagingMelee(target)?.item).toBe(plain);
  });

  it('counts the bonus only when there is a target, and not against a plot one', () => {
    const plain = weapon('plain', { die: 10 });
    const cold = weapon('cold', { die: 8, properties: [damageBonus(5, COLD)] });
    const { service } = makeHost([cold, plain]);
    expect(service.findMostDamagingMelee()?.item).toBe(plain);
    expect(service.findMostDamagingMelee({ effects: [], plot: true } as any)?.item).toBe(plain);
  });

  it("goes by the target's protections and leaves them as they are", () => {
    const sword = weapon('sword', { die: 12 });
    const staff = weapon('staff', { die: 6, damageFlags: 1 });
    const { service } = makeHost([staff, sword]);
    expect(service.findMostDamagingMelee({ effects: [] } as any)?.item).toBe(sword);
    expect(service.findMostDamagingMelee({ effects: [immunity(SLASHING, 80)] } as any)?.item).toBe(staff);
    const shield = resistance(SLASHING, 10, 30);
    expect(service.findMostDamagingMelee({ effects: [shield] } as any)?.item).toBe(staff);
    expect(shield.ints[2]).toBe(30);
  });

  it('takes the last of equal weapons', () => {
    const first = weapon('first');
    const second = weapon('second');
    const { service } = makeHost([second], { main: first });
    expect(service.findMostDamagingMelee()?.item).toBe(second);
  });

  it('leaves the hands and effects as they were', () => {
    const held = weapon('held');
    const cold = weapon('cold', { properties: [damageBonus(5, COLD)] });
    const { host, service } = makeHost([cold], { main: held });
    const effects = host.effects;
    service.findMostDamagingMelee({ effects: [] } as any);
    expect(host.equipment).toEqual({ RIGHTHAND: held, LEFTHAND: undefined });
    expect(host.effects).toBe(effects);
    expect(effects).toHaveLength(0);
    expect(cold.possessor).toBeUndefined();
  });

  it('changes nothing while the off hand holds a weapon', () => {
    const big = weapon('big', { die: 12 });
    const { service } = makeHost([big], { main: weapon('a'), off: weapon('b') });
    expect(service.findMostDamagingMelee()).toBeUndefined();
  });

  it('gives the off hand only a weapon light enough to match', () => {
    const large = weapon('large', { die: 12, size: 4, wield: WeaponWield.TWO_HANDED_SWORD });
    const short = weapon('short', { die: 6, size: 2 });
    const { service } = makeHost([large, short], { main: weapon('main') });
    expect(service.findMostDamagingMelee(undefined, true)).toEqual({ item: short, slot: OFF });
  });

  it('puts ranged weapons away and draws nothing when there is no melee weapon', () => {
    const { host, service } = makeHost([], { main: blaster('a'), off: blaster('b') });
    service.equipMostDamagingMelee();
    expect(host.equipment).toEqual({ RIGHTHAND: undefined, LEFTHAND: undefined });
    expect(host.combatRound.addEquipAction).not.toHaveBeenCalled();
  });

  it('waits its turn in the combat round, and is a plain order outside combat', () => {
    const sword = weapon('sword');
    const { host, service } = makeHost([sword]);
    host.actionQueue = { addFront: jest.fn() };
    service.equipMostDamagingMelee();
    expect(host.combatRound.addEquipAction).toHaveBeenCalledWith(sword, MAIN, false);
    expect(host.actionQueue.addFront).not.toHaveBeenCalled();

    const parameters: any[] = [];
    (GameState as any).ActionFactory = {
      ActionEquipItem: class { setParameter(i: number, _type: number, value: any){ parameters[i] = value; } },
    };
    host.combatData.combatState = false;
    service.equipMostDamagingMelee();
    expect(host.combatRound.addEquipAction).toHaveBeenCalledTimes(1);
    expect(host.actionQueue.addFront).toHaveBeenCalledTimes(1);
    expect(parameters).toEqual([sword, MAIN, 0]);
  });

  it('draws a melee weapon in place of a ranged one', () => {
    const sword = weapon('sword');
    const { host, service } = makeHost([sword], { main: blaster('a') });
    service.equipMostDamagingMelee();
    expect(host.combatRound.addEquipAction).toHaveBeenCalledWith(sword, MAIN, false);
  });
});

describe('most damaging ranged weapon', () => {
  it('goes by the attack bonus, not the damage', () => {
    const accurate = blaster('accurate', 3);
    const strong = blaster('strong', 1);
    strong.baseItem.dieToRoll = 20;
    const { host, service } = makeHost([strong, accurate]);
    expect(service.equipMostDamagingRanged()).toBe(true);
    expect(host.combatRound.addEquipAction).toHaveBeenCalledWith(accurate, MAIN, false);
  });

  it('keeps the one in hand when none is better, and says so', () => {
    const held = blaster('held', 3);
    const { host, service } = makeHost([blaster('same', 3)], { main: held });
    expect(service.equipMostDamagingRanged()).toBe(false);
    expect(host.equipment.RIGHTHAND).toBe(held);
  });

  it('puts the off-hand weapon away and judges the others without it', () => {
    const { host, service } = makeHost([blaster('better', 4)], { main: blaster('held', 3), off: blaster('off') });
    expect(service.equipMostDamagingRanged()).toBe(true);
    expect(host.equipment.LEFTHAND).toBeUndefined();
  });

  it('finds nothing without a ranged weapon', () => {
    const { service } = makeHost([weapon('sword')]);
    expect(service.equipMostDamagingRanged()).toBe(false);
  });
});

describe('taking an item off by order', () => {
  it('moves the off-hand weapon into the main hand', () => {
    const main = weapon('main');
    const off = weapon('off');
    const { host, service } = makeHost([], { main, off });
    expect(service.unequipItem(main)).toBe(true);
    expect(host.equipment).toEqual({ RIGHTHAND: off, LEFTHAND: undefined });
    expect(host.inventory).toEqual([main]);
  });

  it('does the same for the second set of weapons', () => {
    const main = weapon('main');
    const off = weapon('off');
    const { host, service } = makeHost([]);
    host.equipment.RIGHTHAND2 = main;
    host.equipment.LEFTHAND2 = off;
    service.unequipItem(main);
    expect(host.equipment.RIGHTHAND2).toBe(off);
    expect(host.equipment.LEFTHAND2).toBeUndefined();
  });

  it('leaves the main hand alone when the off-hand weapon is taken off', () => {
    const main = weapon('main');
    const off = weapon('off');
    const { host, service } = makeHost([], { main, off });
    service.unequipItem(off);
    expect(host.equipment).toEqual({ RIGHTHAND: main, LEFTHAND: undefined });
  });

  it('reports an item that is not worn', () => {
    expect(makeHost([]).service.unequipItem(weapon('loose'))).toBe(false);
  });
});

describe('stealth field', () => {
  it('drops when the generator is taken off', () => {
    const { host, service } = makeHost([]);
    host.stealthMode = true;
    host.equipment.BELT = weapon('stealth', { weaponType: 0, itemType: 0x2c });
    service.unequipSlot(ModuleCreatureArmorSlot.BELT);
    expect(host.stealthMode).toBe(false);
  });

  it('stays when another item is', () => {
    const { host, service } = makeHost([]);
    host.stealthMode = true;
    host.equipment.BELT = weapon('stealth', { weaponType: 0, itemType: 0x2c });
    host.equipment.ARMS = weapon('gloves', { weaponType: 0 });
    service.unequipSlot(ModuleCreatureArmorSlot.ARMS);
    expect(host.stealthMode).toBe(true);
  });
});
