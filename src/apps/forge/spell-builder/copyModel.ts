import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { mergeResRefCatalog } from "@apps/forge/helpers/resRefCatalog";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { listDirectoryResrefs, ModalResRefBrowserState } from "@apps/forge/states/modal/ModalResRefBrowserState";

const LONGEST_STEM = 11;

/** Models to show in an effect: the games' own for that, and all of the project's. */
export async function loadEffectModels(): Promise<string[]> {
  const isForEffects = (name: string) => /^v_/i.test(name);
  const [override, project] = await Promise.all([
    listDirectoryResrefs(() => KotOR.GameFileSystem.readdir("Override", { recursive: true }), ["mdl"]),
    listDirectoryResrefs(async () => (ProjectFileSystem.hasRoot() ? ProjectFileSystem.readdir("", { recursive: true }) : []), ["mdl"]),
  ]);
  return mergeResRefCatalog([
    { source: "game", resrefs: ModalResRefBrowserState.loadKeyResrefs("mdl").filter(isForEffects) },
    { source: "override", resrefs: override.filter(isForEffects) },
    { source: "project", resrefs: project },
  ]).map(({ resref }) => resref);
}

/** Read a model from wherever the game finds it, as one that can be changed. */
export async function readGameModel(name: string): Promise<KotOR.OdysseyModel> {
  const { mdl: MDL, mdx: MDX } = KotOR.ResourceTypes;
  const mdl = await KotOR.ResourceLoader.loadResource(MDL, name);
  return KotOR.isTextModel(mdl)
    ? KotOR.parseOdysseyModelAscii(new TextDecoder().decode(mdl))
    : KotOR.OdysseyModel.FromBuffers(mdl, await KotOR.ResourceLoader.loadResource(MDX, name), { preserveSourceBinary: false });
}

/** Put a copy of a model into the project under a name after `effect`. Its textures stay the ones it has. */
export async function copyModel(name: string, effect: string, taken: readonly string[]): Promise<{ name: string; path: string }> {
  const model = await readGameModel(name);
  const stem = `v_${effect.toLowerCase().replace(/[^a-z\d]+/g, "_").replace(/^_+/, "").slice(0, LONGEST_STEM).replace(/_+$/, "") || "effect"}`;
  const used = new Set(taken.map((each) => each.toLowerCase()));
  let copy = `${stem}_1`;
  for (let i = 2; used.has(copy); i++) copy = `${stem}_${i}`;
  KotOR.renameModel(model, copy);

  const game = KotOR.GameState.GameKey === KotOR.GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1;
  const files = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game });
  const path = `${GAME_OVERRIDE_DIR}/${copy}.mdl`;
  // Last, since a model is only found once it is there.
  await write(`${GAME_OVERRIDE_DIR}/${copy}.mdx`, files.mdx);
  await write(path, files.mdl);
  return { name: copy, path };
}

const PICTURES = ["tpc", "tga", "dds", "txi"];

/** The project's files that a model needs in the game: its own two, and pictures it draws with. */
export async function filesOfModel(name: string): Promise<string[]> {
  const found = await Promise.all(["mdl", "mdx"].map((ext) => ProjectFileSystem.locate(`${name}.${ext}`)));
  const model = await KotOR.MDLLoader.loader.load(name);
  if (!model) return found.filter((path): path is string => !!path);
  const textures = new Set(KotOR.modelTextures(model).textures);
  const look = (node: KotOR.OdysseyModelNode): void => {
    const { textureResRef } = node as Partial<KotOR.OdysseyModelNodeEmitter>;
    if (textureResRef) textures.add(textureResRef);
    node.children?.forEach(look);
  };
  if (model.rootNode) look(model.rootNode);
  return [...found.filter((path): path is string => !!path), ...await filesOfPictures(textures)];
}

/** The project's files of these pictures. */
export async function filesOfPictures(names: Iterable<string>): Promise<string[]> {
  const found = await Promise.all([...names].flatMap((name) => PICTURES.map((ext) => ProjectFileSystem.locate(`${name}.${ext}`))));
  return found.filter((path): path is string => !!path);
}
