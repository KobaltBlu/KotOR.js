/**
 * A wall hides what is behind it only from its front, for sight and for sound.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Matrix4, Raycaster, Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { raycaster: new Raycaster() } }));

import { getPathBlockageWeight, OBSTRUCTION_WALL } from '@engine/pathfinding/pathBlockageWeight';
import { hasVisualLos } from '@engine/pathfinding/visualLos';

/** A wall facing back along -x, in a room moved to x. */
const wall = (x: number, glass = false): any => ({ collisionManager: { walkmesh: {
  vertices: [new Vector3(0, -9, -9), new Vector3(0, 0, 9), new Vector3(0, 9, -9)],
  faces: [{ a: 0, b: 1, c: 2, blocksLineOfSight: !glass, surfacemat: { lineOfSight: !glass } }],
  matrixWorld: new Matrix4().makeTranslation(x, 0, 0),
} } });
const area = (...rooms: any[]): any => ({ doors: [], placeables: [], rooms });
const near = new Vector3(0, 0, 0), far = new Vector3(20, 0, 0);

describe('a wall in the line', () => {
  it('blocks from the front, at the nearest wall, and not from behind', () => {
    const hitPoint = new Vector3();
    expect(hasVisualLos(area(wall(8), wall(5)), near, far, { eyeHeight: 0, hitPoint })).toBe(false);
    expect(hitPoint.x).toBeCloseTo(5);
    expect(hasVisualLos(area(wall(8), wall(5)), far, near, { eyeHeight: 0 })).toBe(true);
  });

  it('of glass blocks only when every surface counts, from its front', () => {
    const cached = { ...area(wall(5, true)), frameLosCache: new Map<string, boolean>() };
    expect(hasVisualLos(cached, near, far, { eyeHeight: 0 })).toBe(true);
    expect(hasVisualLos(cached, near, far, { eyeHeight: 0, everySurface: true })).toBe(false);
    expect(hasVisualLos(cached, far, near, { eyeHeight: 0, everySurface: true })).toBe(true);
  });

  it('muffles sound from the front only', () => {
    expect(getPathBlockageWeight(area(wall(5)), near, far)).toBeCloseTo(OBSTRUCTION_WALL);
    expect(getPathBlockageWeight(area(wall(5)), far, near)).toBe(0);
  });
});
