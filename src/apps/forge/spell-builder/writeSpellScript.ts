import { float, layerCall, needsTarget } from "@apps/forge/spell-builder/effectLine";
import type { Spell, SpellLayer } from "@apps/forge/spell-builder/spell";

const CHECK = "// Spell Builder check: ";

/** Words of a name, for making other names of. */
const wordsOf = (name: string): string[] => name.normalize("NFD").replace(/[^\w\s-]/g, "").split(/[\s_-]+/).filter(Boolean);

function namesFrom(name: string): { constant: string; function: string } {
  const words = wordsOf(name);
  // A name can't begin with a digit.
  if (!words.length || /^\d/.test(words[0])) words.unshift("Spell");
  return {
    constant: words.map((word) => word.toUpperCase()).join("_"),
    function: words.map((word) => word[0].toUpperCase() + word.slice(1)).join(""),
  };
}

/** What a lasting layer's length is called: the effect's own name, less the part that says what kind it is. */
function lengthNames(prefix: string, layers: readonly SpellLayer[]): Map<number, string> {
  const names = new Map<number, string>();
  const taken = new Set<string>();
  for (const { id, what, seconds } of layers) {
    if (seconds === undefined) continue;
    const short = /^\d/.test(what) ? `EFFECT_${what}` : what.replace(/^VFX_(?:[A-Z]{3,4}_)?|^ANIMATION_LOOPING_/, "");
    let name = `${prefix}_${short}`;
    for (let i = 2; taken.has(name); i++) name = `${prefix}_${short}_${i}`;
    taken.add(name);
    names.set(id, name);
  }
  return names;
}

/** At one moment, an animation comes first: it clears what else its creature was about to do, a sound among it. */
const inOrder = (a: SpellLayer, b: SpellLayer): number => a.at - b.at || Number(b.kind === "animation") - Number(a.kind === "animation");

/** The spell as a script, readable enough to go on with by hand. */
export function writeSpellScript({ name, layers: all }: Pick<Spell, "name" | "layers">): string {
  const layers = all.filter(({ muted }) => !muted).sort(inOrder);
  const names = namesFrom(name);
  const lengths = lengthNames(names.constant, layers);
  const call = (layer: SpellLayer) => layerCall(layer, lengths.get(layer.id));

  const moments = new Map<number, SpellLayer[]>();
  for (const layer of layers) moments.set(layer.at, [...moments.get(layer.at) ?? [], layer]);

  const functions: string[] = [];
  const steps: string[] = [];
  for (const [at, own] of moments) {
    if (at === 0) steps.push(...own.map((layer) => `${call(layer)};`));
    else if (own.length === 1) steps.push(`DelayCommand(${float(at)}, ${call(own[0])});`);
    else {
      const title = `${names.function}At${String(at).replace(".", "_")}`;
      const aimed = own.some(needsTarget);
      functions.push(`// ${float(at)} seconds in.\nvoid ${title}(${aimed ? "object oTarget" : ""})\n{\n${own.map((layer) => `    ${call(layer)};\n`).join("")}}\n`);
      steps.push(`DelayCommand(${float(at)}, ${title}(${aimed ? "oTarget" : ""}));`);
    }
  }

  const parts = [`// ${name.replace(/\s+/g, " ").trim() || "Spell"}\n// Made in the Spell Builder, which writes this file again on each export.\n`];
  if (lengths.size) {
    parts.push(layers.filter(({ id }) => lengths.has(id)).map(({ id, seconds }) => `float ${lengths.get(id)} = ${float(seconds!)};  // Seconds\n`).join(""));
  }
  parts.push(...functions);
  const target = layers.some(needsTarget) ? "    object oTarget = GetSpellTargetObject();\n\n" : "";
  parts.push(`void main()\n{\n${target}${steps.map((step) => `    ${step}\n`).join("")}}\n`);
  return parts.join("\n");
}

/** Short, and another one for almost any other text. */
function checkOf(text: string): string {
  let hash = 0x811c9dc5;
  // Another program may write other line ends.
  for (const letter of text.replace(/\r/g, "").trimEnd()) hash = Math.imul(hash ^ letter.codePointAt(0)!, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/** The script with a last line by which a later export can tell whether it was changed by hand. */
export const signScript = (text: string): string => `${text}\n${CHECK}${checkOf(text)}\n`;

/** Whether a file is an export just as it was written. */
export function isAsExported(text: string): boolean {
  const at = text.lastIndexOf(CHECK);
  return at > 0 && text.slice(at + CHECK.length).trim() === checkOf(text.slice(0, at));
}
