/**
 * @jest-environment node
 *
 * A cached subtree walk (a room) replays its kept nodes while nothing under
 * it changed and walks again after anything that could change what it draws.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { Group, Node } from "@gpu/scene/Node";

interface Tagged extends Node { keep?: boolean | null }

function room() {
  const scene = new Group();
  const root = new Group();
  const dummy = new Group();
  const a = new Node() as Tagged; a.keep = true; a.name = "a";
  const b = new Node() as Tagged; b.keep = true; b.name = "b";
  dummy.add(a, b);
  root.add(dummy);
  scene.add(root);
  return { scene, root, dummy, a, b };
}

/** One frame's walk: the kept nodes visited, and whether any other node under the scene was (so not only replayed). */
function frame(scene: Node) {
  Node.changeEpoch++;
  const visited: Node[] = [];
  let walked = false;
  scene.updateVisibleMatrixWorldAndVisitChildrenCached(
    (node) => { if ((node as Tagged).keep !== undefined) visited.push(node); else if (node !== scene) walked = true; },
    (node) => { const keep = (node as Tagged).keep; return keep === undefined ? false : keep; },
  );
  return { names: visited.map((n) => n.name).sort(), walked };
}

describe("cached subtree walk", () => {
  let r: ReturnType<typeof room>;
  beforeEach(() => {
    r = room();
    frame(r.scene); // composes everything
    frame(r.scene);
    frame(r.scene); // held still since the last walk: kept from here on
  });

  it("replays an unchanged subtree without walking it", () => {
    const f = frame(r.scene);
    expect(f.walked).toBe(false);
    expect(f.names).toEqual(["a", "b"]);
  });

  it("walks again after a node inside is hidden, and drops it", () => {
    r.a.visible = false;
    const f = frame(r.scene);
    expect(f.walked).toBe(true);
    expect(f.names).toEqual(["b"]);
    frame(r.scene); // held still: kept again
    expect(frame(r.scene)).toEqual({ names: ["b"], walked: false });
  });

  it("walks down to a part that keeps moving, and replays its neighbours", () => {
    const still = new Group(), c = new Node() as Tagged; c.keep = true; c.name = "c";
    still.add(new Group().add(c));
    r.root.add(still);
    const visits: Node[] = [];
    for (let i = 0; i < 5; i++) {
      r.a.position.x = i + 1;
      Node.changeEpoch++;
      visits.length = 0;
      r.scene.updateVisibleMatrixWorldAndVisitChildrenCached((n) => { visits.push(n); }, (n) => (n as Tagged).keep ?? false);
      expect(r.a.matrixWorld.elements[12]).toBe(i + 1);
    }
    // The way to `a` is walked in order; `still` only gives its kept node.
    expect(visits).toEqual([r.scene, r.root, r.dummy, r.a, r.b, c]);

    // Moving the whole room carries the replayed part along too.
    r.root.position.y = 7;
    frame(r.scene);
    expect(c.matrixWorld.elements[13]).toBe(7);
    // And a change inside it is seen while its neighbour still moves.
    r.a.position.x = 9;
    c.position.z = 3;
    frame(r.scene);
    expect([r.a.matrixWorld.elements[12], c.matrixWorld.elements[14]]).toEqual([9, 3]);
  });

  it("walks again after a child is added or removed", () => {
    const c = new Node() as Tagged; c.keep = true; c.name = "c";
    r.dummy.add(c);
    expect(frame(r.scene).names).toEqual(["a", "b", "c"]);
    r.dummy.remove(c);
    expect(frame(r.scene)).toEqual({ names: ["a", "b"], walked: true });
  });

  it("walks again after a node inside is moved through updateMatrix", () => {
    r.dummy.position.set(1, 2, 3);
    r.dummy.updateMatrix();
    expect(frame(r.scene).walked).toBe(true);
    expect(r.a.matrixWorld.elements[12]).toBe(1);
  });

  it("walks again after matrixWorldNeedsUpdate is set inside", () => {
    r.b.matrixWorldNeedsUpdate = true;
    expect(frame(r.scene).walked).toBe(true);
  });

  it("walks again when the subtree's root or parent moves", () => {
    r.root.position.x = 5;
    expect(frame(r.scene).walked).toBe(true);
    expect(r.a.matrixWorld.elements[12]).toBe(5);
    r.scene.position.y = 2;
    expect(frame(r.scene).walked).toBe(true);
    expect(r.a.matrixWorld.elements[13]).toBe(2);
  });

  it("walks again when a change lands after the walk in the same frame", () => {
    Node.changeEpoch++;
    r.scene.updateVisibleMatrixWorldAndVisitChildrenCached(() => {}, (n) => ((n as Tagged).keep === undefined ? false : (n as Tagged).keep!));
    r.b.visible = false;
    expect(frame(r.scene).names).toEqual(["a"]);
  });

  it("never caches a subtree holding a node that must be walked", () => {
    r.b.keep = null;
    r.b.matrixWorldNeedsUpdate = true;
    frame(r.scene);
    expect(frame(r.scene).walked).toBe(true);
    expect(frame(r.scene).walked).toBe(true);
  });

  it("skips a hidden subtree and walks it when shown", () => {
    r.root.visible = false;
    expect(frame(r.scene).names).toEqual([]);
    r.root.visible = true;
    expect(frame(r.scene)).toEqual({ names: ["a", "b"], walked: true });
  });
});
