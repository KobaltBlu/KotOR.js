import { Vector3 } from "@math";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import type { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";

/**
 * Walkmesh islands: groups of walkable faces in a room walkmesh that no
 * walkable face edge joins to the rest of the room and that have no room
 * transition, such as the walkable top of a morgue slab (TSL 101PER). A
 * walker on the floor cannot plan onto one, so a goal on an island it is not
 * standing on can never be reached.
 */

type WalkComponents = {
  version: number;
  /** Component id per walkable face index. */
  component: Int32Array;
  /** Per component id: true when it is an island. */
  island: boolean[];
  faceIndex: Map<OdysseyFace3, number>;
};

const cache = new WeakMap<OdysseyWalkMesh, WalkComponents>();

function buildComponents(walkmesh: OdysseyWalkMesh): WalkComponents {
  const faces = walkmesh.walkableFaces || [];
  const n = faces.length;
  const component = new Int32Array(n).fill(-1);
  const faceIndex = new Map<OdysseyFace3, number>();
  for(let i = 0; i < n; i++) faceIndex.set(faces[i], i);

  const sizes: number[] = [];
  const stack: number[] = [];
  for(let i = 0; i < n; i++){
    if(component[i] !== -1) continue;
    const id = sizes.length;
    let size = 0;
    component[i] = id;
    stack.push(i);
    while(stack.length){
      const f = stack.pop()!;
      size++;
      const adjacent = (faces[f] as any)?.adjacent as number[] | undefined;
      if(!adjacent) continue;
      for(let k = 0; k < adjacent.length; k++){
        const j = adjacent[k];
        if(j >= 0 && j < n && component[j] === -1){
          component[j] = id;
          stack.push(j);
        }
      }
    }
    sizes.push(size);
  }

  const hasTransition = new Array<boolean>(sizes.length).fill(false);
  walkmesh.edges?.forEach((edge) => {
    if(!edge || edge.transition === -1 || !edge.face) return;
    const i = faceIndex.get(edge.face);
    if(i !== undefined) hasTransition[component[i]] = true;
  });

  let largest = 0;
  for(let c = 1; c < sizes.length; c++){
    if(sizes[c] > sizes[largest]) largest = c;
  }
  const island = sizes.map((_, c) => c !== largest && !hasTransition[c]);

  return { version: walkmesh.geometryVersion ?? 0, component, island, faceIndex };
}

function getComponents(walkmesh: OdysseyWalkMesh): WalkComponents {
  let info = cache.get(walkmesh);
  if(!info || info.version !== (walkmesh.geometryVersion ?? 0)){
    info = buildComponents(walkmesh);
    cache.set(walkmesh, info);
  }
  return info;
}

function componentOf(face: OdysseyFace3 | undefined): { walkmesh: OdysseyWalkMesh; id: number; island: boolean } | undefined {
  const walkmesh = (face as any)?.walkmesh as OdysseyWalkMesh | undefined;
  if(!face || !walkmesh) return undefined;
  const info = getComponents(walkmesh);
  const i = info.faceIndex.get(face);
  if(i === undefined) return undefined;
  const id = info.component[i];
  return { walkmesh, id, island: info.island[id] };
}

/** True when `face` lies on a walkmesh island (see the file comment). */
export function isWalkIslandFace(face: OdysseyFace3 | undefined): boolean {
  return !!componentOf(face)?.island;
}

/**
 * True when a goal on `goalFace` is on an island the walker standing on
 * `walkerFace` is not on, so no plan can reach it.
 */
export function isStrandedWalkGoal(
  goalFace: OdysseyFace3 | undefined,
  walkerFace: OdysseyFace3 | undefined
): boolean {
  const goal = componentOf(goalFace);
  if(!goal?.island) return false;
  const walker = componentOf(walkerFace);
  return !(walker && walker.walkmesh === goal.walkmesh && walker.id === goal.id);
}

const _closest = new Vector3();

/**
 * Closest point to `point` on the walkable faces joined to `walkerFace` (the
 * part of its room walkmesh the walker can plan across). Used when a goal is
 * stranded on an island and no open spot lies close beside it: the walk then
 * ends as near to the goal as the walker can get. Returns false when the
 * walker's face is unknown.
 */
export function nearestPointOnWalkerPart(
  walkerFace: OdysseyFace3 | undefined,
  point: Vector3,
  out: Vector3
): boolean {
  const walker = componentOf(walkerFace);
  if(!walker) return false;
  const info = getComponents(walker.walkmesh);
  const faces = walker.walkmesh.walkableFaces || [];
  let best = Infinity;
  for(let i = 0; i < faces.length; i++){
    if(info.component[i] !== walker.id) continue;
    const triangle = (faces[i] as any)?.triangle;
    if(!triangle) continue;
    triangle.closestPointToPoint(point, _closest);
    const dx = _closest.x - point.x, dy = _closest.y - point.y;
    const d = dx * dx + dy * dy;
    if(d < best){
      best = d;
      out.copy(_closest);
    }
  }
  return best !== Infinity;
}
