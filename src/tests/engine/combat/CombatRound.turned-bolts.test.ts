/**
 * Bolts that miss can still be parried by a Jedi or turned aside by an energy shield.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    SWRuleSet: { animationIdMap: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '', getDisplayText: () => '' }) },
    PartyManager: { party: [] as any[], getCurrentPlayer: (): any => undefined, AddCombatMessage: () => {} },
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
  getProjectileImpactPosition: (target: any): any => target.position,
  getActiveForceShield: (creature: any): number => creature.shield ?? 0,
  isShieldStoppedAmmunition: (weapon: any): boolean => !!weapon?.shieldHit,
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

jest.mock('@engine/combat/attackSummaryFeedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duelDebug', () => ({ duelLog: () => {}, duelWho: () => '' }));

jest.mock('@engine/combat/attackActionQueue', () => ({ queueAttackActions: () => {} }));

import { Vector3 } from "@math";
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { DamageType } from '@core/enums/combat/DamageType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { WeaponType } from '@core/enums/combat/WeaponType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';
import { CreatureStance } from '@engine/enums/engine/CreatureStance';
import { spawnCombatProjectile } from '@engine/combat/CombatProjectile';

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

const FACING_AWAY = new Vector3(0, -1, 0);

function makeShooter(shieldHit = true): any {
  const blaster = makeWeapon({ wield: WeaponWield.BLASTER_RIFLE, ranged: true, damageType: DamageType.ENERGY });
  blaster.shieldHit = shieldHit;
  blaster.hasKeen = () => false;
  return makeCreature({ right: blaster, position: new Vector3(0, 20, 0), facing: FACING_AWAY });
}

function makeDefender(opts: { jedi?: boolean, saber?: boolean, shield?: number, facing?: Vector3, debilitated?: boolean } = {}): any {
  const defender = makeCreature({
    right: opts.saber ? makeWeapon({ baseItemId: 8 }) : undefined,
    feats: opts.jedi ? [CombatFeatType.JEDI_DEFENSE] : [],
    facing: opts.facing,
    debilitated: opts.debilitated,
  });
  defender.shield = opts.shield ?? 0;
  defender.getArmorClassVersus = () => 30;
  defender.getTotalClassLevel = () => 8;
  defender.getHasSpell = () => false;
  return defender;
}

/** One shot that misses the defender's Defense and loses the opposed roll. */
function missedShot(shooter: any, defender: any): CombatAttackData {
  const round = new CombatRound(shooter);
  const rolls = [15, 2];
  round.rollD20 = () => rolls.shift() ?? 10;
  round.calculateWeaponAttack(shooter, shooter.equipment.RIGHTHAND, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(defender));
  return round.attackList[0];
}

describe('bolts that miss', () => {
  beforeEach(() => {
    (GameState as any).GameKey = 'KOTOR';
    (spawnCombatProjectile as jest.Mock).mockClear();
  });

  it('fly past somebody who can neither parry nor has a shield', () => {
    expect(missedShot(makeShooter(), makeDefender()).attackResult).toBe(AttackResult.MISS);
  });

  it('are parried by a Jedi facing the shooter', () => {
    expect(missedShot(makeShooter(), makeDefender({ jedi: true, saber: true })).attackResult).toBe(AttackResult.PARRIED);
    expect(missedShot(makeShooter(), makeDefender({ jedi: true, saber: true, facing: FACING_AWAY })).attackResult).toBe(AttackResult.MISS);
  });

  it('are not parried by a Jedi who is held', () => {
    const round = new CombatRound(makeShooter());
    const held = makeDefender({ jedi: true, saber: true, debilitated: true });
    expect(round.turnMissedBolt(makeShooter(), held, undefined)).toBeUndefined();
  });

  it('are turned aside by an energy shield, unless the ammunition ignores shields', () => {
    expect(missedShot(makeShooter(), makeDefender({ shield: 3 })).attackResult).toBe(AttackResult.REFLECTED);
    expect(missedShot(makeShooter(false), makeDefender({ shield: 3 })).attackResult).toBe(AttackResult.MISS);
  });

  it('in K1 pass the shield of a trained Jedi without a lightsaber; in TSL they do not', () => {
    const jedi = makeDefender({ jedi: true, shield: 3 });
    expect(missedShot(makeShooter(), jedi).attackResult).toBe(AttackResult.MISS);
    (GameState as any).GameKey = 'TSL';
    expect(missedShot(makeShooter(), jedi).attackResult).toBe(AttackResult.REFLECTED);
  });

  it('fly on from the defender to the place the attack ends at', () => {
    const shooter = makeShooter();
    const attack = new CombatAttackData();
    attack.rangedAttack = true;
    attack.reactObject = makeDefender({ jedi: true, saber: true });
    attack.attackResult = AttackResult.PARRIED;
    new CombatRound(shooter).launchBolt(attack);
    const end = new Vector3(attack.rangedTargetX, attack.rangedTargetY, attack.rangedTargetZ);
    expect(end.y).toBeGreaterThan(19);
    expect(attack.deflectedTravelMs).toBe(CombatRound.getProjectileTravelDelayMs(attack.reactObject!.position, end));
    expect(spawnCombatProjectile).toHaveBeenCalledWith(shooter, attack);
  });
});

describe('which bolt an attack fires', () => {
  it.each([
    [CombatFeatType.POWER_BLAST, 1],
    [CombatFeatType.IMPROVED_POWER_BLAST, 1],
    [CombatFeatType.MASTER_POWER_BLAST, 1],
    [CombatFeatType.RAPID_SHOT, 0],
    [CombatFeatType.SNIPER_SHOT, 0],
  ])('feat %s uses variant %s', (id, variant) => {
    expect(CombatRound.getProjectileVariant({ feat: { id } } as any)).toBe(variant);
  });

  it('is the ordinary one without a feat', () => {
    expect(CombatRound.getProjectileVariant(makeAction(undefined))).toBe(0);
  });
});

describe('who can turn a bolt', () => {
  beforeEach(() => { (GameState as any).GameKey = 'TSL'; });
  const BLASTER = 0x1000, ION = 0x800;
  const shot = (flags: number) => {
    const shooter = makeShooter();
    shooter.equipment.RIGHTHAND = makeWeapon({ ranged: true, damageFlags: flags });
    return shooter;
  };
  const parries = (defender: any, flags = BLASTER) => {
    const shooter = shot(flags);
    return new CombatRound(shooter).isProjectileParryable(shooter, defender, true, undefined, undefined, shooter.equipment.RIGHTHAND);
  };
  const jedi = (state = 0) => {
    const defender = makeDefender({ jedi: true, saber: true, debilitated: state !== 0 });
    defender.getDebilitatedState = () => state;
    return defender;
  };

  it('Jedi Defense stops only blaster fire in TSL, anything in K1', () => {
    expect(parries(jedi())).toBe(true);
    expect(parries(jedi(), ION)).toBe(false);
    (GameState as any).GameKey = 'KOTOR';
    expect(parries(jedi(), ION)).toBe(true);
  });

  it('a confused Jedi still can in TSL, not in K1; a stunned one never', () => {
    expect(parries(jedi(1))).toBe(true);
    expect(parries(jedi(4))).toBe(false);
    (GameState as any).GameKey = 'KOTOR';
    expect(parries(jedi(1))).toBe(false);
  });

  it('a meditating Jedi can\'t', () => {
    const meditating = jedi();
    meditating.stance = CreatureStance.MEDITATIVE;
    expect(parries(meditating)).toBe(false);
  });

  it('a Jedi whose lightsaber is in the air can only with Force Redirection', () => {
    const thrower = jedi();
    thrower.hasEffect = () => true;
    expect(parries(thrower)).toBe(false);
    thrower.getHasSpell = (id: number) => id === 163;
    expect(parries(thrower)).toBe(true);
  });

  it('is rolled without the defender\'s Dexterity', () => {
    (GameState as any).GameKey = 'KOTOR';
    const shooter = shot(BLASTER);
    const nimble = jedi();
    nimble.getDEX = () => 30;
    const attack = new CombatAttackData();
    attack.rangedAttack = true;
    attack.attackWeapon = shooter.equipment.RIGHTHAND;
    const round = new CombatRound(shooter);
    round.rollD20 = () => 10;
    // 10 + 0 for the defender against 15 for the shot.
    expect(round.resolveDefensiveEffects(shooter, nimble, attack, makeAction(nimble), 15, true)).toBe(false);
  });
});
