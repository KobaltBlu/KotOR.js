/**
 * The game's rooms by module, to build areas from: each module's entry
 * area's layout gives its rooms and where each stands. A room's walkmesh is
 * already in place for that spot, so a room taken from here goes there first.
 *
 * @file roomCatalog.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { doorwayKey } from "@apps/forge/module-editor/room/roomLinks";

export interface CatalogRoom {
  /** The room's model and walkmesh name. */
  name: string;
  module: string;
  /** Where the module's layout puts it. */
  position: { x: number; y: number; z: number };
  /** The room's sound settings in its area (ARE), when the area lists it. */
  envAudio?: number;
  ambientScale?: number;
}

export interface RoomOutline {
  /** Walkable floor as triangles, x/y pairs. */
  floor: Float32Array;
  /** Doorway edges, x1 y1 x2 y2 each. */
  doorways: Float32Array;
  min: { x: number; y: number };
  max: { x: number; y: number };
}

type ModuleArchive = KotOR.RIMObject | KotOR.ERFObject;

/** Archives that are a module's own data rather than its extra or dialogue files. */
const EXTRA_ARCHIVE = /_(s|dlg|a|adx|loc)$/i;

function moduleArchives(): Map<string, ModuleArchive> {
  const out = new Map<string, ModuleArchive>();
  for(const [name, rim] of KotOR.RIMManager?.RIMs ?? []){
    if(rim.group !== 'Module' || EXTRA_ARCHIVE.test(name)) continue;
    out.set(String(name).toLowerCase(), rim);
  }
  for(const [name, erf] of KotOR.ERFManager?.ERFs ?? []){
    if(erf.group !== 'Module' || EXTRA_ARCHIVE.test(name)) continue;
    const key = String(name).toLowerCase();
    if(!out.has(key)) out.set(key, erf);
  }
  return out;
}

/** The game's modules, by name. */
export function roomCatalogModules(): string[] {
  return [...moduleArchives().keys()].sort();
}

const roomsByModule = new Map<string, Promise<CatalogRoom[]>>();

/** A module's rooms, in its layout's order. Empty when it has no layout. */
export function roomCatalogRooms(module: string): Promise<CatalogRoom[]> {
  const key = module.toLowerCase();
  let pending = roomsByModule.get(key);
  if(!pending){
    pending = readModuleRooms(key).catch((e): CatalogRoom[] => {
      console.warn(`Couldn't read the rooms of ${key}`, e);
      return [];
    });
    roomsByModule.set(key, pending);
  }
  return pending;
}

async function readModuleRooms(module: string): Promise<CatalogRoom[]> {
  const archive = moduleArchives().get(module);
  if(!archive) return [];
  const ifoBuffer = await archive.getResourceBufferByResRef('module', KotOR.ResourceTypes.ifo);
  if(!ifoBuffer?.length) return [];
  const ifo = new KotOR.GFFObject(ifoBuffer);
  const area = String(ifo.RootNode.getFieldByLabel('Mod_Entry_Area')?.getValue() ?? '').toLowerCase();
  if(!area) return [];
  const lytBuffer = (await archive.getResourceBufferByResRef(area, KotOR.ResourceTypes.lyt))
    ?? await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.lyt, area);
  if(!lytBuffer?.length) return [];
  const layout = new KotOR.LYTObject(lytBuffer);
  const sound = await areaRoomSound(archive, area);
  return layout.rooms.map((room) => {
    const name = String(room.name).toLowerCase();
    return {
      name,
      module,
      position: { x: room.position.x, y: room.position.y, z: room.position.z },
      ...sound.get(name),
    };
  });
}

/** Each room's reverb and ambient volume, from the area's room list. */
async function areaRoomSound(archive: ModuleArchive, area: string): Promise<Map<string, { envAudio: number; ambientScale: number }>> {
  const out = new Map<string, { envAudio: number; ambientScale: number }>();
  try{
    const buffer = (await archive.getResourceBufferByResRef(area, KotOR.ResourceTypes.are))
      ?? await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.are, area);
    if(!buffer?.length) return out;
    const are = new KotOR.GFFObject(buffer);
    for(const struct of are.RootNode.getFieldByLabel('Rooms')?.getChildStructs() ?? []){
      const name = String(struct.getFieldByLabel('RoomName')?.getValue() ?? '').toLowerCase();
      if(!name) continue;
      out.set(name, {
        envAudio: Number(struct.getFieldByLabel('EnvAudio')?.getValue() ?? 0),
        ambientScale: Number(struct.getFieldByLabel('AmbientScale')?.getValue() ?? 1),
      });
    }
  }catch(e){
    console.warn(`Couldn't read the room list of ${area}`, e);
  }
  return out;
}

const outlines = new Map<string, Promise<RoomOutline | null>>();

/** A room's walkable floor and doorways seen from above, for a thumbnail. Null when it has no walkmesh. */
export function roomOutline(name: string): Promise<RoomOutline | null> {
  const key = name.toLowerCase();
  let pending = outlines.get(key);
  if(!pending){
    pending = readOutline(key).catch((): RoomOutline | null => null);
    outlines.set(key, pending);
  }
  return pending;
}

async function readOutline(name: string): Promise<RoomOutline | null> {
  const buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, name);
  if(!buffer?.length) return null;
  const wok = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
  const v = wok.vertices;
  const floor: number[] = [];
  const min = { x: Infinity, y: Infinity }, max = { x: -Infinity, y: -Infinity };
  for(const face of wok.faces){
    if(!face.surfacemat?.walk) continue;
    for(const i of [face.a, face.b, face.c]){
      const p = v[i];
      if(!p) continue;
      floor.push(p.x, p.y);
      min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y);
      max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y);
    }
  }
  if(!floor.length) return null;
  const doorways: number[] = [];
  const seen = new Set<string>();
  for(const edge of wok.edges.values()){
    if(edge.transition < 0) continue;
    const key = doorwayKey(edge.vertIdx1, edge.vertIdx2);
    if(seen.has(key)) continue;
    seen.add(key);
    doorways.push(edge.line.start.x, edge.line.start.y, edge.line.end.x, edge.line.end.y);
  }
  wok.dispose?.();
  return { floor: new Float32Array(floor), doorways: new Float32Array(doorways), min, max };
}
