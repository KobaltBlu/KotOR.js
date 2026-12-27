/**
 * Animation events of minigame objects, and where enemies aim.
 * @jest-environment node
 */
import '@engine/module';
import { expect, it } from '@jest/globals';
import { Group } from '@gpu/scene/Node';
import { Vector3 } from '@math';
import { MiniGamePlayer } from '@engine/module/minigame/MiniGamePlayer';
import { readMiniGameAnimEvent } from '@engine/module/minigame/miniGameAnimEvent';

it('events that start with "loop" end a lap; only TSL minds the case', () => {
  for(const game of ['k1', 'k2'] as const){
    expect(readMiniGameAnimEvent('loop01', game).loop).toBe(true);
    expect(readMiniGameAnimEvent('hit', game)).toEqual({ loop: false });
    expect(readMiniGameAnimEvent('custom_Boom', game)).toEqual({ custom: 'Boom' });
  }
  expect(readMiniGameAnimEvent('Loop', 'k1').loop).toBe(true);
  expect(readMiniGameAnimEvent('Loop', 'k2').loop).toBe(false);
  expect(readMiniGameAnimEvent('Custom_Boom', 'k1').custom).toBe('Boom');
});

it("the target offset turns the opposite way to the player's model", () => {
  const model = new Group();
  model.position.set(10, 0, 0);
  model.rotation.z = Math.PI / 2;
  model.updateMatrixWorld(true);
  const aim = MiniGamePlayer.prototype.getTargetAimPoint.call({ models: [model], targetOffset: new Vector3(1, 0, 0) } as any, new Vector3());
  expect(aim.x).toBeCloseTo(10);
  expect(aim.y).toBeCloseTo(-1);
});
