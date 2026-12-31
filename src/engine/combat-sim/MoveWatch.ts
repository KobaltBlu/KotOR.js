import type { ScenarioMove } from "@engine/combat-sim/CombatScenario";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects";
import type { GameObject } from "@engine/module";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

/** A named move of the fight, seen by its sign. Times are game seconds since the fight began. */
export interface SeenMove {
  name: string;
  move: ScenarioMove;
  /** Who makes it. */
  foe: Creature;
  /** The one hero it is aimed at, when the sign shows on them. */
  on?: Creature;
  /** The middle of where it is dangerous, or safe. */
  center: Vector3;
  began: number;
  /** Unset while it goes on. */
  ended?: number;
}

interface WatchedMove {
  name: string;
  move: ScenarioMove;
  /** Row of the effect. */
  visual: number;
  /** Things made as its sign that stood there before the fight. */
  before: Set<GameObject>;
  current?: SeenMove;
  /** The sign has to go before the move can begin again. */
  isStillShown: boolean;
}

const same = (a: string | null | undefined, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();

const shows = (effect: GameEffect, visual: number) =>
  (effect?.type === GameEffectType.EffectVisualEffect || effect?.type === GameEffectType.EffectBeam) && effect.getInt(0) === visual;

/** The number of a row in visualeffects.2da, or -1. Its rows have gaps in their numbers. */
function visualNumber(wanted: string | number): number {
  const table = GameState.TwoDAManager.datatables.get('visualeffects');
  if (typeof wanted === 'number') return table?.getByID(wanted) ? wanted : -1;
  const rows = Object.values(table?.rows ?? {}) as { label?: string; __rowlabel: number | string }[];
  const row = rows.find(({ label }) => same(label, wanted) || same(label, `VFX_${wanted}`));
  return row ? Number(row.__rowlabel) : -1;
}

function markers(name: string): GameObject[] {
  const placeables: GameObject[] = GameState.module?.area?.placeables ?? [];
  return placeables.filter((each) => !each.destroyed && (same(each.getTag(), name) || same(each.getTemplateResRef(), name)));
}

/**
 * Tells when a foe makes one of the scenario's named moves, by what everyone
 * can see of it: an effect on the foe or on a hero, or something put on the
 * floor. The scripts need nothing in them for it.
 */
export class MoveWatch {
  /** Moves the scenario describes by something the game does not have. */
  readonly notes: string[] = [];
  readonly #watched: WatchedMove[] = [];
  #seen: SeenMove[] = [];

  constructor(moves: Record<string, ScenarioMove>){
    for (const [name, move] of Object.entries(moves)) {
      const visual = move.visual === undefined ? -1 : visualNumber(move.visual);
      if (move.visual !== undefined && visual < 0) {
        this.notes.push(`The game has no visual effect "${move.visual}", so the move "${name}" can't be seen.`);
        continue;
      }
      this.#watched.push({ name, move, visual, before: new Set(move.marker ? markers(move.marker) : []), isStillShown: false });
    }
  }

  /** Every move so far, the oldest first. */
  get seen(): readonly SeenMove[] { return this.#seen; }

  get active(): SeenMove[] {
    return this.#seen.filter(({ ended }) => ended === undefined);
  }

  /** The move that something done at a moment came from: the last to begin, if it was not over long before. */
  behind(at: number, foe?: Creature): SeenMove | undefined {
    const last = this.#seen.filter((seen) => !foe || seen.foe === foe).at(-1);
    return last && (last.ended === undefined || at - last.ended <= AFTERMATH) ? last : undefined;
  }

  tick(at: number, foes: readonly Creature[], heroes: readonly Creature[]): void {
    for (const watched of this.#watched) {
      const sign = this.#find(watched, foes, heroes);
      const { current, move } = watched;
      if (current) {
        const isOver = move.lasts !== undefined ? at - current.began >= move.lasts : !sign;
        if (isOver || current.foe.isDead() || current.foe.destroyed) {
          current.ended = at;
          watched.current = undefined;
        } else if (sign) {
          current.center.copy(sign.center);
        }
      } else if (sign && !watched.isStillShown) {
        watched.current = { name: watched.name, move, foe: sign.foe, on: sign.on, center: sign.center, began: at };
        this.#seen.push(watched.current);
      }
      watched.isStillShown = !!sign;
    }
  }

  #find({ move, visual, before }: WatchedMove, foes: readonly Creature[], heroes: readonly Creature[]) {
    const makers = move.by ? foes.filter((foe) => same(foe.getTag(), move.by!)) : foes;
    if (move.marker) {
      const made = markers(move.marker).filter((each) => !before.has(each));
      if (!made.length || !makers.length) return undefined;
      const center = made.reduce((sum, { position }) => sum.add(position), new Vector3()).multiplyScalar(1 / made.length);
      return { foe: makers[0], on: undefined, center };
    }
    for (const foe of makers) {
      const center = new Vector3().copy(foe.position);
      if (foe.effects.some((effect) => shows(effect, visual))) return { foe, on: undefined, center };
      const on = heroes.find((hero) => hero.effects.some((effect) => shows(effect, visual) && effect.getObject(0) === foe));
      if (on) return { foe, on, center };
    }
    return undefined;
  }
}

/** Seconds after a move in which what happens can still be its doing. */
const AFTERMATH = 1;
