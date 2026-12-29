import { packNames } from "@engine/multiplayer/game/gameFiles";
import { Connection } from "@engine/multiplayer/session/Connection";
import type { GameIdentity } from "@engine/multiplayer/session/HostSession";
import { RefusalReason } from "@engine/multiplayer/session/RefusalReason";
import { SnapshotReceiver } from "@engine/multiplayer/session/SnapshotTransfer";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import { clipText, MAX_CHAT_BYTES, MAX_NAME_BYTES } from "@engine/multiplayer/wire/messages";
import type { HeroChoices, LobbyBody, MessageBody, PlayerEntry } from "@engine/multiplayer/wire/messages";

export interface GuestEvents {
  /** The host is asked whether to let this player in. */
  asking?(hostName: string): void;
  welcomed?(): void;
  refused?(reason: RefusalReason, detail: string): void;
  lobbyChanged?(lobby: LobbyBody): void;
  chat?(playerId: number, text: string): void;
  snapshotProgress?(progress: number): void;
  /** The host's multiplayer mods; they come before the first snapshot. */
  mods?(data: Uint8Array): void;
  /** What the save the host is about to load looks like. */
  picture?(id: number, data: Uint8Array): void;
  /** Load this, then call `snapshotLoaded`. */
  snapshot?(snapshotId: number, data: Uint8Array): void;
  /** The host needs a character from this player; `reason` says what was wrong with the last one. */
  heroAsked?(reason: string): void;
  /** The host saved: this is the same moment as this player's own save. */
  save?(data: Uint8Array): void;
  movie?(movie: MessageBody<MessageKind.Movie>): void;
  world?(message: MessageBody<MessageKind.World>): void;
  worldEvent?(message: MessageBody<MessageKind.WorldEvent>): void;
  moveResult?(message: MessageBody<MessageKind.MoveResult>): void;
  commandRefused?(message: MessageBody<MessageKind.CommandRefused>): void;
  /** `reason` is an `AutoPauseState`. */
  pause?(paused: boolean, reason: number): void;
  /** `isLost` when nobody chose to end it. */
  closed?(reason: string, isLost: boolean): void;
}

/** Why the link closed when the guest chose to go, as opposed to losing it. */
export const LEFT_GAME = 'Left the game';

/** A guest's side: greets the host, follows the lobby and receives snapshots. */
export class GuestSession {
  playerId = -1;
  rejoinToken = '';
  lobby?: LobbyBody;
  /** The snapshot loaded and being played in; 0 while joining or loading. */
  loadedSnapshot = 0;

  readonly connection: Connection;
  #receiver = new SnapshotReceiver();
  #saves = new SnapshotReceiver();
  #mods = new SnapshotReceiver();
  #picture = new SnapshotReceiver();
  #incoming = 0;
  #nextCommand = 1;

  constructor(
    transport: Transport,
    identity: GameIdentity,
    player: { name: string; key: string },
    readonly events: GuestEvents = {},
    rejoinToken = '',
    now?: () => number,
  ){
    this.connection = new Connection(transport, now);
    this.connection.onMessage = (kind, body) => this.#fromHost(kind, body);
    this.connection.onClose = (reason, isLost) => {
      this.loadedSnapshot = 0;
      this.events.closed?.(reason, isLost);
    };
    const { gameKey, files } = identity;
    this.connection.send(MessageKind.Hello, { gameKey, files: packNames(files), playerName: clipText(player.name, MAX_NAME_BYTES), playerKey: player.key, rejoinToken });
  }

  get self(): PlayerEntry | undefined {
    return this.lobby?.players.find((p) => p.id === this.playerId);
  }

  get hostName(): string {
    return this.lobby?.players.find((p) => p.isHost)?.name ?? 'the host';
  }

  setReady(ready: boolean): void {
    this.connection.send(MessageKind.SetReady, { ready });
  }

  chat(text: string): void {
    const clipped = clipText(text.trim(), MAX_CHAT_BYTES);
    if(clipped) this.connection.send(MessageKind.Chat, { playerId: this.playerId, text: clipped });
  }

  snapshotLoaded(snapshotId: number): void {
    // A newer one started arriving while this one loaded.
    if(snapshotId !== this.#incoming) return;
    this.loadedSnapshot = snapshotId;
    this.connection.send(MessageKind.SnapshotLoaded, { transferId: snapshotId });
  }

  move(move: Omit<MessageBody<MessageKind.Move>, 'snapshotId'>): void {
    if(this.loadedSnapshot) this.connection.send(MessageKind.Move, { snapshotId: this.loadedSnapshot, ...move });
  }

  command(type: number, body: Uint8Array): number {
    const commandId = this.#nextCommand++;
    if(this.loadedSnapshot) this.connection.send(MessageKind.Command, { snapshotId: this.loadedSnapshot, commandId, type, body });
    return commandId;
  }

  sendHero(choices: HeroChoices): void {
    this.connection.send(MessageKind.Hero, { ...choices, name: clipText(choices.name, MAX_NAME_BYTES) });
  }

  tellMakingHero(open: boolean): void {
    this.connection.send(MessageKind.MakingHero, { open });
  }

  answerMovie(serial: number, skip: boolean): void {
    this.connection.send(MessageKind.MovieAnswer, { serial, skip });
  }

  requestPause(paused: boolean): void {
    this.connection.send(MessageKind.PauseRequest, { paused });
  }

  #fromHost(kind: MessageKind, body: unknown): void {
    switch(kind){
      case MessageKind.Asking:
        this.events.asking?.((body as MessageBody<MessageKind.Asking>).hostName);
        return;
      case MessageKind.Welcome: {
        const welcome = body as MessageBody<MessageKind.Welcome>;
        this.playerId = welcome.playerId;
        this.rejoinToken = welcome.rejoinToken;
        this.events.welcomed?.();
        return;
      }
      case MessageKind.Refused: {
        const refused = body as MessageBody<MessageKind.Refused>;
        this.events.refused?.(refused.reason, refused.detail);
        return;
      }
      case MessageKind.Lobby:
        this.lobby = body as LobbyBody;
        this.events.lobbyChanged?.(this.lobby);
        return;
      case MessageKind.Chat: {
        const chat = body as MessageBody<MessageKind.Chat>;
        this.events.chat?.(chat.playerId, chat.text);
        return;
      }
      case MessageKind.SnapshotStart: {
        const start = body as MessageBody<MessageKind.SnapshotStart>;
        this.loadedSnapshot = 0;
        this.#incoming = start.transferId;
        this.#receiver.start(start);
        this.events.snapshotProgress?.(0);
        return;
      }
      case MessageKind.SnapshotChunk: {
        const chunk = body as MessageBody<MessageKind.SnapshotChunk>;
        const whole = this.#receiver.chunk(chunk);
        this.events.snapshotProgress?.(whole ? 1 : this.#receiver.progress);
        if(whole) this.events.snapshot?.(chunk.transferId, whole);
        return;
      }
      case MessageKind.HeroAsked:
        this.loadedSnapshot = 0;
        this.events.heroAsked?.((body as MessageBody<MessageKind.HeroAsked>).reason);
        return;
      case MessageKind.Movie:
        this.events.movie?.(body as MessageBody<MessageKind.Movie>);
        return;
      case MessageKind.SaveStart:
        this.#saves.start(body as MessageBody<MessageKind.SaveStart>);
        return;
      case MessageKind.SaveChunk: {
        const whole = this.#saves.chunk(body as MessageBody<MessageKind.SaveChunk>);
        if(whole) this.events.save?.(whole);
        return;
      }
      case MessageKind.ModsStart:
        this.#mods.start(body as MessageBody<MessageKind.ModsStart>);
        return;
      case MessageKind.ModsChunk: {
        const whole = this.#mods.chunk(body as MessageBody<MessageKind.ModsChunk>);
        if(whole) this.events.mods?.(whole);
        return;
      }
      case MessageKind.PictureStart:
        this.#picture.start(body as MessageBody<MessageKind.PictureStart>);
        return;
      case MessageKind.PictureChunk: {
        const chunk = body as MessageBody<MessageKind.PictureChunk>;
        const whole = this.#picture.chunk(chunk);
        if(whole) this.events.picture?.(chunk.transferId, whole);
        return;
      }
      case MessageKind.World: {
        const world = body as MessageBody<MessageKind.World>;
        if(world.snapshotId === this.loadedSnapshot) this.events.world?.(world);
        return;
      }
      case MessageKind.WorldEvent: {
        const event = body as MessageBody<MessageKind.WorldEvent>;
        if(event.snapshotId === this.loadedSnapshot) this.events.worldEvent?.(event);
        return;
      }
      case MessageKind.MoveResult: {
        const result = body as MessageBody<MessageKind.MoveResult>;
        if(result.snapshotId === this.loadedSnapshot) this.events.moveResult?.(result);
        return;
      }
      case MessageKind.CommandRefused:
        this.events.commandRefused?.(body as MessageBody<MessageKind.CommandRefused>);
        return;
      case MessageKind.Pause: {
        const pause = body as MessageBody<MessageKind.Pause>;
        this.events.pause?.(pause.paused, pause.reason);
        return;
      }
      default:
        this.connection.close('Unexpected message');
    }
  }

  update(): void {
    this.connection.update();
  }

  close(reason = LEFT_GAME): void {
    this.connection.close(reason);
  }
}
