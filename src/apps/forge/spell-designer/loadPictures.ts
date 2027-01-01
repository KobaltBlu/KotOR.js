import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import type { ModelFacts, PictureFacts } from "@apps/forge/spell-designer/checkEffect";
import { fitSize, picturesIn, type EffectPicture, type PictureUse } from "@apps/forge/spell-designer/pictures";
import { FORGE_PICTURES } from "@apps/forge/spell-designer/startEffect";
import { listDirectoryResrefs, ModalResRefBrowserState } from "@apps/forge/states/modal/ModalResRefBrowserState";

export type PictureSource = "effects" | "project" | "forge" | "game";
export const PICTURE_SOURCES: Record<PictureSource, string> = {
  effects: "Used in the game's effects",
  project: "In this project",
  forge: "Come with Forge",
  game: "All of the game's",
};

const EXTENSIONS = ["tpc", "tga"];
/** What the games' effects draw with, by game. It takes a while to find out, and does not change. */
const inEffects = new Map<unknown, Promise<EffectPicture[]>>();
const AT_ONCE = 8;

async function findInEffects(): Promise<EffectPicture[]> {
  const { mdl: MDL, mdx: MDX } = KotOR.ResourceTypes;
  const names = ModalResRefBrowserState.loadKeyResrefs("mdl").filter((name) => /^v_/i.test(name)).sort();
  const found = new Map<string, EffectPicture>();
  for (let i = 0; i < names.length; i += AT_ONCE) {
    const models = await Promise.all(names.slice(i, i + AT_ONCE).map(async (name) => {
      try {
        const [mdl, mdx] = await Promise.all([KotOR.ResourceLoader.loadResource(MDL, name), KotOR.ResourceLoader.loadResource(MDX, name)]);
        return [{ name: name.toLowerCase(), model: KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false }) }];
      } catch (e) {
        console.warn(`The pictures of ${name} could not be listed.`, e);
        return [];
      }
    }));
    picturesIn(models.flat(), found);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function loadEffectPictures(): Promise<EffectPicture[]> {
  const key = KotOR.GameState.GameKey;
  let found = inEffects.get(key);
  if (!found) {
    found = findInEffects();
    inEffects.set(key, found);
    // One that failed is tried again.
    found.catch(() => inEffects.delete(key));
  }
  return found;
}

const named = (names: Iterable<string>): PictureUse[] => [...new Set([...names].map((name) => name.toLowerCase()))].sort().map((name) => ({ name }));

export async function projectPictures(): Promise<string[]> {
  if (!ProjectFileSystem.hasRoot()) return [];
  return named(await listDirectoryResrefs(() => ProjectFileSystem.readdir("", { recursive: true }), EXTENSIONS)).map(({ name }) => name);
}

/** The names of the pictures that come with the game, which one of the project's should not have. */
export const gamePictures = (): ReadonlySet<string> => new Set(ModalResRefBrowserState.loadKeyResrefs("texture").map((name) => name.toLowerCase()));

export async function listPictures(source: PictureSource): Promise<PictureUse[]> {
  if (source === "forge") return FORGE_PICTURES.map(({ name, txi }) => ({ name, look: txi === "decal 0" ? "covers" : "glows", columns: 1, rows: 1 }));
  if (source === "effects") return loadEffectPictures();
  if (source === "project") return named(await projectPictures());
  const override = await listDirectoryResrefs(() => KotOR.GameFileSystem.readdir("Override", { recursive: true }), EXTENSIONS);
  return named([...gamePictures(), ...override]);
}

/** Where each picture is, and whether the games can use it as it is. */
export async function lookUpPictures(names: readonly string[]): Promise<Map<string, PictureFacts>> {
  const game = gamePictures();
  const facts = await Promise.all(names.map(async (name): Promise<[string, PictureFacts]> => {
    const paths = await Promise.all(["tpc", "dds", "tga"].map((ext) => ProjectFileSystem.locate(`${name}.${ext}`)));
    const [tpc, dds, tga] = paths;
    if (tga && !tpc && !dds) {
      const { header } = new KotOR.TGAObject({ file: await ProjectFileSystem.readFile(tga), filename: `${name}.tga` });
      const size = { width: header.width, height: header.height };
      const fit = fitSize(size);
      return [name, fit.width === size.width && fit.height === size.height ? {} : { badSize: size }];
    }
    if (tpc || dds || game.has(name)) return [name, {}];
    const { tpc: TPC, tga: TGA } = KotOR.ResourceTypes;
    return [name, [TPC, TGA].some((type) => KotOR.ResourceLoader.hasOverrideFile(type, name)) ? { isLoose: true } : { isMissing: true }];
  }));
  return new Map(facts);
}

/** Where each model that an effect throws is. */
export async function lookUpModels(names: readonly string[]): Promise<Map<string, ModelFacts>> {
  const game = new Set(ModalResRefBrowserState.loadKeyResrefs("mdl").map((name) => name.toLowerCase()));
  return new Map(await Promise.all(names.map(async (name): Promise<[string, ModelFacts]> => {
    if (game.has(name) || await ProjectFileSystem.locate(`${name}.mdl`)) return [name, {}];
    return [name, KotOR.ResourceLoader.hasOverrideFile(KotOR.ResourceTypes.mdl, name) ? { isLoose: true } : { isMissing: true }];
  })));
}
