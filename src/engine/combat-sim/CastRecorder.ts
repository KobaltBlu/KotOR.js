import type { CastHit, CastOrder, CastPoint, CastReach, CastRecord } from "@engine/combat-sim/CastRecord";
import { comparedDistance } from "@engine/combat-sim/comparedDistance";
import { describeEffect, describeObject, describeScriptValue, effectsIn } from "@engine/combat-sim/describeScriptValue";
import { circleOutline, shapeOutline } from "@engine/combat-sim/shapeOutline";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";
import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import type { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import type { GameEffect } from "@engine/effects";
import type { GameObject } from "@engine/module";
import type { Creature } from "@engine/module/creature/Creature";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { NWScript } from "@engine/nwscript/NWScript";
import { scriptCommands } from "@engine/nwscript/scriptCommands";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

/** Nothing left to wait for, for this long, and the cast is over. */
const QUIET_SECONDS = 1;
const LONGEST_SECONDS = 30;
/** More commands than this and the rest are let go by. */
const MOST_COMMANDS = 5000;

/** Effects that are over as soon as they are applied. */
const INSTANT = [
  GameEffectType.EffectDamage, GameEffectType.EffectDeath, GameEffectType.EffectHeal, GameEffectType.EffectResurrection,
  GameEffectType.EffectDamageForcePoints, GameEffectType.EffectHealForcePoints,
];

/** Length of the instruction that calls a function. */
const JUMP_BYTES = 6;

const SHAPES: CastReach['shape'][] = ['cylinder', 'cone', 'square', 'cone', 'circle'];

const place = ({ x, y, z }: Vector3): CastPoint => [x, y, z];
const madeOf = ({ type, intList }: GameEffect): { type: number; numbers: number[] } => ({ type, numbers: [...intList] });

/** Writes down what a cast does, as the engine plays it. */
export class CastRecorder {
  readonly record: CastRecord;

  readonly #began = GameState.time;
  readonly #caster: Creature;
  /** The script that is the cast itself, when it is not a power's. */
  readonly #root: NWScriptInstance | undefined;
  readonly #power: number | undefined;
  readonly #people: Creature[];
  /** Scripts of the cast, and the ones they started. */
  readonly #ours = new WeakSet<NWScriptInstance>();
  readonly #pieces = new Map<NWScriptInstance, number>();
  /** The wait each command left for later is in. */
  readonly #waits = new WeakMap<NWScriptInstance, number>();
  /** The entry of every effect seen; none for the ones from before. */
  readonly #effects = new Map<GameEffect, number | undefined>();
  readonly #health = new Map<number, number>();
  readonly #until: CastOrder['until'];
  readonly #shownBefore: ReadonlySet<GameEffect>;
  #flight: SpellCastInstance | undefined;
  #shapeReach: CastReach | undefined;
  #lastChange = 0;

  constructor({ order, caster, target, people, root }: {
    order: CastOrder; caster: Creature; target: Creature; people: Creature[]; root?: NWScriptInstance;
  }){
    this.#caster = caster;
    this.#people = people;
    this.#root = root;
    this.#power = order.power;
    this.#until = order.until ?? 'quiet';
    this.#shownBefore = new Set([...people.flatMap(({ effects }) => effects), ...GameState.module.effects]);
    this.record = {
      caster: caster.id,
      target: target.id,
      people: people.map((creature) => ({ id: creature.id, name: describeObject(creature) })),
      phases: [], pieces: [], commands: [], waits: [], effects: [], hits: [], reaches: [],
      length: 0,
    };
    for (const creature of people) {
      this.#health.set(creature.id, creature.getHP());
      for (const effect of creature.effects) this.#effects.set(effect, undefined);
    }
    scriptCommands.listener = this.#heard;
  }

  get #now(): number {
    return GameState.time - this.#began;
  }

  stop(why: CastRecord['ended'] = 'stopped'): void {
    if (this.record.ended) return;
    if (scriptCommands.listener === this.#heard) scriptCommands.listener = null;
    this.record.ended = why;
    this.record.length = this.#now;
  }

  readonly #heard = (script: NWScriptInstance, instruction: NWScriptInstruction, args: any[], value: any, refused: boolean) => {
    const { record } = this;
    if (record.commands.length >= MOST_COMMANDS) return;
    const definition = script.nwscript.actionsMap[instruction.action];
    const at = this.#now;
    const id = record.commands.length;
    record.commands.push({
      id, at, refused,
      piece: this.#pieceOf(script, at),
      name: definition.name,
      args: args.map(describeScriptValue),
      answer: definition.type === NWScriptDataType.VOID ? undefined : describeScriptValue(value),
      address: instruction.address,
      from: script.subRoutines.map(({ returnAddress }) => returnAddress - JUMP_BYTES),
    });
    if (this.#ours.has(script)) this.#lastChange = at;
    if (refused) return;

    for (const left of args) {
      const later: NWScriptInstance | undefined = left?.script;
      if (!later || definition.type !== NWScriptDataType.VOID) continue;
      const wait = record.waits.length;
      record.waits.push({ id: wait, command: id, at, due: definition.name === 'DelayCommand' ? at + Math.max(0, args[0]) : undefined });
      this.#waits.set(later, wait);
      if (this.#ours.has(script)) this.#ours.add(later);
    }
    if (definition.name.startsWith('GetDistance')) this.#measured(id, definition.name, script, instruction, args, value);
    else if (definition.name === 'GetFirstObjectInShape') this.#searched(id, script, args);
    else if (definition.name === 'ApplyEffectToObject') this.#applied(id, args[1], args[0], args[3], args[2]);
    else if (definition.name === 'ApplyEffectAtLocation') this.#applied(id, args[1], args[0], args[3], undefined, args[2]?.position);
  };

  /** Runs are over within a moment, so the same script at a later one is running again. */
  #pieceOf(script: NWScriptInstance, at: number): number {
    const { pieces, waits } = this.record;
    const last = this.#pieces.get(script);
    if (last !== undefined && pieces[last].at === at) return last;

    const parent = script.parentUUID ? NWScript.NWScriptInstanceMap.get(script.parentUUID) : undefined;
    const ours = script === this.#root || this.#ours.has(script) || (!!parent && this.#ours.has(parent))
      || (this.#power !== undefined && script.caller === this.#caster && script.talent?.id === this.#power);
    if (ours) this.#ours.add(script);
    const wait = this.#waits.get(script);
    if (wait !== undefined) waits[wait].ran = at;
    const id = pieces.length;
    const jump = script.nwscript.instructions.get((script.subRoutines[0]?.returnAddress ?? 0) - JUMP_BYTES);
    pieces.push({
      id, at, wait, script: script.name, by: describeObject(script.caller), caller: script.caller?.id, unrelated: !ours,
      begins: jump && jump.address + jump.offset,
    });
    this.#pieces.set(script, id);
    return id;
  }

  #applied(command: number, effect: GameEffect, duration: number, seconds: number, on?: GameObject, spot?: Vector3): void {
    const at = this.#now;
    for (const each of effectsIn(effect)) {
      const id = this.record.effects.length;
      const copy = on?.effects.find((applied) => applied.copiedFrom === each && !this.#effects.has(applied));
      const lasts = duration !== GameEffectDurationType.INSTANT && !INSTANT.includes(each.type);
      // One that is over at once can still be listed until it has been shown.
      if (copy) this.#effects.set(copy, lasts ? id : undefined);
      this.record.effects.push({
        id, on: on?.id, at, command,
        name: describeEffect(each),
        ...madeOf(each),
        seconds: !lasts ? undefined : duration === GameEffectDurationType.TEMPORARY ? seconds : Infinity,
        place: spot && place(spot),
        until: copy && lasts ? undefined : at,
        refused: !!on && lasts && !copy,
      });
    }
    if (!on) return;
    this.#checkHealth(on, command);
  }

  /**
   * Note a change in someone's vitality. Without a command it came from the fight itself, an attack say.
   * Healing counts only from a command; otherwise it is their own recovery.
   */
  #checkHealth(on: GameObject, command?: number): void {
    const before = this.#health.get(on.id);
    if (before === undefined) return;
    const left = on.getHP();
    this.#health.set(on.id, left);
    if (left === before || (left > before && command === undefined)) return;
    const hit: CastHit = { on: on.id, at: this.#now, amount: before - left, left, command };
    this.record.hits.push(hit);
    this.#lastChange = this.#now;
  }

  #measured(command: number, name: string, script: NWScriptInstance, instruction: NWScriptInstruction, args: any[], distance: number): void {
    const between = name.includes('Between');
    const ends: any[] = between ? [args[0], args[1]] : [script.caller, args[0]];
    // Scripts measure from themselves whichever way round they ask.
    if (between && args[1] === script.caller) ends.reverse();
    const [from, to] = ends;
    if (!from?.position || !to?.position || distance < 0) return;
    const size = comparedDistance(instruction, script.stack);
    const at = this.#now;
    const asked = {
      name: to.id === undefined ? 'a place' : describeObject(to),
      position: place(to.position),
      distance,
      inside: size !== undefined && distance <= size,
    };
    // One check for each creature in a loop is one area.
    const same = this.record.reaches.find((reach) => reach.shape === 'distance' && reach.at === at && reach.size === size
      && this.record.commands[reach.command].address === instruction.address);
    if (same) {
      same.asked.push(asked);
      return;
    }
    this.record.reaches.push({
      command, at, size, shape: 'distance',
      outline: size === undefined ? [place(from.position), place(to.position)] : circleOutline(from.position, size),
      asked: [asked],
    });
  }

  #searched(command: number, script: NWScriptInstance, args: any[]): void {
    const [shape, size, target, , , origin] = args;
    const center: Vector3 = target?.position ?? new Vector3();
    const from: Vector3 = (shape === 0 || shape === 3) && script.caller?.position ? script.caller.position : origin ?? center;
    const found = new Set<GameObject>(script.objectInShapeResults);
    this.#shapeReach = {
      command, size,
      at: this.#now,
      shape: SHAPES[shape] ?? 'circle',
      outline: shapeOutline(shape, size, center, from),
      asked: this.#people.map((creature) => ({
        id: creature.id,
        name: describeObject(creature),
        position: place(creature.position),
        distance: creature.position.distanceTo(center),
        inside: found.has(creature),
      })),
    };
    this.record.reaches.push(this.#shapeReach);
  }

  /** After every step of the game. Ends the record once nothing is left to come. */
  tick(): void {
    const { record } = this;
    if (record.ended) return;
    const at = this.#now;
    record.length = at;
    this.#watchCasting(at);
    for (const creature of this.#people) {
      for (const effect of creature.effects) {
        if (!effect || this.#effects.has(effect)) continue;
        const id = record.effects.length;
        this.#effects.set(effect, id);
        record.effects.push({ id, on: creature.id, at, name: describeEffect(effect), refused: false, ...madeOf(effect) });
      }
      this.#checkHealth(creature);
    }
    let lasting = this.#until === 'faded' && this.#isShowing();
    for (const [effect, id] of this.#effects) {
      if (id === undefined) continue;
      const entry = record.effects[id];
      if (entry.until !== undefined) continue;
      const on = this.#people.find((creature) => creature.id === entry.on);
      if (!on?.effects.includes(effect)) {
        entry.until = at;
        this.#lastChange = at;
      } else if (this.#until !== 'given' && effect.getDurationType() === GameEffectDurationType.TEMPORARY) {
        lasting = true;
      }
    }
    if (at >= LONGEST_SECONDS) this.stop('too long');
    else if (!lasting && !this.#pending(at) && at - this.#lastChange >= QUIET_SECONDS) this.stop('done');
  }

  /** Whether something the cast began can still be seen. */
  #isShowing(): boolean {
    const began = (effect: GameEffect) => !this.#shownBefore.has(effect) && effect.getDurationType() !== GameEffectDurationType.PERMANENT;
    return GameState.module.effects.some(began)
      || this.#people.some(({ effects, endingVisuals }) => endingVisuals.length > 0 || effects.some((effect) => effect && began(effect)));
  }

  #pending(at: number): boolean {
    const flying = !!this.#flight && !this.#flight.completed;
    // A power not begun yet: they are walking into range.
    const coming = this.#power !== undefined && !this.#flight && this.#caster.actionQueue.length > 0;
    return flying || coming || this.record.waits.some((wait) => wait.ran === undefined && wait.due !== undefined && wait.due + QUIET_SECONDS > at
      && !this.record.pieces[this.record.commands[wait.command].piece].unrelated);
  }

  #watchCasting(at: number): void {
    if (this.#power === undefined) return;
    const { phases } = this.record;
    if (!this.#flight) {
      this.#flight = this.#caster.area?.spellInstances.find((each) => each.owner === this.#caster && each.spell?.id === this.#power);
      if (!this.#flight) return;
      phases.push({ name: 'conjuring', at });
    }
    const last = phases[phases.length - 1];
    if (last.until !== undefined) return;
    const { completed, conjureTime } = this.#flight;
    if (completed) last.until = at;
    else if (last.name === 'conjuring' && conjureTime <= 0) {
      last.until = at;
      phases.push({ name: 'casting', at });
    }
    this.#lastChange = at;
  }
}
