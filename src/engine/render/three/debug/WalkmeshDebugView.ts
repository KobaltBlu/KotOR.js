import { GameState } from "@engine/runtime/GameState";
import { EngineDebugType } from "@engine/enums/engine";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { WalkmeshRenderAdapter } from "@engine/render/three/debug/WalkmeshRenderAdapter";

/** Lifts room walkmeshes off the floor they overlay (display only). */
const ROOM_WALKMESH_Z_OFFSET = 0.001;

/**
 * Draws the current area's walkmeshes when a walkmesh debug view is on.
 * Game logic keeps no renderer objects for walkmeshes; each frame this view
 * picks the walkmeshes to show (visible rooms, each door's current open-state
 * DWK, placeable PWKs), parents their adapters under
 * `GameState.group.room_walkmeshes` and detaches the rest.
 */
export class WalkmeshDebugView {
  private static readonly attached = new Set<WalkmeshRenderAdapter>();
  private static readonly wanted = new Set<WalkmeshRenderAdapter>();

  static update(): void {
    const debug = (GameState.debug ?? {}) as Record<string, boolean>;
    const showRooms = !!debug[EngineDebugType.ROOM_WALKMESH];
    const showDoors = !!debug[EngineDebugType.DOOR_WALKMESH];
    const showPlaceables = !!debug[EngineDebugType.PLACEABLE_WALKMESH];
    const area = GameState.module?.area;
    const group = GameState.group?.room_walkmeshes;

    const wanted = WalkmeshDebugView.wanted;
    wanted.clear();

    if(area && group && (showRooms || showDoors || showPlaceables)){
      if(showRooms){
        for(const room of area.rooms){
          if(room.isVisible()){
            WalkmeshDebugView.want(room.collisionManager?.walkmesh, ROOM_WALKMESH_Z_OFFSET, true);
          }
        }
      }
      if(showDoors){
        for(const door of area.doors){
          WalkmeshDebugView.want(door.collisionManager?.walkmesh, 0, false);
        }
      }
      if(showPlaceables){
        for(const placeable of area.placeables){
          WalkmeshDebugView.want(placeable.collisionManager?.walkmesh, 0, true);
        }
      }
      for(const adapter of wanted){
        if(adapter.mesh.parent !== group){
          group.add(adapter.mesh);
        }
        WalkmeshDebugView.attached.add(adapter);
      }
    }

    for(const adapter of WalkmeshDebugView.attached){
      if(!wanted.has(adapter)){
        adapter.mesh.removeFromParent();
        WalkmeshDebugView.attached.delete(adapter);
      }
    }
  }

  private static want(wok: OdysseyWalkMesh | undefined, zOffset: number, edgeNormals: boolean): void {
    if(!wok?.faces?.length) return;
    const adapter = WalkmeshRenderAdapter.for(wok);
    adapter.sync();
    adapter.syncTransform(zOffset);
    adapter.mesh.visible = true;
    if(edgeNormals){
      adapter.buildEdgeNormalHelpers();
    }
    WalkmeshDebugView.wanted.add(adapter);
  }

  /** Detach everything (module unload). Adapters are disposed with their walkmeshes. */
  static clear(): void {
    for(const adapter of WalkmeshDebugView.attached){
      adapter.mesh.removeFromParent();
    }
    WalkmeshDebugView.attached.clear();
  }
}
