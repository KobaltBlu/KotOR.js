/**
 * Who stands in an area effect: a wall turns with the effect, and the reach
 * counts height as well.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it } from '@jest/globals';
import { AreaOfEffectShape } from '@core/enums/module/AreaOfEffectShape';
import { Vector3 } from '@math';
import { AreaEffect } from '@engine/module/AreaEffect';
import { areaEffectSerializer } from '@engine/module/serialization/AreaEffectSerializer';

const inside = (effect: any, x: number, y: number, z = 0) =>
  effect.isInsideBoundingBox({ position: new Vector3(x, y, z) } as any);

describe('area effect shape', () => {
  const wall = (yaw: number) => {
    const effect = new AreaEffect();
    Object.assign(effect, { shape: AreaOfEffectShape.RECTANGLE, length: 10, width: 2, radius: Math.hypot(5, 1) });
    effect.rotation.z = yaw;
    return effect;
  };

  it('runs its length the way it faces', () => {
    const north = wall(0);
    expect(inside(north, 0, 4.9)).toBe(true);
    expect(inside(north, 4.9, 0)).toBe(false);
    const west = wall(Math.PI / 2);
    expect(inside(west, -4.9, 0)).toBe(true);
    expect(inside(west, 0, 4.9)).toBe(false);
    const diagonal = wall(-Math.PI / 4);
    expect(inside(diagonal, 3, 3)).toBe(true);
    expect(inside(diagonal, 3, -3)).toBe(false);
  });

  it('leaves out someone on another floor', () => {
    const cloud = new AreaEffect();
    cloud.radius = 5;
    expect(inside(cloud, 3, 0, 2)).toBe(true);
    expect(inside(cloud, 3, 0, 6)).toBe(false);
    expect(inside(wall(0), 0, 0, 6)).toBe(false);
  });

  it('keeps its reach through a save', () => {
    const saved = areaEffectSerializer.serialize(wall(1), {});
    const loaded = new AreaEffect();
    areaEffectSerializer.deserialize(loaded, saved);
    expect(loaded.radius).toBeCloseTo(Math.hypot(5, 1));
    expect(loaded.rotation.z).toBeCloseTo(1);
    expect(saved.RootNode.getType()).toBe(13);
  });
});
