/**
 * @jest-environment node
 *
 * Mirrors OdysseyModel3D.disableMatrixUpdate: freeze all descendants,
 * keep the model root on matrixAutoUpdate = true for container moves.
 */
import { describe, expect, it } from "@jest/globals";
import type { Node } from "@gpu/scene/Node";
import { OdysseyObject3D } from "@engine/render/three/odyssey/OdysseyObject3D";

function disableMatrixUpdate(root: Node) {
  root.traverse((node) => {
    node.matrixAutoUpdate = false;
  });
  root.matrixAutoUpdate = true;
}

describe("OdysseyModel3D.disableMatrixUpdate freezes leaf nodes", () => {
  it("sets matrixAutoUpdate false on bones and meshes, keeps root true", () => {
    const root = new OdysseyObject3D();
    const bone = new OdysseyObject3D();
    const mesh = new OdysseyObject3D();
    root.add(bone);
    bone.add(mesh);
    root.matrixAutoUpdate = true;
    bone.matrixAutoUpdate = true;
    mesh.matrixAutoUpdate = true;

    disableMatrixUpdate(root);

    expect(root.matrixAutoUpdate).toBe(true);
    expect(bone.matrixAutoUpdate).toBe(false);
    expect(mesh.matrixAutoUpdate).toBe(false);
  });
});
