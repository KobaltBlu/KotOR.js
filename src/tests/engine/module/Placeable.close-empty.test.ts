/**
 * Containers that go away once they are empty.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { ModulePlaceableState } from "@core/enums/module/ModulePlaceableState";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { Placeable } from "@engine/module/Placeable";

function openContainer(inventory: unknown[], dieWhenEmpty = true) {
  const order: string[] = [];
  const box: any = Object.create(Placeable.prototype);
  Object.assign(box, {
    dieWhenEmpty, inventory, hasInventory: true, useable: true, destroyed: false, state: ModulePlaceableState.OPEN,
    scripts: { [ScriptHook.PlaceableOnClosed]: { run: () => order.push("closed script") } },
    isOpen: () => true,
    setOpenState: jest.fn(),
    playObjectSound: jest.fn(),
    setAnimationState: () => order.push("closing animation"),
    destroy: () => { order.push("destroyed"); box.destroyed = true; },
  });
  return { box, order };
}

describe("closing a container", () => {
  it("runs OnClosed and then removes one that is empty, however it was closed", () => {
    const { box, order } = openContainer([]);
    box.close({} as any);
    expect(order).toEqual(["closed script", "destroyed"]);
    expect(box.useable).toBe(false);
    box.close({} as any);
    expect(order).toHaveLength(2);
  });

  it("keeps one that still holds something", () => {
    const { box, order } = openContainer([{}]);
    box.close({} as any);
    expect(order).toEqual(["closing animation"]);
  });

  it("keeps an ordinary empty container", () => {
    const { box, order } = openContainer([], false);
    box.close({} as any);
    expect(order).toEqual(["closing animation"]);
  });
});
