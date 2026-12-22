/**
 * An engaged slave's swing holds its master's round, so the master's round
 * can't run out and restart the slave before the slave's hit lands.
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

jest.mock('@engine/effects/effect-bonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/combat-projectile', () => ({
  getProjectileImpactPosition: () => ({ x: 0, y: 0, z: 0, clone: () => ({ x: 0, y: 0, z: 0 }) }),
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visual-los', () => ({
  hasVisualLos: () => true,
}));

jest.mock('@engine/combat/ranged-impact-vfx', () => ({
  signalRangedImpactVfx: jest.fn(),
  spawnWorldImpactVfx: jest.fn(),
}));

jest.mock('@engine/combat/attack-summary-feedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duel-debug', () => ({
  duelLog: () => {},
  duelWho: () => '',
}));

jest.mock('@engine/combat/combat-round-pause', () => ({
  shouldEndRoundOnPauseExpiry: () => false,
  shouldSnapCombatReady: () => false,
}));

jest.mock('@engine/combat/queue-attack-actions', () => ({
  queueAttackActions: jest.fn(() => false),
}));

jest.mock('@engine/combat/damage-mitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: (n: number) => n,
  scaleDamageChannels: (c: unknown) => c,
}));


import { CombatRound } from '@engine/combat/CombatRound';
import { GameObjectType } from '@core/enums/module/GameObjectType';

import { pauseDuelMasterForSlaveSwing } from '@engine/combat/combat-dueling';

function makeCreature(id: number){
  const combatData = {
    lastAttackTarget: undefined as any,
    lastAttemptedAttackTarget: undefined as any,
    lastCombatFeatUsed: undefined as any,
    lastForcePowerUsed: undefined as any,
    lastAttackAction: undefined as any,
    lastAttackResult: undefined as any,
  };
  const creature: any = {
    id,
    objectType: GameObjectType.Creature,
    combatData,
    combatRound: undefined as CombatRound | undefined,
    actionQueue: { actionTypeExists: () => false, add: jest.fn() },
    isDead: () => false,
    isSimpleCreature: () => true,
    onCombatRoundEnd: jest.fn(),
    bodyFuel: false,
    equipment: { RIGHTHAND: undefined, LEFTHAND: undefined },
  };
  creature.combatRound = new CombatRound(creature);
  objectMap.set(id, creature);
  return creature;
}

function engage(master: any, slave: any){
  master.combatRound.startCombatRound(slave, true, true, 0);
  slave.combatRound.startCombatRound(master, true, false, 0);
  slave.combatRound.pauseRound(master, 1500, true);
}

describe('engaged slave swing', () => {
  beforeEach(() => {
    objectMap.clear();
  });

  it('pauses the master round for the swing, paused by the slave', () => {
    const master = makeCreature(7101);
    const slave = makeCreature(7102);
    engage(master, slave);
    pauseDuelMasterForSlaveSwing(slave, master, 1500);
    expect(master.combatRound.roundPaused).toBe(true);
    expect(master.combatRound.roundPausedBy).toBe(slave);
    expect(master.combatRound.infinitePause).toBe(false);
    expect(master.combatRound.pauseTimer).toBe(1500);
  });

  it('keeps a spent master round alive until the slave swing finishes', () => {
    const master = makeCreature(7111);
    const slave = makeCreature(7112);
    engage(master, slave);
    // The master's own swing and the slave's hit reaction have used up its round.
    master.combatRound.roundLength = 0;
    master.combatRound.timer = 0;
    pauseDuelMasterForSlaveSwing(slave, master, 1500);
    master.combatRound.update(1.0);
    expect(master.combatRound.roundStarted).toBe(true);
    expect(master.combatRound.pauseTimer).toBe(500);
  });

  it('does nothing without a master creature', () => {
    const slave = makeCreature(7121);
    expect(() => pauseDuelMasterForSlaveSwing(slave, undefined as any, 1500)).not.toThrow();
  });
});
