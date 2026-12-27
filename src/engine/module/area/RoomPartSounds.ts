import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitter, AudioEngine } from "@engine/audio";
import type { GFFStruct } from "@core/resource/GFFStruct";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { Matrix4, Quaternion, Vector3 } from "@math";

/** ARE Rooms.PartSounds: a sound one of the room model's parts makes. */
export interface RoomPartSound {
  /** Name of the model part. */
  part: string;
  /** Animation event that starts the sound; without one it plays from the start. */
  event: string;
  sound: string;
}

/** The PartSounds list of an ARE room. */
export function readRoomPartSounds(room: GFFStruct): RoomPartSound[] {
  if(!room.hasField('PartSounds')) return [];
  const read = (struct: GFFStruct, label: string): string =>
    struct.hasField(label) ? String(struct.getFieldByLabel(label).getValue() ?? '') : '';
  return room.getFieldByLabel('PartSounds').getChildStructs()
    .map((struct) => ({ part: read(struct, 'ModelPart'), event: read(struct, 'OmenEvent'), sound: read(struct, 'Sound') }))
    .filter(({ sound }) => !!sound);
}

/** Writes a part's world position into `out`; false when the room has no such part. */
export type RoomPartLocator = (part: string, out: Vector3) => boolean;

/** How far a part is heard: at full volume within the first, not at all past the second. */
const MIN_DISTANCE = 20;
const MAX_DISTANCE = 150;

interface PlayingPart {
  part: string;
  event: string;
  emitter: AudioEmitter;
  started: boolean;
  loaded: boolean;
}

const _position = new Vector3();

/** The sounds of a room's moving parts (Taris's swoop bikes), each kept on its part. They always loop. */
export class RoomPartSounds {
  private readonly parts: PlayingPart[] = [];

  constructor(sounds: readonly RoomPartSound[], private readonly locate: RoomPartLocator){
    for(const { part, event, sound } of sounds){
      if(!locate(part, _position)) continue;
      const emitter = new AudioEmitter(AudioEngine.GetAudioEngine(), AudioEngineChannel.SFX);
      emitter.type = AudioEmitterType.POSITIONAL;
      emitter.isLooping = true;
      emitter.sounds = [sound];
      emitter.setPriorityGroupId(AudioPriorityGroup.ROOM_SOUNDS);
      emitter.setMaxDistance(MAX_DISTANCE);
      emitter.setMinDistance(MIN_DISTANCE);
      emitter.setPosition(_position.x, _position.y, _position.z);
      // An active emitter starts itself once it has loaded.
      emitter.isActive = !event;
      const playing: PlayingPart = { part, event: event.toLowerCase(), emitter, started: !event, loaded: false };
      this.parts.push(playing);
      emitter.load().then(() => { playing.loaded = true; }).catch((e) => console.error('RoomPartSounds', sound, e));
    }
  }

  /** The room's animation reached one of its events. A sound already going carries on. */
  onEvent(name: string): void {
    const event = name.toLowerCase();
    for(const playing of this.parts){
      if(playing.started || playing.event !== event) continue;
      playing.started = true;
      playing.emitter.isActive = true;
      if(playing.loaded) playing.emitter.start();
    }
  }

  /** Move each sound to where its part is now. */
  update(): void {
    for(const { part, emitter } of this.parts){
      if(this.locate(part, _position)) emitter.setPosition(_position.x, _position.y, _position.z);
    }
  }

  destroy(): void {
    for(const { emitter } of this.parts) emitter.destroy();
    this.parts.length = 0;
  }
}

/** Where a part of a model that doesn't move sits, for a model placed at `origin`. */
export function restingPartLocator(model: OdysseyModel, origin: Vector3): RoomPartLocator {
  return (part, out) => {
    const name = part.toLowerCase();
    const find = (node: OdysseyModelNode, parent: Matrix4): boolean => {
      const world = new Matrix4().compose(
        new Vector3(node.position.x, node.position.y, node.position.z),
        new Quaternion(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w),
        new Vector3(1, 1, 1),
      ).premultiply(parent);
      if((node.name ?? '').toLowerCase() === name){
        out.setFromMatrixPosition(world);
        return true;
      }
      return (node.children ?? []).some((child) => find(child, world));
    };
    return !!model.rootNode && find(model.rootNode, new Matrix4().makeTranslation(origin.x, origin.y, origin.z));
  };
}
