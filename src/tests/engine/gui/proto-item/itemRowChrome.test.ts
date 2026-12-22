/**
 * @jest-environment node
 *
 * Equip list rows the creature can't use are red; inventory rows holding a
 * newly acquired item are purple with a half-alpha border; the rest keep the
 * defaults.
 */
import { describe, expect, it } from "@jest/globals";
import {
  getItemRowChrome, getItemRowList, ITEM_ROW_COLOR_PURPLE, ITEM_ROW_COLOR_RED, ITEM_ROW_NEW_BORDER_ALPHA,
} from "@engine/gui/proto-item/itemRowChrome";

describe("item row chrome", () => {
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

  it("does not carry an equip-screen verdict into the inventory", () => {
    expect(getItemRowChrome({ equipCanUse: 2 }, "inventory")).toBeNull();
  });
});
