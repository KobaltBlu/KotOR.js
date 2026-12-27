/**
 * @jest-environment node
 *
 * Equip list rows the creature can't use are red; inventory rows holding a
 * newly acquired item are purple with a half-alpha border; the rest keep the
 * defaults.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const gameState: any = {};
jest.mock("@engine/runtime/GameState", () => ({ GameState: gameState }));

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import {
  getItemRowChrome, getItemRowList, getPlainRowChrome, ITEM_ROW_COLOR_PURPLE, ITEM_ROW_COLOR_RED, ITEM_ROW_COLOR_RED_TSL, ITEM_ROW_NEW_BORDER_ALPHA,
} from "@engine/gui/proto-item/itemRowChrome";

describe("item row chrome", () => {
  beforeEach(() => { gameState.GameKey = GameEngineType.KOTOR; });

  it("names the list from the menu's GUI", () => {
    expect(getItemRowList("equip")).toBe("equip");
    expect(getItemRowList("equip_p")).toBe("equip");
    expect(getItemRowList("inventory")).toBe("inventory");
    expect(getItemRowList("inventory_p")).toBe("inventory");
    expect(["container", "container_p"].map(getItemRowList)).toEqual(["container", "container"]);
    expect(["upgradeitems", "upgradeitems_p", "upgradesel_p"].map(getItemRowList)).toEqual(["upgrade", "upgrade", "upgrade"]);
    expect(["chemical_p", "component_p"].map(getItemRowList)).toEqual(["craft", "craft"]);
    expect(getItemRowList("questitem")).toBe("other");
  });

  it("reds equip rows that can't be equipped or conflict", () => {
    for (const canUse of [2, 3]) {
      expect(getItemRowChrome({ equipCanUse: canUse }, "equip")).toEqual({
        border: ITEM_ROW_COLOR_RED, highlight: ITEM_ROW_COLOR_RED, borderAlpha: 1,
      });
    }
    expect(getItemRowChrome({ equipCanUse: 1 }, "equip")).toBeNull();
    expect(getItemRowChrome({ equipCanUse: 0 }, "equip")).toBeNull();
  });

  it("purples new items in the inventory only, equipped ones too", () => {
    const purple = { border: ITEM_ROW_COLOR_PURPLE, highlight: ITEM_ROW_COLOR_PURPLE, borderAlpha: ITEM_ROW_NEW_BORDER_ALPHA };
    expect(getItemRowChrome({ newItem: 1 }, "inventory")).toEqual(purple);
    expect(getItemRowChrome({ equipped: true, node: { newItem: 1 } }, "inventory")).toEqual(purple);
    expect(getItemRowChrome({ newItem: 0 }, "inventory")).toBeNull();
    expect(getItemRowChrome({ newItem: 1 }, "equip")).toBeNull();
    expect(getItemRowChrome({ newItem: 1 }, "other")).toBeNull();
  });

  it("uses TSL's own red, and its own colours in the store", () => {
    expect(getItemRowList("store_p")).toBe("store");
    expect(getItemRowChrome({}, "store")).toBeNull();
    gameState.GameKey = GameEngineType.TSL;
    expect(getItemRowChrome({ equipCanUse: 2 }, "equip")).toEqual({
      border: ITEM_ROW_COLOR_RED_TSL, highlight: ITEM_ROW_COLOR_RED_TSL, borderAlpha: 1,
    });
    expect(getItemRowChrome({}, "store")).toEqual({
      border: { r: 0.31, g: 0.25, b: 0.09 }, highlight: { r: 0.7, g: 0.7, b: 0.6 }, borderAlpha: 1,
    });
  });

  it("gives TSL's inventory and workbench rows its own colours", () => {
    const orange = { r: 0.95, g: 0.66, b: 0.3 }, khaki = { r: 0.7, g: 0.7, b: 0.6 };
    expect(getItemRowList("upgrade")).toBe("upgrade");
    expect(getItemRowList("upgrade_p")).toBe("upgrade");
    expect(getItemRowChrome({}, "upgrade")).toBeNull();
    gameState.GameKey = GameEngineType.TSL;
    expect(getItemRowChrome({ newItem: 1 }, "inventory")).toEqual({ border: orange, highlight: orange, borderAlpha: 0.5 });
    expect(getItemRowChrome({}, "inventory")).toEqual({ border: { r: 0.05, g: 0.35, b: 0.27 }, highlight: khaki, borderAlpha: 1 });
    expect(getItemRowChrome({}, "upgrade")).toEqual({ border: { r: 0, g: 0.33, b: 0.5 }, highlight: { r: 0, g: 0.66, b: 0.98 }, borderAlpha: 1, text: { r: 0, g: 0.66, b: 0.98 } });
    expect(getItemRowChrome({ __upgradeLocked: true }, "upgrade")).toEqual({ border: { r: 0.4, g: 0.4, b: 0.3 }, highlight: khaki, borderAlpha: 1 });
  });

  it("gives TSL's equip and container rows the dark teal border too", () => {
    const teal = { border: { r: 0.05, g: 0.35, b: 0.27 }, highlight: { r: 0.7, g: 0.7, b: 0.6 }, borderAlpha: 1 };
    expect(getItemRowChrome({}, "container")).toBeNull();
    expect(getPlainRowChrome()).toBeNull();
    gameState.GameKey = GameEngineType.TSL;
    for (const canUse of [0, 1]) expect(getItemRowChrome({ equipCanUse: canUse }, "equip")).toEqual(teal);
    expect(getItemRowChrome({}, "container")).toEqual(teal);
    expect(getPlainRowChrome()).toEqual(teal);
  });

  it("gives TSL's lab station and workbench recipes blue rows, olive ones without the skill", () => {
    gameState.GameKey = GameEngineType.TSL;
    const border = { r: 0, g: 0.33, b: 0.5 }, blue = { r: 0, g: 0.66, b: 0.98 }, khaki = { r: 0.7, g: 0.7, b: 0.6 };
    expect(getItemRowChrome({ __unusable: false }, "craft")).toEqual({ border, highlight: blue, borderAlpha: 1, text: blue });
    expect(getItemRowChrome({ __unusable: true }, "craft")).toEqual({ border: { r: 0.4, g: 0.4, b: 0.3 }, highlight: khaki, borderAlpha: 1 });
    expect(getItemRowChrome({}, "craft")).toEqual({ border, highlight: khaki, borderAlpha: 1, text: blue });
  });

  it("does not carry an equip-screen verdict into the inventory", () => {
    expect(getItemRowChrome({ equipCanUse: 2 }, "inventory")).toBeNull();
  });
});
