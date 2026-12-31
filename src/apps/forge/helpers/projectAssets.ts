/**
 * The open project's models and textures, which every viewport uses before
 * the game's own.
 *
 * @file projectAssets.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

const EXTENSIONS = ["mdl", "mdx", "tpc", "tga", "dds", "4pc", "txi"] as const;

const NONE: ReadonlyMap<string, string> = new Map();

class ProjectAssets implements KotOR.ProjectFiles {
  /** Where the project keeps each file, by lower-case name with its extension. */
  private files = NONE;
  /** When each file handed out was last written. */
  private readonly written = new Map<string, number | undefined>();
  private refreshing: { places: ReadonlyMap<string, string>; done: Promise<void> } | undefined;
  private isPaused = false;

  /** While a module preview runs, only what is packed into its module counts. */
  set paused(paused: boolean) {
    if (this.isPaused === paused) return;
    this.isPaused = paused;
    // The preview may have loaded edits not saved yet under the project's names.
    if (!paused) this.forget(this.files.keys());
  }

  async refresh(): Promise<void> {
    if (this.isPaused) return;
    const places = await ProjectFileSystem.places();
    if (this.refreshing?.places !== places) this.refreshing = { places, done: this.take(places) };
    await this.refreshing.done;
  }

  has(resId: number, resRef: string): boolean {
    return !!this.placeOf(resId, resRef);
  }

  async read(resId: number, resRef: string): Promise<Uint8Array | undefined> {
    const found = this.placeOf(resId, resRef);
    if (!found) return undefined;
    const [name, path] = found;
    try {
      this.written.set(name, await ProjectFileSystem.modifiedTime(path));
      const data = await ProjectFileSystem.readFile(path);
      return data && !KotOR.ResourceLoader.isUnusable(resId, data) ? data : undefined;
    } catch (e) {
      console.warn(`The project's ${path} could not be read`, e);
      return undefined;
    }
  }

  private placeOf(resId: number, resRef: string): [name: string, path: string] | undefined {
    if (this.isPaused) return undefined;
    const ext = EXTENSIONS.find((each) => KotOR.ResourceTypes[each] === resId);
    if (!ext) return undefined;
    const name = `${resRef.toLowerCase()}.${ext}`;
    const path = this.files.get(name);
    return path ? [name, path] : undefined;
  }

  /** Use this listing from now on, and drop what was loaded from files that are other ones now. */
  private async take(places: ReadonlyMap<string, string>): Promise<void> {
    const files = new Map([...places].filter(([name]) => EXTENSIONS.some((ext) => name.endsWith(`.${ext}`))));
    const changed = new Set<string>();
    for (const name of new Set([...this.files.keys(), ...files.keys()])) {
      if (this.files.get(name) !== files.get(name)) changed.add(name);
    }
    await Promise.all([...this.written].map(async ([name, time]) => {
      const path = files.get(name);
      if (path && await ProjectFileSystem.modifiedTime(path) !== time) changed.add(name);
    }));
    this.files = files;
    this.forget(changed);
  }

  private forget(names: Iterable<string>): void {
    const resRefs = new Set<string>();
    for (const name of names) {
      this.written.delete(name);
      resRefs.add(name.replace(/\.[^.]*$/, ""));
    }
    KotOR.MDLLoader.loader.forget(resRefs);
    for (const resRef of resRefs) {
      KotOR.TextureLoader.textures.delete(resRef);
      KotOR.TextureLoader.guiTextures.delete(resRef);
    }
  }
}

export const projectAssets = new ProjectAssets();
