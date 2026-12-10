import { describe, expect, test, jest } from "@jest/globals";

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => false,
    readFile: jest.fn(),
    writeFile: jest.fn(),
    readdir: jest.fn(async () => []),
    exists: jest.fn(async () => false),
  },
}));
jest.mock("@apps/forge/states/ForgeState", () => ({
  ForgeState: {
    project: undefined as unknown,
    getProject: (): undefined => undefined,
  },
}));

jest.mock("@apps/forge/KotOR", () => {
  const { GFFObject } = jest.requireActual("@core/resource/GFFObject") as typeof import("@core/resource/GFFObject");
  const { GFFField } = jest.requireActual("@core/resource/GFFField") as typeof import("@core/resource/GFFField");
  const { GFFStruct } = jest.requireActual("@core/resource/GFFStruct") as typeof import("@core/resource/GFFStruct");
  const { GFFDataType } = jest.requireActual("@core/enums/resource/GFFDataType") as typeof import("@core/enums/resource/GFFDataType");
  const { CExoLocString } = jest.requireActual("@core/resource/CExoLocString") as typeof import("@core/resource/CExoLocString");
  const { ApplicationProfile } = jest.requireActual("@core/utility/ApplicationProfile") as typeof import("@core/utility/ApplicationProfile");
  const { GameEngineType } = jest.requireActual("@core/enums/engine/GameEngineType") as typeof import("@core/enums/engine/GameEngineType");
  const { ModuleCreatureArmorSlot } = jest.requireActual("@core/enums/module/ModuleCreatureArmorSlot") as typeof import("@core/enums/module/ModuleCreatureArmorSlot");
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as typeof import("@core/resource/ResourceTypes");
  const Gpu = jest.requireActual("@gpu");
  return {
    Gpu,
    GFFObject,
    GFFField,
    GFFStruct,
    GFFDataType,
    CExoLocString,
    ApplicationProfile,
    GameEngineType,
    ModuleCreatureArmorSlot,
    ResourceTypes,
  };
});

import { ForgeWaypoint } from "@apps/forge/module-editor/ForgeWaypoint";
import { ForgeStore } from "@apps/forge/module-editor/ForgeStore";
import { ForgeSound } from "@apps/forge/module-editor/ForgeSound";
import { ForgeTrigger } from "@apps/forge/module-editor/ForgeTrigger";
import { ForgeCamera } from "@apps/forge/module-editor/ForgeCamera";
import { Vector3 } from "@math";

describe("Forge editor helpers on native scene nodes", () => {
  test("waypoint helper bounds frame the pin above the ground", async () => {
    const wp = new ForgeWaypoint();
    wp.container.position.set(10, 20, 0);
    await wp.load();
    expect(wp.container.getObjectByName("waypoint-helper")?.userData.forgeGameObject).toBe(wp);
    expect(wp.box.min.x).toBeCloseTo(9.7);
    expect(wp.box.min.y).toBeCloseTo(19.7);
    expect(wp.box.min.z).toBeCloseTo(0);
    expect(wp.box.max.x).toBeCloseTo(10.3);
    expect(wp.box.max.z).toBeCloseTo(0.8);
    // The pin turns to the viewport camera, so there is none without one.
    expect(wp.gpuMarkers()).toHaveLength(0);
  });

  test("waypoint pin stands on its point, square to the camera, in its map note style", async () => {
    const Gpu = (jest.requireMock("@apps/forge/KotOR") as { Gpu: typeof import("@gpu") }).Gpu;
    const camera = new Gpu.Group();
    camera.position.set(10, 0, 0);
    camera.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    const wp = new ForgeWaypoint();
    wp.setContext({ currentCamera: camera });
    wp.container.position.set(1, 2, 3);
    await wp.load();
    const [pin] = wp.gpuMarkers();
    expect(pin.key).toBe(wp);
    expect(pin.shape).toEqual({ kind: "quad", width: expect.any(Number), height: 0.8, originY: 0 });
    const m = Array.from(pin.matrix!);
    expect(m.slice(12, 15)).toEqual([1, 2, 3]);
    // Its face (+Z) points the way the camera looks back from.
    camera.updateWorldMatrix(true, false);
    const back = camera.matrixWorld.elements;
    expect(m[8]).toBeCloseTo(back[8]);
    expect(m[9]).toBeCloseTo(back[9]);
    expect(m[10]).toBeCloseTo(back[10]);
    const plain = pin.image;
    wp.hasMapNote = true;
    expect(wp.gpuMarkers()[0].image).not.toBe(plain);
  });

  test("camera draws a pickable lens box at its height", async () => {
    const camera = new ForgeCamera();
    camera.cameraID = 3;
    camera.height = 2;
    camera.container.position.set(5, 6, 0);
    await camera.load();
    const markers = camera.gpuMarkers();
    expect(markers).toHaveLength(1);
    expect(markers[0].key).toBe(camera);
    expect(markers[0].pickable).not.toBe(false);
    expect(markers[0].shape).toEqual({ kind: "box", x: 0.5, y: 0.5, z: 0.5 });
    const m = Array.from(markers[0].matrix!);
    // Centred on the authored camera, which rides the pitched container at its height.
    const lens = camera.perspectiveCamera.getWorldPosition(new Vector3());
    expect(m[12]).toBeCloseTo(lens.x);
    expect(m[13]).toBeCloseTo(lens.y);
    expect(m[14]).toBeCloseTo(lens.z);
    camera.container.visible = false;
    expect(camera.gpuMarkers()).toHaveLength(0);
  });

  test("store and sound helpers size their bounds", async () => {
    const store = new ForgeStore();
    await store.load();
    expect(store.box.max.z).toBeCloseTo(0.8);
    const sound = new ForgeSound();
    sound.maxDistance = 30;
    sound.elevation = 2;
    await sound.load();
    // The emitter, where the game plays it (raised by Elevation), not its 30 m range.
    expect(sound.box.min.x).toBeCloseTo(-0.3);
    expect(sound.box.max.x).toBeCloseTo(0.3);
    expect(sound.box.min.z).toBeCloseTo(1.7);
    expect(sound.box.max.z).toBeCloseTo(2.3);
    await sound.load();
    expect(sound.container.children.filter((c) => c.name === "sound-helper")).toHaveLength(1);
  });

  test("sound shows a speaker icon at its height, square to the camera, greyed while inactive", async () => {
    const Gpu = (jest.requireMock("@apps/forge/KotOR") as { Gpu: typeof import("@gpu") }).Gpu;
    const sound = new ForgeSound();
    sound.active = true;
    sound.positional = true;
    sound.elevation = 1.5;
    sound.container.position.set(3, 4, 0);
    await sound.load();
    sound.container.updateMatrixWorld(true);
    // It turns to the viewport camera, so there is none without one.
    expect(sound.gpuMarkers()).toHaveLength(0);
    sound.setContext({ currentCamera: new Gpu.Group() });
    const [icon, ...rest] = sound.gpuMarkers();
    expect(rest).toHaveLength(0);
    expect(icon.key).toBe(sound);
    expect(icon.image).toEqual(expect.any(String));
    expect(icon.shape).toEqual({ kind: "quad", width: 0.6, height: 0.6, originY: 0.5 });
    expect(Array.from(icon.matrix!).slice(12, 15)).toEqual([3, 4, 1.5]);
    expect(icon.color).toBe(0xffffff);
    sound.active = false;
    expect(sound.gpuMarkers()[0].color).toBeLessThan(0xffffff);
    sound.container.visible = false;
    expect(sound.gpuMarkers()).toHaveLength(0);
  });

  test("sound range rings follow how it is heard", async () => {
    const Gpu = (jest.requireMock("@apps/forge/KotOR") as { Gpu: typeof import("@gpu") }).Gpu;
    const segments = (sound: ForgeSound, selected = false) => {
      let count = 0;
      sound.gpuOutline({ segment: () => { count++; }, loop: (points: unknown[]) => { count += points.length; } } as never, selected);
      return count;
    };
    const sound = new ForgeSound();
    sound.setContext({ currentCamera: new Gpu.Group() });
    sound.active = true;
    sound.minDistance = 2;
    sound.maxDistance = 10;
    await sound.load();
    sound.container.updateMatrixWorld(true);
    // Heard all over the area: nothing to draw, but a ring around the icon once selected.
    sound.positional = false;
    expect(segments(sound)).toBe(0);
    const ring = segments(sound, true);
    expect(ring).toBeGreaterThan(0);
    // Heard from a place: its min and max rings, and once selected the max sphere and the icon ring.
    sound.positional = true;
    const placed = segments(sound);
    expect(placed).toBe(ring * 2);
    expect(segments(sound, true)).toBe(ring * 5);
    // The random-position box, only while selected.
    sound.randomPosition = true;
    sound.randomRangeX = 3;
    sound.randomRangeY = 1;
    expect(segments(sound)).toBe(placed);
    expect(segments(sound, true)).toBe(ring * 5 + 4);
    expect(sound.hearingRange()).toEqual({ min: 2, max: 10 });
  });

  test("trigger polygon triangulates without three and bounds its vertices", async () => {
    const trigger = new ForgeTrigger();
    trigger.vertices = [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(4, 4, 0), new Vector3(2, 1, 0), new Vector3(0, 4, 0)];
    await trigger.load();
    expect(trigger.polygon.index).toHaveLength(9);
    expect(trigger.box.max.toArray()).toEqual([4, 4, 0]);
    trigger.addVertex(new Vector3(-1, -1, 0));
    expect(trigger.polygon.index.length).toBeGreaterThan(9);
    expect(trigger.box.min.x).toBe(-1);
    trigger.showVertexHelpers(true);
    expect(trigger.vertexHelpers).toHaveLength(6);
    expect(trigger.vertexHelpers[2].userData.vertexIndex).toBe(2);
  });
});
