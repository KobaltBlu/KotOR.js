/**
 * @jest-environment node
 *
 * How long a round lasts, who it goes on to attack and what the swings are made with.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    SWRuleSet: { animationIdMap: new Map() },
    PartyManager: { party: [] as unknown[], getCurrentPlayer: jest.fn() },
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
    GameKey: 'KOTOR',
  },
}));
jest.mock('@engine/odyssey', () => ({ OdysseyModelAnimation: { GetAnimation2DA: (): undefined => undefined } }));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));
jest.mock('@engine/combat/CombatProjectile', () => ({ spawnCombatProjectile: jest.fn() }));
jest.mock('@engine/combat/attackActionQueue', () => ({ queueAttackActions: jest.fn() }));

import { CombatRound } from '@engine/combat/CombatRound';
import type { Item } from '@engine/module/Item';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { queueAttackActions } from '@engine/combat/attackActionQueue';
import { ActionType } from '@core/enums/actions/ActionType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { createAttackLog } from '@engine/combat/combatLog';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { DamageType } from '@core/enums/combat/DamageType';
import { LightsaberForm } from '@core/enums/combat/LightsaberForm';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as unknown as { GameKey: GameEngineType };

function makeFighter(over: Record<string, unknown> = {}): any {
  return {
    objectType: GameObjectType.Creature,
    equipment: {},
    effects: [],
    combatData: {},
    actionQueue: [] as unknown[],
    isDead: () => false,
    isDebilitated: () => false,
    isSimpleCreature: () => false,
    getCurrentForm: () => 0,
    getAppearance: (): undefined => undefined,
    getSTR: () => 10,
    onCombatRoundEnd: jest.fn(),
    ...over,
  };
}

function startedRound(owner = makeFighter()): CombatRound {
  const round = new CombatRound(owner);
  round.attackList = Array.from({ length: 5 }, () => new CombatAttackData());
  round.roundStarted = true;
  round.master = true;
  round.roundLength = 3000;
  return round;
}

beforeEach(() => {
  state.GameKey = GameEngineType.KOTOR;
  jest.clearAllMocks();
});

describe('length of a round', () => {
  /** Milliseconds from the start of an action to the end of the round. */
  function playAction(length: number, timer = 0, stretch = false): number {
    const round = startedRound();
    round.attackTarget = makeFighter();
    round.timer = timer;
    round.pauseRound(round.owner, length);
    round.decrementRoundLength(length, stretch);
    let ms = 0;
    while(round.roundStarted && ms < 20000){ round.update(0.01); ms += 10; }
    return ms;
  }

  it('is still three seconds when the action fits in it', () => {
    expect(playAction(1500)).toBeGreaterThanOrEqual(3000);
    expect(playAction(1500)).toBeLessThanOrEqual(3020);
  });

  it('ends with an action that is longer than the round', () => {
    for(const length of [3500, 4500, 6000]){
      expect(playAction(length)).toBeGreaterThanOrEqual(length);
      expect(playAction(length)).toBeLessThanOrEqual(length + 20);
      expect(playAction(length, 1200)).toBeLessThanOrEqual(length + 20);
    }
    expect(playAction(4500, 1200, true)).toBeLessThanOrEqual(4520);
  });

  it('does not run on when a second action finds nothing left', () => {
    const round = startedRound();
    round.decrementRoundLength(4500);
    expect(round.roundLength).toBe(0);
    round.decrementRoundLength(4500);
    round.update(0.01);
    expect(round.roundStarted).toBe(false);
  });

  it('waits for a power that is still being cast', () => {
    const owner = makeFighter({ actionQueue: [{ type: ActionType.ActionCastSpell }] });
    const round = startedRound(owner);
    round.spellCastRound = true;
    round.timer = 2999;
    round.update(0.5);
    expect(round.roundStarted).toBe(true);
    owner.actionQueue.length = 0;
    round.update(0.01);
    expect(round.roundStarted).toBe(false);
  });
});

describe('what the player does after a round', () => {
  it('goes on attacking after an ordinary round, but not after a scripted one', () => {
    const owner = makeFighter();
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(owner);
    startedRound(owner).endCombatRound();
    expect(queueAttackActions).toHaveBeenCalledTimes(1);
    const scripted = startedRound(owner);
    scripted.resultsCalculated = true;
    scripted.endCombatRound();
    expect(queueAttackActions).toHaveBeenCalledTimes(1);
  });
});

describe('a change of target', () => {
  it('moves plain attacks only', () => {
    const round = startedRound();
    const [first, second] = [makeFighter(), makeFighter()];
    const queue = (actionType: CombatActionType, retargettable?: number) => {
      const action = new CombatRoundAction(round.owner);
      action.actionType = actionType;
      action.target = first;
      if(retargettable !== undefined){ action.retargettable = retargettable; }
      round.scheduledActionList.push(action);
      return action;
    };
    const plain = queue(CombatActionType.ATTACK);
    const feat = queue(CombatActionType.ATTACK_USE_FEAT);
    const move = queue(CombatActionType.ATTACK_CUTSCENE_MOVE);
    const fixed = queue(CombatActionType.ATTACK, 0);
    expect(round.setAttackTarget(second)).toBe(true);
    expect(plain.target).toBe(second);
    for(const kept of [feat, move, fixed]){ expect(kept.target).toBe(first); }
    expect(plain.toStruct().getFieldByLabel('Retargettable').getValue()).toBe(1);
  });
});

describe('Juyo', () => {
  const saber = { isLightsaber: () => true };
  const attacks = (form: number, weapon: unknown, feat = 0) =>
    startedRound(makeFighter({ equipment: { RIGHTHAND: weapon }, getCurrentForm: () => form })).calculateOnHandAttacks(feat);

  it('gives one more attack with a lightsaber in TSL', () => {
    state.GameKey = GameEngineType.TSL;
    expect(attacks(LightsaberForm.JUYO, saber)).toBe(2);
    expect(attacks(LightsaberForm.JUYO, saber, CombatFeatType.FLURRY)).toBe(3);
    expect(attacks(LightsaberForm.SHIEN, saber)).toBe(1);
    expect(attacks(LightsaberForm.JUYO, { isLightsaber: () => false })).toBe(1);
  });
});

describe('gloves', () => {
  const punch = (gloves?: unknown) => {
    const owner = makeFighter();
    owner.combatRound = startedRound(owner);
    const attack = new CombatAttackData();
    attack.gloves = gloves as Item;
    attack.calculateDamage(owner);
    return attack;
  };

  it('give a punch their own type of damage', () => {
    expect(punch().damageList[DamageType.BLUDGEONING].damageValue).toBeGreaterThan(0);
    const gloved = punch({ getDamageFlags: () => 8, properties: [] });
    expect(gloved.damageList[DamageType.UNIVERSAL].damageValue).toBeGreaterThan(0);
    expect(gloved.damageList[DamageType.BLUDGEONING].damageValue).toBeLessThanOrEqual(0);
  });

  it('count their dice once when judging whether a punch could ever hurt the target', () => {
    const ineffective = (absorbs: number) => {
      const owner = makeFighter({ isPartyMember: () => false, isPC: true });
      const round = startedRound(owner);
      owner.combatRound = round;
      const resistance = {
        type: GameEffectType.EffectDamageResistance, getInt: (i: number) => [8, absorbs, 0][i] ?? 0, getSpellId: () => -1,
      };
      const attack = round.attackList[0];
      attack.gloves = { getDamageFlags: () => 8, properties: [] } as unknown as Item;
      attack.log = createAttackLog();
      attack.attackResult = AttackResult.HIT_SUCCESSFUL;
      attack.reactObject = makeFighter({ effects: [resistance], getHP: () => 20, getHasFeat: () => false });
      attack.calculateDamage(owner);
      (round as any).mitigateAttack(owner, attack);
      return round.weaponSucks;
    };
    // A bare fist does 1 at most.
    expect(ineffective(1)).toBe(true);
    expect(ineffective(0)).toBe(false);
  });
});
