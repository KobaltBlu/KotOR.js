import { describeDifference, unpackNames } from "@engine/multiplayer/game/gameFiles";
import { Connection } from "@engine/multiplayer/session/Connection";
import { HostStage } from "@engine/multiplayer/session/HostStage";
import { randomToken } from "@engine/multiplayer/session/randomToken";
import { RefusalReason } from "@engine/multiplayer/session/RefusalReason";
import { MODS, PICTURE, SAVE, SnapshotSender } from "@engine/multiplayer/session/SnapshotTransfer";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import { NO_CAMPAIGN, NO_HERO } from "@engine/multiplayer/session/campaignInfo";
import { clipText, MAX_CHAT_BYTES, MAX_NAME_BYTES, MAX_PLACE_BYTES } from "@engine/multiplayer/wire/messages";
import type { CampaignInfo, HeroChoices, HeroLook, MessageBody, PlayerEntry } from "@engine/multiplayer/wire/messages";

export interface GameIdentity {
  gameKey: string;
  /** The game files that both players need, with what is in those from mods. */
  files: string[];
}

export const HOST_PLAYER_ID = 0;
/** One until games with more players are better tested; the rest of the game is ready for two. */
export const MAX_GUESTS = 1;
const CHAT_PER_WINDOW = 8;
const CHAT_WINDOW_MS = 5000;

/** Someone who asked to join and waits for the host's answer. */
export interface JoinRequest {
  id: number;
  name: string;
  approve(): void;
  decline(): void;
  /** Declines, and turns them away from now on without asking. */
  block(): void;
}

export interface Guest {
  id: number;
  name: string;
  /** Stands for the player, whatever name they use. */
  key: string;
  ready: boolean;
  creatureId: number;
  characters: number[];
  rejoinToken: string;
  connection?: Connection;
  sender?: SnapshotSender;
  /** The host's mods, on their way to this guest. */
  mods?: SnapshotSender;
  /** The campaign's picture, on its way to this guest. */
  picture?: SnapshotSender;
  /** Saves on their way to this guest, oldest first. */
  saves: SnapshotSender[];
  /** The snapshot this guest has loaded and is playing in; 0 while joining or loading. */
  loadedSnapshot: number;
  chatTimes: number[];
}

export interface HostEvents {
  joinRequest?(request: JoinRequest): void;
  joinRequestGone?(id: number): void;
  playerBlocked?(name: string): void;
  /** Someone could not even ask to join. Without a name, their program is another version. */
  turnedAway?(name: string, why: string): void;
  lobbyChanged?(): void;
  chat?(playerId: number, text: string): void;
  guestJoined?(guest: Guest): void;
  guestLoaded?(guest: Guest): void;
  /** The link dropped. The place stays reserved until the guest is removed. */
  guestLeft?(guest: Guest, reason: string): void;
  guestRemoved?(guest: Guest): void;
  move?(guest: Guest, move: MessageBody<MessageKind.Move>): void;
  command?(guest: Guest, command: MessageBody<MessageKind.Command>): void;
  pauseRequest?(guest: Guest, paused: boolean): void;
  /** This guest has to make a character before they can come in. */
  heroAsked?(guest: Guest): void;
  heroMade?(guest: Guest, choices: HeroChoices): void;
  /** The guest opened or left the character creation screens. */
  makingHero?(guest: Guest, open: boolean): void;
  /** A guest has seen the movie, or wants to skip it. */
  movieAnswer?(guest: Guest, answer: MessageBody<MessageKind.MovieAnswer>): void;
}

/** The host's side: who is in, who may join, and which snapshot each guest has. */
export class HostSession {
  guests: Guest[] = [];
  hostCreatureId = 0;
  hostReady = true;
  guestsMayPause = true;
  /** Players who may not come in while this game is shared: their keys, and the names they had. */
  readonly blocked = new Map<string, string>();
  /** The multiplayer mods as `packFiles` writes them, for guests to play with. */
  mods?: Uint8Array;
  /** Who this player plays or will play, for the lobby. */
  lookOf: (playerId: number) => HeroLook = () => NO_HERO;
  isMaking: (playerId: number) => boolean = () => false;
  /** Raised for each snapshot, so messages about an earlier area are told apart. */
  snapshotId = 0;

  #stage = HostStage.Idle;
  #area = '';
  #invite = '';
  #requests = new Map<number, { connection: Connection; name: string; key: string }>();
  #greeting = new Set<Connection>();
  #nextRequest = 1;
  #closed = false;
  #lastSave = 0;
  #campaign = NO_CAMPAIGN;
  #picture?: Uint8Array;
  #lastPicture = 0;

  constructor(
    readonly identity: GameIdentity,
    public hostName: string,
    readonly events: HostEvents = {},
    private now: () => number = () => performance.now(),
  ){
    this.hostName = clipText(hostName, MAX_NAME_BYTES);
  }

  get pendingRequests(): number[] {
    return [...this.#requests.keys()];
  }

  get campaign(): CampaignInfo {
    return this.#campaign;
  }

  /** What the host is about to start. */
  setCampaign(campaign: Omit<CampaignInfo, 'picture'>, picture?: Uint8Array): void {
    this.#picture = picture;
    this.#campaign = {
      ...campaign, place: clipText(campaign.place, MAX_PLACE_BYTES), title: clipText(campaign.title, MAX_PLACE_BYTES),
      art: clipText(campaign.art, 32), picture: picture ? ++this.#lastPicture : 0,
    };
    for(const guest of this.guests) this.#sendPicture(guest);
    this.sendLobby();
  }

  /** The code this game goes by now. Those who are in need it to come back. */
  setInvite(code: string): void {
    this.#invite = clipText(code, 16);
    this.sendLobby();
  }

  #sendPicture(guest: Guest): void {
    guest.picture = guest.connection && this.#picture && new SnapshotSender(guest.connection, this.#campaign.picture, this.#picture, PICTURE);
  }

  players(): PlayerEntry[] {
    return [
      { id: HOST_PLAYER_ID, name: this.hostName, isHost: true, ready: this.hostReady, connected: true, creatureId: this.hostCreatureId, characters: [], isMaking: false, hero: this.lookOf(HOST_PLAYER_ID) },
      ...this.guests.map((g) => ({
        id: g.id, name: g.name, isHost: false, ready: g.ready, connected: !!g.connection, creatureId: g.creatureId, characters: g.characters,
        isMaking: this.isMaking(g.id), hero: this.lookOf(g.id),
      })),
    ];
  }

  /** Takes a new link. Nothing but a Hello is listened to until the host lets the player in. */
  accept(transport: Transport): void {
    const connection = new Connection(transport, this.now);
    if(this.#closed){
      connection.close('The game has ended');
      return;
    }
    this.#greeting.add(connection);
    connection.onClose = () => this.#greeting.delete(connection);
    connection.onOtherVersion = (isNewer) => this.events.turnedAway?.('', isNewer ? 'Their program is newer than yours.' : 'Their program is older than yours.');
    connection.onMessage = (kind, body) => {
      this.#greeting.delete(connection);
      if(kind !== MessageKind.Hello){
        connection.close('Expected a greeting');
        return;
      }
      this.#hello(connection, body as MessageBody<MessageKind.Hello>);
    };
  }

  #refuse(connection: Connection, reason: RefusalReason, detail = ''): void {
    connection.send(MessageKind.Refused, { reason, detail: clipText(detail, 256) });
    connection.close('Refused');
  }

  #hello(connection: Connection, hello: MessageBody<MessageKind.Hello>): void {
    connection.onMessage = undefined;
    // They read the same as after any no, and the host is not bothered.
    if(this.blocked.has(hello.playerKey)) return this.#refuse(connection, RefusalReason.Declined);
    const name = hello.playerName.trim() || 'Player';
    if(hello.gameKey !== this.identity.gameKey){
      this.events.turnedAway?.(name, 'They have the other game open.');
      return this.#refuse(connection, RefusalReason.WrongGame, this.identity.gameKey);
    }
    const difference = describeDifference(this.identity.files, unpackNames(hello.files));
    if(difference){
      this.events.turnedAway?.(name, `They were told: ${difference}`);
      return this.#refuse(connection, RefusalReason.WrongContent, difference);
    }

    // Already let in once: the token stands in for the host's approval.
    const returning = hello.rejoinToken ? this.guests.find((g) => g.rejoinToken === hello.rejoinToken) : undefined;
    if(returning){
      // The old link may not have noticed yet that it is dead.
      const old = returning.connection;
      returning.connection = undefined;
      old?.close('Joined again from elsewhere');
      this.#attach(returning, connection);
      return;
    }
    if(this.#isFull()){
      return this.#refuse(connection, RefusalReason.Full);
    }

    const id = this.#nextRequest++;
    connection.send(MessageKind.Asking, { hostName: this.hostName });
    this.#requests.set(id, { connection, name, key: hello.playerKey });
    connection.onClose = () => this.#dropRequest(id);
    this.events.joinRequest?.({
      id, name,
      approve: () => this.approve(id),
      decline: () => this.decline(id),
      block: () => {
        if(this.#requests.has(id)) this.block(hello.playerKey, name);
      },
    });
  }

  #isFull(): boolean {
    return this.guests.filter((g) => g.connection).length >= MAX_GUESTS;
  }

  #dropRequest(id: number): void {
    if(this.#requests.delete(id)) this.events.joinRequestGone?.(id);
  }

  approve(id: number): void {
    const request = this.#requests.get(id);
    if(!request) return;
    this.#dropRequest(id);
    if(this.#isFull()){
      return this.#refuse(request.connection, RefusalReason.Full);
    }
    // Whoever dropped out may be this very player, back without their token. Their hero stays in the game either way.
    const dropped = this.guests.length >= MAX_GUESTS ? this.guests.find((g) => !g.connection) : undefined;
    if(dropped) this.remove(dropped.id);
    let playerId = HOST_PLAYER_ID + 1;
    while(this.guests.some((g) => g.id === playerId)) playerId++;
    const guest: Guest = {
      id: playerId, name: request.name, key: request.key, ready: false, creatureId: 0, characters: [],
      rejoinToken: randomToken(), loadedSnapshot: 0, chatTimes: [], saves: [],
    };
    this.guests.push(guest);
    this.#attach(guest, request.connection);
  }

  decline(id: number): void {
    const request = this.#requests.get(id);
    if(!request) return;
    this.#dropRequest(id);
    this.#refuse(request.connection, RefusalReason.Declined);
  }

  /** Keeps a player out until they are unblocked, and removes them if they are in. */
  block(key: string, name: string): void {
    this.blocked.set(key, name);
    for(const [id, request] of [...this.#requests]) if(request.key === key) this.decline(id);
    for(const guest of this.guests.filter((g) => g.key === key)) this.remove(guest.id);
    this.events.playerBlocked?.(name);
    this.events.lobbyChanged?.();
  }

  unblock(key: string): void {
    if(this.blocked.delete(key)) this.events.lobbyChanged?.();
  }

  #attach(guest: Guest, connection: Connection): void {
    guest.connection = connection;
    guest.saves = [];
    guest.loadedSnapshot = 0;
    guest.sender = undefined;
    connection.onMessage = (kind, body) => this.#fromGuest(guest, kind, body);
    connection.onClose = (reason) => {
      if(guest.connection !== connection) return;
      guest.connection = undefined;
      guest.sender = undefined;
      guest.loadedSnapshot = 0;
      this.events.guestLeft?.(guest, reason);
      this.sendLobby();
    };
    connection.send(MessageKind.Welcome, { playerId: guest.id, rejoinToken: guest.rejoinToken });
    guest.mods = this.mods && new SnapshotSender(connection, 1, this.mods, MODS);
    this.#sendPicture(guest);
    this.events.guestJoined?.(guest);
    this.sendLobby();
  }

  /** Takes a guest out for good; the rejoin token stops working. */
  remove(playerId: number): void {
    const guest = this.guests.find((g) => g.id === playerId);
    if(!guest) return;
    this.guests.splice(this.guests.indexOf(guest), 1);
    const connection = guest.connection;
    guest.connection = undefined;
    if(connection) this.#refuse(connection, RefusalReason.Removed);
    this.events.guestRemoved?.(guest);
    this.sendLobby();
  }

  assign(playerId: number, creatureId: number, characters: number[] = []): void {
    const guest = this.guests.find((g) => g.id === playerId);
    if(!guest || (guest.creatureId === creatureId && guest.characters.join() === characters.join())) return;
    guest.creatureId = creatureId;
    guest.characters = characters;
    this.sendLobby();
  }

  sendLobby(): void {
    const lobby = { invite: this.#invite, guestsMayPause: this.guestsMayPause, stage: this.#stage, area: this.#area, players: this.players(), campaign: this.#campaign };
    for(const guest of this.guests) guest.connection?.send(MessageKind.Lobby, lobby);
    this.events.lobbyChanged?.();
  }

  /** `area` is the one being loaded. */
  setStage(stage: HostStage, area = ''): void {
    const clipped = clipText(area, 32);
    if(stage === this.#stage && clipped === this.#area) return;
    this.#stage = stage;
    this.#area = clipped;
    this.sendLobby();
  }

  chat(text: string, playerId = HOST_PLAYER_ID): void {
    const clipped = clipText(text.trim(), MAX_CHAT_BYTES);
    if(!clipped) return;
    for(const guest of this.guests) guest.connection?.send(MessageKind.Chat, { playerId, text: clipped });
    this.events.chat?.(playerId, clipped);
  }

  /** Starts a new snapshot id. Guests stop receiving the world until they have loaded it. */
  beginSnapshot(): number {
    this.snapshotId++;
    for(const guest of this.guests){
      guest.loadedSnapshot = 0;
      guest.sender = undefined;
    }
    return this.snapshotId;
  }

  sendSnapshot(guest: Guest, data: Uint8Array): void {
    if(!guest.connection) return;
    guest.loadedSnapshot = 0;
    guest.sender = new SnapshotSender(guest.connection, this.snapshotId, data);
  }

  /** Until the guest answers they have no part in the game. */
  askHero(guest: Guest, reason = ''): void {
    guest.loadedSnapshot = 0;
    guest.sender = undefined;
    guest.connection?.send(MessageKind.HeroAsked, { reason: clipText(reason, 256) });
  }

  sendSave(guest: Guest, data: Uint8Array): void {
    if(guest.connection) guest.saves.push(new SnapshotSender(guest.connection, ++this.#lastSave, data, SAVE));
  }

  /** Everyone sees it, whether they are in the lobby, in an area or on the way to one. */
  sendMovie(movie: MessageBody<MessageKind.Movie>): void {
    for(const guest of this.guests) guest.connection?.send(MessageKind.Movie, movie);
  }

  /** Guests that are in the current area and following it. */
  playing(): Guest[] {
    return this.guests.filter((g) => g.connection && g.loadedSnapshot === this.snapshotId && this.snapshotId > 0);
  }

  sendWorld(guest: Guest, time: number, records: Uint8Array): void {
    guest.connection?.send(MessageKind.World, { snapshotId: guest.loadedSnapshot, time, records });
  }

  sendEvent(guest: Guest, type: number, body: Uint8Array): void {
    if(guest.loadedSnapshot) guest.connection?.send(MessageKind.WorldEvent, { snapshotId: guest.loadedSnapshot, type, body });
  }

  correctMove(guest: Guest, input: number, place: { x: number; y: number; z: number; facing: number }): void {
    guest.connection?.send(MessageKind.MoveResult, { snapshotId: guest.loadedSnapshot, input, corrected: true, ...place });
  }

  refuseCommand(guest: Guest, commandId: number, reason: string): void {
    guest.connection?.send(MessageKind.CommandRefused, { commandId, reason: clipText(reason, 256) });
  }

  /** `reason` is an `AutoPauseState`; guests show the matching notice. */
  sendPause(paused: boolean, reason: number, to: readonly Guest[] = this.guests): void {
    for(const guest of to) guest.connection?.send(MessageKind.Pause, { paused, reason });
  }

  #fromGuest(guest: Guest, kind: MessageKind, body: unknown): void {
    switch(kind){
      case MessageKind.SetReady:
        guest.ready = (body as MessageBody<MessageKind.SetReady>).ready;
        this.sendLobby();
        return;
      case MessageKind.Chat: {
        const now = this.now();
        guest.chatTimes = guest.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
        if(guest.chatTimes.length >= CHAT_PER_WINDOW) return;
        guest.chatTimes.push(now);
        // The sender is who the link belongs to, whatever id the message carries.
        this.chat((body as MessageBody<MessageKind.Chat>).text, guest.id);
        return;
      }
      case MessageKind.SnapshotLoaded:
        if((body as MessageBody<MessageKind.SnapshotLoaded>).transferId !== this.snapshotId || !guest.sender?.done) return;
        guest.sender = undefined;
        guest.loadedSnapshot = this.snapshotId;
        this.events.guestLoaded?.(guest);
        return;
      case MessageKind.PauseRequest:
        if(this.guestsMayPause) this.events.pauseRequest?.(guest, (body as MessageBody<MessageKind.PauseRequest>).paused);
        return;
      case MessageKind.Hero:
        this.events.heroMade?.(guest, body as HeroChoices);
        return;
      case MessageKind.MakingHero:
        this.events.makingHero?.(guest, (body as MessageBody<MessageKind.MakingHero>).open);
        return;
      case MessageKind.MovieAnswer:
        this.events.movieAnswer?.(guest, body as MessageBody<MessageKind.MovieAnswer>);
        return;
      case MessageKind.Move: {
        const move = body as MessageBody<MessageKind.Move>;
        if(guest.loadedSnapshot && move.snapshotId === guest.loadedSnapshot) this.events.move?.(guest, move);
        return;
      }
      case MessageKind.Command: {
        const command = body as MessageBody<MessageKind.Command>;
        if(guest.loadedSnapshot && command.snapshotId === guest.loadedSnapshot) this.events.command?.(guest, command);
        return;
      }
      default:
        // Only a host may send the rest.
        guest.connection?.close('Unexpected message');
    }
  }

  update(): void {
    for(const connection of [...this.#greeting]) connection.update();
    for(const { connection } of [...this.#requests.values()]) connection.update();
    for(const guest of [...this.guests]){
      guest.connection?.update();
      if(guest.connection && guest.mods){
        guest.mods.pump();
        if(!guest.mods.done) continue;
        guest.mods = undefined;
      }
      if(guest.connection && guest.picture){
        guest.picture.pump();
        if(guest.picture.done) guest.picture = undefined;
      }
      if(guest.connection && guest.sender && !guest.sender.done) guest.sender.pump();
      if(guest.connection) guest.saves[0]?.pump();
      if(guest.saves[0]?.done) guest.saves.shift();
    }
  }

  close(reason = 'The host ended the game'): void {
    if(this.#closed) return;
    this.#closed = true;
    for(const connection of [...this.#greeting]) connection.close(reason);
    for(const { connection } of [...this.#requests.values()]) connection.close(reason);
    for(const guest of this.guests) guest.connection?.close(reason);
  }
}
