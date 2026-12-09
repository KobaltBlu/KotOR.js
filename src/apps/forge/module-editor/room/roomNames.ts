/**
 * Names for room copies. A room the project changes or reuses is saved as a
 * copy under a name of its own, so it never stands in for the game's room
 * of the same name (in the override folder, say). The game's rooms are
 * named for their area and then a number and letter (m01aa_01a); copies
 * follow that: the project's prefix, then the source room's suffix where
 * that name is free.
 *
 * @file roomNames.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ERFManager } from "@core/managers/ERFManager";
import { KEYManager } from "@core/managers/KEYManager";
import { RIMManager } from "@core/managers/RIMManager";
import { ResourceTypes } from "@core/resource/ResourceTypes";

const RESREF_MAX = 16;
/** Room for "_" and a three-character suffix after the prefix. */
const PREFIX_MAX = RESREF_MAX - 4;

/** A room name prefix from a module or area name: letters, digits and underscores, short enough for a suffix. */
export function roomNamePrefix(name: string): string {
  const cleaned = String(name ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").replace(/_+$/, "");
  return cleaned.slice(0, PREFIX_MAX).replace(/_+$/, "") || "room";
}

/** The part of a room name after its area prefix (m01aa_01a → 01a), if it has one. */
export function roomNameSuffix(name: string): string {
  const lower = String(name ?? "").toLowerCase();
  const at = lower.lastIndexOf("_");
  const suffix = at >= 0 ? lower.slice(at + 1) : "";
  return /^[a-z0-9]{1,4}$/.test(suffix) ? suffix : "";
}

/** Whether the game has a room model by this name, in its data files or any module. */
export function gameHasRoomModel(name: string): boolean {
  const ref = String(name ?? "").toLowerCase();
  if(!ref) return false;
  try{
    if(KEYManager?.Key?.getFileKey?.(ref, ResourceTypes.mdl)) return true;
  }catch{
    // No game data loaded.
  }
  const archives = [
    ...(RIMManager?.RIMs?.values?.() ?? []),
    ...(ERFManager?.ERFs?.values?.() ?? []),
  ] as { hasResource?: (resRef: string, type: number) => boolean; getResource?: (resRef: string, type: number) => unknown }[];
  return archives.some((archive) => {
    try{
      return archive.hasResource
        ? archive.hasResource(ref, ResourceTypes.mdl)
        : !!archive.getResource?.(ref, ResourceTypes.mdl);
    }catch{
      return false;
    }
  });
}

/**
 * A free name for a copy of `source` with this prefix: the prefix and the
 * source's suffix when that's free, else the prefix and the next free
 * number and letter (01a, 02a, … 99z). `taken` holds names already used
 * (lower case); `isTaken` answers for the rest (the game's files, say).
 */
export function nextRoomName(
  prefix: string,
  source: string,
  taken: Set<string>,
  isTaken: (name: string) => boolean = gameHasRoomModel,
): string {
  const base = roomNamePrefix(prefix);
  const free = (name: string) => name.length <= RESREF_MAX && !taken.has(name) && !isTaken(name);
  const suffix = roomNameSuffix(source);
  if(suffix){
    const name = `${base}_${suffix}`;
    if(free(name)) return name;
  }
  for(let letter = 0; letter < 26; letter++){
    for(let n = 1; n <= 99; n++){
      const name = `${base}_${String(n).padStart(2, "0")}${String.fromCharCode(97 + letter)}`;
      if(free(name)) return name;
    }
  }
  throw new Error(`No free room name is left for ${base}.`);
}

/** The room models the project holds, by name (lower case). */
export async function projectRoomModels(): Promise<Set<string>> {
  const out = new Set<string>();
  try{
    const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
    if(!ProjectFileSystem.hasRoot()) return out;
    for(const file of await ProjectFileSystem.readdir("")){
      const base = (String(file ?? "").replace(/\\/g, "/").split("/").pop() ?? "").toLowerCase();
      if(base.endsWith(".mdl")) out.add(base.slice(0, -4));
    }
  }catch{
    // No project open.
  }
  return out;
}
