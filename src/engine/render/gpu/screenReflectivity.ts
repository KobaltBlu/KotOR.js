/**
 * Material flag (beside the Force Sight flags 1 and 2 in params0.w): the
 * surface keeps its envmap and writes no reflectivity for screen-space
 * reflections.
 */
export const NO_SCREEN_REFLECTIONS_FLAG = 4;

/**
 * Normal change per pixel (radians, roughly) from which screen-space
 * reflections start to fade on a curved surface. Matches SSR_CURVATURE_START
 * in odysseyStatic.wgsl.
 */
export const SSR_CURVATURE_START = 0.03;
/**
 * Normal change per pixel at which they are gone and only the envmap shows.
 * Matches SSR_CURVATURE_END in odysseyStatic.wgsl.
 */
export const SSR_CURVATURE_END = 0.12;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * The reflectivity a surface writes for screen-space reflections (what the
 * shader stores in the scene normals' alpha): its envmap mask, none on a
 * model that opts out, fading out on tightly curved surfaces.
 */
export function screenReflectivity(envmapMask: number, materialFlags: number, curvature: number): number {
  if ((materialFlags & NO_SCREEN_REFLECTIONS_FLAG) !== 0) return 0;
  return envmapMask * (1 - smoothstep(SSR_CURVATURE_START, SSR_CURVATURE_END, curvature));
}
