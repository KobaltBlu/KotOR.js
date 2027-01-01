import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { chunkOf } from "@apps/forge/spell-designer/checkEffect";
import { cloneModel, deleteLayer } from "@apps/forge/spell-designer/editLayers";
import { separateNames, type Layer } from "@apps/forge/spell-designer/layers";
import { gamePictures } from "@apps/forge/spell-designer/loadPictures";
import { partsOf, picturesOf } from "@apps/forge/spell-designer/parts";
import { loadedEngine } from "@apps/forge/spell-designer/startEffect";
import type { Template } from "@apps/forge/spell-designer/templates";
import { ModalResRefBrowserState } from "@apps/forge/states/modal/ModalResRefBrowserState";

type Model = KotOR.OdysseyModel;
type Files = Record<string, Uint8Array>;

const PICTURES = ["tga", "tpc", "dds", "txi"] as const;
const LONGEST_NAME = 16;

const gameModels = (): ReadonlySet<string> => new Set(ModalResRefBrowserState.loadKeyResrefs("mdl").map((name) => name.toLowerCase()));
const chunksOf = (model: Model): string[] => [...new Set(partsOf(model).map(({ node }) => chunkOf(node)).filter(Boolean))];

/** Files by this name that are not the game's own: the project's, or those someone put in the Override folder. */
async function looseFiles(name: string, extensions: readonly string[]): Promise<Files> {
  const found: Files = {};
  for (const ext of extensions) {
    const path = await ProjectFileSystem.locate(`${name}.${ext}`);
    if (path) found[ext] = await ProjectFileSystem.readFile(path);
  }
  if (Object.keys(found).length) return found;
  for (const ext of extensions) {
    const type = (KotOR.ResourceTypes as Record<string, number>)[ext];
    if (type !== undefined && KotOR.ResourceLoader.hasOverrideFile(type, name)) found[ext] = await KotOR.ResourceLoader.loadResource(type, name);
  }
  return found;
}

const readModel = (mdl: Uint8Array, mdx: Uint8Array = new Uint8Array()): Model =>
  (KotOR.isTextModel(mdl) ? KotOR.parseOdysseyModelAscii(new TextDecoder().decode(mdl)) : KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false }));
/** As the game that is loaded has it. */
function writeFor(model: Model): { mdl: Uint8Array; mdx: Uint8Array } {
  if (model.engine !== loadedEngine()) KotOR.setModelEngine(model, loadedEngine());
  return KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: loadedEngine() });
}
/** The same model, as the game that is loaded has it. */
function rewritten(model: Model): Model {
  const { mdl, mdx } = writeFor(model);
  return readModel(mdl, mdx);
}

/** An effect with only one of its layers, as that is now: what was changed is how it comes from then on. */
export function onlyLayer(model: Model, layers: readonly Layer[], name: string): { model: Model; layer: Layer } {
  const alone = cloneModel(model);
  separateNames(alone);
  const effect = { layers: layers.map(({ came: _, ...layer }): Layer => ({ ...layer, settings: {} })) };
  for (const other of layers) if (other.name !== name) deleteLayer(alone, effect, other.name);
  const [layer] = effect.layers;
  if (!layer) throw new Error(`${name} is not in the effect any more.`);
  return { model: alone, layer };
}

/** Make a template of a layer, with every picture and model it uses that the game does not have. */
export async function takeTemplate(alone: Model, { type, parts, isGrouped }: Layer, name: string): Promise<Template> {
  const files: Files = {};
  const pictures = new Set(picturesOf(alone));
  const models = chunksOf(alone);
  for (const chunk of models) {
    const { mdl, mdx } = await looseFiles(chunk, ["mdl", "mdx"]);
    if (!mdl) continue;
    files[`${chunk}.mdl`] = mdl;
    if (mdx) files[`${chunk}.mdx`] = mdx;
    for (const picture of picturesOf(readModel(mdl, mdx))) pictures.add(picture);
  }
  for (const picture of pictures) {
    const found = await looseFiles(picture, PICTURES);
    // How it was drawn goes with it, so that it can be drawn again there.
    const shape = Object.keys(found).length ? await ProjectFileSystem.locate(`${picture}.shape`) : undefined;
    for (const [ext, bytes] of Object.entries(found)) files[`${picture}.${ext}`] = bytes;
    if (shape) files[`${picture}.shape`] = await ProjectFileSystem.readFile(shape);
  }
  const isCarried = (each: string, exts: readonly string[]): boolean => exts.some((ext) => files[`${each}.${ext}`]);
  return {
    name, game: KotOR.GameState.GameKey === KotOR.GameEngineType.TSL ? "K2" : "K1", layer: { type, parts: [...parts], ...(isGrouped && { isGrouped }) }, ...writeFor(alone), files,
    needs: [...[...pictures].filter((each) => !isCarried(each, PICTURES)), ...models.filter((each) => !isCarried(each, ["mdl"]))].sort(),
  };
}

/** What a template uses that the game it would go into does not have. */
export function missingFor({ needs }: Template): string[] {
  const pictures = gamePictures();
  const models = gameModels();
  return needs.filter((name) => !pictures.has(name) && !models.has(name));
}

const isEqual = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((byte, i) => byte === b[i]));
/** The same but for what only Forge reads. */
const isSame = (a: Files, b: Files): boolean => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((ext) => ext !== "shape").every((ext) => isEqual(a[ext], b[ext]));

/** Put files into the project under a name that is free, or that has the same in it already. Returns that name. */
async function place(wanted: string, make: (name: string) => Files, extensions: readonly string[], isGames: (name: string) => boolean, put: PutFile[]): Promise<string> {
  for (let i = 1; ; i++) {
    const end = i > 1 ? `_${i}` : "";
    const name = wanted.slice(0, LONGEST_NAME - end.length) + end;
    const files = make(name);
    const there = await looseFiles(name, extensions);
    if (Object.keys(there).length) {
      if (isSame(there, files)) return name;
    } else if (!isGames(name)) {
      // What they are found by goes last.
      for (const [ext, bytes] of Object.entries(files).reverse()) {
        const path = `${GAME_OVERRIDE_DIR}/${name}.${ext}`;
        await write(path, bytes);
        put.push({ path, root: rootNow() });
      }
      KotOR.GpuAreaView.instance?.textures.forget(name);
      return name;
    }
  }
}

function useNames(model: Model, pictures: Readonly<Record<string, string>>, chunks: Readonly<Record<string, string>> = {}): void {
  KotOR.retextureModel(model, pictures);
  for (const { node } of partsOf(model)) {
    const emitter = node as Partial<KotOR.OdysseyModelNodeEmitter>;
    const picture = emitter.textureResRef && pictures[emitter.textureResRef.toLowerCase()];
    if (picture) emitter.textureResRef = picture;
    const chunk = chunks[chunkOf(node)];
    if (chunk) emitter.chunkResRef = chunk;
  }
}

/** A file that was put into a project, and which project that was. */
export interface PutFile { path: string; root: unknown }

const rootNow = (): unknown => ProjectFileSystem.rootDirectoryHandle ?? ProjectFileSystem.rootDirectoryPath;
const nameIn = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, "");

/** A template that is ready to go into an effect of the project. */
export interface ReadyTemplate {
  from: Model;
  layer: Layer;
  /** The files that were put into the project for it. */
  put: PutFile[];
  /** The names of all it uses there, put there now or not. */
  uses: string[];
}

/** A template as an effect to copy its layer from, for the game that is loaded. Nothing is put anywhere. */
export function openTemplate({ name, layer, mdl, mdx }: Template): Pick<ReadyTemplate, "from" | "layer"> {
  const read = readModel(mdl, mdx);
  const from = read.engine === loadedEngine() ? read : rewritten(read);
  if (!layer.parts.every((part) => from.nodes.has(part.toLowerCase()))) throw new Error(`The template ${name} has parts missing.`);
  return { from, layer: { ...layer, name, settings: {} } };
}

/** Put what a template came with into the project. One whose name has something else there gets another. */
export async function putTemplate(template: Template): Promise<ReadyTemplate> {
  const { from, layer } = openTemplate(template);
  const put: PutFile[] = [];
  const uses: string[] = [];
  const groups = new Map<string, Files>();
  for (const [file, bytes] of Object.entries(template.files)) {
    const [name, ext] = file.split(".");
    groups.set(name, { ...groups.get(name), [ext]: bytes });
  }
  const isOfGame = gamePictures();
  const models = gameModels();
  const pictures: Record<string, string> = {};
  const chunks: Record<string, string> = {};
  try {
    for (const [name, { mdl: _, mdx: __, ...files }] of groups) {
      if (!Object.keys(files).length) continue;
      const now = await place(name, () => files, PICTURES, (each) => isOfGame.has(each), put);
      uses.push(now);
      if (now !== name) pictures[name] = now;
    }
    for (const [name, { mdl, mdx }] of groups) {
      if (!mdl) continue;
      const make = (as: string): Files => {
        const model = readModel(mdl, mdx);
        const isRight = KotOR.isTextModel(mdl) || model.engine === loadedEngine();
        if (as === name && isRight && !Object.keys(pictures).length) return { mdl, ...(mdx && { mdx }) };
        KotOR.renameModel(model, as);
        useNames(model, pictures);
        return { ...writeFor(model) };
      };
      const now = await place(name, make, ["mdl", "mdx"], (each) => models.has(each), put);
      uses.push(now);
      if (now !== name) chunks[name] = now;
    }
  } catch (e) {
    await takeBack(put);
    throw e;
  }
  if (put.length) await KotOR.ResourceLoader.ProjectFiles?.refresh();
  useNames(from, pictures, chunks);
  return { from, layer, put, uses };
}

/** Take files out of the project again that were put there for a template nobody added, but for those that `isUsed`. */
export async function takeBack(put: readonly PutFile[], isUsed: (name: string) => boolean = () => false): Promise<void> {
  for (const { path, root } of put) {
    // Another project can have a file of its own there.
    if (root !== rootNow() || isUsed(nameIn(path))) continue;
    await ProjectFileSystem.unlink(path);
    KotOR.GpuAreaView.instance?.textures.forget(nameIn(path));
  }
  if (put.length) await KotOR.ResourceLoader.ProjectFiles?.refresh();
}
