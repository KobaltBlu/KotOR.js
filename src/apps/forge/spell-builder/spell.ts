import type { EffectPlace } from "@apps/forge/spell-builder/effectLine";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";

/** What keeps someone from acting for a while, and the effect that does it. */
export const HOLDS = {
  stun: { name: "Stun", effect: "EffectStunned" },
  knockdown: { name: "Knockdown", effect: "EffectKnockdown" },
  paralyze: { name: "Paralyze", effect: "EffectParalyze" },
  fear: { name: "Fear", effect: "EffectHorrified" },
  choke: { name: "Choke", effect: "EffectChoke" },
  whirlwind: { name: "Whirlwind", effect: "EffectWhirlWind" },
  push: { name: "Push", effect: "EffectForcePushed" },
  droidstun: { name: "Droid stun", effect: "EffectDroidStun" },
  crush: { name: "Crush", effect: "EffectCrush" },
};
export type HoldKind = keyof typeof HOLDS;
const HOLD_KINDS = Object.keys(HOLDS) as HoldKind[];

/** What a spell can do to someone besides showing something. */
export const DEEDS = {
  damage: "Damage", heal: "Heal",
  ...Object.fromEntries(HOLD_KINDS.map((kind) => [kind, HOLDS[kind].name])) as Record<HoldKind, string>,
  code: "Your own code",
};
export type DeedKind = keyof typeof DEEDS;
export type LayerKind = "effect" | "beam" | "sound" | "animation" | DeedKind;
export type BeamOrigin = "hand" | "chest" | "head";
export type SavingThrow = "will" | "fortitude" | "reflex";

/** Everyone a layer happens to when it is for more than one. */
export interface NearBy {
  around: "target" | "caster";
  /** Meters. */
  within: number;
  who: "enemies" | "friends" | "everyone";
  /** Meters a second at which it gets further from the middle. All at once without. */
  speed?: number;
  /** Not the one in the middle. */
  spares?: boolean;
}

/** Again and again. */
export interface Repeats {
  /** In all. */
  times: number;
  /** Seconds from one to the next. */
  every: number;
}

/** One thing that happens in a spell. */
export interface SpellLayer {
  /** Only for as long as it is open. */
  id: number;
  kind: LayerKind;
  /**
   * A constant's name, or a number for an effect that has none. For a sound, the file's name, and for
   * one's own code the function's. What needs no more than its kind has that here.
   */
  what: string;
  /** What the script calls an effect of the user's own, which has no constant. */
  called?: string;
  on: EffectPlace;
  /** Seconds from the start of the spell. */
  at: number;
  /** How long it lasts, when the script decides that. */
  seconds?: number;
  /** Vitality lost or given back. */
  amount?: number;
  /** Where on the caster a beam begins. */
  from?: BeamOrigin;
  /** For the ones near. */
  near?: NearBy;
  /** For the ground: under the caster. Under the target without. */
  under?: "caster";
  repeats?: Repeats;
  /** What whoever it happens to can roll to be spared. */
  save?: SavingThrow;
  /** Damage that a saving throw stops altogether. It halves it otherwise. */
  saveStops?: boolean;
  /** Left out of the script. */
  muted?: boolean;
}

export type NewLayer = Omit<SpellLayer, "id">;

export interface Spell {
  game: "k1" | "k2";
  name: string;
  /** What its script is called. Follows the name until it is given. */
  script?: string;
  /** The script with one's own code, once there is one. */
  own?: string;
  /** The label of the game's power it was begun from. It is cast like that one. */
  like?: string;
  layers: SpellLayer[];
}

/** What can be put into a spell. */
export type SpellPick = { effect: StageEffect } | { sound: string } | { animation: string } | { deed: DeedKind };

/** Seconds. The stage plays no longer than 30. */
export const LATEST = 20;
export const LONGEST = 20;
export const SHORTEST = 0.1;
export const STAGE_STOPS = 30;
export const MOST_TIMES = 50;
export const MOST_AMOUNT = 1000;
/** Meters, and meters a second. */
export const FURTHEST = 30;
export const FASTEST = 50;

const DEED_KINDS = Object.keys(DEEDS) as DeedKind[];
const KINDS: readonly LayerKind[] = ["effect", "beam", "sound", "animation", ...DEED_KINDS];
const PLACES: readonly EffectPlace[] = ["target", "caster", "ground", "near"];
const ORIGINS: readonly BeamOrigin[] = ["hand", "chest", "head"];
const SAVES: readonly SavingThrow[] = ["will", "fortitude", "reflex"];
/** These are known by their kind alone. */
const NAMELESS: readonly LayerKind[] = ["heal", ...HOLD_KINDS];
/** The longest name a file can have in the game. */
const LONGEST_NAME = 16;
const OWN = "_own";

let lastId = 0;
export const newLayerId = (): number => ++lastId;

export const newSpell = (game: Spell["game"]): Spell => ({ game, name: "New Spell", layers: [] });

const between = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
const tidy = (value: number, least: number, most: number): number => Number(between(value, least, most).toFixed(2));
/** A hundredth is as fine as a script needs. */
export const tidyTime = (seconds: number): number => tidy(seconds, 0, LATEST);
export const tidyLength = (seconds: number): number => tidy(seconds, SHORTEST, LONGEST);
export const tidyAmount = (amount: number): number => Math.round(between(amount, 1, MOST_AMOUNT));
export const tidyNear = ({ around, within, who, speed, spares }: NearBy): NearBy =>
  ({ around, within: tidy(within, 0.5, FURTHEST), who, ...(speed ? { speed: tidy(speed, 0.5, FASTEST) } : {}), ...(spares ? { spares } : {}) });
export const tidyRepeats = ({ times, every }: Repeats): Repeats | undefined =>
  (times < 2 ? undefined : { times: Math.round(Math.min(MOST_TIMES, times)), every: tidyLength(every) });

/** What a game has: KotOR has no Crush. */
export const deedsOf = (game: Spell["game"]): DeedKind[] => DEED_KINDS.filter((kind) => kind !== "crush" || game === "k2");
/** Whether the one in the middle is one of those it is for. */
export const isMiddleReached = ({ around, who }: NearBy): boolean => who === "everyone" || (around === "target") === (who === "enemies");
export const isHold = (kind: LayerKind): kind is HoldKind => kind in HOLDS;
export const isDeed = (kind: LayerKind): kind is DeedKind => kind in DEEDS;
/** Whether whoever a layer happens to can be given a saving throw against it. */
export const canBeSaved = ({ kind, on }: Pick<SpellLayer, "kind" | "on">): boolean =>
  (on === "target" || on === "near") && kind !== "sound" && kind !== "animation" && kind !== "heal";
/** Whether someone may have to resist it: the Force can fail to get through to them. */
export const isHostile = (layer: Pick<SpellLayer, "kind" | "on" | "save">): boolean =>
  canBeSaved(layer) && (!!layer.save || layer.kind === "damage" || isHold(layer.kind));

/** Whether an animation goes on until it is told to stop. */
export const isLooping = (animation: string): boolean => animation.startsWith("ANIMATION_LOOPING_");

/** What the script calls a file: lower case, and no longer than the game allows. */
export function scriptNameOf({ name, script }: Pick<Spell, "name" | "script">): string {
  if (script !== undefined) return script;
  return name.toLowerCase().replace(/\W+/g, "_").replace(/^_+/, "").slice(0, LONGEST_NAME).replace(/_+$/, "") || "spell";
}

/** The script that one's own code is in. */
export const ownNameOf = (spell: Pick<Spell, "name" | "script" | "own">): string =>
  spell.own ?? `${scriptNameOf(spell).slice(0, LONGEST_NAME - OWN.length).replace(/_+$/, "")}${OWN}`;

export function scriptNameProblem(name: string): string | undefined {
  if (/^[a-z0-9_]{1,16}$/i.test(name)) return undefined;
  return "A script's name has 1 to 16 letters, digits and underscores.";
}

export function functionNameProblem(name: string): string | undefined {
  if (/^[a-z_]\w*$/i.test(name) && !/^(?:main|StartingConditional|void|int|float|object|string|effect|vector|location|struct|if|else|while|for|do|return|switch|case|default|break|continue|const|event|talent|action|itemproperty)$/.test(name)) return undefined;
  return "A function's name has letters, digits and underscores, begins with a letter, and is not a word of the language.";
}

/** What it is called where there is little room. */
export function layerName({ kind, what, called, amount }: Pick<SpellLayer, "kind" | "what" | "called" | "amount">): string {
  if (kind === "damage") return `${amount} ${damageName(what).toLowerCase()} damage`.replace("universal ", "");
  if (kind === "heal") return `Heal ${amount}`;
  if (kind === "code") return `${what}()`;
  return isDeed(kind) ? DEEDS[kind] : called ?? what;
}

/** DAMAGE_TYPE_DARK_SIDE as people say it. */
export const damageName = (constant: string): string => {
  const words = constant.replace(/^DAMAGE_TYPE_/, "").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The layer with its numbers as a script can have them. */
export const tidyLayer = <T extends NewLayer>(layer: T): T => ({
  ...layer,
  at: tidyTime(layer.at),
  ...(layer.seconds === undefined ? {} : { seconds: tidyLength(layer.seconds) }),
  ...(layer.amount === undefined ? {} : { amount: tidyAmount(layer.amount) }),
  ...(layer.near ? { near: tidyNear(layer.near) } : {}),
  ...(layer.repeats ? { repeats: tidyRepeats(layer.repeats) } : {}),
});

/** The layer somewhere else, with what it needs there and without what it can't have. */
export function movedTo<T extends NewLayer>(layer: T, on: EffectPlace): T {
  const moved: T = { ...layer, on };
  if (on !== "near") delete moved.near;
  else moved.near ??= { around: "target", within: 5, who: layer.kind === "heal" ? "friends" : "enemies" };
  if (on !== "ground") delete moved.under;
  if (!canBeSaved(moved)) {
    delete moved.save;
    delete moved.saveStops;
  }
  return moved;
}

/** The layer that a pick becomes. */
export function layerFrom(pick: SpellPick, { on, at, seconds }: { on: EffectPlace; at: number; seconds: number }): NewLayer {
  const time = tidyTime(at);
  if ("deed" in pick) {
    const kind = pick.deed;
    const place = on === "ground" ? "target" : on;
    const what = kind === "damage" ? "DAMAGE_TYPE_UNIVERSAL" : kind === "code" ? "MyCode" : kind;
    return movedTo({
      kind, what, on: place, at: time,
      ...(kind === "damage" || kind === "heal" ? { amount: kind === "heal" ? 20 : 10 } : {}),
      // A push is over in a moment. They are on their way by then.
      ...(isHold(kind) ? { seconds: kind === "push" ? SHORTEST : tidyLength(seconds) } : {}),
    }, place);
  }
  if ("sound" in pick) return { kind: "sound", what: pick.sound, on: on === "caster" ? on : "target", at: time };
  if ("animation" in pick) {
    return {
      kind: "animation", what: pick.animation, on: on === "target" ? on : "caster", at: time,
      ...(isLooping(pick.animation) ? { seconds: tidyLength(seconds) } : {}),
    };
  }
  const { effect } = pick;
  const what = effect.constant ?? String(effect.id);
  if (effect.kind === "beam") {
    const place = on === "near" ? on : "target";
    return movedTo({ kind: "beam", what, on: place, at: time, seconds: tidyLength(seconds), from: "hand" }, place);
  }
  return movedTo({ kind: "effect", what, ...(effect.own ? { called: effect.own } : {}), on, at: time, ...(effect.kind === "lasting" ? { seconds: tidyLength(seconds) } : {}) }, on);
}

/** When a layer begins, each time it does. */
export const startsOf = ({ at, repeats }: Pick<SpellLayer, "at" | "repeats">): number[] =>
  Array.from({ length: repeats?.times ?? 1 }, (_, i) => at + i * (repeats?.every ?? 0));

/** Someone shows a lasting effect only once at a time. These are on someone who has the same one already. */
export function shownTwice(layers: readonly SpellLayer[]): Set<number> {
  const twice = new Set<number>();
  const shown = layers.filter(({ kind, seconds, muted, on }) => kind === "effect" && seconds !== undefined && !muted && on !== "ground")
    .flatMap((layer) => startsOf(layer).map((at) => ({ layer, at })))
    .sort((a, b) => a.at - b.at);
  shown.forEach(({ layer, at }, i) => {
    // A hair less, since a third of a second three times over is not quite one.
    const has = shown.slice(0, i).some((other) =>
      other.layer.what === layer.what && other.layer.on === layer.on
      && other.layer.near?.who === layer.near?.who && other.at + other.layer.seconds! > at + 1e-6);
    if (has) twice.add(layer.id);
  });
  return twice;
}

/** When the last of it is over, as far as the script knows. */
export const endOf = (layers: readonly SpellLayer[]): number =>
  Math.max(0, ...layers.map(({ at, seconds, repeats }) => at + (repeats ? (repeats.times - 1) * repeats.every : 0) + (seconds ?? 0)));

/** The spell as its file has it. */
export function writeSpell({ game, name, script, own, like, layers }: Spell): string {
  const file = {
    game, name, script, own, like,
    layers: layers.map(({ id: _, kind, what, ...rest }) => ({ [kind]: NAMELESS.includes(kind) ? true : what, ...rest })),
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
  const { game, name, script, own, like, layers } = file;
  if (script !== undefined && typeof script !== "string") throw new Error('Its "script" has to be a name.');
  if (own !== undefined && (typeof own !== "string" || scriptNameProblem(own))) throw new Error('Its "own" has to be the name of a script.');
  if (like !== undefined && typeof like !== "string") throw new Error('Its "like" has to be the label of a power.');
  return {
    game, name, script: typeof script === "string" ? script : undefined,
    ...(typeof own === "string" ? { own } : {}), ...(typeof like === "string" ? { like } : {}),
    layers: layers.map(readLayer),
  };
}

function readLayer(entry: Record<string, unknown> | null, index: number): SpellLayer {
  const wrong = (why: string): never => { throw new Error(`Layer ${index + 1} ${why}`); };
  if (!entry || typeof entry !== "object") return wrong("is not a layer.");
  const number = (value: unknown, called: string, least: number, most: number): number =>
    (typeof value === "number" && value >= least && value <= most ? value : wrong(`needs ${called} from ${least} to ${most}.`));
  const oneOf = <T extends string>(value: unknown, called: string, all: readonly T[]): T =>
    all.find((each) => each === value) ?? wrong(`has to be ${called} one of ${all.join(", ")}.`);

  const kind = KINDS.find((each) => each in entry) ?? wrong(`has none of ${KINDS.join(", ")}.`);
  const what = NAMELESS.includes(kind) ? kind : String(entry[kind]);
  if (kind === "code" ? functionNameProblem(what) : !(kind === "sound" ? /^[\w-]{1,16}$/ : /^\w+$/).test(what)) {
    wrong(`has "${what}", which can't be the name of ${kind === "sound" ? "a sound" : kind === "code" ? "a function" : "a constant"}.`);
  }
  const on = oneOf(entry.on, '"on"', PLACES);
  if (on === "ground" && kind !== "effect") wrong("can't be on the ground: that is for effects.");
  if (on === "near" && (kind === "sound" || kind === "animation")) wrong(`can't be on everyone near: ${kind}s are for one.`);
  if (kind === "beam" && on !== "target" && on !== "near") wrong("is a beam, which goes to the target or to everyone near.");

  const layer: SpellLayer = { id: newLayerId(), kind, what, on, at: number(entry.at, '"at"', 0, LATEST) };
  if (kind === "effect" && entry.called !== undefined) {
    if (!/^VFX_\w+$/.test(String(entry.called)) || !/^\d+$/.test(what)) wrong('has a "called" that can\'t be the name of an effect\'s number.');
    layer.called = String(entry.called);
  }
  if (entry.seconds !== undefined) layer.seconds = number(entry.seconds, '"seconds"', SHORTEST, LONGEST);
  else if (kind === "beam" || isHold(kind)) wrong('needs its "seconds".');
  if (kind === "damage" || kind === "heal") layer.amount = Math.round(number(entry.amount, 'an "amount"', 1, MOST_AMOUNT));
  if (kind === "beam") layer.from = entry.from === undefined ? "hand" : oneOf(entry.from, '"from"', ORIGINS);
  if (on === "near") {
    const { around, within, who, speed, spares } = (entry.near ?? wrong('is on everyone near, and needs "near" to say who that is.')) as Record<string, unknown>;
    layer.near = {
      around: oneOf(around, '"around"', ["target", "caster"] as const),
      within: number(within, '"within"', 0.5, FURTHEST),
      who: oneOf(who, 'for "who"', ["enemies", "friends", "everyone"] as const),
      ...(speed === undefined ? {} : { speed: number(speed, '"speed"', 0.5, FASTEST) }),
      ...(spares === true ? { spares } : {}),
    };
  }
  if (on === "ground" && entry.under !== undefined) layer.under = oneOf(entry.under, 'for "under"', ["caster"] as const);
  if (entry.repeats !== undefined) {
    const { times, every } = (entry.repeats ?? {}) as Record<string, unknown>;
    layer.repeats = { times: Math.round(number(times, '"times"', 2, MOST_TIMES)), every: number(every, '"every"', SHORTEST, LONGEST) };
  }
  if (entry.save !== undefined) {
    if (!canBeSaved(layer)) wrong("can't have a saving throw.");
    layer.save = oneOf(entry.save, 'for "save"', SAVES);
    if (kind === "damage" && entry.saveStops === true) layer.saveStops = true;
  }
  if (entry.muted === true) layer.muted = true;
  return layer;
}
