import type { OdysseyFace3 } from "@engine/render/odyssey";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { isWalkCheckBlockingFace } from "@engine/pathfinding/walkCheckMaterialMask";
import { WalkFaceGrid, getWalkmeshGeometryEpoch } from "@engine/pathfinding/WalkFaceGrid";

/**
 * The room faces that can stop a walker, indexed apart from the floor. A step
 * in the open has none near it, and learns so from a cell or two instead of
 * collecting every face around it.
 *
 * @file blockingFaces.ts
 */

type RoomWithWalkmesh = { collisionManager?: { walkmesh?: OdysseyWalkMesh } } | undefined;

type BlockingFaces = {
  rooms: readonly RoomWithWalkmesh[];
  epoch: number;
  /** Each room's walkmesh, faces and revision as indexed. */
  walkmeshes: (OdysseyWalkMesh | undefined)[];
  faces: (readonly OdysseyFace3[] | undefined)[];
  revisions: (number | undefined)[];
  grid: WalkFaceGrid;
};

const _byArea = new WeakMap<object, BlockingFaces>();

/** Candidate queries are shared between boxes that agree to the millimetre. */
const PAD = 0.002;

function isCurrent(known: BlockingFaces, rooms: readonly RoomWithWalkmesh[]): boolean {
  if(known.rooms !== rooms || known.walkmeshes.length !== rooms.length) return false;
  const epoch = getWalkmeshGeometryEpoch();
  if(known.epoch === epoch) return true;
  // Something changed somewhere (a door swapping its walkmesh counts): look whether it was a room.
  for(let i = 0; i < rooms.length; i++){
    const walkmesh = rooms[i]?.collisionManager?.walkmesh;
    if(
      known.walkmeshes[i] !== walkmesh ||
      known.faces[i] !== walkmesh?.faces ||
      known.revisions[i] !== walkmesh?.renderRevision
    ) return false;
  }
  known.epoch = epoch;
  return true;
}

/** False when no room face that stops walking lies within the box (XY). */
export function hasBlockingFaceNear(
  area: object,
  rooms: readonly RoomWithWalkmesh[],
  minX: number, minY: number, maxX: number, maxY: number
): boolean {
  let known = _byArea.get(area);
  if(!known || !isCurrent(known, rooms)){
    const walkmeshes = rooms.map((room) => room?.collisionManager?.walkmesh);
    const blocking: OdysseyFace3[] = [];
    for(const walkmesh of walkmeshes){
      for(const face of walkmesh?.faces ?? []){
        if(isWalkCheckBlockingFace(face)) blocking.push(face);
      }
    }
    known = {
      rooms,
      epoch: getWalkmeshGeometryEpoch(),
      walkmeshes,
      faces: walkmeshes.map((walkmesh) => walkmesh?.faces),
      revisions: walkmeshes.map((walkmesh) => walkmesh?.renderRevision),
      grid: new WalkFaceGrid(blocking),
    };
    _byArea.set(area, known);
  }
  return known.grid.anyFaceTouches(minX - PAD, minY - PAD, maxX + PAD, maxY + PAD);
}
