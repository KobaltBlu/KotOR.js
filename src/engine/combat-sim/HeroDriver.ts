import type { HeroDriverKind } from "@engine/combat-sim/CombatScenario";
import type { MoveWatch, SeenMove } from "@engine/combat-sim/MoveWatch";
import { farSide, isAcross } from "@engine/combat-sim/acrossFoe";
import { ActionType } from "@core/enums/actions/ActionType";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { listItemPowers } from "@engine/combat/itemForPower";
import type { Creature } from "@engine/module/creature/Creature";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { hasWalkLineClear, WalkLineHitCode } from "@engine/pathfinding/walkLineClear";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameState } from "@engine/runtime/GameState";
import { TalentSpell } from "@engine/talents";
import { Vector3 } from "@math";

interface Style {
  /** Seconds from the first sign of a move until something is done about it: the least and the most. */
  reaction?: [number, number];
  /** How many moves it does something about, of 1. */
  heeds: number;
  /** Goes to the other side of the foe from the other hero. */
  flanks: boolean;
}

const STYLES: Record<HeroDriverKind, Style> = {
  fight: { heeds: 0, flanks: false },
  careful: { reaction: [0.5, 0.9], heeds: 1, flanks: true },
  clumsy: { reaction: [1.2, 2.4], heeds: 0.6, flanks: false },
};

/** Everyone looks after their health below this part of it. */
const HURT = 0.4;
/** Seconds between two tries at healing. */
const HEAL_EVERY = 6;
/** Seconds between looks at the fight, and before an order is given again to a hero who does nothing. */
const LOOK_EVERY = 0.25;
const IDLE = 1.5;
/** Seconds between tries to get to the other side. */
const FLANK_EVERY = 4;
/** Metres to spare outside of a move's reach. */
const SPARE = 1.25;
/** Seconds of walking without getting anywhere before it gives up, and the metres that count as getting somewhere. */
const STUCK_AFTER = 1;
const STEP = 0.3;
/** Directions to look for a way out in. */
const WAYS_OUT = 16;

const HEALS = /medpac|heal|cure/i;
const STOPS = ['FORCE_POWER_STASIS', 'FORCE_POWER_HOLD', 'FORCE_POWER_STUN'];

const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Plays a hero by giving the orders a player can give, at the same cost. It
 * knows what a player can see: where everyone is, and the moves the scenario
 * says how to answer.
 */
export class HeroDriver {
  /** What it makes of each move: when to act on it, or never. */
  readonly #plans = new Map<SeenMove, { due: number; isTried: boolean }>();
  #nextLook = 0;
  #nextHeal = 0;
  #nextFlank = 0;
  /** Fighting whom it was told to. */
  #foe: Creature | undefined;
  #busySince = 0;
  /** How many dangers it is running from. */
  #fleeing = 0;
  /** On the way to `to`, and last seen getting nearer at `from`. */
  #walk: { to: Vector3; from: Vector3; since: number } | undefined;
  /** Where something was in the way. */
  readonly #blocked: Vector3[] = [];

  constructor(
    readonly kind: HeroDriverKind,
    private readonly hero: () => Creature | undefined,
    private readonly moves: MoveWatch,
  ){}

  /** After each step. `foes` are the ones up and hostile, those in the fight first. */
  tick(at: number, foes: readonly Creature[], heroes: readonly Creature[]): void {
    const hero = this.hero();
    if (!hero || hero.destroyed || hero.isDead()) {
      this.#foe = undefined;
      return;
    }
    this.#notice(at);
    if (hero.isDebilitated()) {
      this.#foe = undefined;
      return;
    }
    if (hero.actionQueue.length || hero.combatRound?.roundStarted) this.#busySince = at;
    this.#giveUp(hero, at);
    if (this.#answer(hero, at)) return;
    if (at < this.#nextLook) return;
    this.#nextLook = at + LOOK_EVERY;
    if (this.#isUsingPower(hero) || this.#isWalking(hero)) return;
    if (this.#heal(hero, at)) return;
    const foe = this.#foe && foes.includes(this.#foe) ? this.#foe
      : foes.slice().sort((a, b) => flat(a.position, hero.position) - flat(b.position, hero.position))[0];
    if (!foe) return;
    if (STYLES[this.kind].flanks && this.#flank(hero, foe, heroes, at)) return;
    if (foe === this.#foe && at - this.#busySince < IDLE) return;
    this.#foe = foe;
    this.#busySince = at;
    hero.playerAttackCreature(foe);
  }

  #notice(at: number): void {
    const { reaction, heeds } = STYLES[this.kind];
    if (!reaction) return;
    for (const seen of this.moves.active) {
      if (this.#plans.has(seen)) continue;
      const [least, most] = reaction;
      this.#plans.set(seen, { due: Math.random() < heeds ? at + least + Math.random() * (most - least) : Infinity, isTried: false });
    }
  }

  /** Does what the moves going on call for. Returns whether that is all there is to do now. */
  #answer(hero: Creature, at: number): boolean {
    const due = this.moves.active.filter((seen) => at >= (this.#plans.get(seen)?.due ?? Infinity));
    for (const seen of due) {
      const plan = this.#plans.get(seen)!;
      if ((seen.move.answer !== 'stop' && seen.move.answer !== 'hurt') || plan.isTried) continue;
      plan.isTried = true;
      if (this.#stop(hero, seen.foe)) return true;
    }
    const mine = due.filter(({ on }) => !on || on === hero);
    const dangers = mine.filter(({ move }) => move.answer === 'away' || move.answer === 'stop');
    if (dangers.length) return this.#isUsingPower(hero) || this.#getAway(hero, dangers);
    return mine.some((seen) => seen.move.answer === 'close' && this.#comeClose(hero, seen));
  }

  /** Get out of reach of all of them and stay out. Returns false when there is nowhere to go. */
  #getAway(hero: Creature, dangers: readonly SeenMove[]): boolean {
    const near = dangers.filter(({ center, move }) => flat(hero.position, center) < move.reach + SPARE / 2);
    if (!near.length) {
      if (this.#foe) this.#letGo(hero);
      return true;
    }
    // On the way out already, unless something new began since.
    if (this.#isWalking(hero) && this.#fleeing === dangers.length) return true;
    const isClear = (spot: Vector3) => dangers.every(({ center, move }) => flat(spot, center) >= move.reach);
    const ways = near.flatMap(({ center, move }) => waysOut(hero, center, move.reach + SPARE));
    const [way] = ways.filter((spot) => isClear(spot) && this.#canWalkTo(hero, spot)).sort((a, b) => flat(a, hero.position) - flat(b, hero.position));
    if (!way) return false;
    this.#go(hero, way);
    this.#fleeing = dangers.length;
    return true;
  }

  /** Returns false once near enough to go on fighting. */
  #comeClose(hero: Creature, { center, foe, move }: SeenMove): boolean {
    if (flat(hero.position, center) <= move.reach * 0.8) return false;
    if (this.#isWalking(hero) && !this.#foe) return true;
    const side = new Vector3().subVectors(hero.position, center).setZ(0).normalize().multiplyScalar(Math.min(1.5, move.reach / 2));
    const spot = new Vector3();
    if (!findOpenWalkLocation(foe.area, side.add(center), spot, { radius: 1, owner: hero }) || !this.#canWalkTo(hero, spot)) return false;
    this.#go(hero, spot);
    return true;
  }

  #stop(hero: Creature, foe: Creature): boolean {
    const power = STOPS.map((label) => GameState.SWRuleSet.spells.findIndex((spell) => spell?.label?.toUpperCase() === label))
      .find((id) => id >= 0 && hero.canCastKnownSpell(id));
    if (power === undefined) return false;
    this.#letGo(hero);
    new TalentSpell(power).useTalentOnObject(foe, hero, { isUserAction: true });
    return true;
  }

  #heal(hero: Creature, at: number): boolean {
    if (at < this.#nextHeal || hero.getHP() >= hero.getMaxHP() * HURT) return false;
    const label = (id: number) => GameState.SWRuleSet.spells[id]?.label ?? '';
    const carried = listItemPowers(hero).find(({ spellId }) => HEALS.test(label(spellId)));
    this.#nextHeal = at + HEAL_EVERY;
    if (carried) {
      carried.item.scheduleItemCastSpell(hero, hero, carried.spellId, { isUserAction: true, activePropertyIndex: carried.propertyIndex });
    } else {
      const known = hero.getSpells().filter(({ id }) => HEALS.test(label(id)) && hero.canCastKnownSpell(id)).at(-1);
      if (!known) return false;
      new TalentSpell(known.id).useTalentOnObject(hero, hero, { isUserAction: true });
    }
    this.#foe = undefined;
    return true;
  }

  /** The second of two heroes goes round the foe. */
  #flank(hero: Creature, foe: Creature, heroes: readonly Creature[], at: number): boolean {
    const [first, second] = heroes;
    if (hero !== second || first.isDead() || at < this.#nextFlank || isAcross(first, foe, hero)) return false;
    // Until the first one is there, there are no sides.
    if (flat(first.position, foe.position) > 5) return false;
    this.#nextFlank = at + FLANK_EVERY;
    const spot = farSide(first, foe, hero);
    if (!spot || !this.#canWalkTo(hero, spot)) return false;
    this.#go(hero, spot);
    return true;
  }

  #letGo(hero: Creature): void {
    this.#fleeing = 0;
    this.#foe = undefined;
    this.#walk = undefined;
    hero.clearAllActions(true);
    hero.cancelCombat();
  }

  /** Someone who can't get through does something else. */
  #giveUp(hero: Creature, at: number): void {
    const walk = this.#walk;
    if (!walk) return;
    if (!this.#isWalking(hero)) {
      this.#walk = undefined;
    } else if (walk.since < 0 || flat(hero.position, walk.from) > STEP) {
      walk.from.copy(hero.position);
      walk.since = at;
    } else if (at - walk.since >= STUCK_AFTER) {
      this.#blocked.push(walk.to);
      if (this.#blocked.length > WAYS_OUT / 2) this.#blocked.shift();
      this.#letGo(hero);
    }
  }

  /** Straight there, past no wall or closed door. Others may stand in the way, and are walked round. */
  #canWalkTo(hero: Creature, spot: Vector3): boolean {
    if (this.#blocked.some((each) => flat(each, spot) < 1)) return false;
    const { code } = hasWalkLineClear(hero.area, hero.position, spot, { owner: hero, checkCreatures: false });
    return code === WalkLineHitCode.Ok || code === WalkLineHitCode.Creature;
  }

  #go(hero: Creature, to: Vector3): void {
    this.#letGo(hero);
    this.#walk = { to: to.clone(), from: new Vector3().copy(hero.position), since: -1 };
    hero.moveToLocation(new EngineLocation(to.x, to.y, to.z, 0, 0, 0, hero.area), true);
  }

  #isWalking(hero: Creature): boolean {
    return hero.actionQueue.some((action) => action.type === ActionType.ActionMoveToPoint);
  }

  #isUsingPower(hero: Creature): boolean {
    const { combatRound: round } = hero;
    const { CAST_SPELL, ITEM_CAST_SPELL } = CombatActionType;
    return !!round && (round.spellCastRound || [round.action, ...round.scheduledActionList].some((action) =>
      action?.actionType === CAST_SPELL || action?.actionType === ITEM_CAST_SPELL));
  }
}

/** Places to stand so far from a point. */
function waysOut(hero: Creature, center: Vector3, distance: number): Vector3[] {
  const ways: Vector3[] = [];
  for (let i = 0; i < WAYS_OUT; i++) {
    const angle = i * 2 * Math.PI / WAYS_OUT;
    const spot = new Vector3(center.x + Math.cos(angle) * distance, center.y + Math.sin(angle) * distance, hero.position.z);
    const open = new Vector3();
    if (findOpenWalkLocation(hero.area, spot, open, { radius: 1, owner: hero }) && flat(open, center) > distance - SPARE / 2) ways.push(open);
  }
  return ways;
}
