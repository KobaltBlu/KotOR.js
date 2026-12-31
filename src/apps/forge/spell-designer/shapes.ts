import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { fingerprint } from "@apps/forge/helpers/fingerprint";
import { hexToRgb01, rgb01ToHex } from "@apps/forge/helpers/forgeColor";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { MOST_RAYS, PICTURE_SIZES, SHAPES, SHEET_SIDES, type PictureRecipe, type PictureShape, type Rgb } from "@apps/forge/spell-designer/drawPicture";
import { PICTURE_LOOKS, savePicture, type PictureLook, type Pixels } from "@apps/forge/spell-designer/pictures";

/** The file beside a picture made here that says how it was drawn, so that it can be changed and drawn again. */
export const SHAPE_EXT = "shape";
const VERSION = 1;

export interface Shape {
  recipe: PictureRecipe;
  look: PictureLook;
  /** What the picture was when it was last drawn from this. */
  drawn?: string;
}

/** A shape to go on with. */
export interface OpenShape extends Shape {
  name: string;
  /** Its picture has been changed by something else since. */
  isOutdated: boolean;
}

/** The shape as its file has it. */
export function writeShape({ recipe: { glows: _, colors, ...recipe }, look, drawn }: Shape): string {
  const [faint, middle, bright] = colors.map(([r, g, b]) => rgb01ToHex({ r, g, b }));
  return `${JSON.stringify({ version: VERSION, ...recipe, look, colors: { faint, middle, bright }, drawn }, null, 2)}\n`;
}

/** Reads a shape's file. Throws what is wrong with it, since the next save would lose what was not understood. */
export function readShape(text: string): Shape {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new Error(`It is not JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!file || typeof file !== "object" || !("shape" in file)) throw new Error("It has no shape in it.");
  if (file.version !== VERSION) throw new Error(typeof file.version === "number" && file.version > VERSION ? "It was made by a newer Forge." : `Its "version" has to be ${VERSION}.`);
  const number = (key: string, least: number, most: number, isWhole = false): number => {
    const value = file[key];
    if (typeof value === "number" && value >= least && value <= most && (!isWhole || Number.isInteger(value))) return value;
    throw new Error(`Its "${key}" has to be a ${isWhole ? "whole " : ""}number from ${least} to ${most}.`);
  };
  const oneOf = <T,>(key: string, all: readonly T[]): T => {
    const found = all.find((each) => each === file[key]);
    if (found === undefined) throw new Error(`Its "${key}" has to be one of ${all.join(", ")}.`);
    return found;
  };
  const color = (key: string): Rgb => {
    const value = (file.colors as Record<string, unknown> | undefined)?.[key];
    const found = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? hexToRgb01(value) : undefined;
    if (!found) throw new Error(`Its ${key} color has to be written like #ff8040.`);
    return [found.r, found.g, found.b];
  };
  const look = oneOf("look", Object.keys(PICTURE_LOOKS) as PictureLook[]);
  return {
    look,
    recipe: {
      shape: oneOf("shape", Object.keys(SHAPES) as PictureShape[]),
      size: oneOf("size", PICTURE_SIZES),
      soft: number("soft", 0, 1),
      thick: number("thick", 0, 1),
      uneven: number("uneven", 0, 1),
      points: number("points", 2, MOST_RAYS, true),
      seed: number("seed", 1, Number.MAX_SAFE_INTEGER, true),
      across: oneOf("across", SHEET_SIDES),
      colors: [color("faint"), color("middle"), color("bright")],
      glows: look === "glows",
    },
    ...(typeof file.drawn === "string" && { drawn: file.drawn }),
  };
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** The project's shape of this name, or undefined when it has none. */
export async function loadShape(name: string): Promise<OpenShape | undefined> {
  const path = await ProjectFileSystem.locate(`${name}.${SHAPE_EXT}`);
  if (!path) return undefined;
  const shape = readShape(decode(await ProjectFileSystem.readFile(path)));
  const picture = await ProjectFileSystem.locate(`${name}.tga`);
  return { ...shape, name: name.toLowerCase(), isOutdated: !!picture && fingerprint(await ProjectFileSystem.readFile(picture)) !== shape.drawn };
}

/** The names of the project's shapes. */
export async function shapeNames(): Promise<ReadonlySet<string>> {
  const end = `.${SHAPE_EXT}`;
  return new Set([...(await ProjectFileSystem.places()).keys()].filter((name) => name.endsWith(end)).map((name) => name.slice(0, -end.length)));
}

const listeners = new Set<(name: string) => void>();
/** Hear when a picture of the project is another one. Returns the way to stop. */
export function onPictureSaved(listener: (name: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Save a picture into the project, with its shape beside it if it was drawn from one, and have it shown from now on. */
export async function saveToProject(name: string, look: PictureLook, picture: Pixels, recipe?: PictureRecipe): Promise<void> {
  const { path, file } = await savePicture(name, look, picture);
  try {
    if (recipe) {
      const shape = `${name.toLowerCase()}.${SHAPE_EXT}`;
      const beside = path.slice(0, path.lastIndexOf("/") + 1) + shape;
      await write((await ProjectFileSystem.locate(shape)) ?? beside, new TextEncoder().encode(writeShape({ recipe, look, drawn: fingerprint(file) })));
    }
  } finally {
    await KotOR.ResourceLoader.ProjectFiles?.refresh();
    KotOR.GpuAreaView.instance?.textures.forget(name);
    for (const listener of listeners) listener(name.toLowerCase());
  }
}
