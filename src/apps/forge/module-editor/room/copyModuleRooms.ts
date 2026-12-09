/**
 * Copy a module's rooms under the project's own names, so its room models
 * and walkmeshes never stand in for the game's rooms of the same name (when
 * the module goes in the override folder, say). Each room in the entry
 * area's layout is copied (its model renamed, its walkmesh as it is), and
 * the layout, VIS and ARE name the copies in its place.
 *
 * @file copyModuleRooms.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFObject } from "@core/resource/GFFObject";
import { LYTObject } from "@core/resource/LYTObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { editRoomModelFiles } from "@engine/odyssey/edit/editRoomModel";
import { gameHasRoomModel, nextRoomName } from "@apps/forge/module-editor/room/roomNames";

export interface ModuleRoomFiles {
  exists(path: string): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array | undefined>;
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  unlink(path: string): Promise<boolean>;
  /** A game resource by name and type, when the project has none. */
  readGame(resRef: string, resType: number): Promise<Uint8Array | undefined>;
  /** Whether the game has a room model by this name (it isn't free for a copy). */
  gameHasRoom?(name: string): boolean;
}

export interface CopyModuleRoomsOptions {
  /** The module's entry area: its layout lists the rooms. */
  area: string;
  /** What the copies are named for (the project's or module's name). */
  prefix: string;
  files: ModuleRoomFiles;
  onProgress?: (current: number, total: number, room: string) => void;
}

export interface CopyModuleRoomsResult {
  /** Each room's copy: source name → copy name. */
  renamed: Map<string, string>;
  /** Rooms left as they were, and why. */
  skipped: string[];
}

/** Rename the first word of each line where it names a room (layout and VIS lines start with one). */
export function renameLeadingRoomNames(text: string, renamed: Map<string, string>): string {
  return text.replace(/^(\s*)(\S+)/gm, (whole, space: string, word: string) => {
    const to = renamed.get(word.toLowerCase());
    return to ? space + to : whole;
  });
}

const decoder = new TextDecoder("latin1");
const encodeLatin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);

async function readEither(files: ModuleRoomFiles, name: string, ext: string): Promise<{ data: Uint8Array; fromProject: boolean } | undefined> {
  const path = `${name}.${ext}`;
  if(await files.exists(path)){
    const data = await files.readFile(path);
    if(data?.length) return { data, fromProject: true };
  }
  const type = ResourceTypes[ext as keyof typeof ResourceTypes] as number;
  const data = await files.readGame(name, type).catch((): undefined => undefined);
  return data?.length ? { data, fromProject: false } : undefined;
}

/**
 * Copy the area's rooms under names of the project's own, and point the
 * layout, VIS and ARE at the copies. A room whose model can't be read is
 * left as it is.
 */
export async function copyModuleRooms(options: CopyModuleRoomsOptions): Promise<CopyModuleRoomsResult> {
  const { files } = options;
  const area = options.area.toLowerCase();
  const renamed = new Map<string, string>();
  const skipped: string[] = [];
  const layoutFile = await readEither(files, area, "lyt");
  if(!layoutFile) return { renamed, skipped: [`${area}.lyt: the area has no layout`] };
  const layout = new LYTObject(layoutFile.data);
  const rooms = [...new Set(layout.rooms.map((room) => String(room.name).toLowerCase()).filter(Boolean))];
  const taken = new Set<string>(rooms);
  const gameHas = files.gameHasRoom ?? gameHasRoomModel;
  // The project's own rooms (ones already copied, say) aren't free either.
  const isTaken = (name: string) => gameHas(name);

  for(let i = 0; i < rooms.length; i++){
    const source = rooms[i];
    options.onProgress?.(i + 1, rooms.length, source);
    const mdl = await readEither(files, source, "mdl");
    const mdx = await readEither(files, source, "mdx");
    if(!mdl){
      skipped.push(`${source}: no model`);
      continue;
    }
    let name: string;
    for(;;){
      name = nextRoomName(options.prefix, source, taken, isTaken);
      taken.add(name);
      if(!(await files.exists(`${name}.mdl`))) break;
    }
    let copy: { mdl: Uint8Array; mdx: Uint8Array };
    try{
      copy = editRoomModelFiles({ mdl: mdl.data, mdx: mdx?.data ?? new Uint8Array(0) }, { name });
    }catch(e){
      skipped.push(`${source}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    const wok = await readEither(files, source, "wok");
    await files.writeFile(`${name}.mdl`, copy.mdl);
    await files.writeFile(`${name}.mdx`, copy.mdx);
    if(wok) await files.writeFile(`${name}.wok`, wok.data);
    // The module's own files under the old name would stand in for the game's room.
    for(const [ext, file] of [["mdl", mdl], ["mdx", mdx], ["wok", wok]] as const){
      if(file?.fromProject) await files.unlink(`${source}.${ext}`);
    }
    renamed.set(source, name);
  }
  if(!renamed.size) return { renamed, skipped };

  await files.writeFile(`${area}.lyt`, encodeLatin1(renameLeadingRoomNames(decoder.decode(layoutFile.data), renamed)));
  const vis = await readEither(files, area, "vis");
  if(vis){
    // Room names in a VIS lead their lines, the rooms each sees indented beneath.
    await files.writeFile(`${area}.vis`, encodeLatin1(renameLeadingRoomNames(decoder.decode(vis.data), renamed)));
  }
  const areFile = await readEither(files, area, "are");
  if(areFile){
    const are = new GFFObject(areFile.data);
    const list = are.RootNode.getFieldByLabel("Rooms");
    let changed = false;
    for(const struct of list?.getChildStructs?.() ?? []){
      const field = struct.getFieldByLabel("RoomName");
      const to = renamed.get(String(field?.getValue() ?? "").toLowerCase());
      if(field && to){
        field.setValue(to);
        changed = true;
      }
    }
    if(changed) await files.writeFile(`${area}.are`, are.getExportBuffer());
  }
  return { renamed, skipped };
}

/**
 * Copy the open project's module rooms under names starting with `prefix`
 * (see copyModuleRooms), and record which game room each copy came from.
 */
export async function copyProjectModuleRooms(
  area: string,
  prefix: string,
  onProgress?: (current: number, total: number, room: string) => void,
): Promise<CopyModuleRoomsResult> {
  const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
  const { ResourceLoader } = await import("@core/loaders/ResourceLoader");
  const { recordRoomSources } = await import("@apps/forge/module-editor/room/roomSources");
  const result = await copyModuleRooms({
    area,
    prefix,
    files: {
      exists: (path) => ProjectFileSystem.exists(path),
      readFile: (path) => ProjectFileSystem.readFile(path),
      writeFile: (path, data) => ProjectFileSystem.writeFile(path, data),
      unlink: (path) => ProjectFileSystem.unlink(path),
      readGame: (resRef, resType) => ResourceLoader.loadResource(resType, resRef),
    },
    onProgress,
  });
  await recordRoomSources([...result.renamed].map(([source, copy]): [string, string] => [copy, source]));
  return result;
}
