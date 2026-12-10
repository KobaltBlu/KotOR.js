/**
 * A pause set between rounds (equip / unequip dispatched with no round
 * running) must still run down, or the creature stays stuck in combat.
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

describe('CombatRound pause outside a started round', () => {
  beforeEach(() => {
    objectMap.clear();
  });

  it('runs the pause down and clears it without starting a round', () => {
    const c = makeCreature(9101);
    const round = c.combatRound as CombatRound;
    round.pauseRound(c, 1500);
    expect(round.roundStarted).toBe(false);
    expect(round.roundPaused).toBe(true);

    round.update(1.0);
    expect(round.roundPaused).toBe(true);
    expect(round.pauseTimer).toBe(500);

    round.update(1.0);
    expect(round.roundPaused).toBe(false);
    expect(round.pauseTimer).toBe(0);
    expect(round.roundStarted).toBe(false);
    expect(c.onCombatRoundEnd).not.toHaveBeenCalled();
  });

  it('does not advance the round timer when no round is running', () => {
    const c = makeCreature(9102);
    const round = c.combatRound as CombatRound;
    round.update(5.0);
    expect(round.timer).toBe(0);
    expect(c.onCombatRoundEnd).not.toHaveBeenCalled();
  });

  it('still ends a started round once its timer reaches the round length', () => {
    const c = makeCreature(9103);
    const t = makeCreature(9104);
    const round = c.combatRound as CombatRound;
    round.startCombatRound(t, false, false, 0);
    round.update(CombatRound.ROUND_LENGTH / 1000);
    expect(round.roundStarted).toBe(false);
    expect(c.onCombatRoundEnd).toHaveBeenCalled();
  });
});
