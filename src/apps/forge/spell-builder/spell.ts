import type { EffectPlace } from "@apps/forge/spell-builder/effectLine";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";

export type LayerKind = "effect" | "beam" | "sound" | "animation";
export type BeamOrigin = "hand" | "chest" | "head";

/** One thing that happens in a spell. */
export interface SpellLayer {
  /** Only for as long as it is open. */
  id: number;
  kind: LayerKind;
  /** A constant's name, or a number for an effect that has none. For a sound, the file's name. */
  what: string;
  on: EffectPlace;
  /** Seconds from the start of the spell. */
  at: number;
  /** How long it lasts, when the script decides that. */
  seconds?: number;
  /** Where on the caster a beam begins. */
  from?: BeamOrigin;
  /** Left out of the script. */
  muted?: boolean;
}

export type NewLayer = Omit<SpellLayer, "id">;

export interface Spell {
  game: "k1" | "k2";
  name: string;
  /** What its script is called. Follows the name until it is given. */
  script?: string;
  layers: SpellLayer[];
}

/** What can be put into a spell. */
export type SpellPick = { effect: StageEffect } | { sound: string } | { animation: string };

/** Seconds. The stage plays no longer than 30. */
export const LATEST = 20;
export const LONGEST = 20;
export const SHORTEST = 0.1;

const KINDS: readonly LayerKind[] = ["effect", "beam", "sound", "animation"];
const PLACES: readonly EffectPlace[] = ["target", "caster", "ground"];
const ORIGINS: readonly BeamOrigin[] = ["hand", "chest", "head"];
/** The longest name a file can have in the game. */
const LONGEST_NAME = 16;

let lastId = 0;
export const newLayerId = (): number => ++lastId;

export const newSpell = (game: Spell["game"]): Spell => ({ game, name: "New Spell", layers: [] });

const between = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
/** A hundredth is as fine as a script needs. */
export const tidyTime = (seconds: number): number => Number(between(seconds, 0, LATEST).toFixed(2));
export const tidyLength = (seconds: number): number => Number(between(seconds, SHORTEST, LONGEST).toFixed(2));

/** Whether an animation goes on until it is told to stop. */
export const isLooping = (animation: string): boolean => animation.startsWith("ANIMATION_LOOPING_");

/** What the script calls a file: lower case, and no longer than the game allows. */
export function scriptNameOf({ name, script }: Pick<Spell, "name" | "script">): string {
  if (script !== undefined) return script;
  return name.toLowerCase().replace(/\W+/g, "_").replace(/^_+/, "").slice(0, LONGEST_NAME).replace(/_+$/, "") || "spell";
}

export function scriptNameProblem(name: string): string | undefined {
  if (/^[a-z0-9_]{1,16}$/i.test(name)) return undefined;
  return "A script's name has 1 to 16 letters, digits and underscores.";
}

/** The layer that a pick becomes. */
export function layerFrom(pick: SpellPick, { on, at, seconds }: { on: EffectPlace; at: number; seconds: number }): NewLayer {
  const time = tidyTime(at);
  if ("sound" in pick) return { kind: "sound", what: pick.sound, on: on === "ground" ? "target" : on, at: time };
  if ("animation" in pick) {
    return {
      kind: "animation", what: pick.animation, on: on === "ground" ? "caster" : on, at: time,
      ...(isLooping(pick.animation) ? { seconds: tidyLength(seconds) } : {}),
    };
  }
  const { effect } = pick;
  const what = effect.constant ?? String(effect.id);
  if (effect.kind === "beam") return { kind: "beam", what, on: "target", at: time, seconds: tidyLength(seconds), from: "hand" };
  return { kind: "effect", what, on, at: time, ...(effect.kind === "lasting" ? { seconds: tidyLength(seconds) } : {}) };
}

/** Someone shows a lasting effect only once at a time. These are on someone who has the same one already. */
export function shownTwice(layers: readonly SpellLayer[]): Set<number> {
  const twice = new Set<number>();
  const lasting = layers.filter(({ kind, seconds, muted, on }) => kind === "effect" && seconds !== undefined && !muted && on !== "ground")
    .sort((a, b) => a.at - b.at);
  lasting.forEach((layer, i) => {
    const has = lasting.slice(0, i).some((other) => other.what === layer.what && other.on === layer.on && other.at + other.seconds! > layer.at);
    if (has) twice.add(layer.id);
  });
  return twice;
}

/** When the last of it is over, as far as the script knows. */
export const endOf = (layers: readonly SpellLayer[]): number => Math.max(0, ...layers.map(({ at, seconds }) => at + (seconds ?? 0)));

/** The spell as its file has it. */
export function writeSpell({ game, name, script, layers }: Spell): string {
  const file = {
    game, name, ...(script === undefined ? {} : { script }),
    layers: layers.map(({ kind, what, on, at, seconds, from, muted }) => ({
      [kind]: what, on, ...(from ? { from } : {}), at, ...(seconds === undefined ? {} : { seconds }), ...(muted ? { muted } : {}),
    })),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Reads a spell's file. Throws what is wrong with it: opened without a part of it, the next save would lose that part. */
export function readSpell(text: string): Spell {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new Error(`It is not JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!file || typeof file !== "object" || !Array.isArray(file.layers)) throw new Error("It has no layers, so it is not a spell.");
  if (file.game !== "k1" && file.game !== "k2") throw new Error('Its "game" has to be "k1" or "k2".');
  if (typeof file.name !== "string") throw new Error("It has no name.");
  const { game, name, script, layers } = file;
  if (script !== undefined && typeof script !== "string") throw new Error('Its "script" has to be a name.');
  return { game, name, script: script as string | undefined, layers: layers.map(readLayer) };
}

function readLayer(entry: Record<string, unknown> | null, index: number): SpellLayer {
  const wrong = (why: string): never => { throw new Error(`Layer ${index + 1} ${why}`); };
  if (!entry || typeof entry !== "object") return wrong("is not a layer.");
  const kind = KINDS.find((each) => each in entry) ?? wrong(`has none of ${KINDS.join(", ")}.`);
  const what = String(entry[kind]);
  if (!(kind === "sound" ? /^[\w-]{1,16}$/ : /^\w+$/).test(what)) wrong(`has "${what}", which can't be the name of ${kind === "sound" ? "a sound" : "a constant"}.`);
  const on = PLACES.find((each) => each === entry.on) ?? wrong(`has to be "on" one of ${PLACES.join(", ")}.`);
  if (on === "ground" && kind !== "effect") wrong(`can't be on the ground: that is for effects.`);
  if (kind === "beam" && on !== "target") wrong("is a beam, which goes to the target.");
  const { at, seconds, from } = entry;
  if (typeof at !== "number" || at < 0 || at > LATEST) wrong(`has to be "at" 0 to ${LATEST} seconds.`);
  if (seconds !== undefined && (typeof seconds !== "number" || seconds < SHORTEST || seconds > LONGEST)) wrong(`has to last ${SHORTEST} to ${LONGEST} seconds.`);
  if (kind === "beam" && seconds === undefined) wrong('is a beam, which needs its "seconds".');
  const origin = kind !== "beam" ? undefined : from === undefined ? "hand" : ORIGINS.find((each) => each === from) ?? wrong(`has to be "from" one of ${ORIGINS.join(", ")}.`);
  return {
    id: newLayerId(), kind, what, on, at: at as number,
    ...(seconds === undefined ? {} : { seconds: seconds as number }), ...(origin ? { from: origin } : {}), ...(entry.muted === true ? { muted: true } : {}),
  };
}
