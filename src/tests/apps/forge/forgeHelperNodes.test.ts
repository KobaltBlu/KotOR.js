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
  test("waypoint helper bounds frame the cone above the ground", async () => {
    const wp = new ForgeWaypoint();
    wp.container.position.set(10, 20, 0);
    await wp.load();
    expect(wp.container.getObjectByName("waypoint-helper")?.userData.forgeGameObject).toBe(wp);
    expect(wp.box.min.toArray()).toEqual([9.8, 19.8, 0]);
    expect(wp.box.max.x).toBeCloseTo(10.2);
    expect(wp.box.max.z).toBeCloseTo(0.6);
    expect(wp.gpuMarkers()).toHaveLength(1);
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
    expect(store.box.max.z).toBeCloseTo(0.65);
    const sound = new ForgeSound();
    sound.maxDistance = 4;
    await sound.load();
    expect(sound.box.min.toArray()).toEqual([-4, -4, -4]);
    await sound.load();
    expect(sound.container.children.filter((c) => c.name === "sound-radius-helper")).toHaveLength(1);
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
