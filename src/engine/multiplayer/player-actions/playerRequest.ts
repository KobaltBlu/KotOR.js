import { bool, i32, struct, text, u32 } from "@engine/multiplayer/wire/codec";
import type { CodecValue } from "@engine/multiplayer/wire/codec";

/** What another player asks. `serial` counts the requests, and is 0 when there is none. */
export const REQUEST = struct({ serial: u32, question: text(256) });
export type RequestLook = CodecValue<typeof REQUEST>;

/** Something that happened between players. `received` when this one was given something. */
export const PLAYER_NEWS = struct({ words: text(256), received: bool });
export type PlayerNews = CodecValue<typeof PLAYER_NEWS>;

/** Has a player pick the wager for a challenge to `player`. */
export const WAGER_PROMPT = struct({ player: i32, name: text(64) });
export type WagerPrompt = CodecValue<typeof WAGER_PROMPT>;

/**
 * The user-defined events with which a script has one player ask another for
 * something. Mods use them, so never renumber one.
 */
export const TRADE_EVENT = 21001;
export const PAZAAK_EVENT = 21002;
