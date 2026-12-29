/**
 * A leader under direct control: no step below walking speed, and a turn to
 * the selected enemy while standing idle in a fight.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { createPlayerCamRelativeState } from '@engine/controls/playerCamRelativeControl';
import { Creature } from '@engine/module/creature/Creature';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let leader: any;
let enemy: any;
let reputation: number;

beforeEach(() => {
  reputation = 0;
  leader = Object.create(Creature.prototype);
  Object.defineProperty(leader, 'movementSpeed', { value: 1 });
  Object.assign(leader, {
    rotation: { z: 0 }, position: new Vector3(), forceVector: new Vector3(), actionQueue: [],
    combatData: {}, animationState: { index: 0 },
    getAppearance: (): any => ({}), isSlowedByStealth: () => false, isMovementInputStopped: () => false,
    isDead: () => false, isDebilitated: () => false, canMove: () => true, isDriveAnimationBlocked: () => false,
    getReputation: () => reputation, setAnimationState: () => {}, getAnimationLength: () => 1,
    setFacing(value: number){ this.rotation.z = value; },
  });
  enemy = Object.create(Creature.prototype);
  enemy.position = new Vector3(-5, 0, 0);
  gs.PartyManager = { getCurrentPlayer: () => leader };
  gs.CursorManager = { selectedObject: enemy };
  gs.clientCameraMode = ClientCameraMode.COMBAT;
});

describe('an idle leader in a fight', () => {
  it('turns to the selected enemy at 900 degrees a second', () => {
    leader.faceSelectedOpponent(0.05);
    expect(leader.rotation.z).toBeCloseTo(Math.PI / 4, 5);
    leader.faceSelectedOpponent(0.5);
    expect(leader.rotation.z).toBeCloseTo(Math.PI / 2, 5);
  });

  it('stays as it is for a friend, with orders waiting or without the fighting camera', () => {
    reputation = 50;
    leader.faceSelectedOpponent(1);
    reputation = 0;
    leader.actionQueue = [{}];
    leader.faceSelectedOpponent(1);
    leader.actionQueue = [];
    gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
    leader.faceSelectedOpponent(1);
    expect(leader.rotation.z).toBe(0);
  });
});

describe('a leader starting to move', () => {
  it('takes no step until the speed is over one', () => {
    gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
    const control = leader.playerControl = createPlayerCamRelativeState();
    control.active = true;
    control.axisForward = 1;
    let slowFrames = 0;
    for(let i = 0; i < 60; i++){
      leader.applyPlayerCamRelativeControl(1 / 240);
      if(leader.speed <= 1){
        slowFrames++;
        expect(leader.forceVector.length()).toBe(0);
      }else{
        expect(leader.forceVector.length()).toBeGreaterThan(0);
      }
    }
    expect(slowFrames).toBeGreaterThan(0);
    expect(slowFrames).toBeLessThan(60);
  });
});
