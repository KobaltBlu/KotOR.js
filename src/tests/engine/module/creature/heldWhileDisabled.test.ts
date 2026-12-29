/**
 * A choked, knocked down or frightened character takes no steps from the
 * movement keys, and overlapping states hold until the last one ends.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectSetStateType as State } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureAnimState as Pose } from '@core/enums/module/ModuleCreatureAnimState';
import { createPlayerCamRelativeState } from '@engine/controls/playerCamRelativeControl';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { rebalanceSetState } from '@engine/effects/setStateEffect';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let leader: any;

beforeEach(() => {
  gs.GameEffectFactory = GameEffectFactory;
  leader = Object.create(Creature.prototype);
  Object.defineProperty(leader, 'movementSpeed', { value: 1 });
  Object.assign(leader, {
    rotation: { z: 0 }, forceVector: new Vector3(), actionQueue: [], effects: [],
    objectType: GameObjectType.Creature, combatData: {}, animationState: { index: Pose.PAUSE },
    getAppearance: (): any => ({}), isSlowedByStealth: () => false, isMovementInputStopped: () => false,
    isDead: () => false, isDebilitated: () => false, getAnimationLength: () => 1,
    setAnimationState(index: number){ this.animationState.index = index; },
    setFacing(value: number){ this.rotation.z = value; },
  });
  leader.playerControl = createPlayerCamRelativeState();
  Object.assign(leader.playerControl, { active: true, axisForward: 1, axisRight: 1 });
});

const holdForward = () => {
  let steps = 0;
  for(let i = 0; i < 60; i++){
    leader.applyPlayerCamRelativeControl(1 / 60);
    if(leader.forceVector.length() > 0) steps++;
  }
  return steps;
};

describe('movement keys', () => {
  it('walk a healthy character', () => {
    expect(holdForward()).toBeGreaterThan(0);
    expect(leader.rotation.z).not.toBe(0);
  });

  it.each([
    ['out of action', { isDebilitated: () => true }],
    ['still getting up', { aiStateMask: 0xfea1 }],
  ])('neither move nor turn a character who is %s', (_name, state) => {
    Object.assign(leader, state);
    leader.animationState.index = Pose.CHOKE;
    expect(holdForward()).toBe(0);
    expect(leader.rotation.z).toBe(0);
    expect(leader.speed).toBe(0);
    expect(leader.animationState.index).toBe(Pose.CHOKE);
  });
});

describe('a state called for twice', () => {
  it('is not timed by the first effect to call for it', () => {
    const choke = new GameEffectFactory.EffectSetState();
    choke.setInt(0, State.CHOKE);
    choke.setDurationType(GameEffectDurationType.TEMPORARY);
    choke.setDuration(1.5);
    choke.setExpireTime(1500);
    choke.applied = true;
    const added: any[] = [];
    rebalanceSetState(Object.assign(leader, { effects: [choke], addEffect: (e: any) => added.push(e) }));
    expect(added.map((e) => [e.type, e.getInt(0)])).toEqual([[GameEffectType.EffectSetStateInternal, State.CHOKE]]);
    expect(added[0].getDurationType()).toBe(GameEffectDurationType.INNATE);
    expect(added[0].expireTime).toBe(0);
  });
});

describe('the pose of a knocked down character', () => {
  it('is left as the knockdown set it', () => {
    leader.isDebilitated = () => true;
    leader.animationState.index = Pose.KNOCKED_DOWN;
    const service = Object.create(CreatureAnimationService.prototype);
    service.host = leader;
    service.updateDebilitatedPose();
    expect(leader.animationState.index).toBe(Pose.KNOCKED_DOWN);
  });

  it.each([
    ['a plain knockdown', GameEffectType.EffectKnockdown, 0],
    ['the knockdown state', GameEffectType.EffectSetState, State.KNOCKDOWN],
  ])('stays on the ground after the fall for as long as %s lasts', (_name, type, state) => {
    const service = Object.create(CreatureAnimationService.prototype);
    service.host = leader;
    leader.isDebilitated = () => true;
    leader.animationState.index = Pose.KNOCKED_DOWN2;
    leader.effects = [{ type, applied: true, getInt: () => state }];
    expect(service.isHoldingFall()).toBe(true);
    // Asking for the pose again would play the fall again.
    const restarted = jest.spyOn(leader, 'setAnimationState').mockImplementation(() => undefined);
    service.updateDebilitatedPose();
    expect(restarted).not.toHaveBeenCalled();
    leader.effects = [];
    expect(service.isHoldingFall()).toBe(false);
  });
});
