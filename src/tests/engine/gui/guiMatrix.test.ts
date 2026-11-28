/**
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { GuiGroup, GuiNode } from "@engine/gui/GuiNode";
import {
  auditGuiMatrices,
  clearGuiMatrixDirty,
  commitGuiTransform,
  flushGuiMatrices,
  freezeGuiObject,
  freezeGuiTree,
  getGuiMatrixDirtyCount,
  markGuiWorldDirty,
} from "@engine/gui/guiMatrix";

describe("guiMatrix", () => {
  afterEach(() => {
    clearGuiMatrixDirty();
  });

  it("freezes a tree and newly added children via childadded", () => {
    const root = new GuiGroup();
    freezeGuiTree(root);
    expect(root.matrixAutoUpdate).toBe(false);

    const child = new GuiNode();
    expect(child.matrixAutoUpdate).toBe(true);
    root.add(child);
    expect(child.matrixAutoUpdate).toBe(false);
  });

  it("leaves matrixWorld stale until commit + flush", () => {
    const root = new GuiGroup();
    freezeGuiObject(root);
    clearGuiMatrixDirty();

    root.position.x = 10;
    const before = root.matrixWorld.elements.slice();
    expect(root.matrix.elements[12]).toBe(0);

    commitGuiTransform(root);
    expect(root.matrix.elements[12]).toBe(10);
    expect(getGuiMatrixDirtyCount()).toBe(1);

    flushGuiMatrices();
    expect(getGuiMatrixDirtyCount()).toBe(0);
    expect(root.matrixWorld.elements[12]).toBe(10);
    expect(root.matrixWorld.elements).not.toEqual(before);
  });

  it("parent commit updates child world matrix on flush", () => {
    const parent = new GuiGroup();
    const child = new GuiGroup();
    freezeGuiObject(parent);
    parent.add(child);
    clearGuiMatrixDirty();

    child.position.x = 5;
    commitGuiTransform(child);
    parent.position.x = 10;
    commitGuiTransform(parent);

    flushGuiMatrices();
    expect(child.matrixWorld.elements[12]).toBe(15);
  });

  it("audit warns on uncommitted transform writes", () => {
    const root = new GuiGroup();
    freezeGuiObject(root);
    root.name = "audit-target";
    clearGuiMatrixDirty();

    root.position.x = 3;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    auditGuiMatrices(root);
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0][0])).toContain("audit-target");
    warn.mockRestore();
  });

  it("markGuiWorldDirty alone is cleared by flush", () => {
    const obj = new GuiGroup();
    freezeGuiObject(obj);
    clearGuiMatrixDirty();
    markGuiWorldDirty(obj);
    expect(getGuiMatrixDirtyCount()).toBe(1);
    flushGuiMatrices();
    expect(getGuiMatrixDirtyCount()).toBe(0);
  });
});
