import { GameState } from "@engine/runtime/GameState";
import { EngineDebugType } from "@engine/enums/engine";
import { Matrix4, Vector3 } from "@math";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";

/** Lifts room walkmeshes off the floor they overlay (display only). */
const ROOM_WALKMESH_Z_OFFSET = 0.001;
const EDGE_NORMAL_COLOR = 0xff0000;
const EDGE_NORMAL_MAX_LENGTH = 0.5;

/** One walkmesh to draw at a world transform, optionally with its edge normals. */
export interface WalkmeshDebugEntry {
  wok: OdysseyWalkMesh;
  matrix: Matrix4;
  edgeNormals: boolean;
}

/** A world-space arrow along a walkmesh edge's outward normal. */
export interface WalkmeshEdgeArrow {
  origin: Vector3;
  dir: Vector3;
  length: number;
  color: number;
}

/**
 * Picks the current area's walkmeshes to show while a walkmesh debug toggle
 * is on: visible rooms (lifted slightly off their floors, with edge normals),
 * each door's current open-state DWK, and placeable PWKs (with edge normals).
 * Renderer-neutral: a view draws the entries and arrows it returns.
 */
export class WalkmeshDebugView {
  private static readonly matrices = new WeakMap<OdysseyWalkMesh, Matrix4>();

  static anyEnabled(): boolean {
    const debug = (GameState.debug ?? {}) as Record<string, boolean>;
    return !!(debug[EngineDebugType.ROOM_WALKMESH] || debug[EngineDebugType.DOOR_WALKMESH] || debug[EngineDebugType.PLACEABLE_WALKMESH]);
  }

  static entries(): WalkmeshDebugEntry[] {
    const debug = (GameState.debug ?? {}) as Record<string, boolean>;
    const area = GameState.module?.area;
    const out: WalkmeshDebugEntry[] = [];
    if(!area) return out;
    if(debug[EngineDebugType.ROOM_WALKMESH]){
      for(const room of area.rooms){
        if(room.isVisible()) WalkmeshDebugView.want(out, room.collisionManager?.walkmesh, ROOM_WALKMESH_Z_OFFSET, true);
      }
    }
    if(debug[EngineDebugType.DOOR_WALKMESH]){
      for(const door of area.doors) WalkmeshDebugView.want(out, door.collisionManager?.walkmesh, 0, false);
    }
    if(debug[EngineDebugType.PLACEABLE_WALKMESH]){
      for(const placeable of area.placeables) WalkmeshDebugView.want(out, placeable.collisionManager?.walkmesh, 0, true);
    }
    return out;
  }

  /** Edge normal arrows for the entries that show them, in world space. */
  static edgeArrows(entries: readonly WalkmeshDebugEntry[], out: WalkmeshEdgeArrow[] = []): WalkmeshEdgeArrow[] {
    for(const entry of entries){
      if(!entry.edgeNormals) continue;
      const m = entry.matrix;
      for(const edge of entry.wok.edges?.values() ?? []){
        if(!edge?.line || !edge?.normal) continue;
        const length = Math.min(EDGE_NORMAL_MAX_LENGTH, edge.line.distance() * 0.5);
        const origin = edge.center_point.clone().applyMatrix4(m);
        const dir = edge.normal.clone().transformDirection(m);
        out.push({ origin, dir, length, color: EDGE_NORMAL_COLOR });
      }
    }
    return out;
  }

  private static want(out: WalkmeshDebugEntry[], wok: OdysseyWalkMesh | undefined, zOffset: number, edgeNormals: boolean): void {
    if(!wok?.faces?.length) return;
    let matrix = WalkmeshDebugView.matrices.get(wok);
    if(!matrix){
      matrix = new Matrix4();
      WalkmeshDebugView.matrices.set(wok, matrix);
    }
    matrix.copy(wok.matrixWorld);
    matrix.elements[14] += zOffset;
    out.push({ wok, matrix, edgeNormals });
  }
}
