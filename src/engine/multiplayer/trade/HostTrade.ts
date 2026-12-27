import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { Item } from "@engine/module/Item";
import { withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import type { Order } from "@engine/multiplayer/orders/Order";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { unpackWork } from "@engine/multiplayer/orders/workOrders";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { shareItem } from "@engine/multiplayer/shared/sharedTopics";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { swapOffers, whatIsLeft } from "@engine/multiplayer/trade/swapOffers";
import { stackOf, TRADE_OFFER, TradeMove, TradeStage } from "@engine/multiplayer/trade/tradeTypes";
import type { Offer, TradeLook } from "@engine/multiplayer/trade/tradeTypes";
import type { ClientCombatModeCreature } from "@engine/combat/combatEngagement";
import { GameState } from "@engine/runtime/GameState";

/** Seconds until a question that nobody answers is taken back. */
const ANSWER_TIME = 60;

export interface TradeNews {
  words: string;
  /** This player was given something. */
  received: boolean;
}

type Fighter = ClientCombatModeCreature & { isDead(): boolean; combatData?: { combatState?: boolean } };

export interface TradeDesk {
  nameOf(player: number): string;
  bagOf(player: number): Bag | undefined;
  /** Everyone this player plays. Empty while they are not in the game. */
  charactersOf(player: number): Fighter[];
  /** The players are busy with something that is not a trade. */
  isPlayingPazaak(): boolean;
  tell(player: number, news: TradeNews): void;
}

interface Side {
  player: number;
  offer: Offer;
  /** The last change of theirs that is in the offer. */
  edit: number;
  /** The revision they agreed to. */
  accepted?: number;
}

/** The one who asked comes first. */
interface Trade {
  sides: [Side, Side];
  serial: number;
  isOpen: boolean;
  revision: number;
  module: unknown;
  until: number;
}

/** An enemy on the way to someone fights before they do. */
const isAttacked = (characters: readonly unknown[]): boolean => !!GameState.module?.area?.creatures.some((enemy: Fighter) => {
  const { combatData, combatRound } = enemy;
  return combatData?.combatState && !enemy.isDead() && !characters.includes(enemy)
    && [combatRound?.attackTarget, combatData.lastAttemptedAttackTarget, combatData.lastAttackTarget].some((target) => target && characters.includes(target));
});

const noTrade = (): TradeLook => ({
  stage: TradeStage.None, serial: 0, partner: '', revision: 0, edit: 0, items: [], credits: 0, accepted: false,
  theirs: [], theirCredits: 0, theyAccepted: false,
});

/**
 * On the host: every trade between two players. Things stay in their owner's
 * bag until both agree to the same revision of the two offers, and then all
 * of it changes hands at once.
 */
export class HostTrade {
  #trades: Trade[] = [];
  #count = 0;
  /** What scripts asked for while something else went on. */
  #waiting: { from: number; to: number; module: unknown }[] = [];

  constructor(private desk: TradeDesk, private now: () => number){}

  #of(player: number): Trade | undefined {
    return this.#trades.find(({ sides }) => sides.some((side) => side.player === player));
  }

  /** Why these two can't trade while things are as they are; empty when they can. */
  #hindrance(from: number, to: number): string {
    const both = [from, to].map((player) => this.desk.charactersOf(player));
    if(GameState.Mode === EngineMode.DIALOG || GameState.CutsceneManager.active) return 'Wait until the conversation is over';
    if(GameState.loadingModule || (GameState.Mode !== EngineMode.INGAME && GameState.Mode !== EngineMode.GUI)) return 'You can\'t trade right now';
    if(both.some((characters) => !characters.length)) return 'That player isn\'t here';
    if(this.desk.isPlayingPazaak()) return 'Wait until the game of Pazaak is over';
    if(both.flat().some((c) => c.combatData?.combatState) || isAttacked(both.flat())) return 'You can\'t trade during a fight';
    if(both.flat().some((c) => c.isDead())) return 'You can\'t trade while someone is down';
    return '';
  }

  /** Why `from` can't ask `to` now; empty when they can. */
  obstacle(from: number, to: number): string {
    const hindrance = this.#hindrance(from, to);
    if(hindrance) return hindrance;
    const own = this.#of(from);
    const theirs = this.#of(to);
    if(own && own === theirs && !own.isOpen){
      // Asking someone who has asked is as good as a yes.
      return own.sides[1].player === from ? '' : `Waiting for ${this.desk.nameOf(to)} to answer`;
    }
    if(own) return 'You are already trading';
    return theirs ? `${this.desk.nameOf(to)} is trading with someone else` : '';
  }

  ask(from: number, to: number): void {
    const why = this.obstacle(from, to);
    if(why) throw new OrderRefused(why);
    const known = this.#of(from);
    if(known){
      known.isOpen = true;
      return;
    }
    const side = (player: number): Side => ({ player, offer: { items: [], credits: 0 }, edit: 0 });
    this.#trades.push({
      sides: [side(from), side(to)], serial: ++this.#count, isOpen: false, revision: 1, module: GameState.module, until: this.now() + ANSWER_TIME,
    });
    this.desk.tell(from, { words: `You asked ${this.desk.nameOf(to)} to trade.`, received: false });
  }

  /** For a script. In a conversation it waits for the end of that. */
  askLater(from: number, to: number): void {
    if(!this.#waiting.some((w) => w.from === from && w.to === to)) this.#waiting.push({ from, to, module: GameState.module });
  }

  /** `words` are for each of the two; undefined for one who needs no telling. */
  #end(trade: Trade, words: (player: number, partner: string) => string | undefined, received: readonly boolean[] = [false, false]): void {
    this.#trades.splice(this.#trades.indexOf(trade), 1);
    trade.sides.forEach(({ player }, i) => {
      const text = words(player, this.desk.nameOf(trade.sides[1 - i].player));
      if(text) this.desk.tell(player, { words: text, received: received[i] });
    });
  }

  take(player: number, order: Order): void {
    const trade = this.#of(player);
    // It ended while this was on its way, and they are told of that anyway.
    if(!trade || trade.serial !== order.item) return;
    const own = trade.sides.find((side) => side.player === player)!;
    const isAsked = trade.sides[1] === own;
    switch(order.value as TradeMove){
      case TradeMove.Yes:
        if(isAsked) trade.isOpen = true;
        return;
      case TradeMove.No:
        if(isAsked && !trade.isOpen) this.#end(trade, (id, partner) => id === player ? undefined : `${partner} doesn't want to trade now.`);
        return;
      case TradeMove.Leave:
        this.#end(trade, (id, partner) => id === player ? undefined : `${partner} has left the trade.`);
        return;
      case TradeMove.Offer: {
        if(!trade.isOpen) return;
        const { edit, items, credits } = unpackWork(TRADE_OFFER, order.data);
        own.edit = edit;
        this.#change(trade, own, whatIsLeft({ bag: this.desk.bagOf(player), offer: { items, credits } }));
        return;
      }
      case TradeMove.Accept:
        if(!trade.isOpen || order.extra !== trade.revision) return;
        own.accepted = trade.revision;
        this.#finish(trade);
    }
  }

  /** Nobody is held to anything they agreed to before. */
  #change(trade: Trade, side: Side, offer: Offer): void {
    if(JSON.stringify(offer) === JSON.stringify(side.offer)) return;
    side.offer = offer;
    trade.revision++;
  }

  /** Something offered may have been used, sold or given away since. */
  #check(trade: Trade): void {
    for(const side of trade.sides) this.#change(trade, side, whatIsLeft({ bag: this.desk.bagOf(side.player), offer: side.offer }));
  }

  #finish(trade: Trade): void {
    this.#check(trade);
    const [a, b] = trade.sides;
    if(a.accepted !== trade.revision || b.accepted !== trade.revision) return;
    try{
      swapOffers({ bag: this.desk.bagOf(a.player), offer: a.offer }, { bag: this.desk.bagOf(b.player), offer: b.offer });
    }catch(e){
      console.error('A trade failed and was undone', e);
      this.#end(trade, () => 'The trade didn\'t work. You both still have your things.');
      return;
    }
    const isGift = ({ offer }: Side) => offer.items.length > 0 || offer.credits > 0;
    this.#end(trade, (_id, partner) => `You traded with ${partner}.`, [isGift(b), isGift(a)]);
  }

  /** Call every frame, also while an area loads. */
  update(): void {
    for(const trade of [...this.#trades]){
      const [a, b] = trade.sides;
      const why = trade.module !== GameState.module || GameState.loadingModule ? 'You are leaving the area' : this.#hindrance(a.player, b.player);
      if(why) this.#end(trade, () => `The trade is off. ${why}.`);
      else if(!trade.isOpen && this.now() >= trade.until) this.#end(trade, (id, partner) => id === a.player ? `${partner} didn't answer.` : undefined);
      else if(trade.isOpen) this.#check(trade);
    }
    if(!this.#waiting.length || GameState.CutsceneManager.active || GameState.Mode === EngineMode.DIALOG) return;
    for(const { from, to, module } of this.#waiting.splice(0)){
      if(module !== GameState.module) continue;
      const why = this.obstacle(from, to);
      if(why) this.desk.tell(from, { words: `${why}.`, received: false });
      else this.ask(from, to);
    }
  }

  /** Someone lost the connection or was removed. */
  left(player: number): void {
    const trade = this.#of(player);
    if(trade) this.#end(trade, (id, partner) => id === player ? undefined : `${partner} has left the trade.`);
  }

  /** What a player has put up: the items themselves, and how many of each. */
  #offeredBy({ player, offer }: Side): { item: Item; count: number }[] {
    const inventory = withBag(this.desk.bagOf(player), () => [...GameState.InventoryManager.inventory] as Item[]);
    return offer.items.flatMap(({ id, count }) => {
      const item = inventory.find((it) => it.id === id);
      return item ? [{ item, count }] : [];
    });
  }

  lookFor(player: number): TradeLook {
    const trade = this.#of(player);
    if(!trade) return noTrade();
    const seat = trade.sides[0].player === player ? 0 : 1;
    const own = trade.sides[seat];
    const other = trade.sides[1 - seat];
    return {
      stage: trade.isOpen ? TradeStage.Trading : seat === 0 ? TradeStage.Asking : TradeStage.Asked,
      serial: trade.serial, partner: this.desk.nameOf(other.player), revision: trade.revision, edit: own.edit,
      ...own.offer, accepted: own.accepted === trade.revision,
      theirs: this.#offeredBy(other).map(({ item, count }) => stackOf(item, count)),
      theirCredits: other.offer.credits, theyAccepted: other.accepted === trade.revision,
    };
  }

  topicFor(player: number): SharedTopic {
    const { theirs: _shown, ...rest } = this.lookFor(player);
    const other = this.#of(player)?.sides.find((side) => side.player !== player);
    const theirs = other ? this.#offeredBy(other) : [];
    return {
      key: 'trade', kind: SharedEvent.Trade,
      mark: `${JSON.stringify(rest)} ${theirs.map(({ item, count }) => `${item.id}x${count}`).join()}`,
      encode: (known) => encodeShared(SharedEvent.Trade, { ...rest, theirs: theirs.map(({ item, count }) => ({ ...shareItem(item, known), stack: count })) }),
    };
  }
}
