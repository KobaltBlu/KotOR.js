/**
 * An enemy that is taken out of the game alive, in the middle of a fight:
 * whoever was fighting it forgets it when the round ends.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const objectMap = new Map<number, any>();
const party: any[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: {
      GetObjectById: (id: number) => objectMap.get(id),
      GetClientObjectById: (id: number) => objectMap.get(id),
    },
    PartyManager: {
      getCurrentPlayer: () => party[0],
      get Player(){ return party[0]; },
      get party(){ return party; },
    },
    ActionFactory: {} as Record<string, unknown>,
    TwoDAManager: { datatables: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
    GameKey: 0,
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
  },
}));

jest.mock('@engine/actions/Action', () => ({
  Action: class {
    parameters: { type: number; value: unknown }[] = [];
    owner: unknown;
    target: unknown;
    groupId = -1;
    isUserAction = false;
    setParameter(i: number, type: number, value: unknown){
      this.parameters[i] = { type, value };
    }
    getParameter<T>(i: number): T {
      const value = this.parameters[i]?.value;
      return (i === 1 ? objectMap.get(value as number) : value) as T;
    }
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: (): undefined => undefined },
}));
jest.mock('@engine/effects', () => ({ EffectDamage: class {} }));
jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));
jest.mock('@engine/combat/CombatProjectile', () => ({ spawnCombatProjectile: jest.fn() }));
jest.mock('@engine/combat/rangedImpactVfx', () => ({ spawnWorldImpactVfx: jest.fn() }));
jest.mock('@engine/combat/duelDebug', () => ({ duelLog: () => {}, duelWho: () => '' }));
jest.mock('@engine/combat/attackRange', () => ({
  desiredAttackRange: () => 2.0,
  maxAttackRange: () => 2.5,
  hasCombatLineOfSight: () => true,
  maxCleaveRange: () => 10,
}));
jest.mock('@engine/combat/attackStance', () => ({
  getAttackRangeMargin: () => 0,
  isFixedAttacker: () => false,
  canUseFeatInHand: () => true,
}));
jest.mock('@engine/combat/combatMessages', () => ({
  CombatMessage: { Engaged: 0 },
  setMemberCombatMessage: jest.fn(),
}));
const mockNearest = jest.fn();
jest.mock('@engine/combat/nearestEnemy', () => ({
  hasTargetBeenDetected: () => true,
  explainNearestEnemyMiss: () => ({}),
  getNearestEnemy: () => mockNearest(),
}));
jest.mock('@engine/combat/newAttackTarget', () => ({}));
jest.mock('@engine/combat/nearestActionPoint', () => ({}));
jest.mock('@engine/combat/forceJumpApproach', () => ({}));
jest.mock('@engine/pathfinding/walkLineClear', () => ({}));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));
jest.mock('@engine/module/creature/aiState', () => ({ canAttackByAIState: () => true }));

import { CombatRound } from '@engine/combat/CombatRound';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { Vector3 } from '@math';

function makeFighter(id: number): any {
  const fighter: any = {
    id,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    position: new Vector3(0, 0, 0),
    combatData: {},
    equipment: {},
    animationState: { index: 0 },
    isDead: () => false,
    getDeadTemp: () => false,
    isHostile: () => true,
    attackCreature: jest.fn(),
    clearCombatMode: jest.fn(),
    setAnimationState: jest.fn(),
    setFacing: jest.fn(),
    onCombatRoundEnd: jest.fn(),
  };
  fighter.combatRound = new CombatRound(fighter);
  objectMap.set(id, fighter);
  return fighter;
}

function vanish(fighter: any){
  fighter.destroyed = true;
  objectMap.delete(fighter.id);
}

describe('an enemy that vanishes in the middle of a fight', () => {
  beforeEach(() => {
    objectMap.clear();
    party.length = 0;
    mockNearest.mockReset();
  });

  function fight(){
    const player = makeFighter(1);
    const enemy = makeFighter(2);
    party.push(player);
    player.combatRound.startCombatRound(enemy, false, false, 0);
    player.combatData.lastAttackTarget = enemy;
    player.combatData.lastAttemptedAttackTarget = enemy;
    player.combatData.lastSpellTarget = enemy;
    player.combatData.lastAttemptedSpellTarget = enemy;
    return { player, enemy };
  }

  it('has the player turn on the next enemy when the round ends', () => {
    const { player, enemy } = fight();
    const other = makeFighter(3);
    mockNearest.mockReturnValue(other);
    vanish(enemy);
    player.combatRound.endCombatRound();
    expect(player.attackCreature).toHaveBeenCalledTimes(1);
    expect(player.attackCreature).toHaveBeenCalledWith(other);
  });

  it('ends the fight when nobody else is left', () => {
    const { player, enemy } = fight();
    vanish(enemy);
    player.combatRound.endCombatRound();
    expect(player.attackCreature).not.toHaveBeenCalled();
    expect(player.clearCombatMode).toHaveBeenCalled();
  });

  it('forgets the enemy before the end of round script runs', () => {
    const { player, enemy } = fight();
    party.length = 0;
    vanish(enemy);
    player.onCombatRoundEnd.mockImplementation(() => {
      expect(player.combatData.lastAttackTarget).toBeUndefined();
      expect(player.combatData.lastAttemptedAttackTarget).toBeUndefined();
    });
    player.combatRound.endCombatRound();
    expect(player.onCombatRoundEnd).toHaveBeenCalled();
    expect(player.combatRound.attackTarget).toBeUndefined();
    expect(player.combatData.lastSpellTarget).toBeUndefined();
    expect(player.combatData.lastAttemptedSpellTarget).toBeUndefined();
  });

  it('keeps an enemy that is still there', () => {
    const { player, enemy } = fight();
    player.combatRound.endCombatRound();
    expect(player.attackCreature).toHaveBeenCalledWith(enemy);
    expect(player.combatData.lastAttemptedAttackTarget).toBe(enemy);
  });
});
