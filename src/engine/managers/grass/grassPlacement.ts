import { Matrix4, Triangle, Vector2, Vector3, Vector4 } from "@math";
import type { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import type { OdysseyFace3 } from "@engine/render/odyssey";
import {
  GRASS_BIN_CELL_SIZE,
  GRASS_DENSITY_SCALE,
  binCellKey,
  computeFaceGrassCount,
  computeGrassBoundaryEdges,
  faceVertexPositions,
  grassMeshOffset,
  grassValueNoise,
  normalizeGrassProbability,
  pickGrassTextureQuad,
  resolveGrassFaces,
  shuffleInPlace,
  triangleR2Barycentric,
  type GrassFaceSource,
} from "@engine/managers/grass/grassDistribution";

/** One grass clump: its basis (right*width, up*height, forward*width, root) and look. */
export type GrassBladePlacement = {
  matrix: Matrix4;
  grassQuads: [number, number, number];
  lightmapUV: Vector2;
  seed: number;
  brightness: number;
  dryness: number;
  worldX: number;
  worldY: number;
};

/** A room's grass, renderer free: clumps grouped into spatial bins. */
export type GrassRoomLayout = {
  /** Offset of the clump roots from world space (AABB sources are room-local). */
  offset: Vector3;
  /** Clumps per spatial bin, each shuffled so any prefix is an even subset. */
  bins: GrassBladePlacement[][];
  /** Laid out as the originals do (plainGrassBlades), not as Enhanced Grass. */
  plain?: boolean;
  /** The AABB lightmap the clumps' lightmap UVs index, when they have one. */
  lightmap?: string;
};

/** What a room needs to grow grass (an AreaRoom satisfies it). */
export interface GrassRoomSource {
  position: Vector3;
  model?: object | null;
  collisionManager?: { walkmesh?: unknown } | null;
}

/** Blend of face normal -> world up for blade growth direction. */
const GRASS_UPRIGHT_BIAS = 0.7;
/** Fraction of quadSize over which blades taper down at grass borders. */
const GRASS_EDGE_TAPER = 0.6;

const _edge = new Vector3();
const _point = new Vector3();
const _closest = new Vector3();

function pointToSegmentDistance(point: Vector3, segA: Vector3, segB: Vector3): number {
  _edge.subVectors(segB, segA);
  _point.subVectors(point, segA);
  const edgeLenSq = _edge.lengthSq();
  if (edgeLenSq <= 0) return point.distanceTo(segA);
  const t = Math.max(0, Math.min(1, _point.dot(_edge) / edgeLenSq));
  _closest.copy(segA).addScaledVector(_edge, t);
  return point.distanceTo(_closest);
}

/** The ARE grass probabilities (LL, LR, UL, UR), normalized. */
export function grassProbability(grass: { probability: { lowerLeft: number; lowerRight: number; upperLeft: number; upperRight: number } }): Vector4 {
  const probability = new Vector4(
    grass.probability.lowerLeft,
    grass.probability.lowerRight,
    grass.probability.upperLeft,
    grass.probability.upperRight,
  );
  normalizeGrassProbability(probability);
  return probability;
}

/**
 * Scatter clumps over a room's grass faces (WOK or AABB): R2 sequence per
 * face scaled by density, tapered at borders with non-grass, upright-biased
 * growth, random yaw, meadow-scale height and dryness patches.
 */
export function placeGrassBlades(
  room: GrassRoomSource,
  faces: OdysseyFace3[],
  source: GrassFaceSource,
  aabbVertices: ArrayLike<number> | undefined,
  walkmesh: any,
  aabb: OdysseyModelNodeAABB | undefined,
  density: number,
  quadSize: number,
  probability: Vector4,
): GrassBladePlacement[] {
  const placements: GrassBladePlacement[] = [];
  const FA = new Vector3();
  const FB = new Vector3();
  const FC = new Vector3();
  const normal = new Vector3();
  const up = new Vector3();
  const right = new Vector3();
  const forward = new Vector3();
  const root = new Vector3();
  const tmp = new Vector3();
  const bary = new Vector3();
  const basis = new Matrix4();
  const uvA = new Vector2();
  const uvB = new Vector2();
  const uvC = new Vector2();
  const worldUp = new Vector3(0, 0, 1);
  const triangle = new Triangle();

  const boundary = computeGrassBoundaryEdges(faces, source, aabbVertices, walkmesh);
  const taper = quadSize * GRASS_EDGE_TAPER;
  // WOK verts are already world-space; AABB verts are local to room+aabb.
  const roomOffset = grassMeshOffset(source, room.position, aabb?.position);

  const uv2 = aabb?.tvectors?.[1];
  // Lightmap UVs are authored on the AABB/MDL mesh, not the WOK.
  const hasLightmapUV = !!(source === "aabb" && aabb?.textureMap2 && uv2?.length);

  for (let k = 0; k < faces.length; k++) {
    const face = faces[k];
    faceVertexPositions(face, source, aabbVertices, walkmesh, FA, FB, FC);
    triangle.set(FA, FB, FC);
    const grassCount = computeFaceGrassCount(triangle.getArea(), density, GRASS_DENSITY_SCALE);
    if (grassCount < 1) continue;

    if (face.normal) normal.copy(face.normal);
    else normal.set(0, 0, 0);
    if (normal.lengthSq() < 1e-10) {
      triangle.getNormal(normal);
      if (normal.lengthSq() < 1e-10) normal.set(0, 0, 1);
    }
    normal.normalize();
    if (normal.z < 0) normal.negate();
    // Grass grows toward the sky, leaning only a little with the slope.
    up.copy(normal).lerp(worldUp, GRASS_UPRIGHT_BIAS).normalize();

    const edges = boundary[k];

    if (hasLightmapUV && uv2) {
      uvA.set(uv2[face.a * 2], uv2[face.a * 2 + 1]);
      uvB.set(uv2[face.b * 2], uv2[face.b * 2 + 1]);
      uvC.set(uv2[face.c * 2], uv2[face.c * 2 + 1]);
    }

    const offU = Math.random();
    const offV = Math.random();
    for (let j = 0; j < grassCount; j++) {
      triangleR2Barycentric(j, offU, offV, bary);
      const wa = bary.x;
      const wb = bary.y;
      const wc = bary.z;
      root.set(
        wa * FA.x + wb * FB.x + wc * FC.x,
        wa * FA.y + wb * FB.y + wc * FC.y,
        wa * FA.z + wb * FB.z + wc * FC.z,
      );

      // Taper toward borders with paths/walls instead of a hard bald strip.
      let edgeScale = 1;
      if (edges) {
        let d = Infinity;
        if (edges & 1) d = Math.min(d, pointToSegmentDistance(root, FA, FB));
        if (edges & 2) d = Math.min(d, pointToSegmentDistance(root, FB, FC));
        if (edges & 4) d = Math.min(d, pointToSegmentDistance(root, FC, FA));
        if (d < taper) {
          const t = d / taper;
          if (t < 0.12) continue;
          edgeScale = 0.3 + 0.7 * t * t * (3 - 2 * t);
        }
      }

      const wx = root.x + roomOffset.x;
      const wy = root.y + roomOffset.y;
      // Meadow-scale height patches + per-clump jitter.
      const patch = grassValueNoise(wx * 0.11, wy * 0.11);
      const heightScale = (0.7 + 0.55 * patch) * (0.85 + Math.random() * 0.3) * edgeScale;
      const widthScale = (0.85 + Math.random() * 0.3) * (0.6 + 0.4 * edgeScale);

      // Random yaw about the growth axis.
      const yaw = Math.random() * Math.PI * 2;
      tmp.set(Math.cos(yaw), Math.sin(yaw), 0);
      right.copy(tmp).addScaledVector(up, -tmp.dot(up)).normalize();
      forward.crossVectors(right, up).normalize();

      basis.makeBasis(
        right.multiplyScalar(widthScale),
        tmp.copy(up).multiplyScalar(heightScale),
        forward.multiplyScalar(widthScale),
      );
      basis.setPosition(root);

      const lm = new Vector2(0, 0);
      if (hasLightmapUV) {
        lm.set(
          uvA.x * wa + uvB.x * wb + uvC.x * wc,
          uvA.y * wa + uvB.y * wb + uvC.y * wc,
        );
      }

      const dryPatch = grassValueNoise(wx * 0.07 + 31.7, wy * 0.07 - 12.3);
      placements.push({
        matrix: basis.clone(),
        grassQuads: [
          pickGrassTextureQuad(probability),
          pickGrassTextureQuad(probability),
          pickGrassTextureQuad(probability),
        ],
        lightmapUV: lm,
        seed: Math.random(),
        brightness: 0.86 + Math.random() * 0.22,
        dryness: Math.max(0, dryPatch - 0.55) * 1.6 * (0.6 + Math.random() * 0.4),
        worldX: wx,
        worldY: wy,
      });
    }
  }

  return placements;
}

/** Group clumps into world-space cells and shuffle each, so a prefix is an even LOD subset. */
export function binGrassPlacements(placements: GrassBladePlacement[], cellSize = GRASS_BIN_CELL_SIZE): GrassBladePlacement[][] {
  const buckets = new Map<string, GrassBladePlacement[]>();
  for (const p of placements) {
    const key = binCellKey(p.worldX, p.worldY, cellSize);
    let list = buckets.get(key);
    if (!list) buckets.set(key, list = []);
    list.push(p);
  }
  const bins: GrassBladePlacement[][] = [];
  for (const list of buckets.values()) {
    if (!list.length) continue;
    shuffleInPlace(list);
    bins.push(list);
  }
  return bins;
}

/** The C runtime's random numbers, which the originals seed for each triangle. */
export function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 214013) + 2531011) >>> 0;
    return ((state >>> 16) & 0x7fff) % 10000 * 0.0001;
  };
}

/**
 * Grass as the originals plant it: area x density flat blades a triangle, each
 * upright with a turn of its own, gathered toward the triangle's middle, and
 * only their top edge larger or smaller. The same on every visit.
 */
export function plainGrassBlades(
  room: GrassRoomSource,
  faces: OdysseyFace3[],
  source: GrassFaceSource,
  aabbVertices: ArrayLike<number> | undefined,
  walkmesh: any,
  aabb: OdysseyModelNodeAABB | undefined,
  density: number,
  probability: Vector4,
): GrassBladePlacement[] {
  const placements: GrassBladePlacement[] = [];
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  const [a, b, c] = corners;
  const triangle = new Triangle();
  const offset = grassMeshOffset(source, room.position, aabb?.position);
  const uv2 = source === "aabb" && aabb?.textureMap2 ? aabb.tvectors?.[1] : undefined;
  for (const face of faces) {
    faceVertexPositions(face, source, aabbVertices, walkmesh, a, b, c);
    triangle.set(a, b, c);
    const count = Math.round(triangle.getArea() * density);
    if (!(count > 0)) continue;
    const random = seededRand(Math.round(c.z + offset.z + b.y + offset.y + a.x + offset.x));
    for (let i = 0; i < count; i++) {
      let wa = random(), wb = random(), wc = random();
      const sum = wa + wb + wc;
      if (sum !== 0) { wa /= sum; wb /= sum; wc /= sum; }
      const yaw = random() * Math.PI * 2;
      const quad = pickGrassTextureQuad(probability, random);
      const top = (random() - 0.5) * 0.4 + 1;
      const x = wa * a.x + wb * b.x + wc * c.x;
      const y = wa * a.y + wb * b.y + wc * c.y;
      const z = wa * a.z + wb * b.z + wc * c.z;
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const matrix = new Matrix4().makeBasis(new Vector3(cos, sin, 0), new Vector3(0, 0, top), new Vector3(sin, -cos, 0)).setPosition(x, y, z);
      const lightmapUV = new Vector2(0, 0);
      if (uv2?.length) {
        lightmapUV.set(
          uv2[face.a * 2] * wa + uv2[face.b * 2] * wb + uv2[face.c * 2] * wc,
          uv2[face.a * 2 + 1] * wa + uv2[face.b * 2 + 1] * wb + uv2[face.c * 2 + 1] * wc,
        );
      }
      placements.push({ matrix, grassQuads: [quad, quad, quad], lightmapUV, seed: 0, brightness: 1, dryness: 0, worldX: x + offset.x, worldY: y + offset.y });
    }
  }
  return placements;
}

/**
 * A room's grass layout from its ARE grass settings and walkmesh (or AABB);
 * null when the area has no grass or the room has no grass faces.
 */
export function layoutRoomGrass(
  room: GrassRoomSource,
  grass: { density?: number; quadSize?: number; probability: { lowerLeft: number; lowerRight: number; upperLeft: number; upperRight: number } } | undefined,
  aabb: OdysseyModelNodeAABB | undefined,
  enhanced = false,
): GrassRoomLayout | null {
  const density = grass?.density ?? 0;
  const quadSize = grass?.quadSize ?? 0;
  if (!grass || !(density > 0) || !(quadSize > 0)) return null;
  const walkmesh = room.collisionManager?.walkmesh;
  const resolved = resolveGrassFaces(walkmesh as never, aabb);
  if (!resolved.faces.length) return null;
  const { faces, source, aabbVertices } = resolved;
  const placements = enhanced
    ? placeGrassBlades(room, faces, source, aabbVertices, resolved.walkmesh, aabb, density, quadSize, grassProbability(grass))
    : plainGrassBlades(room, faces, source, aabbVertices, resolved.walkmesh, aabb, density, grassProbability(grass));
  if (!placements.length) return null;
  return {
    offset: grassMeshOffset(resolved.source, room.position, aabb?.position),
    bins: binGrassPlacements(placements),
    plain: !enhanced,
    lightmap: resolved.source === "aabb" ? aabb?.textureMap2 : undefined,
  };
}
