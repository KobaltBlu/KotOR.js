/**
 * What a remains bag takes over. A destroyed container leaves everything it
 * held, whatever the items' droppable flag says; a creature keeps back what it
 * may not drop.
 */
import { describe, expect, it, jest } from "@jest/globals";
jest.mock("@engine/module/guards/isCreature", () => ({
  isCreature: (o: any) => !!o && o.__creature === true,
}));
import { Placeable } from "@engine/module/Placeable";

function item(tag: string, dropable: boolean){
  return { tag, isDropable: () => dropable } as any;
}

function bag(){
  const b: any = Object.create(Placeable.prototype);
  b.inventory = [];
  b.addItem = (i: any) => { b.inventory.push(i); return i; };
  return b;
}

describe("remains bag contents", () => {
  it("takes everything from a destroyed container", () => {
    const crate: any = { inventory: [item("fiber_armor", false), item("credits", false), item("medpac", true)] };
    const b = bag();
    expect(b.acquireItemsFromObject(crate, true)).toBe(3);
    expect(b.inventory.map((i: any) => i.tag)).toEqual(["fiber_armor", "credits", "medpac"]);
    expect(crate.inventory).toEqual([]);
  });

  it("leaves a creature's undroppable items out", () => {
    const hide = item("creature_hide", false);
    const claws = item("claws", false);
    const corpse: any = {
      __creature: true,
      equipment: { ARMOR: hide, RIGHTHAND: item("blaster", true) },
      inventory: [claws, item("medpac", true)],
    };
    const b = bag();
    b.acquireItemsFromObject(corpse, true);
    expect(b.inventory.map((i: any) => i.tag)).toEqual(["blaster", "medpac"]);
    expect(corpse.inventory).toEqual([claws]);
    expect(corpse.equipment.ARMOR).toBe(hide);
  });
});
