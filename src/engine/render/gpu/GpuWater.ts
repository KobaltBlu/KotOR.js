import type { Material } from "@gpu";

/**
 * The Enhanced Water option swaps water shading in place: every water
 * material (TXI wateralpha with a bump map) is registered here, and turning
 * the option on or off flips the USE_WATER_ENHANCED shading on each of them
 * and on any loaded later. Enhanced water reads the opaque scene depth for
 * its thickness, so it also asks the renderer for it.
 */
const waterMaterials = new Set<WeakRef<Material>>();
let enhanced = false;

function applyEnhancedWater(material: Material, enabled: boolean): void {
  if (enabled) material.defines.USE_WATER_ENHANCED = true;
  else delete material.defines.USE_WATER_ENHANCED;
  material.readsSceneDepth = enabled;
  material.markStateChanged();
}

/** Track a water material and give it the current water shading. */
export function registerWaterMaterial(material: Material): void {
  waterMaterials.add(new WeakRef(material));
  if (enhanced) applyEnhancedWater(material, true);
}

/** Switch every water material between the original and the enhanced shading. */
export function setEnhancedWater(enabled: boolean): void {
  if (enabled === enhanced) return;
  enhanced = enabled;
  for (const ref of waterMaterials) {
    const material = ref.deref();
    if (material) applyEnhancedWater(material, enabled);
    else waterMaterials.delete(ref);
  }
}

export function enhancedWaterActive(): boolean {
  return enhanced;
}

/** Water materials still alive (for tests and the debug view). */
export function waterMaterialCount(): number {
  let count = 0;
  for (const ref of waterMaterials) {
    if (ref.deref()) count++;
    else waterMaterials.delete(ref);
  }
  return count;
}
