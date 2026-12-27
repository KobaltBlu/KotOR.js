import { Box3, Sphere, Vector3, type Frustum } from "@math";
import { GRASS_PLAIN_FAR_DIST, computeGrassLodFraction, grassVisibleInstanceCount } from "@engine/managers/grass/grassDistribution";
import { GRASS_DETAIL_HIGH, type GrassDetail } from "@engine/render/gpu/grassDetail";

/**
 * Grass culling on the GPU: each frame the CPU picks, per spatial bin, the
 * prefix of clumps the distance LOD can still show (bins are shuffled, so a
 * prefix is an even thinning) and drops bins off screen; a compute pass then
 * tests those clumps one by one and packs the survivors, nearest first, into
 * a single indirect draw per room. Nothing it drops could have drawn a pixel.
 */

/** One spatial bin of a room's grass: a run of its packed clumps. */
export interface GrassCullBin {
  /** First clump in the room's clump buffer. */
  start: number;
  total: number;
  /** World bounds of the clump roots (nearest-distance LOD). */
  box: Box3;
  /** World sphere around every blade of the bin, bent and widened. */
  sphere: Sphere;
}

/** u32s per range: first clump, clump count, two unused. */
export const GRASS_CULL_RANGE_U32S = 4;

/** Distance buckets the cull pass sorts clumps into (BUCKETS in odysseyGrassCull.wgsl). */
export const GRASS_CULL_BUCKETS = 256;

/**
 * How far any vertex of a clump can reach from its root, as a multiple of
 * the clump's unbent extent (card corners lie within 0.58 quads across and
 * one quad up the basis): LOD widening stretches the across part at most
 * 1.7x, and the bend swings the height part along an arc whose direction is
 * kept off the up axis by only a tiny bias, so that part stays within
 * sqrt(2). 1.7 + sqrt(2) rounded up.
 */
export const GRASS_CULL_REACH = 3.2;
/** Extra reach per metre of distance, past the sub-pixel jitter temporal AA adds to the projection. */
export const GRASS_CULL_JITTER_SLACK = 0.01;
/** Keep-fraction slack, so float differences between the passes never drop a clump the vertex shader would grow. */
export const GRASS_CULL_KEEP_SLACK = 1e-4;

/** A clump's unbent extent from its basis axis lengths (see GRASS_CULL_REACH). */
export function grassClumpExtent(quadSize: number, right: number, up: number, forward: number): number {
  return quadSize * (0.58 * (right + forward) + up);
}

export interface GrassCullRanges {
  /** Ranges written. */
  ranges: number;
  /** Clumps across them: the most the compute pass can keep. */
  candidates: number;
  /** The largest range (workgroups across). */
  widest: number;
}

const _closest = new Vector3();

/** Keep fraction at a distance for a detail level (the shaders mirror this). */
export function grassKeepFraction(distance: number, detail: GrassDetail): number {
  if (detail.plain) return distance < GRASS_PLAIN_FAR_DIST ? 1 : 0;
  return computeGrassLodFraction(distance / detail.distanceScale) * detail.density;
}

/**
 * Fill `out` with each bin's LOD prefix (from its nearest root to the
 * camera) when the bin is in view. Bins are skipped when nothing survives
 * the LOD or when `frustum` is given and misses their sphere.
 */
export function collectGrassCullRanges(bins: readonly GrassCullBin[], camera: Vector3, frustum: Frustum | null, out: Uint32Array, detail: GrassDetail = GRASS_DETAIL_HIGH): GrassCullRanges {
  let ranges = 0;
  let candidates = 0;
  let widest = 0;
  for (const bin of bins) {
    bin.box.clampPoint(camera, _closest);
    const count = grassVisibleInstanceCount(bin.total, grassKeepFraction(_closest.distanceTo(camera), detail));
    if (count <= 0) continue;
    if (frustum && !frustum.intersectsSphere(bin.sphere)) continue;
    const o = ranges * GRASS_CULL_RANGE_U32S;
    out[o] = bin.start;
    out[o + 1] = count;
    out[o + 2] = 0;
    out[o + 3] = 0;
    ranges++;
    candidates += count;
    if (count > widest) widest = count;
  }
  return { ranges, candidates, widest };
}
