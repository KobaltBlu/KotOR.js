/**
 * Sorting a frame's meshes: parts of the scene that stand still are added as
 * they were sorted last time, which must give the lists that looking at every
 * mesh gives.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import type { Texture } from '@gpu/core/Texture';
import type { Instances } from '@gpu/scene/Instances';
import type { Skin } from '@gpu/scene/Skin';
import { Geometry } from '@gpu/scene/Geometry';
import { Material } from '@gpu/scene/Material';
import { Mesh } from '@gpu/scene/Mesh';
import { Node } from '@gpu/scene/Node';
import { SceneCollector } from '@gpu/render/SceneCollector';

const device = {} as GPUDevice, lostDevice = {} as GPUDevice;
const texture = (on: GPUDevice) => ({ texture: { device: on } as Texture });
const isMesh = (node: Node) => (node as Mesh).isMesh === true;

function world() {
  const scene = new Node(), roots: Node[] = [], meshes: Mesh[] = [];
  const mesh = (parent: Node, group: string | null) => {
    const made = new Mesh(new Geometry(), new Material());
    made.name = `m${meshes.length}`;
    if (group !== null) { made.static = true; made.bundleGroup = group; }
    made.material.setTexture('map', texture(device));
    parent.add(made);
    meshes.push(made);
  };
  for (let r = 0; r < 4; r++) {
    const room = new Node();
    scene.add(room);
    for (let i = 0; i < 6; i++) {
      const holder = new Node();
      room.add(holder);
      mesh(holder, i === 5 ? null : i === 4 ? 'shared' : `room${r}`);
    }
  }
  for (let r = 0; r < 3; r++) {
    const root = new Node();
    for (let i = 0; i < 3; i++) mesh(root, null);
    roots.push(root);
  }
  return { scene, roots, meshes };
}

const lists = (c: SceneCollector) => ({ statics: [...c.staticLists].map(([key, list]) => [key, list.map((m) => m.name)]), dynamic: c.dynamic.map((m) => m.name) });

/** One frame as the renderer walks it. */
function frame(c: SceneCollector, scene: Node, roots: Node[]) {
  c.begin();
  Node.changeEpoch++;
  scene.updateVisibleMatrixWorldAndVisitChildrenCached(c.visit, c.replay, c.visitRun);
  for (const root of roots) root.updateVisibleMatrixWorldAndVisitSettled(c.visit, isMesh, false, c.visitRun);
  c.end();
}

/** The long way: every visible mesh looked at. */
function plainFrame(c: SceneCollector, scene: Node, roots: Node[]) {
  c.begin();
  scene.traverseVisible(c.visit);
  for (const root of roots) root.traverseVisible(c.visit);
  c.end();
}

describe('SceneCollector', () => {
  it('lists the shadow-only parts that cast, switched on and off while nothing moves', () => {
    const { scene, roots, meshes } = world();
    const caster = meshes[0], onRoot = meshes[meshes.length - 1];
    caster.shadowOnly = onRoot.shadowOnly = true;
    caster.castShadow = true;
    const fast = new SceneCollector(device), names = () => fast.shadowOnly.map((m) => m.name);
    for (let i = 0; i < 3; i++) frame(fast, scene, roots);
    expect(names()).toEqual([caster.name]);
    onRoot.castShadow = true;
    frame(fast, scene, roots);
    expect(names()).toEqual([caster.name, onRoot.name]);
    caster.castShadow = false;
    frame(fast, scene, roots);
    expect(names()).toEqual([onRoot.name]);
    expect(fast.dynamic).not.toContain(caster);
  });

  it('gives the lists the long way gives, whatever changes between frames', () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const { scene, roots, meshes } = world();
    const quick = new SceneCollector(device), plain = new SceneCollector(device);
    const pick = <T>(from: T[]) => from[Math.floor(random() * from.length)];
    const changes: ((m: Mesh) => void)[] = [
      (m) => { m.material.visible = !m.material.visible; },
      (m) => { m.material.transparent = !m.material.transparent; },
      (m) => { m.static = !m.static; },
      (m) => { m.bundleGroup = pick(['room0', 'room1', 'shared', 'other']); },
      (m) => { m.skin = m.skin ? null : ({} as Skin); },
      (m) => { m.instances = m.instances ? null : ({} as Instances); },
      (m) => { m.material = random() < 0.5 ? new Material() : pick(meshes).material; },
      (m) => { m.material.setTexture('map', texture(random() < 0.5 ? device : lostDevice)); },
      (m) => { m.visible = !m.visible; },
      (m) => { m.position.x += 1; },
      (m) => { m.parent!.visible = !m.parent!.visible; },
      (m) => { const parent = m.parent!; parent.remove(m); parent.add(m); },
    ];
    let looked = 0, frames = 0;
    const visit = quick.visit;
    Object.assign(quick, { visit: (node: Node) => { looked++; visit(node); } });
    for (let step = 0; step < 3000; step++) {
      if (random() < 0.2) pick(changes)(pick(meshes));
      for (const root of roots) root.settleMatrixWorld();
      looked = 0;
      frame(quick, scene, roots);
      plainFrame(plain, scene, roots);
      expect(lists(quick)).toEqual(lists(plain));
      // The scene itself is always visited.
      if (looked <= 1) frames++;
    }
    expect(frames).toBeGreaterThan(500);
  });

  it('keeps a room sorted while a texture animates on the same device', () => {
    const { scene, roots, meshes } = world(), c = new SceneCollector(device);
    for (let i = 0; i < 4; i++) frame(c, scene, roots);
    const before = Material.collectChanges;
    meshes[0].material.setTexture('map', texture(device));
    expect(Material.collectChanges).toBe(before);
    meshes[0].material.setTexture('map', texture(lostDevice));
    expect(Material.collectChanges).toBe(before + 1);
    frame(c, scene, roots);
    expect(c.staticLists.get('room0')).not.toContain(meshes[0]);
  });

  it('counts the frames that collect other static lists', () => {
    let seed = 9;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const { scene, roots, meshes } = world(), c = new SceneCollector(device);
    let last = '', changes = -1, same = 0, other = 0;
    for (let i = 0; i < 2000; i++) {
      const mesh = meshes[Math.floor(random() * meshes.length)], act = random();
      if (act < 0.1) mesh.visible = !mesh.visible;
      else if (act < 0.15) mesh.material.transparent = !mesh.material.transparent;
      else if (act < 0.2) mesh.bundleGroup = `room${Math.floor(random() * 4)}`;
      else if (act < 0.25) scene.children[Math.floor(random() * 4)].visible = random() < 0.6;
      frame(c, scene, roots);
      const now = JSON.stringify([...c.staticLists].map(([key, list]) => [key, list.map((m) => m.name)]).sort());
      if (now !== last) { expect(c.staticChanges).not.toBe(changes); other++; }
      else { expect(c.staticChanges).toBe(changes); same++; }
      last = now;
      changes = c.staticChanges;
    }
    expect(Math.min(same, other)).toBeGreaterThan(50);
  });
});
