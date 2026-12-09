/**
 * Which game room each of the project's room copies was made from, kept in
 * `.forge/room-sources.json` (not packed into the module). A copy's own
 * walkmesh is saved as it stands; the game room's walkmesh still tells
 * which of its edges were doorways, so ones walled off where the copy
 * stands can open again when a room is placed beside them.
 *
 * @file roomSources.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const SOURCES_FILE = ".forge/room-sources.json";

let cache: { root: unknown; sources: Promise<Map<string, string>> } | undefined;

async function projectFiles() {
  const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
  return ProjectFileSystem.hasRoot() ? ProjectFileSystem : undefined;
}

async function readSources(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try{
    const files = await projectFiles();
    if(!files || !(await files.exists(SOURCES_FILE))) return out;
    const parsed = JSON.parse(new TextDecoder().decode(await files.readFile(SOURCES_FILE)));
    for(const [copy, source] of Object.entries(parsed ?? {})){
      if(typeof source === "string" && source) out.set(copy.toLowerCase(), source.toLowerCase());
    }
  }catch(e){
    console.warn(`Couldn't read ${SOURCES_FILE}`, e);
  }
  return out;
}

/** The project's room copies and the game rooms they came from. */
export async function roomSources(): Promise<Map<string, string>> {
  const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
  const root = ProjectFileSystem.rootDirectoryHandle ?? ProjectFileSystem.rootDirectoryPath;
  if(!cache || cache.root !== root) cache = { root, sources: readSources() };
  return cache.sources;
}

/** The game room a room came from: itself when it isn't a copy. */
export async function roomSource(name: string): Promise<string> {
  const lower = String(name ?? "").toLowerCase();
  return (await roomSources()).get(lower) ?? lower;
}

/**
 * Record that `copy` was made from `source` (traced back to the game room
 * when `source` is itself a copy), and write the record.
 */
export async function recordRoomSources(entries: Iterable<[copy: string, source: string]>): Promise<void> {
  const sources = await roomSources();
  let changed = false;
  for(const [copy, source] of entries){
    const key = copy.toLowerCase();
    const root = sources.get(source.toLowerCase()) ?? source.toLowerCase();
    if(key === root || sources.get(key) === root) continue;
    sources.set(key, root);
    changed = true;
  }
  if(!changed) return;
  const files = await projectFiles();
  if(!files) return;
  const json = JSON.stringify(Object.fromEntries([...sources].sort(([a], [b]) => a.localeCompare(b))), null, 2);
  await files.writeFile(SOURCES_FILE, new TextEncoder().encode(json));
}
