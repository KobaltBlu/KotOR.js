import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { PazaakTurnMode } from "@core/enums/minigames/PazaakTurnMode";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import type { Creature } from "@engine/module/creature/Creature";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import type { Order } from "@engine/multiplayer/orders/Order";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { unpackWork } from "@engine/multiplayer/orders/workOrders";
import {
  acrossMessage, acrossSound, isDeckFrom, packTable, PAZAAK_CHOICES, PazaakRole, PazaakStage, plain, quitQuestion, watchQuestion,
} from "@engine/multiplayer/pazaak/pazaakBoard";
import type { PazaakBoard } from "@engine/multiplayer/pazaak/pazaakBoard";
import { PazaakMove } from "@engine/multiplayer/pazaak/PazaakHooks";
import type { PazaakHooks } from "@engine/multiplayer/pazaak/PazaakHooks";
import { withPrivateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";
import { throwDie } from "@engine/multiplayer/shared/ReplyVote";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { swapOffers } from "@engine/multiplayer/trade/swapOffers";
import { clipText } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

interface Desk {
  /** The host's own number. */
  self: number;
  playerOf(creature: Creature | undefined): number | undefined;
  creatureOf(player: number): Creature | undefined;
  tell(player: number, kind: SharedEvent, data: Uint8Array): void;
  bagOf(player: number): Bag | undefined;
  creditsOf(player: number): number;
  /** Tells a player how it went, once they are out of the menus. */
  report(player: number, words: string): void;
}

interface Side {
  /** Undefined for someone the game plays. */
  player?: number;
  name: string;
  deck?: number[];
}

/** A match that is not the host's alone: a guest is in it. */
interface Match {
  sides: [Side, Side];
  /** The side the script started it for, whose result it hears. */
  starter: PazaakTurnMode;
  area: unknown;
  /** Set once the conversation it came from is over. */
  isOpen: boolean;
  isPlaying: boolean;
  /** Players who still have a box to read. */
  readers: Set<number>;
  /** Shown to everyone on the next frame: the click that led to it still closes the box it was in. */
  words?: string;
  /** The side that gave up. */
  quitter?: number;
  /** What two players play for. It stays in their purses until the match is won. */
  wager: number;
  notice: string;
}

const nameOf = (creature: Creature | undefined): string => (creature?.getName() || '').slice(0, 60);
const toDeck = (cards: readonly number[]) => new Map<PazaakSideDeckSlots, PazaakCards>(cards.map((id, slot) => [slot, id]));

/**
 * On the host: runs the matches guests play, on the game's own Pazaak rules,
 * and shows any match to whoever watches. The host's own games against the
 * game's characters run as they do without other players.
 */
export class HostPazaak implements PazaakHooks {
  #match?: Match;
  #games = 0;
  #watchers = new Set<number>();
  /** What each guest picked last time. Not saved. */
  #decks = new Map<number, number[]>();
  /** The host has a game of their own going. */
  #isOwn = false;
  /** The match about to start is a challenge, whose wager both know. */
  #isChallenge = false;

  constructor(private desk: Desk, private roll: () => number = throwDie){}

  started(player: Creature | undefined): boolean {
    const { PazaakManager, PartyManager } = GameState;
    const { self, playerOf } = this.desk;
    this.#games++;
    this.#match = undefined;
    this.#watchers.clear();
    const starter = playerOf(player) ?? self;
    const invited = playerOf(PazaakManager.Opponent);
    const rival = invited === starter ? undefined : invited;
    // The lessons are made for one person at one screen.
    if(PazaakManager.ShowTutorial || (starter === self && rival === undefined)) return false;
    const side = (id: number): Side => ({ player: id, name: nameOf(id === self ? PartyManager.Player : this.desk.creatureOf(id)) });
    // The host sits on the left of the board they see, so they always have the first table.
    const isTurned = rival === self;
    const sides: [Side, Side] = rival === undefined ? [side(starter), { name: nameOf(PazaakManager.Opponent) }]
      : isTurned ? [side(rival), side(starter)] : [side(starter), side(rival)];
    let wager = 0;
    if(rival !== undefined){
      wager = Math.max(0, Math.min(PazaakManager.MaxWager, this.desk.creditsOf(starter), this.desk.creditsOf(rival)));
      PazaakManager.IsVersus = true;
      // The game's own wager is between one player and the house.
      PazaakManager.MaxWager = PazaakManager.Wager = 0;
    }
    this.#match = {
      sides, starter: isTurned ? PazaakTurnMode.OPPONENT : PazaakTurnMode.PLAYER, area: GameState.module?.area,
      isOpen: false, isPlaying: false, readers: new Set(),
      wager, notice: wager && !this.#isChallenge ? plain(`${sides[0].name} and ${sides[1].name} play Pazaak for ${wager} credits.`) : '',
    };
    return true;
  }

  /** Two players agreed to a match, with no script behind it. */
  challenge(from: number, to: number, wager: number): void {
    const { PazaakManager } = GameState;
    const { self, creatureOf } = this.desk;
    const heroOf = (player: number) => player === self ? GameState.PartyManager.Player : creatureOf(player);
    const rival = heroOf(to);
    if(!rival) return;
    PazaakManager.EndScript = '';
    PazaakManager.EndScriptInstance = undefined;
    PazaakManager.MaxWager = PazaakManager.Wager = wager;
    PazaakManager.ShowTutorial = false;
    PazaakManager.SetOpponent(rival);
    this.#isChallenge = true;
    PazaakManager.StartGame(from === self ? undefined : creatureOf(from));
    this.#isChallenge = false;
  }

  /** Whether the party has a side deck's worth of cards. */
  hasCards(): boolean {
    return this.#collection().reduce((sum, count) => sum + count, 0) >= PazaakSideDeckSlots.MAX_SLOTS;
  }

  #sideOf(player: number): number {
    return this.#match?.sides.findIndex((side) => side.player === player) ?? -1;
  }

  #players(): number[] {
    return (this.#match?.sides ?? []).flatMap(({ player }) => player === undefined ? [] : [player]);
  }

  /** Why nothing else happens on the host's screen meanwhile. */
  notice(): string {
    const match = this.#match;
    if(!match?.isOpen) return '';
    const { self } = this.desk;
    const picking = match.sides.filter(({ player, deck }) => player !== undefined && player !== self && !deck).map(({ name }) => name);
    if(picking.length) return `${picking.join(' and ')} is picking cards for Pazaak.`;
    const [first] = match.sides.filter(({ player }) => player !== undefined);
    return this.#sideOf(self) >= 0 || this.#watchers.has(self) ? 'Pazaak' : `${first.name} is playing Pazaak. Click their character to watch.`;
  }

  /** Call every frame. */
  update(delta: number): void {
    const { MenuManager, PazaakManager, CutsceneManager } = GameState;
    if(!this.#match){
      const wasOwn = this.#isOwn;
      this.#isOwn = [MenuManager.MenuPazaakSetup, MenuManager.MenuPazaakGame].some((menu) => menu?.isVisible());
      if(wasOwn && !this.#isOwn) this.#watchers.clear();
      return;
    }
    const match = this.#match;
    this.#isOwn = false;
    if(match.area !== GameState.module?.area){
      this.#clear();
      return;
    }
    if(!match.isOpen){
      if(GameState.Mode === EngineMode.DIALOG || CutsceneManager.active) return;
      match.isOpen = true;
      if(this.#sideOf(this.desk.self) >= 0){
        MenuManager.MenuPazaakSetup.open();
        if(match.notice) MenuManager.InGameConfirm.fromString(match.notice);
      }
    }
    if(match.words){
      this.#announce(0, match.words);
      match.words = undefined;
    }
    if(match.isPlaying && !match.readers.size) PazaakManager.ProcessActionQueue(delta);
  }

  #beginWhenReady(): void {
    const { PazaakManager, MenuManager } = GameState;
    const match = this.#match;
    if(!match || match.sides.some(({ player, deck }) => player !== undefined && !deck)) return;
    const [left, right] = match.sides;
    PazaakManager.BeginGame(toDeck(left.deck!), right.deck ? toDeck(right.deck) : PazaakManager.OpponentSideDeck);
    match.isPlaying = true;
    if(right.player !== undefined) this.#rollForStart(match);
    if(this.#isHostAtBoard()) MenuManager.MenuPazaakGame.open();
  }

  /** Everyone sees both rolls. The game then lets the two begin by turns. */
  #rollForStart(match: Match): void {
    const rolls = [0, 0];
    while(rolls[0] === rolls[1]) for(const side of [0, 1]) rolls[side] = this.roll();
    const first = rolls[0] > rolls[1] ? 0 : 1;
    GameState.PazaakManager.PlayerOpensNextSet = first === 0;
    const [left, right] = match.sides;
    match.words = plain(`${left.name} rolls ${rolls[0]}. ${right.name} rolls ${rolls[1]}.\n\n${match.sides[first].name} goes first.${match.wager ? `\n\nThe wager is ${match.wager} credits.` : ''}`);
  }

  #isHostAtBoard(): boolean {
    return this.#sideOf(this.desk.self) >= 0 || this.#watchers.has(this.desk.self);
  }

  /** Shows a box to everyone at the board. The match goes on once those who play have read it. */
  #announce(strRef: number, words = ''): void {
    const { self } = this.desk;
    const players = this.#players();
    this.#match!.readers = new Set(players);
    for(const player of new Set([...players, ...this.#watchers])){
      const own = this.#sideOf(player) === 1 ? acrossMessage(strRef) : strRef;
      if(player !== self){
        this.desk.tell(player, SharedEvent.PazaakNews, encodeShared(SharedEvent.PazaakNews, { sound: '', message: own, words }));
        continue;
      }
      const { InGameConfirm } = GameState.MenuManager;
      InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
      if(own) InGameConfirm.fromStringRef(own);
      else InGameConfirm.fromString(words);
      InGameConfirm.onOk = () => { this.#match?.readers.delete(self); };
    }
  }

  // What the host's own screen asks.

  ready(): boolean {
    const side = this.#match?.sides[this.#sideOf(this.desk.self)];
    if(!side) return false;
    const { PlayerSideDeck } = GameState.PazaakManager;
    side.deck = Array.from({ length: PazaakSideDeckSlots.MAX_SLOTS }, (_, slot) => PlayerSideDeck.get(slot) ?? PazaakCards.INVALID);
    this.#beginWhenReady();
    return true;
  }

  quit(): boolean {
    if(!this.#match) return false;
    this.#match.quitter = this.#sideOf(this.desk.self);
    this.#finish(false);
    return true;
  }

  /** The rules run here, so the host's moves are just made. */
  move(move: PazaakMove): boolean {
    if(this.#match && move === PazaakMove.Quit) this.#match.quitter ??= this.#sideOf(this.desk.self);
    return false;
  }

  isShown(): boolean {
    return !!this.#match;
  }

  quitQuestion(): string {
    return quitQuestion(this.#match?.wager ?? 0);
  }

  isBusy(): boolean {
    return !!this.#match && (!this.#match.isPlaying || !!this.#match.words || this.#match.readers.size > 0 || this.isWatching());
  }

  isWatching(): boolean {
    return !!this.#match && this.#watchers.has(this.desk.self);
  }

  leave(): boolean {
    if(!this.isWatching()) return false;
    this.#watchers.delete(this.desk.self);
    GameState.MenuManager.MenuPazaakGame.close();
    return true;
  }

  names(): [string, string] | undefined {
    const sides = this.#match?.sides;
    return sides && [sides[0].name, sides[1].name];
  }

  sound(name: string): boolean {
    for(const player of new Set([...this.#players(), ...this.#watchers])){
      if(player === this.desk.self) continue;
      const own = this.#sideOf(player) === 1 ? acrossSound(name) : name;
      this.desk.tell(player, SharedEvent.PazaakNews, encodeShared(SharedEvent.PazaakNews, { sound: own, message: 0, words: '' }));
    }
    return !!this.#match && !this.#isHostAtBoard();
  }

  message(strRef: number): boolean {
    if(this.#match){
      this.#announce(strRef);
      return true;
    }
    const data = encodeShared(SharedEvent.PazaakNews, { sound: '', message: strRef, words: '' });
    for(const player of this.#watchers) this.desk.tell(player, SharedEvent.PazaakNews, data);
    return false;
  }

  over(): boolean {
    const match = this.#match;
    if(!match) return false;
    this.#pay(match, GameState.PazaakManager.Won ? 0 : 1);
    this.#finish(GameState.PazaakManager.Won === (match.starter === PazaakTurnMode.PLAYER));
    return true;
  }

  /** The loser's credits go to the winner. Nobody pays more than they have. */
  #pay({ sides, wager }: Match, winner: number): void {
    const won = sides[winner];
    const lost = sides[1 - winner];
    if(!wager || won.player === undefined || lost.player === undefined) return;
    const credits = Math.min(wager, this.desk.creditsOf(lost.player));
    if(credits <= 0) return;
    const { bagOf, report } = this.desk;
    try{
      swapOffers({ bag: bagOf(lost.player), offer: { items: [], credits } }, { bag: bagOf(won.player), offer: { items: [], credits: 0 } });
    }catch(e){
      console.error('A wager could not be paid', e);
      return;
    }
    report(won.player, `You won ${credits} credits from ${lost.name}.`);
    report(lost.player, `You lost ${credits} credits to ${won.name}.`);
  }

  /** Someone plays, at a match or against the game. */
  isOn(): boolean {
    return !!this.#match || this.#isOwn;
  }

  canWatch(viewer: number, player: number): boolean {
    if(viewer === player || this.#watchers.has(viewer) || this.#sideOf(viewer) >= 0) return false;
    return this.#match ? this.#match.isOpen && this.#sideOf(player) >= 0 : this.#isOwn && player === this.desk.self;
  }

  watch(viewer: number): void {
    this.#watchers.add(viewer);
    if(viewer === this.desk.self && this.#match?.isPlaying) GameState.MenuManager.MenuPazaakGame.open();
  }

  clicked(creature: Creature): boolean {
    const { self, playerOf } = this.desk;
    const player = playerOf(creature);
    const match = this.#match;
    if(!match?.isOpen || this.#isHostAtBoard() || player === undefined || this.#sideOf(player) < 0) return false;
    const [left, right] = match.sides;
    GameState.MenuManager.InGameConfirm.showConfirmString(watchQuestion(left.name, right.name), () => {
      if(this.#match === match) this.watch(self);
    });
    return true;
  }

  /** The script that started it hears the result, with the one who played as its first player. */
  #finish(isWon: boolean, isGone = false): void {
    const match = this.#match;
    if(!match) return;
    const { PazaakManager } = GameState;
    const { player } = match.sides[match.starter];
    const stayed = match.quitter === undefined ? undefined : match.sides[1 - match.quitter]?.player;
    if(stayed !== undefined) this.#say(stayed, `${match.sides[match.quitter!].name} has left the match.`);
    this.#clear();
    PazaakManager.Won = isWon;
    const speaker = isGone || player === undefined || player === this.desk.self ? undefined : this.desk.creatureOf(player);
    withPrivateSpeaker(speaker, () => PazaakManager.runEndScript());
  }

  /** A box with words of our own for one player. */
  #say(player: number, words: string): void {
    if(player === this.desk.self) GameState.MenuManager.InGameConfirm.fromString(plain(words));
    else this.desk.tell(player, SharedEvent.PazaakNews, encodeShared(SharedEvent.PazaakNews, { sound: '', message: 0, words: plain(words) }));
  }

  #clear(): void {
    const { MenuManager, PazaakManager } = GameState;
    const wasAtBoard = this.#isHostAtBoard();
    this.#match = undefined;
    this.#watchers.clear();
    PazaakManager.ClearActions();
    PazaakManager.IsVersus = false;
    if(!wasAtBoard) return;
    for(const menu of [MenuManager.MenuPazaakWager, MenuManager.MenuPazaakSetup, MenuManager.MenuPazaakGame]) if(menu?.isVisible()) menu.close();
  }

  // What guests ask.

  take(player: number, order: Order): void {
    const move = order.value as PazaakMove;
    if(move === PazaakMove.StopWatching){
      this.#watchers.delete(player);
      return;
    }
    if(move === PazaakMove.Watch){
      if((this.#match?.isOpen || this.#isOwn) && this.#sideOf(player) < 0) this.#watchers.add(player);
      return;
    }
    const match = this.#match;
    if(move === PazaakMove.GoOn){
      // The last box is often read after the match.
      match?.readers.delete(player);
      return;
    }
    const table = this.#sideOf(player);
    if(!match?.isOpen || table < 0) throw new OrderRefused('You are not playing Pazaak');
    const { PazaakManager } = GameState;
    if(move === PazaakMove.Quit){
      match.quitter = table;
      if(!match.isPlaying){
        PazaakManager.payForQuitting();
        this.#finish(false);
      }else{
        match.readers.clear();
        PazaakManager.AddForfeitAction(table);
      }
      return;
    }
    if(move === PazaakMove.Ready){
      if(match.isPlaying || match.sides[table].deck) throw new OrderRefused('The match has begun');
      const { wager, deck } = unpackWork(PAZAAK_CHOICES, order.data);
      if(!isDeckFrom(this.#collection(), deck)) throw new OrderRefused('The party doesn\'t have those cards');
      this.#decks.set(player, deck);
      match.sides[table].deck = deck;
      if(PazaakManager.MaxWager > 0) PazaakManager.Wager = Math.max(PazaakManager.MinWager, Math.min(wager, PazaakManager.MaxWager));
      const other = match.sides[1 - table];
      if(other.player !== undefined && !other.deck) this.desk.report(player, `${other.name} is picking cards for Pazaak.`);
      this.#beginWhenReady();
      return;
    }
    const own = PazaakManager.Tables[table];
    if(!match.isPlaying || match.words || match.readers.size || PazaakManager.Actions.length || !PazaakManager.mayEndTurn(table)) throw new OrderRefused('Wait for your turn');
    if(move === PazaakMove.EndTurn) PazaakManager.AddEndTurnAction(table);
    else if(move === PazaakMove.Stand) PazaakManager.AddStandAction(table);
    else if(move === PazaakMove.PlayCard){
      if(!PazaakManager.mayPlayHandCard(table) || (own.handCards.get(order.extra) ?? PazaakCards.INVALID) === PazaakCards.INVALID) throw new OrderRefused('You can\'t play that card');
      PazaakManager.AddPlayHandCardAction(table, order.extra, (order.item & 1) !== 0, (order.item & 2) !== 0);
    }
  }

  /** Someone lost the connection or was removed: their match ends as a loss that costs nothing. */
  left(player: number): void {
    this.#watchers.delete(player);
    const table = this.#sideOf(player);
    if(!this.#match || table < 0) return;
    this.#match.quitter = table;
    const isStarter = table === (this.#match.starter as number);
    this.#finish(!isStarter && this.#match.isPlaying, isStarter);
  }

  /** All the party's cards. Those in the host's side deck count too, so others may use them as well. */
  #collection(): number[] {
    const { Cards } = GameState.PazaakManager;
    return Array.from({ length: PazaakCards.MAX_CARDS }, (_, id) => Math.max(0, Cards.get(id)?.count ?? 0));
  }

  /** What was picked last time, less any cards the party no longer has. */
  #lastDeck(player: number, collection: readonly number[]): number[] {
    const left = [...collection];
    return (this.#decks.get(player) ?? []).map((id) => left[id] > 0 && left[id]-- > 0 ? id : PazaakCards.INVALID);
  }

  /** The game as this guest sees it. */
  boardFor(player: number): PazaakBoard {
    const { PazaakManager, PartyManager, MenuManager } = GameState;
    const match = this.#match;
    const board: PazaakBoard = {
      stage: PazaakStage.None, role: PazaakRole.None, game: this.#games, names: [], players: [], maxWager: 0, notice: '', wager: match?.wager ?? 0,
      collection: [], deck: [], turn: 0, light: 0, isSetOver: false, state: 0, busy: true, tables: [],
    };
    if(!match?.isOpen && !this.#isOwn) return board;
    const sides: [Side, Side] = match?.sides ?? [
      { player: this.desk.self, name: nameOf(PartyManager.Player) }, { name: nameOf(PazaakManager.Opponent) },
    ];
    const seat = sides.findIndex((side) => side.player === player);
    const isTurned = seat === 1;
    const order = isTurned ? [1, 0] : [0, 1];
    board.stage = (match ? match.isPlaying : MenuManager.MenuPazaakGame.isVisible()) ? PazaakStage.Playing : PazaakStage.PickingCards;
    board.role = seat >= 0 ? PazaakRole.Player : this.#watchers.has(player) ? PazaakRole.Watcher : PazaakRole.None;
    board.names = order.map((side) => sides[side].name);
    board.players = sides.flatMap((side) => side.player === undefined ? []
      : [(side.player === this.desk.self ? PartyManager.Player : this.desk.creatureOf(side.player))?.id ?? 0]);
    if(board.role === PazaakRole.None) return board;
    if(board.stage === PazaakStage.PickingCards){
      if(seat < 0) return board;
      board.maxWager = PazaakManager.MaxWager;
      board.notice = clipText(match?.notice ?? '', 128);
      board.collection = this.#collection();
      board.deck = this.#lastDeck(player, board.collection);
      return board;
    }
    board.turn = isTurned ? 1 - PazaakManager.TurnMode : PazaakManager.TurnMode;
    board.light = isTurned ? 1 - PazaakManager.TurnLight : PazaakManager.TurnLight;
    board.isSetOver = PazaakManager.SetOver;
    board.state = PazaakManager.TurnState;
    board.busy = PazaakManager.Actions.length > 0 || !!match?.words || !!match?.readers.size;
    // Whoever looks on in a game between two people sees neither hand.
    const isVersus = sides.every((side) => side.player !== undefined);
    board.tables = order.map((side) => packTable(PazaakManager.Config.data, PazaakManager.Tables[side], side === (seat < 0 ? isVersus ? -1 : 0 : seat)));
    return board;
  }

  topicFor(player: number): SharedTopic {
    const board = this.boardFor(player);
    return { key: 'pazaak', kind: SharedEvent.Pazaak, mark: JSON.stringify(board), encode: () => encodeShared(SharedEvent.Pazaak, board) };
  }
}
