/**
 * Queued combat actions take one round each. Once an attack or cast has begun
 * this round, ActionCombat holds the rest of the queue until the round ends.
 * Before, the next queued attack started as soon as the swing's pause expired,
 * restarting the round mid-flight: queued swings came every ~2s instead of
 * once per 3s round and their rounds never ended.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

class FakePhysicalAttacks {
  params: any[] = [];
  isUserAction = false;
  setParameter(i: number, _t: number, v: any){ this.params[i] = v; }
}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    ActionFactory: { ActionPhysicalAttacks: FakePhysicalAttacks },
  },
}));
jest.mock('@engine/combat/CombatRound', () => ({ CombatRound: { ROUND_LENGTH: 3000 } }));
jest.mock('@engine/combat/spellSelfTarget', () => ({
  resolveSpellCastTarget: (_s: any, t: any) => t,
  parseForceMenuIndex: () => 0,
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: () => true }));
jest.mock('@engine/pathfinding/forcePushLoco', () => ({ isForcePushRecovering: () => false }));

import { ActionCombat } from '@engine/actions/ActionCombat';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { CombatActionType } from '@core/enums/combat/CombatActionType';

function makeOwner(opts: { roundStarted: boolean; actionsBegun: number; queued: number }){
  const target = { id: 77 };
  const unshift = jest.fn();
  const scheduledActionList = Array.from({ length: opts.queued }, () => ({
    actionType: CombatActionType.ATTACK,
    target,
    animation: 0,
    animationTime: 1500,
    numAttacks: 1,
  }));
  const owner = {
    combatRound: {
      roundPaused: false,
      roundStarted: opts.roundStarted,
      actionsBegun: opts.actionsBegun,
      scheduledActionList,
      action: undefined as any,
    },
    actionQueue: { unshift },
    getCommadable: () => true,
    setActivity: jest.fn(),
  };
  return { owner, unshift };
}

function run(owner: any){
  const action = new ActionCombat();
  (action as any).owner = owner;
  return action.update(0);
}

describe('one queued combat action per round', () => {
  it('starts the next queued attack when nothing has begun this round', () => {
    const { owner, unshift } = makeOwner({ roundStarted: false, actionsBegun: 0, queued: 3 });
    expect(run(owner)).toBe(ActionStatus.WAITING);
    expect(unshift).toHaveBeenCalledTimes(1);
    expect(owner.combatRound.scheduledActionList).toHaveLength(2);
  });

  it('holds the queue while the round that already swung is still running', () => {
    const { owner, unshift } = makeOwner({ roundStarted: true, actionsBegun: 1, queued: 3 });
    expect(run(owner)).toBe(ActionStatus.IN_PROGRESS);
    expect(unshift).not.toHaveBeenCalled();
    expect(owner.combatRound.scheduledActionList).toHaveLength(3);
  });

  it('takes the next queued attack once the round has ended', () => {
    const { owner, unshift } = makeOwner({ roundStarted: false, actionsBegun: 0, queued: 2 });
    expect(run(owner)).toBe(ActionStatus.WAITING);
    expect(unshift).toHaveBeenCalledTimes(1);
  });

  it('round start, attack, casts and round end maintain the counter', () => {
    const round = fs.readFileSync(srcPath('engine', 'combat', 'CombatRound.ts'), 'utf8');
    // reset in initialize() and endCombatRound()
    expect(round.match(/this\.actionsBegun = 0;/g)?.length).toBe(2);
    for(const file of ['ActionPhysicalAttacks.ts', 'ActionCastSpell.ts', 'ActionItemCastSpell.ts']){
      const src = fs.readFileSync(srcPath('engine', 'actions', file), 'utf8');
      expect(src).toMatch(/combatRound\.actionsBegun\+\+;/);
    }
  });
});
