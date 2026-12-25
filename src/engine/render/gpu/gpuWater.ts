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
let refraction = false;
let foam = false;

/**
 * Gives a water material the current shading: enhanced water reads the
 * opaque scene depth; with Water Refraction it also reads the opaque scene
 * colour, to show it bent through the waves. Shoreline Foam swaps in the
 * lapping foam lines.
 */
function applyWaterShading(material: Material): void {
  const refracts = enhanced && refraction;
  if (enhanced) {
    material.defines.USE_WATER_ENHANCED = true;
    delete material.defines.USE_PLAIN_WATER;
  } else {
    delete material.defines.USE_WATER_ENHANCED;
    material.defines.USE_PLAIN_WATER = true;
  }
  if (refracts) material.defines.USE_WATER_REFRACTION = true;
  else delete material.defines.USE_WATER_REFRACTION;
  if (enhanced && foam) material.defines.USE_WATER_FOAM = true;
  else delete material.defines.USE_WATER_FOAM;
  material.readsSceneDepth = enhanced;
  material.readsSceneColor = refracts;
  material.markStateChanged();
}

function applyToAll(): void {
  for (const ref of waterMaterials) {
    const material = ref.deref();
    if (material) applyWaterShading(material);
    else waterMaterials.delete(ref);
  }
}

/** Track a water material and give it the current water shading. */
export function registerWaterMaterial(material: Material): void {
  waterMaterials.add(new WeakRef(material));
  applyWaterShading(material);
}

/** Switch every water material between the original and the enhanced shading. */
export function setEnhancedWater(enabled: boolean): void {
  if (enabled === enhanced) return;
  enhanced = enabled;
  applyToAll();
}

/** Switch refraction on enhanced water on or off. */
export function setWaterRefraction(enabled: boolean): void {
  if (enabled === refraction) return;
  refraction = enabled;
  if (enhanced) applyToAll();
}

/** Switch shoreline foam on enhanced water on or off. */
export function setWaterFoam(enabled: boolean): void {
  if (enabled === foam) return;
  foam = enabled;
  if (enhanced) applyToAll();
}

export function waterFoamActive(): boolean {
  return enhanced && foam;
}

export function waterRefractionActive(): boolean {
  return enhanced && refraction;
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
