import { describe, expect, it } from '@jest/globals';
import { Group } from '@gpu';
import { GpuMarkers, boxGeometryData, cylinderGeometryData, quadGeometryData, sphereGeometryData, triangleEdges } from '@engine/render/gpu/GpuMarkers';
import { LineBuilder } from '@engine/render/gpu/GpuDebugLines';

describe('sphereGeometryData', () => {
  it('puts every vertex on the unit sphere with in-range indices', () => {
    const { positions, normals, index } = sphereGeometryData(8, 6);
    const count = positions.length / 3;
    expect(count).toBe(9 * 7);
    for (let i = 0; i < count; i++) {
      expect(Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])).toBeCloseTo(1, 5);
    }
    expect(Array.from(normals)).toEqual(Array.from(positions));
    // Pole rows contribute one triangle per segment, the rest two.
    expect(index.length).toBe((8 * 2 + 8 * 2 * 4) * 3);
    expect(Math.max(...index)).toBeLessThan(count);
  });
});

describe('quadGeometryData', () => {
  it('places its origin point at the origin, with the image top along +Y', () => {
    const { positions, uvs, index } = quadGeometryData(2, 4, 0.5, 0);
    expect(Array.from(positions)).toEqual([-1, 0, 0, 1, 0, 0, 1, 4, 0, -1, 4, 0]);
    // The bottom corners sample the image's last row, the top ones its first.
    expect(Array.from(uvs!)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    expect(Array.from(index)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('is hidden until its image loads, and drawn without a device to load it', () => {
    const parent = new Group();
    const markers = new GpuMarkers(parent);
    markers.sync([{ key: 'entry', shape: { kind: 'quad', width: 1, height: 1 }, color: 0xffffff, image: 'spawn.png' }]);
    expect(parent.children.length).toBe(1);
    expect(parent.children[0].visible).toBe(false);
  });
});

describe('GpuMarkers', () => {
  it('keeps one mesh per key, follows position and colour, and drops unseen markers', () => {
    const parent = new Group();
    const markers = new GpuMarkers(parent);
    const a = {}, b = {};
    markers.sync([
      { key: a, position: { x: 1, y: 2, z: 3 }, radius: 0.5, color: 0xff0000 },
      { key: b, position: { x: 0, y: 0, z: 0 }, radius: 1, color: 0x00ff00, opacity: 0.5 },
    ]);
    expect(parent.children.length).toBe(2);
    const meshA = parent.children.find((m) => markers.keyOf(m) === a)!;
    expect(meshA.position.toArray()).toEqual([1, 2, 3]);
    expect(meshA.scale.x).toBe(0.5);
    const meshB = parent.children.find((m) => markers.keyOf(m) === b)! as unknown as { material: { transparent: boolean; opacity: number } };
    expect(meshB.material.transparent).toBe(true);
    expect(meshB.material.opacity).toBe(0.5);

    markers.sync([{ key: a, position: { x: 4, y: 5, z: 6 }, radius: 0.5, color: 0xff0000 }]);
    expect(parent.children.length).toBe(1);
    expect(parent.children[0]).toBe(meshA);
    expect(meshA.position.toArray()).toEqual([4, 5, 6]);
    markers.clear();
    expect(parent.children.length).toBe(0);
  });
});

describe('marker shapes', () => {
  it('builds a sized box whose wireframe has 12 sides and 6 face diagonals', () => {
    const { positions, index } = boxGeometryData(2, 4, 6);
    let maxX = 0, maxY = 0, maxZ = 0;
    for (let i = 0; i < positions.length; i += 3) {
      maxX = Math.max(maxX, positions[i]); maxY = Math.max(maxY, positions[i + 1]); maxZ = Math.max(maxZ, positions[i + 2]);
    }
    expect([maxX, maxY, maxZ]).toEqual([1, 2, 3]);
    expect(index.length).toBe(36);
    expect(triangleEdges(index, positions).length / 2).toBe(18);
  });

  it('builds a cone standing along +Y with its apex at half height', () => {
    const { positions } = cylinderGeometryData(0, 0.5, 2, 8);
    let maxY = -Infinity, minY = Infinity;
    for (let i = 1; i < positions.length; i += 3) { maxY = Math.max(maxY, positions[i]); minY = Math.min(minY, positions[i]); }
    expect(maxY).toBe(1);
    expect(minY).toBe(-1);
  });

  it('draws a wireframe marker as lines over an invisible pickable solid, and drops the solid when unpickable', () => {
    const parent = new Group();
    const markers = new GpuMarkers(parent);
    const lines = new LineBuilder();
    markers.sync([{ key: 1, shape: { kind: 'box', x: 1, y: 1, z: 1 }, position: { x: 0, y: 0, z: 0 }, color: 0xffffff, wireframe: true }], lines);
    expect(lines.count).toBe(18 * 2);
    const mesh = parent.children[0] as unknown as { visible: boolean; pickable: boolean; material: { colorWrite: boolean; depthWrite: boolean } };
    expect(mesh.visible).toBe(true);
    expect(mesh.material.colorWrite).toBe(false);
    expect(mesh.material.depthWrite).toBe(false);

    markers.sync([{ key: 1, shape: { kind: 'box', x: 1, y: 1, z: 1 }, position: { x: 0, y: 0, z: 0 }, color: 0xffffff, wireframe: true, pickable: false }], new LineBuilder());
    expect(mesh.visible).toBe(false);
    expect(mesh.pickable).toBe(false);
  });

  it('draws mesh shapes double sided, keeps markers that share a key apart by id, and releases edited geometry', () => {
    const parent = new Group();
    const released: unknown[] = [];
    const markers = new GpuMarkers(parent, (geometry) => released.push(geometry));
    const handle = {};
    const quad = (revision: number) => ({ kind: 'mesh' as const, id: `t:${revision}`, positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], index: [0, 1, 2, 0, 2, 3] });
    markers.sync([
      { key: 'trigger', shape: quad(1), color: 0xff0000, doubleSided: true },
      { key: handle, id: 'outline', shape: { kind: 'box', x: 1.35, y: 1.35, z: 1.35 }, color: 0x111111, onTop: true, renderOrder: 998 },
      { key: handle, id: 'fill', shape: { kind: 'box', x: 1, y: 1, z: 1 }, color: 0xffcc33, onTop: true, renderOrder: 999 },
    ]);
    expect(parent.children.length).toBe(3);
    const [poly, outline, fill] = parent.children as unknown as { renderOrder: number; userData: { markerKey: unknown }; material: { side: string; depthTest: boolean }; geometry: unknown }[];
    expect(poly.material.side).toBe('double');
    expect(markers.keyOf(outline as never)).toBe(handle);
    expect(markers.keyOf(fill as never)).toBe(handle);
    expect([outline.renderOrder, fill.renderOrder]).toEqual([998, 999]);
    expect(fill.material.depthTest).toBe(false);

    const first = poly.geometry;
    markers.sync([{ key: 'trigger', shape: quad(2), color: 0xff0000, doubleSided: true }]);
    expect(poly.geometry).not.toBe(first);
    expect(released).toEqual([first]);
    expect(parent.children.length).toBe(1);
  });
});
