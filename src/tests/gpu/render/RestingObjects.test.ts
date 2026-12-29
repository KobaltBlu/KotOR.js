/**
 * Transparent objects at rest out of view are passed over without a look.
 * What is found in view, and the motion history of every object, must be what
 * looking at each of them every frame gives.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Frustum, Matrix4, Sphere, Vector3 } from '@math';
import type { Dangly } from '@gpu/scene/Dangly';
import type { Instances } from '@gpu/scene/Instances';
import type { Skin } from '@gpu/scene/Skin';
import { Geometry } from '@gpu/scene/Geometry';
import { Material } from '@gpu/scene/Material';
import { Mesh } from '@gpu/scene/Mesh';
import { restingChanges } from '@gpu/scene/restingChanges';
import { FrustumPlanes, meshBoundingSphere } from '@gpu/render/Culling';
import { Renderer } from '@gpu/render/Renderer';
import { RestingObjects } from '@gpu/render/RestingObjects';

function randomFrom(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const frustumTo = (angle: number) => {
  const view = new Matrix4().lookAt(new Vector3(), new Vector3(Math.cos(angle), Math.sin(angle), 0), new Vector3(0, 0, 1)).invert();
  return new Frustum().setFromProjectionMatrix(new Matrix4().makePerspective(-0.05, 0.05, 0.05, -0.05, 0.1, 100).multiply(view));
};

/** A small triangle round the mesh's origin. */
const triangle = (size = 0.2) => new Geometry().setAttribute('position', new Float32Array([-size, 0, 0, size, 0, 0, 0, size, 0]), 3);

function meshAt(x: number, y: number, transparent = true): Mesh {
  const material = new Material();
  material.transparent = transparent;
  const mesh = new Mesh(triangle(), material);
  mesh.position.set(x, y, 0);
  mesh.updateMatrixWorld();
  return mesh;
}

describe('FrustumPlanes', () => {
  it('sees what the frustum sees, whichever plane is tried first', () => {
    const random = randomFrom(3), planes = new FrustumPlanes(), seen = [0, 0];
    for (let i = 0; i < 4000; i++) {
      const frustum = frustumTo(random() * 7);
      planes.set(frustum);
      const sphere = new Sphere(new Vector3(random() * 60 - 30, random() * 60 - 30, random() * 20 - 10), random() * 4);
      const inView = frustum.intersectsSphere(sphere), plane = planes.outside(sphere, i % 6);
      expect(plane < 0).toBe(inView);
      if (!inView) expect(frustum.planes[plane].distanceToPoint(sphere.center)).toBeLessThan(-sphere.radius);
      seen[inView ? 1 : 0]++;
    }
    expect(Math.min(...seen)).toBeGreaterThan(400);
  });
});

/** The first pass of Renderer.prepareObjects over a frame's objects, with or without anything at rest. */
class Pass {
  readonly renderer: any;
  readonly resting = new RestingObjects();
  private readonly places: any[] = [];
  private readonly planes = new FrustumPlanes();
  constructor(slots: number, readonly rest: boolean) {
    this.renderer = Object.create(Renderer.prototype);
    Object.assign(this.renderer, { previousModels: new WeakMap(), motionModelData: new Float32Array(slots * 16), motionFrame: 0, motionFirst: Infinity, motionLast: -1, resting: this.resting });
  }

  frame(meshes: Mesh[], frustum: Frustum, view: { models: WeakMap<Mesh, any>; frame: number }) {
    const { renderer, resting, planes, places } = this;
    renderer.previousModels = view.models;
    renderer.motionFrame = view.frame;
    planes.set(frustum);
    if (places.length > meshes.length) places.length = meshes.length;
    if (this.rest) resting.begin(meshes.length, view.models, view.frame, true);
    const drawn: string[] = [];
    meshes.forEach((mesh, i) => {
      if (this.rest && resting.rests(i, mesh, planes)) return;
      const place = places[i] ??= { mesh: null, worldVersion: -1, settled: -1, motion: null, motionOf: null };
      if (place.mesh !== mesh || place.worldVersion !== mesh.worldVersion || mesh.matrixWorldAutoUpdate !== true) { place.settled = -1; place.motionOf = null; }
      place.mesh = mesh;
      place.worldVersion = mesh.worldVersion;
      const world = meshBoundingSphere(mesh, mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere(), new Sphere());
      const moved = renderer.notePreviousModel(mesh, i, place), outside = planes.outside(world);
      if (outside >= 0 && mesh.material.transparent) {
        if (this.rest && place.settled === mesh.worldVersion) resting.rest(i, mesh, world, outside, place.motion);
        return;
      }
      drawn.push(`${mesh.name} ${outside < 0} ${moved} ${Array.from(renderer.motionModelData.subarray(i * 16, i * 16 + 16))}`);
    });
    return drawn;
  }
}

describe('RestingObjects', () => {
  it('gives what looking at every object gives, whatever they do', () => {
    const random = randomFrom(11), SLOTS = 40;
    const all = Array.from({ length: SLOTS }, (_, i) => {
      const mesh = meshAt(Math.cos(i) * 10, Math.sin(i) * 10, i % 5 !== 0);
      mesh.name = `m${i}`;
      return mesh;
    });
    const quick = new Pass(SLOTS, true), plain = new Pass(SLOTS, false);
    // Two cameras now and then, each with a history of its own.
    const views = [0, 1].map(() => ({ quick: new WeakMap<Mesh, any>(), plain: new WeakMap<Mesh, any>(), frame: 0 }));
    const hidden = new Set<Mesh>();
    let rested = 0, movedWhenSolid = 0;
    for (let step = 0; step < 3000; step++) {
      for (let n = 0; n < 2; n++) {
        const mesh = all[Math.floor(random() * SLOTS)], act = random();
        if (act < 0.1) { if (!hidden.delete(mesh)) hidden.add(mesh); }
        else if (act < 0.2) mesh.position.x += random() - 0.5;
        else if (act < 0.25) mesh.material.transparent = !mesh.material.transparent;
        else if (act < 0.3) { mesh.position.y += 0.5; if (mesh.material.transparent) movedWhenSolid++; mesh.material.transparent = false; }
        else if (act < 0.32) { (mesh.geometry.getAttribute('position')!.array as Float32Array)[0] = -random() * 12; mesh.geometry.markDataChanged(); }
        else if (act < 0.34) mesh.geometry = triangle(random() * 5);
        else if (act < 0.36) { mesh.material = new Material(); mesh.material.transparent = random() < 0.8; }
      }
      for (const mesh of all) mesh.updateMatrixWorld();
      const meshes = all.filter((mesh) => !hidden.has(mesh)), frustum = frustumTo(step * 0.02);
      const view = views[random() < 0.05 ? 1 : 0];
      expect(quick.frame(meshes, frustum, { models: view.quick, frame: view.frame })).toEqual(plain.frame(meshes, frustum, { models: view.plain, frame: view.frame }));
      view.frame++;
      rested += quick.resting.count;
    }
    expect(rested / 3000).toBeGreaterThan(5);
    expect(movedWhenSolid).toBeGreaterThan(20);
  });

  it('keeps the history of one that moves into view as it takes another place', () => {
    const results = [true, false].map((rest) => {
      const pass = new Pass(2, rest), models = new WeakMap<Mesh, any>(), frustum = frustumTo(0);
      const [first, second] = [meshAt(10, 0), meshAt(-10, 0)];
      let frame = 0;
      for (; frame < 4; frame++) pass.frame([first, second], frustum, { models, frame });
      expect(pass.resting.count).toBe(rest ? 1 : 0);
      second.position.x = 8;
      second.updateMatrixWorld();
      // Another takes its old place, so the list is no shorter.
      const drawn = pass.frame([second, meshAt(12, 0)], frustum, { models, frame });
      expect(pass.renderer.motionModelData[12]).toBe(-10); // where it stood last frame
      return drawn;
    });
    expect(results[0]).toEqual(results[1]);
    expect(results[0][0]).toContain(' true '); // it moved
  });

  /** A mesh behind the camera, at rest. */
  function resting(mesh = meshAt(-10, 0)) {
    const objects = new RestingObjects(), planes = new FrustumPlanes(), frustum = frustumTo(0);
    planes.set(frustum);
    let frame = 0;
    const look = () => {
      objects.begin(1, null, frame++, true);
      if (objects.rests(0, mesh, planes)) return 'rests';
      const world = meshBoundingSphere(mesh, mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere(), new Sphere());
      objects.rest(0, mesh, world, planes.outside(world), null);
      return 'looked at';
    };
    look();
    return { mesh, objects, look };
  }

  it('looks again once anything the object is drawn from changes', () => {
    const { mesh, look } = resting();
    expect(look()).toBe('rests');
    const changes: (() => void)[] = [
      () => { mesh.geometry = triangle(); },
      () => { mesh.geometry.markDataChanged(); },
      () => { mesh.geometry.setAttribute('position', new Float32Array(9), 3); },
      () => { mesh.material = Object.assign(new Material(), { transparent: true }); },
      () => { mesh.position.x -= 1; mesh.updateMatrixWorld(); },
      () => { mesh.dangly = {} as Dangly; },
    ];
    for (const change of changes) {
      change();
      expect(look()).toBe('looked at');
      expect(look()).toBe('rests');
    }
    for (const change of [() => { mesh.instances = {} as Instances; }, () => { mesh.instances = null; mesh.skin = {} as Skin; }, () => { mesh.skin = null; mesh.material.transparent = false; }]) {
      change();
      expect(look()).toBe('looked at');
      expect(look()).toBe('looked at'); // and not left to rest again
    }
  });

  it('never leaves one whose matrix is written by hand to rest', () => {
    const mesh = meshAt(-10, 0);
    const { look } = resting(mesh);
    mesh.matrixWorldAutoUpdate = false;
    expect(look()).toBe('looked at');
    expect(look()).toBe('looked at');
  });

  it('stops leaving a geometry that keeps changing to rest, so that it wakes no others', () => {
    const { mesh, look } = resting();
    for (let i = 0; i < 10; i++) { mesh.geometry.markDataChanged(); look(); }
    const { count } = restingChanges;
    for (let i = 0; i < 10; i++) { mesh.geometry.markDataChanged(); expect(look()).toBe('looked at'); }
    expect(restingChanges.count).toBe(count);
  });

  it('forgets objects past the end of a shorter frame, and all when their places moved', () => {
    const { objects, look } = resting();
    expect(objects.count).toBe(1);
    objects.begin(0, null, 9, true);
    expect(objects.count).toBe(0);
    look();
    expect(look()).toBe('rests');
    objects.begin(1, null, 10, false);
    expect(objects.count).toBe(0);
  });
});
