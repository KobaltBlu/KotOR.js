import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakHandSlots } from "@core/enums/minigames/PazaakHandSlots";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { PazaakTurnMode } from "@core/enums/minigames/PazaakTurnMode";
import { PazaakConfig as K1_CONFIG } from "@engine/games/kotor/minigames/pazaakConfig";
import { PazaakConfig as TSL_CONFIG } from "@engine/games/tsl/minigames/pazaakConfig";
import { PazaakTutorial } from "@engine/minigames/PazaakTutorial";
import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { PazaakPlayerPhase } from "@engine/managers/PazaakManager";
import type { Creature } from "@engine/module/creature/Creature";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { packWork } from "@engine/multiplayer/orders/workOrders";
import { PAZAAK_CHOICES, PazaakRole, PazaakStage, quitQuestion, showTable, watchQuestion } from "@engine/multiplayer/pazaak/pazaakBoard";
import type { PazaakBoard } from "@engine/multiplayer/pazaak/pazaakBoard";
import { PazaakMove } from "@engine/multiplayer/pazaak/PazaakHooks";
import type { PazaakHooks } from "@engine/multiplayer/pazaak/PazaakHooks";
import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { GameState } from "@engine/runtime/GameState";

/** On a guest: shows the host's match on the game's own Pazaak screens and sends what this player does there. */
export class GuestPazaak implements PazaakHooks {
  #board?: PazaakBoard;
  /** A move was sent that the board does not show yet. */
  #isSent = false;

  constructor(private send: (order: Order) => void){}

  get #isAtBoard(): boolean {
    return !!this.#board && this.#board.role !== PazaakRole.None && this.#board.stage !== PazaakStage.None;
  }

  show(board: PazaakBoard): void {
    const before = this.#board;
    const isNew = before?.game !== board.game;
    this.#board = board;
    this.#isSent = false;
    const { PazaakManager, MenuManager } = GameState;
    if(!this.#isAtBoard){
      if(before && before.role !== PazaakRole.None) this.#closeMenus();
      return;
    }
    PazaakManager.Config = GameState.GameKey === GameEngineType.KOTOR ? K1_CONFIG : TSL_CONFIG;
    if(board.stage === PazaakStage.PickingCards){
      if(board.role === PazaakRole.Player && (isNew || before?.stage !== board.stage || before.role !== board.role)) this.#pickCards(board);
      return;
    }
    if(isNew || before?.stage !== board.stage) for(const table of PazaakManager.Tables) table.handCards.clear();
    PazaakManager.TurnMode = board.turn;
    PazaakManager.TurnLight = board.light;
    PazaakManager.SetOver = board.isSetOver;
    PazaakManager.TurnState = board.state;
    PazaakManager.PlayerPhase = board.turn !== PazaakTurnMode.PLAYER ? PazaakPlayerPhase.CLOSED
      : board.tables[0]?.played ? PazaakPlayerPhase.CARD_PLAYED : PazaakPlayerPhase.OPEN;
    board.tables.forEach((table, side) => { showTable(PazaakManager.Config.data, table, PazaakManager.Tables[side]); });
    if(MenuManager.MenuPazaakGame.isVisible()) return;
    this.#closeMenus();
    MenuManager.MenuPazaakGame.open();
  }

  #pickCards({ collection, deck, maxWager, notice }: PazaakBoard): void {
    const { PazaakManager, MenuManager } = GameState;
    for(let slot = 0; slot < PazaakSideDeckSlots.MAX_SLOTS; slot++){
      PazaakManager.PlayerSideDeck.set(slot, deck[slot] ?? PazaakCards.INVALID);
    }
    collection.forEach((count, id) => PazaakManager.Cards.set(id, { card: id, count }));
    PazaakManager.ClearActions();
    PazaakManager.ShowTutorial = false;
    PazaakTutorial.reset();
    PazaakManager.MaxWager = PazaakManager.Wager = maxWager;
    this.#closeMenus();
    MenuManager.MenuPazaakSetup.open();
    if(notice) MenuManager.InGameConfirm.fromString(notice);
  }

  news({ sound, message, words }: SharedBody<SharedEvent.PazaakNews>): void {
    if(!this.#isAtBoard) return;
    if(sound) GameState.guiAudioEmitter.playSoundFireAndForget(sound);
    if(!message && !words) return;
    const { InGameConfirm } = GameState.MenuManager;
    InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
    if(message) InGameConfirm.fromStringRef(message);
    else InGameConfirm.fromString(words);
    if(this.#board?.role === PazaakRole.Player) InGameConfirm.onOk = () => this.#tell(PazaakMove.GoOn);
  }

  /** The host turned down what was sent last. */
  refused(): void {
    this.#isSent = false;
  }

  /** The host's game is gone, or is being loaded anew. */
  end(): void {
    if(this.#isAtBoard) this.#closeMenus();
    this.#board = undefined;
    this.#isSent = false;
  }

  #closeMenus(): void {
    const { MenuPazaakWager, MenuPazaakSetup, MenuPazaakGame } = GameState.MenuManager;
    for(const menu of [MenuPazaakWager, MenuPazaakSetup, MenuPazaakGame]) if(menu?.isVisible()) menu.close();
  }

  #tell(move: PazaakMove, fields: Partial<Order> = {}): void {
    this.send(makeOrder(OrderKind.Pazaak, { ...fields, value: move }));
  }

  /** Scripts run on the host. */
  started(): boolean {
    return true;
  }

  ready(): boolean {
    const { PlayerSideDeck, Wager } = GameState.PazaakManager;
    const deck = Array.from({ length: PazaakSideDeckSlots.MAX_SLOTS }, (_, slot) => PlayerSideDeck.get(slot) ?? PazaakCards.INVALID);
    this.#tell(PazaakMove.Ready, { data: packWork(PAZAAK_CHOICES, { wager: Wager, deck }) });
    return true;
  }

  quit(): boolean {
    this.#tell(PazaakMove.Quit);
    return true;
  }

  move(move: PazaakMove, hand = 0, flipped = false, swapped = false): boolean {
    if(hand < 0 || hand >= PazaakHandSlots.MAX_SLOTS || (this.isBusy() && move !== PazaakMove.Quit)) return true;
    this.#isSent = true;
    this.#tell(move, { extra: hand, item: (flipped ? 1 : 0) | (swapped ? 2 : 0) });
    return true;
  }

  isShown(): boolean {
    return true;
  }

  quitQuestion(): string {
    return quitQuestion(this.#board?.wager ?? 0);
  }

  isBusy(): boolean {
    return this.#isSent || !!this.#board?.busy || this.isWatching();
  }

  isWatching(): boolean {
    return this.#board?.role === PazaakRole.Watcher;
  }

  leave(): boolean {
    if(!this.isWatching()) return false;
    this.#tell(PazaakMove.StopWatching);
    this.#closeMenus();
    return true;
  }

  names(): [string, string] | undefined {
    const names = this.#board?.names;
    return names?.length === 2 ? [names[0], names[1]] : undefined;
  }

  sound(): boolean {
    return false;
  }

  message(): boolean {
    return false;
  }

  over(): boolean {
    return true;
  }

  clicked(creature: Creature): boolean {
    const board = this.#board;
    if(!board || board.stage === PazaakStage.None || board.role !== PazaakRole.None || !board.players.includes(creature.id)) return false;
    GameState.MenuManager.InGameConfirm.showConfirmString(watchQuestion(board.names[0], board.names[1]), () => this.#tell(PazaakMove.Watch));
    return true;
  }
}
