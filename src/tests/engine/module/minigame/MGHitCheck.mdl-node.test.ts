/**
 * @jest-environment node
 *
 * Hit parts (hitbullet) are never drawn, so the renderer builds no mesh for
 * them. hitCheckPart must then test the node's own MDL vertices and faces;
 * before, it fell back to a 0.5 unit sphere at the part's origin, so turret
 * and swoop bullets only hit dead centre.
 */
import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import { Group, Node } from "@gpu";
import { hitCheckPart } from "@engine/module/minigame/MGHitCheck";
import { OdysseyNodeGeometry } from "@engine/odyssey/OdysseyNodeGeometry";

/** A 30 x 30 x 6 box (an Ebon Hawk sized hit part), 8 vertices and 12 triangles. */
const vertices = [
  -15, -15, -6,  15, -15, -6,  15, 15, -6,  -15, 15, -6,
  -15, -15,  0,  15, -15,  0,  15, 15,  0,  -15, 15,  0,
];
const faces = [
  0, 2, 1,  0, 3, 2,  4, 5, 6,  4, 6, 7,
  0, 1, 5,  0, 5, 4,  1, 2, 6,  1, 6, 5,
  2, 3, 7,  2, 7, 6,  3, 0, 4,  3, 4, 7,
];

function gob(withGeometry: boolean){
  const root = new Group();
  root.position.set(4, -3, 2);
  root.rotation.set(0.2, -0.1, 0.7);
  const part = new Node();
  part.position.set(0.5, 1, -0.5);
  if(withGeometry){
    (part as any).geometry = new OdysseyNodeGeometry({ vertices, indices: faces } as any);
  }else{
    (part as any).odysseyModelNode = { vertices: new Float32Array(vertices), faceIndices: new Uint16Array(faces) };
  }
  root.add(part);
  root.updateMatrixWorld(true);
  return { root, part };
}

describe("hitCheckPart on a part with no built mesh", () => {
  it("hits a bullet passing 8 units from the part's origin", () => {
    const { root, part } = gob(false);
    const centre = new Vector3();
    part.getWorldPosition(centre);
    // A short per-frame step across the box's top face, 8 units off centre.
    const from = centre.clone().add(new Vector3(8, 0, 5));
    const to = centre.clone().add(new Vector3(8, 0, -2));
    expect(hitCheckPart(root as any, part as any, from, to)).toBe(true);
  });

  it("matches the built-geometry path on 300 random segments", () => {
    const mdl = gob(false), built = gob(true);
    let a = 7;
    const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    let hits = 0;
    for(let i = 0; i < 300; i++){
      const from = new Vector3(4 + (r() - 0.5) * 60, -3 + (r() - 0.5) * 60, 2 + (r() - 0.5) * 30);
      const to = new Vector3(4 + (r() - 0.5) * 20, -3 + (r() - 0.5) * 20, 2 + (r() - 0.5) * 10);
      const outA = { point: new Vector3(), normal: new Vector3() };
      const outB = { point: new Vector3(), normal: new Vector3() };
      const gotA = hitCheckPart(mdl.root as any, mdl.part as any, from, to, outA);
      const gotB = hitCheckPart(built.root as any, built.part as any, from, to, outB);
      expect(gotA).toBe(gotB);
      if(gotA){
        hits++;
        expect(outA.point.distanceTo(outB.point)).toBeLessThan(1e-4);
      }
    }
    expect(hits).toBeGreaterThan(20);
  });

  it("a miss stays a miss", () => {
    const { root, part } = gob(false);
    expect(hitCheckPart(root as any, part as any, new Vector3(100, 100, 100), new Vector3(100, 110, 100))).toBe(false);
  });
});
