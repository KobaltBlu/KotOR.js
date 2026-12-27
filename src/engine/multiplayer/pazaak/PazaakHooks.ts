import type { Creature } from "@engine/module/creature/Creature";

/** What a player does at the table. Sent, so never renumber one. */
export enum PazaakMove {
  /** The side deck and the wager are picked. */
  Ready = 1,
  /** Gives up: before the match for nothing, during it for the wager. */
  Quit = 2,
  PlayCard = 3,
  EndTurn = 4,
  Stand = 5,
  /** Has read the box that held up the match. */
  GoOn = 6,
  Watch = 7,
  StopWatching = 8,
}

/**
 * What the game's own Pazaak asks while a multiplayer game runs. There are no
 * hooks in a single-player game, which goes on as if this did not exist.
 * Whatever returns false leaves the matter to the game.
 */
export interface PazaakHooks {
  /** A script starts a game for `player`, or for the host when undefined. Returns true when it is not the host's alone. */
  started(player: Creature | undefined): boolean;
  /** This player's side deck is picked. */
  ready(): boolean;
  /** This player gives up before the match. */
  quit(): boolean;
  move(move: PazaakMove, hand?: number, flipped?: boolean, swapped?: boolean): boolean;
  /** The board on this screen only shows a match that is run somewhere else. */
  isShown(): boolean;
  /** What to ask this player before they give up during the match. Empty for the game's own words. */
  quitQuestion(): string;
  /** Nothing can be clicked now, whoever's turn it is. */
  isBusy(): boolean;
  isWatching(): boolean;
  /** Stops watching. False for someone who plays. */
  leave(): boolean;
  /** Who sits on the left and on the right. */
  names(): [string, string] | undefined;
  sound(name: string): boolean;
  message(strRef: number): boolean;
  /** The match is over and paid for. Returns true when its script was run. */
  over(): boolean;
  /** This player clicked someone. Returns true when that asked them whether to watch. */
  clicked(creature: Creature): boolean;
}
