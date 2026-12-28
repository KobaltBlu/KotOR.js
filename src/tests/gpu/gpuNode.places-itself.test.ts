import { Frustum, Matrix4, Sphere, Vector3 } from '@math';
import { meshBoundingSphere, worldBoundingSphere } from '@gpu/render/Culling';
import { Node } from '@gpu/scene/Node';

/** A turning part with an emitter's mesh and a plain one hung on it. */
function rig() {
  const scene = new Node(), room = new Node(), part = new Node(), particles = new Node(), pass = new Node(), plain = new Node();
  particles.placesItself = pass.placesItself = true;
  scene.add(room); room.add(part); part.add(particles, plain); particles.add(pass);
  return { scene, room, part, particles, pass, plain, x: (node: Node) => node.matrixWorld.elements[12] };
}

const every = () => true;
const WALKS: [string, (r: ReturnType<typeof rig>, visit: (node: Node) => void) => void][] = [
  ['settleMatrixWorld', (r) => r.scene.settleMatrixWorld()],
  ['updateVisibleMatrixWorld', (r) => r.scene.updateVisibleMatrixWorld()],
  ['updateVisibleMatrixWorldAndVisit', (r, visit) => r.scene.updateVisibleMatrixWorldAndVisit(visit)],
  ['updateVisibleMatrixWorldAndVisitSettled', (r, visit) => r.scene.updateVisibleMatrixWorldAndVisitSettled(visit, every)],
  ['updateVisibleMatrixWorldAndVisitChildrenCached', (r, visit) => r.scene.updateVisibleMatrixWorldAndVisitChildrenCached(visit, every)],
];

describe('nodes that place themselves', () => {
  it.each(WALKS)('%s leaves them where they were and carries the rest along', (_name, walk) => {
    const r = rig();
    r.scene.updateMatrixWorld(true);
    const versions = [r.particles.worldVersion, r.pass.worldVersion];
    for (let i = 1; i <= 4; i++) {
      Node.changeEpoch++;
      r.part.position.x = i;
      walk(r, () => {});
      expect(r.x(r.part)).toBe(i);
      expect(r.x(r.plain)).toBe(i);
    }
    expect([r.particles.worldVersion, r.pass.worldVersion]).toEqual(versions);
    expect([r.x(r.particles), r.x(r.pass)]).toEqual([0, 0]);
  });

  it.each(WALKS.slice(2))('%s still visits them, moving or still', (_name, walk) => {
    const r = rig();
    for (const x of [1, 2, 2, 2, 2, 3]) {
      Node.changeEpoch++;
      r.part.position.x = x;
      const seen: Node[] = [];
      walk(r, (node) => seen.push(node));
      expect(seen).toEqual([r.scene, r.room, r.part, r.particles, r.pass, r.plain]);
    }
  });

  it('are brought up to date by whoever asks', () => {
    const r = rig();
    r.part.position.x = 5;
    r.scene.settleMatrixWorld();
    r.scene.updateMatrixWorld();
    expect([r.x(r.particles), r.x(r.pass)]).toEqual([5, 5]);
    r.part.position.x = 7;
    r.scene.settleMatrixWorld();
    r.pass.updateWorldMatrix(true, false);
    expect(r.x(r.pass)).toBe(7);
    expect(r.pass.matrixWorld).not.toEqual(new Matrix4());
  });

  it('keep their bounds as given, even where their part is shrunk to nothing', () => {
    const r = rig();
    r.part.position.x = 50;
    r.part.scale.setScalar(0);
    r.scene.updateMatrixWorld(true);
    const local = new Sphere(new Vector3(), 1e9);
    expect(worldBoundingSphere(local, r.particles.matrixWorld).radius).toBe(0);
    const world = meshBoundingSphere(r.particles, local);
    expect(world.radius).toBe(1e9);
    expect(world.center).toEqual(new Vector3());
    const view = new Frustum().setFromProjectionMatrix(new Matrix4());
    expect(view.intersectsSphere(world)).toBe(true);
    expect(meshBoundingSphere(r.plain, new Sphere(new Vector3(), 2))).toEqual(worldBoundingSphere(new Sphere(new Vector3(), 2), r.plain.matrixWorld));
  });
});
