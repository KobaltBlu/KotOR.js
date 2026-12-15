/**
 * Part hit test for minigame collisions.
 * World segment → gob local → bounding-sphere cull → part mesh triangles → world hit.
 *
 * Triangle tests read each part node's MDL geometry (node-local vertices and
 * indices). A face only counts when the segment enters it from its front: a
 * swoop backing out of an obstacle, or leaving through its far side, is not a
 * new hit.
 *
 * @file MGHitCheck.ts
 */

import { MathUtils, Matrix4, Ray, Triangle, Vector3 } from "@math";

export interface MGHitCheckOut {
  point?: Vector3;
  normal?: Vector3;
}

/** The scene-node surface the hit check needs (structural; any scene node fits). */
export interface MGHitNode {
  matrixWorld: { elements: ArrayLike<number> };
  updateWorldMatrix?(updateParents: boolean, updateChildren: boolean): void;
  updateMatrixWorld?(force?: boolean): void;
  getWorldPosition?(target: Vector3): unknown;
  traverse(callback: (node: any) => void): void;
  userData?: Record<string, any>;
}

interface HitAttribute { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
interface HitGeometry {
  attributes: { position?: HitAttribute };
  index: { count: number; getX(i: number): number } | null;
  drawRange: { start: number; count: number };
  boundingSphere: { center: Vector3; radius: number } | null;
  computeBoundingSphere(): void;
}
interface HitMesh extends MGHitNode {
  geometry: HitGeometry;
}

const _inv = new Matrix4();
const _meshWorld = new Matrix4();
const _localFrom = new Vector3();
const _localTo = new Vector3();
const _bsCenter = new Vector3();
const _worldDir = new Vector3();
const _tmpClosest = new Vector3();
const _tmpPartPos = new Vector3();
const _tmpSeg = new Vector3();
const _tmpToCenter = new Vector3();
const _localRay = new Ray();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _hitLocal = new Vector3();
const _hitWorld = new Vector3();
const _bestNormal = new Vector3();

/**
 * Segment (fromWorld → toWorld) vs named Aurora part mesh under a gob root.
 * Returns true on hit; optional out.point / out.normal in world space.
 */
export function hitCheckPart(
  root: MGHitNode | undefined | null,
  part: MGHitNode | undefined | null,
  fromWorld: Vector3,
  toWorld: Vector3,
  out?: MGHitCheckOut,
): boolean {
  if(!root || !part){ return false; }

  const dx = toWorld.x - fromWorld.x;
  const dy = toWorld.y - fromWorld.y;
  const dz = toWorld.z - fromWorld.z;
  const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if(segLen < 1e-8){ return false; }

  root.updateWorldMatrix?.(true, false);
  if(typeof root.updateMatrixWorld === 'function'){
    root.updateMatrixWorld(true);
  }

  // Local-space BS cull (sphere test after inverse-orient).
  _inv.fromArray(root.matrixWorld.elements as number[]).invert();
  _localFrom.copy(fromWorld).applyMatrix4(_inv);
  _localTo.copy(toWorld).applyMatrix4(_inv);
  const radius = getLocalBoundingRadius(root, _bsCenter);
  if(radius > 0 && !segmentIntersectsSphere(_localFrom, _localTo, _bsCenter, radius)){
    return false;
  }

  const surfaces = collectSurfaces(part);
  if(!surfaces.length){
    return hitCheckPartSphereFallback(part, fromWorld, toWorld, out);
  }

  _worldDir.set(dx, dy, dz).multiplyScalar(1 / segLen);

  let bestDistance = Infinity;
  for(let m = 0; m < surfaces.length; m++){
    const surface = surfaces[m];

    _meshWorld.fromArray(surface.node.matrixWorld.elements as number[]);
    _inv.copy(_meshWorld).invert();
    _localRay.origin.copy(fromWorld).applyMatrix4(_inv);
    _localRay.direction.copy(fromWorld).add(_worldDir).applyMatrix4(_inv).sub(_localRay.origin).normalize();

    for(let i = surface.start; i + 2 < surface.end; i += 3){
      surface.vertex(surface.index(i), _a);
      surface.vertex(surface.index(i + 1), _b);
      surface.vertex(surface.index(i + 2), _c);

      const hit = _localRay.intersectTriangle(_a, _b, _c, true, _hitLocal);
      if(!hit){ continue; }

      _hitWorld.copy(_hitLocal).applyMatrix4(_meshWorld);
      const distance = _hitWorld.distanceTo(fromWorld);
      if(distance > segLen || distance >= bestDistance){ continue; }
      bestDistance = distance;
      if(out?.normal){
        Triangle.getNormal(_a, _b, _c, _bestNormal).transformDirection(_meshWorld).normalize();
      }
    }
  }
  if(bestDistance === Infinity){ return false; }

  if(out?.point){
    out.point.copy(fromWorld).addScaledVector(_worldDir, bestDistance);
  }
  if(out?.normal){
    out.normal.copy(_bestNormal);
  }
  return true;
}

/** A part node's triangles in node-local space, placed by the node's world matrix. */
interface HitSurface {
  node: MGHitNode;
  start: number;
  end: number;
  index(i: number): number;
  vertex(i: number, out: Vector3): Vector3;
}

/** The MDL mesh data a model node keeps, whether or not it is drawn. */
interface MdlMeshData {
  vertices?: ArrayLike<number>;
  faceIndices?: ArrayLike<number>;
}

/**
 * Triangles under the part: built scene meshes, or the node's own MDL mesh
 * data. Hit parts (hitbullet) are not drawn, so the renderer builds no mesh
 * for them and their MDL vertices and faces are what the test reads.
 */
function collectSurfaces(root: MGHitNode): HitSurface[] {
  const surfaces: HitSurface[] = [];
  root.traverse((obj: Partial<HitMesh> & { odysseyModelNode?: MdlMeshData }) => {
    const geometry = obj.geometry as (HitGeometry & { isOdysseyNodeGeometry?: boolean }) | undefined;
    if(geometry?.isOdysseyNodeGeometry){
      const position = geometry.attributes.position;
      if(!position){ return; }
      const index = geometry.index;
      const count = index ? index.count : position.count;
      surfaces.push({
        node: obj as MGHitNode,
        start: Math.max(0, geometry.drawRange.start),
        end: Math.min(count, geometry.drawRange.start + geometry.drawRange.count),
        index: index ? (i) => index.getX(i) : (i) => i,
        vertex: (i, out) => out.set(position.getX(i), position.getY(i), position.getZ(i)),
      });
      return;
    }
    const mdl = obj.odysseyModelNode;
    const vertices = mdl?.vertices;
    const faces = mdl?.faceIndices;
    if(!vertices?.length || !faces?.length){ return; }
    surfaces.push({
      node: obj as MGHitNode,
      start: 0,
      end: faces.length,
      index: (i) => faces[i],
      vertex: (i, out) => out.set(vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]),
    });
  });
  return surfaces;
}

function getLocalBoundingRadius(root: MGHitNode, centerOut: Vector3): number {
  // Prefer mdl-local geometry BS when the root is a mesh; otherwise skip cull
  // (world Box3 from setFromObject is not safe in local space).
  const mesh = root as Partial<HitMesh>;
  if((mesh.geometry as { isOdysseyNodeGeometry?: boolean } | undefined)?.isOdysseyNodeGeometry){
    if(!mesh.geometry!.boundingSphere){
      mesh.geometry.computeBoundingSphere();
    }
    const bs = mesh.geometry.boundingSphere;
    if(bs){
      centerOut.copy(bs.center);
      return Math.max(bs.radius, 0);
    }
  }
  centerOut.set(0, 0, 0);
  return 0;
}

function segmentIntersectsSphere(
  a: Vector3,
  b: Vector3,
  center: Vector3,
  radius: number,
): boolean {
  _tmpSeg.copy(b).sub(a);
  const lenSq = _tmpSeg.lengthSq();
  let t = 0;
  if(lenSq > 1e-12){
    t = MathUtils.clamp(_tmpToCenter.copy(center).sub(a).dot(_tmpSeg) / lenSq, 0, 1);
  }
  _tmpClosest.copy(a).addScaledVector(_tmpSeg, t);
  return _tmpClosest.distanceToSquared(center) <= radius * radius;
}

/**
 * When part has no triangles: segment vs part world sphere (userData.sphereRadius ?? 0.5).
 */
export function hitCheckPartSphereFallback(
  part: MGHitNode,
  fromWorld: Vector3,
  toWorld: Vector3,
  out?: MGHitCheckOut,
): boolean {
  const r = (part as any).userData?.sphereRadius ?? 0.5;
  part.getWorldPosition?.(_tmpPartPos);
  _tmpSeg.copy(toWorld).sub(fromWorld);
  const lenSq = _tmpSeg.lengthSq();
  let t = 0;
  if(lenSq > 1e-12){
    t = MathUtils.clamp(
      _tmpToCenter.copy(_tmpPartPos).sub(fromWorld).dot(_tmpSeg) / lenSq,
      0,
      1,
    );
  }
  const closest = _worldDir.copy(fromWorld).addScaledVector(_tmpSeg, t);
  if(closest.distanceToSquared(_tmpPartPos) > r * r){ return false; }
  if(out?.point){ out.point.copy(closest); }
  if(out?.normal){
    out.normal.copy(closest).sub(_tmpPartPos);
    if(out.normal.lengthSq() < 1e-12){
      out.normal.copy(toWorld).sub(fromWorld).negate();
    }
    out.normal.normalize();
  }
  return true;
}
