/**
 * Bolts turned back by a Jedi hurt the creature that fired them.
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

import { Vector3 } from "@math";
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { DamageType } from '@core/enums/combat/DamageType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { WeaponType } from '@core/enums/combat/WeaponType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';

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
    combatData: {},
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

const effect = (type: number, ...ints: number[]): any => ({
  type,
  getInt: (i: number) => ints[i] ?? 0,
  setInt: (i: number, v: number) => { ints[i] = v; },
  getSpellId: () => -1,
});

const ENERGY_FLAG = 1 << DamageType.ENERGY;

function setup(opts: { facing?: Vector3; rolls?: number[] } = {}){
  const events: any[] = [];
  (GameState as any).module = {
    timeManager: { getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 0, pauseTime: s * 1000 }) },
    addEvent: (e: any) => events.push(e),
  };
  (GameState as any).GameEventFactory = {
    EventApplyEffect: class {
      effect: any; caller: any; object: any; time = 0;
      setEffect(e: any){ this.effect = e; }
      setCaller(o: any){ this.caller = o; }
      setObject(o: any){ this.object = o; }
      setDay(){}
      setTime(t: number){ this.time = t; }
    },
  };
  const blaster = makeWeapon({
    wield: WeaponWield.BLASTER_RIFLE, ranged: true, damage: 12,
    damageType: DamageType.ENERGY, damageFlags: ENERGY_FLAG,
  });
  const shooter = makeCreature({ right: blaster, position: new Vector3(0, 20, 0), facing: new Vector3(0, -1, 0) });
  const saber = makeWeapon({ baseItemId: 8 });
  const jedi = makeCreature({ right: saber, feats: [CombatFeatType.JEDI_DEFENSE], facing: opts.facing });
  jedi.getArmorClassVersus = () => 10;
  jedi.getTotalClassLevel = () => 8;
  (blaster as any).hasKeen = () => false;
  jedi.addEffect = jest.fn();
  const round = new CombatRound(shooter);
  const rolls = [...(opts.rolls ?? [5, 20])];
  round.rollD20 = () => rolls.shift() ?? 10;
  round.calculateWeaponAttack(shooter, blaster, ModuleCreatureArmorSlot.RIGHTHAND, makeAction(jedi));
  const attack = round.attackList[0];
  attack.reaxnDelay = 400;
  return { round, attack, shooter, jedi, events };
}

describe('returned bolts', () => {
  beforeEach(() => {
    (GameState as any).GameKey = 'KOTOR';
    effectChannels.value = [];
  });

  it('hurt the shooter once they have flown back', () => {
    const { round, attack, shooter, jedi, events } = setup();
    expect(attack.attackResult).toBe(AttackResult.DEFLECTED);
    expect(attack.killingBlow).toBe(false);
    round.signalAttackResult(attack);
    expect(jedi.addEffect).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
    expect(events[0].object).toBe(shooter);
    expect(events[0].time).toBe(400);
    expect(events[0].effect.getInt(DamageType.ENERGY)).toBe(12);
    round.signalAttackResult(attack);
    expect(events).toHaveLength(1);
  });

  it('do nothing when only deflected away', () => {
    const { round, attack, events } = setup({ rolls: [15, 18] });
    expect(attack.attackResult).toBe(AttackResult.PARRIED);
    round.signalAttackResult(attack);
    expect(events).toHaveLength(0);
  });

  it('are not turned back by a Jedi facing away from the shooter', () => {
    const { attack } = setup({ facing: new Vector3(0, -1, 0) });
    expect(attack.attackResult).not.toBe(AttackResult.DEFLECTED);
  });

  it('go through the defender\'s protections, then the shooter\'s resistance, then immunity', () => {
    const { attack, shooter, jedi } = setup();
    jedi.effects = [effect(GameEffectType.EffectDamageResistance, ENERGY_FLAG, 2)];
    shooter.effects = [
      effect(GameEffectType.EffectDamageImmunityIncrease, ENERGY_FLAG, 50),
      effect(GameEffectType.EffectDamageResistance, ENERGY_FLAG, 4),
      effect(GameEffectType.EffectDamageReduction, 5, 6),
    ];
    // 12 - 2 = 10, - 4 = 6, half of that = 3; damage reduction is not used
    expect(attack.createReturnedDamageEffect(shooter, jedi)?.getInt(DamageType.ENERGY)).toBe(3);
  });

  it('carry no damage back from a plot character', () => {
    const { attack, shooter, jedi } = setup();
    jedi.plot = true;
    expect(attack.createReturnedDamageEffect(shooter, jedi)).toBeUndefined();
  });
});
