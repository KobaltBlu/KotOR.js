import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { tgaPreview } from "@apps/forge/helpers/texturePreview";
import { isPng, readPng } from "@apps/forge/image/pngIo";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { setRestValue } from "@apps/forge/spell-designer/parts";
import { toTga } from "@apps/forge/spell-designer/toTga";

/** How a picture goes over what is behind it: by its own settings on a shape, by the emitter's in particles. */
export const PICTURE_LOOKS = {
  glows: { name: "Glows. Black is see-through", txi: "blending additive", blendMode: "Lighten" },
  covers: { name: "Covers what is behind it", txi: "decal 0", blendMode: "Normal" },
  hard: { name: "Has hard edges", txi: "blending punchthrough", blendMode: "Punch-Through" },
} as const;
export type PictureLook = keyof typeof PICTURE_LOOKS;

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and alpha from the top left. */
  pixels: Uint8Array;
}

/** How many frames a picture has each way. */
export interface Sheet { columns: number; rows: number }

export interface PictureUse extends Partial<Sheet> { name: string; look?: PictureLook }

const { OdysseyModelControllerType: Values, OdysseyModelEmitterFlag: Flags } = KotOR;
const LARGEST = 1024;

/** The nearest size the games can use: a power of two each way. */
export function fitSize({ width, height }: Pick<Pixels, "width" | "height">): { width: number; height: number } {
  const fit = (side: number): number => Math.min(LARGEST, Math.max(4, 2 ** Math.round(Math.log2(side))));
  return { width: fit(width), height: fit(height) };
}

/** A picture in another size. Each new pixel is what it covers of the old ones, or what lies between them. */
export function resize({ pixels, ...from }: Pixels, to: { width: number; height: number }): Pixels {
  if (from.width === to.width && from.height === to.height) return { pixels, ...from };
  // For each new pixel along a side, the old ones it is made of and how much of each.
  const shares = (old: number, next: number): [at: number, share: number][][] => Array.from({ length: next }, (_, i) => {
    const middle = ((i + 0.5) * old) / next - 0.5;
    const reach = Math.max(1, old / next);
    const all: [number, number][] = [];
    for (let at = Math.ceil(middle - reach); at <= middle + reach; at++) {
      const share = 1 - Math.abs(at - middle) / reach;
      if (share > 0) all.push([Math.min(old - 1, Math.max(0, at)), share]);
    }
    const sum = all.reduce((total, [, share]) => total + share, 0);
    return all.map(([at, share]) => [at, share / sum]);
  });
  const [across, down] = [shares(from.width, to.width), shares(from.height, to.height)];
  const result = new Uint8Array(to.width * to.height * 4);
  for (let y = 0; y < to.height; y++) {
    for (let x = 0; x < to.width; x++) {
      const sum = [0, 0, 0, 0];
      for (const [row, high] of down[y]) {
        for (const [column, wide] of across[x]) {
          const at = (row * from.width + column) * 4;
          // What can't be seen has no say in the colour.
          const seen = (pixels[at + 3] / 255) * high * wide;
          for (let i = 0; i < 3; i++) sum[i] += pixels[at + i] * seen;
          sum[3] += seen;
        }
      }
      const at = (y * to.width + x) * 4;
      for (let i = 0; i < 3; i++) result[at + i] = sum[3] > 0 ? Math.round(sum[i] / sum[3]) : 0;
      result[at + 3] = Math.round(sum[3] * 255);
    }
  }
  return { ...to, pixels: result };
}

export function isSeeThrough({ pixels }: Pixels): boolean {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true;
  return false;
}

/** A picture that adds light has no use for alpha, so what is see-through turns black. */
function overBlack(pixels: Uint8Array): Uint8Array {
  return pixels.map((value, i) => (i % 4 === 3 ? 255 : Math.round((value * pixels[i - (i % 4) + 3]) / 255)));
}

/** Read a PNG or TGA someone picked. */
export async function readPicture(file: Uint8Array, name: string): Promise<Pixels> {
  if (isPng(file)) return readPng(file);
  if (!/\.tga$/i.test(name)) throw new Error("It is not a PNG or a TGA.");
  const { width, height, rgba } = await tgaPreview(file, name.replace(/\.tga$/i, ""));
  return { width, height, pixels: new Uint8Array(rgba) };
}

/** A name for a picture, from what its file is called. */
export const nameFromFile = (file: string): string => file.replace(/\.\w+$/, "").toLowerCase().replace(/\W+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16).replace(/_+$/, "") || "fx_picture";

/** Why a picture can't be called something, if it can't. One of the project's own may be replaced. */
export function pictureNameProblem(name: string, gameHas: ReadonlySet<string>): string | undefined {
  if (!/^\w{1,16}$/.test(name)) return "Use letters, digits and underscores, 16 at the most.";
  return gameHas.has(name.toLowerCase()) ? "The game has a picture called that, and this would replace it everywhere." : undefined;
}

export function freePictureName(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let i = 2; ; i++) {
    const end = `_${i}`;
    const name = wanted.slice(0, 16 - end.length) + end;
    if (!taken.has(name)) return name;
  }
}

/** Put a picture into the project, over its own of that name if there is one. Returns what was written, and where. */
export async function savePicture(name: string, look: PictureLook, picture: Pixels): Promise<{ path: string; file: Uint8Array }> {
  const stem = name.toLowerCase();
  // The games would show one of these instead.
  for (const ext of ["tpc", "dds"]) if (await ProjectFileSystem.locate(`${stem}.${ext}`)) throw new Error(`The project has a ${stem}.${ext}, which would be shown instead. Pick another name.`);
  const { width, height, pixels } = picture;
  const [tga, txi] = await Promise.all(["tga", "txi"].map((ext) => ProjectFileSystem.locate(`${stem}.${ext}`)));
  await write(txi ?? `${GAME_OVERRIDE_DIR}/${stem}.txi`, new TextEncoder().encode(`${PICTURE_LOOKS[look].txi}\n`));
  const path = tga ?? `${GAME_OVERRIDE_DIR}/${stem}.tga`;
  const file = toTga(look === "glows" ? overBlack(pixels) : pixels, width, height);
  await write(path, file);
  return { path, file };
}

type Emitter = KotOR.OdysseyModelNodeEmitter;

export const sheetOf = ({ gridX, gridY }: Emitter): Sheet => ({ columns: gridX || 1, rows: gridY || 1 });

/** Say how many frames an emitter's picture has. Each particle gets any one of them, unless it was told which already. */
export function setSheet(emitter: Emitter, { columns, rows }: Sheet): void {
  const was = sheetOf(emitter);
  if (was.columns === columns && was.rows === rows) return;
  emitter.gridX = columns;
  emitter.gridY = rows;
  const frames = columns * rows;
  setRestValue(emitter, Values.FrameStart, [0]);
  setRestValue(emitter, Values.FrameEnd, [frames - 1]);
  if (frames === 1) setRestValue(emitter, Values.FPS, [0]);
  if (frames === 1 || was.columns * was.rows === 1) KotOR.setEmitterFlag(emitter, Flags.RANDOM, frames > 1);
}

/** Draw an emitter's particles with a picture, and with as many of its frames and in the way that suits it. */
export function usePictureIn(emitter: Emitter, { name, look, columns, rows }: PictureUse): void {
  emitter.textureResRef = name.toLowerCase();
  if (look) emitter.blendMode = PICTURE_LOOKS[look].blendMode;
  if (columns && rows) setSheet(emitter, { columns, rows });
}

const lookOf = ({ blendMode }: Emitter): PictureLook | undefined => (Object.keys(PICTURE_LOOKS) as PictureLook[]).find((look) => PICTURE_LOOKS[look].blendMode.toLowerCase() === blendMode?.toLowerCase());

/** What the games' effects draw with, and how. */
export interface EffectPicture extends PictureUse { usedBy: string[] }

/** Every picture the emitters and shapes of these models draw with, by name. */
export function picturesIn(models: Iterable<{ name: string; model: KotOR.OdysseyModel }>, found = new Map<string, EffectPicture>()): Map<string, EffectPicture> {
  const add = (name: string | undefined, model: string, use?: Sheet & Pick<PictureUse, "look">): void => {
    const key = name?.toLowerCase() ?? "";
    if (!key || key === "null") return;
    const known = found.get(key);
    if (!known) found.set(key, { name: key, usedBy: [model], ...use });
    else {
      if (!known.usedBy.includes(model)) known.usedBy.push(model);
      if (!known.columns) Object.assign(known, use);
    }
  };
  for (const { name, model } of models) {
    for (const texture of KotOR.modelTextures(model).textures) add(texture, name);
    for (const node of model.nodes.values()) {
      const { textureResRef } = node as Partial<Emitter>;
      if (textureResRef) add(textureResRef, name, { ...sheetOf(node as Emitter), look: lookOf(node as Emitter) });
    }
  }
  return found;
}
