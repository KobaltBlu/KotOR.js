/**
 * @jest-environment node
 *
 * Scripts create items with a stack size (CreateItemOnObject). Adding the
 * item to an inventory loads it again; a loaded item keeps the stack size it
 * was given rather than re-reading the template's (TSL footlocker bash:
 * "brokenitem" Random(2)+1, template StackSize 99).
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: { TwoDAManager: { datatables: new Map() } },
}));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

import "@engine/module/Trigger";
import { Item } from "@engine/module/Item";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";

function brokenItemTemplate(){
  const gff = new GFFObject();
  gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", "brokenitem"));
  gff.RootNode.addField(new GFFField(GFFDataType.WORD, "StackSize", 99));
  return gff;
}

describe("Item created with a stack size", () => {
  it("keeps it when an inventory loads the item again", () => {
    const item = new Item(brokenItemTemplate());
    item.load();
    item.setStackSize(2);
    item.load();
    expect(item.getStackSize()).toBe(2);
  });
});

describe("CreateItemOnObject", () => {
  it("loads the new item before giving it its stack size", () => {
    const fs = jest.requireActual<typeof import("fs")>("fs");
    const path = jest.requireActual<typeof import("path")>("path");
    const src = fs.readFileSync(path.join(__dirname, "../../../engine/nwscript/NWScriptDefK1.ts"), "utf8");
    const action = src.match(/name: "CreateItemOnObject"[\s\S]*?setStackSize\(Math\.min\(args\[2\]/)?.[0] ?? "";
    expect(action).toMatch(/item\.load\(\);\s*(\/\/.*\s*)*item\.setStackSize\(Math\.min\(args\[2\]$/);
  });
});
