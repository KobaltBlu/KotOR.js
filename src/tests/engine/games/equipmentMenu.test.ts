import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { GameKey: 'KOTOR' } }));

import { GameState } from "@engine/runtime/GameState";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { CombatRound } from "@engine/combat/CombatRound";
import { getWeaponFocusBonus, getWeaponSpecializationBonus } from "@engine/combat/weaponTraining";
import { getEquipScreenAttackBonus, getEquipScreenDamageRange } from "@engine/games/equipmentMenu";

function weapon(o: any = {}): any {
  const baseItem = { numDice: o.dice ?? 1, dieToRoll: o.die ?? 8, focFeat: o.focus ?? 37, specFeat: o.spec ?? 51, weaponSize: 3, weaponType: 1 };
  const item: any = {
    baseItemId: o.id ?? 2, baseItem, getBaseItem: () => baseItem, isRangedWeapon: () => !!o.ranged,
    getWeaponWield: () => o.wield ?? WeaponWield.ONE_HANDED_SWORD, getWeaponType: () => 1,
  };
  item.getAttackBonus = () => getWeaponFocusBonus(item.possessor, item);
  return item;
}

function creature(o: any = {}): any {
  const c: any = {
    equipment: { RIGHTHAND: o.right, LEFTHAND: o.left }, effects: [],
    getSTR: () => o.str ?? 10, getDEX: () => o.dex ?? 10, getBaseAttackBonus: () => o.bab ?? 5,
    getHasFeat: (id: number) => (o.feats ?? []).includes(id), isSimpleCreature: () => false, isDebilitated: () => false,
    getAppearance: () => ({ sizecategory: 3 }),
  };
  for(const item of [o.right, o.left]) if(item) item.possessor = c;
  c.combatRound = Object.create(CombatRound.prototype);
  return c;
}

const range = (c: any, w?: any, off = false) => {
  const { min, max } = getEquipScreenDamageRange(c, w, off);
  return [min, max];
};

describe("weapon feats", () => {
  it("test the feats the weapon's row names", () => {
    const repeater = weapon({ id: 23, focus: 33, spec: 47, ranged: true, wield: WeaponWield.BLASTER_HEAVY });
    expect(getWeaponFocusBonus(creature({ feats: [33, 47] }), repeater)).toBe(1);
    expect(getWeaponSpecializationBonus(creature({ feats: [33, 47] }), repeater)).toBe(2);
    expect(getWeaponFocusBonus(creature({ feats: [35, 49] }), repeater)).toBe(0);
    expect(getWeaponSpecializationBonus(creature({ feats: [35, 49] }), repeater)).toBe(0);
  });

  it("treat no feat and feat 0 alike", () => {
    const c = creature({ feats: [0, -1] });
    expect(getWeaponFocusBonus(c, weapon({ focus: 0 }))).toBe(0);
    expect(getWeaponSpecializationBonus(c, weapon({ spec: -1 }))).toBe(0);
  });

  it("add the best superior focus to lightsabers only", () => {
    const c = creature({ feats: [36, 156, 157] });
    expect(getWeaponFocusBonus(c, weapon({ id: 8, focus: 36 }))).toBe(3);
    expect(getWeaponFocusBonus(c, weapon({ id: 93, focus: 36 }))).toBe(1);
  });
});

describe("equipment screen numbers", () => {
  beforeEach(() => { (GameState as any).GameKey = GameEngineType.KOTOR; });

  it("count both hands' penalties, focus and Strength in K1", () => {
    const right = weapon();
    const left = weapon();
    const c = creature({ right, left, str: 16, feats: [3, 37, 51] });
    expect(getEquipScreenAttackBonus(c, right, false)).toBe(5 + 3 + 1 - 6);
    expect(getEquipScreenAttackBonus(c, left, true)).toBe(5 + 3 + 1 - 6);
    expect(range(c, right)).toEqual([6, 13]);
    expect(range(c, left, true)).toEqual([6, 13]);
  });

  it("count Dueling with one weapon", () => {
    const right = weapon();
    expect(getEquipScreenAttackBonus(creature({ right, feats: [113, 114] }), right, false)).toBe(7);
  });

  it("show bare hands", () => {
    const c = creature({ str: 14, feats: [209, 210, 212] });
    expect(range(c)).toEqual([3, 3]);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(range(c)).toEqual([1 + 2 + 2 + 1, 4 + 2 + 8 + 4]);
  });

  it("share Strength out by hand in TSL", () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const right = weapon();
    const left = weapon();
    expect(range(creature({ right, str: 16 }), right)).toEqual([5, 12]);
    expect(range(creature({ right, left, str: 16 }), right)).toEqual([4, 11]);
    expect(range(creature({ right, left, str: 16 }), left, true)).toEqual([2, 9]);
  });

  it("count TSL's Targeting, damage and Precise Shot feats, and no Strength, for blasters", () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const right = weapon({ ranged: true, wield: WeaponWield.BLASTER_PISTOL, focus: 32, spec: 46 });
    const c = creature({ right, str: 18, dex: 14, feats: [126, 127, 128, 153, 240, 241] });
    expect(getEquipScreenAttackBonus(c, right, false)).toBe(5 + 2 + 3);
    expect(range(c, right)).toEqual([5, 12]);
  });

  it("never fall below 1", () => {
    expect(range(creature({ str: 4 }), weapon({ die: 2 }))).toEqual([1, 1]);
  });
});
