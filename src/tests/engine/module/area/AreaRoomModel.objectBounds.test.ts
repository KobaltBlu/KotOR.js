/**
 * The box that says what stands in a room.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { AreaRoomModel } from '@engine/module/area/AreaRoomModel';
import { Box3, Quaternion, Vector3 } from '@math';

const node = (nodeType: number, vertices: number[] = [], extra = {}, children: unknown[] = []) =>
  ({ nodeType, vertices, position: new Vector3(), quaternion: new Quaternion(), children, ...extra });
const MESH = OdysseyModelNodeType.Mesh;
const FLOOR = MESH | OdysseyModelNodeType.AABB;

const boxes = (...children: unknown[]) => {
  const model = new AreaRoomModel({ rootNode: node(1, [], {}, children), animations: [] } as any, new Box3());
  model.position.set(100, 0, 0);
  return { world: model.computeWorldBounds(new Box3()), objects: model.computeObjectBounds(new Box3()) };
};

const floor = node(FLOOR, [0, 0, 0, 10, 10, 0]);
const wall = node(MESH, [-1, 0, 0, 11, 10, 5]);
const trees = node(MESH, [-500, -500, 0, 500, 500, 90], { backgroundGeometry: true });

describe('room object bounds', () => {
  it('leaves background scenery out, which the drawn bounds keep', () => {
    const { world, objects } = boxes(floor, wall, trees);
    expect([objects.min.x, objects.min.y, objects.max.x, objects.max.y]).toEqual([99, 0, 111, 10]);
    expect([world.min.x, world.max.x]).toEqual([-400, 600]);
  });

  it('is empty for a room without a floor', () => {
    const { world, objects } = boxes(wall, trees);
    expect(world.isEmpty()).toBe(false);
    expect(objects.isEmpty()).toBe(true);
  });
});
