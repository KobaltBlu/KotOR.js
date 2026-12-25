import { describe, expect, it } from '@jest/globals';
import { ReplicaMotion } from '@engine/multiplayer/world/ReplicaMotion';

const at = (time: number, x: number, facing = 0) => ({ time, x, y: 0, z: 0, facing });

describe('ReplicaMotion', () => {
  it('moves evenly between updates', () => {
    const motion = new ReplicaMotion();
    motion.push(at(0, 0));
    motion.push(at(0.1, 1));
    motion.push(at(0.2, 2));
    expect([0, 0.05, 0.1, 0.15].map((t) => motion.at(t)!.x)).toEqual([0, 0.5, 1, expect.closeTo(1.5)]);
  });

  it('holds the last place when updates stop', () => {
    const motion = new ReplicaMotion();
    motion.push(at(0, 0));
    motion.push(at(0.1, 1));
    expect(motion.at(5)!.x).toBe(1);
  });

  it('turns the short way round', () => {
    const motion = new ReplicaMotion();
    motion.push(at(0, 0, 3));
    motion.push(at(0.1, 0, -3));
    const facing = motion.at(0.05)!.facing;
    expect(Math.cos(facing)).toBeCloseTo(-1);
  });

  it('does not slide across a teleport', () => {
    const motion = new ReplicaMotion();
    motion.push(at(0, 0));
    motion.push(at(0.1, 50));
    expect(motion.at(0.05)!.x).toBe(50);
  });

  it('starts a walk after standing still without creeping', () => {
    const motion = new ReplicaMotion();
    motion.push(at(0, 0));
    motion.push(at(10, 1));
    expect(motion.at(9)!.x).toBe(0);
  });
});
