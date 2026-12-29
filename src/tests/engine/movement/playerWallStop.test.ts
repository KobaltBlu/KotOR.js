/**
 * The player's run ends dead against a wall, and their walking stirs the air.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { WindManager } from '@engine/managers/WindManager';
import { advanceMovementFrame } from '@engine/movement/creatureMovementState';
import { commitMovement } from '@engine/movement/movementCommitter';
import { MovementSource, MovementStatus } from '@engine/movement/types';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

function runInto(source: MovementSource){
  advanceMovementFrame();
  const playerControl = { velX: 3, velY: 4, accelX: 5, accelY: 6 };
  const creature: any = { id: 1, position: new Vector3(), playerControl, blockingTimer: 0 };
  commitMovement(creature, {
    source, status: MovementStatus.Blocked, actualDistance: 0, origin: new Vector3(), finalPosition: new Vector3(),
  } as any, { delta: 0.1 });
  return playerControl;
}

describe('a step that cannot be taken', () => {
  it('takes all speed from the player', () => {
    expect(runInto(MovementSource.PlayerControl)).toEqual({ velX: 0, velY: 0, accelX: 0, accelY: 0 });
  });

  it('leaves other kinds of movement alone', () => {
    expect(runInto(MovementSource.Walk)).toEqual({ velX: 3, velY: 4, accelX: 5, accelY: 6 });
  });
});

describe('the wind of someone walking', () => {
  it('lasts as long as they moved far, up to a second, and dies when they stand', () => {
    const wind = new WindManager();
    wind.stirAt(new Vector3(50, 0, 0));
    wind.stirAt(new Vector3(50.25, 0, 0));
    wind.stirAt(new Vector3(50.25, 0, 0));
    expect(wind.pointSourceWinds.map(({ radius, time, strength }) => [radius, time, strength])).toEqual([[1.2, 1, 2.5], [1.2, 0.25, 2.5]]);
    wind.update(0.3);
    expect(wind.pointSourceWinds).toHaveLength(1);
  });
});
