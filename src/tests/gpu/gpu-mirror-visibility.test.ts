import { describe, expect, it } from '@jest/globals';
import { mirrorNodeVisibility, type VisibilitySourceNode } from '@engine/render/gpu/GpuMiniGameVisuals';
import type { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';

function gpuModel(names: string[], withMesh: string[]) {
  const nodes = new Map<string, { visible: boolean; mesh?: { visible: boolean } }>();
  for (const name of names) nodes.set(name, { visible: true, mesh: withMesh.includes(name) ? { visible: true } : undefined });
  return { nodes } as unknown as GpuOdysseyModel & { nodes: typeof nodes };
}

describe('Forge layer visibility on GPU models', () => {
  it('hides whole nodes and only the meshes the editor hid', () => {
    const model = gpuModel(['body', 'walk', 'flame', 'extra'], ['body', 'walk']);
    const source = new Map<string, VisibilitySourceNode>([
      // trimesh layer off: the node stays, its mesh hides.
      ['body', { visible: true, userData: { meshVisible: false } }],
      // walkmesh layer off: the AABB node hides.
      ['walk', { visible: false }],
      // emitters layer off.
      ['flame', { visible: false }],
    ]);
    mirrorNodeVisibility(source, model);
    const nodes = (model as unknown as { nodes: Map<string, { visible: boolean; mesh?: { visible: boolean } }> }).nodes;
    expect(nodes.get('body')!.visible).toBe(true);
    expect(nodes.get('body')!.mesh!.visible).toBe(false);
    expect(nodes.get('walk')!.visible).toBe(false);
    expect(nodes.get('flame')!.visible).toBe(false);
    // Nodes the source lacks keep their state.
    expect(nodes.get('extra')!.visible).toBe(true);
  });

  it('shows everything again once the layers are back on', () => {
    const model = gpuModel(['body'], ['body']);
    const nodes = (model as unknown as { nodes: Map<string, { visible: boolean; mesh?: { visible: boolean } }> }).nodes;
    nodes.get('body')!.visible = false;
    nodes.get('body')!.mesh!.visible = false;
    mirrorNodeVisibility(new Map([['body', { visible: true, userData: { meshVisible: true } }]]), model);
    expect(nodes.get('body')!.visible).toBe(true);
    expect(nodes.get('body')!.mesh!.visible).toBe(true);
  });
});
