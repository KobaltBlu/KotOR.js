/**
 * Unified asset index types for project + game resources.
 *
 * @file AssetIndexTypes.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * Where an asset is read from, the first the game finds: a project file,
 * the game's Override folder, a module's own archive, or the game's data.
 */
export type AssetOrigin = "project" | "override" | "module" | "game";

export interface AssetIndexEntry {
  resref: string;
  resType: number;
  extension: string;
  origin: AssetOrigin;
  path?: string;
  /** A project or Override file that replaces the game's own of the same name. */
  replacesGame?: boolean;
  /** For a module asset, the modules whose archives hold it. */
  modules?: string[];
  localizedName?: string;
  thumbnail?: string;
  tags?: string[];
}

export interface AssetIndexSnapshot {
  entries: AssetIndexEntry[];
  builtAt: number;
  durationMs: number;
  projectCount: number;
  keyCount: number;
}
