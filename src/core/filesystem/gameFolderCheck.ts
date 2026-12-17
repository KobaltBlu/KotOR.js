/**
 * Check a picked game folder and say what's wrong with it in words a player
 * can act on, instead of a generic "chitin.key not found".
 *
 * @file gameFolderCheck.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type GameFolderProblem =
  /** The folder has no chitin.key and no install inside it. */
  | { kind: 'not-install'; folder: string }
  /** A folder inside the install was picked (data, modules, Override…). */
  | { kind: 'inside-install'; folder: string }
  /** The folder holds more than one install; we can't tell which is meant. */
  | { kind: 'several-installs'; folder: string; installs: string[] }
  /** The browser didn't grant access. */
  | { kind: 'denied'; folder?: string }
  /** Read-only mode couldn't open this site's storage for saves. */
  | { kind: 'storage' }
  /** A remembered folder is gone or moved since last time. */
  | { kind: 'unavailable'; folder?: string };

/** Folders that only exist inside a KotOR / TSL install. */
export const INSTALL_SUBFOLDERS = new Set([
  'data', 'modules', 'override', 'lips', 'movies', 'texturepacks', 'streammusic', 'streamsounds',
  'streamwaves', 'streamvoice', 'saves', 'gameinprogress', 'miles', 'rims', 'utils', 'docs',
]);

/** Minimal directory shape: native handles and KotOR.js's own handles all fit. */
export interface CheckableDirectory {
  readonly name: string;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getDirectoryHandle(name: string): Promise<CheckableDirectory>;
}

async function listEntries(dir: CheckableDirectory): Promise<{ kind: 'file' | 'directory'; name: string }[]> {
  const out: { kind: 'file' | 'directory'; name: string }[] = [];
  for await (const entry of dir.values()) out.push({ kind: entry.kind, name: entry.name });
  return out;
}

const hasChitin = (entries: { kind: string; name: string }[]) =>
  entries.some((e) => e.kind === 'file' && e.name.toLowerCase() === 'chitin.key');

/** Subfolders looked into when the picked folder isn't an install itself. */
const MAX_CHILDREN_SCANNED = 64;

export type GameFolderCheck<T extends CheckableDirectory> =
  | { root: T; problem?: undefined }
  | { root?: undefined; problem: GameFolderProblem };

/**
 * The install root for a picked folder: the folder itself when it holds
 * chitin.key, or its only subfolder that does (the player picked the folder
 * one level up, as the Firefox picker already allows). Otherwise a problem.
 */
export async function checkGameFolder<T extends CheckableDirectory>(dir: T): Promise<GameFolderCheck<T>> {
  let entries: { kind: 'file' | 'directory'; name: string }[];
  try{
    entries = await listEntries(dir);
  }catch(e){
    const name = (e as { name?: string })?.name;
    if(name === 'NotAllowedError' || name === 'SecurityError') return { problem: { kind: 'denied', folder: dir.name } };
    return { problem: { kind: 'unavailable', folder: dir.name } };
  }
  if(hasChitin(entries)) return { root: dir };
  const byName = problemForFolderName(dir.name);
  if(byName.kind === 'inside-install') return { problem: byName };
  const installs: T[] = [];
  const children = entries.filter((e) => e.kind === 'directory').slice(0, MAX_CHILDREN_SCANNED);
  for(const child of children){
    try{
      const sub = await dir.getDirectoryHandle(child.name);
      if(hasChitin(await listEntries(sub))) installs.push(sub as T);
    }catch{
      // An unreadable subfolder just isn't the install.
    }
  }
  if(installs.length === 1) return { root: installs[0] };
  if(installs.length > 1){
    return { problem: { kind: 'several-installs', folder: dir.name, installs: installs.map((d) => d.name) } };
  }
  return { problem: { kind: 'not-install', folder: dir.name } };
}

/** The problem for a folder without chitin.key, judged from its name alone. */
export function problemForFolderName(folder: string): GameFolderProblem {
  if(INSTALL_SUBFOLDERS.has(String(folder || '').toLowerCase())) return { kind: 'inside-install', folder };
  return { kind: 'not-install', folder };
}

/** What went wrong with a Firefox / Safari pick, from the picked file paths alone. */
export function diagnoseWebKitPick(files: ArrayLike<{ webkitRelativePath: string; name: string }>): GameFolderProblem {
  const first = files.length ? String(files[0].webkitRelativePath || files[0].name || '') : '';
  return problemForFolderName(first.replace(/\\/g, '/').split('/').filter(Boolean)[0] || '');
}

const quoted = (name?: string) => (name ? `“${name}”` : 'That folder');

/** One or two sentences for the grant modal. */
export function describeGameFolderProblem(problem: GameFolderProblem): string {
  switch(problem.kind){
    case 'not-install':
      return `${quoted(problem.folder)} isn’t a game install: it has no chitin.key. Choose the folder that has chitin.key, data and modules in it.`;
    case 'inside-install':
      return `${quoted(problem.folder)} is a folder inside the game install. Choose the folder one level up, the one that has chitin.key in it.`;
    case 'several-installs':
      return `${quoted(problem.folder)} has more than one game install in it (${problem.installs.join(', ')}). Choose the one for this game.`;
    case 'denied':
      return 'The browser didn’t allow access to the folder. Try again and choose Allow when the browser asks.';
    case 'storage':
      return 'Read-only mode keeps your saves in this browser’s site storage, and it couldn’t be opened. Check that you’re not in a private window and that site data is allowed.';
    case 'unavailable':
      return `${problem.folder ? `Your game folder (${problem.folder})` : 'Your game folder'} couldn’t be found. It may have been moved or deleted. Choose it again.`;
  }
}
