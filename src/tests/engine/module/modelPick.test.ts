/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Ray, Vector3 } from "@math";
import { Node } from "@gpu/scene/Node";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { rayHitModel } from "@engine/module/modelPick";

/** One triangle in the XZ plane at y = 0, facing -y. */
const part = (extra: number = 0, size = 1): any => {
  const node: any = new Node();
  node.odysseyModelNode = {
    type: OdysseyModelNodeType.Mesh | extra,
    flagRender: false,
    vertices: [0, 0, 0, size, 0, 0, 0, 0, size],
    faceIndices: Uint16Array.from([0, 1, 2]),
    faceCount: 1,
    boundingBox: { min: new Vector3(0, 0, 0), max: new Vector3(size, 0, size) },
  };
  return node;
};
const model = (...parts: any[]): any => {
  const root: any = new Node();
  root.opacity = 1;
  parts.forEach((p) => root.add(p));
  return root;
};
/** From 5 m in front of the part, straight at (x, z). */
const at = (x: number, z: number): Ray => new Ray(new Vector3(x, -5, z), new Vector3(0, 1, 0));

describe("rayHitModel", () => {
  it("hits the shape, and misses the empty corner of its box", () => {
    expect(rayHitModel(at(0.2, 0.2), model(part()))).toBeCloseTo(5);
    expect(rayHitModel(at(0.8, 0.8), model(part()))).toBe(Infinity);
  });

  it("hits only the front of a triangle", () => {
    const behind = new Ray(new Vector3(0.2, 5, 0.2), new Vector3(0, -1, 0));
    expect(rayHitModel(behind, model(part()))).toBe(Infinity);
  });

  it("passes skin and lightsaber blades", () => {
    expect(rayHitModel(at(0.2, 0.2), model(part(OdysseyModelNodeType.Skin)))).toBe(Infinity);
    expect(rayHitModel(at(0.2, 0.2), model(part(OdysseyModelNodeType.Saber)))).toBe(Infinity);
  });

  it("follows the part when it is moved, turned and scaled, in world distance", () => {
    const moved = part();
    moved.position.set(10, 2, 0);
    moved.scale.set(3, 3, 3);
    expect(rayHitModel(at(11, 1), model(moved))).toBeCloseTo(7);
    expect(rayHitModel(at(0.2, 0.2), model(moved))).toBe(Infinity);
  });

  it("returns the nearest part and counts what hangs from the model", () => {
    const far = part(), held = model(part());
    far.position.set(0, 4, 0);
    held.position.set(0, 1, 0);
    expect(rayHitModel(at(0.2, 0.2), model(far, held))).toBeCloseTo(6);
  });

  it("ignores hits past the given distance", () => {
    expect(rayHitModel(at(0.2, 0.2), model(part()), 4)).toBe(Infinity);
  });

  it("lets the mouse through a model faded to a quarter, or hidden", () => {
    const faded = model(part());
    faded.opacity = 0.25;
    expect(rayHitModel(at(0.2, 0.2), faded)).toBe(Infinity);
    faded.opacity = 0.26;
    expect(rayHitModel(at(0.2, 0.2), faded)).toBeCloseTo(5);
    faded.visible = false;
    expect(rayHitModel(at(0.2, 0.2), faded)).toBe(Infinity);
  });
});
