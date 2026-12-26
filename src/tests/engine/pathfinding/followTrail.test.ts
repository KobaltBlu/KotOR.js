import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { setFollowers } from '@engine/multiplayer/hero/followers';
import { extendGuestTrails, trailOf, trailSlotOf } from '@engine/pathfinding/followTrail';
import { partyFollowPath } from '@engine/pathfinding/PartyFollowPath';
import { GameState } from '@engine/runtime/GameState';

const at = (id: number, x = 0): any => ({ id, position: new Vector3(x, 0, 0), rotation: { z: 0 } });
const host = at(1), carth = at(2), mission = at(3), hero = at(4, 50);
const walk = (creature: any, steps: number) => {
  for(let i = 0; i < steps; i++){
    creature.position.x += 1;
    extendGuestTrails(creature);
  }
};

beforeEach(() => {
  (GameState as any).PartyManager = { party: [host, carth, mission, hero], getFormationOffsets: (): undefined => undefined };
  hero.position.set(50, 0, 0);
  partyFollowPath.reset();
});
afterEach(() => {
  setFollowers(new Map());
  jest.restoreAllMocks();
});

describe('followTrail', () => {
  it('has everyone on the leader\'s trail when no guest has two characters', () => {
    for(const member of [carth, mission, hero]) expect(trailOf(member)).toBe(partyFollowPath);
    expect([carth, mission, hero].map(trailSlotOf)).toEqual([1, 2, 1]);
    walk(hero, 10);
    expect(partyFollowPath.count).toBe(0);
  });

  it('puts a guest\'s other character on the trail of the one they play', () => {
    setFollowers(new Map([[mission.id, hero]]));
    walk(hero, 10);
    const trail = trailOf(mission);
    expect(trail).not.toBe(partyFollowPath);
    expect(trail.count).toBeGreaterThan(4);
    expect(trail.points[0].x).toBeGreaterThanOrEqual(50);
    expect(trailSlotOf(mission)).toBe(1);
    expect(trailOf(carth)).toBe(partyFollowPath);
    expect(partyFollowPath.count).toBe(0);
  });

  it('keeps the trail while they walk and starts afresh once they change places', () => {
    setFollowers(new Map([[mission.id, hero]]));
    walk(hero, 10);
    const trail = trailOf(mission);
    setFollowers(new Map([[mission.id, hero]]));
    expect(trailOf(mission)).toBe(trail);
    setFollowers(new Map([[hero.id, mission]]));
    setFollowers(new Map([[mission.id, hero]]));
    expect(trailOf(mission).count).toBe(1);
  });
});
