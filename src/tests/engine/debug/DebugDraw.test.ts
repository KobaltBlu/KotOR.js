/**
 * @jest-environment node
 *
 * DebugDraw is a renderer-free store; ThreeDebugDrawRenderer mirrors it into
 * three objects under the debug scene groups and disposes what was removed.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as THREE from "three";
import { Box3, Matrix4, Sphere, Vector3 } from "@math";

const mockGroups = {
  triggers: new THREE.Group(),
  path_helpers: new THREE.Group(),
  collision_helpers: new THREE.Group(),
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: { group: mockGroups } }));

import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { ThreeDebugDrawRenderer } from "@engine/render/three/debug/ThreeDebugDrawRenderer";

afterEach(() => {
  DebugDraw.clear();
  ThreeDebugDrawRenderer.update();
  ThreeDebugDrawRenderer.clear();
});

describe("DebugDraw store", () => {
  it("re-putting an id keeps the entry and bumps its revision", () => {
    const first = DebugDraw.lines("a", DebugDrawChannel.PATHS, new Float32Array(6));
    const storeRevision = DebugDraw.revision;
    const second = DebugDraw.lines("a", DebugDrawChannel.PATHS, new Float32Array(12));
    expect(second).toBe(first);
    expect(second.revision).toBe(1);
    expect(second.positions).toHaveLength(12);
    // Updating in place is not a structural change.
    expect(DebugDraw.revision).toBe(storeRevision);
  });

  it("touch, visibility, remove and clearChannel", () => {
    const entry = DebugDraw.box("b", DebugDrawChannel.COLLISION, new Box3(), 0xff0000, { visible: false });
    expect(DebugDraw.isVisible("b")).toBe(false);
    DebugDraw.setVisible("b", true);
    expect(DebugDraw.isVisible("b")).toBe(true);
    DebugDraw.touch("b");
    expect(entry.revision).toBe(1);

    DebugDraw.sphere("s", DebugDrawChannel.COLLISION, new Sphere(), 0x00ff00);
    DebugDraw.lines("p", DebugDrawChannel.PATHS, new Float32Array(6));
    DebugDraw.clearChannel(DebugDrawChannel.COLLISION);
    expect(DebugDraw.has("b")).toBe(false);
    expect(DebugDraw.has("s")).toBe(false);
    expect(DebugDraw.has("p")).toBe(true);

    DebugDraw.remove("p");
    expect([...DebugDraw.all()]).toHaveLength(0);
  });

  it("newId is unique per call", () => {
    expect(DebugDraw.newId("x")).not.toBe(DebugDraw.newId("x"));
  });
});

describe("ThreeDebugDrawRenderer", () => {
  it("creates objects in the channel group and disposes removed ones", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0]);
    const colors = new Float32Array([1, 0, 0, 0, 1, 0]);
    DebugDraw.lines("line", DebugDrawChannel.PATHS, positions, colors);
    ThreeDebugDrawRenderer.update();

    const line = ThreeDebugDrawRenderer.objectFor("line") as THREE.LineSegments;
    expect(line).toBeInstanceOf(THREE.LineSegments);
    expect(line.parent).toBe(mockGroups.path_helpers);
    expect(Array.from(line.geometry.getAttribute("position").array)).toEqual(Array.from(positions));
    expect((line.material as THREE.LineBasicMaterial).vertexColors).toBe(true);

    // In-place edits reach the GPU copy after touch().
    positions[3] = 5;
    DebugDraw.touch("line");
    ThreeDebugDrawRenderer.update();
    expect(line.geometry.getAttribute("position").getX(1)).toBe(5);

    const dispose = jest.spyOn(line.geometry, "dispose");
    DebugDraw.remove("line");
    ThreeDebugDrawRenderer.update();
    expect(ThreeDebugDrawRenderer.objectFor("line")).toBeUndefined();
    expect(line.parent).toBeNull();
    expect(dispose).toHaveBeenCalled();
  });

  it("hidden entries are not built until shown", () => {
    DebugDraw.polygon("poly", DebugDrawChannel.TRIGGERS, [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 1, 0)], 0x00ff00, 1, { visible: false });
    ThreeDebugDrawRenderer.update();
    expect(ThreeDebugDrawRenderer.objectFor("poly")).toBeUndefined();

    DebugDraw.setVisible("poly", true);
    ThreeDebugDrawRenderer.update();
    const mesh = ThreeDebugDrawRenderer.objectFor("poly") as THREE.Mesh;
    expect(mesh.parent).toBe(mockGroups.triggers);
    expect(mesh.geometry.getIndex()?.count).toBe(3);
  });

  it("boxes, spheres and live matrices follow their data every frame", () => {
    const box = new Box3(new Vector3(1, 2, 3), new Vector3(2, 4, 6));
    DebugDraw.box("box", DebugDrawChannel.COLLISION, box, 0xff0000);
    const sphere = new Sphere(new Vector3(5, 0, 0), 2);
    DebugDraw.sphere("sphere", DebugDrawChannel.COLLISION, sphere, 0x0000ff, 0.15);
    const matrix = new Matrix4().makeTranslation(10, 0, 0);
    DebugDraw.lines("moved", DebugDrawChannel.PATHS, new Float32Array(6), undefined, 0xffffff, { matrix });
    ThreeDebugDrawRenderer.update();

    const boxObj = ThreeDebugDrawRenderer.objectFor("box")!;
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    boxObj.matrixWorld.decompose(p, q, s);
    expect(p.toArray()).toEqual([1, 2, 3]);
    expect(s.toArray()).toEqual([1, 2, 3]);

    sphere.center.set(7, 1, 0);
    sphere.radius = 3;
    matrix.makeTranslation(0, 20, 0);
    ThreeDebugDrawRenderer.update();
    const sphereObj = ThreeDebugDrawRenderer.objectFor("sphere") as THREE.Mesh;
    sphereObj.matrixWorld.decompose(p, q, s);
    expect(p.toArray()).toEqual([7, 1, 0]);
    expect(s.x).toBe(3);
    expect((sphereObj.material as THREE.MeshBasicMaterial).transparent).toBe(true);
    expect(ThreeDebugDrawRenderer.objectFor("moved")!.matrixWorld.elements[13]).toBe(20);

    // An empty box hides rather than drawing a degenerate cube.
    box.makeEmpty();
    ThreeDebugDrawRenderer.update();
    expect(boxObj.visible).toBe(false);
  });
});
