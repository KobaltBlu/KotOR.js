import { describe, expect, it } from '@jest/globals';
import { RemoteWalk } from '@engine/multiplayer/world/RemoteWalk';

const move = (input: number, x: number) => ({ input, x, y: 0, z: 0, facing: 0, moving: true, pose: 10004, pace: 1 });

describe('RemoteWalk', () => {
  it('follows the reported place and then stops', () => {
    const walk = new RemoteWalk();
    const position = { x: 0, y: 0 };
    walk.report(move(1, 1));
    for(let i = 0; i < 30; i++){
      const step = walk.step(position, 5, 1 / 30);
      if(step) position.x += step.dx;
    }
    expect(position.x).toBeCloseTo(1, 1);
    expect(walk.step(position, 5, 1 / 30)).toBeUndefined();
  });

  it('never goes much faster than the creature can run', () => {
    const walk = new RemoteWalk();
    walk.report(move(1, 1000));
    expect(walk.step({ x: 0, y: 0 }, 5, 0.1)!.dx).toBeLessThan(0.7);
  });

  it('ignores a report older than the last one', () => {
    const walk = new RemoteWalk();
    walk.report(move(2, 2));
    walk.report(move(1, 1));
    expect(walk.latest!.x).toBe(2);
  });

  it('corrects a guest who stays out of reach, but not a brief gap', () => {
    const walk = new RemoteWalk();
    walk.report(move(1, 10));
    expect(walk.needsCorrection({ x: 0, y: 0 }, 0.1)).toBe(false);
    expect(walk.needsCorrection({ x: 0, y: 0 }, 0.5)).toBe(true);
  });
});
