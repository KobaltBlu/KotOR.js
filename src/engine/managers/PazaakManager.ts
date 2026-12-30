import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { GameState } from "@engine/runtime/GameState";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakHandSlots } from "@core/enums/minigames/PazaakHandSlots";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { PazaakTableSlots } from "@core/enums/minigames/PazaakTableSlots";
import { PazaakTurnMode } from "@core/enums/minigames/PazaakTurnMode";
import { PazaakTurnState } from "@core/enums/minigames/PazaakTurnState";
import { IPTPazaakCard } from "@core/interface/minigames/IPTPazaakCard";
import { IPazaakTable } from "@core/interface/minigames/IPazaakTable";
import { Creature } from "@engine/module/creature/Creature";
import { bagOf } from "@engine/multiplayer/bags/guestBags";
import { sharedPazaak, tellBagOwner } from "@engine/multiplayer/multiplayerRole";
import { PazaakMove } from "@engine/multiplayer/pazaak/PazaakHooks";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { PazaakConfig as PazaakConfig_TSL } from "@engine/games/tsl/minigames/pazaakConfig";
import { PazaakConfig as PazaakConfig_KOTOR } from "@engine/games/kotor/minigames/pazaakConfig";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { IPazaakCard } from "@core/interface/minigames/IPazaakCard";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import type { PazaakDeck } from "@engine/minigames/PazaakDeck";
import { pazaakSetOrMatchSfx } from "@engine/minigames/pazaakSfx";
import {
  applyBoardFlip,
  lastPlayedValue,
  previewBoardFlip,
  resolveSideCardDelta,
  playedCardLabel,
  sideCardDisplayLabel,
} from "@engine/minigames/pazaakSideCard";
import {
  clampPazaakMaxWager,
  isPazaakSideDeckComplete,
  pazaakSetResultMessage,
  pazaakWinnings,
} from "@engine/minigames/pazaakRules";
import {
  PazaakTutorial,
  PazaakTutorialAction,
  type PazaakHelp,
} from "@engine/minigames/PazaakTutorial";

/** Sentinel score for a busted total. */
const BUST = -1000000;
/** Copies of each main deck card (1..10) in the shuffled 40 card deck. */
const MAIN_DECK_COPIES = 4;

/** AI turn step results; each one is also the AI's next step. */
enum PazaakAIResult {
  DONE = 0,
  DRAW = 1,
  PLAY_SIDE = 2,
  STAND = 3,
  PASS = 4,
}

interface IPazaakSidecardPick {
  total: number;
  handIndex: number;
  flipped: boolean;
  swapped: boolean;
}

function isPlusMinusCard(cardId: number): boolean {
  return cardId >= PazaakCards.PLUS_MINUS_1 && cardId <= PazaakCards.PLUS_MINUS_6;
}

/**
 * Best (maximize) or lowest non-bust (minimize) total the AI can reach by playing
 * one side card from its hand. Plus/minus cards and the Tie Breaker are tried
 * negative first, then positive; an equal total only replaces a plus/minus pick.
 */
function findPotentialSidecardTotal(
  table: IPazaakTable,
  sideDeckCards: IPazaakCard[],
  maximize: boolean,
  isTSL: boolean
): IPazaakSidecardPick {
  const rawTotal = table.points;
  const pick: IPazaakSidecardPick = {
    total: rawTotal > 20 ? BUST : rawTotal,
    handIndex: -1,
    flipped: false,
    swapped: false,
  };
  let bestIsPlusMinus = false;

  for(let i = 0; i < PazaakHandSlots.MAX_SLOTS; i++){
    const cardId = table.handCards.get(i);
    if(cardId == undefined || cardId == PazaakCards.INVALID){
      continue;
    }
    const card = sideDeckCards[cardId];
    if(!card){ continue; }

    const options: { total: number; flipped: boolean; swapped: boolean }[] = [];
    if(cardId === PazaakCards.DOUBLE){
      options.push({ total: rawTotal + lastPlayedValue(table), flipped: false, swapped: false });
    }else if(cardId === PazaakCards.FLIP_2_AND_4){
      options.push({ total: previewBoardFlip(table, [2, 4]), flipped: false, swapped: false });
    }else if(cardId === PazaakCards.FLIP_3_AND_6){
      options.push({ total: previewBoardFlip(table, [3, 6]), flipped: false, swapped: false });
    }else if(cardId === PazaakCards.PLUS_MINUS_1_OR_2){
      options.push(potentialChangeTotal(card, cardId, table, maximize));
    }else if(isPlusMinusCard(cardId) || cardId === PazaakCards.TIE_BREAKER){
      for(const flipped of [true, false]){
        options.push({
          total: rawTotal + resolveSideCardDelta(card, cardId, flipped, false, table),
          flipped,
          swapped: false,
        });
      }
    }else{
      options.push({
        total: rawTotal + resolveSideCardDelta(card, cardId, false, false, table),
        flipped: false,
        swapped: false,
      });
    }

    for(const option of options){
      const total = option.total > 20 ? BUST : option.total;
      let take = false;
      if(maximize){
        take = total > pick.total;
      }else{
        take = total > BUST && (total < pick.total || (isTSL && pick.total === BUST));
      }
      if(!take && total === pick.total && bestIsPlusMinus){
        take = true;
      }
      if(take){
        pick.total = total;
        pick.handIndex = i;
        pick.flipped = option.flipped;
        pick.swapped = option.swapped;
        bestIsPlusMinus = isPlusMinusCard(cardId);
      }
    }
  }

  return pick;
}

/**
 * TSL ±1/±2 card: when maximizing take the first non-bust of +2, +1, -1, -2;
 * when minimizing always use -2.
 */
function potentialChangeTotal(
  card: IPazaakCard,
  cardId: number,
  table: IPazaakTable,
  maximize: boolean
): { total: number; flipped: boolean; swapped: boolean } {
  const order = maximize
    ? [
        { flipped: false, swapped: true },
        { flipped: false, swapped: false },
        { flipped: true, swapped: false },
        { flipped: true, swapped: true },
      ]
    : [{ flipped: true, swapped: true }];
  let result = { total: 0, ...order[0] };
  for(const option of order){
    result = {
      total: table.points + resolveSideCardDelta(card, cardId, option.flipped, option.swapped, table),
      ...option,
    };
    if(result.total <= 20){
      break;
    }
  }
  return result;
}

/**
 * [Sound Effects]
 * - mgs_playside
 * - mgs_drawmain
 * - mgs_loseset
 * - mgs_losematch
 * - mgs_winmatch
 * - mgs_winset
 * - mgs_warnbust
 */

enum PazaakActionType {
  WAIT = 0,
  DRAW_CARD = 1,
  PLAY_HAND_CARD = 2,
  PLAY_GUI_SOUND = 3,
  BEGIN_TURN = 4,
  END_TURN = 5,
  BEGIN_ROUND = 6,
  END_ROUND = 7,
  END_GAME = 8,
  AI_DETERMINE_MOVE = 9,
  SHOW_MESSAGE = 10,
  SET_OVER_HELP = 11
}

/** What the player may still do on their turn. */
export enum PazaakPlayerPhase {
  /** Not the player's turn, or it is ending. */
  CLOSED = 0,
  /** A card was drawn: play a hand card, end the turn or stand. */
  OPEN = 1,
  /** A hand card was played: end the turn or stand. */
  CARD_PLAYED = 2,
}

/** Seconds a button flashes after its action is taken. */
export const PAZAAK_FLASH_TIME = 0.8;
/** Seconds before a finished turn hands over. */
const TURN_END_WAIT = 0.4;

export interface IPazaakButtonFlash {
  /** Seconds left. */
  time: number;
  player: boolean;
}

enum PazaakActionPropertyType {
  STRING = 0,
  NUMBER = 1
}

interface IPazaakActionProperty {
  type: PazaakActionPropertyType;
  value: string | number;
}

interface IPazaakAction {
  type: PazaakActionType;
  tableIndex: number;
  properties: IPazaakActionProperty[];
}

interface IPazaakConfig {
  name: string;
  textures: {name: string, file: string}[];
  data: {
    rounds: number;
    mainDeckCards: IPazaakCard[];
    sideDeckCards: IPazaakCard[];
  }
}

export class PazaakManager {

  static Config: IPazaakConfig = PazaakConfig_TSL;
  static Wager: number = 100;
  /** Who a script started the game for, when that is a player on another machine. */
  static #starter?: Creature;
  static MinWager: number = 1;
  static MaxWager: number = 100;
  static EndScript: string = '';
  static EndScriptInstance: NWScriptInstance = undefined;
  static ShowTutorial: boolean = false;
  static Opponent: Creature = undefined;
  // static OpponentDeck: Map<PazaakSideDeckSlots, PazaakCards> = new Map<PazaakSideDeckSlots, PazaakCards>;
  static Cards: Map<PazaakCards, IPTPazaakCard> = new Map<PazaakCards, IPTPazaakCard>();
  // static SideDeck: Map<PazaakSideDeckSlots, PazaakCards> = new Map<PazaakSideDeckSlots, PazaakCards>;
  static Won: boolean = false;

  static TotalSideDeckCards: number = 0;
  static TotalMainDeckCards: number = 0;
  static WaitTimer: number = 0;
  static TargetPoints: number = 20;

  static PlayerSideDeck: Map<PazaakSideDeckSlots, PazaakCards> = new Map<PazaakSideDeckSlots, PazaakCards>();
  static OpponentSideDeck: Map<PazaakSideDeckSlots, PazaakCards> = new Map<PazaakSideDeckSlots, PazaakCards>();

  static TurnState: PazaakTurnState = PazaakTurnState.INVALID;

  static Tables: IPazaakTable[] = [
    {
      points: 0,
      winCount: 0,
      stand: false,
      turnState: PazaakTurnState.INVALID,
      cardArea: new Map<PazaakTableSlots, IPazaakCard>(),
      sideDeck: new Map<PazaakSideDeckSlots, PazaakCards>(),
      handCards: new Map<PazaakHandSlots, PazaakCards>(),
      handCardPlayed: false,
      flipCards: new Map<PazaakHandSlots, boolean>(),
      swapValueCards: new Map<PazaakHandSlots, boolean>(),
      tieBreaker: false
    },
    {
      points: 0,
      winCount: 0,
      stand: false,
      turnState: PazaakTurnState.INVALID,
      cardArea: new Map<PazaakTableSlots, IPazaakCard>(),
      sideDeck: new Map<PazaakSideDeckSlots, PazaakCards>(),
      handCards: new Map<PazaakHandSlots, PazaakCards>(),
      handCardPlayed: false,
      flipCards: new Map<PazaakHandSlots, boolean>(),
      swapValueCards: new Map<PazaakHandSlots, boolean>(),
      tieBreaker: false
    }
  ];

  static TurnMode: PazaakTurnMode = PazaakTurnMode.PLAYER;
  static Actions: IPazaakAction[] = [];
  static TargetWins: number = 3;
  static PlayerPhase: PazaakPlayerPhase = PazaakPlayerPhase.CLOSED;
  /** The side whose turn light is on; a side that already stands does not get it. */
  static TurnLight: PazaakTurnMode = PazaakTurnMode.PLAYER;
  /** The result of the set is known and shown. */
  static SetOver: boolean = false;
  /** The buttons flashing for an action just taken. */
  static ButtonFlashes: { endTurn?: IPazaakButtonFlash, stand?: IPazaakButtonFlash } = {};
  /** The player placed the wager; quitting TSL's setup screen then loses all of it. */
  static WagerPlaced: boolean = false;

  /** The setup screen's copy of the collection: cards not in its side deck. */
  static SetupCards: Map<PazaakCards, number> = new Map<PazaakCards, number>();
  /** The setup screen's side deck, kept once the match starts. */
  static SetupSideDeck: Map<PazaakSideDeckSlots, PazaakCards> = new Map<PazaakSideDeckSlots, PazaakCards>();

  /** Current step of the AI's turn (see PazaakAIResult). */
  static AIState: number = 0;

  /** Shuffled main deck, drawn from the end. Persists across sets until exhausted. */
  static MainDeck: IPazaakCard[] = [];
  static MainDeckIndex: number = -1;
  /** Another player has the second table, not the game. Only in multiplayer. */
  static IsVersus: boolean = false;
  /** TSL alternates who opens each set; the player opens the first. */
  static PlayerOpensNextSet: boolean = true;

  static get IsTSL(): boolean {
    return GameState.GameKey != GameEngineType.KOTOR;
  }

  static {
    PazaakManager.Initialize();
  }

  /**
   * Initialize the Pazaak manager
   */
  static Initialize(){
    console.log(`PazaakManager: Initializing`);

    /**
     * Pazaak Side Deck
     * - index 0-9: unset equals INVALID card (-1)
     * - the value of the card is the index of the card in the PazaakCards enum
     */
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      this.Tables[0].sideDeck.set(i, PazaakCards.INVALID);
    }

    this.Won = false;
    this.Actions = [];
  }

  /**
   * The cards and side deck of a new game: K1 gives two each of the first five
   * cards, TSL one each of the first ten. No side deck is picked yet. The
   * party table reset calls this, once the game being played is known.
   */
  static ResetCollection(){
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const kinds = isTSL ? 10 : 5;
    const copies = isTSL ? 1 : 2;
    for(let i = 0; i < PazaakCards.MAX_CARDS; i++){
      this.Cards.set(i, {
        card: i,
        count: (i < kinds) ? copies : 0
      });
    }
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      this.PlayerSideDeck.set(i, PazaakCards.INVALID);
    }
  }

  /**
   * @param player - who plays, when a script starts it for a player on another machine
   */
  static StartGame(player?: Creature){
    this.#starter = player;
    /**
     * Set the config based on the game engine
     */
    if(GameState.GameKey == GameEngineType.KOTOR){
      PazaakManager.Config = PazaakConfig_KOTOR;
    }else{
      PazaakManager.Config = PazaakConfig_TSL;
    }
    // The wager can never exceed the player's credits; with no credits there is
    // nothing to wager, so the wager screen is skipped.
    if(this.MaxWager > 0){
      this.MaxWager = clampPazaakMaxWager(this.MaxWager, this.getPlayerGold());
      this.Wager = this.MaxWager;
    }
    // A MaxWager of zero or less disables credits and the wager screen.
    if(this.MaxWager <= 0){
      this.MaxWager = 0;
      this.Wager = 0;
    }
    PazaakTutorial.reset();
    PazaakTutorial.setEnabled(!!this.ShowTutorial);
    this.TotalMainDeckCards = PazaakManager.Config.data.mainDeckCards.length;
    this.TotalSideDeckCards = PazaakManager.Config.data.sideDeckCards.length;
    this.Won = false;
    this.WagerPlaced = false;
    this.TurnMode = PazaakTurnMode.PLAYER;
    for(let j = 0; j < 2; j++){
      this.Tables[j].points = 0;
      this.Tables[j].winCount = 0;
      this.Tables[j].stand = false;
      this.Tables[j].tieBreaker = false;
      /**
       * Pazaak Card Area
       * - A pazaak table can have up to 9 cards on the table
       */
      for(let i = 0; i < PazaakTableSlots.MAX_SLOTS; i++){
        this.Tables[j].cardArea.set(i, undefined);
      }

      /**
       * Pazaak Side Deck
       * - index 0-9: unset equals INVALID card (-1)
       * - the value of the card is the index of the card in the PazaakCards enum
       */
      for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
        this.Tables[j].sideDeck.set(i, PazaakCards.INVALID);
      }
    }

    this.Actions = [];
    this.IsVersus = false;
    if(sharedPazaak()?.started(player)){
      return;
    }
    GameState.MenuManager.MenuPazaakSetup.open();
    this.playSound('gui_open');
  }

  /**
   * Set the opponent
   * @param creature - The creature to set
   */
  static SetOpponent(creature: Creature){
    this.Opponent = creature;
  }

  /**
   * Set the end script
   * @param script - The script to set
   */
  static SetEndScript(script: string){
    this.EndScript = script;
    try{
      this.EndScriptInstance = GameState.NWScript.Load(this.EndScript, true);
    }catch(e){
      console.error(`PazaakManager: Failed to load end script ${this.EndScript}: ${e}`);
    }
  }

  /**
   * Set the opponent's deck
   * @param deckIndex - The index of the deck to set
   */
  static SetOpponentDeck(deckIndex: number){
    const decks = GameState.SWRuleSet.pazaakDecks;
    // A negative deck index picks a random row from pazaakdecks.2da.
    if(deckIndex < 0 && decks.length){
      deckIndex = Math.floor(Math.random() * decks.length);
    }
    const deckConfig = decks[deckIndex] || decks[0];
    const deck = new Map<PazaakSideDeckSlots, PazaakCards>();
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      const card = deckConfig.cards[i];
      if(card == PazaakCards.INVALID){
        console.error(`PazaakManager: Invalid card modifier ${deckConfig.cards[i]} for deck ${deckIndex}`);
      }
      deck.set(i, card != PazaakCards.INVALID ? card : PazaakCards.PLUS_1);
    }
    this.OpponentSideDeck = deck;
  }

  /**
   * The card an item stands for. Card items number their pictures from the
   * +/- cards on, then +1 to +6 and -1 to -6; TSL adds five special cards.
   * @param modelVariation - The item's model variation
   */
  static CardFromModelVariation(modelVariation: number): PazaakCards {
    if(GameState.GameKey === GameEngineType.TSL && (modelVariation < 1 || modelVariation > 18)){
      switch(modelVariation){
        case 19: return PazaakCards.PLUS_MINUS_1_OR_2;
        case 20: return PazaakCards.DOUBLE;
        case 21: return PazaakCards.TIE_BREAKER;
        case 22: return PazaakCards.FLIP_2_AND_4;
        case 23: return PazaakCards.FLIP_3_AND_6;
        default: return PazaakCards.PLUS_1;
      }
    }
    return (modelVariation + 11) % 18;
  }

  /**
   * Add a card to the main deck
   * @param cardIndex - The index of the card to add
   * @param count - The number of cards to add
   * @returns true if the card was added, false otherwise
   */
  static AddCard(cardIndex: PazaakCards, count: number = 1){
    if(cardIndex <= PazaakCards.INVALID || cardIndex >= PazaakCards.MAX_CARDS){
      return false;
    }

    const card = this.Cards.get(cardIndex);
    card.count += count;
    return true;
  }

  /**
   * Remove a card from the main deck
   * @param cardIndex - The index of the card to remove
   * @param count - The number of cards to remove
   * @returns true if the card was removed, false otherwise
   */
  static RemoveCard(cardIndex: PazaakCards, count: number = 1){
    if(cardIndex <= PazaakCards.INVALID || cardIndex >= PazaakCards.MAX_CARDS){
      return false;
    }

    const card = this.Cards.get(cardIndex);
    card.count -= count;
    //If the card count is less than 0, set it to 0
    if(card.count <= 0){
      card.count = 0;
      return false;
    }
    return true;
  }

  /**
   * The setup screen opens on a copy: the party's counts include the cards in
   * its side deck, so those are taken out, and a slot whose card is no longer
   * owned is emptied.
   */
  static BeginSetup(){
    for(let i = 0; i < PazaakCards.MAX_CARDS; i++){
      this.SetupCards.set(i, this.Cards.get(i)?.count ?? 0);
    }
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      const card = this.PlayerSideDeck.get(i) ?? PazaakCards.INVALID;
      const left = this.SetupCards.get(card) ?? 0;
      if(left > 0){
        this.SetupCards.set(card, left - 1);
      }
      this.SetupSideDeck.set(i, left > 0 ? card : PazaakCards.INVALID);
    }
  }

  /** Keep the side deck chosen on the setup screen. */
  static CommitSetup(){
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      this.PlayerSideDeck.set(i, this.SetupSideDeck.get(i) ?? PazaakCards.INVALID);
    }
  }

  /**
   * Put a card in a side deck slot on the setup screen; the card it replaces
   * goes back to the available ones.
   * @param card - The card to move
   * @param sideDeckIndex - The slot it goes in
   */
  static MoveCardToSideDeck(card: PazaakCards, sideDeckIndex: number){
    const left = this.SetupCards.get(card) ?? 0;
    if(left <= 0){ return; }
    this.SetupCards.set(card, left - 1);
    this.MoveSideDeckCardToMainDeck(sideDeckIndex);
    this.SetupSideDeck.set(sideDeckIndex, card);
  }

  /**
   * Empty a side deck slot on the setup screen.
   * @param sideDeckIndex - The slot to empty
   */
  static MoveSideDeckCardToMainDeck(sideDeckIndex: number){
    const card = this.SetupSideDeck.get(sideDeckIndex);
    if(card != undefined && card != PazaakCards.INVALID){
      this.SetupCards.set(card, (this.SetupCards.get(card) ?? 0) + 1);
    }
    this.SetupSideDeck.set(sideDeckIndex, PazaakCards.INVALID);
  }

  /** Swap two side deck slots on the setup screen. */
  static SwapSideDeckCards(a: number, b: number){
    const card = this.SetupSideDeck.get(a);
    this.SetupSideDeck.set(a, this.SetupSideDeck.get(b));
    this.SetupSideDeck.set(b, card);
  }

  /**
   * True once all ten slots of the setup screen's side deck hold a card.
   */
  static IsSideDeckComplete(): boolean {
    return isPazaakSideDeckComplete(this.SetupSideDeck);
  }

  /**
   * Increase the wager
   * @param amount - The amount to increase the wager by
   */
  static IncreaseWager(amount: number = 1){
    this.Wager += amount;
    if(this.Wager > this.MaxWager){
      this.Wager = this.MaxWager;
    }
  }

  /**
   * Decrease the wager
   * @param amount - The amount to decrease the wager by
   */
  static DecreaseWager(amount: number = 1){
    this.Wager -= amount;
    if(this.Wager < this.MinWager){
      this.Wager = this.MinWager;
    }
  }

  /**
   * Cancel the Pazaak game from the wager/setup screen.
   */
  static CancelPazaak(){
    if(GameState.MenuManager?.MenuPazaakWager?.bVisible){
      GameState.MenuManager.MenuPazaakWager.close();
    }
    if(GameState.MenuManager?.MenuPazaakSetup?.bVisible){
      GameState.MenuManager.MenuPazaakSetup.close();
    }
    if(sharedPazaak()?.quit()){
      return;
    }
    // Quitting before the match starts counts as a loss and still reports back
    // through the end script. It is free in K1; TSL takes the wager, which is a
    // single credit until the player has placed one.
    this.payForQuitting();
    this.runEndScript();
  }

  /** What it costs to quit before the match has begun. */
  static payForQuitting(){
    this.Won = false;
    if(this.IsTSL){
      this.settleWager(this.WagerPlaced ? this.Wager : 1);
    }
  }

  /** Who bets and gets paid. */
  static getBettor(): Creature | undefined {
    return this.#starter ?? GameState.PartyManager?.Player;
  }

  /** Their credits (0 when there is no player). */
  static getPlayerGold(): number {
    const player = this.getBettor();
    return player ? Math.max(player.getGold() | 0, 0) : 0;
  }

  /**
   * Pay out or collect a wager. A game without a wager (MaxWager of zero or
   * less) leaves the player's credits alone.
   */
  static settleWager(wager: number){
    const player = this.getBettor();
    if(!player || this.MaxWager <= 0 || wager <= 0){ return; }
    const winnings = pazaakWinnings(this.Won, wager, player.getGold());
    if(winnings !== 0){
      player.addGold(winnings, false);
      if(!tellBagOwner(bagOf(player), StatusUpdate.CREDITS, winnings)) GameState.StatusSummaryManager?.UpdateStatus(StatusUpdate.CREDITS, winnings);
    }
  }

  /**
   * Run the PlayPazaak end script. It runs with no caller (OBJECT_SELF is
   * invalid), as in the original game; GetLastPazaakResult reports the result.
   */
  static runEndScript(){
    if(this.EndScriptInstance){
      this.EndScriptInstance.run(undefined);
    }
    this.playSound('gui_close');
  }

  /** Whether a person has this table, rather than the game. */
  static IsPlayed(tableIndex: number): boolean {
    return tableIndex == PazaakTurnMode.PLAYER || this.IsVersus;
  }

  static ProcessActionQueue(delta: number){
    if(this.Actions.length == 0){
      return;
    }

    const action = this.Actions[0];
    let actionStatus: ActionStatus = ActionStatus.IN_PROGRESS;
    /**
     * Wait for a specified amount of time
     */
    if(action.type == PazaakActionType.WAIT){
      let time = (action.properties[1].value as number) || 0;
      time += delta;
      action.properties[1].value = time;
      if(time >= (action.properties[0].value as number)){
        actionStatus = ActionStatus.COMPLETE;
      }
    }
    /**
     * Play a GUI sound
     */
    else if(action.type == PazaakActionType.PLAY_GUI_SOUND){
      this.playSound(this.GetActionPropertyAsString(0, 0));
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * Begin the round
     */
    else if(action.type == PazaakActionType.BEGIN_ROUND){
      // K1: the player always opens. TSL: the opener alternates every set, as it does between two players.
      let opener = PazaakTurnMode.PLAYER;
      if(this.IsTSL || this.IsVersus){
        opener = this.PlayerOpensNextSet ? PazaakTurnMode.PLAYER : PazaakTurnMode.OPPONENT;
        this.PlayerOpensNextSet = !this.PlayerOpensNextSet;
      }
      console.log(`PazaakManager: Begin round... ${opener == PazaakTurnMode.PLAYER ? 'Player' : 'Opponent'} starts first.`);
      this.TurnMode = opener;
      this.SetOver = false;
      this.PlayerPhase = PazaakPlayerPhase.CLOSED;
      PazaakTutorial.beginSet();
      for(let i = 0; i < this.Tables.length; i++){
        this.Tables[i].points = 0;
        this.Tables[i].stand = false;
        this.Tables[i].tieBreaker = false;
        this.Tables[i].handCardPlayed = false;
        for(let j = 0; j < PazaakTableSlots.MAX_SLOTS; j++){
          this.Tables[i].cardArea.set(j, undefined);
        }
      }
      if(!this.IsPlayed(opener)){
        // An opponent who opens the set just starts playing.
        this.AIState = 0;
        this.AddActionFront(opener, PazaakActionType.AI_DETERMINE_MOVE, [opener]);
      }else{
        this.AddActionFront(opener, PazaakActionType.BEGIN_TURN, [opener]);
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * Begin the turn
     */
    else if(action.type == PazaakActionType.BEGIN_TURN){
      const tableIndex = this.GetActionPropertyAsNumber(0, 0);
      console.log(`PazaakManager: Begin turn ${tableIndex == 0 ? `Player` : `Opponent`}`);
      const table = this.Tables[tableIndex];
      table.handCardPlayed = false;
      if(table.stand){
        // A side that stands is passed over without a word.
        this.AddActionFront(tableIndex, PazaakActionType.END_TURN, [tableIndex, 1, 1]);
      }else{
        this.TurnLight = tableIndex;
        this.playSound('mgs_startturn');
        if(!this.IsPlayed(tableIndex)){
          // The AI's turn always starts with its draw step.
          this.AIState = 0;
          this.AddActionFront(tableIndex, PazaakActionType.AI_DETERMINE_MOVE, [tableIndex]);
        }else{
          this.AddActionFront(tableIndex, PazaakActionType.DRAW_CARD, [tableIndex]);
        }
        this.AddActionFront(tableIndex, PazaakActionType.WAIT, [this.IsTSL ? 0.1 : 0.4, 0]);
        if(!this.IsPlayed(tableIndex)){
          this.queueTutorialHelp(PazaakTutorial.beginEnemyTurnHelpIfNeeded());
        }
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * End the turn
     * end early if the player busted
     * if it was the players turn, begin the opponent's turn
     * else end the round
     */
    else if(action.type == PazaakActionType.END_TURN){
      const tableIndex = this.GetActionPropertyAsNumber(0, 0);
      const bStanding = this.GetActionPropertyAsNumber(0, 1) == 1;
      console.log(`PazaakManager: End turn ${tableIndex == 0 ? 'Player' : 'Opponent'} [${bStanding ? 'standing' : 'not standing'}]`);
      const table = this.Tables[tableIndex];
      // Standing is permanent for the rest of the set; ending a turn never clears it.
      if(bStanding){
        table.stand = true;
      }

      const passedOver = this.GetActionPropertyAsNumber(0, 2) == 1;
      this.PlayerPhase = PazaakPlayerPhase.CLOSED;
      if(tableIndex == PazaakTurnMode.PLAYER && !passedOver){
        this.queueTutorialHelp(PazaakTutorial.beginPlayerTotalHelp(table.points));
      }

      if(table.stand){
        this.TurnState = PazaakTurnState.STAND;
      }else{
        this.TurnState = PazaakTurnState.END_TURN;
      }

      // A bust forces both sides to stand so the set resolves immediately.
      const playerPoints = this.Tables[0].points;
      const opponentPoints = this.Tables[1].points;
      if(playerPoints > this.TargetPoints || opponentPoints > this.TargetPoints){
        this.Tables[0].stand = true;
        this.Tables[1].stand = true;
      }
      if(this.Tables[0].stand && this.Tables[1].stand){
        this.AddAction(this.TurnMode, PazaakActionType.END_ROUND);
      }else{
        //if the players are not tied or both busted or both stood, begin the next turn
        if(this.TurnMode == PazaakTurnMode.PLAYER){
          this.TurnMode = PazaakTurnMode.OPPONENT;
          this.AddAction(this.TurnMode, PazaakActionType.BEGIN_TURN, [PazaakTurnMode.OPPONENT]);
        }else{
          this.TurnMode = PazaakTurnMode.PLAYER;
          this.AddAction(this.TurnMode, PazaakActionType.BEGIN_TURN, [PazaakTurnMode.PLAYER]);
        }
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * End the round
     * queue up the next round or end the game
     */
    else if(action.type == PazaakActionType.END_ROUND){
      //calculate the result of the round
      const playerPoints = this.Tables[PazaakTurnMode.PLAYER].points;
      const opponentPoints = this.Tables[PazaakTurnMode.OPPONENT].points;
      console.log(`PazaakManager: End round ${playerPoints} - ${opponentPoints}`);
      // -1 tied, 0 player wins, 1 opponent wins
      const result = this.determineSetWinner();

      // Bump the score and play the set/match sound as the result box opens.
      // The match-deciding set says "match" rather than "set"; a tie has no sound.
      let winCountAfter = 0;
      this.SetOver = true;
      if(result != -1){
        winCountAfter = ++this.Tables[result].winCount;
        this.playSound(pazaakSetOrMatchSfx(
          result == PazaakTurnMode.PLAYER ? 'player' : 'opponent', winCountAfter, this.TargetWins
        ));
      }

      // The help and what comes next wait until the result box is closed.
      const matchOver = winCountAfter >= this.TargetWins;
      this.AddAction(this.TurnMode, PazaakActionType.SET_OVER_HELP, [matchOver ? 1 : 0]);
      if(matchOver){
        this.AddAction(this.TurnMode, PazaakActionType.END_GAME, [result]);
      }else{
        this.AddAction(this.TurnMode, PazaakActionType.BEGIN_ROUND);
      }
      const message = pazaakSetResultMessage(result, winCountAfter, this.TargetWins);
      if(!sharedPazaak()?.message(message)){
        GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
        GameState.MenuManager.InGameConfirm.fromStringRef(message);
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    else if(action.type == PazaakActionType.SET_OVER_HELP){
      const matchOver = this.GetActionPropertyAsNumber(0, 0) == 1;
      this.queueTutorialHelp(matchOver ? PazaakTutorial.beginMatchOverHelp() : PazaakTutorial.beginNextSetHelp());
      actionStatus = ActionStatus.COMPLETE;
    }
    else if(action.type == PazaakActionType.END_GAME){
      const winner = this.GetActionPropertyAsNumber(0, 0);
      this.Won = winner == PazaakTurnMode.PLAYER;
      this.settleWager(this.Wager);
      if(!sharedPazaak()?.over()){
        GameState.MenuManager.MenuPazaakGame.close();
        this.runEndScript();
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * Draw a random card from the main deck
     */
    else if(action.type == PazaakActionType.DRAW_CARD){
      this.TurnState = PazaakTurnState.DRAW_CARD;
      const tableIndex = this.GetActionPropertyAsNumber(0, 0);
      const table = this.Tables[tableIndex];
      console.log(`PazaakManager: Draw card ${tableIndex == 0 ? 'Player' : 'Opponent'}`);

      this.addGameCard(table, this.drawMainDeckCard());
      this.playSound('mgs_drawmain');

      // A bust does not end the set on its own: the player may still recover with a
      // side card, and the set resolves once the turn ends.
      if(table.points > this.TargetPoints){
        this.playSound('mgs_warnbust');
      }

      if(this.IsPlayed(tableIndex)){
        this.PlayerPhase = PazaakPlayerPhase.OPEN;
        const standing = table.stand;
        if(!standing){
          this.applyPlayerLeadStand(tableIndex);
        }
        if(table.stand){
          this.AddActionFront(tableIndex, PazaakActionType.END_TURN, [tableIndex, 1]);
        }
        // Reaching 20 or filling the board holds a moment; taking the lead does not.
        if(standing){
          this.AddActionFront(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
          if(!this.IsTSL){
            this.flashButton('stand', tableIndex == PazaakTurnMode.PLAYER);
          }
        }
        this.queueTutorialHelp(PazaakTutorial.beginDrawnCardHelpIfNeeded());
      }else{
        this.waitForOpponent();
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * Play a hand card
     */
    else if(action.type == PazaakActionType.PLAY_HAND_CARD){
      this.TurnState = PazaakTurnState.PLAY_HAND_CARD;
      const tableIndex = this.GetActionPropertyAsNumber(0, 0);
      const handIndex = this.GetActionPropertyAsNumber(0, 1);
      const flipped = this.GetActionPropertyAsNumber(0, 2) == 1;
      const swapped = this.GetActionPropertyAsNumber(0, 3) == 1;
      console.log(`PazaakManager: Play hand card ${tableIndex == 0 ? 'Player' : 'Opponent'} ${handIndex} ${flipped ? 'flipped' : 'not flipped'} ${swapped ? 'swapped' : ''}`);

      const table = this.Tables[tableIndex];
      if(this.placeHandCard(tableIndex, handIndex, flipped, swapped)){
        this.playSound('mgs_playside');
      }

      if(this.IsPlayed(tableIndex)){
        // Played from the tutorial's warning, a card takes effect without the wait.
        const warned = this.GetActionPropertyAsNumber(0, 4) == 1;
        this.PlayerPhase = PazaakPlayerPhase.CARD_PLAYED;
        if(!warned && !table.stand){
          this.applyPlayerLeadStand(tableIndex);
        }
        // A player who reaches 20, fills the board, or (TSL) takes the lead over a
        // standing opponent stands automatically.
        if(table.stand){
          this.AddActionFront(tableIndex, PazaakActionType.END_TURN, [tableIndex, 1]);
        }
        if(!warned){
          this.AddActionFront(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
        }
      }else{
        this.waitForOpponent();
      }

      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * AI determines its next move.
     */
    else if(action.type == PazaakActionType.AI_DETERMINE_MOVE){
      console.log(`PazaakManager: AI determining move (state ${this.AIState})...`);
      const tableIndex = PazaakTurnMode.OPPONENT;
      const decision = this.playAITurn(this.AIState);
      this.AIState = decision.code;

      switch(decision.code){
        case PazaakAIResult.DRAW:
          this.AddActionFront(tableIndex, PazaakActionType.AI_DETERMINE_MOVE, [tableIndex]);
          this.AddActionFront(tableIndex, PazaakActionType.DRAW_CARD, [tableIndex]);
          break;
        case PazaakAIResult.PLAY_SIDE:
          this.AddActionFront(tableIndex, PazaakActionType.AI_DETERMINE_MOVE, [tableIndex]);
          this.AddActionFront(tableIndex, PazaakActionType.PLAY_HAND_CARD, [
            tableIndex,
            decision.handIndex,
            decision.flipped ? 1 : 0,
            decision.swapped ? 1 : 0
          ]);
          break;
        case PazaakAIResult.STAND:
          this.Tables[tableIndex].stand = true;
          this.playSound('gui_click');
          if(!this.IsTSL){
            this.flashButton('stand', false);
          }
          this.AddActionFront(tableIndex, PazaakActionType.END_TURN, [tableIndex, 1]);
          this.AddActionFront(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
          break;
        case PazaakAIResult.PASS:
          this.playSound('gui_click');
          this.flashButton('endTurn', false);
          this.AddActionFront(tableIndex, PazaakActionType.END_TURN, [tableIndex, 0]);
          this.AddActionFront(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
          break;
        case PazaakAIResult.DONE:
        default:
          break;
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    /**
     * Show a message
     */
    else if(action.type == PazaakActionType.SHOW_MESSAGE){
      const tlkId = this.GetActionPropertyAsNumber(0, 0);
      if(!sharedPazaak()?.message(tlkId)){
        GameState.MenuManager.InGameConfirm.fromStringRef(tlkId);
      }
      actionStatus = ActionStatus.COMPLETE;
    }
    if(actionStatus == ActionStatus.COMPLETE){
      this.Actions.splice(this.Actions.indexOf(action), 1);
    }
  }

  static playSound(name: string){
    if(sharedPazaak()?.sound(name)) return;
    GameState.guiAudioEmitter?.playSoundFireAndForget(name);
  }

  /** Hold the opponent's card on the table a moment before its next step. */
  private static waitForOpponent(){
    const tableIndex = PazaakTurnMode.OPPONENT;
    this.AddActionFront(tableIndex, PazaakActionType.WAIT, [this.IsTSL ? 0.2 : 0.8, 0]);
    this.queueTutorialHelp(PazaakTutorial.beginTwentyHelp(this.Tables[tableIndex].points));
  }

  static flashButton(button: 'endTurn' | 'stand', player: boolean){
    this.ButtonFlashes[button] = { time: PAZAAK_FLASH_TIME, player };
  }

  static updateButtonFlashes(delta: number){
    for(const button of ['endTurn', 'stand'] as const){
      const flash = this.ButtonFlashes[button];
      if(flash && (flash.time -= delta) < 0){
        this.ButtonFlashes[button] = undefined;
      }
    }
  }

  /** The player may play a hand card now. */
  static canPlayHandCard(): boolean {
    return !sharedPazaak()?.isBusy() && this.mayPlayHandCard(PazaakTurnMode.PLAYER);
  }

  /** The player may end the turn or stand now. */
  static canEndTurn(): boolean {
    return !sharedPazaak()?.isBusy() && this.mayEndTurn(PazaakTurnMode.PLAYER);
  }

  /** Whoever has this table may play a hand card now. */
  static mayPlayHandCard(tableIndex: number): boolean {
    return this.PlayerPhase == PazaakPlayerPhase.OPEN && this.mayEndTurn(tableIndex);
  }

  /** Whoever has this table may end the turn or stand now. */
  static mayEndTurn(tableIndex: number): boolean {
    if(this.IsVersus && this.TurnMode != tableIndex){ return false; }
    return this.PlayerPhase != PazaakPlayerPhase.CLOSED && !this.Tables[tableIndex].stand;
  }

  /**
   * Move a hand card to the board and apply what it does.
   * @returns false when there is no such card or no room for it
   */
  private static placeHandCard(tableIndex: number, handIndex: number, flipped: boolean, swapped: boolean): boolean {
    const table = this.Tables[tableIndex];
    const cardIndex = table.handCards.get(handIndex);
    const template = this.Config.data.sideDeckCards[cardIndex];
    if(!template || this.getFirstEmptySlot(table) < 0){
      return false;
    }
    // Flip specials act on the board before the flip card itself is placed.
    if(cardIndex === PazaakCards.FLIP_2_AND_4){
      applyBoardFlip(table, [2, 4]);
    }else if(cardIndex === PazaakCards.FLIP_3_AND_6){
      applyBoardFlip(table, [3, 6]);
    }

    const delta = resolveSideCardDelta(template, cardIndex, flipped, swapped, table);
    if(cardIndex === PazaakCards.TIE_BREAKER){
      table.tieBreaker = true;
    }

    this.addGameCard(table, {
      ...template,
      flipped,
      cardId: cardIndex,
      playedValue: delta,
      modifierLabel: playedCardLabel(template, cardIndex, flipped, delta)
    });
    table.handCards.set(handIndex, PazaakCards.INVALID);
    table.flipCards.set(handIndex, false);
    table.swapValueCards.set(handIndex, false);
    table.handCardPlayed = true;
    return true;
  }

  static GetActionPropertyAsString(actionIndex: number, propertyIndex: number): string {
    return this.Actions[actionIndex].properties[propertyIndex].value as string;
  }

  static GetActionPropertyAsNumber(actionIndex: number, propertyIndex: number): number {
    const prop = this.Actions[actionIndex]?.properties?.[propertyIndex];
    if(!prop){ return 0; }
    return prop.value as number;
  }

  //-----------------//
  // Turn Management //
  //-----------------//

  static BuildAction(tableIndex: number, actionType: PazaakActionType, properties: any[] = []){
    const props: IPazaakActionProperty[] = [];
    for(let i = 0; i < properties.length; i++){
      let type = typeof properties[i] === 'string' ? PazaakActionPropertyType.STRING : PazaakActionPropertyType.NUMBER;
      props.push({
        type: type,
        value: properties[i]
      });
    }
    return {
      type: actionType,
      tableIndex: tableIndex,
      properties: props
    };
  }

  static AddAction(tableIndex: number, actionType: PazaakActionType, properties: any[] = []){
    const action = this.BuildAction(tableIndex, actionType, properties);
    this.Actions.push(action);
  }

  static AddActionFront(tableIndex: number, actionType: PazaakActionType, properties: any[] = []){
    const action = this.BuildAction(tableIndex, actionType, properties);
    this.Actions.unshift(action);
  }

  static ClearActions(){
    this.Actions = [];
  }

  /**
   * One step of the AI's turn. Steps: 0 draw, 1 consider a side card after the draw,
   * 2 decide to stand or pass, 3/4 the turn is over.
   */
  static playAITurn(aiState: number): { code: number; handIndex: number; flipped: boolean; swapped: boolean } {
    const ai = this.Tables[PazaakTurnMode.OPPONENT];
    const player = this.Tables[PazaakTurnMode.PLAYER];
    const sideCards = this.Config.data.sideDeckCards;
    const isTSL = this.IsTSL;
    const result = (code: PazaakAIResult, pick?: IPazaakSidecardPick) => ({
      code,
      handIndex: pick ? pick.handIndex : -1,
      flipped: pick ? pick.flipped : false,
      swapped: pick ? pick.swapped : false,
    });

    let playerTotal = player.points;
    if(playerTotal > 20){
      playerTotal = BUST;
      player.stand = true;
    }

    switch(aiState){
      case 0:
        if(ai.stand){
          return result(PazaakAIResult.DONE);
        }
        return result(PazaakAIResult.DRAW);

      case 1: {
        const aiRaw = ai.points;
        const earlySets = (player.winCount + 1) < 3;
        // Already ahead of a standing player (TSL also stands on a full board).
        if(
          player.stand &&
          ((playerTotal < aiRaw && aiRaw < 21) || (isTSL && this.getCardsPlayed(ai) > 8))
        ){
          return result(PazaakAIResult.STAND);
        }

        const minSide = findPotentialSidecardTotal(ai, sideCards, false, isTSL);
        const maxSide = findPotentialSidecardTotal(ai, sideCards, true, isTSL);

        if(
          maxSide.total > 17 &&
          playerTotal <= maxSide.total &&
          (maxSide.total > 19 || (maxSide.total > 18 && minSide.total > 11) || minSide.total > 13) &&
          maxSide.handIndex >= 0
        ){
          return result(PazaakAIResult.PLAY_SIDE, maxSide);
        }

        if(aiRaw > 20){
          if(earlySets && playerTotal > 17 && maxSide.total < playerTotal){
            return result(PazaakAIResult.PASS);
          }
          if(maxSide.handIndex >= 0){
            return result(PazaakAIResult.PLAY_SIDE, maxSide);
          }
        }
      }
      // falls through to the stand / pass decision
      case 2: {
        const aiCmp = ai.points > 20 ? BUST : ai.points;
        if(player.stand && aiCmp < playerTotal){
          return result(PazaakAIResult.PASS);
        }
        if(aiCmp < 18){
          const minSide = findPotentialSidecardTotal(ai, sideCards, false, isTSL);
          if(minSide.total < 16){
            return result(PazaakAIResult.PASS);
          }
        }
        return result(PazaakAIResult.STAND);
      }

      case 3:
      case 4:
        return result(PazaakAIResult.DONE);

      default:
        return result(PazaakAIResult.PASS);
    }
  }

  //------------//
  // Card Rules //
  //------------//

  /**
   * Build and shuffle the 40 card main deck (four of each card 1..10).
   */
  static ShuffleMainDeck(){
    const templates = this.Config.data.mainDeckCards;
    const deck: IPazaakCard[] = [];
    for(let copy = 0; copy < MAIN_DECK_COPIES; copy++){
      for(let i = 0; i < templates.length; i++){
        deck.push(templates[i]);
      }
    }
    for(let i = deck.length - 1; i > 0; i--){
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    this.MainDeck = deck;
    this.MainDeckIndex = deck.length - 1;
  }

  /**
   * Draw the next main deck card, reshuffling a fresh deck once it runs out.
   */
  static drawMainDeckCard(): IPazaakCard {
    if(this.MainDeckIndex < 0 || !this.MainDeck.length){
      this.ShuffleMainDeck();
    }
    const template = this.MainDeck[this.MainDeckIndex--];
    return {
      ...template,
      flipped: false,
      playedValue: template.modifier[0],
    };
  }

  static getFirstEmptySlot(table: IPazaakTable): number {
    for(let i = 0; i < PazaakTableSlots.MAX_SLOTS; i++){
      if(table.cardArea.get(i) == undefined){
        return i;
      }
    }
    return -1;
  }

  static getCardsPlayed(table: IPazaakTable): number {
    let count = 0;
    for(let i = 0; i < PazaakTableSlots.MAX_SLOTS; i++){
      if(table.cardArea.get(i) != undefined){
        count++;
      }
    }
    return count;
  }

  /**
   * Place a card in the first open board slot. Reaching exactly 20 or filling the
   * ninth slot makes that side stand automatically.
   * @returns the slot used, or -1 if the board was full
   */
  static addGameCard(table: IPazaakTable, card: IPazaakCard): number {
    const slot = this.getFirstEmptySlot(table);
    if(slot >= 0){
      table.cardArea.set(slot, card);
      table.points += card.playedValue ?? card.modifier[0];
    }
    if(slot < 0 || slot >= PazaakTableSlots.MAX_SLOTS - 1 || table.points == this.TargetPoints){
      table.stand = true;
    }
    return slot;
  }

  /**
   * TSL: once the opponent is standing, a player who moves ahead while still
   * under 20 stands automatically.
   */
  static applyPlayerLeadStand(tableIndex: number = PazaakTurnMode.PLAYER){
    if(!this.IsTSL){ return; }
    const player = this.Tables[tableIndex];
    const opponent = this.Tables[1 - tableIndex];
    if(
      opponent.stand &&
      opponent.points < player.points &&
      opponent.points > BUST &&
      player.points < this.TargetPoints &&
      opponent.points < this.TargetPoints
    ){
      player.stand = true;
    }
  }

  /**
   * Decide a set once both sides stand. Busts score lowest; the higher total wins.
   * TSL adds two rules: filling all nine slots without busting beats an opponent
   * who did not, and on equal totals a lone Tie Breaker wins.
   * @returns -1 tie, 0 player wins, 1 opponent wins
   */
  static determineSetWinner(): number {
    const player = this.Tables[PazaakTurnMode.PLAYER];
    const opponent = this.Tables[PazaakTurnMode.OPPONENT];
    const pScore = player.points > this.TargetPoints ? BUST : player.points;
    const oScore = opponent.points > this.TargetPoints ? BUST : opponent.points;

    if(this.IsTSL){
      const pFull = this.getCardsPlayed(player) == PazaakTableSlots.MAX_SLOTS;
      const oFull = this.getCardsPlayed(opponent) == PazaakTableSlots.MAX_SLOTS;
      if(pFull && !oFull && pScore != BUST){
        return PazaakTurnMode.PLAYER;
      }
      if(oFull && !pFull && oScore != BUST){
        return PazaakTurnMode.OPPONENT;
      }
    }

    if(pScore > oScore){
      return PazaakTurnMode.PLAYER;
    }
    if(oScore > pScore){
      return PazaakTurnMode.OPPONENT;
    }
    if(this.IsTSL){
      if(player.tieBreaker && !opponent.tieBreaker){
        return PazaakTurnMode.PLAYER;
      }
      if(opponent.tieBreaker && !player.tieBreaker){
        return PazaakTurnMode.OPPONENT;
      }
    }
    return -1;
  }

  /**
   * Begin the game
   */
  static BeginGame(
    playerSideDeck: Map<PazaakSideDeckSlots, PazaakCards> = this.PlayerSideDeck,
    opponentSideDeck: Map<PazaakSideDeckSlots, PazaakCards> = this.OpponentSideDeck
  ){
    this.Tables[0].turnState = PazaakTurnState.DRAW_CARD;
    this.Tables[1].turnState = PazaakTurnState.WAITING;
    this.TurnMode = PazaakTurnMode.PLAYER;

    const tableCount = this.Tables.length;
    for(let i = 0; i < tableCount; i++){
      const table = this.Tables[i];
      const sideDeck = !i ? playerSideDeck : opponentSideDeck;

      //Copy the side decks to the player and opponent tables
      for(let j = 0; j < PazaakSideDeckSlots.MAX_SLOTS; j++){
        table.sideDeck.set(j, sideDeck.get(j));
      }

      //Initialize the player's table
      for(let j = 0; j < PazaakTableSlots.MAX_SLOTS; j++){
        table.cardArea.set(j, undefined);
      }

      /**
       * Deal the hand: four different slots picked at random from the ten card side deck.
       * The hand lasts the whole match; played cards are not replaced.
       */
      const remaining = Array.from(table.sideDeck.values()).filter(
        (card) => card != undefined && card != PazaakCards.INVALID
      );
      for(let j = 0; j < PazaakHandSlots.MAX_SLOTS; j++){
        table.handCards.set(j, PazaakCards.INVALID);
        table.flipCards.set(j, false);
        table.swapValueCards.set(j, false);
        if(remaining.length == 0){
          console.warn(`PazaakManager: No available side deck cards for player ${i}`);
          continue;
        }
        const pick = Math.floor(Math.random() * remaining.length);
        table.handCards.set(j, remaining[pick]);
        remaining.splice(pick, 1);
      }
    }

    this.MainDeck = [];
    this.MainDeckIndex = -1;
    this.PlayerOpensNextSet = true;
    this.PlayerPhase = PazaakPlayerPhase.CLOSED;
    this.TurnLight = PazaakTurnMode.PLAYER;
    this.SetOver = false;
    this.ButtonFlashes = {};

    this.ClearActions();
    this.AddAction(this.TurnMode, PazaakActionType.BEGIN_ROUND);
  }

  /**
   * Hand-card label for UI (FLIP / CHANGE state).
   */
  static getHandCardLabelText(cardId: number, flipped: boolean, swapped: boolean): string {
    const card = this.Config.data.sideDeckCards[cardId];
    if(!card){ return ''; }
    return sideCardDisplayLabel(card, cardId, flipped, swapped);
  }

  /**
   * Play a card from the player's hand
   * @param handIndex - The index of the card to play
   * @param warned - The player accepted the tutorial's warning about it
   */
  static AddPlayHandCardAction(tableIndex: number, handIndex: number, flipped: boolean = false, swapped: boolean = false, warned: boolean = false){
    if(sharedPazaak()?.move(PazaakMove.PlayCard, handIndex, flipped, swapped)){
      return;
    }
    this.AddActionFront(tableIndex, PazaakActionType.PLAY_HAND_CARD, [
      tableIndex,
      handIndex,
      flipped ? 1 : 0,
      swapped ? 1 : 0,
      warned ? 1 : 0
    ]);
  }

  /**
   * TSL forfeit: after confirmation the match ends as an opponent win.
   */
  static AddForfeitAction(tableIndex: number = PazaakTurnMode.PLAYER){
    if(sharedPazaak()?.move(PazaakMove.Quit)){
      return;
    }
    this.ClearActions();
    this.AddAction(tableIndex, PazaakActionType.END_GAME, [
      tableIndex == PazaakTurnMode.PLAYER ? PazaakTurnMode.OPPONENT : PazaakTurnMode.PLAYER
    ]);
  }

  /**
   * Show tutorial help. The action queue holds while its box is open.
   */
  static queueTutorialHelp(help: PazaakHelp | undefined){
    if(!help){ return; }
    const control = help.place && GameState.MenuManager?.MenuPazaakGame?.getControlByName?.(help.place.control);
    GameState.MenuManager?.InGameConfirm?.showHelp(
      help.pages,
      (accepted: boolean) => { PazaakManager.onTutorialHelpClosed(help, accepted); },
      help.okText,
      help.cancelText,
      control ? { control, side: help.place!.side } : undefined
    );
  }

  /**
   * React to a tutorial help dialog being closed.
   */
  static onTutorialHelpClosed(help: PazaakHelp, accepted: boolean){
    const result = PazaakTutorial.onHelpClosed(help, accepted);
    switch(result.action){
      case PazaakTutorialAction.END_TURN:
        this.AddEndTurnAction(PazaakTurnMode.PLAYER);
        break;
      case PazaakTutorialAction.STAND:
        this.AddStandAction(PazaakTurnMode.PLAYER);
        break;
      case PazaakTutorialAction.PLAY_SIDE: {
        const handIndex = PazaakTutorial.pendingHandIndex;
        if(handIndex >= 0){
          const table = this.Tables[PazaakTurnMode.PLAYER];
          const flipped = !!table.flipCards.get(handIndex);
          const swapped = !!table.swapValueCards.get(handIndex);
          this.AddPlayHandCardAction(PazaakTurnMode.PLAYER, handIndex, flipped, swapped, true);
          PazaakTutorial.pendingHandIndex = -1;
        }
        break;
      }
      case PazaakTutorialAction.END_GAME: {
        const playerScore = this.Tables[PazaakTurnMode.PLAYER].winCount;
        const enemyScore = this.Tables[PazaakTurnMode.OPPONENT].winCount;
        const winner = enemyScore < playerScore
          ? PazaakTurnMode.PLAYER
          : PazaakTurnMode.OPPONENT;
        this.ClearActions();
        this.AddAction(PazaakTurnMode.PLAYER, PazaakActionType.END_GAME, [winner]);
        break;
      }
      default:
        break;
    }
    this.queueTutorialHelp(result.next);
  }

  /**
   * End the turn, after a moment
   */
  static AddEndTurnAction(tableIndex: number){
    if(sharedPazaak()?.move(PazaakMove.EndTurn)){
      return;
    }
    this.ClearActions();
    this.PlayerPhase = PazaakPlayerPhase.CLOSED;
    this.AddAction(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
    this.AddAction(tableIndex, PazaakActionType.END_TURN, [tableIndex, 0]);
  }

  /**
   * Player stands
   */
  static AddStandAction(tableIndex: number){
    if(sharedPazaak()?.move(PazaakMove.Stand)){
      return;
    }
    this.ClearActions();
    this.PlayerPhase = PazaakPlayerPhase.CLOSED;
    this.Tables[tableIndex].stand = true;
    this.AddAction(tableIndex, PazaakActionType.WAIT, [TURN_END_WAIT, 0]);
    this.AddAction(tableIndex, PazaakActionType.END_TURN, [tableIndex, 1]);
  }

}
