import type { Item } from "@engine/module/Item";
import { list, struct, u32 } from "@engine/multiplayer/wire/codec";
import type { CodecValue } from "@engine/multiplayer/wire/codec";

/** How far a trade is, as one of the two sees it. Sent, so never renumber one. */
export enum TradeStage {
  None = 0,
  /** Has asked, and waits for the answer. */
  Asking = 1,
  /** Was asked. */
  Asked = 2,
  Trading = 3,
}

/** What a player does in a trade. Sent, so never renumber one. */
export enum TradeMove {
  Yes = 1,
  No = 2,
  /** Puts up something else than before. */
  Offer = 3,
  /** Agrees to both offers as they were at one revision. */
  Accept = 4,
  Leave = 5,
}

export const OFFERED_ITEMS = list(struct({ id: u32, count: u32 }), 1024);
/** `edit` counts this player's changes, so that they know which one an answer is about. */
export const TRADE_OFFER = struct({ edit: u32, items: OFFERED_ITEMS, credits: u32 });

export interface Offer {
  items: CodecValue<typeof OFFERED_ITEMS>;
  credits: number;
}

/** A trade as one of the two sees it. */
export interface TradeLook extends Offer {
  stage: TradeStage;
  /** Counts the trades, so that a new one is not taken for the last. */
  serial: number;
  partner: string;
  /** Goes up whenever either offer changes. */
  revision: number;
  /** The last of this player's changes that the host has seen. */
  edit: number;
  accepted: boolean;
  /** What the other puts up, and nothing else of theirs. */
  theirs: Item[];
  theirCredits: number;
  theyAccepted: boolean;
}

/** The same item, shown as a stack of this many. */
export const stackOf = (item: Item, stackSize: number): Item => Object.create(item, { stackSize: { value: stackSize, writable: true } });
