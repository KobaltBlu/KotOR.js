/**
 * Mid-combat save/load resume helpers.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const objectMap = new Map<number, any>();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: (): undefined => undefined,
    },
    GameObjectManager: {
      GetObjectById: (id: number) => objectMap.get(id),
    },
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
    GameKey: 0,
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: {
    GetAnimation2DA: (): undefined => undefined,
  },
}));

jest.mock('@engine/effects', () => ({
  EffectDamage: class {},
}));

jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: () => ({ x: 0, y: 0, z: 0, clone: () => ({ x: 0, y: 0, z: 0 }) }),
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
  queueAttackActions: jest.fn(() => false),
}));

jest.mock('@engine/combat/damageMitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: (n: number) => n,
  scaleDamageChannels: (c: unknown) => c,
}));


import { GameEffect } from '@engine/effects/GameEffect';
import {
  lookupCombatObjectById,
  normalizeCombatObjectId,
} from '@engine/combat/combatObjectId';
import { CombatRound } from '@engine/combat/CombatRound';
import { GameState } from '@engine/runtime/GameState';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { queueAttackActions } from '@engine/combat/attackActionQueue';

function makeCreature(id: number){
  const combatData = {
    lastAttackTarget: undefined as any,
    lastAttemptedAttackTarget: undefined as any,
  };
  const creature: any = {
    id,
    objectType: GameObjectType.Creature,
    combatData,
    combatRound: undefined as CombatRound | undefined,
    actionQueue: { actionTypeExists: () => false, add: jest.fn() },
    isDead: () => false,
    onCombatRoundEnd: jest.fn(),
    bodyFuel: false,
  };
  creature.combatRound = new CombatRound(creature);
  objectMap.set(id, creature);
  return creature;
}

describe('combatObjectId', () => {
  beforeEach(() => {
    objectMap.clear();
  });

  it('normalizes INVALID/0 to 0', () => {
    expect(normalizeCombatObjectId(0)).toBe(0);
    expect(normalizeCombatObjectId(GameObjectConstant.OBJECT_INVALID)).toBe(0);
    expect(normalizeCombatObjectId(42)).toBe(42);
  });

  it('looks up registered objects', () => {
    const a = makeCreature(1001);
    expect(lookupCombatObjectById(1001)).toBe(a);
    expect(lookupCombatObjectById(GameObjectConstant.OBJECT_INVALID)).toBeUndefined();
  });
});

describe('GameEffect deferred CreatorId / ObjectList', () => {
  beforeEach(() => {
    objectMap.clear();
  });

  it('resolves creator and object list after late registration', () => {
    const effect = new GameEffect();
    effect.setCreator(2001);
    effect.setObjectList([2002, 2003] as any);

    expect(effect.creator).toBe(2001);
    expect(effect.getObject(0)).toBe(2002);

    const creator = makeCreature(2001);
    const target = makeCreature(2002);
    makeCreature(2003);

    effect.resolveObjectReferences();
    expect(effect.creator).toBe(creator);
    expect(effect.getObject(0)).toBe(target);
  });

  it('initialize resolves object refs once', () => {
    makeCreature(3001);
    const effect = new GameEffect();
    effect.setCreator(3001);
    effect.initialize();
    expect(effect.creator?.id).toBe(3001);
    expect(effect.initialized).toBe(true);
  });
});

describe('CombatRound mid-load duel / schedule recovery', () => {
  beforeEach(() => {
    objectMap.clear();
    (queueAttackActions as jest.Mock).mockClear();
  });

  it('wires bidirectional duelPartner after reconstruct', () => {
    const master = makeCreature(4001);
    const slave = makeCreature(4002);
    const masterRound = master.combatRound as CombatRound;
    const slaveRound = slave.combatRound as CombatRound;

    masterRound.roundStarted = true;
    masterRound.engaged = true;
    masterRound.master = true;
    masterRound.duelPartner = undefined;
    masterRound.dodgeTarget = slave;

    slaveRound.roundStarted = true;
    slaveRound.engaged = true;
    slaveRound.master = false;
    slaveRound.masterID = master;
    slaveRound.duelPartner = undefined;

    masterRound.resolveObjectReferences();
    slaveRound.resolveObjectReferences();

    expect(masterRound.duelPartner).toBe(slave);
    expect(slaveRound.duelPartner).toBe(master);
    expect(slaveRound.masterID).toBe(master);
  });

  it('retargets via queueAttackActions when attack sched targets are missing', () => {
    const owner = makeCreature(5001);
    const foe = makeCreature(5002);
    const round = owner.combatRound as CombatRound;
    round.roundStarted = true;
    round.dodgeTarget = foe;

    const bad = new CombatRoundAction(owner);
    bad.actionType = CombatActionType.ATTACK;
    bad.target = undefined as any;
    round.scheduledActionList = [bad];

    round.recoverEmptyOrInvalidScheduleAfterLoad();

    expect(queueAttackActions).toHaveBeenCalled();
    expect(owner.combatData.lastAttackTarget).toBe(foe);
  });

  it('saves what still waits, the feat of a swing, and no duel partner', () => {
    const owner = makeCreature(5101);
    const foe = makeCreature(5102);
    const action = (type: CombatActionType) => Object.assign(new CombatRoundAction(owner), { actionType: type, target: foe });
    for(const game of ['KOTOR', 'TSL']){
      (GameState as any).GameKey = game;
      const round = new CombatRound(owner);
      Object.assign(round, { roundStarted: true, engaged: true, master: true, duelPartner: foe });
      round.action = action(CombatActionType.ATTACK_USE_FEAT);
      round.scheduledActionList = [action(CombatActionType.ATTACK)];
      round.attackList[0].attackType = 28;
      const saved = round.toStruct();
      expect(saved.hasField('DuelPartner')).toBe(false);
      expect(saved.getFieldByLabel('SchedActionList').getChildStructs()).toHaveLength(1);

      const loaded = new CombatRound(owner);
      loaded.fromStruct(saved);
      expect(loaded.attackList[0].attackType).toBe(28);
      expect(loaded.scheduledActionList.map((a) => a.actionType)).toEqual([CombatActionType.ATTACK]);
    }
    (GameState as any).GameKey = 0;
  });

  it('does not swing again in a loaded round that already had its swing', () => {
    const owner = makeCreature(5201);
    const foe = makeCreature(5202);
    const round = owner.combatRound as CombatRound;
    Object.assign(round, { roundStarted: true, dodgeTarget: foe, currentAttack: 1, scheduledActionList: [] });
    round.recoverEmptyOrInvalidScheduleAfterLoad();
    expect(queueAttackActions).not.toHaveBeenCalled();
    expect(round.roundStarted).toBe(true);
    expect(round.attackTarget).toBe(foe);
  });

  it('ends round when schedule empty and no fallback target', () => {
    const owner = makeCreature(6001);
    const round = owner.combatRound as CombatRound;
    round.roundStarted = true;
    round.scheduledActionList = [];
    round.dodgeTarget = undefined;
    round.newAttackTarget = undefined;
    round.duelPartner = undefined;

    round.recoverEmptyOrInvalidScheduleAfterLoad();

    expect(round.roundStarted).toBe(false);
  });
  it('does not make a creature its own target when the save names it as the dodge target', () => {
    const owner = makeCreature(7001);
    const round = owner.combatRound as CombatRound;
    round.roundStarted = true;
    round.scheduledActionList = [];
    round.dodgeTargetObjectId = 7001;
    round.masterIDObjectId = 7001;

    round.resolveObjectReferences();
    round.recoverEmptyOrInvalidScheduleAfterLoad();

    expect(owner.combatData.lastAttackTarget).toBeUndefined();
    expect(owner.combatData.lastAttemptedAttackTarget).toBeUndefined();
    expect(round.attackTarget).not.toBe(owner);
    expect(round.roundStarted).toBe(false);
  });

  it('skips a dead saved target and ends the round', () => {
    const owner = makeCreature(7101);
    const corpse = makeCreature(7102);
    corpse.isDead = () => true;
    const round = owner.combatRound as CombatRound;
    round.roundStarted = true;
    round.scheduledActionList = [];
    round.dodgeTarget = corpse;

    round.recoverEmptyOrInvalidScheduleAfterLoad();

    expect(owner.combatData.lastAttackTarget).toBeUndefined();
    expect(round.roundStarted).toBe(false);
  });

});
