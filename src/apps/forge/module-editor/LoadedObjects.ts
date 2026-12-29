import * as KotOR from "@apps/forge/KotOR";
import { sameGffStruct } from "@apps/forge/helpers/gffMerge";
import type { ForgeArea } from "@apps/forge/module-editor/ForgeArea";
import type { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import type { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";

/** The object lists of an area's GIT. */
const LISTS = {
  'CameraList': 'cameras',
  'Creature List': 'creatures',
  'Door List': 'doors',
  'Encounter List': 'encounters',
  'List': 'items',
  'Placeable List': 'placeables',
  'SoundList': 'sounds',
  'StoreList': 'stores',
  'TriggerList': 'triggers',
  'WaypointList': 'waypoints',
} as const;
export type GitListLabel = keyof typeof LISTS;

/** The files of an area, as far as its objects and rooms come from them. */
export interface AreaFiles {
  git: Uint8Array;
  woks?: Record<string, Uint8Array>;
  models?: Record<string, { mdl: Uint8Array; mdx: Uint8Array }>;
}

export function sameBytes(a?: Uint8Array, b?: Uint8Array): boolean {
  if(a === b) return true;
  if(!a || !b || a.length !== b.length) return false;
  for(let i = 0; i < a.length; i++){
    if(a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * The objects and rooms of an area as it is now, for an area that is about to
 * take its place (undo and redo). What is the same in both is handed over as
 * it stands, so only what changed is loaded again.
 */
export class LoadedObjects {
  private readonly kept = new Set<ForgeGameObject>();
  private readonly lists = new Map<GitListLabel, { object: ForgeGameObject; instance: KotOR.GFFStruct }[]>();
  private readonly rooms = new Map<string, ForgeRoom>();

  /** @param now What `area` would be saved as; @param next What takes its place. */
  constructor(area: ForgeArea, now: AreaFiles, next: AreaFiles){
    const git = new KotOR.GFFObject(now.git);
    for(const label of Object.keys(LISTS) as GitListLabel[]){
      const objects = area[LISTS[label]] as ForgeGameObject[];
      const instances = git.RootNode.getFieldByLabel(label)?.childStructs ?? [];
      // Written from these very objects, in order.
      if(instances.length !== objects.length) continue;
      this.lists.set(label, objects.map((object, i) => ({ object, instance: instances[i] })));
    }
    for(const room of area.rooms){
      const name = room.roomName.toLowerCase();
      const [model, nextModel] = [now.models?.[name], next.models?.[name]];
      if(!sameBytes(model?.mdl, nextModel?.mdl) || !sameBytes(model?.mdx, nextModel?.mdx)) continue;
      // An edited walkmesh can be swapped for another one, but not for the game's.
      if(now.woks?.[name] && !next.woks?.[name]) continue;
      if(!this.rooms.has(name)) this.rooms.set(name, room);
    }
  }

  /** The object already loaded for this GIT entry, if there is one. */
  take(label: GitListLabel, index: number, instance: KotOR.GFFStruct): ForgeGameObject | undefined {
    const list = this.lists.get(label);
    if(!list) return undefined;
    const matches = (entry?: { object: ForgeGameObject; instance: KotOR.GFFStruct }) =>
      !!entry && !this.kept.has(entry.object) && sameGffStruct(entry.instance, instance);
    const found = matches(list[index]) ? list[index] : list.find(matches);
    if(!found) return undefined;
    this.kept.add(found.object);
    return found.object;
  }

  /** The room already loaded under this name, standing and sounding as `room` does. */
  takeRoom(room: ForgeRoom): ForgeRoom | undefined {
    const name = room.roomName.toLowerCase();
    const loaded = this.rooms.get(name);
    if(!loaded) return undefined;
    this.rooms.delete(name);
    this.kept.add(loaded);
    loaded.position.copy(room.position);
    loaded.setAmbientScale(room.ambientScale);
    loaded.setEnvAudio(room.envAudio);
    loaded.tslFields = room.tslFields;
    loaded.setLinkedRooms(room.linkedRoomData);
    loaded.linkedRooms.clear();
    return loaded;
  }

  /** Whether this object was handed over, and so is loaded already. */
  has(object: ForgeGameObject): boolean {
    return this.kept.has(object);
  }
}
