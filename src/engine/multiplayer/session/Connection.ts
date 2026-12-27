import type { Transport } from "@engine/multiplayer/transport/Transport";
import { openEnvelope, sealEnvelope } from "@engine/multiplayer/wire/envelope";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import { decodeBody, encodeBody } from "@engine/multiplayer/wire/messages";
import type { MessageBody } from "@engine/multiplayer/wire/messages";
import { ProtocolError, VersionError } from "@engine/multiplayer/wire/ProtocolError";

export const PING_INTERVAL_MS = 2000;
/** Long enough to sit out a module load, which can hold the page for many seconds. */
export const TIMEOUT_MS = 60000;

export type MessageHandler = <K extends MessageKind>(kind: K, body: MessageBody<K>) => void;

/**
 * Typed messages over a Transport: numbers them, checks they arrive in order,
 * keeps the link alive and drops a peer that goes silent or sends bad data.
 */
export class Connection {
  onMessage?: MessageHandler;
  onClose?: (reason: string) => void;
  /** Round trip of the latest ping. */
  latencyMs = 0;
  closed = false;

  #transport: Transport;
  #now: () => number;
  #nextOut = 0;
  #nextIn = 0;
  #lastHeard: number;
  #lastPing: number;

  constructor(transport: Transport, now: () => number = () => performance.now()){
    this.#transport = transport;
    this.#now = now;
    this.#lastHeard = this.#lastPing = now();
    transport.onMessage = (data) => this.#receive(data);
    transport.onClose = (reason) => this.#closed(reason);
  }

  get bufferedBytes(): number {
    return this.#transport.bufferedBytes;
  }

  send<K extends MessageKind>(kind: K, body: MessageBody<K>): void {
    if(this.closed) return;
    this.#transport.send(sealEnvelope(kind, this.#nextOut++, encodeBody(kind, body)));
  }

  update(): void {
    if(this.closed) return;
    const now = this.#now();
    if(now - this.#lastHeard > TIMEOUT_MS){
      this.close('No answer from the other player');
      return;
    }
    if(now - this.#lastPing >= PING_INTERVAL_MS){
      this.#lastPing = now;
      this.send(MessageKind.Ping, { stamp: now >>> 0 });
    }
  }

  /** Says goodbye, then closes. */
  close(reason: string): void {
    if(this.closed) return;
    this.send(MessageKind.Bye, { reason });
    this.#transport.close(reason);
    this.#closed(reason);
  }

  #closed(reason: string): void {
    if(this.closed) return;
    this.closed = true;
    this.onClose?.(reason);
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
          this.#closed((message as MessageBody<MessageKind.Bye>).reason);
          this.#transport.close();
          return;
      }
      this.onMessage?.(kind as MessageKind, message);
    }catch(e){
      if(!(e instanceof ProtocolError)) throw e;
      console.warn('Multiplayer: dropping the link,', e.message);
      this.close(e instanceof VersionError ? 'The other player has a different version of the program' : 'Unreadable message');
    }
  }
}
