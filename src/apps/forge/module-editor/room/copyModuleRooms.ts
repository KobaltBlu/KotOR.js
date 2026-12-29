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
import { editRoomModelFiles } from "@apps/forge/KotOR";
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

interface FileWrite {
  path: string;
  data: Uint8Array;
  /** What the project's file holds now; undefined when it has none. */
  before?: Uint8Array;
}

/**
 * Write these files, all or none: when one can't be saved, the ones before it
 * (and what there is of it) are put back as they were, and its path returned.
 */
async function writeAll(files: ModuleRoomFiles, writes: FileWrite[]): Promise<string | undefined> {
  for(let i = 0; i < writes.length; i++){
    if(await files.writeFile(writes[i].path, writes[i].data).catch(() => false)) continue;
    for(const { path, before } of writes.slice(0, i + 1)){
      if(before) await files.writeFile(path, before).catch(() => false);
      else if(await files.exists(path)) await files.unlink(path);
    }
    return writes[i].path;
  }
  return undefined;
}

/**
 * Copy the area's rooms under names of the project's own, and point the
 * layout, VIS and ARE at the copies. A room whose model can't be read,
 * or whose copy can't be saved, is left as it is.
 */
export async function copyModuleRooms(options: CopyModuleRoomsOptions): Promise<CopyModuleRoomsResult> {
  const { files } = options;
  const area = options.area.toLowerCase();
  const renamed = new Map<string, string>();
  const skipped: string[] = [];
  const copies: string[] = [];
  /** The project's files that the copies take the place of. */
  const replaced: string[] = [];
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
    const parts: [string, Uint8Array][] = [[`${name}.mdl`, copy.mdl], [`${name}.mdx`, copy.mdx]];
    if(wok) parts.push([`${name}.wok`, wok.data]);
    const unsaved = await writeAll(files, parts.map(([path, data]) => ({ path, data })));
    if(unsaved){
      skipped.push(`${source}: ${unsaved} couldn't be saved`);
      continue;
    }
    copies.push(...parts.map(([path]) => path));
    for(const [ext, file] of [["mdl", mdl], ["mdx", mdx], ["wok", wok]] as const){
      if(file?.fromProject) replaced.push(`${source}.${ext}`);
    }
    renamed.set(source, name);
  }
  if(!renamed.size) return { renamed, skipped };

  const index: FileWrite[] = [];

  index.push({
    path: `${area}.lyt`,
    data: encodeLatin1(renameLeadingRoomNames(decoder.decode(layoutFile.data), renamed)),
    before: layoutFile.fromProject ? layoutFile.data : undefined,
  });
  const vis = await readEither(files, area, "vis");
  if(vis){
    // Room names in a VIS lead their lines, the rooms each sees indented beneath.
    index.push({
      path: `${area}.vis`,
      data: encodeLatin1(renameLeadingRoomNames(decoder.decode(vis.data), renamed)),
      before: vis.fromProject ? vis.data : undefined,
    });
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
    if(changed) index.push({ path: `${area}.are`, data: are.getExportBuffer(), before: areFile.fromProject ? areFile.data : undefined });
  }
  const unsaved = await writeAll(files, index);
  if(unsaved){
    // The area still names the rooms it had, so the copies are of no use.
    for(const path of copies) await files.unlink(path);
    return { renamed: new Map(), skipped: [...skipped, `every room: ${unsaved} couldn't be saved`] };
  }
  // Last, with everything saved: under the old name they would stand in for the game's rooms.
  for(const path of replaced) await files.unlink(path);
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
      // By name, wherever the project keeps the file.
      exists: async (name) => !!(await ProjectFileSystem.locate(name)),
      readFile: async (name) => ProjectFileSystem.readFile(await ProjectFileSystem.placeFor(name)),
      writeFile: async (name, data) => ProjectFileSystem.writeFile(await ProjectFileSystem.placeFor(name), data),
      unlink: async (name) => ProjectFileSystem.unlink(await ProjectFileSystem.placeFor(name)),
      readGame: (resRef, resType) => ResourceLoader.loadGameResource(resType, resRef),
    },
    onProgress,
  });
  await recordRoomSources([...result.renamed].map(([source, copy]): [string, string] => [copy, source]));
  return result;
}
