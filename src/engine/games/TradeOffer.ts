import { fewerCredits, moreCredits } from "@engine/games/amountSteps";
import type { Item } from "@engine/module/Item";
import { stackOf } from "@engine/multiplayer/trade/tradeTypes";
import type { Offer } from "@engine/multiplayer/trade/tradeTypes";

/**
 * What a player puts up for trade. Nothing leaves their bag for it: this only
 * keeps count, and never of more than they still have.
 */
export class TradeOffer {
  #counts = new Map<number, number>();
  #credits = 0;

  /** `items` gives what the player has that can be traded, `purse` their credits. */
  constructor(private items: () => readonly Item[], private purse: () => number){}

  #offered(item: Item): number {
    return Math.min(this.#counts.get(item.id) ?? 0, item.getStackSize());
  }

  /** What the player could still add. */
  get rest(): Item[] {
    return this.items().filter((item) => item.getStackSize() > this.#offered(item)).map((item) => stackOf(item, item.getStackSize() - this.#offered(item)));
  }

  get offered(): Item[] {
    return this.items().filter((item) => this.#offered(item) > 0).map((item) => stackOf(item, this.#offered(item)));
  }

  get entries(): Offer['items'] {
    return this.items().filter((item) => this.#offered(item) > 0).map((item) => ({ id: item.id, count: this.#offered(item) }));
  }

  /** Takes over an offer as it is somewhere else. */
  load(entries: Offer['items'], credits: number): void {
    this.#counts = new Map(entries.map(({ id, count }) => [id, count]));
    this.#credits = credits;
  }

  get credits(): number {
    return Math.min(this.#credits, this.purse());
  }

  /** Puts up more of an item, or takes some back when `count` is negative. */
  add(id: number, count: number): void {
    const item = this.items().find((it) => it.id === id);
    if(!item) return;
    const total = Math.max(0, Math.min(this.#offered(item) + count, item.getStackSize()));
    if(total) this.#counts.set(id, total);
    else this.#counts.delete(id);
  }

  /** After everything comes nothing. */
  moreCredits(): void {
    this.#credits = this.credits >= this.purse() ? 0 : moreCredits(this.credits, this.purse());
  }

  /** After nothing comes everything. */
  fewerCredits(): void {
    this.#credits = this.credits === 1 ? 0 : fewerCredits(this.credits, this.purse());
  }
}
