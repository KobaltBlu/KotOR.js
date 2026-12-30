import type { WaitLook } from "@engine/games/kotor/menu/InGameWaitBox";
import { EventManager } from "@engine/managers/EventManager";
import { LEFT_GAME } from "@engine/multiplayer/session/GuestSession";
import { HostStage } from "@engine/multiplayer/session/HostStage";
import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import { resolvePlayerDriveLimits } from "@engine/controls/playerCamRelativeControl";
import { tickHeldMovement } from "@engine/controls/heldMovement";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineState } from "@engine/enums/engine/EngineState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Trigger } from "@engine/module/Trigger";
import type { Door } from "@engine/module/door/Door";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import type { Module } from "@engine/module/Module";
import type { Creature } from "@engine/module/creature/Creature";
import { commitMovement, resolvePlayerControlStep } from "@engine/movement";
import { carriedBy, creditsOf, mainBag, mainCredits, setBagOwners, withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { setGlobalOwners } from "@engine/multiplayer/private-talks/privateTalk";
import type { OwnGlobals } from "@engine/multiplayer/private-talks/privateTalk";
import { isGuestsOwn, setMultiplayerRole, setRemoteCreatures, showGift } from "@engine/multiplayer/multiplayerRole";
import { addHero, benchAll, benchHero, bringToLeader, campaignId, enterHero, findHero, heroName, isPresent, leaveArea, placeOf, shareOutCredits } from "@engine/multiplayer/hero/guestHeroes";
import type { GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { setFollowers } from "@engine/multiplayer/hero/followers";
import { checkPick, hasOpenPlace, NO_COMPANION, partyCompanions, travellingCompanions } from "@engine/multiplayer/hero/companionPick";
import { makeHero } from "@engine/multiplayer/hero/makeHero";
import { isAwaitingTraining, takeJediGear, trainHero } from "@engine/multiplayer/hero/jediTraining";
import { isGuestHero, storyParty } from "@engine/multiplayer/hero/storyParty";
import { giveCredits, giveItem } from "@engine/multiplayer/orders/giveItem";
import { clipText } from "@engine/multiplayer/wire/messages";
import type { HeroChoices, HeroLook } from "@engine/multiplayer/wire/messages";
import { HostMovie } from "@engine/multiplayer/movies/HostMovie";
import { HOST_PLAYER_ID, HostSession } from "@engine/multiplayer/session/HostSession";
import type { GameIdentity, Guest, HostEvents } from "@engine/multiplayer/session/HostSession";
import type { Item } from "@engine/module/Item";
import { Planetary } from "@engine/world/Planetary";
import { isStandInLeading } from "@engine/multiplayer/hero/standIn";
import { heroEntered, welcomeHero } from "@engine/multiplayer/mods/heroScripts";
import { readModScript } from "@engine/multiplayer/mods/multiplayerMods";
import { contentsKey } from "@engine/multiplayer/orders/takeFrom";
import { lookOfChoices, lookOfCreature } from "@engine/multiplayer/lobby/heroLook";
import type { Campaign } from "@engine/multiplayer/lobby/campaign";
import { NO_HERO } from "@engine/multiplayer/session/campaignInfo";
import { GuestOrders } from "@engine/multiplayer/orders/GuestOrders";
import { makeGuestSave } from "@engine/multiplayer/guest-saves/guestSave";
import type { SaveFiles } from "@engine/multiplayer/guest-saves/guestSave";
import { zipFiles } from "@engine/multiplayer/snapshot/zippedFiles";
import { HostPazaak } from "@engine/multiplayer/pazaak/HostPazaak";
import { OrderKind } from "@engine/multiplayer/orders/Order";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { AwayReason, encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { ConversationSeat, listNames, TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import { conversationTable } from "@engine/multiplayer/shared/conversationTable";
import { HostPlayerActions } from "@engine/multiplayer/player-actions/HostPlayerActions";
import { HostRequests } from "@engine/multiplayer/player-actions/HostRequests";
import { actionsOn } from "@engine/multiplayer/player-actions/playerAction";
import { PAZAAK_EVENT, TRADE_EVENT } from "@engine/multiplayer/player-actions/playerRequest";
import type { PlayerNews } from "@engine/multiplayer/player-actions/playerRequest";
import { HostRespec } from "@engine/multiplayer/respec/HostRespec";
import { RespecScreen } from "@engine/multiplayer/respec/RespecScreen";
import { RequestScreen } from "@engine/multiplayer/player-actions/RequestScreen";
import { HostTrade } from "@engine/multiplayer/trade/HostTrade";
import { TradeScreen } from "@engine/multiplayer/trade/TradeScreen";
import { HostConversation } from "@engine/multiplayer/shared/HostConversation";
import { QueueSerials } from "@engine/multiplayer/shared/QueueSerials";
import { commonTopics, queueTopic, shareItem, stockTopic } from "@engine/multiplayer/shared/sharedTopics";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { HostFade } from "@engine/multiplayer/shared/ScriptFade";
import { restrictedTopic, tokensTopic } from "@engine/multiplayer/shared/scriptState";
import { roomsTopic, videoEffectTopic } from "@engine/multiplayer/shared/sharedScenery";
import { areaSoundTopic, soundObjectsTopic } from "@engine/multiplayer/shared/sharedSounds";
import { MOST_TIPS, tipsTopic } from "@engine/multiplayer/shared/TutorialTips";
import { VisualSender } from "@engine/multiplayer/shared/VisualSender";
import { partyTopics, standInTopic } from "@engine/multiplayer/shared/partyTopics";
import { SharedView } from "@engine/multiplayer/shared/SharedView";
import { saveInMemory, takeSnapshot } from "@engine/multiplayer/snapshot/gameSnapshot";
import type { ReplicaKind } from "@engine/multiplayer/world/ObjectState";
import { ArrivalWait } from "@engine/multiplayer/game/ArrivalWait";
import { RemoteWalk } from "@engine/multiplayer/world/RemoteWalk";
import { isWalkPose } from "@engine/multiplayer/world/walkPose";
import { WorldCapture } from "@engine/multiplayer/world/WorldCapture";
import { NEAR_INTERVAL, WorldView } from "@engine/multiplayer/world/WorldView";
import { GameState } from "@engine/runtime/GameState";
import { SaveGame } from "@engine/save/SaveGame";
import { Vector3 } from "@math";

/** Stands for the player's own character, who has no companion number. */
const PLAYER_CHARACTER = -1;
/** What a challenge is for, as in "You can't play Pazaak right now". */
const PAZAAK = 'play Pazaak';

const AUTOSAVE_SLOT = 1;
/** Seconds without a scene after arriving. */
const AUTOSAVE_DELAY = 3;
/** What a guest's copies of the host's quick and automatic saves are called, as those have no name. */
const SLOT_TITLES = ['Multiplayer quicksave', 'Multiplayer autosave'];
/** Seconds before trying again when the game could not be packed up for guests. */
const SNAPSHOT_RETRY = 5;
/** Seconds; a slower frame than this doesn't use up the others' time to pick a reply. */
const LONGEST_FRAME = 0.25;
/** Seconds; guests can't be kept waiting for a model that never loads. */
const LONGEST_WAIT = 3;
/** Metres; a player who gets this far in one frame was put there by a script, and guests' characters come along. */
const SCRIPTED_JUMP = 5;
/** How fast a guest's steps may be played. */
const SLOWEST_PACE = 0.1;
const FASTEST_PACE = 4;

/** Metres a guest steps back from the way out before they can ask to leave again. */
const ASK_AGAIN_DISTANCE = 3;
const LOOKS_INTERVAL = 1;

const partyKey = (creature: Creature) => creature.npcId ?? PLAYER_CHARACTER;

interface Seat {
  /** The party member this guest plays, kept across areas; undefined while watching. */
  member?: number;
  /** The character made for this guest. */
  hero?: GuestHero;
  /** The last character they made, for any game that has none of theirs. */
  choices?: HeroChoices;
  /** It is in a game already, so a new game asks for another. */
  isUsed?: boolean;
  /** Asked for one, and has not sent it yet. */
  isAsked?: boolean;
  /** Has the character creation screens open, asked or not. */
  isMaking?: boolean;
  /** The Jedi class they picked, for when the story has trained the player. */
  path?: number;
  walk: RemoteWalk;
  view?: WorldView;
  shared?: SharedView;
}

/** Runs the game for everyone: hands out party members, sends the world and takes guests' moves. */
export class HostGame {
  readonly session: HostSession;
  readonly walks = new Map<number, RemoteWalk>();
  #seats = new Map<number, Seat>();
  /** A guest's choice of companion is being carried out. */
  #picking = false;
  /** The party is on its way out, once these guests have chosen a companion. */
  #leaving?: { module: Module | undefined; choosing: Set<number>; goOn: () => void };
  /** The host has just been on the party screen, and guests have yet to hear of a place left open. */
  #tellsPlace = false;
  #capture = new WorldCapture();
  #nextCapture = 0;
  #snapshotModule?: Module;
  /** Players' characters when the snapshot was made. */
  #snapshotPlayers = '';
  /** Everyone in the party as guests know it. */
  #knownParty = '';
  /** When guests hear of a new companion even if there is no model yet; 0 while nobody is on the way. */
  #waitUntil = 0;
  #snapshot?: Uint8Array;
  #present: [number, ReplicaKind][] = [];
  /** Belongings as they were in the snapshot, which guests therefore already have. */
  #sharedInSnapshot = new SharedView();
  #serials = new QueueSerials();
  #conversation = new HostConversation(() => [HOST_PLAYER_ID, ...this.session.playing().map((g) => g.id)], (player, classId) => {
    const seat = this.#seats.get(player);
    if(seat) seat.path = classId;
  }, (owner) => isGuestHero(owner) ? this.#playerOf(owner)?.id : HOST_PLAYER_ID, () => this.#payer());
  #seat = new ConversationSeat(conversationTable(() => this.session.players(), () => HOST_PLAYER_ID, () => this.now()));
  #seatMark = '';
  #lastUpdate = 0;
  #orders = new GuestOrders(this.#serials, {
    creatureOf: (playerId) => this.creatureOf(playerId),
    resend: (playerId, withItems) => this.#seats.get(playerId)?.shared?.forget('', withItems),
    share: (guest, kind, data) => this.session.sendEvent(guest, kind, data),
    known: (playerId) => this.#seats.get(playerId)?.shared?.items ?? new Map(),
    bagOf: (playerId) => this.#bagOf(playerId),
    give: (from, item, to, count) => this.#give(from, item, to, count),
    giveCredits: (from, amount, to) => this.#giveCredits(from, amount, to),
    askToSave: (guest) => this.#askToSave(guest),
    askToLeave: (playerId) => this.#askToLeave(playerId),
    askToTravel: (playerId, planet) => this.#askToTravel(playerId, planet),
    pickCompanion: (playerId, npcId) => this.#pickCompanion(playerId, npcId),
    play: (playerId, creature) => this.#play(playerId, creature),
    respec: (playerId, choices) => this.#respec.take(playerId, choices),
    talk: (playerId, move, reply) => this.#conversation.move(playerId, move, reply),
    pazaak: (playerId, order) => this.#pazaak.take(playerId, order),
    playerAction: (playerId, creature, action) => this.#playerActions.take(playerId, creature, action),
    trade: (playerId, order) => this.#trade.take(playerId, order),
    answer: (playerId, request, isYes) => this.#requests.answer(playerId, request, isYes),
    challenge: (playerId, rival, wager) => this.#challenge(playerId, rival, wager),
    sawTip: (playerId, id) => { if(id >= 0 && id < MOST_TIPS) this.#seats.get(playerId)?.hero?.tips.add(id); },
  });
  #pazaak = new HostPazaak({
    self: HOST_PLAYER_ID,
    playerOf: (creature) => creature && creature === GameState.PartyManager.Player ? HOST_PLAYER_ID : this.#playerOf(creature)?.id,
    creatureOf: (playerId) => this.#seats.get(playerId)?.hero?.live ?? this.creatureOf(playerId),
    tell: (playerId, kind, data) => {
      const guest = this.session.playing().find((g) => g.id === playerId);
      if(guest) this.session.sendEvent(guest, kind, data);
    },
    bagOf: (playerId) => this.#bagOf(playerId),
    creditsOf: (playerId) => this.#creditsOf(playerId),
    report: (playerId, words) => this.#tellPlayer(playerId, { words, received: false }),
  });
  #requests = new HostRequests({
    nameOf: (playerId) => this.#nameOf(playerId),
    charactersOf: (playerId) => this.#charactersOf(playerId),
    isPlayingPazaak: () => this.#pazaak.isOn(),
    isTrading: (playerId) => this.#trade.isTrading(playerId),
    tell: (playerId, news) => this.#tellPlayer(playerId, news),
  }, () => this.now());
  #trade = new HostTrade({
    nameOf: (playerId) => this.#nameOf(playerId),
    bagOf: (playerId) => this.#bagOf(playerId),
    tell: (playerId, news) => this.#tellPlayer(playerId, news),
  }, this.#requests);
  /** The host's own view of a trade they are in, and of what others ask. */
  #tradeScreen = new TradeScreen((order) => this.#hand(() => this.#trade.take(HOST_PLAYER_ID, order)));
  #requestScreen = new RequestScreen((order) => this.#hand(() => {
    if(order.kind === OrderKind.Challenge) this.#challenge(HOST_PLAYER_ID, order.value, order.extra);
    else this.#requests.answer(HOST_PLAYER_ID, order.item, order.value === 1);
  }));
  /** The host's own choices when they start over. */
  #respecScreen = new RespecScreen((choices, npcId) => this.#hand(() => this.#respec.take(HOST_PLAYER_ID, choices, npcId)));
  #respec = new HostRespec({
    ownerOf: (creature) => [HOST_PLAYER_ID, ...this.session.playing().map((g) => g.id)].find((player) => this.#charactersOf(player).some((c) => c.id === creature)),
    heroOf: (playerId) => this.#heroOf(playerId),
    isHost: (playerId) => playerId === HOST_PLAYER_ID,
    tell: (playerId, words) => this.#tellPlayer(playerId, { words, received: false }),
    offer: (playerId, offer) => {
      const guest = this.session.playing().find((g) => g.id === playerId);
      if(playerId === HOST_PLAYER_ID) this.#respecScreen.offer(offer);
      else if(guest) this.session.sendEvent(guest, SharedEvent.Respec, encodeShared(SharedEvent.Respec, { fee: offer.fee, hero: offer.file.getExportBuffer() }));
    },
  });
  #tradeMark = '';
  #fade = new HostFade();
  #playerActions = new HostPlayerActions([
    {
      id: 'trade', name: 'Trade', icon: 'mp_act_trade', event: TRADE_EVENT,
      // While someone plays Pazaak the others can only watch.
      obstacle: (from, to) => this.#pazaak.isOn() || !this.#hasOwnThings(from, to) ? undefined : this.#trade.obstacle(from, to),
      act: (from, to) => this.#trade.ask(from, to),
      actForScript: (from, to) => this.#trade.askLater(from, to),
    },
    {
      id: 'pazaak', name: 'Play Pazaak', icon: 'mp_act_pazaak', event: PAZAAK_EVENT,
      obstacle: (from, to) => this.#pazaak.isOn() || !this.#hasOwnThings(from, to) ? undefined
        : this.#requests.obstacle(from, to, PAZAAK) || (this.#pazaak.hasCards() ? '' : 'The party has too few Pazaak cards'),
      act: (from, to) => this.#askWager(from, to),
      actForScript: (from, to) => this.#requests.later(from, to, PAZAAK, () => this.#askWager(from, to)),
    },
    {
      id: 'watch', name: 'Watch Pazaak', icon: 'mp_act_pazaak',
      obstacle: (from, to) => this.#pazaak.canWatch(from, to) ? '' : undefined,
      act: (from) => this.#pazaak.watch(from),
    },
  ], () => [HOST_PLAYER_ID, ...this.session.playing().map((g) => g.id)].map((player) => ({ player, characters: this.#charactersOf(player).map((c) => c.id) })));
  #movie = new HostMovie({
    self: HOST_PLAYER_ID,
    players: () => [HOST_PLAYER_ID, ...this.session.guests.filter((g) => g.connection && !this.isMaking(g.id) && !this.#isLoading(g)).map((g) => g.id)],
    isGathering: () => this.#isGathering(),
    nameOf: (player) => this.session.players().find((p) => p.id === player)?.name ?? '',
    tell: (movie) => this.session.sendMovie(movie),
    over: () => this.#arrival.restart(),
  });
  #taking = false;
  /** The container the host has open and what is in it. */
  #hostSees = '';
  /** The stock of the shop the host is in, and what the host can spend and sell there. */
  #hostShop = '';
  #hostBag = '';
  /** The host's game was saved on the way here, and guests have no such save yet. */
  #owesAutosave = false;
  #quietSince = 0;
  #nextSnapshot = 0;
  #waiting = new Set<number>();
  #paused = false;
  #pauseReason = AutoPauseState.Generic;
  #away = AwayReason.Back;
  /** Where the host's character was outside of conversations. */
  #playerAt?: { module: Module; x: number; y: number };
  /** The area everyone has arrived in, or the host would not wait any longer. */
  #startedIn?: Module;
  #area?: Module;
  /** The last area that was shown or covered up. */
  #seen?: Module;
  #notice = '';
  #arrival = new ArrivalWait<Module>(() => this.now());
  /** Starts the new game that waits for the others' characters. */
  #begin?: () => void;
  /** The area that is about to load. */
  #nextArea = '';
  /** Where guests stood when they asked to go on to another area. */
  #exits = new Map<number, { module: Module | undefined; x: number; y: number }>();
  #looks = '';
  #nextLooks = 0;
  /** What the lobby is about to start. */
  #campaign?: Campaign;
  #loadBegins = ({ name }: { name: string }) => { this.#nextArea = name; this.tellStage(true); };

  constructor(identity: GameIdentity, name: string, private events: HostEvents = {}, private now: () => number = () => performance.now() / 1000){
    this.session = new HostSession(identity, name, {
      ...events,
      guestJoined: (guest) => { this.#join(guest); events.guestJoined?.(guest); },
      guestLoaded: (guest) => { this.#loaded(guest); events.guestLoaded?.(guest); },
      guestLeft: (guest, reason) => { this.#pazaak.left(guest.id); this.#requests.left(guest.id); this.#trade.left(guest.id); this.#respec.forget(guest.id); this.#orders.forget(guest.id); this.#refreshRemote(); this.#movie.playersChanged(); events.guestLeft?.(guest, reason); this.#chose(guest.id); if(reason === LEFT_GAME) this.#walkedOut(guest); },
      guestRemoved: (guest) => { this.#pazaak.left(guest.id); this.#requests.left(guest.id); this.#trade.left(guest.id); this.#respec.forget(guest.id); this.#benchHero(guest.id); this.#seats.delete(guest.id); this.#refreshRemote(); events.guestRemoved?.(guest); this.#chose(guest.id); },
      heroMade: (guest, choices) => this.#takeHero(guest, choices),
      makingHero: (guest, open) => {
        const seat = this.#seats.get(guest.id);
        if(seat) seat.isMaking = open;
        this.session.sendLobby();
      },
      move: (guest, move) => this.#seats.get(guest.id)?.walk.report(move),
      command: (guest, { commandId, type, body }) => {
        const refusal = this.#orders.run(guest, type, body);
        if(refusal) this.session.refuseCommand(guest, commandId, refusal);
      },
      movieAnswer: (guest, { serial, skip }) => {
        if(skip) this.#movie.wantsToSkip(guest.id, serial);
        else this.#movie.finished(guest.id, serial);
      },
      pauseRequest: (_guest, paused) => {
        if(this.#away !== AwayReason.Back) return;
        GameState.AutoPauseManager.SetPausedByCombat(paused);
        this.#sendPause();
      },
    });
    this.session.lookOf = (playerId) => this.#lookOf(playerId);
    this.session.isMaking = (playerId) => this.isMaking(playerId);
    setMultiplayerRole('host', {
      drive: (creature, delta) => this.#drive(creature, delta),
      container: (creature, container) => {
        const guest = this.#playerOf(creature);
        if(guest) this.#orders.openContainer(guest, container);
      },
      isInUse: (container) => this.#orders.isInUse(container),
      screen: (creature, request) => {
        const guest = this.#playerOf(creature);
        if(guest) this.#orders.openScreen(guest, request);
      },
      bark: (entry, screenX, screenY) => {
        const { dialog } = GameState.CutsceneManager;
        if(!dialog?.resref) return;
        const line = encodeShared(SharedEvent.Bark, { resref: dialog.resref, entry: dialog.entryList.indexOf(entry), screenX, screenY });
        this.#shareTokens();
        this.#tellAll(SharedEvent.Bark, line);
      },
      barkLine: (strRef) => {
        this.#shareTokens();
        this.#tellAll(SharedEvent.BarkLine, encodeShared(SharedEvent.BarkLine, { strRef }));
      },
      clicksHeld: (seconds) => this.#tellAll(SharedEvent.NoClicks, encodeShared(SharedEvent.NoClicks, { seconds })),
      messageBox: (strRef, icon) => {
        this.#shareTokens();
        this.#tellAll(SharedEvent.MessageBox, encodeShared(SharedEvent.MessageBox, { strRef, icon: clipText(icon, 64) }));
      },
      datapad: (item) => this.#tellAll(SharedEvent.Datapad, encodeShared(SharedEvent.Datapad, { item: shareItem(item, new Map()) })),
      scriptFaded: () => this.#fade.follow(),
      areaLeft: leaveArea,
      tip: (id) => this.#shareTip(id),
      talk: (move, reply) => this.#talk(move, reply),
      conversation: () => this.session.playing().length ? this.#seat.look() : undefined,
      saved: async (dir, slot, name, isLeaving) => {
        // The game itself reads a save made on the way only from its own slot, so guests get an ordinary one on arrival.
        if(isLeaving) this.#owesAutosave = true;
        else await this.#shareSave(dir, slot, name);
      },
      heroMade: (begin) => this.#holdsNewGame(begin),
      partyPicked: (goOn) => {
        if(goOn) return this.#holdsExit(goOn);
        this.#tellsPlace = true;
        return false;
      },
      exit: (creature, exit, goOn) => this.#askToGoOn(creature, exit, goOn),
      leaveQuestion: () => {
        const names = this.session.guests.filter((g) => g.connection).map((g) => g.name);
        return `Stop hosting? ${names.length ? `${listNames(names)} will return to their main menu.` : 'Your invite code will stop working.'}`;
      },
      holdsStart: () => this.#holdsStart() || this.#pazaak.notice(),
      movies: this.#movie,
      pazaak: this.#pazaak,
      storyEnded: () => this.#tellAll(SharedEvent.Away, encodeShared(SharedEvent.Away, { reason: AwayReason.Ended })),
      credits: (isTransparent, music) => this.#tellAll(SharedEvent.Credits, encodeShared(SharedEvent.Credits, { isTransparent, music })),
      others: () => this.session.guests.filter((g) => g.connection && this.#hasOwnThings(g.id)).map(({ id, name }) => ({ id, name })),
      give: (item, player, count) => this.#hand(() => this.#give(HOST_PLAYER_ID, item, player, count)),
      giveCredits: (amount, player) => this.#hand(() => this.#giveCredits(HOST_PLAYER_ID, amount, player)),
      playerActions: (creature) => actionsOn(this.#playerActions.listFor(HOST_PLAYER_ID), creature),
      actOnPlayer: (creature, action) => this.#hand(() => this.#playerActions.take(HOST_PLAYER_ID, creature.id, action)),
      signalled: (from, to, event) => this.#respec.signalled(from.id, to.id, event) || this.#playerActions.signalled(from.id, to.id, event),
      log: ({ list, words, speaker = '', color = 0, type = 0 }) => this.#tellAll(SharedEvent.Log, encodeShared(SharedEvent.Log, {
        list, words: clipText(words, 4096), speaker: clipText(speaker, 256), color: color >>> 0, type: type >>> 0,
      })),
      influence: (npcId, isGain) => this.#tellAll(SharedEvent.InfluenceChange, encodeShared(SharedEvent.InfluenceChange, { npcId, isGain })),
      gained: (bag, { update, value, name }) => {
        const guest = this.session.playing().find((g) => this.#seats.get(g.id)?.hero?.bag === bag);
        if(guest) this.session.sendEvent(guest, SharedEvent.BagNews, encodeShared(SharedEvent.BagNews, { update, value, name: clipText(name, 256) }));
      },
      visuals: new VisualSender((kind, data) => this.#tellAll(kind, data)),
    });
    EventManager.AddListener('module.load', this.#loadBegins);
  }

  #tellAll(kind: SharedEvent, data: Uint8Array): void {
    for(const guest of this.session.playing()) this.session.sendEvent(guest, kind, data);
  }

  /** A line may hold a word that a script has only just set. */
  #shareTokens(): void {
    for(const guest of this.session.playing()){
      this.#seats.get(guest.id)?.shared?.update(tokensTopic(), (kind, data) => this.session.sendEvent(guest, kind, data));
    }
  }

  /** Each player has tutorial messages of their own. Only the host plays the minigames, so guests need no help with them. */
  #shareTip(id: number): void {
    if(GameState.module?.area?.miniGame) return;
    for(const guest of this.session.playing()){
      const seat = this.#seats.get(guest.id);
      if(!seat?.shared || seat.hero?.tips.has(id)) continue;
      const send = (kind: SharedEvent, data: Uint8Array) => this.session.sendEvent(guest, kind, data);
      if(seat.hero) seat.shared.update([tipsTopic(seat.hero.tips)], send);
      send(SharedEvent.Tip, encodeShared(SharedEvent.Tip, { id }));
    }
  }

  #join(guest: Guest): void {
    let seat = this.#seats.get(guest.id);
    if(!seat) this.#seats.set(guest.id, seat = { walk: new RemoteWalk() });
    seat.isAsked = seat.isMaking = false;
    this.#waiting.add(guest.id);
    this.#seatGuests();
  }

  setCampaign(campaign: Campaign): void {
    this.#campaign = campaign;
    this.session.setCampaign(campaign.info, campaign.picture);
  }

  /** Who this player is about to play, as far as anyone knows yet. */
  #lookOf(playerId: number): HeroLook {
    const seat = this.#seats.get(playerId);
    const live = GameState.module && (playerId === HOST_PLAYER_ID ? GameState.PartyManager.Player : seat?.hero?.live);
    if(live) return lookOfCreature(live);
    if(playerId === HOST_PLAYER_ID) return this.#campaign?.host ?? NO_HERO;
    // Not from the list of players, which asks for this in turn.
    const name = this.session.guests.find((g) => g.id === playerId)?.name ?? '';
    const known = this.#campaign?.guests.get(name);
    return known ?? (seat?.choices && !seat.isUsed ? lookOfChoices(seat.choices) : NO_HERO);
  }

  /** Whether this guest has yet to finish a character. */
  isMaking(playerId: number): boolean {
    const seat = this.#seats.get(playerId);
    return !!(seat?.isAsked || seat?.isMaking);
  }

  #askHero(guest: Guest, seat: Seat, reason = ''): void {
    if(!guest.connection || (seat.isAsked && !reason)) return;
    seat.isAsked = true;
    guest.ready = false;
    this.session.sendLobby();
    this.session.askHero(guest, reason);
    if(!reason) this.events.heroAsked?.(guest);
  }

  #takeHero(guest: Guest, choices: HeroChoices): void {
    const seat = this.#seats.get(guest.id);
    if(!seat) return;
    try{
      makeHero(choices);
    }catch(e){
      if(!(e instanceof OrderRefused)) console.error('Could not make a guest\'s character', e);
      this.#askHero(guest, seat, `${e instanceof OrderRefused ? e.message : 'The host could not use that character'}. Please make another.`);
      return;
    }
    seat.choices = choices;
    seat.isUsed = false;
    seat.isAsked = seat.isMaking = false;
    guest.ready = true;
    this.session.sendLobby();
    this.events.heroMade?.(guest, choices);
  }

  /** The host is making a character for a new game, so the others do too. */
  #askForNewGame(): void {
    for(const guest of this.session.guests){
      const seat = this.#seats.get(guest.id);
      if(!seat) continue;
      if(seat.choices && !seat.isUsed){
        // The host went ahead, and they have nothing left to do.
        if(!guest.ready && !seat.isMaking){
          guest.ready = true;
          this.session.sendLobby();
        }
        continue;
      }
      seat.choices = undefined;
      this.#askHero(guest, seat);
    }
  }

  /** Who a new game waits for. Someone who lost the connection while making a character is expected back. */
  #isExpected(guest: Guest): boolean {
    return this.isMaking(guest.id) || (!!guest.connection && !guest.ready);
  }

  /** The host's character is done. The new game waits for the others, if they are not. */
  #holdsNewGame(begin: () => void): boolean {
    this.#begin = begin;
    if(!this.#waitsForPlayers()) this.#startWaitingGame();
    return true;
  }

  /** Someone who chose to go is not expected back, but the host decides whether to play without them. */
  #walkedOut(guest: Guest): void {
    const seat = this.#seats.get(guest.id);
    if(seat) seat.isAsked = seat.isMaking = false;
    if(!this.#begin || this.#waitsForPlayers()) return;
    this.#begin = undefined;
    GameState.MenuManager.InGameConfirm.fromString(`${guest.name} left the game.\n\nPick Play to start without them.`.replace(/[<>]/g, ''));
  }

  /** Who the host waits for before a new game. */
  #waitLook(): WaitLook | undefined {
    if(!this.#begin) return undefined;
    const expected = this.session.guests.filter((g) => this.#isExpected(g));
    const making = expected.filter((g) => g.connection).map((g) => g.name);
    const dropped = expected.filter((g) => !g.connection).map((g) => g.name);
    return {
      message: [
        making.length ? `Waiting for ${listNames(making)} to finish their character.` : '',
        dropped.length ? `Waiting for ${listNames(dropped)} to reconnect.` : '',
      ].filter(Boolean).join('\n\n') || 'Someone wants to join your game.',
      main: { label: 'Start Without Waiting', act: () => this.#startWaitingGame() },
      back: { label: 'Back', act: () => { this.#begin = undefined; } },
    };
  }

  /** Lets guests know what they wait for. */
  tellStage(isLoading = false): void {
    const { loadingModule, module, CharGenManager } = GameState;
    if(module && !loadingModule && !isLoading) this.#nextArea = '';
    const stage = this.#nextArea ? HostStage.Loading : module ? HostStage.Playing
      : this.#begin ? HostStage.Waiting : CharGenManager.isOpen() ? HostStage.MakingHero : HostStage.Idle;
    this.session.setStage(stage, this.#nextArea);
  }

  #waitsForPlayers(): boolean {
    return this.session.pendingRequests.length > 0 || this.session.guests.some((g) => this.#isExpected(g));
  }

  /** Those who are not ready join once they are. */
  #startWaitingGame(): void {
    const begin = this.#begin;
    if(!begin) return;
    this.#begin = undefined;
    this.#nextArea = GameState.CharGenManager.getStartModuleResRef();
    this.tellStage();
    begin();
  }

  /** Gives each guest without a character the first party member nobody plays. */
  #seatGuests(): void {
    const party = GameState.PartyManager.party.filter((c) => !!c);
    const taken = new Set<number>(party.length ? [partyKey(party[0])] : []);
    for(const seat of this.#seats.values()){
      const companion = seat.hero?.companion;
      // While an area loads nobody is there yet.
      if(seat.hero && companion !== undefined && party.length && (taken.has(companion) || !party.some((c) => partyKey(c) === companion))) seat.hero.companion = undefined;
      if(seat.member === undefined) continue;
      // The host leads with this one now, or it left the party.
      if(taken.has(seat.member) || !party.some((c) => partyKey(c) === seat.member)) seat.member = undefined;
      else taken.add(seat.member);
    }
    for(const seat of this.#seats.values()){
      if(seat.member !== undefined || !seat.hero) continue;
      const free = party.find((c) => c.npcId === seat.hero?.number) ?? party.find((c) => !isGuestHero(c) && c !== GameState.PartyManager.Player && !taken.has(partyKey(c)));
      if(!free) break;
      seat.member = partyKey(free);
      taken.add(seat.member);
    }
    this.#refreshRemote();
  }

  /** Brings in the hero of every guest whose hero is not in this area yet. While a companion stands in for the player they wait, and guests watch. */
  #enterHeroes(): void {
    if(!GameState.PartyManager.Player?.model || !GameState.PartyManager.party[0]) return;
    const isAway = isStandInLeading();
    if(isAway) benchAll();
    const entered: GuestHero[] = [];
    for(const guest of this.session.guests){
      const seat = this.#seats.get(guest.id);
      if(!seat || (seat.hero && isPresent(seat.hero))) continue;
      const known = findHero(guest.name, (hero) => [...this.#seats.values()].some((s) => s.hero === hero), seat.hero);
      if(!known){
        seat.hero = undefined;
        if(!seat.choices) this.#askHero(guest, seat);
        // Coming in during a scene would interrupt it for the players who are in it.
        if(!seat.choices || seat.isMaking || (GameState.Mode === EngineMode.DIALOG && this.session.playing().length)) continue;
        seat.isUsed = true;
      }
      seat.hero = known ?? addHero(guest.name, makeHero(seat.choices!, GameState.PartyManager.Player.experience));
      seat.isAsked = seat.isMaking = false;
      shareOutCredits(seat.hero);
      if(isAway) continue;
      enterHero(seat.hero);
      // They go on as the companion they played in the area before.
      if(seat.member === undefined || seat.member !== seat.hero.companion) seat.member = seat.hero.number;
      entered.push(seat.hero);
    }
    if(!entered.length) return;
    this.#seatGuests();
    // Only now does each hero have a bag to put things in.
    for(const { hero } of this.#seats.values()) if(hero) welcomeHero(hero);
    for(const hero of entered) heroEntered(hero, readModScript).catch((e: unknown) => console.error('A mod\'s script for a hero who came in failed', e));
  }

  #benchHero(playerId: number): void {
    const hero = this.#seats.get(playerId)?.hero;
    if(hero) benchHero(hero);
  }

  /** Who is still on the way to an area the party just entered. */
  #holdsStart(): string {
    const { module } = GameState;
    if(!module?.readyToProcessEvents || module === this.#startedIn) return '';
    const late = this.#late(module);
    const notice = this.#arrival.hold(module, late.map((g) => g.name));
    const { InGameWaitScreen } = GameState.MenuManager;
    if(notice){
      this.#notice = notice;
      // Nobody has seen anything of it yet. Later only a scene stops, for someone who comes in.
      if(module !== this.#seen && !GameState.loadingModule && GameState.Mode !== EngineMode.GUI){
        this.#seen = module;
        InGameWaitScreen?.cover();
      }
      return notice;
    }
    this.#seen = this.#startedIn = module;
    InGameWaitScreen?.uncover();
    // Not even one frame of the game may go by before the movie.
    return this.#movie.release() ? this.#notice : '';
  }

  /** Who has not loaded this area yet. */
  #late(module: Module): Guest[] {
    return this.session.guests.filter((g) => g.connection && !this.isMaking(g.id) && !(this.#snapshotModule === module && g.loadedSnapshot));
  }

  #isGathering(): boolean {
    const { module } = GameState;
    return !!module && module !== this.#startedIn && !module.area?.miniGame && this.#late(module).length > 0;
  }

  /** They were sent this area, and can't watch anything until they have it. */
  #isLoading(guest: Guest): boolean {
    return !!GameState.module && GameState.module === this.#snapshotModule && !guest.loadedSnapshot;
  }

  /** The story made the player a Jedi, or gave them their lightsaber: the others' heroes get the same. */
  #trainHeroes(): void {
    if(GameState.Mode === EngineMode.DIALOG) return;
    for(const [playerId, seat] of this.#seats){
      const { hero, path } = seat;
      if(!hero?.live) continue;
      if(path !== undefined && isAwaitingTraining(hero.live)){
        seat.path = undefined;
        trainHero(hero.live, path);
      }
      const guest = this.session.guests.find((g) => g.id === playerId);
      for(const item of takeJediGear(hero)) if(guest) this.#tellGift(guest, 'Master Zhar', item.getName());
    }
  }

  #tellGift(guest: Guest, from: string, item: string): void {
    this.session.sendEvent(guest, SharedEvent.Gift, encodeShared(SharedEvent.Gift, { from, item: clipText(item, 256) }));
  }

  /** Guests' characters follow when a script moves the player somewhere else. */
  #gatherHeroes(module: Module): void {
    const { Player, party } = GameState.PartyManager;
    if(!Player || GameState.Mode === EngineMode.DIALOG) return;
    const { x, y } = Player.position;
    const before = this.#playerAt;
    this.#playerAt = { module, x, y };
    if(before?.module !== module || Math.hypot(x - before.x, y - before.y) < SCRIPTED_JUMP) return;
    for(const member of party) if(isGuestHero(member) || isGuestsOwn(member)) bringToLeader(member);
  }

  /** Puts a guest's choice in the party in place of the companion they had. */
  #pickCompanion(playerId: number, npcId: number): void {
    const seat = this.#seats.get(playerId);
    const hero = seat?.hero;
    if(!hero?.live) throw new OrderRefused('You are only watching');
    if(this.#picking) throw new OrderRefused('Someone else is joining the party');
    const isAsked = !!this.#leaving?.choosing.has(playerId);
    if(npcId === (hero.companion ?? NO_COMPANION)) return this.#chose(playerId);
    checkPick(npcId, hero.companion, isAsked);
    const { PartyManager } = GameState;
    this.#picking = true;
    void (async () => {
      // So that they come back as they are now.
      await PartyManager.SaveSpawnedMembers();
      if(hero.companion !== undefined) PartyManager.RemoveNPCById(hero.companion);
      hero.companion = undefined;
      if(npcId !== NO_COMPANION){
        await PartyManager.AddNPCById(npcId);
        if(PartyManager.IsNPCInParty(npcId)) hero.companion = npcId;
      }
      this.#seatGuests();
    })().catch((e: unknown) => console.error('Could not change a guest\'s companion', e)).finally(() => {
      this.#picking = false;
      this.#chose(playerId);
    });
  }

  /** The story asked for a party and goes on from here: guests get to fill a place the host left. */
  #holdsExit(goOn: () => void): boolean {
    const guests = this.session.playing().filter((g) => this.#seats.get(g.id)?.hero?.live && this.#seats.get(g.id)?.hero?.companion === undefined);
    if(!guests.length || !hasOpenPlace(true)) return false;
    this.#leaving = { module: GameState.module, choosing: new Set(guests.map((g) => g.id)), goOn };
    const data = encodeShared(SharedEvent.OpenPlace, { isLeaving: true, taken: partyCompanions() });
    for(const guest of guests) this.session.sendEvent(guest, SharedEvent.OpenPlace, data);
    GameState.MenuManager.InGameConfirm.showConfirmString(
      `Waiting for ${listNames(guests.map((g) => g.name))} to choose a companion.\n\nGo on without one?`.replace(/[<>]/g, ''), () => this.#leave());
    return true;
  }

  #chose(playerId: number): void {
    const leaving = this.#leaving;
    if(!leaving?.choosing.delete(playerId) || leaving.choosing.size) return;
    GameState.MenuManager.InGameConfirm.close();
    this.#leave();
  }

  #leave(): void {
    const leaving = this.#leaving;
    this.#leaving = undefined;
    if(leaving && leaving.module === GameState.module) leaving.goOn();
  }

  /** A guest goes on as the other of their two characters. */
  #play(playerId: number, id: number): void {
    const seat = this.#seats.get(playerId);
    if(GameState.CutsceneManager.active) throw new OrderRefused('Wait until the conversation is over');
    const creature = GameState.PartyManager.party.find((c) => c?.id === id && (c === seat?.hero?.live || partyKey(c) === seat?.hero?.companion));
    if(!seat || !creature) throw new OrderRefused('That is not your character');
    if(creature.isDead()) throw new OrderRefused('They are down');
    seat.walk.clear();
    seat.member = partyKey(creature);
    this.#refreshRemote();
  }

  /** Lets guests without a companion know that there is room for one. */
  #tellOpenPlace(): void {
    if(!this.#tellsPlace || GameState.Mode !== EngineMode.INGAME) return;
    const guests = this.session.playing();
    // Those who are loading the changed party hear of it when they are back.
    if(guests.length < this.session.guests.filter((g) => g.connection).length) return;
    this.#tellsPlace = false;
    if(!hasOpenPlace()) return;
    for(const guest of guests){
      if(this.#seats.get(guest.id)?.hero?.companion === undefined) this.session.sendEvent(guest, SharedEvent.OpenPlace, encodeShared(SharedEvent.OpenPlace, { isLeaving: false, taken: [] }));
    }
  }

  creatureOf(playerId: number): Creature | undefined {
    const member = this.#seats.get(playerId)?.member;
    return member === undefined ? undefined : GameState.PartyManager.party.find((c) => c && partyKey(c) === member);
  }

  #playerOf(creature: { id: number } | undefined): Guest | undefined {
    return creature && this.session.guests.find((g) => this.creatureOf(g.id)?.id === creature.id || g.characters.includes(creature.id));
  }

  #refreshRemote(): void {
    this.walks.clear();
    const followers = new Map<number, Creature>();
    for(const guest of this.session.guests){
      const creature = this.creatureOf(guest.id);
      const seat = this.#seats.get(guest.id);
      const companion = GameState.PartyManager.party.find((c) => c && partyKey(c) === seat?.hero?.companion);
      const own = [seat?.hero?.live, companion].filter((c): c is Creature => !!c);
      this.session.assign(guest.id, creature?.id ?? 0, own.map((c) => c.id));
      // The AI plays for a guest who is away or still loading.
      if(!creature || !seat || !guest.connection || !guest.loadedSnapshot) continue;
      this.walks.set(creature.id, seat.walk);
      for(const other of own) if(other !== creature) followers.set(other.id, creature);
    }
    setFollowers(followers);
    this.session.hostCreatureId = GameState.PartyManager.party[0]?.id ?? 0;
    setRemoteCreatures(this.walks.keys());
    this.#handOutBags();
  }

  /** A guest's hero always uses their bag, and their companion does while the guest is here. What private talks set belongs to the hero alone. */
  #handOutBags(): void {
    const owners = new Map<number, Bag>();
    const globals = new Map<number, OwnGlobals>();
    for(const [playerId, { hero }] of this.#seats){
      // Whoever a guest plays while their hero is out of the game uses the party's things.
      if(!hero?.live) continue;
      owners.set(hero.live.id, hero.bag);
      globals.set(hero.live.id, hero.globals);
      const played = this.creatureOf(playerId);
      if(!played || !this.walks.has(played.id)) continue;
      owners.set(played.id, hero.bag);
      const own = GameState.PartyManager.party.find((c) => c && partyKey(c) === hero.companion);
      if(own) owners.set(own.id, hero.bag);
    }
    setBagOwners(owners);
    setGlobalOwners(globals);
  }

  #loaded(guest: Guest): void {
    const seat = this.#seats.get(guest.id);
    if(!seat) return;
    this.#orders.forget(guest.id);
    seat.view = new WorldView(this.#present);
    seat.shared = this.#sharedInSnapshot.copy();
    seat.walk.clear();
    this.#refreshRemote();
    const creature = this.creatureOf(guest.id);
    creature?.clearAllActions(true);
    this.session.sendPause(this.#paused, this.#pauseReason, [guest]);
  }

  async #takeSnapshot(module: Module): Promise<void> {
    this.#taking = true;
    try{
      this.#capture.capture(module.area, GameState.PartyManager.party);
      // Someone may leave the party while the save is being made; the next look at the party then sees it.
      const players = this.#playerList();
      const party = this.#partyList();
      const present = [...this.#capture.states].map(([id, s]): [number, ReplicaKind] => [id, s.kind]);
      const shared = new SharedView();
      // Guests know the items in it, but each is told what they carry themselves.
      const stock = { ...stockTopic(mainBag(), mainCredits()), key: 'snapshot' };
      shared.update([...partyTopics(), stock, ...commonTopics()], () => undefined);
      const data = await takeSnapshot();
      if(GameState.module !== module) return;
      this.#present = present;
      this.#sharedInSnapshot = shared;
      this.#snapshot = data;
      this.#snapshotModule = module;
      this.#snapshotPlayers = players;
      this.#knownParty = party;
      this.session.beginSnapshot();
      // The scene goes on once everyone can see it.
      if(GameState.Mode === EngineMode.DIALOG) this.#startedIn = undefined;
      for(const guest of this.session.guests){
        if(!this.#seats.get(guest.id)?.hero) continue;
        this.#waiting.delete(guest.id);
        this.session.sendSnapshot(guest, data);
      }
      this.#seatGuests();
    }catch(e){
      console.error('Could not send the game to the other players', e);
      this.#nextSnapshot = this.now() + SNAPSHOT_RETRY;
    }finally{
      this.#taking = false;
    }
  }

  /** Reads the save at once, as the next one may replace it; the rest is done while the game goes on. */
  async #shareSave(dir: string, slot: number, name: string): Promise<void> {
    try{
      const files: SaveFiles = new Map();
      for(const file of await GameFileSystem.readdir(dir)) files.set(path.basename(file), await GameFileSystem.readFile(file));
      this.#sendSaves(files, slot, name);
    }catch(e){
      console.error('Could not share the save', e);
    }
  }

  /** Everyone gets this moment as a save in which their own hero is the main character. */
  #sendSaves(files: SaveFiles, slot: number, name: string): void {
    const { Player } = GameState.PartyManager;
    const hostPortrait = Player ? storyParty().indexOf(Player) : -1;
    for(const guest of this.session.guests){
      const hero = this.#seats.get(guest.id)?.hero;
      if(!guest.connection || !hero) continue;
      const portrait = hero.live?.getPortraitResRef() ?? '';
      void makeGuestSave(files, {
        hero: placeOf(hero), heroName: heroName(hero), heroPortrait: portrait, hostName: this.session.hostName, hostPortrait,
        origin: `${campaignId()} ${slot}`, title: SLOT_TITLES[slot] ?? name,
      }).then(zipFiles).then((data) => this.session.sendSave(guest, data))
        .catch((e: unknown) => console.error('Could not make a save for a guest', e));
    }
  }

  /** Once the party has arrived and whatever plays on arrival is over. */
  #autosaveGuests(module: Module, now: number): void {
    if(!this.#owesAutosave) return;
    const isQuiet = module === this.#startedIn && GameState.Mode === EngineMode.INGAME && !GameState.CutsceneManager.active;
    if(!isQuiet || this.#taking) this.#quietSince = now;
    if(now - this.#quietSince < AUTOSAVE_DELAY) return;
    this.#owesAutosave = false;
    this.#taking = true;
    void saveInMemory(true).then((files) => this.#sendSaves(files, AUTOSAVE_SLOT, ''))
      .catch((e: unknown) => console.error('Could not autosave for the guests', e))
      .finally(() => { this.#taking = false; });
  }

  /** Everyone changes areas together, so a guest at the way out asks the host. */
  #askToGoOn(creature: Creature, exit: GameObject, goOn: () => void): void {
    const guest = this.#playerOf(creature);
    // Pushing on against the way out is not asking again.
    if(!guest || this.#exits.has(guest.id)) return;
    this.#exits.set(guest.id, { module: GameState.module, x: creature.position.x, y: creature.position.y });
    const name = this.#nameOf(guest.id);
    const host = this.#nameOf(HOST_PLAYER_ID);
    // Not every way out says where it leads.
    const place = exit.getTransitionDestin() || ModuleSaveTable.getAreaNameForModule((exit as Door | Trigger).linkedToModule ?? '');
    try{
      this.#requests.ask(guest.id, HOST_PLAYER_ID, {
        what: 'leave', isAnytime: true, asked: `You asked ${host} to move on.`,
        question: `${name} wants to move on.${place ? `\n\n${place}` : ''}\n\nGo there now?`,
        refused: `${host} doesn't want to leave yet.`, agreed: goOn,
      });
    }catch(e){
      if(!(e instanceof OrderRefused)) throw e;
      this.#tellPlayer(guest.id, { words: `${e.message}.`, received: false });
    }
  }

  /** Someone who has stepped back from the way out may ask again. */
  #forgetExits(): void {
    for(const [playerId, { module, x, y }] of this.#exits){
      const creature = this.creatureOf(playerId);
      if(module !== GameState.module || !creature || Math.hypot(creature.position.x - x, creature.position.y - y) > ASK_AGAIN_DISTANCE) this.#exits.delete(playerId);
    }
  }

  /** The lobby shows characters as they are now. */
  #shareLooks(now: number): void {
    if(now < this.#nextLooks) return;
    this.#nextLooks = now + LOOKS_INTERVAL;
    const looks = JSON.stringify(this.session.players().map((p) => p.hero));
    if(looks === this.#looks) return;
    this.#looks = looks;
    this.session.sendLobby();
  }

  #askToSave(guest: Guest): void {
    this.#requests.ask(guest.id, HOST_PLAYER_ID, {
      what: 'save', isAnytime: true, question: `${this.#nameOf(guest.id)} would like to save the game.\n\nQuicksave now?`,
      refused: `${this.#nameOf(HOST_PLAYER_ID)} doesn't want to save now.`, agreed: () => { void SaveGame.QuickSave(); },
    });
  }

  /** What the map's button does for the host, who takes everyone along. */
  #askToLeave(playerId: number): void {
    const { MenuManager: { MenuMap }, TLKManager, PartyManager } = GameState;
    const words = (strRef: number) => strRef > 0 ? TLKManager.GetStringById(strRef)?.Value ?? '' : '';
    const [guest, host] = [playerId, HOST_PLAYER_ID].map((player) => this.#nameOf(player));
    this.#requests.ask(playerId, HOST_PLAYER_ID, {
      what: 'leave', asked: `You asked ${host} to leave with you.`,
      question: `${guest} would like to leave.\n\n${words(PartyManager.ReturnQueryStrRef)}`,
      refused: `${host} doesn't want to leave yet.`,
      obstacle: () => words(MenuMap.whyNoReturn()).replace(/\.\s*$/, ''),
      agreed: () => MenuMap.returnToEbonHawk(),
    });
  }

  /** The party goes together, so the host has a say in where a guest wants to fly. */
  #askToTravel(playerId: number, index: number): void {
    const planet = Planetary.GetPlanetByIndex(index);
    if(!planet?.enabled || !planet.selectable) throw new OrderRefused('The ship can\'t go there');
    const [guest, host] = [playerId, HOST_PLAYER_ID].map((player) => this.#nameOf(player));
    this.#requests.ask(playerId, HOST_PLAYER_ID, {
      what: 'leave', asked: `You asked ${host} to go to ${planet.getName()}.`,
      question: `${guest} wants to travel to ${planet.getName()}.\n\nGo there now?`,
      refused: `${host} doesn't want to go there now.`,
      agreed: () => {
        Planetary.SetSelectedPlanet(index);
        GameState.MenuManager.MenuGalaxyMap.travel();
      },
    });
  }

  /** Guests without a character are not in the game yet. */
  #needsSnapshot(stale: boolean): boolean {
    return this.session.guests.some((g) => this.#seats.get(g.id)?.hero && (stale || this.#waiting.has(g.id)));
  }

  /** A script made the host someone else, as the second game does before its first scene. */
  #hasNewLeader(): boolean {
    const [leader] = GameState.PartyManager.party;
    return !!leader && !this.#knownParty.split(',').includes(String(leader.id));
  }

  /** Guests change over in the middle of the scene that begins with it, without loading. */
  #followStandIn(module: Module): void {
    const [leader] = GameState.PartyManager.party;
    if(!isStandInLeading() || this.#taking || module !== this.#snapshotModule || !this.#hasNewLeader()) return;
    const playing = this.session.playing();
    const guests = this.session.guests.filter((g) => g.connection && this.#seats.get(g.id)?.hero);
    // Someone who is still loading gets the game as it is now instead, and so do the others.
    if(guests.some((g) => !playing.includes(g) || this.#waiting.has(g.id) || !this.#seats.get(g.id)?.shared)) return;
    // The heroes step out at once, as they do on the guests' machines, or they would be missed after the scene.
    benchAll();
    for(const guest of guests) this.#seats.get(guest.id)?.shared?.update([standInTopic(leader)], (kind, data) => this.session.sendEvent(guest, kind, data));
    this.#knownParty = this.#partyList();
    this.#snapshotPlayers = this.#playerList();
    this.#seatGuests();
  }

  #partyList(party = GameState.PartyManager.party): string {
    return party.map((c) => c?.id ?? 0).sort((a, b) => a - b).join();
  }

  #playerList(): string {
    const companions = travellingCompanions();
    return this.#partyList(GameState.PartyManager.party.filter((c) => !companions.includes(c)));
  }

  /** Companions come and go while guests play on. Not in a scene, where they move like anyone else in it. False while one is still on the way. */
  #followCompanions(): boolean {
    if(GameState.Mode === EngineMode.DIALOG) return true;
    const party = this.#partyList();
    if(party === this.#knownParty){
      this.#waitUntil = 0;
      return true;
    }
    const now = this.now();
    this.#waitUntil ||= now + LONGEST_WAIT;
    if(now < this.#waitUntil && travellingCompanions().some((c) => !c.model)) return false;
    this.#waitUntil = 0;
    this.#knownParty = party;
    const before = this.session.guests.map((g) => this.#seats.get(g.id)?.member);
    this.#seatGuests();
    this.session.guests.forEach(({ id }, i) => {
      const seat = this.#seats.get(id);
      if(seat?.member === before[i]) return;
      this.#orders.forget(id);
      seat?.walk.clear();
    });
    return true;
  }

  /** Call once a frame, after the game has moved. */
  update(): void {
    this.session.update();
    this.#showTrade();
    const module = GameState.module;
    if(GameState.CharGenManager.isOpen()) this.#askForNewGame();
    if(this.#begin && !this.#waitsForPlayers()) this.#startWaitingGame();
    this.tellStage();
    GameState.MenuManager.InGameWaitBox?.tell(this.#waitLook());
    this.#arrival.update();
    this.#leaveOldArea();
    if(!module?.area || GameState.loadingModule || !module.readyToProcessEvents) return;
    this.#tellAway();
    if(GameState.Mode === EngineMode.MINIGAME || GameState.Mode === EngineMode.LOADING) return;

    this.#enterHeroes();
    this.#followStandIn(module);
    this.#gatherHeroes(module);
    this.#trainHeroes();
    const isComplete = module !== this.#snapshotModule || this.#followCompanions();
    // Guests would miss the rest of a scene if they loaded now.
    const stale = module !== this.#snapshotModule || this.#hasNewLeader() || (GameState.Mode !== EngineMode.DIALOG && this.#playerList() !== this.#snapshotPlayers);
    if(!this.#taking && !this.#leaving && this.now() >= this.#nextSnapshot && this.#needsSnapshot(stale)) void this.#takeSnapshot(module);

    if(this.#paused !== this.#isHeld() || this.#pauseReason !== this.#whyPaused()) this.#sendPause();
    if(this.session.hostCreatureId !== (GameState.PartyManager.party[0]?.id ?? 0)) this.#seatGuests();
    if(!this.#taking && !stale) this.#tellOpenPlace();

    const now = this.now();
    this.#forgetExits();
    this.#shareLooks(now);
    this.#converse(now);
    this.#autosaveGuests(module, now);
    this.#watchContainers();
    this.#watchBelongings();
    // Guests are still in the area before this one, where the same numbers belong to other things.
    if(module !== this.#snapshotModule || !isComplete || now < this.#nextCapture) return;
    this.#nextCapture = now + NEAR_INTERVAL;
    const playing = this.session.playing();
    if(!playing.length) return;
    this.#capture.capture(module.area, GameState.PartyManager.party);
    for(const guest of playing){
      const played = this.creatureOf(guest.id);
      // Everyone explores the one map.
      if(played) module.area.areaMap?.revealPosition(played.position.x, played.position.y, 1);
    }
    const shared = this.#topics();
    for(const guest of playing){
      const seat = this.#seats.get(guest.id);
      if(seat?.shared) this.#shareParty(guest, seat.shared);
      if(seat?.hero) seat.shared?.update([tipsTopic(seat.hero.tips)], (kind, data) => this.session.sendEvent(guest, kind, data));
      const view = seat?.view;
      const viewer = (this.creatureOf(guest.id) ?? GameState.PartyManager.party[0]).position;
      for(const records of view?.update(this.#capture, now, viewer) ?? []) this.session.sendWorld(guest, now, records);
      const own = this.creatureOf(guest.id);
      const topics = [...shared, this.#pazaak.topicFor(guest.id), this.#playerActions.topicFor(guest.id), this.#requests.topicFor(guest.id), this.#trade.topicFor(guest.id)];
      this.#seats.get(guest.id)?.shared?.update(
        own ? [stockTopic(carriedBy(own), creditsOf(own)), ...topics, queueTopic(own, this.#serials)] : topics,
        (kind, data) => this.session.sendEvent(guest, kind, data));
    }
  }

  /** The host may load another game while the others are still on their way. */
  #leaveOldArea(): void {
    if(this.#area === GameState.module) return;
    this.#area = GameState.module;
    GameState.MenuManager.InGameWaitScreen?.uncover();
  }

  #shareParty(guest: Guest, shared: SharedView): void {
    if(GameState.Mode === EngineMode.DIALOG) return;
    const before = new Set(shared.companions);
    shared.update(partyTopics(), (kind, data) => this.session.sendEvent(guest, kind, data));
    // What lasts on them is not in their file.
    for(const id of shared.companions) if(!before.has(id)) shared.forget(`looks:${id}`);
  }

  /** What one player takes disappears for the others looking into the same container. */
  #watchContainers(): void {
    this.#orders.refreshContainers(this.session.playing());
    const menu = GameState.MenuManager.MenuContainer;
    const container = menu?.bVisible ? menu.container : undefined;
    const key = container ? `${container.id} ${contentsKey(container.inventory as Item[])}` : '';
    if(key === this.#hostSees) return;
    const isSame = !!container && this.#hostSees.startsWith(`${container.id} `);
    this.#hostSees = key;
    if(isSame && container.destroyed) menu.close();
    else if(isSame) menu.refreshContents();
  }

  /** The host's open menus follow what the other players do to the things listed in them. */
  #watchBelongings(): void {
    this.#orders.refreshShops(this.session.playing());
    const { MenuStore, MenuInventory } = GameState.MenuManager;
    const bag = `${mainCredits()} ${contentsKey(mainBag())}`;
    const store = MenuStore?.isVisible() ? MenuStore.storeObject : undefined;
    const shop = store ? `${store.id} ${contentsKey(store.inventory as Item[])} ${bag}` : '';
    if(shop && this.#hostShop && shop !== this.#hostShop) MenuStore.refreshLists();
    this.#hostShop = shop;
    if(bag !== this.#hostBag && MenuInventory?.isVisible()) MenuInventory.populateItemListBox();
    this.#hostBag = bag;
  }

  /** The host is told why something can't be handed over. */
  #hand(give: () => void): void {
    try{
      give();
    }catch(e){
      if(!(e instanceof OrderRefused)) throw e;
      GameState.MenuManager.InGameConfirm.fromString(e.message);
    }
  }

  /** The character this player made, even while they play a companion. */
  #heroOf(playerId: number): Creature | undefined {
    return playerId === HOST_PLAYER_ID ? GameState.PartyManager.Player : this.#seats.get(playerId)?.hero?.live ?? this.creatureOf(playerId);
  }

  /** Everyone this player plays, whether they do so now or not. */
  #charactersOf(playerId: number): Creature[] {
    const { party, Player } = GameState.PartyManager;
    if(playerId === HOST_PLAYER_ID) return [...new Set([party[0], Player])].filter((c): c is Creature => !!c && party.includes(c));
    const guest = this.session.playing().find((g) => g.id === playerId);
    return guest ? party.filter((c) => c && (c.id === this.creatureOf(playerId)?.id || guest.characters.includes(c.id))) : [];
  }

  /** The name over their head, which is where the other player clicked. */
  #nameOf(playerId: number): string {
    return this.#heroOf(playerId)?.getName() || (this.session.players().find((p) => p.id === playerId)?.name ?? '');
  }

  /** What this player carries; undefined for the host, and for a guest whose hero is out of the game. */
  #bagOf(playerId: number): Bag | undefined {
    const hero = this.#seats.get(playerId)?.hero;
    return hero?.live && hero.bag;
  }

  /** Someone whose own hero is out of the game has nothing of their own to trade, give or bet. */
  #hasOwnThings(...playerIds: number[]): boolean {
    return playerIds.every((playerId) => playerId === HOST_PLAYER_ID || !!this.#bagOf(playerId));
  }

  #creditsOf(playerId: number): number {
    return withBag(this.#bagOf(playerId), () => GameState.PartyManager.Gold);
  }

  #tellPlayer(playerId: number, news: PlayerNews): void {
    const guest = this.session.playing().find((g) => g.id === playerId);
    if(playerId === HOST_PLAYER_ID) this.#requestScreen.tell(news);
    else if(guest) this.session.sendEvent(guest, SharedEvent.PlayerNews, encodeShared(SharedEvent.PlayerNews, { ...news, words: clipText(news.words, 256) }));
  }

  /** The one who challenges picks what to play for. */
  #askWager(from: number, to: number): void {
    const prompt = { player: to, name: clipText(this.#nameOf(to), 64) };
    const guest = this.session.playing().find((g) => g.id === from);
    if(from === HOST_PLAYER_ID) this.#requestScreen.askWager(prompt);
    else if(guest) this.session.sendEvent(guest, SharedEvent.PickWager, encodeShared(SharedEvent.PickWager, prompt));
  }

  #challenge(from: number, to: number, wager: number): void {
    if(from === to || wager < 0) throw new OrderRefused('You can\'t do that');
    const [challenger, rival] = [from, to].map((player) => this.#nameOf(player));
    const obstacle = () => this.#creditsOf(from) < wager ? `${challenger} doesn't have ${wager} credits`
      : this.#creditsOf(to) < wager ? `${rival} can't cover a wager of ${wager} credits` : '';
    const why = this.#requests.obstacle(from, to, PAZAAK) || obstacle();
    if(why) throw new OrderRefused(why);
    const game = wager ? `Pazaak for ${wager} credits` : 'a friendly game of Pazaak';
    this.#requests.ask(from, to, {
      what: PAZAAK, asked: `You challenged ${rival} to ${game}.`, question: `${challenger} challenges you to ${game}.\n\nPlay?`,
      refused: `${rival} doesn't want to play now.`, obstacle, agreed: () => this.#pazaak.challenge(from, to, wager),
    });
  }

  #showTrade(): void {
    this.#requests.update();
    this.#trade.update();
    const { mark } = this.#trade.topicFor(HOST_PLAYER_ID);
    if(mark !== this.#tradeMark){
      this.#tradeMark = mark;
      this.#tradeScreen.show(this.#trade.lookFor(HOST_PLAYER_ID));
    }
    this.#requestScreen.show(this.#requests.lookFor(HOST_PLAYER_ID));
    this.#requestScreen.update();
    this.#respecScreen.update();
    this.#tradeScreen.update();
  }

  #give(from: number, item: Item | undefined, to: number, count: number): void {
    giveItem(item, this.#receiverBag(from, to), count);
    const name = item?.getName() ?? '';
    this.#announceGift(from, count > 1 ? `${name} (${count})` : name, to);
  }

  #giveCredits(from: number, amount: number, to: number): void {
    giveCredits(amount, this.#receiverBag(from, to));
    this.#announceGift(from, `${amount} credits`, to);
  }

  #receiverBag(from: number, to: number): Bag | undefined {
    const hero = this.#seats.get(to)?.hero;
    if(from === to || (to !== HOST_PLAYER_ID && (!this.session.guests.find((g) => g.id === to)?.connection || !hero))) throw new OrderRefused('That player isn\'t here');
    if(!this.#hasOwnThings(from, to)) throw new OrderRefused('You share everything here');
    return hero?.bag;
  }

  #announceGift(from: number, name: string, to: number): void {
    const receiver = this.session.guests.find((g) => g.id === to);
    const giver = from === HOST_PLAYER_ID ? this.session.hostName : this.session.guests.find((g) => g.id === from)?.name ?? '';
    if(receiver) this.#tellGift(receiver, giver, name);
    else showGift(giver, name);
  }

  #topics(): SharedTopic[] {
    return [...commonTopics(), ...tokensTopic(), ...restrictedTopic(), ...areaSoundTopic(), ...soundObjectsTopic(), ...roomsTopic(), ...videoEffectTopic(), this.#fade.topic(), this.#conversation.topic()];
  }

  #converse(now: number): void {
    const paused = GameState.State === EngineState.PAUSED;
    this.#pazaak.update(Math.min(now - this.#lastUpdate, LONGEST_FRAME));
    this.#conversation.update(paused ? 0 : Math.min(now - this.#lastUpdate, LONGEST_FRAME));
    this.#lastUpdate = now;
    this.#takeSeat();
  }

  #takeSeat(): void {
    const body = this.#conversation.body();
    const mark = HostConversation.markOf(body);
    if(mark === this.#seatMark) return;
    this.#seatMark = mark;
    this.#seat.take(body);
  }

  /** Whose credits the conversation is about: those of whoever started it. */
  #payer(): number | undefined {
    const { payer } = GameState.CutsceneManager;
    return payer ? this.session.playing().find((guest) => this.#seats.get(guest.id)?.hero?.bag === payer)?.id : HOST_PLAYER_ID;
  }

  /** The host's own player has one vote, like anyone else. */
  #talk(move: TalkMove, reply: number): boolean {
    const isAnswer = GameState.CutsceneManager.state === ConversationState.WAITING_FOR_PC_CHOICE;
    if(this.#conversation.isActing || !this.#conversation.isOpen || !this.session.playing().length) return false;
    if(move === TalkMove.Reply && !isAnswer) return false;
    this.#takeSeat();
    if(move === TalkMove.Reply){
      if(!this.#seat.canPickReply(reply)) return true;
      this.#seat.picked(reply);
    }
    this.#conversation.move(HOST_PLAYER_ID, move, reply);
    return true;
  }

  /** The world stands still: someone paused, or the host has a full-screen menu open. */
  #isHeld(): boolean {
    // After a defeat everyone still sees the party fall.
    const elsewhere = this.#away === AwayReason.Minigame || this.#away === AwayReason.Pazaak;
    return elsewhere || !!this.#pazaak.notice() || GameState.State === EngineState.PAUSED || GameState.Mode === EngineMode.GUI;
  }

  /** Guests wait while the host does something only one player can. */
  #tellAway(): void {
    const { MenuPazaakGame, MenuPazaakSetup } = GameState.MenuManager;
    const away = GameState.GameOverManager.GetGameOver() ? AwayReason.Defeated
      : GameState.Mode === EngineMode.MINIGAME ? AwayReason.Minigame
      : !this.#pazaak.isShown() && (MenuPazaakGame?.isVisible() || MenuPazaakSetup?.isVisible()) ? AwayReason.Pazaak : AwayReason.Back;
    if(away === this.#away) return;
    this.#away = away;
    this.#sendPause();
    this.#tellAll(SharedEvent.Away, encodeShared(SharedEvent.Away, { reason: away }));
  }

  /** Guests see no notice while the host only has a screen open. */
  #whyPaused(): AutoPauseState {
    return GameState.State === EngineState.PAUSED ? GameState.AutoPauseManager.CurrentReason : AutoPauseState.Generic;
  }

  #sendPause(): void {
    this.#paused = this.#isHeld();
    this.#pauseReason = this.#whyPaused();
    this.session.sendPause(this.#paused, this.#pauseReason);
  }

  #drive(creature: Creature, delta: number): boolean {
    const walk = this.walks.get(creature.id);
    const move = walk?.latest;
    if(!walk || !move) return false;
    if(GameState.Mode === EngineMode.DIALOG || creature.isDead() || creature.isDebilitated()){
      walk.clear();
      return false;
    }
    if(!move.moving && creature.actionQueue.length){
      walk.clear();
      return false;
    }
    // Same rule as for the host's own keys: a tap leaves queued orders alone, holding cancels them.
    if(move.moving && tickHeldMovement(creature, true, delta)) return false;

    if(!isWalkPose(move.pose)) creature.clearLocomotionAnimation();
    else if(creature.animationState.index !== move.pose) creature.setAnimationState(move.pose);
    creature.animSpeed = Math.min(Math.max(move.pace, SLOWEST_PACE), FASTEST_PACE) || 1;

    const appearance = creature.getAppearance();
    const limits = resolvePlayerDriveLimits(
      !!creature.stealthMode, appearance?.driveaccl ?? 0, appearance?.drivemaxspeed ?? 0, appearance?.driveanimwalk ?? 0);
    const step = walk.step(creature.position, limits.maxSpeed * (creature.movementSpeed > 0 ? creature.movementSpeed : 1), delta);
    if(!step){
      if(move.moving) return true;
      creature.setFacing(move.facing, true);
      walk.clear();
      return false;
    }
    commitMovement(creature, resolvePlayerControlStep(creature, new Vector3(step.dx, step.dy, 0)), { delta });
    creature.setFacing(move.facing, true);
    if(walk.needsCorrection(creature.position, delta)){
      const guest = this.#playerOf(creature);
      const { x, y, z } = creature.position;
      if(guest) this.session.correctMove(guest, move.input, { x, y, z, facing: creature.rotation.z });
      walk.clear();
    }
    return true;
  }

  close(reason?: string): void {
    this.#begin = undefined;
    this.#respecScreen.stop();
    EventManager.RemoveListener('module.load', this.#loadBegins);
    GameState.MenuManager.InGameWaitBox?.tell();
    this.#arrival.end();
    GameState.MenuManager.InGameWaitScreen?.uncover();
    this.#movie.close();
    this.session.close(reason);
    benchAll();
    setBagOwners(new Map());
    setGlobalOwners(new Map());
    setFollowers(new Map());
    setMultiplayerRole('single');
  }
}
