/**
 * The modules of the installed game, each with the archives that belong to it.
 *
 * @file installedModules.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { companionFilenames, type NamedArchive } from "@apps/forge/helpers/importModuleArchive";

export interface InstalledModule {
  /** File name of the main archive: "end_m01aa.rim". */
  file: string;
  companions: string[];
}

const nameOf = (path: string) => path.replace(/\\/g, "/").split("/").pop() as string;

/** Sort the files of the modules folder into modules. */
export function groupModuleFiles(paths: string[]): InstalledModule[] {
  const names = paths.map(nameOf).filter((name) => /\.(mod|rim|erf)$/i.test(name));
  const byLowerName = new Map(names.map((name) => [name.toLowerCase(), name]));
  const companionsOf = (name: string) => companionFilenames(name)
    .map((companion) => byLowerName.get(companion.toLowerCase()))
    .filter((companion): companion is string => !!companion);
  const taken = new Set(names.flatMap(companionsOf));
  return names
    .filter((name) => !taken.has(name))
    .map((file) => ({ file, companions: companionsOf(file) }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

export async function listInstalledModules(): Promise<InstalledModule[]> {
  return groupModuleFiles(await GameFileSystem.readdir("modules"));
}

export async function readInstalledArchive(name: string): Promise<NamedArchive> {
  return { name, buffer: await GameFileSystem.readFile(`modules/${name}`) };
}
