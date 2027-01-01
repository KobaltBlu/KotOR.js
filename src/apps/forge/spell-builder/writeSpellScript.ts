import { float, layerCall, needsTarget, type NumberNames } from "@apps/forge/spell-builder/effectLine";
import { DEEDS, isHold, isHostile, ownNameOf, type SavingThrow, type Spell, type SpellLayer } from "@apps/forge/spell-builder/spell";

const CHECK = "// Spell Builder check: ";
const SAVES: Record<SavingThrow, { command: string; name: string }> = {
  fortitude: { command: "FortitudeSave", name: "nFortitudeSave" },
  reflex: { command: "ReflexSave", name: "nReflexSave" },
  will: { command: "WillSave", name: "nWillSave" },
};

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

/** The numbers at the top of a script, each under a name no other one has. */
class Numbers {
  readonly lines: string[] = [];
  readonly #taken = new Set<string>();
  readonly #effects = new Map<string, string>();

  constructor(private readonly prefix: string){}

  /** A name for the number of an effect of the user's own, the same each time. */
  effect(number: string, called: string): string {
    let name = this.#effects.get(number);
    if (name) return name;
    name = called;
    for (let i = 2; this.#taken.has(name); i++) name = `${called}_${i}`;
    this.#taken.add(name);
    this.#effects.set(number, name);
    this.lines.push(`int ${name} = ${number};  // In the project's visualeffects.2da\n`);
    return name;
  }

  add(type: "int" | "float", short: string, value: number, about?: string): string {
    let name = `${this.prefix}_${short}`;
    for (let i = 2; this.#taken.has(name); i++) name = `${this.prefix}_${short}_${i}`;
    this.#taken.add(name);
    this.lines.push(`${type} ${name} = ${type === "float" ? float(value) : value};${about ? `  // ${about}` : ""}\n`);
    return name;
  }
}

/** A layer with what the script calls its numbers. */
interface Named {
  layer: SpellLayer;
  names: NumberNames & { times?: string; every?: string };
}

/** What a layer's numbers are called: an effect's own name, less the part that says what kind it is. */
function nameNumbers(from: SpellLayer, numbers: Numbers): Named {
  const layer = from.called ? { ...from, what: numbers.effect(from.what, from.called) } : from;
  const { kind, what, seconds, amount, repeats } = layer;
  const short = kind === "damage" || kind === "heal" || isHold(kind) ? kind.toUpperCase()
    : kind === "code" ? wordsOf(what.replace(/([a-z\d])([A-Z])/g, "$1 $2")).join("_").toUpperCase()
      : layer.called ? what.replace(/^VFX_/, "")
        : /^\d/.test(what) ? `EFFECT_${what}`
        : what.replace(/^VFX_(?:[A-Z]{3,4}_)?|^ANIMATION_(?:LOOPING|FIREFORGET)_/, "").replace(/\W/g, "_").toUpperCase();
  return {
    layer,
    names: {
      ...(amount === undefined ? {} : { amount: numbers.add("int", short, amount) }),
      ...(seconds === undefined ? {} : { seconds: numbers.add("float", short, seconds, "Seconds") }),
      ...(repeats ? { times: numbers.add("int", `${short}_TIMES`, repeats.times), every: numbers.add("float", `${short}_EVERY`, repeats.every, "Seconds") } : {}),
    },
  };
}

/** At one moment, an animation comes first: it clears what else its creature was about to do, a sound among it. */
const inOrder = (a: SpellLayer, b: SpellLayer): number => a.at - b.at || Number(b.kind === "animation") - Number(a.kind === "animation");

const indented = (lines: readonly string[]): string => lines.map((line) => (line ? `    ${line}\n` : "\n")).join("");
const COUNT = "int nTime;";

/** `call` when its time has come, and again if it repeats. `later` is a wait the script works out by itself. */
function timed(call: string, { layer: { at }, names }: Named, later?: string): string[] {
  const waits = [later, at > 0 || (!later && !names.times) ? float(at) : undefined, names.times && `IntToFloat(nTime) * ${names.every}`].filter(Boolean);
  if (names.times) return [`for (nTime = 0; nTime < ${names.times}; nTime++)`, `    DelayCommand(${waits.join(" + ")}, ${call});`];
  return [later || at > 0 ? `DelayCommand(${waits.join(" + ")}, ${call});` : `${call};`];
}

/** Everything that happens to one of those it is meant for. What they can resist and save against is settled at once, as the game's own powers do. */
function happensTo(all: readonly Named[], later?: string): string[] {
  const calm = all.filter(({ layer }) => !isHostile(layer));
  const hostile = all.filter(({ layer }) => isHostile(layer));
  const lines = all.some(({ names }) => names.times) ? [COUNT] : [];
  const call = (each: Named, names = each.names) => layerCall({ ...each.layer, on: "target" }, names);
  for (const each of calm) lines.push(...timed(call(each), each, later));
  if (!hostile.length) return lines;

  if (lines.length) lines.push("");
  lines.push(
    "SignalEvent(oTarget, EventSpellCastAt(OBJECT_SELF, GetSpellId()));",
    // It is less than nothing for what can't be resisted.
    "if (ResistForce(OBJECT_SELF, oTarget) > 0)",
    "{",
    "    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectForceResisted(OBJECT_SELF), oTarget);",
    "    return;",
    "}",
  );
  const saves = [...new Set(hostile.flatMap(({ layer }): SavingThrow[] => (layer.save ? [layer.save] : [])))];
  for (const save of saves) lines.push(`int ${SAVES[save].name} = ${SAVES[save].command}(oTarget, GetSpellSaveDC());`);
  lines.push("");
  let halved = 0;
  for (const each of hostile) {
    const { kind, save, saveStops } = each.layer;
    if (save && kind === "damage" && !saveStops) {
      const amount = `nDamage${++halved > 1 ? halved : ""}`;
      lines.push(`int ${amount} = ${each.names.amount};`, `if (${SAVES[save].name}) ${amount} /= 2;`, ...timed(call(each, { ...each.names, amount }), each, later));
    } else if (save) {
      const own = timed(call(each), each, later);
      if (own.length === 1) lines.push(`if (!${SAVES[save].name}) ${own[0]}`);
      else lines.push(`if (!${SAVES[save].name})`, "{", ...own.map((line) => `    ${line}`), "}");
    } else lines.push(...timed(call(each), each, later));
  }
  return lines;
}

/** What the function that does the whole spell is called. "Cast" keeps it apart from the game's own commands. */
function castName(called: string, layers: readonly SpellLayer[]): string {
  let name = `Cast${called}`;
  while (layers.some(({ kind, what }) => kind === "code" && what === name)) name += "Power";
  return name;
}

/**
 * The spell as a script, readable enough to go on with by hand. All of it is in
 * one function that main() calls, so that it can be moved to another script.
 */
export function writeSpellScript(spell: Pick<Spell, "name" | "script" | "own" | "layers">): string {
  const { name } = spell;
  const layers = spell.layers.filter(({ muted }) => !muted).sort(inOrder);
  const called = namesFrom(name);
  const numbers = new Numbers(called.constant);
  const all = layers.map((layer) => nameNumbers(layer, numbers));
  const functions: string[] = [];
  const steps: string[] = [];

  // What needs nobody's leave.
  const calm = all.filter(({ layer }) => layer.on !== "near" && !isHostile(layer));
  const call = ({ layer, names }: Named) => layerCall(layer, names);
  const moments = new Map<number, Named[]>();
  for (const each of calm) if (!each.names.times) moments.set(each.layer.at, [...moments.get(each.layer.at) ?? [], each]);
  for (const [at, own] of moments) {
    if (at === 0) steps.push(...own.map((each) => `${call(each)};`));
    else if (own.length === 1) steps.push(...timed(call(own[0]), own[0]));
    else {
      const title = `${called.function}At${String(at).replace(".", "_")}`;
      const aimed = own.some(({ layer }) => needsTarget(layer));
      functions.push(`// ${float(at)} seconds in.\nvoid ${title}(${aimed ? "object oTarget" : ""})\n{\n${indented(own.map((each) => `${call(each)};`))}}\n`);
      steps.push(`DelayCommand(${float(at)}, ${title}(${aimed ? "oTarget" : ""}));`);
    }
  }
  const again = calm.filter(({ names }) => names.times);
  for (const each of again) steps.push(...timed(call(each), each));

  const onTarget = all.filter(({ layer }) => layer.on !== "near" && isHostile(layer));
  if (onTarget.length) {
    const title = `${called.function}Hits`;
    functions.push(`// What the target can resist.\nvoid ${title}(object oTarget)\n{\n${indented(happensTo(onTarget))}}\n`);
    steps.push(`${title}(oTarget);`);
  }

  const groups = new Map<string, Named[]>();
  for (const each of all) {
    const { near } = each.layer;
    if (!near) continue;
    const key = [near.around, near.within, near.who, near.speed ?? 0, !!near.spares].join();
    groups.set(key, [...groups.get(key) ?? [], each]);
  }
  [...groups.values()].forEach((own, i) => {
    const { around, within, who, speed, spares } = own[0].layer.near!;
    const nth = i ? String(i + 1) : "";
    const [each, spread] = [`${called.function}Near${nth}`, `${called.function}Spreads${nth}`];
    const reach = numbers.add("float", "REACH", within, "Meters");
    const pace = speed ? numbers.add("float", "SPEED", speed, "Meters a second") : undefined;
    const one = { enemies: "enemy", friends: "friend", everyone: "person" }[who];
    const isMeant = [
      spares && "oNear != oMiddle", { enemies: "GetIsEnemy(oNear)", friends: "GetIsFriend(oNear)", everyone: undefined }[who], "!GetIsDead(oNear)",
    ].filter(Boolean).join(" && ");
    functions.push(`// What happens to each ${one} near.\nvoid ${each}(object oTarget${pace ? ", float fLater" : ""})\n{\n${indented(happensTo(own, pace && "fLater"))}}\n`);
    functions.push(`// Finds every living ${one} near someone${pace ? ". It gets to the nearest first" : ""}.
void ${spread}(object oMiddle)
{
    location lMiddle = GetLocation(oMiddle);
    object oNear = GetFirstObjectInShape(SHAPE_SPHERE, ${reach}, lMiddle);
    while (GetIsObjectValid(oNear))
    {
        if (${isMeant})
            ${each}(oNear${pace ? `, GetDistanceBetween(oMiddle, oNear) / ${pace}` : ""});
        oNear = GetNextObjectInShape(SHAPE_SPHERE, ${reach}, lMiddle);
    }
}
`);
    steps.push(`${spread}(${around === "caster" ? "OBJECT_SELF" : "oTarget"});`);
  });

  const parts = [`// ${name.replace(/\s+/g, " ").trim() || "Spell"}\n// Made in the Spell Builder, which writes this file again on each export.\n`];
  if (layers.some(({ kind }) => kind === "code")) parts.push(`// ${DEEDS.code}.\n#include "${ownNameOf(spell)}"\n`);
  if (numbers.lines.length) parts.push(numbers.lines.join(""));
  parts.push(...functions);
  const aimed = layers.some((layer) => (layer.near ? layer.near.around === "target" : needsTarget(layer)));
  const cast = castName(called.function, layers);
  parts.push(`// The whole spell. Whoever runs it (OBJECT_SELF) is the caster.\nvoid ${cast}(${aimed ? "object oTarget" : ""})\n{\n${indented(again.length ? [COUNT, "", ...steps] : steps)}}\n`);
  parts.push(`void main()\n{\n    ${cast}(${aimed ? "GetSpellTargetObject()" : ""});\n}\n`);
  return parts.join("\n");
}

/** What one's own code begins as. The builder makes the file once, and never changes it. */
export function writeOwnScript({ name, layers }: Pick<Spell, "name" | "layers">): string {
  const functions = [...new Set(layers.filter(({ kind }) => kind === "code").map(({ what }) => what))];
  return [
    `// Your own code for ${name.replace(/\s+/g, " ").trim() || "the spell"}. The Spell Builder made this file, and never changes it.\n`,
    ...functions.map(writeOwnFunction),
  ].join("\n");
}

const writeOwnFunction = (name: string): string =>
  `// Run by the caster (OBJECT_SELF), for whoever its layer is on.\nvoid ${name}(object oTarget)\n{\n}\n`;

/** The functions a spell calls that its own script does not have. */
export function missingFunctions({ layers }: Pick<Spell, "layers">, source: string): string[] {
  const names = new Set(layers.filter(({ kind, muted }) => kind === "code" && !muted).map(({ what }) => what));
  // One that is commented out is not there.
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  return [...names].filter((name) => !new RegExp(`\\bvoid\\s+${name}\\s*\\(\\s*object\\b`).test(code));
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
