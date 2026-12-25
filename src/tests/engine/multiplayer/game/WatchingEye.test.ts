import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: {
    facing: 0,
    behindFacing: (followee: any) => followee.behind,
    shortestAngleDiff: (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from)),
  },
}));

import { WatchingEye } from '@engine/multiplayer/game/WatchingEye';
import { FollowerCamera } from '@engine/render/FollowerCamera';

let eye: WatchingEye;
let hero: any;

beforeEach(() => {
  FollowerCamera.facing = 0;
  eye = new WatchingEye();
  hero = { position: { x: 0, y: 0 }, behind: 2 };
});

describe('the view of a player who is watching', () => {
  it('starts out behind the hero they watch', () => {
    eye.update(hero, 1);
    expect(FollowerCamera.facing).toBeCloseTo(2);
  });

  it('turns with a hero who is still finding their place', () => {
    eye.update(hero, 1);
    hero.behind = 1;
    eye.update(hero, 1.5);
    expect(FollowerCamera.facing).toBeCloseTo(1);
  });

  it('turns all the way after a single step', () => {
    eye.update(hero, 1);
    hero.behind = 1;
    hero.position.x = 0.05;
    for(let now = 3; now < 6; now += 0.016) eye.update(hero, now);
    expect(FollowerCamera.facing).toBeCloseTo(1, 1);
  });

  it('turns after them as they walk, the short way round', () => {
    eye.update(hero, 1);
    hero.behind = -2;
    let now = 3;
    for(let i = 0; i < 200; i++){
      hero.position.x += 0.05;
      eye.update(hero, now += 0.016);
      expect(FollowerCamera.facing).toBeGreaterThanOrEqual(2 - 1e-6);
    }
    expect(Math.cos(FollowerCamera.facing - hero.behind)).toBeCloseTo(1, 2);
  });

  it('is left to the player while the hero stands still, or while they have a hero of their own', () => {
    eye.update(hero, 1);
    eye.update(hero, 3);
    FollowerCamera.facing = 0.5;
    eye.update(hero, 3.1);
    eye.update(undefined, 3.2);
    expect(FollowerCamera.facing).toBe(0.5);
  });
});
