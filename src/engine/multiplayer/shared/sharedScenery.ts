import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** On the host: the animations scripts have started on rooms, such as the view from the Ebon Hawk. */
export function roomsTopic(): SharedTopic[] {
  const { area } = GameState.module ?? {};
  if(!area) return [];
  const rooms = area.rooms.filter((room) => room.scriptAnimations?.length).map((room) => ({
    // The clips are named scriptloopNN, and are started by that number.
    name: room.roomName, clips: room.scriptAnimations.map((clip) => parseInt(clip.replace(/\D+/, ''), 10) || 0),
  }));
  return [{ key: 'rooms', kind: SharedEvent.Rooms, mark: rooms.map((r) => `${r.name}:${r.clips.join()}`).join('|'), encode: () => encodeShared(SharedEvent.Rooms, { rooms }) }];
}

export function showRooms({ rooms }: SharedBody<SharedEvent.Rooms>): void {
  for(const { name, clips } of rooms){
    const room = GameState.module?.area?.rooms.find((r) => r.roomName.toLowerCase() === name.toLowerCase());
    for(const clip of clips) room?.playScriptAnimation(clip);
  }
}

/** On the host: the full-screen look a script has switched on, or -1. Powers and free look are each player's own. */
export function videoEffectTopic(): SharedTopic[] {
  const { setByScript, videoEffectId } = GameState.VideoEffectManager;
  const row = setByScript ? videoEffectId : -1;
  return [{ key: 'video-effect', kind: SharedEvent.VideoEffect, mark: String(row), encode: () => encodeShared(SharedEvent.VideoEffect, { row }) }];
}

export function showVideoEffect({ row }: SharedBody<SharedEvent.VideoEffect>): void {
  const effects = GameState.VideoEffectManager;
  if(row < 0 && !effects.setByScript) return;
  effects.setByScript = row >= 0;
  effects.SetVideoEffect(row);
}
