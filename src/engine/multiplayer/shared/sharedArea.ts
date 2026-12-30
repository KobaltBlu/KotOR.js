import type { AreaMap } from "@engine/module/area/AreaMap";
import type { Waypoint } from "@engine/module/Waypoint";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** One bit for each square of the map, set once it has been explored. */
function explored({ fogAlphaPixelData: fog }: AreaMap): Uint8Array {
  const bits = new Uint8Array(Math.ceil(fog.length / 8));
  for(let i = 0; i < fog.length; i++) if(!fog[i]) bits[i >> 3] |= 1 << (i & 7);
  return bits;
}

/** On the host: what scripts and players change about the area's map, and whether the party can leave. */
export function areaTopic(): SharedTopic[] {
  const { area } = GameState.module ?? {};
  if(!area?.areaMap) return [];
  const { ShowReturnToEbonHawk, ReturnStrRef, ReturnQueryStrRef, DisableMap } = GameState.PartyManager;
  const notes = (area.areaMap.mapNotes as Waypoint[]).map(({ id, mapNoteEnabled }) => ({ id, isOn: !!mapNoteEnabled }));
  const rest = {
    isClosed: !!area.unescapable, hasNoMap: !!DisableMap, hasNoTransit: !!area.disableTransit, offersReturn: !!ShowReturnToEbonHawk, returnName: ReturnStrRef | 0, returnQuestion: ReturnQueryStrRef | 0, notes,
  };
  return [{
    key: 'area',
    kind: SharedEvent.Area,
    mark: `${area.areaMap.fogAlphaRevision}|${JSON.stringify(rest)}`,
    encode: () => encodeShared(SharedEvent.Area, { ...rest, explored: explored(area.areaMap) }),
  }];
}

/** On a guest. What this player has explored by themselves stays. */
export function showArea(body: SharedBody<SharedEvent.Area>): void {
  const { area } = GameState.module ?? {};
  if(!area?.areaMap) return;
  area.unescapable = body.isClosed;
  area.disableTransit = body.hasNoTransit;
  Object.assign(GameState.PartyManager, {
    ShowReturnToEbonHawk: body.offersReturn, ReturnStrRef: body.returnName, ReturnQueryStrRef: body.returnQuestion, DisableMap: body.hasNoMap,
  });
  const notes = new Map(body.notes.map(({ id, isOn }) => [id, isOn]));
  for(const note of area.areaMap.mapNotes as Waypoint[]) note.mapNoteEnabled = notes.get(note.id) ?? note.mapNoteEnabled;
  let isNew = false;
  for(let i = 0; i < area.areaMap.fogAlphaPixelData.length; i++){
    if(body.explored[i >> 3] & (1 << (i & 7)) && area.areaMap.revealFogAtArrayIndex(i)) isNew = true;
  }
  if(isNew) area.areaMap.fogAlphaRevision++;
}
