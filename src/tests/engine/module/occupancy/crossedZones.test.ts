/**
 * Area effects and encounters thinner than one step notice who walks over
 * them, as triggers do.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it } from '@jest/globals';
import { AreaOfEffectShape } from '@core/enums/module/AreaOfEffectShape';
import { Vector3 } from '@math';
import { AreaEffect } from '@engine/module/AreaEffect';
import { Encounter } from '@engine/module/encounter/Encounter';
import { AreaSubAreaPositionFanout, crossesXYCircle } from '@engine/module/occupancy';

/** Walks from (1, 0) to (3, 0) inside a wide cloud and lists what the zone at x = 2 noticed. */
function walkOver(zone: any, list: 'areaOfEffects' | 'encounters'): string[] {
  const log: string[] = [];
  zone.onEnter = () => { log.push('in'); };
  zone.onExit = () => { log.push('out'); };
  const wide: any = { isInside: () => true, updateObjectInside: () => {}, isCrossedBy: () => false };
  const area: any = { triggers: [wide], areaOfEffects: [], encounters: [] };
  area[list].push(zone);
  const creature: any = { id: 1, area, position: new Vector3(3, 0, 0), isHostile: () => false };
  AreaSubAreaPositionFanout.update(creature, new Vector3(1, 0, 0));
  return log;
}

describe('zones walked over in one step', () => {
  it('a small cloud', () => {
    const cloud = new AreaEffect();
    cloud.position.set(2, 0, 0);
    cloud.radius = 0.2;
    expect(walkOver(cloud, 'areaOfEffects')).toEqual(['in', 'out']);
    cloud.position.set(2, 1, 0);
    expect(walkOver(cloud, 'areaOfEffects')).toEqual([]);
  });

  it('a wall, the way it is turned', () => {
    const wall = new AreaEffect();
    Object.assign(wall, { shape: AreaOfEffectShape.RECTANGLE, length: 6, width: 0.2, radius: 3 });
    wall.position.set(2, 2, 0);
    expect(walkOver(wall, 'areaOfEffects')).toEqual(['in', 'out']);
    wall.rotation.z = Math.PI / 2;
    expect(walkOver(wall, 'areaOfEffects')).toEqual([]);
  });

  it('an encounter', () => {
    const encounter = new Encounter();
    encounter.vertices = [[1.9, -1], [2.1, -1], [2.1, 1], [1.9, 1]].map(([x, y]) => new Vector3(x, y, 0));
    encounter.box.setFromPoints(encounter.vertices);
    expect(walkOver(encounter, 'encounters')).toEqual(['in', 'out']);
  });

  it('a step that stays inside a circle does not cross it', () => {
    const middle = { x: 0, y: 0 };
    expect(crossesXYCircle({ x: -1, y: 0 }, { x: 1, y: 0 }, middle, 5)).toBe(false);
    expect(crossesXYCircle({ x: -1, y: 0 }, { x: 6, y: 0 }, middle, 5)).toBe(true);
    expect(crossesXYCircle({ x: 6, y: 0 }, { x: 9, y: 0 }, middle, 5)).toBe(false);
  });
});
