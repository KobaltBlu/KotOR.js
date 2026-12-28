import type { Connection } from "@engine/multiplayer/session/Connection";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import type { MessageBody } from "@engine/multiplayer/wire/messages";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

/** Small enough for every WebRTC implementation to carry in one message. */
export const CHUNK_BYTES = 16 * 1024 - 64;
/** Chunks wait while this much is still queued, so other messages are not stuck behind them. */
const MAX_BUFFERED_BYTES = 512 * 1024;
export const MAX_SNAPSHOT_BYTES = 256 * 1024 * 1024;

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  for(let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for(let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const SNAPSHOT = { start: MessageKind.SnapshotStart, chunk: MessageKind.SnapshotChunk, most: MAX_BUFFERED_BYTES } as const;
/** A save goes out while everyone plays on, so it takes less of the line. */
export const SAVE = { start: MessageKind.SaveStart, chunk: MessageKind.SaveChunk, most: 128 * 1024 } as const;

/** Sent on arrival, before the first snapshot. */
export const MODS = { start: MessageKind.ModsStart, chunk: MessageKind.ModsChunk, most: MAX_BUFFERED_BYTES } as const;
export const PICTURE = { start: MessageKind.PictureStart, chunk: MessageKind.PictureChunk, most: 128 * 1024 } as const;
type Kinds = typeof SNAPSHOT | typeof SAVE | typeof MODS | typeof PICTURE;

/** Sends one snapshot in chunks, a few each time `pump` runs. */
export class SnapshotSender {
  #offset = 0;
  #started = false;

  constructor(
    private connection: Connection, readonly transferId: number, private data: Uint8Array,
    private kinds: Kinds = SNAPSHOT,
  ){}

  get done(): boolean {
    return this.#started && this.#offset >= this.data.length;
  }

  pump(): void {
    if(!this.#started){
      this.#started = true;
      this.connection.send(this.kinds.start, {
        transferId: this.transferId, totalBytes: this.data.length, checksum: crc32(this.data),
      });
    }
    let budget = this.kinds.most - this.connection.bufferedBytes;
    while(!this.done && budget > 0){
      const data = this.data.subarray(this.#offset, this.#offset + CHUNK_BYTES);
      this.connection.send(this.kinds.chunk, { transferId: this.transferId, offset: this.#offset, data });
      this.#offset += data.length;
      budget -= data.length;
    }
  }
}

/** Puts a snapshot back together. A new start drops one still under way. */
export class SnapshotReceiver {
  #transferId = -1;
  #checksum = 0;
  #buffer = new Uint8Array(0);
  #received = 0;

  get progress(): number {
    return this.#buffer.length ? this.#received / this.#buffer.length : 0;
  }

  start(message: MessageBody<MessageKind.SnapshotStart>): void {
    if(!message.totalBytes || message.totalBytes > MAX_SNAPSHOT_BYTES){
      throw new ProtocolError(`Snapshot of ${message.totalBytes} bytes`);
    }
    this.#transferId = message.transferId;
    this.#checksum = message.checksum;
    this.#buffer = new Uint8Array(message.totalBytes);
    this.#received = 0;
  }

  /** The whole snapshot once its last chunk is in. */
  chunk(message: MessageBody<MessageKind.SnapshotChunk>): Uint8Array | undefined {
    if(message.transferId !== this.#transferId) return undefined;
    if(message.offset !== this.#received || message.offset + message.data.length > this.#buffer.length || !message.data.length){
      throw new ProtocolError('Snapshot chunk out of place');
    }
    this.#buffer.set(message.data, message.offset);
    this.#received += message.data.length;
    if(this.#received < this.#buffer.length) return undefined;
    const whole = this.#buffer;
    this.#transferId = -1;
    this.#buffer = new Uint8Array(0);
    if(crc32(whole) !== this.#checksum) throw new ProtocolError('Snapshot arrived damaged');
    return whole;
  }
}
