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
  getItemRowChrome, getItemRowList, ITEM_ROW_COLOR_PURPLE, ITEM_ROW_COLOR_RED, ITEM_ROW_COLOR_RED_TSL, ITEM_ROW_NEW_BORDER_ALPHA,
} from "@engine/gui/proto-item/itemRowChrome";

describe("item row chrome", () => {
  beforeEach(() => { gameState.GameKey = GameEngineType.KOTOR; });

  it("names the list from the menu's GUI", () => {
    expect(getItemRowList("equip")).toBe("equip");
    expect(getItemRowList("equip_p")).toBe("equip");
    expect(getItemRowList("inventory")).toBe("inventory");
    expect(getItemRowList("inventory_p")).toBe("inventory");
    expect(getItemRowList("container")).toBe("other");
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

  it("does not carry an equip-screen verdict into the inventory", () => {
    expect(getItemRowChrome({ equipCanUse: 2 }, "inventory")).toBeNull();
  });
});
