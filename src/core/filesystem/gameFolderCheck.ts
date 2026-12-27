/**
 * Check a picked game folder and say what's wrong with it in words a player
 * can act on, instead of a generic "chitin.key not found".
 *
 * @file gameFolderCheck.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { detectGameInFolder, GameDetection, KOTOR_GAME_NAMES, KotorGame, otherKotorGame } from "@core/filesystem/gameDetection";

export type GameFolderProblem =
  /** The folder has no chitin.key and no install inside it. */
  | { kind: 'not-install'; folder: string }
  /** A Mac .app with no game in it, such as the shortcut Steam makes. */
  | { kind: 'app-without-game'; folder: string }
  /** The folder holds the other game (TSL picked on the K1 page, or the reverse). */
  | { kind: 'other-game'; folder: string; game: KotorGame }
  /** The folder has a chitin.key from another game entirely (Jade Empire, NWN…). */
  | { kind: 'not-kotor'; folder: string }
  /** The folder's chitin.key can't be read as a KEY file. */
  | { kind: 'damaged'; folder: string }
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
  getFileHandle(name: string): Promise<{ getFile(): Promise<Blob> }>;
}

/** Whether an install with this detection can be used on a page for `expected`. */
const usableFor = (detection: GameDetection, expected: KotorGame) =>
  detection.game === expected || detection.game === 'unsure';

/** The problem for an install whose chitin.key doesn't fit the page; undefined when it does. */
export function problemForDetection(detection: GameDetection, expected: KotorGame, folder: string): GameFolderProblem | undefined {
  if(usableFor(detection, expected)) return undefined;
  switch(detection.game){
    case 'kotor':
    case 'tsl':
      return { kind: 'other-game', folder, game: detection.game };
    case 'neither':
      return { kind: 'not-kotor', folder };
    default:
      return { kind: 'damaged', folder };
  }
}

async function listEntries(dir: CheckableDirectory): Promise<{ kind: 'file' | 'directory'; name: string }[]> {
  const out: { kind: 'file' | 'directory'; name: string }[] = [];
  for await (const entry of dir.values()) out.push({ kind: entry.kind, name: entry.name });
  return out;
}

const hasChitin = (entries: { kind: string; name: string }[]) =>
  entries.some((e) => e.kind === 'file' && e.name.toLowerCase() === 'chitin.key');

/** Subfolders looked into when the picked folder isn't an install itself. */
const MAX_CHILDREN_SCANNED = 256;

/** A macOS application bundle: a folder that Finder and the folder pickers show as one file. */
const isMacApp = (name: string) => /\.app$/i.test(String(name || ''));

/** An install, and the name a player knows it by (the .app, for a Mac install inside one). */
interface FoundInstall<T> { dir: T; name: string }

export type GameFolderCheck<T extends CheckableDirectory> =
  /** `name`: what to call the install; `root` may be a folder deep inside a Mac .app. */
  | { root: T; name: string; problem?: undefined; otherGameRoot?: undefined; otherGameName?: undefined }
  /** `otherGameRoot`: the install of the other game, so the player can open that game with it. */
  | { root?: undefined; name?: undefined; problem: GameFolderProblem; otherGameRoot?: T; otherGameName?: string };

/** The subfolders of `dir` with their entries. An unreadable subfolder just isn't an install. */
async function listSubfolders<T extends CheckableDirectory>(dir: T, entries: { kind: string; name: string }[]) {
  const out: { dir: T; entries: { kind: 'file' | 'directory'; name: string }[] }[] = [];
  for(const child of entries.filter((e) => e.kind === 'directory').slice(0, MAX_CHILDREN_SCANNED)){
    try{
      const sub = await dir.getDirectoryHandle(child.name) as T;
      out.push({ dir: sub, entries: await listEntries(sub) });
    }catch{
      // Skipped.
    }
  }
  return out;
}

/**
 * The installs inside a Mac .app: Contents or a folder directly in it. The
 * folder's name differs between releases (Assets, GameData), so chitin.key
 * decides, not the name.
 */
async function findInstallsInMacApp<T extends CheckableDirectory>(app: T): Promise<FoundInstall<T>[]> {
  try{
    const contents = await app.getDirectoryHandle('Contents') as T;
    const entries = await listEntries(contents);
    if(hasChitin(entries)) return [{ dir: contents, name: app.name }];
    return (await listSubfolders(contents, entries))
      .filter((sub) => hasChitin(sub.entries))
      .map((sub) => ({ dir: sub.dir, name: app.name }));
  }catch{
    return [];
  }
}

/**
 * The installs below a folder that isn't one itself: in a subfolder, in a Mac
 * .app, or in a .app one folder down (steamapps/common/swkotor/<game>.app).
 */
async function findInstalls<T extends CheckableDirectory>(dir: T, entries: { kind: 'file' | 'directory'; name: string }[]): Promise<FoundInstall<T>[]> {
  if(isMacApp(dir.name)) return findInstallsInMacApp(dir);
  const installs: FoundInstall<T>[] = [];
  for(const sub of await listSubfolders(dir, entries)){
    if(isMacApp(sub.dir.name)){
      installs.push(...await findInstallsInMacApp(sub.dir));
    }else if(hasChitin(sub.entries)){
      installs.push({ dir: sub.dir, name: sub.dir.name });
    }else{
      const apps = sub.entries.filter((e) => e.kind === 'directory' && isMacApp(e.name));
      for(const app of await listSubfolders(sub.dir, apps)){
        installs.push(...await findInstallsInMacApp(app.dir));
      }
    }
  }
  return installs;
}

/**
 * The install root for a picked folder: the folder itself when it holds
 * chitin.key, or the only install found below it (the player picked the folder
 * one level up, a Mac .app, or the folder holding one). Otherwise a problem.
 *
 * With `expected`, the install must also be that game: a folder holding both
 * games resolves to the right one, and the other game's install is reported
 * so the player can switch to it.
 */
export async function checkGameFolder<T extends CheckableDirectory>(dir: T, expected?: KotorGame): Promise<GameFolderCheck<T>> {
  let entries: { kind: 'file' | 'directory'; name: string }[];
  try{
    entries = await listEntries(dir);
  }catch(e){
    const name = (e as { name?: string })?.name;
    if(name === 'NotAllowedError' || name === 'SecurityError') return { problem: { kind: 'denied', folder: dir.name } };
    return { problem: { kind: 'unavailable', folder: dir.name } };
  }
  if(hasChitin(entries)){
    if(!expected) return { root: dir, name: dir.name };
    const problem = problemForDetection(await detectGameInFolder(dir), expected, dir.name);
    if(!problem) return { root: dir, name: dir.name };
    return problem.kind === 'other-game' ? { problem, otherGameRoot: dir, otherGameName: dir.name } : { problem };
  }
  const byName = problemForFolderName(dir.name);
  if(byName.kind === 'inside-install') return { problem: byName };
  const installs = await findInstalls(dir, entries);
  if(!expected){
    if(installs.length === 1) return { root: installs[0].dir, name: installs[0].name };
    if(installs.length > 1){
      return { problem: { kind: 'several-installs', folder: dir.name, installs: installs.map((i) => i.name) } };
    }
    return { problem: byName };
  }

  // Keep the installs of this page's game; report the closest miss otherwise.
  const judged = await Promise.all(installs.map(async (install) => ({
    install,
    problem: problemForDetection(await detectGameInFolder(install.dir), expected, install.name),
  })));
  const fitting = judged.filter((j) => !j.problem).map((j) => j.install);
  if(fitting.length === 1) return { root: fitting[0].dir, name: fitting[0].name };
  if(fitting.length > 1){
    return { problem: { kind: 'several-installs', folder: dir.name, installs: fitting.map((i) => i.name) } };
  }
  const otherGames = judged.filter((j) => j.problem?.kind === 'other-game');
  if(otherGames.length === 1){
    const { install, problem } = otherGames[0];
    return { problem: problem!, otherGameRoot: install.dir, otherGameName: install.name };
  }
  const miss = judged.find((j) => j.problem?.kind === 'not-kotor') ?? judged.find((j) => j.problem?.kind === 'damaged');
  if(miss) return { problem: miss.problem! };
  if(otherGames.length > 1){
    // Several copies of the other game: say which game they are; the player picks one there.
    return { problem: { ...(otherGames[0].problem as GameFolderProblem & { kind: 'other-game' }), folder: dir.name } };
  }
  return { problem: byName };
}

/** The problem for a folder without chitin.key, judged from its name alone. */
export function problemForFolderName(folder: string): GameFolderProblem {
  if(INSTALL_SUBFOLDERS.has(String(folder || '').toLowerCase())) return { kind: 'inside-install', folder };
  if(isMacApp(folder)) return { kind: 'app-without-game', folder };
  return { kind: 'not-install', folder };
}

const quoted = (name?: string) => (name ? `“${name}”` : 'That folder');

/** One or two sentences for the grant modal. */
export function describeGameFolderProblem(problem: GameFolderProblem): string {
  switch(problem.kind){
    case 'not-install':
      return `${quoted(problem.folder)} isn’t a game install: it has no chitin.key. Choose the folder that has chitin.key, data and modules in it.`;
    case 'app-without-game':
      return `${quoted(problem.folder)} doesn’t have the game’s files in it. It may be a Steam shortcut. In Steam, right-click the game, choose Manage, then Browse local files, and choose the folder that opens.`;
    case 'inside-install':
      return `${quoted(problem.folder)} is a folder inside the game install. Choose the folder one level up, the one that has chitin.key in it.`;
    case 'other-game':
      // Not naming the folder: Steam names it after the game, which would read twice.
      return `That folder is a ${KOTOR_GAME_NAMES[problem.game].full} install, not ${KOTOR_GAME_NAMES[otherKotorGame(problem.game)].full}.`;
    case 'not-kotor':
      return `${quoted(problem.folder)} has a chitin.key, but it isn’t from Knights of the Old Republic or Knights of the Old Republic II. Choose your KotOR or KotOR II install.`;
    case 'damaged':
      return `The chitin.key in ${problem.folder ? quoted(problem.folder) : 'that folder'} looks damaged. Use your store’s “verify game files” option, then try again.`;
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
