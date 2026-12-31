import * as KotOR from "@apps/forge/KotOR";
import { burstsOf, keysIn, kindOf, partsOf, readValue } from "@apps/forge/spell-designer/parts";

/** Something about an effect that will not be in the game as it was meant. */
export interface EffectProblem {
  /** The part it is about. Without one it is the effect as a whole. */
  part?: string;
  says: string;
}

/** Where a picture is, or its size when that is one the games can't use. */
export interface PictureFacts {
  isMissing?: boolean;
  /** Only the player's own Override folder has it. */
  isLoose?: boolean;
  badSize?: { width: number; height: number };
}

type Model = KotOR.OdysseyModel;
type Node = KotOR.OdysseyModelNode;
const { OdysseyModelControllerType: Values } = KotOR;
const LONGEST_NAME = 16;

const isTooLong = (name: string): boolean => name.length > LONGEST_NAME;

/** Whether some value is ever more than nothing, at rest or in an animation. One the model does not have counts as `otherwise`. */
function isEver(model: Model, node: Node, types: readonly number[], otherwise: boolean): boolean {
  return types.some((type) => {
    const keyed = model.animations.map((animation) => keysIn(animation, node, type));
    if (keyed.some((keys) => keys.some(({ values }) => values[0] > 0))) return true;
    // An animation without keys leaves it as it rests.
    if (keyed.length && keyed.every((keys) => keys.length)) return false;
    const rest = readValue(model, node, type).rest;
    return rest ? rest[0] > 0 : otherwise;
  });
}

/** The model that an emitter throws in place of particles. */
export function chunkOf(node: Node): string {
  const name = (node as KotOR.OdysseyModelNodeEmitter).chunkResRef?.trim().toLowerCase() ?? "";
  return name === "null" ? "" : name;
}

/** Why a part never shows, if it does not. */
function whyUnseen(model: Model, node: Node): string | undefined {
  const kind = kindOf(node);
  if (kind === "point" || kind === "end" || kind === "other") return undefined;
  if (kind === "shape") return isEver(model, node, [Values.Alpha], true) ? undefined : "never shows. Its opacity is 0 all the time.";
  if (kind === "light") return isEver(model, node, [Values.Multiplier], true) && isEver(model, node, [Values.Radius], true) ? undefined : "never shines. Its strength or its reach is 0 all the time.";
  // Models that it throws have a size and look of their own.
  if (!chunkOf(node)) {
    if (!isEver(model, node, [Values.SizeStart, Values.SizeMid, Values.SizeEnd], false)) return "never shows. Its size is 0 all the time.";
    if (!isEver(model, node, [Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd], true)) return "never shows. Its opacity is 0 all the time.";
  }
  if (kind === "lightning") return undefined;
  if (!isEver(model, node, [Values.BirthRate], false)) return "never shows. No particles come from it.";
  if (kind === "burst" && !burstsOf(model).length && !isEver(model, node, [Values.Detonate], false)) return "never goes off. Give the effect a moment for its bursts.";
  return undefined;
}

/** What to look at before an effect goes into the game. `pictureOf` knows where a picture is. */
export function checkEffect(model: Model, name: string, pictureOf: (name: string) => PictureFacts): EffectProblem[] {
  const problems: EffectProblem[] = [];
  const parts = partsOf(model);
  if (isTooLong(name)) problems.push({ says: `The name ${name} is too long for the games, which take ${LONGEST_NAME} letters. Save it under a shorter one.` });
  if (!parts.length) problems.push({ says: "It has no parts, so there is nothing to see." });

  const drawn = new Map<string, string>();
  for (const { node } of parts) {
    const { textureResRef, textureMap1 } = node as Partial<KotOR.OdysseyModelNodeEmitter & KotOR.OdysseyModelNodeMesh>;
    const isEmitter = (node.nodeType & KotOR.OdysseyModelNodeType.Emitter) !== 0;
    const picture = (isEmitter ? textureResRef : textureMap1)?.trim().toLowerCase();
    if (picture && picture !== "null" && !drawn.has(picture)) drawn.set(picture, node.name);
    const unseen = whyUnseen(model, node);
    if (unseen) problems.push({ part: node.name, says: `${node.name} ${unseen}` });
    // Read here as no model. The first game looks for one called that, and shows nothing.
    if (isEmitter && (node as KotOR.OdysseyModelNodeEmitter).chunkResRef?.trim().toLowerCase() === "null") {
      problems.push({ part: node.name, says: `${node.name} shows here but not in the original games. Its chunk model is called "null", and should be empty.` });
    }
  }
  for (const [picture, part] of drawn) {
    if (isTooLong(picture)) {
      problems.push({ part, says: `The picture name ${picture} is too long for the games, which take ${LONGEST_NAME} letters.` });
      continue;
    }
    const { isMissing, isLoose, badSize } = pictureOf(picture);
    if (isMissing) problems.push({ part, says: `The picture ${picture} is in neither the project nor the game.` });
    else if (isLoose) problems.push({ part, says: `The picture ${picture} is only in your own Override folder, so it is not exported. Others need it too.` });
    else if (badSize) problems.push({ part, says: `The picture ${picture} is ${badSize.width} by ${badSize.height}. The original games need sides like 128 or 256.` });
  }
  return problems;
}
