/**
 * Project + game asset index for search and drag-drop placement.
 *
 * @file AssetIndexService.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { EventListenerModel } from "@apps/forge/EventListenerModel";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import * as KotOR from "@apps/forge/KotOR";
import { PerformanceBaseline } from "@apps/forge/module-editor/kernel/PerformanceBaseline";
import {
  AssetIndexEntry,
  AssetIndexSnapshot,
  AssetOrigin,
} from "@apps/forge/module-editor/assets/AssetIndexTypes";
import {
  blueprintDisplayName,
  blueprintNames,
  onBlueprintNames,
  readBlueprintNames,
} from "@apps/forge/module-editor/assets/blueprintNames";
import {
  isBlueprintExt,
  moduleArchiveBlueprints,
  readModuleArchiveBlueprint,
} from "@apps/forge/module-editor/blueprints/blueprintClone";

const BLUEPRINT_EXTS = new Set(["utc", "utd", "ute", "uti", "utm", "utp", "uts", "utt", "utw", "dlg", "nss", "ncs", "jrl"]);

const FAVORITES_KEY = "forge.assets.favorites.v1";
const RECENT_KEY = "forge.assets.recent.v1";
const RECENT_MAX = 40;

function extOf(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function resrefOf(name: string): string {
  const idx = name.lastIndexOf(".");
  return (idx >= 0 ? name.slice(0, idx) : name).toLowerCase();
}

/** An asset's key for favourites and recent: its type and name. */
export function assetKey(extension: string, resref: string): string {
  return `${String(extension || "").toLowerCase()}:${String(resref || "").toLowerCase()}`;
}

function readList(key: string): string[] {
  try {
    const raw = window.localStorage?.getItem(key);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]): void {
  try {
    window.localStorage?.setItem(key, JSON.stringify(list));
  } catch {
    // Kept for this session only.
  }
}

export class AssetIndexService extends EventListenerModel {
  private snapshot: AssetIndexSnapshot = {
    entries: [],
    builtAt: 0,
    durationMs: 0,
    projectCount: 0,
    keyCount: 0,
  };
  private building = false;
  private favorites = new Set<string>(readList(FAVORITES_KEY));
  private recent: string[] = readList(RECENT_KEY);
  private stopNames?: () => void;

  getSnapshot(): AssetIndexSnapshot {
    return this.snapshot;
  }

  /** Favourite assets, by {@link assetKey}. */
  getFavorites(): string[] {
    return Array.from(this.favorites);
  }

  /** Assets placed lately, newest first, by {@link assetKey}. */
  getRecent(): string[] {
    return this.recent.slice();
  }

  isFavorite(extension: string, resref: string): boolean {
    return this.favorites.has(assetKey(extension, resref));
  }

  toggleFavorite(extension: string, resref: string): void {
    const key = assetKey(extension, resref);
    if (this.favorites.has(key)) {
      this.favorites.delete(key);
    } else {
      this.favorites.add(key);
    }
    writeList(FAVORITES_KEY, this.getFavorites());
    this.processEventListener("onFavoritesChanged", [this.getFavorites()]);
  }

  touchRecent(extension: string, resref: string): void {
    const key = assetKey(extension, resref);
    this.recent = [key, ...this.recent.filter((item) => item !== key)].slice(0, RECENT_MAX);
    writeList(RECENT_KEY, this.recent);
    this.processEventListener("onRecentChanged", [this.getRecent()]);
  }

  search(query: string, extensions?: string[]): AssetIndexEntry[] {
    const q = query.trim().toLowerCase();
    const extFilter = extensions?.map((e) => e.toLowerCase());
    return this.snapshot.entries.filter((entry) => {
      if (extFilter && extFilter.length && extFilter.indexOf(entry.extension) < 0) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        entry.resref.includes(q) ||
        (entry.localizedName || "").toLowerCase().includes(q) ||
        (entry.path || "").toLowerCase().includes(q) ||
        !!entry.modules?.some((module) => module.includes(q))
      );
    });
  }

  findByResref(resref: string, extension?: string): AssetIndexEntry | undefined {
    const key = resref.toLowerCase();
    return this.snapshot.entries.find((entry) => {
      if (entry.resref !== key) return false;
      if (extension && entry.extension !== extension.toLowerCase()) return false;
      return true;
    });
  }

  /**
   * Read the names of the game's and modules' blueprints of these types
   * that aren't known yet, in the background; entries take them as they come.
   */
  readNames(extensions: string[]): Promise<void> {
    this.listenForNames();
    const jobs = extensions.filter((ext) => isBlueprintExt(ext)).map((ext) => {
      const entries = this.snapshot.entries.filter((entry) => entry.extension === ext && (entry.origin === "game" || entry.origin === "module"));
      const origins = new Map(entries.map((entry) => [entry.resref, entry.origin]));
      return readBlueprintNames(ext, entries.map((entry) => entry.resref), async (resref) => {
        if (origins.get(resref) === "module" && isBlueprintExt(ext)) return readModuleArchiveBlueprint(resref, ext);
        return KotOR.ResourceLoader.loadResource((KotOR.ResourceTypes as unknown as Record<string, number>)[ext], resref);
      });
    });
    return Promise.all(jobs).then((): void => undefined);
  }

  private listenForNames(): void {
    if (this.stopNames) return;
    this.stopNames = onBlueprintNames((ext) => {
      if (this.applyNames(ext)) this.processEventListener("onNamesChanged", [ext]);
    });
  }

  /** Give game and module entries of type `ext` the names known for them; whether any changed. */
  private applyNames(ext?: string): boolean {
    let changed = false;
    const cache = new Map<string, Map<string, string>>();
    for (const entry of this.snapshot.entries) {
      if (ext && entry.extension !== ext) continue;
      if (entry.origin !== "game" && entry.origin !== "module") continue;
      if (!isBlueprintExt(entry.extension)) continue;
      let known = cache.get(entry.extension);
      if (!known) {
        known = blueprintNames(entry.extension);
        cache.set(entry.extension, known);
      }
      const name = known.get(entry.resref);
      if (name && name !== entry.localizedName) {
        entry.localizedName = name;
        changed = true;
      }
    }
    return changed;
  }

  async rebuild(): Promise<AssetIndexSnapshot> {
    if (this.building) {
      return this.snapshot;
    }
    this.building = true;
    return PerformanceBaseline.measure("index.build", async () => {
      try {
        // One entry per type and name, from the first place the game reads it.
        const byKey = new Map<string, AssetIndexEntry>();
        const add = (entry: AssetIndexEntry) => {
          const key = assetKey(entry.extension, entry.resref);
          const existing = byKey.get(key);
          if (!existing) {
            byKey.set(key, entry);
          } else if (entry.origin === "game" || entry.origin === "module") {
            // A project or Override file of the same name replaces it.
            existing.replacesGame = existing.origin === "project" || existing.origin === "override" ? true : existing.replacesGame;
          }
        };
        const resTypeOf = (ext: string): number => (KotOR.ResourceTypes as unknown as Record<string, number>)[ext] ?? 0;
        let projectCount = 0;
        let keyCount = 0;

        if (ProjectFileSystem.hasRoot()) {
          const files = await this.listProjectFilesRecursive("");
          for (const path of files) {
            const extension = extOf(path);
            if (!BLUEPRINT_EXTS.has(extension) && extension !== "mdl" && extension !== "tga" && extension !== "tpc") {
              continue;
            }
            add({ resref: resrefOf(path.split("/").pop() || path), resType: resTypeOf(extension), extension, origin: "project", path });
            projectCount += 1;
          }
        }

        try {
          const files = await KotOR.GameFileSystem.readdir("Override", { recursive: true });
          for (const raw of files) {
            const path = String(raw || "").replace(/\\/g, "/");
            const extension = extOf(path);
            if (!isBlueprintExt(extension)) continue;
            add({ resref: resrefOf(path.split("/").pop() || path), resType: resTypeOf(extension), extension, origin: "override", path });
          }
        } catch {
          // No Override folder.
        }

        // Project and Override blueprints are few: their names are read now.
        await Promise.all([...byKey.values()].map(async (entry) => {
          if (!isBlueprintExt(entry.extension) || !entry.path) return;
          try {
            const buffer = entry.origin === "project"
              ? await ProjectFileSystem.readFile(entry.path)
              : await KotOR.GameFileSystem.readFile(entry.path);
            if (buffer?.byteLength) {
              const name = blueprintDisplayName(new KotOR.GFFObject(buffer).RootNode, "");
              if (name && name !== entry.resref) entry.localizedName = name;
            }
          } catch {
            // Shown under its file name.
          }
        }));

        for (const ext of BLUEPRINT_EXTS) {
          if (!isBlueprintExt(ext)) continue;
          let modules: Map<string, string[]>;
          try {
            modules = moduleArchiveBlueprints(ext);
          } catch {
            continue;
          }
          modules.forEach((holders, resref) => {
            add({ resref, resType: resTypeOf(ext), extension: ext, origin: "module", modules: holders });
          });
        }

        try {
          const keys = KotOR.KEYManager?.Key?.keys || [];
          for (const key of keys) {
            const extension = KotOR.ResourceTypes.getKeyByValue?.(key.resType)
              || String(key.resType);
            const ext = typeof extension === "string" ? extension.toLowerCase() : "";
            if (!BLUEPRINT_EXTS.has(ext)) {
              continue;
            }
            const resref = String(key.resRef || "").toLowerCase();
            if (!resref) continue;
            // In the game's data as well as a module archive: the game's copy is what other modules use.
            const existing = byKey.get(assetKey(ext, resref));
            if (existing?.origin === "module") {
              byKey.set(assetKey(ext, resref), { resref, resType: key.resType, extension: ext, origin: "game" });
              keyCount += 1;
              continue;
            }
            add({ resref, resType: key.resType, extension: ext, origin: "game" });
            if (!existing) keyCount += 1;
          }
        } catch (error) {
          console.warn("AssetIndexService: KEY scan failed", error);
        }

        this.snapshot = {
          entries: [...byKey.values()],
          builtAt: Date.now(),
          durationMs: 0,
          projectCount,
          keyCount,
        };
        this.applyNames();
        this.processEventListener("onIndexRebuilt", [this.snapshot]);
        return this.snapshot;
      } finally {
        this.building = false;
      }
    });
  }

  dispose(): void {
    this.stopNames?.();
    this.stopNames = undefined;
  }

  private async listProjectFilesRecursive(dir: string): Promise<string[]> {
    const out: string[] = [];
    let entries: string[] = [];
    try {
      entries = await ProjectFileSystem.readdir(dir || "");
    } catch {
      return out;
    }
    for (const raw of entries) {
      // The project lists paths from its root (blueprints/x.utp), not names in `dir`.
      const entry = String(raw || "").replace(/\\/g, "/");
      const rel = !dir || entry.startsWith(`${dir}/`) ? entry : `${dir}/${entry}`;
      const name = rel.split("/").pop() || rel;
      const isDir = await ProjectFileSystem.isDirectory(rel).catch(() => false);
      if (isDir) {
        if (name === ".forge" || name === "node_modules") continue;
        out.push(...(await this.listProjectFilesRecursive(rel)));
      } else {
        out.push(rel.replace(/\\/g, "/"));
      }
    }
    return out;
  }
}

export type { AssetOrigin };
