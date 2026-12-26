import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const model = (name: string) => {
  const { Gpu } = jest.requireMock("@apps/forge/KotOR") as any;
  const node = new Gpu.Node();
  node.name = name;
  node.dispose = jest.fn(() => node.removeFromParent());
  return node;
};

/** Model loads waiting for the test to finish them, in the order they were asked for. */
const loads: { name: string; finish: () => void }[] = [];

jest.mock("@apps/forge/states/ForgeState", () => ({
  ForgeState: { hasGameData: true, addEventListener: () => undefined, removeEventListener: () => undefined },
}));
jest.mock("@apps/forge/ProjectFileSystem", () => ({ ProjectFileSystem: {} }));
jest.mock("@apps/forge/settings/forgeEditorsSettings", () => ({
  forgeBlueprintsSettings: { get: () => ({ show3DPreview: true }) },
}));
jest.mock("@apps/forge/KotOR", () => ({
  Gpu: jest.requireActual("@gpu"),
  GFFObject: (jest.requireActual("@core/resource/GFFObject") as any).GFFObject,
  GFFField: (jest.requireActual("@core/resource/GFFField") as any).GFFField,
  GFFStruct: (jest.requireActual("@core/resource/GFFStruct") as any).GFFStruct,
  GFFDataType: (jest.requireActual("@core/enums/resource/GFFDataType") as any).GFFDataType,
  CExoLocString: (jest.requireActual("@core/resource/CExoLocString") as any).CExoLocString,
  ApplicationProfile: { GameKey: "KOTOR" },
  GameEngineType: (jest.requireActual("@core/enums/engine/GameEngineType") as any).GameEngineType,
  ResourceTypes: (jest.requireActual("@core/resource/ResourceTypes") as any).ResourceTypes,
}));
jest.mock("@apps/forge/helpers/forgeModels", () => ({
  emptyForgeModel: () => model("empty"),
  loadForgeModel: (_context: unknown, name: string) =>
    new Promise((resolve) => loads.push({ name, finish: () => resolve(model(name)) })),
}));
jest.mock("@apps/forge/module-editor/itemModel", () => ({
  itemModelName: (_item: unknown, variation: number) => `item_${variation}`,
}));

import { attachUtxModelPreview } from "@apps/forge/helpers/utxPreview3D";
import { ForgeItem } from "@apps/forge/module-editor/ForgeItem";
import * as KotOR from "@apps/forge/KotOR";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeRenderer(): any {
  const scene = new KotOR.Gpu.Node();
  return {
    scene,
    attachObject: (object: KotOR.Gpu.Node) => { scene.add(object); },
    detachObject: (object: KotOR.Gpu.Node) => { object.removeFromParent(); },
  };
}

function makeItem(variation: number): ForgeItem {
  const item = new ForgeItem();
  item.baseItem = 1;
  item.modelVariation = variation;
  item.loadBaseItem = () => undefined as any;
  item.updateBoundingBox = () => undefined;
  return item;
}

function modelsIn(scene: KotOR.Gpu.Node): string[] {
  const names: string[] = [];
  scene.traverse((node) => { if (/^item_\d+$/.test(node.name)) names.push(node.name); });
  return names;
}

const finish = async (name: string) => {
  const index = loads.findIndex((load) => load.name === name);
  loads.splice(index, 1)[0].finish();
  await settle();
};

beforeEach(() => { loads.length = 0; });

describe("blueprint preview", () => {
  test("undo puts the restored blueprint in place of the old one", async () => {
    const ui = makeRenderer();
    const before = makeItem(1);
    void attachUtxModelPreview(ui, before);
    await finish("item_1");
    expect(modelsIn(ui.scene)).toEqual(["item_1"]);
    const old = before.model;

    void attachUtxModelPreview(ui, makeItem(2));
    await settle();
    expect(modelsIn(ui.scene)).toEqual(["item_1"]);
    await finish("item_2");
    expect(modelsIn(ui.scene)).toEqual(["item_2"]);
    expect(old.dispose).toHaveBeenCalled();
  });

  test("two quick undos show only the last, whichever loads first", async () => {
    for (const order of [["item_2", "item_3"], ["item_3", "item_2"]]) {
      const ui = makeRenderer();
      void attachUtxModelPreview(ui, makeItem(1));
      await finish("item_1");
      void attachUtxModelPreview(ui, makeItem(2));
      void attachUtxModelPreview(ui, makeItem(3));
      for (const name of order) await finish(name);
      expect(modelsIn(ui.scene)).toEqual(["item_3"]);
    }
  });

  test("showing the same blueprint again keeps one model", async () => {
    const ui = makeRenderer();
    const item = makeItem(1);
    void attachUtxModelPreview(ui, item);
    await finish("item_1");
    void attachUtxModelPreview(ui, item);
    await finish("item_1");
    expect(modelsIn(ui.scene)).toEqual(["item_1"]);
  });

  test("a model changed again while loading leaves one model", async () => {
    for (const order of [["item_4", "item_5"], ["item_5", "item_4"]]) {
      const item = makeItem(4);
      const first = item.loadModel();
      item.modelVariation = 5;
      const second = item.loadModel();
      for (const name of order) await finish(name);
      expect(modelsIn(item.container)).toEqual(["item_5"]);
      expect(await first).toBe(item.model);
      expect(await second).toBe(item.model);
      expect(item.modelLoading).toBe(false);
    }
  });
});
