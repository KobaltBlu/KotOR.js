/**
 * Creature heartbeats, the scripts that drive frightened and confused
 * creatures, and orders to creatures that can't be commanded.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockGameState: any = {
  GameKey: 'KOTOR',
  SWRuleSet: { racialTypeCount: 0 },
  GameEffectFactory: {},
};

jest.mock('@engine/runtime/GameState', () => ({ GameState: mockGameState }));
jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: unknown) => !!o && (o as { __creature?: boolean }).__creature === true,
}));
jest.mock('@engine/effects/hasteSlow', () => ({ hasImmunityType: () => false }));
jest.mock('@engine/pathfinding/forcePushLoco', () => ({
  isForcePushRecovering: () => false,
  stampForcePushAttackSummary: () => {},
}));

import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { ActionCombat } from '@engine/actions/ActionCombat';
import { GameEffect } from '@engine/effects/GameEffect';
import { EffectSetAIState } from '@engine/effects/EffectSetAIState';
import { EffectSetState } from '@engine/effects/EffectSetState';
import { EffectSetStateInternal } from '@engine/effects/EffectSetStateInternal';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';
import {
  resetHeartbeatTimer,
  rollHeartbeatInterval,
  updateCreatureHeartbeat,
} from '@engine/module/creature/creatureHeartbeat';
import { refusesOrder } from '@engine/nwscript/uncommandableOrders';

class StubEffect extends GameEffect {}

const { CONFUSED, FRIGHTENED, CUT_SCENE_STUNNED, FORCEPUSH, DROID_CONFUSED } = GameEffectSetStateType;

let log: string[] = [];

function makeCreature(){
  const c: any = {
    __creature: true,
    dead: false,
    commandable: true,
    _aiHeartbeatElapsedMs: 0,
    heartbeatIntervalMs: 3000,
    heartbeatDue: false,
    effects: [] as GameEffect[],
    actionQueue: [],
    combatRound: { clearActions(){} },
    clearAllActions: jest.fn(() => { log.push(`clear while ${c.commandable ? 'free' : 'held'}`); }),
    setAnimationState(){},
    getHasFeat: () => false,
    clearVisibleList(){},
    isDead: () => c.dead,
    getCommadable: () => c.commandable, setActivity: () => {},
    setCommadable: (value: number) => { c.commandable = !!value; },
    triggerHeartbeat: () => { log.push(`heartbeat while ${c.commandable ? 'free' : 'held'}`); },
    scripts: {
      [ScriptHook.CreatureOnEndRound]: { run: () => { log.push(`end round while ${c.commandable ? 'free' : 'held'}`); } },
      [ScriptHook.CreatureOnUserDefined]: { run: () => { log.push('user defined'); } },
    },
    addEffect(e: GameEffect, durationType?: number, duration?: number){
      if(durationType != null) e.setDurationType(durationType);
      if(duration != null) e.setDuration(duration);
      e.setAttachedObject(c);
      e.onApply();
      if(e.applied) c.effects.push(e);
    },
    removeEffect(e: GameEffect){
      const i = c.effects.indexOf(e);
      if(i < 0) return;
      c.effects.splice(i, 1);
      e.onRemove();
    },
  };
  return c;
}

function applySetState(c: any, state: number){
  const e = new EffectSetState();
  e.setInt(0, state);
  c.addEffect(e, GameEffectDurationType.TEMPORARY, 6);
  return e;
}

beforeEach(() => {
  log = [];
  mockGameState.GameKey = GameEngineType.KOTOR;
  mockGameState.GameEffectFactory = {
    EffectSetAIState,
    EffectSetStateInternal,
    EffectVisualEffect: StubEffect,
    EffectSavingThrowDecrease: StubEffect,
  };
  const rows = [1, 2, 3].reduce((all, row) => ({ ...all, [row]: { scriptname: `state_script_${row}` } }), { 0: { scriptname: '****' } });
  mockGameState.TwoDAManager = { datatables: new Map([['statescripts', { rows }]]) };
  mockGameState.NWScript = {
    Load: (name: string) => ({
      run: (creature: any) => {
        log.push(`${name} while ${creature.commandable ? 'free' : 'held'}`);
        creature.setCommadable(1);
      },
    }),
  };
});

describe('creature heartbeat timing', () => {
  it('waits 3 to 4.2 seconds', () => {
    expect(rollHeartbeatInterval(() => 0)).toBe(3000);
    expect(rollHeartbeatInterval(() => 0.99999)).toBe(4199);
  });

  it('runs when the wait is over and picks a new wait', () => {
    const c = makeCreature();
    resetHeartbeatTimer(c);
    c.heartbeatIntervalMs = 3500;
    updateCreatureHeartbeat(c, 3.4, true);
    expect(log).toEqual([]);
    updateCreatureHeartbeat(c, 0.2, true);
    expect(log).toEqual(['heartbeat while free']);
    expect(c._aiHeartbeatElapsedMs).toBe(0);
    updateCreatureHeartbeat(c, 2.9, true);
    expect(log).toHaveLength(1);
  });

  it('runs at once when due, but not before the creature is ready', () => {
    const c = makeCreature();
    c.heartbeatDue = true;
    updateCreatureHeartbeat(c, 0.01, false);
    expect(log).toEqual([]);
    updateCreatureHeartbeat(c, 0.01, true);
    expect(log).toHaveLength(1);
    updateCreatureHeartbeat(c, 0.01, true);
    expect(log).toHaveLength(1);
  });

  it('skips the dead', () => {
    const c = makeCreature();
    c.dead = true;
    updateCreatureHeartbeat(c, 5, true);
    expect(log).toEqual([]);
  });
});

describe('state scripts', () => {
  it('makes the heartbeat due at once when a state begins', () => {
    const c = makeCreature();
    applySetState(c, FRIGHTENED);
    expect(c.heartbeatDue).toBe(true);
  });

  it.each([
    [GameEngineType.KOTOR, CONFUSED, 3, 'held'],
    [GameEngineType.KOTOR, FRIGHTENED, 2, 'held'],
    [GameEngineType.TSL, CONFUSED, 3, 'held'],
    [GameEngineType.TSL, DROID_CONFUSED, 3, 'held'],
    [GameEngineType.TSL, FRIGHTENED, 2, 'held'],
  ])('%s state %i runs row %i after the heartbeat and holds the creature again', (game, state, row, before) => {
    mockGameState.GameKey = game;
    const c = makeCreature();
    applySetState(c, state);
    log = [];
    updateCreatureHeartbeat(c, 0.01, true);
    expect(log).toEqual([`heartbeat while ${before}`, `state_script_${row} while held`]);
    expect(c.commandable).toBe(false);
  });

  it('TSL holds a confused creature before its own heartbeat even if something freed it; K1 does not', () => {
    for(const [game, before] of [[GameEngineType.KOTOR, 'free'], [GameEngineType.TSL, 'held']] as const){
      mockGameState.GameKey = game;
      const c = makeCreature();
      applySetState(c, CONFUSED);
      c.setCommadable(1);
      log = [];
      updateCreatureHeartbeat(c, 0.01, true);
      expect(log[0]).toBe(`heartbeat while ${before}`);
    }
  });

  it('runs no state script for a stunned creature', () => {
    const c = makeCreature();
    applySetState(c, CUT_SCENE_STUNNED);
    log = [];
    updateCreatureHeartbeat(c, 0.01, true);
    expect(log).toEqual(['heartbeat while held']);
  });
});

describe('a state holds the creature', () => {
  it('drops its orders, then takes none until the state ends', () => {
    const c = makeCreature();
    const state = applySetState(c, CUT_SCENE_STUNNED);
    expect(log).toEqual(['clear while free']);
    expect(c.commandable).toBe(false);
    log = [];
    c.removeEffect(state);
    expect(c.commandable).toBe(true);
    expect(log).toEqual(['end round while free']);
  });

  it('stays held while another state remains', () => {
    const c = makeCreature();
    applySetState(c, FRIGHTENED);
    const stun = applySetState(c, CUT_SCENE_STUNNED);
    c.removeEffect(stun);
    expect(c.commandable).toBe(false);
  });

  it('runs no end-of-round script when fear ends', () => {
    const c = makeCreature();
    const fear = applySetState(c, FRIGHTENED);
    log = [];
    c.removeEffect(fear);
    expect(log).toEqual([]);
  });

  it('leaves a Force-pushed creature its orders', () => {
    const c = makeCreature();
    applySetState(c, FORCEPUSH);
    expect(c.commandable).toBe(true);
    expect(c.clearAllActions).not.toHaveBeenCalled();
  });
});

describe('orders to a creature that cannot be commanded', () => {
  const held: any = { getCommadable: () => false };
  const free: any = { getCommadable: () => true };

  it('refuses queued commands', () => {
    for(const command of ['ActionMoveToObject', 'ActionDoCommand', 'ActionWait', 'ActionSpeakString', 'PlaySound']){
      expect(refusesOrder(held, command)).toBe(true);
      expect(refusesOrder(free, command)).toBe(false);
    }
  });

  it('lets through what both games let through', () => {
    for(const command of ['ActionMoveToLocation', 'ActionAttack', 'ActionUseFeat', 'ActionForceFollowObject', 'SetCommandable', 'SpeakString']){
      expect(refusesOrder(held, command)).toBe(false);
    }
  });

  it('sets endless animations but refuses timed ones', () => {
    expect(refusesOrder(held, 'ActionPlayAnimation', [0, 1, 3])).toBe(true);
    expect(refusesOrder(held, 'ActionPlayAnimation', [0, 1, -1])).toBe(false);
  });

  it('refuses pausing a conversation in TSL only', () => {
    expect(refusesOrder(held, 'ActionPauseConversation')).toBe(false);
    mockGameState.GameKey = GameEngineType.TSL;
    expect(refusesOrder(held, 'ActionPauseConversation')).toBe(true);
  });

  it('keeps its queue when a script clears it; the game itself still can', () => {
    const queue: any = Object.assign([{ type: 1, dispose(){} }], { clear(){ queue.length = 0; } });
    const host: any = { getCommadable: () => false, actionQueue: queue, setComputedPath(){} };
    const service = new GameObjectActionService(host, {} as any);
    service.clearAllActions(true);
    expect(queue).toHaveLength(1);
    service.clearAllActions();
    expect(queue).toHaveLength(0);
  });
});

describe('a queued attack on a creature that cannot be commanded', () => {
  function run(state: number, game: GameEngineType){
    mockGameState.GameKey = game;
    mockGameState.ActionFactory = {
      ActionPhysicalAttacks: class { setParameter(){} },
    };
    const c = makeCreature();
    applySetState(c, state);
    c.combatRound = {
      roundStarted: false, actionsBegun: 0,
      scheduledActionList: [{ actionType: CombatActionType.ATTACK, target: { id: 5 } }],
    };
    const action = new ActionCombat();
    action.setOwner(c);
    const status = action.update(0.1);
    return { status, attacks: c.actionQueue.length, left: c.combatRound.scheduledActionList.length };
  }

  it('is let go', () => {
    expect(run(CONFUSED, GameEngineType.KOTOR)).toEqual({ status: ActionStatus.COMPLETE, attacks: 0, left: 0 });
    expect(run(FRIGHTENED, GameEngineType.TSL)).toEqual({ status: ActionStatus.COMPLETE, attacks: 0, left: 0 });
  });

  it('goes ahead for a confused creature in TSL', () => {
    expect(run(CONFUSED, GameEngineType.TSL)).toEqual({ status: ActionStatus.WAITING, attacks: 1, left: 0 });
  });
});
