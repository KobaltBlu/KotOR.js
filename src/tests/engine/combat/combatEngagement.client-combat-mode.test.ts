/**
 * Client combat mode (UI / combat camera) vs ExcitedDuration / SetCombatState timers.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: {
    setCombatCameraActive: jest.fn(),
  },
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: jest.fn(),
    },
    TwoDAManager: { datatables: new Map() },
  },
}));

import { CombatData } from '@engine/combat/CombatData';
import {
  getClientCombatMode,
  hasLivingCombatTarget,
  rememberFormerLeaderTarget,
  setClientCombatMode,
  updateClientCombatMode,
} from '@engine/combat/combatEngagement';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

function makeCreature(id: number, opts: { dead?: boolean } = {}){
  const c: any = {
    id,
    clientCombatMode: false,
    combatState: false,
    excitedDuration: 0,
    isDead: () => !!opts.dead,
    combatRound: { newAttackTarget: undefined },
  };
  c.combatData = new CombatData(c);
  return c;
}

describe('client combat mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(undefined);
  });

  it('hasLivingCombatTarget is true for a living attack target', () => {
    const self = makeCreature(1);
    const foe = makeCreature(2);
    self.combatData.lastAttackTarget = foe;
    expect(hasLivingCombatTarget(self)).toBe(true);
  });

  it('hasLivingCombatTarget is false when attack target is dead', () => {
    const self = makeCreature(1);
    const foe = makeCreature(2, { dead: true });
    self.combatData.lastAttackTarget = foe;
    self.combatData.lastAttemptedAttackTarget = foe;
    self.excitedDuration = 10000;
    self.combatData.combatState = true;
    expect(hasLivingCombatTarget(self)).toBe(false);
  });

  it('updateClientCombatMode turns on for living target and off after KO', () => {
    const pc = makeCreature(1);
    const foe = makeCreature(2);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(pc);
    pc.combatData.lastAttemptedAttackTarget = foe;
    pc.excitedDuration = 10000;
    pc.combatData.combatState = true;

    updateClientCombatMode(pc);
    expect(pc.clientCombatMode).toBe(true);
    expect(getClientCombatMode()).toBe(true);
    expect(FollowerCamera.setCombatCameraActive).toHaveBeenCalledWith(true);

    foe.isDead = () => true;
    updateClientCombatMode(pc);
    expect(pc.clientCombatMode).toBe(false);
    expect(getClientCombatMode()).toBe(false);
    expect(FollowerCamera.setCombatCameraActive).toHaveBeenCalledWith(false);
  });

  it('excitedDuration alone does not keep client combat mode on', () => {
    const pc = makeCreature(1);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(pc);
    pc.excitedDuration = 10000;
    pc.combatData.combatState = true;
    pc.clientCombatMode = true;

    updateClientCombatMode(pc);
    expect(pc.clientCombatMode).toBe(false);
    expect(getClientCombatMode()).toBe(false);
  });

  it('setClientCombatMode(false) clears mode for clear-all / cancelCombat', () => {
    const pc = makeCreature(1);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(pc);
    pc.clientCombatMode = true;
    setClientCombatMode(pc, false);
    expect(pc.clientCombatMode).toBe(false);
    expect(FollowerCamera.setCombatCameraActive).toHaveBeenCalledWith(false);
  });

  it('does not drive camera for non-controlled party members', () => {
    const pc = makeCreature(1);
    const companion = makeCreature(3);
    const foe = makeCreature(2);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(pc);
    companion.combatData.lastAttackTarget = foe;
    setClientCombatMode(companion, true);
    expect(companion.clientCombatMode).toBe(true);
    expect(FollowerCamera.setCombatCameraActive).not.toHaveBeenCalled();
  });

  it('a target that has left the game does not keep combat mode on', () => {
    const self = makeCreature(1);
    const foe = makeCreature(2);
    self.clientCombatMode = true;
    self.combatRound.attackTarget = foe;
    foe.destroyed = true; // walked out of the module after yielding
    updateClientCombatMode(self);
    expect(self.clientCombatMode).toBe(false);
  });

  it('stays on while the leader has a hostile creature or a locked door picked out', () => {
    const pc = makeCreature(1);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(pc);
    const picked = (object: any) => {
      pc.clientCombatMode = true;
      (GameState as any).CursorManager = { selectedObject: object };
      updateClientCombatMode(pc);
      return pc.clientCombatMode;
    };
    const { GameObjectType } = jest.requireActual<any>('@core/enums/module/GameObjectType');
    expect(picked({ objectType: GameObjectType.Creature, isDead: () => false, isHostile: () => true })).toBe(true);
    expect(picked({ objectType: GameObjectType.Creature, isDead: () => false, isHostile: () => false })).toBe(false);
    expect(picked({ objectType: GameObjectType.Door, isDead: () => false, isLocked: () => true })).toBe(true);
    expect(picked({ objectType: GameObjectType.Door, isDead: () => false, isLocked: () => false })).toBe(false);
    (GameState as any).CursorManager = undefined;
  });

  it('a member that stepped back keeps the target it was attacking', () => {
    const member = makeCreature(3);
    const { GameObjectType } = jest.requireActual<any>('@core/enums/module/GameObjectType');
    const foe: any = { objectType: GameObjectType.Creature, isDead: () => false, isHostile: () => true };
    member.combatData.lastAttackTarget = foe;
    rememberFormerLeaderTarget(member);
    member.combatData.lastAttackTarget = undefined;
    member.clientCombatMode = true;
    updateClientCombatMode(member);
    expect(member.clientCombatMode).toBe(true);
    foe.isDead = () => true;
    updateClientCombatMode(member);
    expect(member.clientCombatMode).toBe(false);
  });

  it('a spell aimed at yourself does not turn combat mode on', () => {
    const self = makeCreature(1);
    self.combatData.lastSpellTarget = self; // medpac / self buff out of combat
    updateClientCombatMode(self);
    expect(self.clientCombatMode).toBe(false);
  });

  it('a spell aimed at yourself keeps combat mode on once it is on', () => {
    const self = makeCreature(1);
    self.clientCombatMode = true;
    self.combatData.lastSpellTarget = self; // medpac mid-fight
    updateClientCombatMode(self);
    expect(self.clientCombatMode).toBe(true);
  });

  it('a spell aimed at a living foe turns combat mode on', () => {
    const self = makeCreature(1);
    self.combatData.lastSpellTarget = makeCreature(2);
    updateClientCombatMode(self);
    expect(self.clientCombatMode).toBe(true);
  });
});
