/**
 * Text over an object: along with a creature, still over anything else, and
 * drawn a fixed number of pixels above its point.
 * @jest-environment node
 */
import { expect, it } from '@jest/globals';
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GpuGUIDrawList } from '@engine/render/gpu/GpuGUIDrawList';
import { Vector3 } from '@math';

it('follows a creature and stays put over a door', () => {
  const over = (objectType: number) => {
    const owner = { objectType, position: new Vector3(1, 0, 0) };
    const text = Object.assign(Object.create(TextSprite3D.prototype) as any, { owner, position: new Vector3(1, 0, 2) });
    text.followOwner();
    owner.position.set(3, 4, 0);
    text.followOwner();
    return text.position.toArray();
  };
  expect(over(GameObjectType.Creature)).toEqual([3, 4, 2]);
  expect(over(GameObjectType.Door)).toEqual([1, 0, 2]);
});

it('rises in font pixels, whatever the distance', () => {
  const top = (rise: number) => {
    const list = new GpuGUIDrawList();
    const value = (v: any) => ({ value: v });
    const text = {
      rise,
      layout: { positions: new Float32Array([0, 0, 0, 10, 10, 10, 10, 0]), uvs: new Float32Array(8), indices: new Uint16Array([0, 1, 2]) },
      material: { uniforms: { map: value({ name: 'font' }), diffuse: value({ r: 1, g: 1, b: 1 }), opacity: value(1) } },
    };
    const world = [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 1];
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    list.build(undefined, identity, { nodes: [{ userData: { guiText: text }, matrixWorld: { elements: world }, children: [] }] as any, view: identity, projection: identity });
    return list.vertices[1];
  };
  expect(top(4) - top(0)).toBeCloseTo(0.4);
});
