import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakHandSlots } from "@core/enums/minigames/PazaakHandSlots";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { PazaakTableSlots } from "@core/enums/minigames/PazaakTableSlots";
import type { IPazaakCard } from "@core/interface/minigames/IPazaakCard";
import type { IPazaakTable } from "@core/interface/minigames/IPazaakTable";
import { MSG_LOSE_MATCH, MSG_LOSE_SET, MSG_WIN_MATCH, MSG_WIN_SET } from "@engine/minigames/pazaakRules";
import { bool, i32, list, struct, text, u32, u8 } from "@engine/multiplayer/wire/codec";
import type { CodecValue } from "@engine/multiplayer/wire/codec";

/** How far a game of Pazaak is. Sent, so never renumber one. */
export enum PazaakStage {
  None = 0,
  PickingCards = 1,
  Playing = 2,
}

export enum PazaakRole {
  None = 0,
  Player = 1,
  Watcher = 2,
}

/** Main deck cards are sent as numbers from here on, side deck cards as themselves. */
const MAIN_DECK = 100;
/** Stands for any card the other side holds but does not show. */
const HIDDEN_CARD = PazaakCards.PLUS_1;

const card = struct({ card: u8, flipped: bool, value: i32, label: text(16) });
const hand = list(i32, PazaakHandSlots.MAX_SLOTS);
const table = struct({ points: i32, wins: u8, stand: bool, played: bool, cards: list(card, PazaakTableSlots.MAX_SLOTS), hand });

/** The table as one person sees it: a player always sits on the left. */
export const PAZAAK_BOARD = struct({
  stage: u8, role: u8,
  /** Counts the games, so that a new one is not taken for the last. */
  game: u32,
  names: list(text(64), 2),
  /** The characters of those who play, by object id. */
  players: list(u32, 2),
  maxWager: i32,
  /** What two players play for, when they were not asked about it before. */
  notice: text(128),
  wager: u32,
  /** How many of each card there are to pick from, and the side deck picked last time. */
  collection: list(u32, PazaakCards.MAX_CARDS), deck: list(i32, PazaakSideDeckSlots.MAX_SLOTS),
  turn: u8,
  /** Whose light is on, which stays when a side that stands is passed over. */
  light: u8, isSetOver: bool, state: i32, busy: bool, tables: list(table, 2),
});
export type PazaakBoard = CodecValue<typeof PAZAAK_BOARD>;
export type PazaakBoardTable = CodecValue<typeof table>;

/** What a player picked before the match. */
export const PAZAAK_CHOICES = struct({ wager: i32, deck: list(i32, PazaakSideDeckSlots.MAX_SLOTS) });

/** One moment in a match: a sound, or a box to read, by string number or in words. */
export const PAZAAK_NEWS = struct({ sound: text(32), message: u32, words: text(512) });

export interface PazaakCardSet {
  mainDeckCards: IPazaakCard[];
  sideDeckCards: IPazaakCard[];
}

function packCard(cards: PazaakCardSet, { cardId, name, flipped, playedValue, modifierLabel }: IPazaakCard): CodecValue<typeof card> {
  const main = cards.mainDeckCards.findIndex((other) => other.name === name);
  return { card: cardId ?? MAIN_DECK + main, flipped: !!flipped, value: playedValue ?? 0, label: modifierLabel };
}

/** `isOpen` when the person may see what is in this hand. */
export function packTable(cards: PazaakCardSet, from: IPazaakTable, isOpen: boolean): PazaakBoardTable {
  const played: CodecValue<typeof card>[] = [];
  for(let slot = 0; slot < PazaakTableSlots.MAX_SLOTS; slot++){
    const placed = from.cardArea.get(slot);
    if(placed) played.push(packCard(cards, placed));
  }
  const held = Array.from({ length: PazaakHandSlots.MAX_SLOTS }, (_, slot) => from.handCards.get(slot) ?? PazaakCards.INVALID);
  return {
    points: from.points, wins: from.winCount, stand: from.stand, played: from.handCardPlayed, cards: played,
    hand: isOpen ? held : held.map((id) => id === PazaakCards.INVALID ? id : HIDDEN_CARD),
  };
}

/** Which way a card in the hand is turned stays as the player at this screen has it. */
export function showTable(cards: PazaakCardSet, from: PazaakBoardTable, to: IPazaakTable): void {
  to.points = from.points;
  to.winCount = from.wins;
  to.stand = from.stand;
  to.handCardPlayed = from.played;
  for(let slot = 0; slot < PazaakTableSlots.MAX_SLOTS; slot++){
    const placed = from.cards[slot];
    const template = placed && (placed.card < MAIN_DECK ? cards.sideDeckCards[placed.card] : cards.mainDeckCards[placed.card - MAIN_DECK]);
    to.cardArea.set(slot, template
      ? { ...template, flipped: placed.flipped, playedValue: placed.value, modifierLabel: placed.label }
      : undefined as unknown as IPazaakCard);
  }
  for(let slot = 0; slot < PazaakHandSlots.MAX_SLOTS; slot++){
    const id = from.hand[slot] ?? PazaakCards.INVALID;
    if(to.handCards.get(slot) !== id){
      to.flipCards.set(slot, false);
      to.swapValueCards.set(slot, false);
    }
    to.handCards.set(slot, id);
  }
}

const OTHER_MESSAGES = new Map([
  [MSG_WIN_SET, MSG_LOSE_SET], [MSG_LOSE_SET, MSG_WIN_SET], [MSG_WIN_MATCH, MSG_LOSE_MATCH], [MSG_LOSE_MATCH, MSG_WIN_MATCH],
]);

/** What the player across the table is told when this one is told `strRef`. */
export function acrossMessage(strRef: number): number {
  return OTHER_MESSAGES.get(strRef) ?? strRef;
}

export function acrossSound(name: string): string {
  if(name.startsWith('mgs_win')) return name.replace('mgs_win', 'mgs_lose');
  return name.replace('mgs_lose', 'mgs_win');
}

/** Whether `deck` is a full side deck that can be made up from these cards. */
export function isDeckFrom(collection: readonly number[], deck: readonly number[]): boolean {
  if(deck.length !== PazaakSideDeckSlots.MAX_SLOTS) return false;
  const left = [...collection];
  return deck.every((id) => left[id] > 0 && left[id]-- > 0);
}

/** The game reads <...> in its text as a token to fill in, and names may hold anything. */
export function plain(words: string): string {
  return words.replace(/[<>]/g, '');
}

export function quitQuestion(wager: number): string {
  return wager > 0 ? `If you give up now, you lose your wager of ${wager} credits.\n\nGive up?` : '';
}

export function watchQuestion(player: string, opponent: string): string {
  return plain(`${player} is playing Pazaak against ${opponent}. Do you want to watch?`);
}
