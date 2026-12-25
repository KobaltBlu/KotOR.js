/**
 * @jest-environment node
 *
 * Scene nodes skip recomposing when their transform is unchanged, while
 * world matrices still follow every change (own, parent, out-of-band, reparent).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Matrix4, Vector3 } from "@math";
import { Group, Node, Scene } from "@gpu/scene/Node";

function chain(): { scene: Scene; root: Group; child: Node } {
  const scene = new Scene();
  const root = new Group();
  const child = new Node();
  child.position.set(1, 0, 0);
  root.add(child);
  scene.add(root);
  scene.updateMatrixWorld();
  return { scene, root, child };
}

const worldX = (node: Node) => new Vector3().setFromMatrixPosition(node.matrixWorld).x;

describe("Node lazy matrix updates", () => {
  it("does not recompose or remultiply an unchanged graph", () => {
    const { scene, child } = chain();
    const compose = jest.spyOn(Matrix4.prototype, "compose");
    const multiply = jest.spyOn(Matrix4.prototype, "multiplyMatrices");
    const version = child.worldVersion;
    scene.updateMatrixWorld();
    scene.updateMatrixWorld();
    expect(compose).not.toHaveBeenCalled();
    expect(multiply).not.toHaveBeenCalled();
    expect(child.worldVersion).toBe(version);
    compose.mockRestore();
    multiply.mockRestore();
  });

  it("recomposes a node whose position, rotation or scale changed", () => {
    const { scene, root, child } = chain();
    child.position.x = 3;
    scene.updateMatrixWorld();
    expect(worldX(child)).toBe(3);
    root.rotation.z = Math.PI;
    scene.updateMatrixWorld();
    expect(worldX(child)).toBeCloseTo(-3);
    root.scale.set(2, 2, 2);
    scene.updateMatrixWorld();
    expect(worldX(child)).toBeCloseTo(-6);
  });

  it("carries children along when a parent was refreshed out of band", () => {
    const { scene, root, child } = chain();
    root.position.x = 10;
    // Refreshes the root alone and clears its flag; the child is untouched.
    root.updateWorldMatrix(true, false);
    expect(worldX(child)).toBe(1);
    scene.updateMatrixWorld();
    expect(worldX(child)).toBe(11);
  });

  it("follows a frozen parent whose matrix is written by hand", () => {
    const { scene, root, child } = chain();
    root.matrixAutoUpdate = false;
    root.matrix.makeTranslation(5, 0, 0);
    root.matrixWorldNeedsUpdate = true;
    scene.updateMatrixWorld();
    expect(worldX(child)).toBe(6);
  });

  it("leaves nodes alone under a parent whose world matrix is written by hand, until it is", () => {
    const { scene, root, child } = chain();
    scene.matrixWorldAutoUpdate = false;
    child.updateWorldMatrix(true, false);
    const before = [root.worldVersion, child.worldVersion];
    child.updateWorldMatrix(true, false);
    scene.updateMatrixWorld();
    root.updateWorldMatrix(true, true);
    expect([root.worldVersion, child.worldVersion]).toEqual(before);

    // Any one of its numbers tells, and so does putting it back.
    scene.matrixWorld.elements[12] = 7;
    child.updateWorldMatrix(true, false);
    expect(worldX(child)).toBe(8);
    scene.matrixWorld.elements[0] = -1;
    scene.updateMatrixWorld();
    expect(worldX(child)).toBe(6);
    scene.matrixWorld.identity();
    scene.updateVisibleMatrixWorld();
    expect(worldX(child)).toBe(1);
  });

  it("knows when an update would change nothing", () => {
    const { scene, root, child } = chain();
    expect(child.isTransformCurrent()).toBe(true);
    child.position.x = 4;
    expect(child.isTransformCurrent()).toBe(false);
    child.position.x = 1;
    expect(child.isTransformCurrent()).toBe(true);
    // Its parent moved and was refreshed alone.
    root.position.x = 2;
    root.updateWorldMatrix(true, false);
    expect(child.isTransformCurrent()).toBe(false);
    scene.updateMatrixWorld();
    expect(child.isTransformCurrent()).toBe(true);
    child.pivot = new Vector3();
    expect(child.isTransformCurrent()).toBe(false);
  });

  it("skips hidden subtrees in the visible walk and catches them up when shown", () => {
    const { scene, root, child } = chain();
    root.visible = false;
    root.position.x = 10;
    child.position.x = 2;
    scene.updateVisibleMatrixWorld();
    expect(worldX(child)).toBe(1);
    root.visible = true;
    scene.updateVisibleMatrixWorld();
    expect(worldX(child)).toBe(12);
  });

  it("recomputes a node moved under a new parent", () => {
    const { scene, child } = chain();
    const other = new Group();
    other.position.x = 100;
    scene.add(other);
    scene.updateMatrixWorld();
    other.add(child);
    scene.updateMatrixWorld();
    expect(worldX(child)).toBe(101);
  });

  it("updates and visits visible nodes in one walk, in traverseVisible order", () => {
    const { scene, root, child } = chain();
    const hidden = new Group();
    const under = new Node();
    hidden.add(under);
    hidden.visible = false;
    scene.add(hidden);
    root.position.x = 10;
    const order: Node[] = [];
    const worlds: number[] = [];
    scene.updateVisibleMatrixWorldAndVisit((node) => { order.push(node); worlds.push(worldX(node)); });
    const expected: Node[] = [];
    scene.traverseVisible((node) => expected.push(node));
    expect(order).toEqual(expected);
    expect(order).not.toContain(under);
    // Each node is visited with its world matrix already current.
    expect(worlds[order.indexOf(child)]).toBe(11);
  });
});
