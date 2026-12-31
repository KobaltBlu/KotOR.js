import type { HeroOrder } from "@engine/combat-sim/CombatScenario";
import type { SecondHeroSeat } from "@engine/combat-sim/SecondHeroSeat";
import { farSide, isAcross } from "@engine/combat-sim/acrossFoe";
import { ActionType } from "@core/enums/actions/ActionType";
import { GFFObject } from "@core/resource/GFFObject";
import type { Creature } from "@engine/module/creature/Creature";
import { setBagOwners, withBag } from "@engine/multiplayer/bags/guestBags";
import { addHero, enterHero, enterSavedHeroes, forgetGuestHeroes, heroBehind, type GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { heroEntered } from "@engine/multiplayer/mods/heroScripts";
import { setMultiplayerRole, setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";
import { setGlobalOwners } from "@engine/multiplayer/private-talks/privateTalk";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameState } from "@engine/runtime/GameState";

/** Whom the hero is kept for, as a guest's is for their player. */
const OWNER = 'Hero 2';
const PATIENCE_MS = 20_000;
const LOOK_MS = 30;
/** How often the hero sets off again when something stopped them on the way there. */
const TRIES = 5;

/**
 * The other player's hero in a fight for two. The game is a host's while it
 * lasts, with nobody connected, so scripts find two players. Nothing plays the
 * hero: it does what it was last ordered to.
 */
export class SecondHero implements SecondHeroSeat {
  #hero: GuestHero | null = null;
  /** On the way past this foe, to fight it from there. An attack ordered along with the walk would cut it short. */
  #passing: { foe: Creature; tries: number } | null = null;

  get creature(): Creature | undefined {
    const live = this.#hero?.live;
    return live && !live.destroyed ? live : undefined;
  }

  /** Before the module loads. */
  expect(isComing: boolean): void {
    this.leave();
    if (isComing) setMultiplayerRole('host');
  }

  /** Bring the hero into the area, next to the first one. */
  async enter(template: Uint8Array): Promise<Creature> {
    const hero = addHero(OWNER, GameState.PartyManager.TemplateWithoutObjectIds(new GFFObject(template.slice())));
    // Its build has its things already.
    hero.isNew = false;
    enterHero(hero);
    return this.#take(hero);
  }

  /** Whatever `work` gives the party goes to this hero instead. */
  forTheirBag(work: () => void): void {
    withBag(this.#hero?.bag, work);
  }

  /** After a save was loaded: bring the hero back from it. */
  async comeBack(): Promise<void> {
    enterSavedHeroes();
    const creature: Creature | undefined = GameState.PartyManager.party.find(isGuestHero);
    const hero = creature && heroBehind(creature);
    if (!hero) throw new Error('The second hero could not be brought back.');
    await this.#take(hero);
  }

  async #take(hero: GuestHero): Promise<Creature> {
    this.#hero = hero;
    const creature = hero.live!;
    setRemoteCreatures([creature.id]);
    setBagOwners(new Map([[creature.id, hero.bag]]));
    setGlobalOwners(new Map([[creature.id, hero.globals]]));
    for (let waited = 0; !creature.spawned || !creature.model; waited += LOOK_MS) {
      if (creature.destroyed || waited > PATIENCE_MS) throw new Error('The second hero could not be brought in.');
      await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
    }
    await heroEntered(hero, async () => undefined);
    return creature;
  }

  /** Ordered as a player would. Returns why it can't be done. */
  order(order: HeroOrder, foe: Creature | undefined): string | undefined {
    const { creature } = this;
    if (!creature || creature.isDead()) return 'The second hero is down.';
    this.#passing = null;
    if (order === 'stay') {
      creature.clearAllActions(true);
      creature.cancelCombat();
      return undefined;
    }
    if (!foe) return 'There is no foe near.';
    if (order === 'attack') {
      if (!creature.combatData.combatState) creature.clearAllActions(true);
      creature.playerAttackCreature(foe);
      return undefined;
    }
    if (!this.#goPast(creature, foe)) return `There is no room on the other side of ${foe.getName()}.`;
    this.#passing = { foe, tries: TRIES };
    return undefined;
  }

  #goPast(creature: Creature, foe: Creature): boolean {
    const spot = farSide(GameState.PartyManager.party[0], foe, creature);
    if (!spot) return false;
    creature.clearAllActions(true);
    creature.cancelCombat();
    creature.moveToLocation(new EngineLocation(spot.x, spot.y, spot.z, 0, 0, 0, foe.area), true);
    return true;
  }

  /** After each step of the game: goes on with an order that takes more than one. */
  tick(): void {
    const { creature } = this;
    if (!this.#passing || !creature) return;
    const { foe } = this.#passing;
    if (creature.isDead() || foe.isDead() || foe.destroyed) {
      this.#passing = null;
      return;
    }
    if (creature.isDebilitated() || creature.actionQueue.some((action) => action.type === ActionType.ActionMoveToPoint)) return;
    const isPast = isAcross(GameState.PartyManager.party[0], foe, creature);
    if (!isPast && this.#passing.tries-- > 0 && this.#goPast(creature, foe)) return;
    this.#passing = null;
    creature.playerAttackCreature(foe);
  }

  /** Forgets what is left of an order. */
  stop(): void {
    this.#passing = null;
  }

  /** The game is for one again. */
  leave(): void {
    this.#hero = null;
    this.#passing = null;
    setBagOwners(new Map());
    setGlobalOwners(new Map());
    setMultiplayerRole('single');
    forgetGuestHeroes();
  }
}
