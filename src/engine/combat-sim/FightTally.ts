import type { MoveWatch, SeenMove } from "@engine/combat-sim/MoveWatch";
import type { FightFoe, FightHero, FightOutcome, FightResult } from "@engine/combat-sim/FightReport";
import type { Creature } from "@engine/module/creature/Creature";
import { scriptCommands, type ScriptCommandListener } from "@engine/nwscript/scriptCommands";
import { Vector3 } from "@math";

/** What a hero loses to a foe's ordinary blows and shots. */
const ATTACKS = 'Attacks';
/** Metres in one step below which someone stands still. */
const STILL = 0.001;

interface Hero {
  creature: Creature;
  left: number;
  fell: boolean;
  lostTo: Map<string, number>;
  helplessSince?: number;
  helpless: number;
}

interface Foe {
  creature: Creature;
  position: Vector3;
  idleSince?: number;
  idle: number;
}

/** Keeps count of what happens in a fight, from its start to its end. */
export class FightTally {
  readonly #heroes: Hero[];
  readonly #foes = new Map<Creature, Foe>();
  readonly #hits = new Set<SeenMove>();
  readonly #before: ScriptCommandListener | null = scriptCommands.listener;
  #at = 0;

  constructor(heroes: readonly Creature[], private readonly moves: MoveWatch){
    this.#heroes = heroes.map((creature) => ({ creature, left: creature.getHP(), fell: false, lostTo: new Map(), helpless: 0 }));
    scriptCommands.listener = this.#heard;
  }

  /** What a script takes from someone is gone right after the command that did it. The rest is from attacks. */
  readonly #heard: ScriptCommandListener = (script, instruction, ...rest) => {
    this.#before?.(script, instruction, ...rest);
    const { name } = script.nwscript.actionsMap[instruction.action];
    this.#count(() => {
      // Something else that a script does only comes after a blow in the same step.
      if (!name.startsWith('ApplyEffect')) return ATTACKS;
      const caller = script.caller as Creature | undefined;
      const seen = this.moves.behind(this.#at, caller && this.#foes.has(caller) ? caller : undefined);
      if (seen) this.#hits.add(seen);
      return seen?.name ?? `Script ${script.name}`;
    });
  };

  #count(from: () => string): void {
    for (const hero of this.#heroes) {
      const left = Math.max(0, hero.creature.getHP());
      const lost = hero.left - left;
      hero.left = left;
      if (lost <= 0) continue;
      const name = from();
      hero.lostTo.set(name, (hero.lostTo.get(name) ?? 0) + lost);
    }
  }

  /** After each step. `foes` are the ones in the fight that are up and hostile. */
  tick(at: number, foes: readonly Creature[]): void {
    this.#at = at;
    this.#count(() => ATTACKS);
    for (const hero of this.#heroes) {
      const { creature } = hero;
      if (creature.isDead()) hero.fell = true;
      if (creature.isDead() || !creature.isDebilitated()) hero.helplessSince = undefined;
      else hero.helpless = Math.max(hero.helpless, at - (hero.helplessSince ??= at));
    }
    for (const creature of foes) {
      let foe = this.#foes.get(creature);
      if (!foe) {
        foe = { creature, position: new Vector3().copy(creature.position), idle: 0 };
        this.#foes.set(creature, foe);
      }
      const hasMoved = creature.position.distanceTo(foe.position) > STILL;
      foe.position.copy(creature.position);
      const isBusy = hasMoved || creature.isDebilitated() || !!creature.combatRound?.roundStarted || creature.actionQueue.length > 0
        || this.moves.active.some((seen) => seen.foe === creature);
      if (isBusy) foe.idleSince = undefined;
      else foe.idle = Math.max(foe.idle, at - (foe.idleSince ??= at));
    }
  }

  stop(): void {
    if (scriptCommands.listener === this.#heard) scriptCommands.listener = this.#before;
  }

  result(seed: number, outcome: FightOutcome, seconds: number): FightResult {
    const percent = (creature: Creature) => Math.max(0, creature.getHP()) * 100 / Math.max(1, creature.getMaxHP());
    const name = (creature: Creature) => String(creature.getName() || creature.getTag() || '');
    const moves: FightResult['moves'] = {};
    for (const seen of this.moves.seen) {
      const move = moves[seen.name] ??= { times: 0, hits: 0 };
      move.times++;
      if (this.#hits.has(seen)) move.hits++;
    }
    return {
      seed, outcome, seconds, moves,
      heroes: this.#heroes.map(({ creature, fell, lostTo, helpless }): FightHero => ({
        name: name(creature), health: percent(creature), fell, lostTo: Object.fromEntries(lostTo), helpless,
      })),
      foes: [...this.#foes.values()].map(({ creature, idle }): FightFoe => ({
        name: name(creature), tag: creature.getTag() || '', health: percent(creature), idle,
      })),
    };
  }
}
