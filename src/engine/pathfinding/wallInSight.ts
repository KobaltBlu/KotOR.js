import { Box3, Matrix4, Vector3 } from "@math";
import { isLineOfSightBlockingFace } from "@engine/pathfinding/walkCheckMaterialMask";

const _lineBox = new Box3();
const _faces: any[] = [];
const _toWalkmesh = new Matrix4();
const _localFrom = new Vector3();
const _localTo = new Vector3();
const _faceNormal = new Vector3();
const _edgeA = new Vector3();
const _edgeB = new Vector3();
const _crossing = new Vector3();

/**
 * How far along the line it goes through the face, from 0 to 1, or -1. The line
 * has to start on the front side of the face, or on it, and come out behind it,
 * or end on it.
 */
function crossFace(from: Vector3, to: Vector3, corners: Vector3[]): number {
  _edgeA.subVectors(corners[1], corners[0]);
  _edgeB.subVectors(corners[2], corners[1]);
  _faceNormal.crossVectors(_edgeA, _edgeB);
  if(_faceNormal.length() < 1e-8) return -1;
  _faceNormal.normalize();
  const plane = _faceNormal.dot(corners[0]);
  const start = _faceNormal.dot(from) - plane;
  const end = _faceNormal.dot(to) - plane;
  if(start < 0 || end > 0 || start === end) return -1;
  const along = start / (start - end);
  _crossing.lerpVectors(from, to, along);
  for(let i = 0; i < 3; i++){
    _edgeA.subVectors(corners[(i + 1) % 3], corners[i]);
    _edgeB.subVectors(_crossing, corners[i]);
    if(_edgeA.cross(_edgeB).dot(_faceNormal) < 0) return -1;
  }
  return along;
}

/**
 * Where the line first meets a wall or floor of the rooms that hides things.
 * Both games look through these from behind: only the front of one is in the way.
 */
export function findWallInSight(rooms: any[] | undefined, from: Vector3, to: Vector3, hitPoint: Vector3): boolean {
  let nearest = Infinity;
  _lineBox.setFromPoints([from, to]).expandByScalar(0.05);
  for(const room of rooms ?? []){
    const wok = room?.collisionManager?.walkmesh;
    if(!wok?.faces?.length) continue;
    if(wok.matrixWorld) _toWalkmesh.copy(wok.matrixWorld).invert();
    else _toWalkmesh.identity();
    _localFrom.copy(from).applyMatrix4(_toWalkmesh);
    _localTo.copy(to).applyMatrix4(_toWalkmesh);
    for(const face of wok.getFacesInBox?.(_lineBox, _faces) ?? wok.faces){
      if(!isLineOfSightBlockingFace(face)) continue;
      const corners = [wok.vertices[face.a], wok.vertices[face.b], wok.vertices[face.c]];
      if(!corners.every(Boolean)) continue;
      const along = crossFace(_localFrom, _localTo, corners);
      if(along >= 0 && along < nearest) nearest = along;
    }
  }
  if(nearest === Infinity) return false;
  hitPoint.lerpVectors(from, to, nearest);
  return true;
}
