import * as THREE from "three";
import type { Area } from "@engine/module/Area";
import type { IAreaDirtLayer } from "@core/interface/area/IAreaDirtProperties";
import { TextureLoader } from "@engine/loaders";
import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { DIRT_TEXTURE_NAMES, generateDirtPixels } from "@engine/managers/dirt/proceduralDirt";

const DIRTY_RESREFS = DIRT_TEXTURE_NAMES;

/**
 * Scene dirtytex / dirtytex2 / dirtytex3 slots (constant[0..2]).
 * Loads the three resrefs and optionally regenerates pixels from ARE Dirty*
 * when TXI proceduretype is dirty / dirty2 / dirty3.
 */
export class DirtyTextureManager {
  static textures: (THREE.Texture | null)[] = [null, null, null];

  static getTexture(index: number): THREE.Texture | null {
    const i = Math.max(0, Math.min(2, index | 0));
    return this.textures[i] ?? null;
  }

  static dispose(): void {
    for(let i = 0; i < 3; i++){
      const tex = this.textures[i];
      if(tex){
        tex.dispose();
        this.textures[i] = null;
      }
    }
  }

  /**
   * Load Scene dirty textures for the current area (TSL only).
   * Call once per area load after ARE Dirty* fields are available.
   */
  static async loadForArea(area: Area): Promise<void> {
    if(GameState.GameKey != GameEngineType.TSL){
      return;
    }
    this.dispose();
    await Promise.all(DIRTY_RESREFS.map(async (resRef, index) => {
      try {
        const tex: OdysseyTexture | undefined = await TextureLoader.Load(resRef);
        if(!tex){
          this.textures[index] = null;
          return;
        }
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;

        const layer = area.dirt?.layers?.[index];
        const procedure = tex.txi?.procedureType;
        const isDirtyProcedure =
          procedure === TXIPROCEDURETYPE.DIRTY ||
          procedure === TXIPROCEDURETYPE.DIRTY2 ||
          procedure === TXIPROCEDURETYPE.DIRTY3;

        if(isDirtyProcedure && layer && layer.size > 0){
          const generated = this.generateProceduralDirt(layer);
          if(generated){
            generated.name = resRef;
            generated.wrapS = THREE.RepeatWrapping;
            generated.wrapT = THREE.RepeatWrapping;
            tex.dispose();
            this.textures[index] = generated;
            return;
          }
        }
        this.textures[index] = tex;
      }catch(e){
        console.warn(`DirtyTextureManager: failed to load ${resRef}`, e);
        this.textures[index] = null;
      }
    }));
  }

  /** Procedural dirt from an ARE layer as a three DataTexture. */
  static generateProceduralDirt(layer: IAreaDirtLayer): THREE.DataTexture | null {
    const pixels = generateDirtPixels(layer);
    if(!pixels){
      return null;
    }
    const tex = new THREE.DataTexture(pixels.data, pixels.size, pixels.size, THREE.RGBAFormat);
    tex.needsUpdate = true;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }
}
