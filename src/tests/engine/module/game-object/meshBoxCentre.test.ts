/**
 * With no hook to aim at, the reticle sits at the centre of the model's mesh
 * bounds at rest pose, built from every mesh with vertices (hidden meshes
 * included, lightsaber blades left out).
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Quaternion, Vector3 } from '@math';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { meshBoxCentre, type MeshBoxSourceNode } from '@engine/module/game-object/meshBoxCentre';

const MESH = OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh;

/** Axis-aligned box mesh (8 corners, no face data). */
function boxMesh(min: [number, number, number], max: [number, number, number], extra: Partial<MeshBoxSourceNode> = {}): MeshBoxSourceNode {
  const vertices: number[] = [];
  for(const x of [min[0], max[0]]) for(const y of [min[1], max[1]]) for(const z of [min[2], max[2]]) vertices.push(x, y, z);
  return { nodeType: MESH, vertices, ...extra };
}

describe('meshBoxCentre', () => {
  it('centres on a hidden box mesh above the origin (invisible galaxy map shape)', () => {
    const root: MeshBoxSourceNode = {
      nodeType: OdysseyModelNodeType.Header,
      children: [boxMesh([-0.5, -0.435, -0.321], [0.863, 0.43, 0.321], { position: { x: 0, y: 0, z: 0.321 } })],
    };
    const c = meshBoxCentre(root)!;
    expect(c.x).toBeCloseTo(0.1815, 3);
    expect(c.y).toBeCloseTo(-0.0025, 3);
    expect(c.z).toBeCloseTo(0.321, 3);
  });

  it('follows parent rotation and position down the node tree', () => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const root: MeshBoxSourceNode = {
      nodeType: OdysseyModelNodeType.Header,
      position: { x: 1, y: 0, z: 0 },
      quaternion: { x: q.x, y: q.y, z: q.z, w: q.w },
      children: [boxMesh([1, 0, 0], [3, 0, 2], { position: { x: 0, y: 0, z: 1 } })],
    };
    const c = meshBoxCentre(root)!;
    // Local centre (2, 0, 1) turned 90 degrees about z, then lifted 1 and moved 1 along x.
    expect(c.x).toBeCloseTo(1, 5);
    expect(c.y).toBeCloseTo(2, 5);
    expect(c.z).toBeCloseTo(2, 5);
  });

  it('only counts vertices named by faces when faces are present', () => {
    const node = boxMesh([0, 0, 0], [4, 4, 4]);
    node.vertices = [0, 0, 0, 2, 2, 2, 100, 100, 100];
    node.indices = [0, 1, 0];
    expect(meshBoxCentre({ children: [node] })!.toArray()).toEqual([1, 1, 1]);
  });

  it('leaves out lightsaber blades and returns null with no mesh vertices', () => {
    const blade = boxMesh([10, 10, 10], [20, 20, 20], { nodeType: MESH | OdysseyModelNodeType.Saber });
    expect(meshBoxCentre({ children: [blade] })).toBeNull();
    expect(meshBoxCentre({ children: [{ nodeType: MESH, vertices: [] }] })).toBeNull();
    expect(meshBoxCentre(undefined)).toBeNull();
  });
});
