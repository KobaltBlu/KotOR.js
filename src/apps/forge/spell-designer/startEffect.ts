import beam from "@assets/forge/effects/eclipse/fx_eclbeam.png";
import corona from "@assets/forge/effects/eclipse/fx_eclcorona.png";
import disc from "@assets/forge/effects/eclipse/fx_ecldisc.png";
import flare from "@assets/forge/effects/eclipse/fx_eclflare.png";
import mote from "@assets/forge/effects/eclipse/fx_eclmote.png";
import ring from "@assets/forge/effects/eclipse/fx_eclring.png";
import sigil from "@assets/forge/effects/eclipse/fx_eclsigil.png";
import eclipse from "@assets/forge/effects/eclipse/v_eclipse.mdl.ascii";
import crack from "@assets/forge/effects/pictures/fx_frgcrack.png";
import ghost from "@assets/forge/effects/pictures/fx_frgghost.png";
import ribbon from "@assets/forge/effects/pictures/fx_frgribbon.png";
import rune from "@assets/forge/effects/pictures/fx_frgrune.png";
import stalk from "@assets/forge/effects/pictures/fx_frgstalk.png";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { fingerprint } from "@apps/forge/helpers/fingerprint";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { readPng } from "@apps/forge/image/pngIo";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { FIRST_RECIPE, type PictureRecipe } from "@apps/forge/spell-designer/drawPicture";
import { emptyEffect } from "@apps/forge/spell-designer/parts";
import { writeShape, SHAPE_EXT } from "@apps/forge/spell-designer/shapes";
import { toTga } from "@apps/forge/spell-designer/toTga";

const GLOWS = "blending additive";

/** An effect that comes with Forge. Its pictures are kept as PNG, which is a fifth of the size. */
export const ECLIPSE = {
  name: "v_eclipse",
  model: eclipse,
  pictures: [
    { name: "fx_eclbeam", url: beam, txi: GLOWS }, { name: "fx_eclcorona", url: corona, txi: GLOWS }, { name: "fx_ecldisc", url: disc, txi: "decal 0" },
    { name: "fx_eclflare", url: flare, txi: GLOWS }, { name: "fx_eclmote", url: mote, txi: GLOWS }, { name: "fx_eclring", url: ring, txi: GLOWS },
    { name: "fx_eclsigil", url: sigil, txi: GLOWS },
  ],
};

/** How those that Forge drew itself were drawn. In a project they can be opened and changed like one's own. */
export const DRAWN: Record<string, PictureRecipe> = {
  fx_frgrune: { ...FIRST_RECIPE, shape: "runes", size: 512, points: 18, thick: 0.3, soft: 0.5, uneven: 0.35, colors: [[0.35, 0.12, 0], [1, 0.62, 0.2], [1, 0.95, 0.75]] },
  fx_frgribbon: { ...FIRST_RECIPE, shape: "ribbon", size: 128, thick: 0.3, soft: 0.5, uneven: 0.5, colors: [[0, 0.15, 0.4], [0.35, 0.7, 1], [0.9, 0.97, 1]] },
  fx_frgghost: { ...FIRST_RECIPE, shape: "ghost", size: 256, soft: 0.5, uneven: 0.5, across: 2, colors: [[0.2, 0.3, 0.35], [0.6, 0.8, 0.85], [0.95, 1, 1]] },
  fx_frgstalk: { ...FIRST_RECIPE, shape: "streak", size: 128, thick: 0.5, soft: 0.8, uneven: 0.4, colors: [[0, 0.15, 0.4], [0.35, 0.7, 1], [0.9, 0.97, 1]] },
};

/** Every picture that comes with Forge. */
export const FORGE_PICTURES = [
  ...ECLIPSE.pictures, { name: "fx_frgcrack", url: crack, txi: GLOWS }, { name: "fx_frgghost", url: ghost, txi: GLOWS }, { name: "fx_frgribbon", url: ribbon, txi: GLOWS },
  { name: "fx_frgrune", url: rune, txi: GLOWS }, { name: "fx_frgstalk", url: stalk, txi: GLOWS },
];

const LONGEST_NAME = 16;
export const loadedEngine = (): OdysseyModelEngine => (KotOR.GameState.GameKey === KotOR.GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1);

/** Why an effect can't be called something, if it can't. */
export function effectNameProblem(name: string, taken: readonly string[]): string | undefined {
  if (!/^\w{1,16}$/.test(name)) return `Use letters, digits and underscores, ${LONGEST_NAME} at the most.`;
  if (!/^[a-z]/i.test(name)) return "Begin with a letter.";
  return taken.some((each) => each.toLowerCase() === name.toLowerCase()) ? `There is a ${name.toLowerCase()} already.` : undefined;
}

export function freeEffectName(wanted: string, taken: readonly string[]): string {
  if (!effectNameProblem(wanted, taken)) return wanted;
  for (let i = 2; ; i++) {
    const end = `_${i}`;
    const name = wanted.slice(0, LONGEST_NAME - end.length) + end;
    if (!effectNameProblem(name, taken)) return name;
  }
}

export async function writeModel(model: KotOR.OdysseyModel, name: string): Promise<string> {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: loadedEngine() });
  const path = `${GAME_OVERRIDE_DIR}/${name}.mdl`;
  // Last, since a model is only found once it is there.
  await write(`${GAME_OVERRIDE_DIR}/${name}.mdx`, mdx);
  await write(path, mdl);
  return path;
}

/** Put an effect with nothing in it into the project. Returns where. */
export function startEmpty(name: string): Promise<string> {
  const stem = name.toLowerCase();
  return writeModel(emptyEffect(stem, loadedEngine()), stem);
}

/** Put a picture that comes with Forge into the project, unless it has one by that name: that may have been changed on purpose. */
export async function putPicture(name: string): Promise<void> {
  const picture = FORGE_PICTURES.find((each) => each.name === name);
  if (!picture) throw new Error(`Forge has no picture ${name}.`);
  const there = await Promise.all(["tga", "tpc", "dds"].map((ext) => ProjectFileSystem.locate(`${name}.${ext}`)));
  if (there.some(Boolean)) return;
  const answer = await fetch(picture.url);
  if (!answer.ok) throw new Error(`The picture ${name} could not be read.`);
  const { width, height, pixels } = readPng(new Uint8Array(await answer.arrayBuffer()));
  if (!(await ProjectFileSystem.locate(`${name}.txi`))) await write(`${GAME_OVERRIDE_DIR}/${name}.txi`, new TextEncoder().encode(`${picture.txi}\n`));
  const file = toTga(pixels, width, height);
  await write(`${GAME_OVERRIDE_DIR}/${name}.tga`, file);
  const recipe = DRAWN[name];
  if (recipe && !(await ProjectFileSystem.locate(`${name}.${SHAPE_EXT}`))) {
    await write(`${GAME_OVERRIDE_DIR}/${name}.${SHAPE_EXT}`, new TextEncoder().encode(writeShape({ recipe, look: "glows", drawn: fingerprint(file) })));
  }
}

/** Put a copy of Eclipse into the project, and those of its pictures that the project does not have. Returns where the model is. */
export async function startFromEclipse(taken: readonly string[]): Promise<string> {
  for (const { name } of ECLIPSE.pictures) await putPicture(name);
  const model = KotOR.parseOdysseyModelAscii(ECLIPSE.model);
  const name = freeEffectName(ECLIPSE.name, taken);
  if (name !== ECLIPSE.name) KotOR.renameModel(model, name);
  return writeModel(model, name);
}
