/**
 * Last frame's model matrices, staged for motion vectors: an object that
 * stands still is skipped, and the staged data must come out the same.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Geometry } from '@gpu/scene/Geometry';
import { Material } from '@gpu/scene/Material';
import { Mesh } from '@gpu/scene/Mesh';
import { isSkinnable } from '@gpu/render/GpuSkinner';
import { Renderer } from '@gpu/render/Renderer';
import { StaticBundles } from '@gpu/render/StaticBundles';

const freshPlace = () => ({ mesh: null as Mesh | null, worldVersion: -1, settled: -1, motion: null as object | null, motionOf: null as object | null });

/** Only the parts of a renderer notePreviousModel reads. */
function history(slots: number) {
  const renderer = Object.create(Renderer.prototype);
  Object.assign(renderer, { previousModels: new WeakMap(), motionModelData: new Float32Array(slots * 16), motionFrame: 0, motionFirst: Infinity, motionLast: -1 });
  return renderer;
}

/** The long way: every matrix copied and compared every frame. */
class Plain {
  readonly staged: Float32Array;
  models = new Map<Mesh, { frame: number; matrix: Float32Array }>();
  constructor(slots: number) { this.staged = new Float32Array(slots * 16); }
  note(mesh: Mesh, slot: number, frame: number): boolean {
    const current = Float32Array.from(mesh.matrixWorld.elements), last = this.models.get(mesh);
    const previous = last && last.frame === frame - 1 ? last.matrix : current;
    this.staged.set(previous, slot * 16);
    this.models.set(mesh, { frame, matrix: current });
    return current.some((v, i) => v !== previous[i]);
  }
}

describe('previous model matrices', () => {
  it('match the long way as meshes move, rest, hide, swap places and change cameras', () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const SLOTS = 12, renderer = history(SLOTS), uploaded = new Float32Array(SLOTS * 16);
    const meshes = Array.from({ length: SLOTS }, () => new Mesh(new Geometry(), new Material()));
    const places = meshes.map(freshPlace);
    // Two cameras, each with a history of its own, sharing the staged data.
    const views = [0, 1].map(() => ({ models: new WeakMap(), frame: 0, plain: new Plain(SLOTS) }));
    let quiet = 0;
    for (let step = 0; step < 1500; step++) {
      for (const mesh of meshes) {
        if (random() < 0.05) mesh.position.x += random();
        mesh.updateMatrixWorld();
      }
      if (random() < 0.05) meshes.reverse();
      const view = views[random() < 0.1 ? 1 : 0], other = views[view === views[0] ? 1 : 0];
      renderer.previousModels = view.models;
      renderer.motionFrame = view.frame;
      view.plain.staged.set(other.plain.staged);
      const shown = random() < 0.1 ? 5 : SLOTS;
      for (let slot = 0; slot < shown; slot++) {
        const mesh = meshes[slot], place = places[slot];
        if (place.mesh !== mesh || place.worldVersion !== mesh.worldVersion) { place.settled = -1; place.motionOf = null; }
        place.mesh = mesh;
        place.worldVersion = mesh.worldVersion;
        expect(renderer.notePreviousModel(mesh, slot, place)).toBe(view.plain.note(mesh, slot, view.frame));
      }
      if (renderer.motionLast < 0) quiet++;
      else {
        const from = renderer.motionFirst * 16, to = (renderer.motionLast + 1) * 16;
        uploaded.set(renderer.motionModelData.subarray(from, to), from);
      }
      renderer.motionFirst = Infinity;
      renderer.motionLast = -1;
      other.plain.staged.set(view.plain.staged);
      expect(renderer.motionModelData).toEqual(view.plain.staged);
      expect(uploaded).toEqual(view.plain.staged);
      view.frame++;
    }
    expect(quiet).toBeGreaterThan(100);
  });
});

describe('checks kept until something changes', () => {
  it('asks a geometry for its skin streams again after they change', () => {
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32Array(9), 3);
    expect(isSkinnable(geometry)).toBe(false);
    geometry.setAttribute('skinIndex', new Float32Array(12), 4);
    geometry.setAttribute('skinWeight', new Float32Array(12), 4);
    expect(isSkinnable(geometry)).toBe(true);
    geometry.deleteAttribute('skinWeight');
    expect(isSkinnable(geometry)).toBe(false);
  });

  it('walks bundled meshes in full only after one of them changed', () => {
    const tokens = new Map<Mesh, object>();
    let asked = 0;
    const recorder = {
      drawToken: (mesh: Mesh) => { asked++; const known = tokens.get(mesh) ?? {}; tokens.set(mesh, known); return known; },
      drawFormat: () => 'f', materialIndex: () => 0, touchGeometry: () => {}, sortKey: () => 0, writeObject: () => {},
      localSphere: (mesh: Mesh) => mesh.geometry.computeBoundingSphere(),
      createEncoder: () => ({ finish: () => ({}) }) as unknown as GPURenderBundleEncoder,
      recordDraw: () => 'drawn' as const,
    };
    const bundles = new StaticBundles();
    const meshes = Array.from({ length: 6 }, () => new Mesh(new Geometry(), new Material()));
    const frame = () => {
      const reassigned = bundles.sync(new Map([['near', meshes.slice(0, 3)], ['far', meshes.slice(3)]]), recorder);
      const walked = asked > 0;
      bundles.record(recorder, []);
      asked = 0;
      return { reassigned, walked };
    };
    const settle = () => { for (let i = 0; i < 3; i++) frame(); expect(frame()).toEqual({ reassigned: false, walked: false }); };
    expect(frame().reassigned).toBe(true);
    settle();
    const same = meshes[1].material;
    meshes[1].material = same;
    expect(frame().walked).toBe(false);
    for (const change of [
      () => { meshes[1].material = new Material(); }, () => { meshes[4].geometry = new Geometry(); },
      () => { meshes[0].overlay = true; }, () => { meshes[5].topology = 'line-list'; },
    ]) {
      change();
      expect(frame()).toEqual({ reassigned: false, walked: true });
      settle();
    }
    for (const change of [() => meshes[2].markStaticChanged(), () => { meshes.pop(); }, () => { meshes.push(new Mesh(new Geometry(), new Material())); }, () => { meshes.reverse(); }]) {
      change();
      expect(frame().reassigned).toBe(true);
      settle();
    }
  });
});
