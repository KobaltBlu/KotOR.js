import { describe, expect, it } from '@jest/globals';
import { Matrix4, Vector3 } from '@math';
import { collectMiniGameVisuals, composeWorld, type MiniGameSceneNode, type MiniGameVisual } from '@engine/render/gpu/GpuMiniGameVisuals';
import { aspectMaskSafeHalf } from '@engine/render/gpu/GpuAspectMask';

function node(name: string, model: boolean, children: MiniGameSceneNode[] = [], position = { x: 0, y: 0, z: 0 }): MiniGameSceneNode & { name: string } {
  const n: any = { name, children, position, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scale: { x: 1, y: 1, z: 1 } };
  if (model) n.sourceModel = { name };
  for (const child of children) child.parent = n;
  return n;
}

describe('collectMiniGameVisuals', () => {
  it('finds nested models, marks the HUD subtree and skips regular objects', () => {
    const gun = node('gun', true);
    const hud = node('hud', true, [node('hud_part', true)]);
    const swoop = node('swoop', true, [node('gunhook', false, [gun])]);
    const container = node('container', false, [swoop, hud]);
    const creature = node('creature', true, [node('creature_weapon', true)]);
    const root = node('creatures', false, [node('track', true, [container]), creature]);
    const out: MiniGameVisual[] = [];
    collectMiniGameVisuals(root, hud, new Set([creature]), out);
    const names = out.map((v) => `${(v.source as any).name}${v.overlay ? '*' : ''}`);
    expect(names).toEqual(['track', 'swoop', 'gun', 'hud*', 'hud_part*']);
  });
});

describe('composeWorld', () => {
  it('composes every ancestor', () => {
    const leaf = node('leaf', true, [], { x: 1, y: 0, z: 0 });
    node('root', false, [node('mid', false, [leaf], { x: 0, y: 2, z: 0 })], { x: 0, y: 0, z: 3 });
    const p = new Vector3().setFromMatrixPosition(composeWorld(leaf, new Matrix4()));
    expect([p.x, p.y, p.z]).toEqual([1, 2, 3]);
  });
});

describe('aspectMaskSafeHalf', () => {
  it('pillarboxes wide screens and letterboxes tall ones to 4:3', () => {
    expect(aspectMaskSafeHalf(1920, 1080).x).toBeCloseTo((4 / 3) / (16 / 9));
    expect(aspectMaskSafeHalf(1920, 1080).y).toBe(1);
    expect(aspectMaskSafeHalf(1000, 1000).y).toBeCloseTo(0.75);
    expect(aspectMaskSafeHalf(800, 600)).toEqual({ x: 1, y: 1 });
  });
});
