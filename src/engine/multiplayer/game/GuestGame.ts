import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineState } from "@engine/enums/engine/EngineState";
import type { Creature } from "@engine/module/creature/Creature";
import { askToPlay, asksBeforeLeaving, setMultiplayerRole, setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";
import type { WaitLook } from "@engine/games/kotor/menu/InGameWaitBox";
import { GuestWait, guestWaitNotice } from "@engine/multiplayer/game/GuestWait";
import { GuestMovie } from "@engine/multiplayer/movies/GuestMovie";
import { GuestSession } from "@engine/multiplayer/session/GuestSession";
import type { GuestEvents } from "@engine/multiplayer/session/GuestSession";
import { HostStage } from "@engine/multiplayer/session/HostStage";
import type { GameIdentity } from "@engine/multiplayer/session/HostSession";
import { enterSavedHeroes } from "@engine/multiplayer/hero/guestHeroes";
import { isAwaitingTraining, isNewJedi, isTaughtInPerson } from "@engine/multiplayer/hero/jediTraining";
import { pathRows } from "@engine/multiplayer/hero/pathRows";
import { packWork, RESPEC_CHOICES } from "@engine/multiplayer/orders/workOrders";
import { RespecScreen } from "@engine/multiplayer/respec/RespecScreen";
import { GFFObject } from "@core/resource/GFFObject";
import { choicesOf } from "@engine/multiplayer/hero/makeHero";
import { useMods } from "@engine/multiplayer/mods/multiplayerMods";
import { unzipFiles } from "@engine/multiplayer/snapshot/zippedFiles";
import { GuestPazaak } from "@engine/multiplayer/pazaak/GuestPazaak";
import { WatchingEye } from "@engine/multiplayer/game/WatchingEye";
import { isGuestHero, ownHero } from "@engine/multiplayer/hero/storyParty";
import { GameplayCapture } from "@engine/render/GameplayCapture";
import { PICTURE_FILE } from "@engine/multiplayer/guest-saves/multiplayerFile";
import { storeSave } from "@engine/multiplayer/guest-saves/storeSave";
import { OrderCollector } from "@engine/multiplayer/orders/OrderCollector";
import { encodeOrder, makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { AwayReason, decodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { showSeenTips, TipQueue } from "@engine/multiplayer/shared/TutorialTips";
import { ConversationSeat, TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import { conversationTable } from "@engine/multiplayer/shared/conversationTable";
import { SharedReceiver } from "@engine/multiplayer/shared/SharedReceiver";
import { dropSnapshotFolders, loadSnapshot } from "@engine/multiplayer/snapshot/gameSnapshot";
import { MissingModule } from "@engine/multiplayer/snapshot/MissingModule";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { actionsOn } from "@engine/multiplayer/player-actions/playerAction";
import type { PlayerActions } from "@engine/multiplayer/player-actions/playerAction";
import { RequestScreen } from "@engine/multiplayer/player-actions/RequestScreen";
import { TradeScreen } from "@engine/multiplayer/trade/TradeScreen";
import { WorldApplier } from "@engine/multiplayer/world/WorldApplier";
import { GameState } from "@engine/runtime/GameState";

const TALK_ORDERS: Record<TalkMove, OrderKind> = {
  [TalkMove.Reply]: OrderKind.ChooseReply,
  [TalkMove.Skip]: OrderKind.SkipLine,
  [TalkMove.Leave]: OrderKind.AbortTalk,
};
const MOVE_INTERVAL = 0.05;
/** Seconds a new character has to stay the same before the player is told. */
const SETTLE_TIME = 1;
/** Seconds between asking again to go on as the hero. */
const HERO_CALL_INTERVAL = 2;

export interface GuestGameEvents extends GuestEvents {
  /** The party member this player has now, or undefined while there is none for them. */
  characterChanged?(name: string | undefined): void;
  hostAway?(reason: AwayReason): void;
}

/** Shows the host's game and sends this player's moves. */
export class GuestGame {
  readonly session: GuestSession;
  #applier = new WorldApplier();
  #collector = new OrderCollector();
  #shared?: SharedReceiver;
  /** Asked for but not yet shown by the host. */
  #askedStealth?: boolean;
  #loading?: { id: number; data: Uint8Array };
  #movie = new GuestMovie({
    self: () => this.session.self?.id ?? -1,
    nameOf: (player) => this.session.lobby?.players.find((p) => p.id === player)?.name ?? '',
    answer: (serial, skip) => this.session.answerMovie(serial, skip),
  });
  #pazaak = new GuestPazaak((order) => this.#send(order));
  #trade = new TradeScreen((order) => this.#send(order));
  #requests = new RequestScreen((order) => this.#send(order));
  #respec = new RespecScreen((choices) => this.#send(makeOrder(OrderKind.Respec, { data: packWork(RESPEC_CHOICES, choices) })));
  #playerActions?: PlayerActions;
  #busy = false;
  /** What this player's own character is called, once it was made. */
  heroName = '';
  /** The host wants a character; what was wrong with the last one, if anything. */
  #asked?: string;
  /** Whether the host was told that the character creation screens are open. */
  #isMaking = false;
  /** Their character is finished, and stays on screen until the host's game is here. */
  #isDone = false;
  #isReceiving = false;
  /** On the way from their finished character to the lobby. */
  #isReturning = false;
  #wait = new GuestWait(() => this.now());
  /** The last change of menus; a game that loads meanwhile would end up behind them. */
  #menus: Promise<unknown> = Promise.resolve();
  #keeping = Promise.resolve();
  /** Settled once the host's mods are in use; their game can't be loaded before. */
  #mods = Promise.resolve();
  /** What this player may do in the host's conversation. */
  #seat = new ConversationSeat(conversationTable(() => this.session.lobby?.players ?? [], () => this.session.self?.id ?? -1, () => this.now()));
  /** Name of the party member this player has; null until the first is known. */
  #playing: string | undefined | null = null;
  #eye = new WatchingEye();
  #tips = new TipQueue();
  #changedAt = 0;
  /** What was last brought up by itself about becoming a Jedi. */
  #training: 'path' | 'level' | '' = '';
  #nextCall = 0;
  /** The player takes another level in the class they have. */
  #isPutOff = false;
  /** The host's story has ended; this player goes once their credits are done. */
  #isOver = false;
  #paused = false;
  #pauseReason: AutoPauseState = AutoPauseState.Generic;
  #input = 0;
  #nextMove = 0;
  #moving = false;

  constructor(
    transport: Transport, identity: GameIdentity, player: { name: string; key: string }, private events: GuestGameEvents = {}, rejoinToken = '',
    private now: () => number = () => performance.now() / 1000,
  ){
    setMultiplayerRole('guest', {
      drive: (creature, delta) => this.#applier.drive(creature, delta),
      order: (order) => this.#send(order),
      talk: (move, reply) => { this.#talk(move, reply); return true; },
      conversation: () => this.#seat.look(),
      movies: this.#movie,
      pazaak: this.#pazaak,
      characters: () => this.session.self?.characters ?? [],
      picksPath: (creature) => this.#picksPath(creature),
      heroMade: () => { this.#sendHero(); return true; },
      tipSeen: (id) => this.#send(makeOrder(OrderKind.SawTip, { value: id })),
      leaveQuestion: () => `Leave ${this.session.hostName}'s game? You will return to the main menu.`,
      others: () => (this.session.lobby?.players ?? []).filter((p) => p.connected && p.id !== this.session.self?.id).map(({ id, name }) => ({ id, name })),
      give: (item, player, count) => this.#send(makeOrder(OrderKind.Give, { item: item.id, value: player, extra: count })),
      giveCredits: (amount, player) => this.#send(makeOrder(OrderKind.GiveCredits, { value: player, extra: amount })),
      playerActions: (creature) => actionsOn(this.#playerActions, creature),
      actOnPlayer: (creature, action) => this.#send(makeOrder(OrderKind.PlayerAction, { target: creature.id, data: new TextEncoder().encode(action) })),
    });
    this.session = new GuestSession(transport, identity, player, {
      ...events,
      lobbyChanged: (lobby) => { if(this.session.loadedSnapshot) this.#takeCharacter(); events.lobbyChanged?.(lobby); },
      snapshotProgress: (progress) => { this.#isReceiving = true; events.snapshotProgress?.(progress); },
      snapshot: (id, data) => { this.#loading = { id, data }; void this.#load(); events.snapshot?.(id, data); },
      mods: (data) => { this.#mods = this.#takeMods(data); },
      save: (data) => { void this.#keepSave(data); },
      heroAsked: (reason) => { this.#loading = undefined; this.heroName = ''; this.#asked = reason; events.heroAsked?.(reason); },
      movie: (movie) => this.#movie.receive(movie),
      world: (message) => this.#applier.receive(message.time, message.records),
      worldEvent: ({ type, body }) => {
        if(type === SharedEvent.Away){
          const { reason } = decodeShared(SharedEvent.Away, body);
          if(reason === AwayReason.Ended) this.#isOver = true;
          else events.hostAway?.(reason);
        }
        else if(!this.#shared) return;
        else if(type === SharedEvent.Pazaak) this.#pazaak.show(decodeShared(SharedEvent.Pazaak, body));
        else if(type === SharedEvent.Tip) this.#tips.add(decodeShared(SharedEvent.Tip, body).id);
        else if(type === SharedEvent.SeenTips) showSeenTips(decodeShared(SharedEvent.SeenTips, body));
        else if(type === SharedEvent.PlayerActions) this.#playerActions = decodeShared(SharedEvent.PlayerActions, body);
        else if(type === SharedEvent.Trade){
          const look = decodeShared(SharedEvent.Trade, body);
          this.#trade.show({ ...look, theirs: this.#shared.show(look.theirs) });
        }
        else if(type === SharedEvent.PlayerNews) this.#requests.tell(decodeShared(SharedEvent.PlayerNews, body));
        else if(type === SharedEvent.Request) this.#requests.show(decodeShared(SharedEvent.Request, body));
        else if(type === SharedEvent.Respec){
          const { fee, hero } = decodeShared(SharedEvent.Respec, body);
          this.#respec.offer({ fee, file: new GFFObject(hero), companions: () => [] });
        }
        else if(type === SharedEvent.PickWager) this.#requests.askWager(decodeShared(SharedEvent.PickWager, body));
        else if(type === SharedEvent.PazaakNews) this.#pazaak.news(decodeShared(SharedEvent.PazaakNews, body));
        else{
          this.#shared.apply(type, body);
          if(type === SharedEvent.Party || type === SharedEvent.StandIn) this.#partyChanged();
        }
      },
      commandRefused: (refusal) => {
        this.#pazaak.refused();
        // What the player did here didn't happen there.
        this.#send(makeOrder(OrderKind.Resync));
        events.commandRefused?.(refusal);
      },
      moveResult: (r) => { if(r.corrected) this.#applier.correct(r.x, r.y, r.z, r.facing); },
      pause: (paused, reason) => {
        this.#paused = paused;
        this.#pauseReason = reason;
        this.#showPause();
        events.pause?.(paused, reason);
      },
      closed: (reason, isLost) => { this.#end(); events.closed?.(reason, isLost); },
    }, rejoinToken);
  }

  async #takeMods(data: Uint8Array): Promise<void> {
    try{
      const files = await unzipFiles(data);
      if(!this.session.connection.closed) useMods(files);
    }catch(e){
      console.error('Could not read the host\'s multiplayer mods', e);
      this.session.close('Could not read the host\'s multiplayer mods');
    }
  }

  /** One at a time, as two could pick the same slot. */
  #keepSave(data: Uint8Array): Promise<void> {
    return this.#keeping = this.#keeping.then(() => unzipFiles(data)).then(async (files) => {
      const picture = await this.#picture();
      if(picture) files.set(PICTURE_FILE, picture);
      await storeSave(files);
    }).catch((e: unknown) => {
      console.error('Could not keep the save', e);
      GameState.MenuManager.InGameConfirm?.fromString('The host saved the game, but your own copy could not be written.');
    });
  }

  /** What this player sees, for the list of saves. */
  async #picture(): Promise<Uint8Array | undefined> {
    if(!this.session.loadedSnapshot || GameState.Mode === EngineMode.LOADING) return undefined;
    try{
      return await (await GameplayCapture.GetScreenShot()).toExportBuffer();
    }catch(e){
      console.warn('No picture for the save', e);
      return undefined;
    }
  }

  /** Opens the character creation screens, which are the game's own. */
  makeHero(reason = ''): void {
    this.#asked = undefined;
    // They may have begun on their own, or be done already. A refused character is still there to be changed.
    if(GameState.CharGenManager.isOpen()){
      if(reason){
        this.#isDone = false;
        GameState.MenuManager.InGameConfirm.fromString(reason);
      }else if(this.#isDone){
        this.#sendHero();
      }
      return;
    }
    this.#isDone = false;
    this.#shared?.end();
    this.#shared = undefined;
    if(GameState.module) GameState.GameOverManager.LeaveGame();
    else GameState.MenuManager.ClearMenus();
    this.#menus = GameState.CharGenManager.Start().then(() => {
      if(reason) GameState.MenuManager.InGameConfirm.fromString(reason);
    }).catch((e: unknown) => console.error('Could not open character creation', e));
  }

  /** Back to the main menu like the host, but still in their game in case they load a save. */
  #leaveStory(): void {
    this.#isOver = false;
    this.session.loadedSnapshot = 0;
    this.#tips.clear();
    this.#shared?.end();
    this.#shared = undefined;
    GameState.GameOverManager.LeaveGame();
    this.#menus = GameState.MenuManager.MainMenu.Start();
    this.events.hostAway?.(AwayReason.Ended);
  }

  #tellMaking(): void {
    // Between two areas there is no main menu either, and the host must not take the one for the other.
    const isMaking = !this.#busy && !this.#isDone && GameState.CharGenManager.isOpen();
    if(!this.session.lobby || isMaking === this.#isMaking) return;
    this.#isMaking = isMaking;
    this.session.tellMakingHero(isMaking);
  }

  #sendHero(): void {
    const { selectedClass, selectedCreature } = GameState.CharGenManager;
    const choices = choicesOf(selectedClass, selectedCreature);
    this.heroName = choices.name;
    this.session.sendHero(choices);
    this.#isDone = true;
  }

  /** Holds the player on their character, or on the load screen once the host is loading. */
  #showWait(): void {
    if(this.#busy) return;
    const { activeModals, InGameWaitBox, InGameWaitScreen, MenuLobby, MenuMultiplayer } = GameState.MenuManager;
    const { lobby } = this.session;
    const view = !lobby || GameState.module ? 'none' : this.#wait.look({
      stage: lobby.stage, isDone: this.#isDone, isReceiving: this.#isReceiving,
      hasLobby: !!MenuLobby, isInLobby: (MenuMultiplayer.isVisible() || !!MenuLobby?.isVisible()) && !activeModals.length,
    });
    if(view === 'lobby') this.#returnToLobby();
    InGameWaitBox?.tell(view === 'box' && lobby ? this.#waitLook(lobby.stage) : this.#isCutOff() ? this.#cutOffLook() : undefined);
    if(view === 'load') void InGameWaitScreen?.await(lobby?.area ?? '', guestWaitNotice(HostStage.Loading, this.session.hostName));
    else InGameWaitScreen?.uncover();
  }

  /** Nothing this player does arrives while the host is silent. */
  #isCutOff(): boolean {
    return !!GameState.module && this.session.loadedSnapshot > 0 && this.session.lobby?.stage === HostStage.Playing && this.session.connection.isSilent;
  }

  #cutOffLook(): WaitLook {
    return {
      message: `${this.session.hostName} is not responding.\n\nThe game goes on once they are back.`,
      main: { label: 'Leave Game', act: () => { asksBeforeLeaving(() => GameState.GameOverManager.QuitToMainMenu()); } },
    };
  }

  #returnToLobby(): void {
    if(this.#isReturning || !GameState.CharGenManager.isOpen()) return;
    this.#isReturning = true;
    const { MainMenu, MenuMultiplayer } = GameState.MenuManager;
    this.#menus = MainMenu.Start().then(() => {
      if(!this.#busy && !this.session.connection.closed) MenuMultiplayer.open();
    }).catch((e: unknown) => console.error('Could not go back to the lobby', e)).finally(() => { this.#isReturning = false; });
  }

  #waitLook(stage: HostStage): WaitLook {
    // The host goes ahead without anyone who is still making a character.
    const mayChange = stage !== HostStage.Loading && stage !== HostStage.Playing;
    return {
      message: guestWaitNotice(stage, this.session.hostName),
      main: { label: 'Leave Game', act: () => { asksBeforeLeaving(() => void GameState.MenuManager.MainMenu.Start()); } },
      back: mayChange ? { label: 'Change Character', act: () => {
        this.#isDone = false;
        if(!GameState.CharGenManager.isOpen()) this.makeHero();
      } } : undefined,
    };
  }

  /** Loads the newest snapshot; one that arrives meanwhile is loaded next. */
  async #load(): Promise<void> {
    if(this.#busy) return;
    this.#busy = true;
    this.#isDone = this.#isReceiving = false;
    this.#wait.reset();
    GameState.MenuManager.InGameWaitScreen?.handOver();
    try{
      while(this.#loading && !this.session.connection.closed){
        const { id, data } = this.#loading;
        this.#loading = undefined;
        this.#isOver = false;
        this.#pazaak.end();
        this.#leaveTrade();
        this.#shared?.end();
        this.#shared = undefined;
        this.#applier = new WorldApplier();
        this.#collector = new OrderCollector();
        this.#askedStealth = undefined;
        await Promise.all([this.#menus, this.#mods]);
        if(this.session.connection.closed) return;
        const before = GameState.module;
        await loadSnapshot(data);
        await this.#untilPlaying(before);
        if(this.#loading) continue;
        enterSavedHeroes();
        this.#shared = new SharedReceiver(this.#collector, this.#seat);
        this.#takeCharacter();
        this.session.snapshotLoaded(id);
      }
    }catch(e){
      console.error('Could not load the host\'s game', e);
      this.session.close(e instanceof MissingModule ? e.message : 'Could not load the host\'s game');
    }finally{
      this.#busy = false;
    }
  }

  #untilPlaying(before: unknown): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        const module = GameState.module;
        if(this.session.connection.closed || (module && module !== before && module.area && module.readyToProcessEvents && !GameState.loadingModule)) resolve();
        else setTimeout(check, 50);
      };
      check();
    });
  }

  get creature(): Creature | undefined {
    const id = this.session.self?.creatureId;
    return id ? GameState.PartyManager.party.find((c) => c?.id === id && !c.destroyed) : undefined;
  }

  /** The guest's own character leads the party on this machine, so the camera and controls follow it. */
  #takeCharacter(): void {
    const creature = this.creature;
    this.#applier.ownCreatureId = creature?.id ?? 0;
    const party = GameState.PartyManager.party;
    const before = party[0];
    setRemoteCreatures([]);
    if(creature && party[0] !== creature) GameState.PartyManager.SwitchLeaderAtIndex(party.indexOf(creature));
    setRemoteCreatures(party.filter((c) => c && c !== creature).map((c) => c.id));
    this.#shared?.dressStandIns();
    if(!creature || creature === before) return;
    this.#refreshMenus();
    // Whoever had it open is no longer theirs.
    const { MenuContainer } = GameState.MenuManager;
    if(MenuContainer?.bVisible) MenuContainer.close();
  }

  #partyChanged(): void {
    this.#takeCharacter();
    const { MenuPartySelection } = GameState.MenuManager;
    if(MenuPartySelection?.isVisible()) void MenuPartySelection.show();
  }

  /** The other menus notice by themselves that someone else leads. */
  #refreshMenus(): void {
    const { MenuManager } = GameState;
    for(const menu of [MenuManager.MenuCharacter, MenuManager.MenuInventory]){
      if(menu?.isVisible()) void menu.show();
    }
  }

  /** Has them go on as their hero, for what only the hero can do. */
  #callHero(hero: Creature): void {
    if(this.now() < this.#nextCall) return;
    this.#nextCall = this.now() + HERO_CALL_INTERVAL;
    askToPlay(hero);
  }

  /** Call once a frame, after the game has moved. */
  update(): void {
    this.session.update();
    if(this.#asked !== undefined && !this.#busy) this.makeHero(this.#asked);
    this.#tellMaking();
    this.#showWait();
    if(this.#isOver && !this.#busy && !GameState.MenuManager.MenuCredits.bVisible) this.#leaveStory();
    if(this.#busy || !this.session.loadedSnapshot || GameState.Mode === EngineMode.LOADING) return;
    // The host decides whether the game is paused, so a pause here is only a request.
    const paused = GameState.State === EngineState.PAUSED;
    if(paused !== this.#paused){
      this.#showPause();
      this.session.requestPause(paused);
    }
    this.#requests.update();
    this.#respec.update();
    this.#trade.update();
    this.#tips.update();
    this.#announceCharacter();
    this.#applier.leaveScene();
    this.#continueTraining();
    this.#eye.update(this.creature || GameState.Mode !== EngineMode.INGAME ? undefined : GameState.PartyManager.party[0], this.now());
    this.#sendOrders();
    this.#sendMove();
  }

  /** Pauses or goes on as the host does, with the same notice and sound. */
  #showPause(): void {
    const pauses = GameState.AutoPauseManager;
    pauses.SetPausedByCombat(this.#paused, this.#pauseReason);
    if(this.#paused) pauses.CurrentReason = this.#pauseReason;
  }

  /** Once the story has trained the player: asks for a class, then opens the first level in it. */
  #continueTraining(): void {
    const creature = ownHero();
    if(!creature || !this.creature || GameState.Mode !== EngineMode.INGAME) return;
    const step = isAwaitingTraining(creature) ? 'path' : isGuestHero(creature) && !isTaughtInPerson() && isNewJedi(creature) ? 'level' : '';
    if(creature !== this.creature){
      if((step && !this.#isPutOff) || this.#shared?.owesLevel) this.#callHero(creature);
      return;
    }
    // One that came while they played their companion.
    this.#shared?.openLevelUp();
    if(step === this.#training) return;
    this.#training = step;
    if(step === 'path') this.#picksPath(creature);
    else if(step === 'level') GameState.LevelUpManager.showLevelUpGUI(creature);
  }

  #picksPath(creature: Creature): boolean {
    if(this.#isPutOff || !isAwaitingTraining(creature)) return false;
    const { MenuManager, LevelUpManager } = GameState;
    MenuManager.MenuMultiplayer.openPage('Choose Your Path', pathRows(creature, (classId) => {
      MenuManager.MenuMultiplayer.close();
      if(classId !== undefined){
        this.#send(makeOrder(OrderKind.Train, { value: classId }));
        return;
      }
      this.#isPutOff = true;
      LevelUpManager.showLevelUpGUI(creature, true);
      this.#isPutOff = false;
    }));
    return true;
  }

  /** Waits a moment, as who plays whom goes back and forth while the party moves to another area. */
  #announceCharacter(): void {
    const name = this.creature?.getName();
    const now = this.now();
    // Nobody would see it over a conversation or a loading screen.
    if(name === this.#playing || GameState.Mode !== EngineMode.INGAME) this.#changedAt = now;
    else if(now - this.#changedAt >= SETTLE_TIME){
      this.#playing = name;
      this.events.characterChanged?.(name);
    }
  }

  #talk(move: TalkMove, reply: number): void {
    if(move === TalkMove.Reply){
      if(reply < 0 || !this.#seat.canPickReply(reply)) return;
      this.#seat.picked(reply);
    }
    this.#send(makeOrder(TALK_ORDERS[move], { value: reply }));
  }

  #send(order: Order): void {
    this.session.command(order.kind, encodeOrder(order));
  }

  #sendOrders(): void {
    const creature = this.creature;
    if(!creature || !this.#shared) return;
    for(const order of this.#collector.collect(creature)) this.#send(order);
    for(const order of this.#shared.collectGear(creature)) this.#send(order);
    const hidden = !!creature.stealthMode;
    const shown = this.#applier.isHidden(creature.id);
    if(hidden === shown) this.#askedStealth = undefined;
    else if(hidden !== this.#askedStealth){
      this.#askedStealth = hidden;
      this.#send(makeOrder(OrderKind.Stealth, { value: hidden ? 1 : 0 }));
    }
  }

  #sendMove(): void {
    const creature = this.creature;
    const control = creature?.playerControl;
    if(!creature || !control) return;
    const moving = !!control.active || Math.hypot(control.velX, control.velY) > 0;
    // One more after stopping, so the host ends in the same spot.
    if(!moving && !this.#moving) return;
    const now = this.now();
    if(moving && now < this.#nextMove) return;
    this.#nextMove = now + MOVE_INTERVAL;
    this.#moving = moving;
    const { x, y, z } = creature.position;
    this.session.move({ input: ++this.#input, x, y, z, facing: creature.rotation.z, moving, pose: creature.animationState.index & 0xffff, pace: creature.animSpeed });
  }

  close(reason?: string): void {
    this.session.close(reason);
  }

  #leaveTrade(): void {
    this.#requests.end();
    this.#trade.end();
    this.#playerActions = undefined;
  }

  #end(): void {
    this.#respec.stop();
    GameState.MenuManager.InGameWaitBox?.tell();
    GameState.MenuManager.InGameWaitScreen?.uncover();
    this.#movie.close();
    this.#pazaak.end();
    this.#leaveTrade();
    this.#shared?.end();
    this.#shared = undefined;
    setMultiplayerRole('single');
    dropSnapshotFolders();
  }
}
