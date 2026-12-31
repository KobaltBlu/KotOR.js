import type { HeroOrder } from "@engine/combat-sim/CombatScenario";
import type { Creature } from "@engine/module/creature/Creature";

/** What a fight for two asks of the other player's hero. */
export interface SecondHeroSeat {
  /** The hero, while they are in the area. */
  readonly creature: Creature | undefined;
  /** Before the module loads. */
  expect(isComing: boolean): void;
  /** Bring the hero into the area, next to the first one. */
  enter(template: Uint8Array): Promise<Creature>;
  /** Whatever `work` gives the party goes to this hero instead. */
  forTheirBag(work: () => void): void;
  /** After a save was loaded: bring the hero back from it. */
  comeBack(): Promise<void>;
  /** Ordered as a player would. Returns why it can't be done. */
  order(order: HeroOrder, foe: Creature | undefined): string | undefined;
  /** After each step of the game. */
  tick(): void;
  /** Forgets what is left of an order. */
  stop(): void;
  /** The game is for one again. */
  leave(): void;
}

const NEEDS_MULTIPLAYER = 'A second hero needs multiplayer, which this version does not have.';

/** Nobody sits here. */
class EmptySeat implements SecondHeroSeat {
  readonly creature: Creature | undefined = undefined;
  expect(isComing: boolean): void { if (isComing) throw new Error(NEEDS_MULTIPLAYER); }
  async enter(): Promise<Creature> { throw new Error(NEEDS_MULTIPLAYER); }
  forTheirBag(): void {}
  async comeBack(): Promise<void> { throw new Error(NEEDS_MULTIPLAYER); }
  order(): string { return NEEDS_MULTIPLAYER; }
  tick(): void {}
  stop(): void {}
  leave(): void {}
}

let makeSeat: (() => SecondHeroSeat) | undefined;

/** Lets fights have a second hero. */
export function provideSecondHero(make: () => SecondHeroSeat): void {
  makeSeat = make;
}

/** Whether a fight can have a second hero. */
export const hasSecondHeroSeat = (): boolean => !!makeSeat;

export const secondHeroSeat = (): SecondHeroSeat => makeSeat?.() ?? new EmptySeat();
