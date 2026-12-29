/**
 * To-hit, damage and sneak-attack rules in CombatRound / CombatAttackData.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    SWRuleSet: { animationIdMap: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '', getDisplayText: () => '' }) },
    PartyManager: { party: [] as any[], getCurrentPlayer: (): any => undefined },
    GameKey: 'KOTOR',
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: (): any => undefined },
}));

jest.mock('@engine/effects/EffectDamage', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

const effectChannels: { value: number[] } = { value: [] };
jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: () => effectChannels.value,
}));

jest.mock('@engine/combat/difficultySettings', () => ({
  getWeaponMaxDice: () => 0,
  weightWeaponDiceRoll: (roll: number) => roll,
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: (): any => undefined,
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

jest.mock('@engine/combat/attackSummaryFeedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duelDebug', () => ({ duelLog: () => {}, duelWho: () => '' }));

jest.mock('@engine/combat/attackActionQueue', () => ({ queueAttackActions: () => {} }));

jest.mock('@engine/combat/damageMitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: jest.fn((_t: unknown, n: number) => n),
  scaleDamageChannels: (c: unknown) => c,
  sumDamageChannels: () => 0,
}));

import { Vector3 } from "@math";
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { DamageType } from '@core/enums/combat/DamageType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { WeaponType } from '@core/enums/combat/WeaponType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { SSFType } from '@core/enums/resource/SSFType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameState } from '@engine/runtime/GameState';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { mitigateDamageAmount } from '@engine/combat/damageMitigation';

type WeaponOpts = {
  wield?: WeaponWield;
  ranged?: boolean;
  baseItemId?: number;
  size?: number;
  damage?: number;
  damageType?: number;
  damageFlags?: number;
};

function makeWeapon(opts: WeaponOpts = {}): any {
  return {
    baseItemId: opts.baseItemId ?? 1,
    baseItem: { criticalThreat: 1, criticalHitMultiplier: 2, weaponSize: opts.size ?? 2 },
    isRangedWeapon: () => !!opts.ranged,
    isLightsaber: () => [8, 9, 10].includes(opts.baseItemId ?? 1),
    getAttackBonus: () => 0,
    getWeaponWield: () => opts.wield ?? WeaponWield.ONE_HANDED_SWORD,
    getWeaponType: () => WeaponType.SLASHING,
    getBaseItem: () => ({ weaponSize: opts.size ?? 2 }),
    getBaseDamage: () => opts.damage ?? 5,
    getBaseDamageType: () => opts.damageType ?? DamageType.SLASHING,
    hasDamageBonus: () => false,
    getDamageFlags: () => opts.damageFlags ?? 4,
  };
}

function makeCreature(opts: {
  str?: number;
  dex?: number;
  feats?: number[];
  right?: any;
  left?: any;
  size?: number;
  position?: Vector3;
  facing?: Vector3;
  seen?: boolean;
  debilitated?: boolean;
} = {}): any {
  const feats = new Set(opts.feats || []);
  return {
    objectType: GameObjectType.Creature,
    equipment: { RIGHTHAND: opts.right, LEFTHAND: opts.left },
    position: opts.position ?? new Vector3(0, 0, 0),
    effects: [],
    combatMode: 0,
    hasEffect: () => false,
    isSimpleCreature: () => false,
    isDebilitated: () => !!opts.debilitated,
    getDeadTemp: () => false,
    hasSeenObject: () => opts.seen ?? true,
    getFacingVector: () => opts.facing ?? new Vector3(0, 1, 0),
    getSTR: () => opts.str ?? 10,
    getDEX: () => opts.dex ?? 10,
    getBaseAttackBonus: () => 0,
    getHasFeat: (id: number) => feats.has(id),
    getCurrentForm: () => 0,
    getAppearance: () => ({ sizecategory: opts.size ?? 3 }),
    getHP: () => 100,
  };
}

function makeAction(target: any): any {
  return { target, feat: undefined };
}

describe('combat retail rules', () => {
  beforeEach(() => {
    (GameState as any).GameKey = 'KOTOR';
    effectChannels.value = [];
  });

  it('gives an off-hand attack by the weapons held, whatever the body', () => {
    const droid = makeCreature({ right: makeWeapon(), left: makeWeapon() });
    droid.isSimpleCreature = () => true;
    expect(new CombatRound(droid).calculateOffHandAttacks(droid)).toBe(1);
  });

  describe('bare hands', () => {
    const versusShooter = (feats: number[] = []) => {
      const brawler = makeCreature();
      const target = makeCreature({ right: makeWeapon({ ranged: true }), feats });
      return new CombatRound(brawler).getAttackModifierVersus(brawler, undefined, ModuleCreatureArmorSlot.RIGHTHAND, { target } as any);
    };

    it('hit someone holding a gun more easily', () => {
      expect(versusShooter()).toBe(10);
      GameState.GameKey = 'TSL' as any;
      try{
        expect(versusShooter()).toBe(6);
        expect(versusShooter([CombatFeatType.CLOSE_COMBAT, CombatFeatType.IMPROVED_CLOSE_COMBAT])).toBe(2);
      }finally{
        GameState.GameKey = 'KOTOR' as any;
      }
    });

    it('threaten wider with Critical Strike', () => {
      const brawler = makeCreature();
      const round = new CombatRound(brawler);
      const feat = (id: number) => ({ id }) as any;
      expect(round.getCriticalThreatRoll(undefined, undefined, brawler)).toBe(20);
      expect(round.getCriticalThreatRoll(undefined, feat(CombatFeatType.CRITICAL_STRIKE), brawler)).toBe(19);
      expect(round.getCriticalThreatRoll(undefined, feat(CombatFeatType.MASTER_CRITICAL_STRIKE), brawler)).toBe(17);
      expect(round.isCriticalThreat(17, undefined, feat(CombatFeatType.MASTER_CRITICAL_STRIKE), brawler)).toBe(true);
    });

    it('take the range of the gloves worn, which have none', () => {
      const brawler = makeCreature();
      const round = new CombatRound(brawler);
      const strike = { id: CombatFeatType.MASTER_CRITICAL_STRIKE } as any;
      brawler.equipment.ARMS = { baseItem: { criticalThreat: 0 }, hasKeen: () => false };
      expect(round.isCriticalThreat(20, undefined, strike, brawler)).toBe(false);
      brawler.equipment.ARMS = { baseItem: { criticalThreat: 2 }, hasKeen: () => true };
      expect(round.getCriticalThreatRoll(undefined, undefined, brawler)).toBe(17);
    });
  });

  describe('to-hit modifiers', () => {
    it('applies dueling with a blaster pistol but not a stun baton', () => {
      const target = makeCreature({ position: new Vector3(20, 0, 0) });
      const pistol = makeWeapon({ wield: WeaponWield.BLASTER_PISTOL, ranged: true });
      const shooter = makeCreature({ right: pistol, feats: [CombatFeatType.ADVANCED_DUELING] });
      const round = new CombatRound(shooter);
      expect(round.getAttackModifierVersus(shooter, pistol, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target))).toBe(2);

      const baton = makeWeapon({ wield: WeaponWield.STUN_BATON });
      const fighter = makeCreature({ right: baton, feats: [CombatFeatType.ADVANCED_DUELING] });
      expect(round.getAttackModifierVersus(fighter, baton, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target))).toBe(0);
    });

    it('gives K1 ranged attacks +10 within 5m', () => {
      const rifle = makeWeapon({ wield: WeaponWield.BLASTER_RIFLE, ranged: true });
      const shooter = makeCreature({ right: rifle });
      const round = new CombatRound(shooter);
      const near = makeCreature({ position: new Vector3(4, 3, 0) });
      const far = makeCreature({ position: new Vector3(4, 3.1, 0) });
      expect(round.getAttackModifierVersus(shooter, rifle, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(near))).toBe(10);
      expect(round.getAttackModifierVersus(shooter, rifle, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(far))).toBe(0);
    });

    it('lets K1 lightsabers use DEX without a finesse feat', () => {
      const saber = makeWeapon({ baseItemId: 8 });
      const jedi = makeCreature({ right: saber, str: 10, dex: 16 });
      const round = new CombatRound(jedi);
      expect(round.getAttackAbilityModifier(jedi, saber)).toBe(3);

      (GameState as any).GameKey = 'TSL';
      expect(round.getAttackAbilityModifier(jedi, saber)).toBe(0);
    });

    it('lets the TSL melee finesse feat cover lightsabers but not bare hands', () => {
      (GameState as any).GameKey = 'TSL';
      const saber = makeWeapon({ baseItemId: 8 });
      const jedi = makeCreature({ right: saber, dex: 16, feats: [CombatFeatType.FINESSE_MELEE_WEAPONS] });
      const round = new CombatRound(jedi);
      expect(round.getAttackAbilityModifier(jedi, saber)).toBe(3);
      expect(round.getAttackAbilityModifier(jedi, undefined)).toBe(0);
    });

    it('takes a Dexterity bonus from a helpless shooter in both games, but not a penalty', () => {
      const pistol = makeWeapon({ wield: WeaponWield.BLASTER_PISTOL, ranged: true });
      for(const game of ['KOTOR', 'TSL']){
        (GameState as any).GameKey = game;
        const stunned = makeCreature({ right: pistol, dex: 16, debilitated: true });
        const clumsy = makeCreature({ right: pistol, dex: 6, debilitated: true });
        const round = new CombatRound(stunned);
        expect(round.getAttackAbilityModifier(stunned, pistol)).toBe(0);
        expect(round.getAttackAbilityModifier(clumsy, pistol)).toBe(-2);
      }
    });

    it('treats a double weapon as the off-hand item for two-weapon penalties', () => {
      const staff = makeWeapon({ wield: WeaponWield.TWO_HANDED_SWORD, size: 3 });
      const fighter = makeCreature({ right: staff, feats: [CombatFeatType.TWO_WEAPON_FIGHTING] });
      const round = new CombatRound(fighter);
      expect(round.calculateTwoWeaponModifier(fighter, false)).toBe(-4);
      expect(round.calculateTwoWeaponModifier(fighter, true)).toBe(-6);
    });

    it('uses -6 on the main hand for a non-light off-hand weapon', () => {
      const main = makeWeapon({ size: 2 });
      const off = makeWeapon({ size: 3 });
      const fighter = makeCreature({ right: main, left: off, feats: [CombatFeatType.TWO_WEAPON_ADVANCED] });
      const round = new CombatRound(fighter);
      expect(round.calculateTwoWeaponModifier(fighter, false)).toBe(-4);
      expect(round.calculateTwoWeaponModifier(fighter, true)).toBe(-4);
    });
  });

  describe('damage', () => {
    it('lets a negative STR modifier lower melee damage, floored at 1', () => {
      const sword = makeWeapon({ damage: 5 });
      const weak = makeCreature({ right: sword, str: 6 });
      const attack = new CombatAttackData();
      attack.attackWeapon = sword;
      attack.calculateDamage(weak, false);
      expect(attack.getTotalDamage()).toBe(3);

      const feeble = makeCreature({ right: sword, str: 1 });
      const attack2 = new CombatAttackData();
      attack2.attackWeapon = makeWeapon({ damage: 2 });
      attack2.calculateDamage(feeble, false);
      expect(attack2.getTotalDamage()).toBe(1);
    });

    it('subtracts negative effect damage', () => {
      const sword = makeWeapon({ damage: 6 });
      const creature = makeCreature({ right: sword });
      const channels = new Array(16).fill(0);
      channels[DamageType.SLASHING] = -2;
      effectChannels.value = channels;
      const attack = new CombatAttackData();
      attack.attackWeapon = sword;
      attack.calculateDamage(creature, false);
      expect(attack.getTotalDamage()).toBe(4);
    });

    it('rolls 1 unarmed damage for medium creatures and 1d2 for small ones', () => {
      const medium = makeCreature({ size: 3 });
      expect(CombatAttackData.getUnarmedDamageDie(medium)).toBe(1);
      const small = makeCreature({ size: 2 });
      expect(CombatAttackData.getUnarmedDamageDie(small)).toBe(2);

      const attack = new CombatAttackData();
      attack.calculateDamage(medium, false);
      expect(attack.getTotalDamage()).toBe(1);
    });

    it('rolls the gun of a turret or beast, and the claws only when it attacks with them', () => {
      const roll = (attackType: number) => {
        const weapon = { ...makeWeapon({ damage: 5, ranged: true }), getMonsterDamage: () => 9, getMonsterMaxDamage: () => 12 };
        const turret = makeCreature({ right: weapon });
        turret.isSimpleCreature = () => true;
        const attack = new CombatAttackData();
        attack.attackWeapon = weapon;
        attack.weaponAttackType = attackType;
        attack.calculateDamage(turret, false);
        return attack.getTotalDamage();
      };
      expect([1, 2].map(roll)).toEqual([5, 5]);
      expect([3, 4, 5].map(roll)).toEqual([9, 9, 9]);
    });

    it('takes the most a hit can do from the claws only when it attacks with them', () => {
      const attack = new CombatAttackData();
      attack.attackWeapon = { ...makeWeapon({ damage: 5 }), getMonsterMaxDamage: () => 12 } as any;
      attack.weaponAttackType = 3;
      expect(attack.getWeaponMaxDamage(makeCreature())).toBe(12);
      attack.attackWeapon = undefined;
      expect(attack.getWeaponMaxDamage(makeCreature())).toBe(1);
    });

    it('adds a power attack to a hit from a beast or turret', () => {
      const weapon = makeWeapon({ damage: 5 });
      const beast = makeCreature({ right: weapon });
      beast.isSimpleCreature = () => true;
      const attack = new CombatAttackData();
      attack.attackWeapon = weapon;
      attack.calculateDamage(beast, false, { getDamageBonus: () => 5 } as any);
      expect(attack.getTotalDamage()).toBe(10);
    });

    it('rolls a d4 for bare hands in TSL', () => {
      (GameState as any).GameKey = 'TSL';
      expect(CombatAttackData.getUnarmedDamageDie(makeCreature({ size: 2 }))).toBe(4);
      expect(CombatAttackData.getUnarmedDamageDie(makeCreature())).toBe(4);
      const totals = new Set<number>();
      for(let i = 0; i < 200; i++){
        const attack = new CombatAttackData();
        attack.calculateDamage(makeCreature(), false);
        totals.add(attack.getTotalDamage());
      }
      expect([...totals].sort()).toEqual([1, 2, 3, 4]);
    });

    it('adds a power attack and a sneak attack to a bare-handed hit', () => {
      const brawler = makeCreature({ feats: [CombatFeatType.SNEAK_ATTACK_1D6] });
      const powered = new CombatAttackData();
      powered.calculateDamage(brawler, false, { getDamageBonus: () => 5 } as any);
      expect(powered.getTotalDamage()).toBe(6);
      const sneaky = new CombatAttackData();
      sneaky.sneakAttack = true;
      sneaky.calculateDamage(brawler, false);
      expect(sneaky.getTotalDamage()).toBeGreaterThan(1);
    });

    it('mitigates using the weapon damage flags', () => {
      const sword = makeWeapon({ damage: 5, damageFlags: 4 });
      const owner = makeCreature({ right: sword });
      const target = makeCreature();
      (target as any).addEffect = jest.fn();
      const attack = new CombatAttackData();
      attack.attackWeapon = sword;
      attack.calculateDamage(owner, false);
      (mitigateDamageAmount as jest.Mock).mockClear();
      attack.applyDamageEffectToCreature(owner, target);
      expect((mitigateDamageAmount as jest.Mock).mock.calls[0][2]).toBe(4);
    });
  });

  describe('sneak attack', () => {
    function sneaker(){
      return makeCreature({ feats: [CombatFeatType.SNEAK_ATTACK_2D6], position: new Vector3(0, 1, 0) });
    }

    it('sneak attacks a target that has not seen the attacker, even from the front', () => {
      const attacker = sneaker();
      const target = makeCreature({ seen: false, facing: new Vector3(0, 1, 0) });
      const round = new CombatRound(attacker);
      const attack = new CombatAttackData();
      expect(round.resolveSneakAttack(attacker, target, attack)).toBe(true);
      expect(attack.sneakAttack).toBe(true);
    });

    it('does not sneak attack a target that sees the attacker and faces it', () => {
      const attacker = sneaker();
      const target = makeCreature({ seen: true, facing: new Vector3(0, 1, 0) });
      const round = new CombatRound(attacker);
      expect(round.resolveSneakAttack(attacker, target, new CombatAttackData())).toBe(false);
    });

    it('respects immunity on the unseen path', () => {
      const attacker = sneaker();
      const target = makeCreature({ seen: false });
      const round = new CombatRound(attacker);
      jest.spyOn(round, 'hasEffectImmunity').mockReturnValue(true);
      expect(round.resolveSneakAttack(attacker, target, new CombatAttackData())).toBe(false);
    });
  });

  it('immunity from a worn item counts against everyone', () => {
    const races = GameState.SWRuleSet?.racialTypeCount ?? 0;
    const worn = [1, races];
    const target: any = { effects: [{ type: GameEffectType.EffectImmunity, getInt: (i: number) => worn[i] }] };
    const round = new CombatRound(makeCreature());
    const enemy: any = { race: 6, getGoodEvil: () => 10 };
    expect(round.hasEffectImmunity(target, 1)).toBe(true);
    expect(round.hasEffectImmunity(target, 1, enemy)).toBe(true);
    expect(round.hasEffectImmunity(target, 2, enemy)).toBe(false);
  });

  describe('coup de grace', () => {
    const victim = (level: number, debilitated = true) => ({ ...makeCreature({ debilitated }), getTotalClassLevel: () => level });
    const round = () => new CombatRound(makeCreature());

    it('needs a helpless creature below level 5 and a melee attack', () => {
      expect(round().shouldCoupDeGrace(victim(4), false)).toBe(true);
      expect(round().shouldCoupDeGrace(victim(5), false)).toBe(false);
      expect(round().shouldCoupDeGrace(victim(4, false), false)).toBe(false);
      expect(round().shouldCoupDeGrace(victim(4), true)).toBe(false);
    });

    it('spares party members', () => {
      const companion = victim(4);
      (GameState.PartyManager as any).party = [companion];
      expect(round().shouldCoupDeGrace(companion, false)).toBe(false);
      (GameState.PartyManager as any).party = [];
    });

    it('never happens in TSL', () => {
      (GameState as any).GameKey = 'TSL';
      expect(round().shouldCoupDeGrace(victim(1), false)).toBe(false);
    });

    it('hits whatever the roll and kills', () => {
      class EffectDeath {
        ints: number[] = [];
        creator: any;
        setDurationType(){}
        setCreator(c: any){ this.creator = c; }
        setInt(i: number, v: number){ this.ints[i] = v; }
      }
      (GameState as any).GameEffectFactory = { EffectDeath };
      const sword = { ...makeWeapon({ damage: 5 }), hasKeen: () => false, properties: [] as any[] };
      const fighter = makeCreature({ right: sword });
      const combat = new CombatRound(fighter);
      jest.spyOn(combat, 'queueOnHitEffects').mockImplementation(() => {});
      combat.rollD20 = () => 1;
      const target = { ...victim(2), getArmorClassVersus: () => 50 };
      combat.calculateWeaponAttack(fighter, sword, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target));
      const attack = combat.attackList[0];
      expect(attack.attackResult).toBe(AttackResult.AUTOMATIC_HIT);
      expect(attack.pendingOnHitEffects).toHaveLength(1);
      expect(attack.pendingOnHitEffects[0]).toMatchObject({ creator: fighter, ints: [0, 1] });
    });
  });

  describe('what the log is told', () => {
    const swing = (opts: { roll: number; weapon?: any; defense?: number; plot?: boolean; fighter?: any }) => {
      const sword = opts.weapon ?? { ...makeWeapon({ damage: 5 }), hasKeen: () => false, properties: [] as any[] };
      const fighter = opts.fighter ?? makeCreature({ right: sword, str: 14 });
      const target = {
        ...makeCreature({ position: new Vector3(1, 0, 0) }),
        plot: !!opts.plot,
        getTotalClassLevel: () => 6,
        getArmorClassVersus: (_attacker: any, _touch: boolean, _damage: number, parts: any[]) => {
          parts.push([1, 5]);
          return opts.defense ?? 15;
        },
      };
      const combat = new CombatRound(fighter);
      fighter.combatRound = combat;
      jest.spyOn(combat, 'queueOnHitEffects').mockImplementation(() => {});
      combat.rollD20 = () => opts.roll;
      combat.calculateWeaponAttack(fighter, sword, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target));
      return { combat, attack: combat.attackList[0] };
    };

    it('the pieces of the attack roll add up to its modifier', () => {
      const pistol = makeWeapon({ wield: WeaponWield.BLASTER_PISTOL, ranged: true });
      const shooter = makeCreature({ right: pistol, dex: 16, feats: [CombatFeatType.DUELING] });
      const target = makeCreature({ position: new Vector3(3, 0, 0) });
      const parts: any[] = [];
      const total = new CombatRound(shooter).getAttackModifierVersus(
        shooter, pistol, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target), false, parts
      );
      expect(total).toBe(14);
      expect(parts.filter((part) => part[part.length - 1]).map((part) => part[part.length - 1])).toEqual([1, 10, 3]);
    });

    it('keeps the roll, the defense and the damage by source', () => {
      const { log } = swing({ roll: 14 }).attack;
      expect(log).toMatchObject({ roll: 14, modifier: 2, natural1: false, natural20: false, defenseParts: [[1, 5]] });
      expect(log?.damage).toMatchObject({ strength: 2, bonus: 0, critMultiplier: 0 });
      expect(log?.damage.channels[DamageType.SLASHING]).toBe(5);
    });

    it('has the attacker call out a critical hit, but not on a plot target', () => {
      const shouts = (opts: { roll: number; defense?: number; plot?: boolean }) => {
        const fighter = { ...makeCreature({ right: { ...makeWeapon(), hasKeen: () => false, properties: [] as any[] } }), playSoundSet: jest.fn() };
        swing({ ...opts, weapon: fighter.equipment.RIGHTHAND, fighter });
        return fighter.playSoundSet.mock.calls;
      };
      expect(shouts({ roll: 20 })).toEqual([[SSFType.CRITICAL_HIT]]);
      expect(shouts({ roll: 20, plot: true })).toEqual([]);
      expect(shouts({ roll: 19 })).toEqual([]);
    });

    it('marks a natural 1, a natural 20 and its confirmed critical', () => {
      expect(swing({ roll: 1, defense: 0 }).attack.log?.natural1).toBe(true);
      const { log } = swing({ roll: 20 }).attack;
      expect(log?.natural20).toBe(true);
      expect(log?.threat).toEqual({ required: 20, total: 22, confirmed: true });
      expect(log?.damage.critMultiplier).toBe(2);
    });

    it('is told once, when a swing lands or a shot leaves the muzzle', () => {
      const landed = swing({ roll: 14 });
      expect(landed.attack.log).toBeDefined();
      landed.attack.applyDamageEffectToCreature = jest.fn() as any;
      (landed.combat.owner as any).combatData ??= {};
      landed.combat.signalAttackResult(landed.attack);
      expect(landed.attack.log).toBeUndefined();

      const shot = swing({ roll: 14 });
      shot.combat.launchBolt(shot.attack);
      expect(shot.attack.log).toBeUndefined();
    });

    it('takes the protections off once, when the attack is rolled', () => {
      const mitigate = jest.requireMock<any>('@engine/combat/damageMitigation').mitigateDamageAmount as jest.Mock;
      mitigate.mockClear();
      const { attack, combat } = swing({ roll: 14 });
      expect(mitigate).toHaveBeenCalledTimes(1);
      (attack.reactObject as any).addEffect = jest.fn();
      attack.applyDamageEffectToCreature(combat.owner as any, attack.reactObject as any);
      expect(mitigate).toHaveBeenCalledTimes(1);
    });

    it('a target that cannot be hurt takes nothing, of the weapon\'s kind only', () => {
      const { attack } = swing({ roll: 14, plot: true });
      const kinds = attack.damageList.map((entry, i) => entry.damageValue >= 0 ? [i, entry.damageValue] : undefined);
      expect(kinds.filter(Boolean)).toEqual([[DamageType.SLASHING, 0], [DamageType.BASE, 0]]);
      expect(attack.getTotalDamage()).toBe(0);
    });

    it('remembers that the weapon cannot hurt the target', () => {
      expect(swing({ roll: 14 }).combat.weaponSucks).toBe(false);
      expect(swing({ roll: 14, plot: true }).combat.weaponSucks).toBe(true);
    });
  });

  it('counts TSL Superior Weapon Focus once', () => {
    (GameState as any).GameKey = 'TSL';
    // The weapon itself answers with the focus bonuses of its holder.
    const saber = { ...makeWeapon({ baseItemId: 8 }), getAttackBonus: () => 4 };
    const jedi = makeCreature({ right: saber, feats: [CombatFeatType.SUPER_WEAPON_FOCUS_LIGHTSABER_III] });
    const target = makeCreature({ position: new Vector3(1, 0, 0) });
    expect(new CombatRound(jedi).getAttackModifierVersus(
      jedi, saber as any, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(target)
    )).toBe(4);
  });
});

describe('a weapon with the No Damage property', () => {
  it('adds nothing of its own to a hit', () => {
    const roll = (properties: any[]) => {
      const attack = new CombatAttackData();
      attack.attackWeapon = { ...makeWeapon({ damage: 5 }), properties };
      attack.reactObject = makeCreature();
      attack.calculateDamage(makeCreature({ right: attack.attackWeapon }));
      return attack.damageList[DamageType.SLASHING].damageValue;
    };
    expect(roll([])).toBe(5);
    // -1: no damage of that kind at all
    expect(roll([{ isUseable: () => true, is: (p: number) => p === ModuleItemProperty.DamageNone }])).toBe(-1);
  });
});
