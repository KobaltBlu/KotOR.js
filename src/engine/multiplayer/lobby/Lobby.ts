import type { HostGame } from "@engine/multiplayer/game/HostGame";
import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { isStandInLeading } from "@engine/multiplayer/hero/standIn";
import { findInviteCode, readInviteCode, showInviteCode } from "@engine/multiplayer/lobby/inviteCode";
import { copyText } from "@engine/multiplayer/lobby/clipboard";
import { HostedLobby, joinHostedLobby } from "@engine/multiplayer/lobby/LobbyClient";
import { addRecentChat, clearRecentChat } from "@engine/multiplayer/lobby/recentChat";
import { lobbyService, playerKey, playerName } from "@engine/multiplayer/lobby/lobbySettings";
import { onLeaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { hasMultiplayerMods } from "@engine/multiplayer/mods/multiplayerMods";
import { LEFT_GAME } from "@engine/multiplayer/session/GuestSession";
import { RefusalReason } from "@engine/multiplayer/session/RefusalReason";
import { LAN_PORT, lanAddressUrl, SocketTransport } from "@engine/multiplayer/transport/SocketTransport";
import { listNames } from "@engine/multiplayer/shared/ConversationSeat";
import { AwayReason } from "@engine/multiplayer/shared/sharedEvents";
import { LanHost } from "@engine/multiplayer/transport/LanHost";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { WindowTransport } from "@engine/multiplayer/transport/WindowTransport";
import { chooseFirstCampaign, readCampaign } from "@engine/multiplayer/lobby/campaign";
import { forgetPicture, keepPicture } from "@engine/multiplayer/lobby/campaignPicture";
import { JoinQuestions } from "@engine/multiplayer/lobby/JoinQuestions";
import { JoinStep } from "@engine/multiplayer/lobby/joinSteps";
import type { Joining } from "@engine/multiplayer/lobby/joinSteps";
import { linkState } from "@engine/multiplayer/lobby/linkState";
import type { LinkState } from "@engine/multiplayer/lobby/linkState";
import { HostStage } from "@engine/multiplayer/session/HostStage";
import { NO_CAMPAIGN } from "@engine/multiplayer/session/campaignInfo";
import type { CampaignInfo, PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";
import type { SaveGame } from "@engine/save/SaveGame";

/** How to get back into a game after losing the link. */
interface LastGame {
  connect: () => Promise<Transport>;
  hasCode: boolean;
  /** Stands for the place that is kept; empty when the host has to be asked. */
  token: string;
  hostName: string;
}

export type HostingWay = 'internet' | 'lan' | 'window';
const WINDOW_ROOM = 'game';
const KEPT_LINES = 30;

const REFUSALS: Record<RefusalReason, string> = {
  [RefusalReason.WrongGame]: 'The host is playing the other game. Start that one to join them.',
  [RefusalReason.WrongContent]: "Your mods don't match the host's.",
  [RefusalReason.Full]: 'That game is full.',
  [RefusalReason.Declined]: 'The host turned you away.',
  [RefusalReason.Removed]: 'The host removed you from the game.',
};

const AWAY: Partial<Record<AwayReason, string>> = {
  [AwayReason.Minigame]: 'The host is playing a minigame. The rest goes on after it.',
  [AwayReason.Pazaak]: 'The host is playing Pazaak. Click their character to watch.',
  [AwayReason.Defeated]: 'The party has fallen. Wait here while the host loads a save.',
  [AwayReason.Ended]: 'The story is over. If the host loads a save, you join them there.',
};

/** How long a guest whose link dropped keeps trying to come back, and how often. */
const RETURN_FOR_MS = 120000;
const RETURN_EVERY_MS = 3000;
const WATCH_EVERY_MS = 500;
const NOTICE_SOUND = 'gui_select';

/** Why a guest has no character to play. */
function watchingNotice(): string {
  const leader = GameState.PartyManager.party[0]?.getName();
  if(leader && isStandInLeading()) return `${leader} is on their own for now. You watch until your character is back.`;
  return 'The party has nobody for you to play right now. You watch until it does.';
}

/** What the multiplayer screens show and do: hosting, joining, who is in, and what was said. */
export class Lobby {
  /** Something is being set up; the text says what. */
  static busy = '';
  /** What others need to join: an invite code, or addresses. */
  static invite: string[] = [];
  static lines: string[] = [];
  /** How far this player has come with joining a game. */
  static joining?: Joining;
  /** Tells the open screen to draw itself again. */
  static onChanged?: () => void;
  /** Host: the save to go on with; undefined for a new game. */
  static save?: SaveGame;

  /** Raised by each choice of campaign, as an earlier one may still be read. */
  static #choice = 0;
  static #online?: HostedLobby;
  static #lan?: LanHost;
  static #isRenewing = false;
  /** Raised to drop whatever is still being set up. */
  static #attempt = 0;
  static #questions?: JoinQuestions;
  static #last?: LastGame;
  static #watching?: ReturnType<typeof setInterval>;
  /** How each player's link was doing when it was last looked at. */
  static #links = new Map<number, LinkState>();
  /** Guests who lost the link and have not been back yet. */
  static #missing = new Set<number>();

  static get isHost(): boolean {
    return !!MultiplayerManager.host;
  }

  static get isActive(): boolean {
    return !!(MultiplayerManager.host || MultiplayerManager.guest);
  }

  /** There is a game to look at with everyone who is in it. */
  static get hasRoom(): boolean {
    return !Lobby.busy && !GameState.loadingModule && !!(MultiplayerManager.host || MultiplayerManager.guest?.session.lobby);
  }

  /** How the link to this player is doing. Each side only knows its own. */
  static linkOf(player: PlayerEntry): LinkState {
    const { host, guest } = MultiplayerManager;
    if(host){
      const known = host.session.guests.find((g) => g.id === player.id);
      return player.isHost ? 'good' : linkState(known?.connection, !!GameState.module && !!known && !host.session.playing().includes(known));
    }
    return player.connected ? linkState(guest?.session.connection, guest?.session.lobby?.stage === HostStage.Loading) : 'lost';
  }

  /** Milliseconds to the other side and back, as far as is known. */
  static get delay(): number {
    const { host, guest } = MultiplayerManager;
    return Math.round((host ? host.session.guests.find((g) => g.connection)?.connection : guest?.session.connection)?.latencyMs ?? 0);
  }

  static get campaign(): CampaignInfo {
    return MultiplayerManager.host?.session.campaign ?? MultiplayerManager.guest?.session.lobby?.campaign ?? NO_CAMPAIGN;
  }

  /** A guest whose link dropped may take the same place again. */
  static get canRejoin(): boolean {
    return !Lobby.isActive && !!Lobby.#last?.token;
  }

  static get players(): PlayerEntry[] {
    return MultiplayerManager.host?.session.players() ?? MultiplayerManager.guest?.session.lobby?.players ?? [];
  }

  static get self(): PlayerEntry | undefined {
    return MultiplayerManager.host ? Lobby.players[0] : MultiplayerManager.guest?.session.self;
  }

  static #changed(): void {
    Lobby.onChanged?.();
  }

  /** Watches the links for as long as the game is shared. */
  static #watch(): void {
    clearInterval(Lobby.#watching);
    Lobby.#links.clear();
    Lobby.#watching = setInterval(() => {
      let isChanged = false;
      for(const player of Lobby.players){
        const link = Lobby.linkOf(player);
        const before = Lobby.#links.get(player.id);
        if(link === before) continue;
        Lobby.#links.set(player.id, link);
        isChanged = true;
        // The host's entry and a guest's own are about the same link.
        if(player.id === Lobby.self?.id) continue;
        if(link === 'silent') Lobby.#notify(`${player.name} is not responding.`);
        else if(before === 'silent' && (link === 'good' || link === 'slow')) Lobby.#notify(`${player.name} is responding again.`);
      }
      if(isChanged) Lobby.#changed();
    }, WATCH_EVERY_MS);
  }

  /** For what a player should not miss while they look elsewhere. */
  static #notify(line: string): void {
    void GameState.guiAudioEmitter?.playSoundFireAndForget(NOTICE_SOUND);
    Lobby.#say(line);
  }

  static #inGame(): boolean {
    return !!GameState.module && !Lobby.onChanged;
  }

  /** Keeps the line for the lobby screen, and shows it over the game while playing. */
  static #say(line: string): void {
    // The game reads <...> in its text as a token to fill in.
    const safe = line.replace(/[<>]/g, '');
    Lobby.lines = [...Lobby.lines, safe].slice(-KEPT_LINES);
    if(Lobby.#inGame()) GameState.MenuManager.InGameBark?.barkFromString(safe);
    Lobby.#changed();
  }

  static #chatted(id: number, text: string): void {
    const line = `${Lobby.#nameOf(id)}: ${text}`;
    addRecentChat(line);
    if(id === Lobby.self?.id) Lobby.#say(line);
    else Lobby.#notify(line);
  }

  static #tell(message: string): void {
    GameState.MenuManager.InGameConfirm?.fromString(message.replace(/[<>]/g, ''));
  }

  static #nameOf(playerId: number): string {
    return Lobby.players.find((p) => p.id === playerId)?.name ?? 'Player';
  }

  static async #setUp(what: string, work: (current: () => boolean) => Promise<void>): Promise<void> {
    const attempt = ++Lobby.#attempt;
    const current = () => attempt === Lobby.#attempt;
    Lobby.busy = what;
    Lobby.#changed();
    try{
      await work(current);
    }catch(e){
      if(current()){
        Lobby.leave();
        Lobby.#tell(e instanceof Error ? e.message : String(e));
      }
    }finally{
      if(current()) Lobby.busy = '';
      Lobby.#changed();
    }
  }

  static host(way: HostingWay): Promise<void> {
    return Lobby.#setUp('Opening the game to others...', async (current) => {
      const questions = Lobby.#questions = new JoinQuestions();
      Lobby.#last = undefined;
      Lobby.lines = [];
      clearRecentChat();
      const host = await MultiplayerManager.startHost(playerName(), {
        lobbyChanged: () => Lobby.#changed(),
        chat: (id, text) => Lobby.#chatted(id, text),
        joinRequest: (request) => { Lobby.#notify(`${request.name} is trying to join.`); questions.add(request); },
        turnedAway: (name, why) => Lobby.#notify(`${name || 'Someone'} could not join. ${why}`),
        playerBlocked: (name) => Lobby.#say(`${name} is blocked. You can undo this in the lobby's settings.`),
        joinRequestGone: (id) => questions.drop(id),
        guestJoined: (guest) => Lobby.#notify(`${guest.name} ${Lobby.#missing.delete(guest.id) ? 'is back' : 'joined'}.`),
        guestRemoved: (guest) => { Lobby.#missing.delete(guest.id); },
        heroAsked: (guest) => Lobby.#say(`${guest.name} is making a character.`),
        heroMade: (guest, { name }) => Lobby.#say(`${guest.name} is ready to play ${name}.`),
        guestLeft: (guest, reason) => {
          Lobby.#missing.add(guest.id);
          const went = reason === LEFT_GAME ? 'left' : 'lost the connection';
          const isStarted = !!GameState.module || GameState.loadingModule;
          Lobby.#notify(`${guest.name} ${went}.${isStarted ? ' The game plays for them until they are back.' : ''}`);
          // Nobody has begun, so their place is free again.
          if(reason === LEFT_GAME && !isStarted && !GameState.CharGenManager.isOpen()) host.session.remove(guest.id);
        },
      });
      if(!current()) return;
      onLeaveMultiplayer(() => Lobby.leave());
      Lobby.#missing.clear();
      Lobby.#watch();
      if(!hasMultiplayerMods()) Lobby.#say('This program came without its multiplayer mods. Others start without any gear.');
      const accept = (transport: Transport) => host.session.accept(transport);
      if(!GameState.module) void Lobby.choose(chooseFirstCampaign());
      if(way === 'window'){
        MultiplayerManager.listenToWindows(WINDOW_ROOM);
        Lobby.invite = [];
      }else if(way === 'lan'){
        const lan = await LanHost.listen(LAN_PORT, accept);
        if(!current()) return lan.stop();
        Lobby.#lan = lan;
        Lobby.invite = lan.addresses;
      }else{
        const online = await Lobby.#openOnline(host);
        if(!current()) return online.stop();
        Lobby.#online = online;
      }
    });
  }

  static #openOnline(host: HostGame): Promise<HostedLobby> {
    return HostedLobby.open(lobbyService(), (transport) => host.session.accept(transport), (code) => {
      if(MultiplayerManager.host !== host) return;
      Lobby.invite = [showInviteCode(code)];
      host.session.setInvite(code);
    });
  }

  /** Only a game with an invite code can get another. */
  static get canRenewInvite(): boolean {
    return !!Lobby.#online;
  }

  /** Nobody can join with the old code any more. Those who are in stay, and are told the new one. */
  static async renewInvite(): Promise<void> {
    const { host } = MultiplayerManager;
    const old = Lobby.#online;
    if(!host || !old || Lobby.#isRenewing) return;
    Lobby.#isRenewing = true;
    try{
      const online = await Lobby.#openOnline(host);
      // Hosting may have stopped in the meantime.
      if(Lobby.#online !== old) return online.stop();
      Lobby.#online = online;
      old.stop();
      Lobby.#say(`The new invite code is ${Lobby.invite[0]}. The old one no longer works.`);
    }catch(e){
      if(Lobby.#online === old) Lobby.#tell(`${e instanceof Error ? e.message : String(e)}\n\nThe old invite code still works.`);
    }finally{
      Lobby.#isRenewing = false;
    }
  }

  static #joinByCode(code: string): Promise<Transport> {
    return joinHostedLobby(lobbyService(), code, () => Lobby.#reached(JoinStep.Connect));
  }

  /** `where` is an invite code or a computer on this network. */
  static join(where: string): Promise<void> {
    const code = readInviteCode(where) ?? readInviteCode(findInviteCode(where) ?? '');
    const address = code ? undefined : lanAddressUrl(where);
    if(!code && !address){
      Lobby.#tell('That is neither an invite code nor a computer on your network.');
      return Promise.resolve();
    }
    return Lobby.#connect({ hasCode: !!code, token: '', hostName: '', connect: () => code ? Lobby.#joinByCode(code) : SocketTransport.connect(address ?? '') });
  }

  static async copyInvite(invite: string): Promise<void> {
    Lobby.#say(await copyText(invite) ? `${invite} is copied. Paste it in a message to your friend.` : `Could not copy it. Write it down: ${invite}`);
  }

  static joinWindow(): Promise<void> {
    return Lobby.#connect({ hasCode: false, token: '', hostName: '', connect: () => WindowTransport.connect(WINDOW_ROOM) });
  }

  static rejoin(): Promise<void> {
    const last = Lobby.#last;
    return last ? Lobby.#connect(last) : Promise.resolve();
  }

  static #reached(step: JoinStep, hostName = Lobby.joining?.hostName ?? ''): void {
    if(!Lobby.joining) return;
    Lobby.joining = { ...Lobby.joining, step, hostName };
    Lobby.#changed();
  }

  static #connect(game: LastGame): Promise<void> {
    return Lobby.#setUp('Connecting...', (current) => Lobby.#enter(game, current));
  }

  /** Links up with the host and greets them. What comes of it is told by the session. */
  static async #enter(game: LastGame, current: () => boolean): Promise<void> {
    const isReturning = !!game.token;
    Lobby.joining = { step: game.hasCode ? JoinStep.Find : JoinStep.Connect, hasCode: game.hasCode, hostName: game.hostName, isReturning };
    Lobby.#changed();
    const transport = await game.connect();
    if(!current()) return transport.close();
    if(!isReturning){
      Lobby.lines = [];
      clearRecentChat();
    }
    Lobby.#reached(JoinStep.Check);
    let refusal = '';
    const last = Lobby.#last = { ...game };
    const guest = await MultiplayerManager.join(transport, { name: playerName(), key: playerKey() }, {
      asking: (hostName) => Lobby.#reached(JoinStep.Ask, hostName),
      welcomed: () => { last.token = MultiplayerManager.guest?.session.rejoinToken ?? ''; },
      refused: (reason, detail) => {
        refusal = REFUSALS[reason] ?? 'The host refused.';
        if(reason === RefusalReason.WrongContent && detail) refusal += `\n\n${detail}`;
        last.token = '';
      },
      lobbyChanged: (lobby) => {
        const { invite } = lobby;
        if(last.hasCode && invite) last.connect = () => Lobby.#joinByCode(invite);
        last.hostName = lobby.players.find((p) => p.isHost)?.name ?? '';
        Lobby.joining = undefined;
        Lobby.#changed();
      },
      picture: (id, data) => { keepPicture(id, data); Lobby.#changed(); },
      chat: (id, text) => Lobby.#chatted(id, text),
      characterChanged: (name) => Lobby.#say(name ? `You play ${name}.` : watchingNotice()),
      hostAway: (reason) => { if(AWAY[reason]) Lobby.#say(AWAY[reason]); },
      commandRefused: ({ reason }) => { if(reason) Lobby.#say(reason); },
      closed: (reason, isLost) => {
        if(!current()) return;
        // Without a place in the game there is nothing to come back to.
        if(isLost && !refusal && last.token) void Lobby.#return(last);
        else void Lobby.#ended(refusal || `${reason}.`);
      },
    }, game.token);
    if(!current()) return guest.close();
    onLeaveMultiplayer(() => Lobby.leave());
    Lobby.#watch();
  }

  /** The link broke by itself: tries for a while to get this player back to the place that is kept for them. */
  static async #return(last: LastGame): Promise<void> {
    const attempt = ++Lobby.#attempt;
    const current = () => attempt === Lobby.#attempt;
    clearInterval(Lobby.#watching);
    Lobby.busy = 'Reconnecting...';
    Lobby.joining = { step: last.hasCode ? JoinStep.Find : JoinStep.Connect, hasCode: last.hasCode, hostName: last.hostName, isReturning: true };
    await Lobby.#toMainMenu();
    if(!current()) return;
    void GameState.guiAudioEmitter?.playSoundFireAndForget(NOTICE_SOUND);
    GameState.MenuManager.MenuMultiplayer.open();
    const until = performance.now() + RETURN_FOR_MS;
    while(current() && performance.now() < until){
      try{
        await Lobby.#enter(last, current);
        if(current()) Lobby.busy = '';
        Lobby.#changed();
        return;
      }catch(e){
        console.warn('Multiplayer: could not reconnect yet,', e);
        await new Promise((resolve) => setTimeout(resolve, RETURN_EVERY_MS));
      }
    }
    if(current()) void Lobby.#ended(`The connection to ${last.hostName || 'the host'} was lost, and they could not be reached again. Pick Rejoin to try once more.`);
  }

  /** The host is gone: a guest has no game of their own to go on with. */
  static async #ended(why: string): Promise<void> {
    Lobby.#attempt++;
    Lobby.busy = '';
    Lobby.joining = undefined;
    clearInterval(Lobby.#watching);
    await Lobby.#toMainMenu();
    Lobby.#changed();
    Lobby.#tell(why);
  }

  static async #toMainMenu(): Promise<void> {
    const menu = GameState.MenuManager.MainMenu;
    const isInGame = !!(GameState.module || GameState.loadingModule);
    if(isInGame || GameState.CharGenManager.isOpen()){
      if(isInGame) GameState.GameOverManager.QuitToMainMenu();
      else void menu.Start();
      for(let i = 0; i < 100 && !menu.isVisible(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /** Host: what to play. Everyone sees it in the lobby. */
  static async choose(choice: SaveGame | undefined | Promise<SaveGame | undefined>): Promise<void> {
    const turn = ++Lobby.#choice;
    const save = await choice;
    const campaign = await readCampaign(save);
    if(turn !== Lobby.#choice || !MultiplayerManager.host) return;
    Lobby.save = save;
    MultiplayerManager.host.setCampaign(campaign);
  }

  /** Host: takes everyone into the game that was chosen. */
  static launch(): void {
    const late = Lobby.players.filter((p) => p.connected && (!p.ready || p.isMaking)).map((p) => p.name);
    const start = () => {
      const { MenuManager, CharGenManager } = GameState;
      if(Lobby.save){
        void MenuManager.MenuSaveLoad.loadGame(Lobby.save);
      }else{
        MenuManager.ClearMenus();
        void CharGenManager.Start();
      }
    };
    if(!late.length) return start();
    GameState.MenuManager.InGameConfirm.showConfirmString(
      `${listNames(late)} ${late.length > 1 ? "aren't" : "isn't"} ready. Launch anyway?`.replace(/[<>]/g, ''), start,
    );
  }

  static remove(playerId: number): void {
    const name = Lobby.players.find((p) => p.id === playerId)?.name;
    MultiplayerManager.host?.session.remove(playerId);
    if(name) Lobby.#say(`${name} was removed.`);
  }

  static block(playerId: number): void {
    const session = MultiplayerManager.host?.session;
    const guest = session?.guests.find((g) => g.id === playerId);
    if(guest) session?.block(guest.key, guest.name);
  }

  static setGuestsMayPause(may: boolean): void {
    const session = MultiplayerManager.host?.session;
    if(!session) return;
    session.guestsMayPause = may;
    session.sendLobby();
  }

  static chat(text: string): void {
    (MultiplayerManager.host ?? MultiplayerManager.guest)?.session.chat(text);
  }

  static toggleReady(): void {
    const session = MultiplayerManager.guest?.session;
    session?.setReady(!session.self?.ready);
  }

  /** Stops hosting, or leaves the host's game. */
  static leave(): void {
    Lobby.#attempt++;
    Lobby.busy = '';
    Lobby.joining = undefined;
    MultiplayerManager.stop();
    Lobby.stopped();
  }

  /** A guest has no game of their own to go on with. */
  static leaveHost(): void {
    if(GameState.module) GameState.GameOverManager.QuitToMainMenu();
    else Lobby.leave();
  }

  /** Clears up after a game that has ended, however it did. */
  static stopped(): void {
    clearInterval(Lobby.#watching);
    Lobby.#online?.stop();
    Lobby.#lan?.stop();
    Lobby.#online = Lobby.#lan = undefined;
    Lobby.#questions?.clear();
    Lobby.invite = [];
    Lobby.save = undefined;
    Lobby.#choice++;
    forgetPicture();
    Lobby.#changed();
  }
}
