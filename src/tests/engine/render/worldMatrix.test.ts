/**
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { Group } from "@gpu/scene/Node";
import {
  clearWorldMatrixDirty,
  commitWorldTransform,
  flushWorldMatrices,
  freezeWorldContainer,
  getWorldMatrixDirtyCount,
  markWorldMatrixDirty,
} from "@engine/render/worldMatrix";

describe("worldMatrix", () => {
  afterEach(() => {
    clearWorldMatrixDirty();
  });

  it("commitWorldTransform updates world matrix immediately", () => {
    const root = new Group();
    freezeWorldContainer(root);
    expect(root.matrixAutoUpdate).toBe(false);
    clearWorldMatrixDirty();

    root.position.x = 10;
    expect(root.matrix.elements[12]).toBe(0);

    commitWorldTransform(root);
    expect(root.matrix.elements[12]).toBe(10);
    expect(root.matrixWorld.elements[12]).toBe(10);
    expect(getWorldMatrixDirtyCount()).toBe(1);

    flushWorldMatrices();
    expect(getWorldMatrixDirtyCount()).toBe(0);
    expect(root.matrixWorld.elements[12]).toBe(10);
  });

  it("parent commit leaves children to a read through the parent or the flush", () => {
    const parent = new Group();
    const child = new Group();
    freezeWorldContainer(parent);
    parent.add(child);
    freezeWorldContainer(child);
    clearWorldMatrixDirty();

    child.position.x = 5;
    commitWorldTransform(child);
    parent.position.x = 10;
    commitWorldTransform(parent);
    expect(parent.matrixWorld.elements[12]).toBe(10);

    child.updateWorldMatrix(true, false);
    expect(child.matrixWorld.elements[12]).toBe(15);

    parent.position.x = 20;
    commitWorldTransform(parent);
    flushWorldMatrices();
    expect(child.matrixWorld.elements[12]).toBe(25);
  });

  it("markWorldMatrixDirty alone is cleared by flush", () => {
    const obj = new Group();
    freezeWorldContainer(obj);
    clearWorldMatrixDirty();
    markWorldMatrixDirty(obj);
    expect(getWorldMatrixDirtyCount()).toBe(1);
    flushWorldMatrices();
    expect(getWorldMatrixDirtyCount()).toBe(0);
  });
});
