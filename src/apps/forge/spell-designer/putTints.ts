import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { loadTexturePreview } from "@apps/forge/helpers/texturePreview";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import type { PictureTint } from "@apps/forge/spell-designer/layerSettings";
import type { Pixels } from "@apps/forge/spell-designer/pictures";
import { isColored, tint, tintedName } from "@apps/forge/spell-designer/tints";
import { toTga } from "@apps/forge/spell-designer/toTga";

async function load(name: string): Promise<Pixels | undefined> {
  const found = await loadTexturePreview(name);
  return found && { width: found.width, height: found.height, pixels: new Uint8Array(found.rgba) };
}

/** Of these pictures, those with a color of their own. */
export async function coloredOf(names: readonly string[]): Promise<string[]> {
  const pictures = await Promise.all(names.map(load));
  return names.filter((_, i) => !!pictures[i] && isColored(pictures[i])).map((name) => name.toLowerCase());
}

/** What is said of a picture beside it, such as whether it glows and how many frames it has. */
async function settingsOf(name: string): Promise<string> {
  const beside = await ProjectFileSystem.locate(`${name}.txi`);
  if (beside) return new TextDecoder().decode(await ProjectFileSystem.readFile(beside));
  return (await KotOR.TextureLoader.Load(name))?.txi?.info ?? "";
}

/** Put copies of pictures in another color into the project. Returns the names of those that were not there. */
export async function putTints(tints: readonly PictureTint[]): Promise<string[]> {
  const made: string[] = [];
  for (const { picture, color } of tints) {
    const name = tintedName(picture, color);
    if (await ProjectFileSystem.locate(`${name}.tga`)) continue;
    const was = await load(picture);
    // One that is missing is missing in every color.
    if (!was) continue;
    const { width, height, pixels } = tint(was, color);
    await write(`${GAME_OVERRIDE_DIR}/${name}.txi`, new TextEncoder().encode(await settingsOf(picture)));
    await write(`${GAME_OVERRIDE_DIR}/${name}.tga`, toTga(pixels, width, height));
    KotOR.GpuAreaView.instance?.textures.forget(name);
    made.push(name);
  }
  if (made.length) await KotOR.ResourceLoader.ProjectFiles?.refresh();
  return made;
}

/** Take copies nothing uses any more out of the project. */
export async function removeTints(names: readonly string[]): Promise<void> {
  for (const name of names) {
    for (const ext of ["tga", "txi"]) {
      const path = await ProjectFileSystem.locate(`${name}.${ext}`);
      if (path) await ProjectFileSystem.unlink(path);
    }
  }
}

/** Of these pictures, those that no model of the project draws with. */
export async function unusedInProject(names: readonly string[]): Promise<string[]> {
  const unused = new Set(names);
  for (const path of (await ProjectFileSystem.places()).values()) {
    if (!unused.size) break;
    if (!/\.(mdl|ascii)$/i.test(path)) continue;
    const text = new TextDecoder("latin1").decode(await ProjectFileSystem.readFile(path)).toLowerCase();
    for (const name of unused) if (text.includes(name)) unused.delete(name);
  }
  return [...unused];
}
