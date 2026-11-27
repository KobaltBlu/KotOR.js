import * as THREE from "three";
import type { AreaMap } from "@engine/module/area/AreaMap";

type Entry = { texture: THREE.DataTexture; pixels: Uint8Array; revision: number };

const entries = new WeakMap<AreaMap, Entry>();

/**
 * three texture for an {@link AreaMap}'s fog-of-war mask (R8, one texel per
 * map cell). The area map only keeps the pixel buffer and a revision; the
 * texture is (re)created here and re-uploaded when the revision moves.
 */
export function getAreaMapFogTexture(areaMap: AreaMap): THREE.DataTexture {
  let entry = entries.get(areaMap);
  const pixels = areaMap.fogAlphaPixelData;
  if(!entry || entry.pixels !== pixels){
    entry?.texture.dispose();
    // WebGL2 texStorage2D rejects unsized AlphaFormat; R8 matches fog mask (1 bpp).
    const texture = new THREE.DataTexture(
      pixels as any, areaMap.mapResX + 1, areaMap.mapResY + 1, THREE.RedFormat, THREE.UnsignedByteType
    );
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.flipY = true;
    texture.needsUpdate = true;
    entry = { texture, pixels, revision: areaMap.fogAlphaRevision };
    entries.set(areaMap, entry);
  }else if(entry.revision !== areaMap.fogAlphaRevision){
    entry.revision = areaMap.fogAlphaRevision;
    entry.texture.needsUpdate = true;
  }
  return entry.texture;
}
