import { Vector3 } from "@math";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { OdysseyFace3 } from "@engine/render/three/odyssey/OdysseyFace3";
import { OdysseyWalkMeshType } from "@core/enums/odyssey/OdysseyWalkMeshType";

/**
 * Build an AABB-type walkmesh over an n×n grid of unit cells starting at
 * (offsetX, offsetY), with heights from `height(x, y)`. `rebuild()` derives
 * normals, edges and the face AABB tree, like an edited WOK.
 */
export function makeGridWalkmesh(
  n = 8,
  offsetX = 0,
  offsetY = 0,
  height: (x: number, y: number) => number = () => 0,
): OdysseyWalkMesh {
  const wok = new OdysseyWalkMesh();
  wok.header.walkMeshType = OdysseyWalkMeshType.AABB;
  const stride = n + 1;
  for(let j = 0; j <= n; j++){
    for(let i = 0; i <= n; i++){
      const x = offsetX + i, y = offsetY + j;
      wok.vertices.push(new Vector3(x, y, height(x, y)));
    }
  }
  for(let j = 0; j < n; j++){
    for(let i = 0; i < n; i++){
      const v0 = j * stride + i;
      const v1 = v0 + 1;
      const v2 = v0 + stride;
      const v3 = v2 + 1;
      for(const [a, b, c] of [[v0, v1, v3], [v0, v3, v2]]){
        const face = new OdysseyFace3(a, b, c);
        face.walkmesh = wok;
        wok.faces.push(face);
        wok.walkTypes.push(0);
      }
    }
  }
  wok._vertices = wok.vertices.map((v) => v.clone());
  wok.rebuild();
  return wok;
}
