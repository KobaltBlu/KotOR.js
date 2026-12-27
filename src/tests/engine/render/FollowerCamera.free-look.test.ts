/**
 * Free look: the mouse tilts at once, the keys ease in and out, and looking
 * round turns the character.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { MathUtils, Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { Mouse } from '@engine/controls/Mouse';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const DT = 1 / 60;
let leader: any;

function frame(yaw = 0, pitch = 0, mouse = { x: 0, y: 0 }){
  Mouse.OldMouseX = Mouse.OldMouseY = 0;
  Mouse.MouseX = mouse.x;
  Mouse.MouseY = mouse.y;
  FollowerCamera.setFreeLookAxes(yaw, pitch);
  FollowerCamera.updateFreeLook(DT);
}
const facing = () => MathUtils.radToDeg(leader.rotation.z);

beforeEach(() => {
  leader = {
    position: new Vector3(), rotation: { z: 0 },
    setFacing(value: number){ this.rotation.z = value; },
    getFacing(){ return this.rotation.z; },
  };
  gs.GameKey = GameEngineType.KOTOR;
  gs.iniConfig = undefined;
  gs.module = undefined;
  gs.PartyManager = { getCurrentPlayer: () => leader };
  FollowerCamera.combatCameraActive = false;
  FollowerCamera.camera.position.set(0, -3, 1);
  FollowerCamera.beginFreeLook();
  FollowerCamera.flLookUp = FollowerCamera.flLookDown = 60;
});

describe('free look', () => {
  it('tilts at once with the mouse, and stops with it', () => {
    frame(0, 0, { x: 0, y: -20 });
    const tilted = FollowerCamera.freeLookPitchDeg;
    expect(tilted).toBeCloseTo(0.2 * Mouse.getSensitivityDegrees(), 4);
    frame();
    expect(FollowerCamera.freeLookPitchDeg).toBe(tilted);
  });

  it('speeds up and slows down with the keys', () => {
    frame(0, 1);
    const first = FollowerCamera.freeLookPitchDeg;
    frame(0, 1);
    const second = FollowerCamera.freeLookPitchDeg - first;
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    const held = FollowerCamera.freeLookPitchDeg;
    frame();
    expect(FollowerCamera.freeLookPitchDeg).toBeGreaterThan(held);
  });

  it('turns the character with the mouse and with the keys', () => {
    frame(0, 0, { x: 10, y: 0 });
    const turned = facing();
    expect(turned).toBeLessThan(0);
    frame();
    expect(facing()).toBe(turned);
    for(let i = 0; i < 10; i++) frame(1, 0);
    expect(facing()).toBeGreaterThan(turned);
  });

  it('leaves the character alone in a fight', () => {
    FollowerCamera.combatCameraActive = true;
    frame(1, 0, { x: 10, y: 0 });
    expect(facing()).toBeCloseTo(0, 6);
  });

  it('ends with the camera behind the way the character now faces', () => {
    for(let i = 0; i < 30; i++) frame(1, 0);
    FollowerCamera.endFreeLook();
    expect(Math.cos(FollowerCamera.facing - FollowerCamera.behindFacing(leader))).toBeCloseTo(1, 6);
  });
});
