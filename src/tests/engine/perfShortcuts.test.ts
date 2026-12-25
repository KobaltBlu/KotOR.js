import { Box3, Matrix4, Quaternion, Vector3 } from '@math';
import { Geometry } from '@gpu/scene/Geometry';
import { queryStaticBlockersInAabb, invalidateStaticBlockerGrid } from '@engine/pathfinding/staticBlockerGrid';
import { creatureSpeedTable, getCreatureSpeedRates } from '@engine/pathfinding/movementRate';
import { applyHeadTrackingToHturn, stripHeadTrackingFromHturn } from '@engine/module/creature/applyHeadTrackingToHturn';
import { Node } from '@gpu/scene/Node';

/** The quick paths must give what the plain ones they replace gave. */
const random = (() => { let s = 7; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; })();
const span = () => random() * 20 - 10;

describe('box and sphere bounds', () => {
  it('transforms a box to exactly the bounds of its corners', () => {
    for (let i = 0; i < 200; i++) {
      const box = new Box3().setFromPoints([new Vector3(span(), span(), span()), new Vector3(span(), span(), span())]);
      const q = new Quaternion(span(), span(), span(), span()).normalize();
      const m = new Matrix4().compose(new Vector3(span(), span(), span()), q, new Vector3(random() + 0.1, random() + 0.1, -random() - 0.1));
      const corners: Vector3[] = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new Vector3(x, y, z).applyMatrix4(m));
      const expected = new Box3().setFromPoints(corners);
      expect(box.clone().applyMatrix4(m).toJSON()).toEqual(expected.toJSON());
    }
    expect(new Box3().applyMatrix4(new Matrix4()).isEmpty()).toBe(true);
  });

  it('bounds interleaved positions, and an empty geometry', () => {
    const data = new Float32Array([0, 0, 0, 9, 9, 2, 0, 0, 9, 9, 0, 4, 0, 9, 9]);
    const sphere = new Geometry().setAttribute('position', data, 3, { stride: 20, offset: 0 }).computeBoundingSphere();
    expect(sphere.center.toArray()).toEqual([1, 2, 0]);
    expect(sphere.radius).toBeCloseTo(Math.sqrt(5), 12);
    expect(new Geometry().computeBoundingSphere().radius).toBe(-1);
  });
});

describe('static blocker queries', () => {
  const placeable = (id: number, x: number) => ({ id, position: { x, y: 0 }, box: { min: { x: x - 1, y: -1 }, max: { x: x + 1, y: 1 } } });

  it('answers a repeated query the same, and afresh once the grid is invalidated', () => {
    const area: any = { doors: [], placeables: [placeable(1, 0), placeable(2, 7), placeable(3, 40)] };
    const ids = (minX: number, maxX: number) => queryStaticBlockersInAabb(area, minX, maxX, -1, 1).placeables.map((p) => p.id);
    expect(ids(-1, 1)).toEqual([1]);
    expect(ids(-1, 7)).toEqual([1, 2]);
    expect(ids(-1, 1)).toEqual([1]);
    expect(ids(39, 41)).toEqual([3]);
    expect(ids(-41, -39)).toEqual([]);
    area.placeables.push(placeable(4, 0));
    invalidateStaticBlockerGrid(area);
    expect(ids(-1, 1)).toEqual([1, 4]);
  });
});

describe('creature speeds', () => {
  it('builds the table once a rule set, and finds rows by name', () => {
    const speeds = [{ walkrate: '1.5', runrate: '5', twoDAName: 'PLAYER' }, { walkrate: '2', runrate: '6', twoDAName: 'NORM' }];
    const table = creatureSpeedTable(speeds);
    expect(creatureSpeedTable(speeds)).toBe(table);
    expect(getCreatureSpeedRates(7, 'norm', table)).toEqual({ walk: 2, run: 6, rowIndex: 1 });
    expect(getCreatureSpeedRates(7, 'NOSUCH', table).rowIndex).toBe(0);
    expect(getCreatureSpeedRates(7, 'norm', table).rowIndex).toBe(1);
    expect(getCreatureSpeedRates(7, 'NORM', creatureSpeedTable([speeds[1], speeds[0]])).rowIndex).toBe(0);
  });
});

describe('head turn', () => {
  it('leaves the bone as separate angle writes would', () => {
    const bone = new Node(), plain = new Node();
    for (const node of [bone, plain]) node.rotation.set(0.1, 0.2, 0.3);
    applyHeadTrackingToHturn(bone as any, 0.5, 0.25);
    plain.rotation.x = 0.35;
    plain.rotation.z = 0.5;
    expect(bone.quaternion.toArray()).toEqual(plain.quaternion.toArray());
    stripHeadTrackingFromHturn(bone as any);
    expect([bone.rotation.x, bone.rotation.y, bone.rotation.z]).toEqual([0.1, 0.2, 0.3]);
  });
});

describe('geometry draw counts', () => {
  it('follow the index, the vertices and the shadow caps', () => {
    const geometry = new Geometry().setAttribute('position', new Float32Array(18), 3);
    expect(geometry.drawCount).toBe(6);
    const before = Geometry.bundledChanges;
    geometry.markDataChanged();
    expect(Geometry.bundledChanges).toBe(before); // counted once it is drawn from a bundle
    geometry.bundled = true;
    geometry.setIndex([0, 1, 2]);
    expect(geometry.drawCount).toBe(3);
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    geometry.shadowCapCount = 3;
    expect([geometry.drawCount, geometry.shadowDrawCount]).toEqual([3, 6]);
    geometry.setIndex(null);
    geometry.setAttribute('position', new Float32Array(27), 3);
    expect(geometry.drawCount).toBe(6);
    geometry.markDataChanged();
    expect(Geometry.bundledChanges).toBe(before + 5);
  });
});
