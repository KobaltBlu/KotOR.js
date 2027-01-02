import * as KotOR from "@apps/forge/KotOR";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import {
  canBeSaved, isHold, isMiddleReached, LATEST, layerName, LONGEST, movedTo, SHORTEST, tidyLayer, tidyTime,
  type BeamOrigin, type HoldKind, type NearBy, type NewLayer, type SavingThrow,
} from "@apps/forge/spell-builder/spell";

/** What numbers in a record are called in a script. */
export interface CastNames {
  effects: readonly StageEffect[];
  animations: ReadonlyMap<number, string>;
  damageTypes: ReadonlyMap<number, string>;
}

/** A power taken apart. */
export interface CopiedCast {
  layers: NewLayer[];
  /** What it also did that no layer can do. */
  leftOut: string[];
  /** Where the layers differ from what was seen. */
  notes: string[];
}

type What = Pick<NewLayer, "kind" | "what" | "seconds" | "amount" | "from">;
/** One thing that happened to one creature, or at a place. */
interface Happening {
  what: What;
  /** Object id. Unset at a place. */
  on?: number;
  place?: KotOR.CastPoint;
  at: number;
  /** The command that did it. */
  command: number;
}

const ORIGINS: BeamOrigin[] = ["hand", "chest", "head"];
const HELD: Record<number, HoldKind> = {
  [KotOR.GameEffectSetStateType.CUT_SCENE_STUNNED]: "stun",
  [KotOR.GameEffectSetStateType.CUT_SCENE_PARALYZE]: "paralyze",
  [KotOR.GameEffectSetStateType.CUT_SCENE_HORRIFIED]: "fear",
  [KotOR.GameEffectSetStateType.CHOKE]: "choke",
  [KotOR.GameEffectSetStateType.WHIRLWIND]: "whirlwind",
  [KotOR.GameEffectSetStateType.DROID_STUN]: "droidstun",
  [KotOR.GameEffectSetStateType.CRUSH]: "crush",
};
const SAVES: Record<string, SavingThrow> = { WillSave: "will", FortitudeSave: "fortitude", ReflexSave: "reflex" };
/** Seconds that make no difference. */
const SAME = 0.05;
/** As many of the same, evenly apart, are one that repeats. */
const FEWEST_REPEATS = 3;
/** A script that says nothing of how far it reaches. */
const REACH = 10;
/** Damage below this share of the full amount was halved. */
const HALVED = 0.6;

const isSame = (a: number, b: number): boolean => Math.abs(a - b) <= SAME;
const listed = (names: readonly string[]): string => [...new Set(names)].join(", ");

function whatOf(effect: KotOR.CastEffect, names: CastNames): What | undefined {
  const { GameEffectType } = KotOR;
  const { type, numbers, seconds } = effect;
  const lasts = seconds === undefined ? {} : { seconds };
  const visual = () => names.effects.find(({ id }) => id === numbers[0])?.constant ?? String(numbers[0]);
  switch (type) {
    case GameEffectType.EffectVisualEffect: return { kind: "effect", what: visual(), ...lasts };
    case GameEffectType.EffectBeam: return { kind: "beam", what: visual(), seconds: seconds ?? 1, from: ORIGINS[numbers[1]] ?? "hand" };
    case GameEffectType.EffectDamage:
      return numbers[14] > 0 ? { kind: "damage", what: names.damageTypes.get(numbers[17]) ?? "DAMAGE_TYPE_UNIVERSAL", amount: numbers[14] } : undefined;
    case GameEffectType.EffectHeal: return numbers[0] > 0 ? { kind: "heal", what: "heal", amount: numbers[0] } : undefined;
    default: {
      const kind = type === GameEffectType.EffectForcePushed ? "push" : type === GameEffectType.EffectKnockdown ? "knockdown"
        : type === GameEffectType.EffectSetState ? HELD[numbers[0]] : undefined;
      return kind && { kind, what: kind, seconds: seconds ?? SHORTEST };
    }
  }
}

/** Reads what happened in one cast, as layers without saving throws. */
class CastReader {
  readonly layers: NewLayer[] = [];
  readonly leftOut: string[] = [];
  readonly notes: string[] = [];
  readonly #record: KotOR.CastRecord;
  readonly #people: KotOR.StageCast["people"];
  readonly #happenings: Happening[] = [];
  /** When the power's script began. */
  readonly #start: number;

  constructor({ record, people }: KotOR.StageCast, private readonly names: CastNames){
    this.#record = record;
    this.#people = people;
    this.#start = record.pieces.find(({ unrelated }) => !unrelated)?.at ?? 0;
    this.#gather();
    const kinds = new Map<string, Happening[]>();
    for (const each of this.#happenings) {
      const { kind, what, from } = each.what;
      const key = [kind, what, from].join();
      kinds.set(key, [...kinds.get(key) ?? [], each]);
    }
    for (const all of kinds.values()) this.#read(all);
    this.layers.sort((a, b) => a.at - b.at);
  }

  #isOurs(command: number): boolean {
    return !this.#record.pieces[this.#record.commands[command].piece].unrelated;
  }

  #gather(): void {
    const { effects, commands, pieces } = this.#record;
    for (const effect of effects) {
      if (effect.command === undefined || !this.#isOurs(effect.command)) continue;
      const what = whatOf(effect, this.names);
      if (what) this.#happenings.push({ what, on: effect.on, place: effect.place, at: effect.at - this.#start, command: effect.command });
      // Only a small picture beside someone's portrait.
      else if (effect.type !== KotOR.GameEffectType.EffectIcon) this.leftOut.push(effect.name);
    }
    for (const { id, name, args, at, piece, refused } of commands) {
      if (refused || !this.#isOurs(id)) continue;
      const on = pieces[piece].caller;
      let what: What | undefined;
      if (name === "PlaySound") what = { kind: "sound", what: args[0].replace(/"/g, "") };
      else if (name === "PlayAnimation" || name === "ActionPlayAnimation") {
        const animation = this.names.animations.get(Number(args[0]));
        const seconds = Number(args[2]);
        if (animation) what = { kind: "animation", what: animation, ...(animation.startsWith("ANIMATION_LOOPING_") ? { seconds: seconds > 0 ? seconds : 1 } : {}) };
      }
      if (what?.what) this.#happenings.push({ what, on, at: at - this.#start, command: id });
    }
  }

  /** Everything of one kind, whoever it happened to. */
  #read(all: readonly Happening[]): void {
    const of = (...roles: KotOR.StageRole[]) => all.filter(({ on }) => on !== undefined && roles.includes(this.#people.get(on)?.role ?? "enemy"));
    const isForOne = all[0].what.kind === "sound" || all[0].what.kind === "animation";
    const enemies = isForOne ? [] : of("enemy");
    const friends = isForOne ? [] : of("friend");
    if (enemies.length) this.#readNear([...enemies, ...of("target")], "enemies");
    else this.#add(of("target"), "target");
    if (friends.length) this.#readNear([...friends, ...of("caster")], "friends");
    else if (all[0].what.kind !== "beam") this.#add(of("caster"), "caster");
    const placed = all.filter(({ place }) => place);
    const nearCaster = placed.filter(({ place }) => this.#isAtCaster(place!));
    this.#add(placed.filter((each) => !nearCaster.includes(each)), "ground");
    this.#add(nearCaster, "ground", undefined, "caster");
  }

  #isAtCaster([x, y]: KotOR.CastPoint): boolean {
    const metersTo = (id: number) => {
      const [atX, atY] = this.#people.get(id)!.position;
      return Math.hypot(atX - x, atY - y);
    };
    return metersTo(this.#record.caster) <= metersTo(this.#record.target);
  }

  /** What happened to several at a time. */
  #readNear(all: readonly Happening[], who: NearBy["who"]): void {
    const each = new Map<number, Happening[]>();
    for (const one of this.#together(all)) each.set(one.on!, [...each.get(one.on!) ?? [], one]);
    const most = Math.max(...[...each.values()].map(({ length }) => length));
    const search = this.#record.reaches.filter(({ command, shape }) => shape !== "distance" && command < all[0].command).pop();
    const distances = new Map(search?.asked.map(({ id, distance }) => [id!, distance]));
    const { caster, target } = this.#record;
    const around = who === "friends" || caster === target || (distances.get(caster) ?? 0) <= (distances.get(target) ?? 1) ? "caster" : "target";
    const near: NearBy = { around, within: search?.size ?? REACH, who };
    const name = layerName(tidyLayer({ ...all[0].what, on: "near", at: 0 }));
    if (search && search.shape !== "circle") this.notes.push(`${name} reaches a ${search.shape} in the game, and a circle here.`);
    if (isMiddleReached(near) && !each.has(around === "target" ? target : caster)) near.spares = true;

    const times: Happening[] = [];
    for (let i = 0; i < most; i++) {
      const now = [...each.values()].flatMap((own): Happening[] => own.slice(i, i + 1));
      const shown = now.find(({ on }) => on === target) ?? now[0];
      if (i === 0) {
        const speed = speedOf(now.map(({ on, at }) => ({ at, distance: distances.get(on!) ?? 0 })));
        if (speed) near.speed = speed;
      }
      const first = Math.min(...now.map(({ at }) => at));
      const nearest = near.speed ? Math.min(...now.map(({ on }) => distances.get(on!) ?? 0)) / near.speed : 0;
      times.push({ ...shown, at: Math.max(0, first - nearest) });
    }
    this.#add(times, "near", near);
  }

  /** The same thing at the same moment is seen only once, and damage adds up. */
  #together(all: readonly Happening[]): Happening[] {
    const kept: Happening[] = [];
    for (const each of all) {
      const same = kept.find(({ on, at }) => on === each.on && isSame(at, each.at));
      if (!same) kept.push({ ...each, what: { ...each.what } });
      else if (each.what.amount) same.what.amount = same.what.amount! + each.what.amount;
    }
    return kept.sort((a, b) => a.at - b.at);
  }

  #add(all: readonly Happening[], on: NewLayer["on"], near?: NearBy, under?: "caster"): void {
    let left = on === "near" ? [...all] : this.#together(all.map((each): Happening => ({ ...each, on: undefined })));
    while (left.length) {
      const run = evenRun(left);
      left = left.filter((each) => !run.includes(each));
      const [{ what, at }] = run;
      if (at > LATEST) {
        this.notes.push(`${layerName(tidyLayer({ ...what, on, at: 0 }))} comes ${at.toFixed(1)} seconds in, which is later than a layer can begin.`);
        continue;
      }
      const { seconds } = what;
      const isLong = seconds !== undefined && seconds > LONGEST + SAME;
      const layer = tidyLayer(movedTo<NewLayer>({
        ...what, on, at, ...(near ? { near } : {}), ...(under ? { under } : {}), ...(isLong ? { seconds: LONGEST } : {}),
        ...(run.length > 1 ? { repeats: { times: run.length, every: tidyTime((run[run.length - 1].at - at) / (run.length - 1)) } } : {}),
      }, on));
      if (isLong) this.notes.push(`${layerName(layer)} lasts ${seconds === Infinity ? "for good" : `${Math.round(seconds)} seconds`} in the game, and ${LONGEST} here.`);
      this.layers.push(layer);
    }
  }
}

/** Those from the first on that are alike and evenly apart, or only the first. */
function evenRun(all: readonly Happening[]): Happening[] {
  const [first, second] = all;
  if (!second) return [first];
  const every = second.at - first.at;
  const run = [first];
  for (const each of all.slice(1)) {
    const { seconds, amount } = each.what;
    if (seconds !== first.what.seconds || amount !== first.what.amount || !isSame(each.at, first.at + run.length * every)) break;
    run.push(each);
  }
  return every >= SHORTEST && run.length >= FEWEST_REPEATS ? run : [first];
}

/** How fast something spreads, when those further away are reached later by as much as their distance says. */
function speedOf(all: readonly { at: number; distance: number }[]): number | undefined {
  const [near, far] = [...all].sort((a, b) => a.distance - b.distance).filter((_, i, { length }) => i === 0 || i === length - 1);
  if (!far || far.at - near.at <= SAME || far.distance <= near.distance) return undefined;
  const speed = (far.distance - near.distance) / (far.at - near.at);
  return all.every(({ at, distance }) => isSame(at, near.at + (distance - near.distance) / speed)) ? speed : undefined;
}

/**
 * Takes a cast apart into layers. `failed` is one in which nobody made a saving throw, `passed` the same one in which
 * everybody did: what is missing or halved in it is what they can save against.
 */
export function layersFromCast(failed: KotOR.StageCast, passed: KotOR.StageCast, names: CastNames): CopiedCast {
  const { layers, leftOut, notes } = new CastReader(failed, names);
  const saved = new CastReader(passed, names);
  const save = failed.record.commands.map(({ name }) => SAVES[name]).find(Boolean);
  if (save) {
    const twins = new Set<NewLayer>();
    for (const layer of layers) {
      const alike = saved.layers.filter((each) => !twins.has(each) && each.kind === layer.kind && each.what === layer.what && each.on === layer.on
        && each.near?.who === layer.near?.who && each.repeats?.times === layer.repeats?.times);
      // Some that are halved come at another moment.
      const twin = alike.find((each) => isSame(each.at, layer.at)) ?? (layer.kind === "damage" ? alike[0] : undefined);
      if (twin) twins.add(twin);
      if (!canBeSaved(layer)) continue;
      if (!twin) Object.assign(layer, { save }, layer.kind === "damage" ? { saveStops: true } : {});
      else if (layer.kind === "damage" && twin.amount! <= layer.amount! * HALVED) layer.save = save;
      else if (isHold(layer.kind) && twin.seconds! < layer.seconds!) {
        notes.push(`${layerName(layer)} is shorter in the game for whoever makes the saving throw. Here it is not.`);
      }
    }
    const others = saved.layers.filter((each) => !twins.has(each));
    if (others.length) notes.push(`A saving throw that succeeds brings something else in the game: ${listed(others.map(layerName))}. That was not copied.`);
  }
  return { layers, leftOut: [...new Set(leftOut)], notes: [...new Set(notes)] };
}
