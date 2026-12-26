import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { isStandInLeading } from "@engine/multiplayer/hero/standIn";
import { readInviteCode, showInviteCode } from "@engine/multiplayer/lobby/inviteCode";
import { HostedLobby, joinHostedLobby } from "@engine/multiplayer/lobby/LobbyClient";
import { lobbyService, playerName } from "@engine/multiplayer/lobby/lobbySettings";
import { onLeaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { hasMultiplayerMods } from "@engine/multiplayer/mods/multiplayerMods";
import type { JoinRequest } from "@engine/multiplayer/session/HostSession";
import { RefusalReason } from "@engine/multiplayer/session/RefusalReason";
import { LAN_PORT, lanAddressUrl, SocketTransport } from "@engine/multiplayer/transport/SocketTransport";
import { AwayReason } from "@engine/multiplayer/shared/sharedEvents";
import { LanHost } from "@engine/multiplayer/transport/LanHost";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { WindowTransport } from "@engine/multiplayer/transport/WindowTransport";
import type { PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

export type HostingWay = 'internet' | 'lan' | 'window';
const WINDOW_ROOM = 'game';
const KEPT_LINES = 30;

const REFUSALS: Record<RefusalReason, string> = {
  [RefusalReason.WrongGame]: 'The host is playing the other game.',
  [RefusalReason.WrongVersion]: 'The host has a different version of the program. Both players need the same one.',
  [RefusalReason.WrongContent]: "Your game files don't match the host's. Both players need the same modules and mods.",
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

  static #online?: HostedLobby;
  static #lan?: LanHost;
  /** Raised to drop whatever is still being set up. */
  static #attempt = 0;
  static #asking = false;
  static #last?: { connect: () => Promise<Transport>; token: string };

  static get isHost(): boolean {
    return !!MultiplayerManager.host;
  }

  static get isActive(): boolean {
    return !!(MultiplayerManager.host || MultiplayerManager.guest);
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
      const host = await MultiplayerManager.startHost(playerName(), {
        lobbyChanged: () => Lobby.#changed(),
        chat: (id, text) => Lobby.#say(`${Lobby.#nameOf(id)}: ${text}`),
        joinRequest: (request) => { Lobby.requests.push(request); Lobby.#changed(); Lobby.#askNext(); },
        joinRequestGone: (id) => { Lobby.requests = Lobby.requests.filter((r) => r.id !== id); Lobby.#changed(); },
        guestJoined: (guest) => Lobby.#say(`${guest.name} joined.`),
        heroAsked: (guest) => Lobby.#say(`${guest.name} is making a character.`),
        heroMade: (guest, { name }) => Lobby.#say(`${guest.name} is ready to play ${name}.`),
        guestLeft: (guest) => Lobby.#say(`${guest.name} lost the connection. The game plays for them until they are back.`),
        guestRemoved: (guest) => Lobby.#say(`${guest.name} was removed.`),
      });
      if(!current()) return;
      onLeaveMultiplayer(() => Lobby.leave());
      if(!await hasMultiplayerMods()) Lobby.#say("There are no multiplayer mods in the game's modules folder. Others start without any gear.");
      const accept = (transport: Transport) => host.session.accept(transport);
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
    const code = readInviteCode(where);
    const address = code ? undefined : lanAddressUrl(where);
    if(code && !lobbyService()){
      Lobby.#tell('Set the lobby service first. The host can tell you which one they use.');
      return Promise.resolve();
    }
    if(!code && !address){
      Lobby.#tell('That is neither an invite code nor a computer on your network.');
      return Promise.resolve();
    }
    return Lobby.#connect(() => code ? joinHostedLobby(lobbyService(), code) : SocketTransport.connect(address ?? ''));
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
      if(!token) Lobby.lines = [];
      let refusal = '';
      const last = Lobby.#last = { connect, token };
      const guest = await MultiplayerManager.join(transport, playerName(), {
        welcomed: () => { last.token = MultiplayerManager.guest?.session.rejoinToken ?? ''; Lobby.#changed(); },
        refused: (reason, detail) => {
          refusal = REFUSALS[reason] ?? 'The host refused.';
          if(reason === RefusalReason.WrongVersion && detail) refusal += ` Theirs is ${detail}.`;
          last.token = '';
        },
        lobbyChanged: () => Lobby.#changed(),
        chat: (id, text) => Lobby.#say(`${Lobby.#nameOf(id)}: ${text}`),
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

  static #askNext(): void {
    const request = Lobby.requests[0];
    if(!request || Lobby.#asking || !Lobby.#inGame()) return;
    Lobby.#asking = true;
    const answered = (answer: () => void) => () => {
      Lobby.#asking = false;
      answer();
      setTimeout(() => Lobby.#askNext());
    };
    GameState.MenuManager.InGameConfirm.showConfirmString(
      `${request.name.replace(/[<>]/g, '')} wants to join your game. Let them in?`, answered(request.approve), answered(request.decline),
    );
  }

  /** Gives the player the next party member nobody else plays. */
  static changeCharacter(playerId: number): void {
    const host = MultiplayerManager.host;
    if(!host) return;
    const free = GameState.PartyManager.party.slice(1).filter((c) => !!c);
    const now = free.findIndex((c) => c.id === host.creatureOf(playerId)?.id);
    host.assign(playerId, free[(now + 1) % free.length]);
    host.session.sendLobby();
  }

  static remove(playerId: number): void {
    MultiplayerManager.host?.session.remove(playerId);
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
    Lobby.#asking = false;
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
    Lobby.#changed();
  }
}
