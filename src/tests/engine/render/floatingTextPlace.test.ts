/**
 * Text over an object: along with a creature, still on screen over anything else,
 * and drawn a fixed number of pixels above its point.
 * @jest-environment node
 */
import { expect, it } from '@jest/globals';
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GpuGUIDrawList, GUI_VERTEX_FLOATS as STRIDE } from '@engine/render/gpu/GpuGUIDrawList';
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

it('stays at its place on screen over a door while the camera moves', () => {
  const value = (v: any) => ({ value: v });
  const list = new GpuGUIDrawList();
  const perspective = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
  const draw = (text: any, cameraX: number, depth: number) => {
    const world = [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 1, 0, 0, 1];
    const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cameraX, 0, -depth, 1];
    list.build(undefined, perspective, { nodes: [{ userData: { guiText: text }, matrixWorld: { elements: world }, children: [] }] as any, view, projection: perspective });
    return [list.vertices[0], list.vertices[1]];
  };
  const glyphs = (fixed: boolean): any => ({
    fixed, rise: 0,
    layout: { positions: new Float32Array([0, 0, 0, 10, 10, 10, 10, 0]), uvs: new Float32Array(8), indices: new Uint16Array([0, 1, 2]) },
    material: { uniforms: { map: value({ name: 'font' }), diffuse: value({ r: 1, g: 1, b: 1 }), opacity: value(1) } },
  });
  const door = glyphs(true), creature = glyphs(false);
  const first = draw(door, 0, 4);
  expect(draw(creature, 0, 4)).toEqual(first);
  expect(first[0]).toBeCloseTo(0.25);
  for(const [x, depth] of [[2, 4], [0, 8], [0, -3]]){
    const later = draw(door, x, depth);
    expect(later[0]).toBeCloseTo(first[0]);
    expect(later[1]).toBeCloseTo(first[1]);
  }
  expect(draw(creature, 2, 4)[0]).toBeCloseTo(-0.25);
});

it('moves up a line on screen for each newer text, and goes at the fifth', () => {
  for(const fixed of [true, false]){
    const text = Object.assign(Object.create(TextSprite3D.prototype) as any, {
      owner: {}, raises: 0, expired: false, text: { fixed, rise: 42 }, guiFont: { height: 20 }, position: new Vector3(0, 0, 1),
    });
    const seen = [1, 2, 3, 4, 5].map(() => { text.raise(); return [text.text.rise, text.expired]; });
    expect(seen.slice(0, 4)).toEqual([[62, false], [82, false], [102, false], [122, false]]);
    expect(seen[4][1]).toBe(true);
    expect(text.position.z).toBe(1);
  }
});

it('is as large as text in the interface, at any distance and field of view', () => {
  const value = (v: any) => ({ value: v });
  const size = (depth: number, zoom: number, fixed: boolean) => {
    const list = new GpuGUIDrawList();
    const text = {
      fixed,
      layout: { positions: new Float32Array([0, 0, 0, 10, 10, 10, 10, 0]), uvs: new Float32Array(8), indices: new Uint16Array([0, 1, 2]) },
      material: { uniforms: { map: value({ name: 'font' }), diffuse: value({ r: 1, g: 1, b: 1 }), opacity: value(1) } },
    };
    const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -depth, 1];
    const perspective = [zoom, 0, 0, 0, 0, zoom, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
    const pixels = [2 / 800, 0, 0, 0, 0, 2 / 600, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
    list.build(undefined, pixels, { nodes: [{ userData: { guiText: text }, matrixWorld: { elements: world }, children: [] }] as any, view, projection: perspective });
    const at = Array.from({ length: 3 }, (_, i) => [list.vertices[i * STRIDE], list.vertices[i * STRIDE + 1]]);
    return [(at[2][0] - at[0][0]) * 400, (at[1][1] - at[0][1]) * 300];
  };
  for(const fixed of [true, false]){
    for(const [depth, zoom] of [[2, 1], [30, 1], [5, 1.9]]){
      const [width, height] = size(depth, zoom, fixed);
      expect(width).toBeCloseTo(10, 3);
      expect(height).toBeCloseTo(10, 3);
    }
  }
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
