import { Box3 } from "@math";
import { Node } from "@gpu/scene/Node";
import type { GuiTextLayout } from "@engine/gui/GuiDrawState";
import type { IUniformMaterial } from "@engine/gui/GuiMaterial";

export { Node as GuiNode, Group as GuiGroup, Scene as GuiScene } from "@gpu/scene/Node";

/**
 * A GUI node that draws something (chrome, text): its material holds the
 * uniforms the GUI renderer reads, and hiding the material hides the draw.
 *
 * It is not a 3D mesh (no `isMesh`): an object label hangs one under a
 * creature, and the 3D pass collects every `isMesh` node it walks.
 */
export class GuiMesh<M extends IUniformMaterial = IUniformMaterial> extends Node {
  type = 'GuiMesh';
  material: M;

  constructor(material: M){
    super();
    this.material = material;
  }
}

/**
 * A text control's glyph layout and its bounds in widget space. The layout
 * arrays are what the GUI renderer draws.
 */
export class GuiTextGeometry {
  layout: GuiTextLayout = { positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint16Array(0) };
  boundingBox: Box3 = new Box3();

  /** Number of glyph indices (0 when there is nothing to draw). */
  get indexCount(): number {
    return this.layout.indices.length;
  }

  setLayout(layout: GuiTextLayout): void {
    this.layout = layout;
    this.computeBoundingBox();
  }

  /** Bounds of the xy glyph positions (z is 0). */
  computeBoundingBox(): void {
    const bbox = this.boundingBox;
    const arr = this.layout.positions;
    if(arr.length < 2){
      bbox.makeEmpty();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for(let i = 0; i < arr.length; i += 2){
      const x = arr[i], y = arr[i + 1];
      if(x < minX) minX = x;
      if(y < minY) minY = y;
      if(x > maxX) maxX = x;
      if(y > maxY) maxY = y;
    }
    if(!Number.isFinite(minX) || !Number.isFinite(minY)){
      bbox.makeEmpty();
      return;
    }
    bbox.min.set(minX, minY, 0);
    bbox.max.set(maxX, maxY, 0);
  }

  dispose(): void {}
}
