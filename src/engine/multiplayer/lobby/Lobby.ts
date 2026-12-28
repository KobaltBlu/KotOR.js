import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { isStandInLeading } from "@engine/multiplayer/hero/standIn";
import { findInviteCode, readInviteCode, showInviteCode } from "@engine/multiplayer/lobby/inviteCode";
import { copyText } from "@engine/multiplayer/lobby/clipboard";
import { HostedLobby, joinHostedLobby } from "@engine/multiplayer/lobby/LobbyClient";
import { addRecentChat, clearRecentChat } from "@engine/multiplayer/lobby/recentChat";
import { lobbyService, playerName } from "@engine/multiplayer/lobby/lobbySettings";
import { onLeaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { hasMultiplayerMods } from "@engine/multiplayer/mods/multiplayerMods";
import { LEFT_GAME } from "@engine/multiplayer/session/GuestSession";
import type { JoinRequest } from "@engine/multiplayer/session/HostSession";
import { RefusalReason } from "@engine/multiplayer/session/RefusalReason";
import { LAN_PORT, lanAddressUrl, SocketTransport } from "@engine/multiplayer/transport/SocketTransport";
import { listNames } from "@engine/multiplayer/shared/ConversationSeat";
import { AwayReason } from "@engine/multiplayer/shared/sharedEvents";
import { LanHost } from "@engine/multiplayer/transport/LanHost";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { WindowTransport } from "@engine/multiplayer/transport/WindowTransport";
import { chooseFirstCampaign, readCampaign } from "@engine/multiplayer/lobby/campaign";
import { forgetPicture, keepPicture } from "@engine/multiplayer/lobby/campaignPicture";
import { NO_CAMPAIGN } from "@engine/multiplayer/session/campaignInfo";
import type { CampaignInfo, PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";
import type { SaveGame } from "@engine/save/SaveGame";

export type HostingWay = 'internet' | 'lan' | 'window';
const WINDOW_ROOM = 'game';
const KEPT_LINES = 30;
/** Between tries to ask the host while they can't be asked. */
const ASK_AGAIN_MS = 500;

const REFUSALS: Record<RefusalReason, string> = {
  [RefusalReason.WrongGame]: 'The host is playing the other game.',
  [RefusalReason.WrongVersion]: 'The host has a different version of the program. Both players need the same one.',
  [RefusalReason.WrongContent]: "Your game files don't match the host's.",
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
  static requests: JoinRequest[] = [];
  /** Tells the open screen to draw itself again. */
  static onChanged?: () => void;
  /** That screen has the requests to join in it, so the host is not asked. */
  static listsRequests = false;
  /** Host: the save to go on with; undefined for a new game. */
  static save?: SaveGame;

  /** Raised by each choice of campaign, as an earlier one may still be read. */
  static #choice = 0;
  static #online?: HostedLobby;
  static #lan?: LanHost;
  /** Raised to drop whatever is still being set up. */
  static #attempt = 0;
  /** The request the host is being asked about. */
  static #asked?: JoinRequest;
  static #askAgain?: ReturnType<typeof setTimeout>;
  static #last?: { connect: () => Promise<Transport>; token: string };

  static get isHost(): boolean {
    return !!MultiplayerManager.host;
  }

  static get isActive(): boolean {
    return !!(MultiplayerManager.host || MultiplayerManager.guest);
  }

  /** Everyone is in, and no game has begun on this machine. */
  static get isGathering(): boolean {
    return !Lobby.busy && !GameState.module && !GameState.loadingModule && !!(MultiplayerManager.host || MultiplayerManager.guest?.session.lobby);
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
    Lobby.#say(line);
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
      Lobby.#last = undefined;
      Lobby.lines = [];
      clearRecentChat();
      const host = await MultiplayerManager.startHost(playerName(), {
        lobbyChanged: () => Lobby.#changed(),
        chat: (id, text) => Lobby.#chatted(id, text),
        joinRequest: (request) => { Lobby.requests.push(request); Lobby.#changed(); Lobby.#askNext(); },
        joinRequestGone: (id) => { Lobby.requests = Lobby.requests.filter((r) => r.id !== id); Lobby.#withdrawn(id); Lobby.#changed(); },
        guestJoined: (guest) => Lobby.#say(`${guest.name} joined.`),
        heroAsked: (guest) => Lobby.#say(`${guest.name} is making a character.`),
        heroMade: (guest, { name }) => Lobby.#say(`${guest.name} is ready to play ${name}.`),
        guestLeft: (guest, reason) => {
          const went = reason === LEFT_GAME ? 'left' : 'lost the connection';
          const isStarted = !!GameState.module || GameState.loadingModule;
          Lobby.#say(`${guest.name} ${went}.${isStarted ? ' The game plays for them until they are back.' : ''}`);
          // Nobody has begun, so their place is free again.
          if(reason === LEFT_GAME && !isStarted && !GameState.CharGenManager.isOpen()) host.session.remove(guest.id);
        },
      });
      if(!current()) return;
      onLeaveMultiplayer(() => Lobby.leave());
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
        const online = await HostedLobby.open(lobbyService(), accept, (code) => { Lobby.invite = [showInviteCode(code)]; Lobby.#changed(); });
        if(!current()) return online.stop();
        Lobby.#online = online;
      }
    });
  }

  /** `where` is an invite code or a computer on this network. */
  static join(where: string): Promise<void> {
    const code = readInviteCode(where) ?? readInviteCode(findInviteCode(where) ?? '');
    const address = code ? undefined : lanAddressUrl(where);
    if(!code && !address){
      Lobby.#tell('That is neither an invite code nor a computer on your network.');
      return Promise.resolve();
    }
    return Lobby.#connect(() => code ? joinHostedLobby(lobbyService(), code) : SocketTransport.connect(address ?? ''));
  }

  static async copyInvite(invite: string): Promise<void> {
    Lobby.#say(await copyText(invite) ? `${invite} is copied. Paste it in a message to your friend.` : `Could not copy it. Write it down: ${invite}`);
  }

  static joinWindow(): Promise<void> {
    return Lobby.#connect(() => WindowTransport.connect(WINDOW_ROOM));
  }

  static rejoin(): Promise<void> {
    const last = Lobby.#last;
    return last ? Lobby.#connect(last.connect, last.token) : Promise.resolve();
  }

  static #connect(connect: () => Promise<Transport>, token = ''): Promise<void> {
    return Lobby.#setUp('Connecting...', async (current) => {
      const transport = await connect();
      if(!current()) return transport.close();
      if(!token){
        Lobby.lines = [];
        clearRecentChat();
      }
      let refusal = '';
      const last = Lobby.#last = { connect, token };
      const guest = await MultiplayerManager.join(transport, playerName(), {
        welcomed: () => { last.token = MultiplayerManager.guest?.session.rejoinToken ?? ''; Lobby.#changed(); },
        refused: (reason, detail) => {
          refusal = REFUSALS[reason] ?? 'The host refused.';
          if(reason === RefusalReason.WrongVersion && detail) refusal += ` Theirs is ${detail}.`;
          if(reason === RefusalReason.WrongContent && detail) refusal += ` ${detail}`;
          last.token = '';
        },
        lobbyChanged: () => Lobby.#changed(),
        picture: (id, data) => { keepPicture(id, data); Lobby.#changed(); },
        chat: (id, text) => Lobby.#chatted(id, text),
        characterChanged: (name) => Lobby.#say(name ? `You play ${name}.` : watchingNotice()),
        hostAway: (reason) => { if(AWAY[reason]) Lobby.#say(AWAY[reason]); },
        commandRefused: ({ reason }) => { if(reason) Lobby.#say(reason); },
        closed: (reason) => { if(current()) void Lobby.#ended(refusal || `${reason}.`); },
      }, token);
      if(!current()) return guest.close();
      onLeaveMultiplayer(() => Lobby.leave());
    });
  }

  /** The host is gone: a guest has no game of their own to go on with. */
  static async #ended(why: string): Promise<void> {
    Lobby.#attempt++;
    Lobby.busy = '';
    const menu = GameState.MenuManager.MainMenu;
    const isInGame = !!(GameState.module || GameState.loadingModule);
    if(isInGame || GameState.CharGenManager.isOpen()){
      if(isInGame) GameState.GameOverManager.QuitToMainMenu();
      else void menu.Start();
      for(let i = 0; i < 100 && !menu.isVisible(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    Lobby.#changed();
    Lobby.#tell(why);
  }

  /** A list screen has the requests in it; anywhere else the host is asked. */
  static #askNext(): void {
    clearTimeout(Lobby.#askAgain);
    const request = Lobby.requests[0];
    if(!request || Lobby.#asked) return;
    const { InGameConfirm, MenuTextEntry } = GameState.MenuManager;
    if(Lobby.listsRequests || GameState.loadingModule || InGameConfirm.isVisible() || MenuTextEntry.isVisible()){
      Lobby.#askAgain = setTimeout(() => Lobby.#askNext(), ASK_AGAIN_MS);
      return;
    }
    Lobby.#asked = request;
    const answered = (answer: () => void) => () => {
      Lobby.#asked = undefined;
      answer();
      setTimeout(() => Lobby.#askNext());
    };
    GameState.MenuManager.InGameConfirm.showConfirmString(
      `${request.name.replace(/[<>]/g, '')} wants to join your game. Let them in?`, answered(request.approve), answered(request.decline),
    );
  }

  /** Whoever the host is being asked about has gone. */
  static #withdrawn(id: number): void {
    if(Lobby.#asked?.id !== id) return;
    Lobby.#asked = undefined;
    GameState.MenuManager.InGameConfirm.close();
    setTimeout(() => Lobby.#askNext());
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
    Lobby.#asked = undefined;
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
    Lobby.#online?.stop();
    Lobby.#lan?.stop();
    Lobby.#online = Lobby.#lan = undefined;
    Lobby.requests = [];
    Lobby.invite = [];
    Lobby.save = undefined;
    Lobby.#choice++;
    forgetPicture();
    Lobby.#changed();
  }
}
