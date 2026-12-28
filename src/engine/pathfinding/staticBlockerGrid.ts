import type { Area } from "@engine/module/area/Area";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Euler, Matrix4 } from "@math";
import {
  composeDoorWalkmeshLocalToWorld,
  walkmeshWorldAabbXY,
} from "@engine/pathfinding/doorWalkmeshMatrix";
import { invalidateWalkmeshEdgeClearCache } from "@engine/pathfinding/walkmeshEdgeClearCache";
import { invalidatePthStaticEdgeTable } from "@engine/pathfinding/pthStaticEdgeTable";

/**
 * Uniform XY hash for door / placeable static-blocker pruning.
 * Rebuild when area door/placeable membership or door open-state changes.
 *
 * @file staticBlockerGrid.ts
 */

const CELL_SIZE = 5;
const CELL_INV = 1 / CELL_SIZE;
const _doorAabbBox = {
  min: { x: 0, y: 0 },
  max: { x: 0, y: 0 },
};

type StaticBlockerCell = {
  doors: Door[];
  placeables: Placeable[];
};

export type StaticBlockerGrid = {
  cells: Map<number, StaticBlockerCell>;
  /** Objects with no usable AABB — always considered for detailed tests. */
  alwaysDoors: Door[];
  alwaysPlaceables: Placeable[];
  /** Query results by the block of cells they cover; the grid is replaced when anything in it changes. */
  results: Map<number, StaticBlockers>;
};

/** Shared between queries: read only. */
export type StaticBlockers = { readonly doors: readonly Door[]; readonly placeables: readonly Placeable[] };

/** Most cell blocks kept, and the widest (in cells) that is. */
const MAX_RESULTS = 4096;
const MAX_RESULT_SPAN = 1024;

function cellKey(cx: number, cy: number): number {
  // Pack signed 16-bit cell coords into one number.
  return ((cx & 0xffff) << 16) | (cy & 0xffff);
}

function cellCoord(v: number): number {
  return Math.floor(v * CELL_INV);
}

function ensureCell(grid: StaticBlockerGrid, key: number): StaticBlockerCell {
  let cell = grid.cells.get(key);
  if(!cell){
    cell = { doors: [], placeables: [] };
    grid.cells.set(key, cell);
  }
  return cell;
}

function insertBox(
  grid: StaticBlockerGrid,
  box: { min: { x: number; y: number }; max: { x: number; y: number } } | undefined,
  position: { x: number; y: number } | undefined,
  door?: Door,
  placeable?: Placeable
): boolean {
  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;
  if(box && Number.isFinite(box.min.x) && Number.isFinite(box.max.x)){
    minX = box.min.x;
    maxX = box.max.x;
    minY = box.min.y;
    maxY = box.max.y;
  }else if(position && Number.isFinite(position.x) && Number.isFinite(position.y)){
    minX = position.x - CELL_SIZE;
    maxX = position.x + CELL_SIZE;
    minY = position.y - CELL_SIZE;
    maxY = position.y + CELL_SIZE;
  }else{
    return false;
  }

  const cx0 = cellCoord(minX);
  const cx1 = cellCoord(maxX);
  const cy0 = cellCoord(minY);
  const cy1 = cellCoord(maxY);
  for(let cx = cx0; cx <= cx1; cx++){
    for(let cy = cy0; cy <= cy1; cy++){
      const cell = ensureCell(grid, cellKey(cx, cy));
      if(door) cell.doors.push(door);
      if(placeable) cell.placeables.push(placeable);
    }
  }
  return true;
}

/**
 * Prefer active DWK world AABB for door grid cells; visual model boxes drift
 * to the open jamb and omit the closed leaf from doorway cells.
 */
function doorCollisionAabbXY(
  door: Door
): { min: { x: number; y: number }; max: { x: number; y: number } } | undefined {
  const wok =
    (typeof door.getWalkmeshForOpenState === "function"
      ? door.getWalkmeshForOpenState()
      : undefined) ?? door.collisionManager?.walkmesh;
  if(wok?.vertices?.length){
    if(!wok.matrixWorld){
      wok.matrixWorld = new Matrix4();
    }
    composeDoorWalkmeshLocalToWorld(
      wok.matrixWorld,
      door.position,
      door.rotation ?? new Euler(0, 0, door.facing || 0),
      wok.header?.position,
    );
    const aabb = walkmeshWorldAabbXY(wok.vertices, wok.matrixWorld);
    if(aabb){
      _doorAabbBox.min.x = aabb.minX;
      _doorAabbBox.min.y = aabb.minY;
      _doorAabbBox.max.x = aabb.maxX;
      _doorAabbBox.max.y = aabb.maxY;
      return _doorAabbBox;
    }
  }
  if(door.box && Number.isFinite(door.box.min.x) && Number.isFinite(door.box.max.x)){
    return door.box;
  }
  return undefined;
}

/** Build a fresh XY cell map from area doors / placeables. */
export function buildStaticBlockerGrid(area: Area): StaticBlockerGrid {
  const grid: StaticBlockerGrid = {
    cells: new Map(),
    alwaysDoors: [],
    alwaysPlaceables: [],
    results: new Map(),
  };
  const doors = area.doors;
  if(doors?.length){
    for(let i = 0; i < doors.length; i++){
      const door = doors[i];
      if(!door) continue;
      if(!insertBox(grid, doorCollisionAabbXY(door), door.position, door, undefined)){
        grid.alwaysDoors.push(door);
      }
    }
  }
  const placeables = area.placeables;
  if(placeables?.length){
    for(let i = 0; i < placeables.length; i++){
      const plc = placeables[i];
      if(!plc) continue;
      if(!insertBox(grid, plc.box, plc.position, undefined, plc)){
        grid.alwaysPlaceables.push(plc);
      }
    }
  }
  return grid;
}

/**
 * Ensure area.staticBlockerGrid is current (rebuild when dirty / missing).
 */
export function ensureStaticBlockerGrid(area: Area): StaticBlockerGrid {
  const areaAny = area as Area & {
    staticBlockerGrid?: StaticBlockerGrid;
    staticBlockerGridDirty?: boolean;
  };
  if(!areaAny.staticBlockerGrid || areaAny.staticBlockerGridDirty !== false){
    areaAny.staticBlockerGrid = buildStaticBlockerGrid(area);
    areaAny.staticBlockerGridDirty = false;
  }
  return areaAny.staticBlockerGrid;
}

export function invalidateStaticBlockerGrid(area: Area | undefined): void {
  if(!area) return;
  (area as Area & { staticBlockerGridDirty?: boolean }).staticBlockerGridDirty = true;
  invalidateWalkmeshEdgeClearCache(area);
  invalidatePthStaticEdgeTable(area);
}

/**
 * Collect unique doors / placeables whose cells overlap the segment AABB.
 * A walker's probes ask for the same few cells many times a frame.
 */
export function queryStaticBlockersInAabb(
  area: Area,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): StaticBlockers {
  const grid = ensureStaticBlockerGrid(area);
  if(!grid.cells.size && !grid.alwaysDoors.length && !grid.alwaysPlaceables.length){
    return {
      doors: area.doors ?? [],
      placeables: area.placeables ?? [],
    };
  }

  const cx0 = cellCoord(minX);
  const cx1 = cellCoord(maxX);
  const cy0 = cellCoord(minY);
  const cy1 = cellCoord(maxY);
  const spanX = cx1 - cx0;
  const spanY = cy1 - cy0;
  const keep = spanX >= 0 && spanY >= 0 && spanX < MAX_RESULT_SPAN && spanY < MAX_RESULT_SPAN;
  const key = keep ? ((cellKey(cx0, cy0) >>> 0) * MAX_RESULT_SPAN + spanX) * MAX_RESULT_SPAN + spanY : 0;
  if(keep){
    const known = grid.results.get(key);
    if(known) return known;
  }

  const doorSet = new Set<Door>();
  const placeableSet = new Set<Placeable>();
  for(let i = 0; i < grid.alwaysDoors.length; i++){
    doorSet.add(grid.alwaysDoors[i]);
  }
  for(let i = 0; i < grid.alwaysPlaceables.length; i++){
    placeableSet.add(grid.alwaysPlaceables[i]);
  }

  for(let cx = cx0; cx <= cx1; cx++){
    for(let cy = cy0; cy <= cy1; cy++){
      const cell = grid.cells.get(cellKey(cx, cy));
      if(!cell) continue;
      for(let i = 0; i < cell.doors.length; i++){
        doorSet.add(cell.doors[i]);
      }
      for(let i = 0; i < cell.placeables.length; i++){
        placeableSet.add(cell.placeables[i]);
      }
    }
  }

  const result: StaticBlockers = {
    doors: Array.from(doorSet),
    placeables: Array.from(placeableSet),
  };
  if(keep){
    if(grid.results.size >= MAX_RESULTS) grid.results.clear();
    grid.results.set(key, result);
  }
  return result;
}

/** Sync walkmesh LocalToWorld only when pose/collision matrix is dirty. */
export function ensureWalkmeshMatrixSynced(
  obj: GameObject | undefined
): void {
  if(!obj) return;
  const anyObj = obj as GameObject & {
    walkmeshMatrixDirty?: boolean;
    syncWalkmeshMatrix?: () => void;
  };
  if(typeof anyObj.syncWalkmeshMatrix !== "function") return;
  // Static / already-synced pose: matrix is current until marked dirty.
  // Own flag — bounds refresh consumes collisionMatrixDirty independently.
  if(anyObj.walkmeshMatrixDirty === false) return;
  anyObj.syncWalkmeshMatrix();
  anyObj.walkmeshMatrixDirty = false;
}
