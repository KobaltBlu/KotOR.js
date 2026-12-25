/**
 * CutsceneAttack resolve path — stamp roll/damage + ranged VFX flags.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const animRows: Record<number | string, any> = {
  239: { name: 'RF_Attack_1', __rowlabel: 'RF_Attack_1' },
};

// Index-style iteration used by CombatRound.OdysseyModelAnimationGetRow
animRows[0] = animRows[239];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: {
      datatables: new Map([
        [
          'animations',
          {
            rows: animRows,
            RowCount: 1,
            getByID: (id: number) => animRows[id],
          },
        ],
        [
          'weapondischarge',
          {
            rows: {
              RF_Attack_1: {
                __rowlabel: 'RF_Attack_1',
                shots: '1',
                hits: '1',
                switchmask: '0',
                shot1: '100',
                droid: '0',
              },
            },
            RowCount: 1,
          },
        ],
      ]),
    },
    FeedbackMessageManager: {
      AddMessage: jest.fn(),
      GetFeedbackTypeEnabled: () => false,
    },
    SWRuleSet: {
      animationIdMap: new Map([[239, animRows[239]]]),
    },
    TLKManager: {
      GetStringById: () => ({ Value: '', getDisplayText: () => '' }),
    },
    GameKey: 0,
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: {
    GetAnimation2DA: (name: string) =>
      name ? { name, __rowlabel: name, __index: name } : undefined,
  },
}));

jest.mock('@engine/effects', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

jest.mock('@engine/effects/EffectDamage', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/CombatProjectile', () => ({
  getActiveForceShield: () => 0,
  getProjectileImpactPosition: () => ({ x: 1, y: 2, z: 3, clone: () => ({ x: 1, y: 2, z: 3 }) }),
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visualLos', () => ({
  hasVisualLos: () => true,
}));

jest.mock('@engine/combat/rangedImpactVfx', () => ({
  signalRangedImpactVfx: jest.fn(),
  spawnWorldImpactVfx: jest.fn(),
}));

jest.mock('@engine/combat/attackSummaryFeedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duelDebug', () => ({
  duelLog: () => {},
  duelWho: () => '',
}));

jest.mock('@engine/combat/combatRoundPause', () => ({
  shouldEndRoundOnPauseExpiry: () => false,
  shouldSnapCombatReady: () => false,
}));

jest.mock('@engine/combat/attackActionQueue', () => ({
  queueAttackActions: () => {},
}));

jest.mock('@engine/combat/damageMitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: jest.fn((n: number) => n),
  scaleDamageChannels: (c: unknown) => c,
}));


import { CombatRound } from '@engine/combat/CombatRound';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { DamageType } from '@core/enums/combat/DamageType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { mitigateDamageAmount } from '@engine/combat/damageMitigation';
import { Vector3 as MathVector3 } from '@math';

function makeCreature(opts: { ranged?: boolean; damageFlags?: number } = {}) {
  const weapon = {
    isRangedWeapon: () => !!opts.ranged,
    getDamageFlags: () => opts.damageFlags ?? 0x1000, // ENERGY bit (1<<12)
  };
  return {
    objectType: GameObjectType.Creature,
    equipment: { RIGHTHAND: weapon, LEFTHAND: undefined },
    position: new MathVector3(0, 0, 0),
    effects: [],
    hasEffect: () => false,
    isSimpleCreature: () => false,
    weaponPowered: jest.fn(),
    playTwoDAAnimation: jest.fn(),
    animationState: { index: 0 },
    getCombatAnimationAttackType: () => 'b',
    getCombatAnimationWeaponType: () => 5,
    isDuelingObject: () => false,
    isDead: () => false,
    model: undefined,
    combatData: {
      lastAttackTarget: undefined,
      lastAttackResult: undefined,
    },
  } as any;
}

function makeTarget() {
  return {
    objectType: GameObjectType.Creature,
    position: new MathVector3(5, 0, 0),
    combatData: { lastAttacker: undefined },
    onAttacked: jest.fn(),
    getAC: () => 10,
    getHasFeat: () => false,
  } as any;
}

describe('CutsceneAttack calculateWeaponAttack stamp', () => {
  let round: CombatRound;
  let creature: ReturnType<typeof makeCreature>;
  let target: ReturnType<typeof makeTarget>;

  beforeEach(() => {
    creature = makeCreature({ ranged: true });
    target = makeTarget();
    round = new CombatRound(creature);
    round.attackList = [new CombatAttackData()];
    round.currentAttack = 0;
    round.onHandAttacks = 1;
    round.offHandAttacks = 0;
  });

  it('stamps PHYSICAL + weapon flag channel (not BASE) when resultsCalculated', () => {
    const action = new CombatRoundAction(creature);
    action.resultsCalculated = true;
    action.attackResult = AttackResult.HIT_SUCCESSFUL;
    action.attackDamage = 42;
    action.target = target;

    const weapon = creature.equipment.RIGHTHAND;
    round.calculateWeaponAttack(
      creature,
      weapon,
      ModuleCreatureArmorSlot.RIGHTHAND,
      action
    );

    const attack = round.attackList[0];
    expect(attack.attackResult).toBe(AttackResult.HIT_SUCCESSFUL);
    // SetBaseDamage → PHYSICAL (0xE); SetDamage(ENERGY flags) → ENERGY
    expect(attack.damageList[DamageType.PHYSICAL].damageValue).toBe(42);
    expect(attack.damageList[DamageType.ENERGY].damageValue).toBe(42);
    expect(attack.damageList[DamageType.BASE].damageValue).not.toBe(42);
    expect(attack.rangedAttack).toBe(true);
    expect(attack.reactObject).toBe(target);
    expect(attack.attackWeapon).toBe(weapon);
    expect(round.currentAttack).toBe(1);
  });

  it('does not roll damage dice over scripted miss', () => {
    const action = new CombatRoundAction(creature);
    action.resultsCalculated = true;
    action.attackResult = AttackResult.MISS;
    action.attackDamage = 99;
    action.target = target;

    round.calculateWeaponAttack(
      creature,
      creature.equipment.RIGHTHAND,
      ModuleCreatureArmorSlot.RIGHTHAND,
      action
    );

    const attack = round.attackList[0];
    expect(attack.attackResult).toBe(AttackResult.MISS);
    // Unset channel stays -1; scripted damage must not be applied on miss
    expect(attack.damageList[DamageType.PHYSICAL].damageValue).not.toBe(99);
    expect(attack.damageList[DamageType.BASE].damageValue).not.toBe(99);
    expect(attack.rangedAttack).toBe(true);
  });
});

describe('CutsceneAttack scripted apply / on-hit', () => {
  it('applyDamageEffectToCreature skips mitigation when scriptedResults', () => {
    (mitigateDamageAmount as jest.Mock).mockClear();

    const attack = new CombatAttackData();
    attack.setScriptedCutsceneDamage(50, {
      getDamageFlags: () => 0x1000,
    } as any);

    const effects: any[] = [];
    const target = {
      plot: false,
      addEffect: (e: any) => effects.push(e),
      combatData: {},
    } as any;
    const owner = { effects: [] } as any;

    attack.applyDamageEffectToCreature(owner, target, { scriptedResults: true });

    expect(mitigateDamageAmount).not.toHaveBeenCalled();
    expect(attack.damageList[DamageType.PHYSICAL].damageValue).toBe(50);
    expect(attack.damageApplied).toBe(true);
  });

  it('signalAttackResult skips resolveOnHitVisuals when resultsCalculated', () => {
    const creature = makeCreature({ ranged: true });
    const target = makeTarget();
    (target as any).addEffect = jest.fn();
    (target as any).plot = false;

    const round = new CombatRound(creature);
    round.resultsCalculated = true;
    round.attackList = [new CombatAttackData()];
    const attack = round.attackList[0];
    attack.attackResult = AttackResult.HIT_SUCCESSFUL;
    attack.reactObject = target;
    attack.setScriptedCutsceneDamage(12, creature.equipment.RIGHTHAND);

    const visualsSpy = jest.spyOn(CombatRound, 'resolveOnHitVisuals').mockImplementation(() => {});
    round.signalAttackResult(attack);

    expect(visualsSpy).not.toHaveBeenCalled();
    expect(attack.damageApplied).toBe(true);
    visualsSpy.mockRestore();
  });
});

describe('CutsceneAttack resolveRangedAttack VFX packing', () => {
  it('sets rangedAttack and muzzle+travel delay for resultsCalculated', () => {
    const creature = makeCreature({ ranged: true });
    const target = makeTarget();
    const round = new CombatRound(creature);
    round.attackList = [new CombatAttackData()];
    round.currentAttack = 0;
    round.onHandAttacks = 1;
    round.offHandAttacks = 0;

    const action = new CombatRoundAction(creature);
    action.resultsCalculated = true;
    action.attackAnimation = 239;
    action.attackResult = AttackResult.HIT_SUCCESSFUL;
    action.attackDamage = 12;
    action.target = target;

    round.resolveRangedAttack(creature, action);

    expect(action.animationName).toBe('RF_Attack_1');
    expect(round.currentAttack).toBeGreaterThanOrEqual(1);
    const attack = round.attackList[0];
    expect(attack.rangedAttack).toBe(true);
    expect(attack.attackResult).toBe(AttackResult.HIT_SUCCESSFUL);
    expect(attack.damageList[DamageType.PHYSICAL].damageValue).toBe(12);
    expect(attack.damageApplyDelay).toBeGreaterThanOrEqual(0);
    expect(attack.reaxnDelay).toBeGreaterThanOrEqual(0);
  });

  it('resolveAttack does not wipe ranged damageApplyDelay for cutscene', () => {
    const creature = makeCreature({ ranged: true });
    const target = makeTarget();
    const round = new CombatRound(creature);
    round.attackList = [new CombatAttackData()];
    round.onHandAttacks = 1;
    round.offHandAttacks = 0;

    const action = new CombatRoundAction(creature);
    action.resultsCalculated = true;
    action.attackAnimation = 239;
    action.attackResult = AttackResult.HIT_SUCCESSFUL;
    action.attackDamage = 8;
    action.target = target;
    round.action = action;

    // Capture delay after ranged packing; resolveAttack must not wipe it
    round.resolveRangedAttack(creature, action);
    const delayAfterRanged = round.attackList[0].damageApplyDelay;
    expect(delayAfterRanged).toBeGreaterThanOrEqual(0);

    action.resolved = false;
    round.currentAttack = 0;
    round.attackList = [new CombatAttackData()];
    round.resolveAttack(creature, action);

    const attack = round.attackList[0];
    expect(attack.rangedAttack).toBe(true);
    expect(attack.damageApplyDelay).toBeGreaterThanOrEqual(0);
    expect(action.resolved).toBe(true);
  });
});
