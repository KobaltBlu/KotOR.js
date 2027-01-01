import beam from "@assets/forge/effects/eclipse/fx_eclbeam.png";
import corona from "@assets/forge/effects/eclipse/fx_eclcorona.png";
import disc from "@assets/forge/effects/eclipse/fx_ecldisc.png";
import flare from "@assets/forge/effects/eclipse/fx_eclflare.png";
import mote from "@assets/forge/effects/eclipse/fx_eclmote.png";
import ring from "@assets/forge/effects/eclipse/fx_eclring.png";
import sigil from "@assets/forge/effects/eclipse/fx_eclsigil.png";
import eclipse from "@assets/forge/effects/eclipse/v_eclipse.mdl.ascii";
import crack from "@assets/forge/effects/pictures/fx_frgcrack.png";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import * as KotOR from "@apps/forge/KotOR";
import { write } from "@apps/forge/combat-sim/ProjectTables";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { readPng } from "@apps/forge/image/pngIo";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { emptyEffect } from "@apps/forge/spell-designer/parts";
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

/** Every picture that comes with Forge. */
export const FORGE_PICTURES = [...ECLIPSE.pictures, { name: "fx_frgcrack", url: crack, txi: GLOWS }];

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
  await write(`${GAME_OVERRIDE_DIR}/${name}.tga`, toTga(pixels, width, height));
}

/** Put a copy of Eclipse into the project, and those of its pictures that the project does not have. Returns where the model is. */
export async function startFromEclipse(taken: readonly string[]): Promise<string> {
  for (const { name } of ECLIPSE.pictures) await putPicture(name);
  const model = KotOR.parseOdysseyModelAscii(ECLIPSE.model);
  const name = freeEffectName(ECLIPSE.name, taken);
  if (name !== ECLIPSE.name) KotOR.renameModel(model, name);
  return writeModel(model, name);
}
