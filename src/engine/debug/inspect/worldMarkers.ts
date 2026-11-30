import { Color, Vector3 } from "@math";
import type { SceneMapPin } from "@engine/debug/inspect/runtimeSnapshots";
import { OVERVIEW_PARTY_RING, OVERVIEW_PC_COLOR } from "@engine/debug/inspect/runtimeSnapshots";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { GizmoLines } from "@engine/debug/LightGizmos";

/** The scene overview's pins, drawn as one line list on the ground. */
const MARKER_ID = 'scene-overview-markers';

const lines = new GizmoLines();
const _center = new Vector3();
const _color = new Color();
const _white = new Color(0xffffff);

/**
 * Pin the scene overview's objects in the world: a filled-looking disc of
 * concentric rings per object, a ring around party members, and a cross on
 * the player. The selected pin draws larger and brighter.
 */
export function syncWorldMarkers(
  entries: SceneMapPin[],
  enabled: boolean,
  selectedId: string | null
){
  if(!enabled){
    clearWorldMarkers();
    return;
  }
  lines.reset();
  for(const e of entries){
    const party = !e.isPlayer && (e.isParty || e.kind === 'party');
    const selected = e.id === selectedId;
    let scale = e.isPlayer ? 1.35 : party ? 1.15 : 1;
    if(selected) scale *= 1.2;
    const opacity = selected ? 1 : (e.isPlayer || e.isParty ? 0.9 : 0.55);
    _center.set(e.x, e.y, e.z + 0.05);
    _color.set(e.isPlayer ? OVERVIEW_PC_COLOR : e.color).multiplyScalar(opacity);

    const disc = (e.isPlayer ? 0.7 : party ? 0.55 : 0.4) * scale;
    for(const f of [1, 0.66, 0.33]) lines.circle(_center, disc * f, 'xy', _color);
    if(e.isPlayer){
      lines.circle(_center, 0.95 * scale, 'xy', _white);
      const size = 1.1 * scale;
      _color.set(OVERVIEW_PC_COLOR);
      lines.segment(_center.x - size, _center.y, _center.z, _center.x + size, _center.y, _center.z, _color);
      lines.segment(_center.x, _center.y - size, _center.z, _center.x, _center.y + size, _center.z, _color);
    }else if(party){
      lines.circle(_center, 0.78 * scale, 'xy', _color.set(OVERVIEW_PARTY_RING));
    }
  }
  if(!lines.count){
    clearWorldMarkers();
    return;
  }
  const { positions, colors } = lines.view();
  DebugDraw.lines(MARKER_ID, DebugDrawChannel.OVERVIEW, positions, colors);
}

export function clearWorldMarkers(){
  DebugDraw.remove(MARKER_ID);
}
