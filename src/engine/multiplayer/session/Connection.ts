import type { Transport } from "@engine/multiplayer/transport/Transport";
import { openEnvelope, sealEnvelope } from "@engine/multiplayer/wire/envelope";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import { decodeBody, encodeBody } from "@engine/multiplayer/wire/messages";
import type { MessageBody } from "@engine/multiplayer/wire/messages";
import { ProtocolError, VersionError } from "@engine/multiplayer/wire/ProtocolError";

export const PING_INTERVAL_MS = 2000;
/** Long enough to sit out a module load, which can hold the page for many seconds. */
export const TIMEOUT_MS = 60000;
/** Longer without hearing anything than a few late pings explain. */
export const SILENT_MS = 6000;
/** This machine itself was busy, so it could not hear anything either. */
const STALL_MS = 2500;

export type MessageHandler = <K extends MessageKind>(kind: K, body: MessageBody<K>) => void;

/**
 * Typed messages over a Transport: numbers them, checks they arrive in order,
 * keeps the link alive and drops a peer that goes silent or sends bad data.
 */
export class Connection {
  onMessage?: MessageHandler;
  /** `isLost` when nobody chose to end it. */
  onClose?: (reason: string, isLost: boolean) => void;
  /** The other side runs another version, and the link is about to close. */
  onOtherVersion?: (isNewer: boolean) => void;
  /** Round trip of the latest ping. */
  latencyMs = 0;
  closed = false;

  #transport: Transport;
  #now: () => number;
  #nextOut = 0;
  #nextIn = 0;
  #lastHeard: number;
  #lastPing: number;
  #lastUpdate: number;
  /** Since when this machine has been listening without a break. */
  #listeningSince: number;

  constructor(transport: Transport, now: () => number = () => performance.now()){
    this.#transport = transport;
    this.#now = now;
    this.#lastHeard = this.#lastPing = this.#lastUpdate = this.#listeningSince = now();
    transport.onMessage = (data) => this.#receive(data);
    transport.onClose = (reason) => this.#closed(reason, true);
  }

  get bufferedBytes(): number {
    return this.#transport.bufferedBytes;
  }

  /** Nothing has come from the other player for a while, though this machine was listening. */
  get isSilent(): boolean {
    return !this.closed && this.#now() - Math.max(this.#lastHeard, this.#listeningSince) > SILENT_MS;
  }

  send<K extends MessageKind>(kind: K, body: MessageBody<K>): void {
    if(this.closed) return;
    this.#transport.send(sealEnvelope(kind, this.#nextOut++, encodeBody(kind, body)));
  }

  update(): void {
    if(this.closed) return;
    const now = this.#now();
    if(now - this.#lastUpdate > STALL_MS) this.#listeningSince = now;
    this.#lastUpdate = now;
    if(now - this.#lastHeard > TIMEOUT_MS){
      this.#end('No answer from the other player', true);
      return;
    }
    if(now - this.#lastPing >= PING_INTERVAL_MS){
      this.#lastPing = now;
      this.send(MessageKind.Ping, { stamp: now >>> 0 });
    }
  }

  /** Says goodbye, then closes. */
  close(reason: string): void {
    this.#end(reason, false);
  }

  #end(reason: string, isLost: boolean): void {
    if(this.closed) return;
    // Should this still arrive, a goodbye would keep them from coming back.
    if(!isLost) this.send(MessageKind.Bye, { reason });
    // Before the transport, whose own closing would count as losing the link.
    this.#transport.onClose = undefined;
    this.#transport.close(reason);
    this.#closed(reason, isLost);
  }

  #closed(reason: string, isLost: boolean): void {
    if(this.closed) return;
    this.closed = true;
    this.onClose?.(reason, isLost);
  }

  #receive(data: Uint8Array): void {
    if(this.closed) return;
    try{
      const { kind, sequence, body } = openEnvelope(data);
      if(sequence !== this.#nextIn){
        throw new ProtocolError(`Message ${sequence} arrived when ${this.#nextIn} was due`);
      }
      this.#nextIn++;
      this.#lastHeard = this.#now();
      const message = decodeBody(kind as MessageKind, body);
      switch(kind){
        case MessageKind.Ping:
          this.send(MessageKind.Pong, message as MessageBody<MessageKind.Pong>);
          return;
        case MessageKind.Pong:
          this.latencyMs = ((this.#now() >>> 0) - (message as MessageBody<MessageKind.Pong>).stamp) >>> 0;
          return;
        case MessageKind.Bye:
          // First, or the transport's own closing would be given as the reason.
          this.#closed((message as MessageBody<MessageKind.Bye>).reason, false);
          this.#transport.close();
          return;
      }
      this.onMessage?.(kind as MessageKind, message);
    }catch(e){
      if(!(e instanceof ProtocolError)) throw e;
      console.warn('Multiplayer: dropping the link,', e.message);
      if(e instanceof VersionError) this.onOtherVersion?.(e.isNewer);
      this.close(!(e instanceof VersionError) ? 'Unreadable message'
        : e.isNewer ? 'The other player has a newer version of the program. Update yours to play together'
        : 'The other player has an older version of the program. They have to update it to play together');
    }
  }
}
