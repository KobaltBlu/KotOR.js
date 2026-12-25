import { itemModelName } from "@apps/forge/module-editor/itemModel";

describe("itemModelName", () => {
  it("puts the variation at the end of the default model", () => {
    expect(itemModelName({ defaultmodel: "w_vbroshort_001", itemclass: "w_Vbroshort" }, 1)).toBe("w_vbroshort_001");
    expect(itemModelName({ defaultmodel: "w_vbroshort_001", itemclass: "w_Vbroshort" }, 12)).toBe("w_vbroshort_012");
  });

  it("builds the name from the item class when the default model has no number", () => {
    expect(itemModelName({ defaultmodel: "w_null", itemclass: "w_Test" }, 3)).toBe("w_test_003");
  });

  it("gives no model for an item with none", () => {
    expect(itemModelName({ defaultmodel: "i_null", itemclass: "i_datapad" }, 1)).toBe("");
    expect(itemModelName(undefined, 1)).toBe("");
  });
});
