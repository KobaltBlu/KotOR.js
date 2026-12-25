/**
 * @jest-environment node
 *
 * An animated texture steps to its next frame by putting another texture in
 * the same slot. That needs another bind group and nothing else, and frames
 * that come round again have theirs already.
 */
import { describe, expect, it } from "@jest/globals";
import { Geometry } from "@gpu/scene/Geometry";
import { Material } from "@gpu/scene/Material";
import { Mesh } from "@gpu/scene/Mesh";
import { Renderer } from "@gpu/render/Renderer";

const texture = (name: string) => ({ name, createView: (d: any) => `${name}:${d.dimension ?? "whole"}` }) as any;

describe("Material.textureSlotsVersion", () => {
  it("stands while a slot only gets another texture", () => {
    const material = new Material().setTexture("map", { texture: texture("a"), dimension: "2d" });
    const { textureSlotsVersion: slots, textureVersion: version } = material;
    material.setTexture("map", { texture: texture("b"), dimension: "2d" });
    material.setTexture("map", { texture: texture("c") }); // 2d is the default
    expect(material.textureSlotsVersion).toBe(slots);
    expect(material.textureVersion).toBe(version + 2);
  });

  it("changes with a new, dropped or differently shaped slot, and with edits in place", () => {
    const material = new Material().setTexture("map", { texture: texture("a"), dimension: "2d" });
    let last = material.textureSlotsVersion;
    const changes = (act: () => void) => { act(); expect(material.textureSlotsVersion).toBeGreaterThan(last); last = material.textureSlotsVersion; };
    changes(() => material.setTexture("map", { texture: texture("a"), dimension: "cube" }));
    changes(() => material.setTexture("bumpMap", { texture: texture("b") }));
    changes(() => material.setTexture("bumpMap", null));
    changes(() => { material.textures.get("map")!.dimension = "3d"; material.markTexturesChanged(); });
    const map = material.textures.get("map")!;
    changes(() => { map.dimension = "2d"; material.setTexture("map", map); });
  });
});

/** Just what drawState and textureGroup read of a renderer. */
function fakeRenderer() {
  const made: any[] = [];
  let rebuilt = 0;
  const renderer: any = Object.assign(Object.create(Renderer.prototype), {
    _sampleCount: 1, sceneNormals: false, samplerRevision: 0, drawStates: new WeakMap(), textureGroups: new WeakMap(),
    formatKey: () => "formats",
    materialSampler: (d: any) => d,
    textureLayout: (_m: Material, slots: string[]) => slots.join(),
    layouts: { get: (key: string) => key },
    device: { createBindGroup: (d: any) => { made.push(d); return d; } },
    rebuildDrawState(mesh: Mesh, formats: string, skinned: boolean) {
      rebuilt++;
      const { material, geometry } = mesh;
      const state = {
        owner: this, skinned, instanced: false, material, materialState: material.stateVersion, textureVersion: material.textureVersion,
        textureSlotsVersion: material.textureSlotsVersion, geometry, geometryRevision: geometry.revision, topology: mesh.topology, formats,
      };
      this.drawStates.set(mesh, state);
      return state;
    },
  });
  return { renderer, made, rebuilt: () => rebuilt };
}

describe("an animated texture's frames", () => {
  const frames = ["a", "b", "c"].map(texture);
  const flip = (material: Material, i: number) => material.setTexture("map", { ...material.textures.get("map")!, texture: frames[i % 3], dimension: "2d" });

  it("make one bind group each, however often they come round", () => {
    const { renderer, made } = fakeRenderer();
    const material = new Material().setTexture("map", { texture: frames[0], dimension: "2d" }).setTexture("bumpMap", { texture: texture("bump") });
    for (let i = 0; i < 12; i++) {
      flip(material, i);
      const group = renderer.textureGroup(material);
      // bumpMap at 0 and 1, map at 2 and 3.
      expect(group.entries[2].resource).toBe(`${frames[i % 3].name}:2d`);
      expect(group.entries[0].resource).toBe("bump:whole");
      expect(renderer.textureGroup(material)).toBe(group);
    }
    expect(made).toHaveLength(3);
    // Another sampler or filtering setting needs new ones.
    material.setTexture("map", { ...material.textures.get("map")!, sampler: { magFilter: "nearest" } });
    renderer.textureGroup(material);
    expect(made).toHaveLength(4);
    renderer.samplerRevision++;
    renderer.textureGroup(material);
    expect(made).toHaveLength(5);
    // And so does another set of slots.
    material.setTexture("bumpMap", null);
    expect(renderer.textureGroup(material).entries).toHaveLength(2);
  });

  it("keep the mesh's draw state, unless a bundle holds the texture", () => {
    const { renderer, rebuilt } = fakeRenderer();
    const material = new Material().setTexture("map", { texture: frames[0], dimension: "2d" });
    const mesh = new Mesh(new Geometry(), material);
    const state = renderer.drawState(mesh);
    for (let i = 1; i < 7; i++) {
      flip(material, i);
      expect(renderer.drawState(mesh)).toBe(state);
    }
    expect(rebuilt()).toBe(1);
    material.setTexture("bumpMap", { texture: texture("bump") });
    expect(renderer.drawState(mesh)).not.toBe(state);

    // A bundle is recorded again when its meshes' states are new ones.
    material.bundled = true;
    const bundled = renderer.drawState(mesh);
    expect(renderer.drawState(mesh)).toBe(bundled);
    flip(material, 7);
    expect(renderer.drawState(mesh)).not.toBe(bundled);
  });
});
