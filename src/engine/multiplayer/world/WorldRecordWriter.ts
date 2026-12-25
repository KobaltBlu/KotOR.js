import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";
import { ReplicaKind } from "@engine/multiplayer/world/ObjectState";
import type { ObjectState } from "@engine/multiplayer/world/ObjectState";
import { writeFields } from "@engine/multiplayer/world/objectStateDelta";

/** Sent as a number: never renumber one. */
enum RecordType {
  Update = 1,
  Create = 2,
  Remove = 3,
}

export interface WorldRecordHandlers {
  /** Read the fields from `reader`. */
  update(id: number, kind: ReplicaKind, reader: ByteReader): void;
  create(id: number, kind: ReplicaKind, template: Uint8Array): void;
  remove(id: number): void;
}

/** World updates are split so one never holds up the link, nor nears the message limit. */
const SPLIT_BYTES = 48 * 1024;

/** Gathers records and hands them out in batches small enough to send. */
export class WorldRecordWriter {
  #batches: Uint8Array[] = [];
  #writer = new ByteWriter();

  #record(type: RecordType, body: (writer: ByteWriter) => void): void {
    if(this.#writer.length > SPLIT_BYTES) this.#flush();
    this.#writer.u8(type).block(body);
  }

  #flush(): void {
    if(!this.#writer.length) return;
    this.#batches.push(this.#writer.finish());
    this.#writer = new ByteWriter();
  }

  update(id: number, state: ObjectState, mask: number): void {
    this.#record(RecordType.Update, (w) => {
      w.u32(id).u8(state.kind);
      writeFields(w, state, mask);
    });
  }

  create(id: number, kind: ReplicaKind, template: Uint8Array): void {
    this.#record(RecordType.Create, (w) => { w.u32(id).u8(kind).bytes(template); });
  }

  remove(id: number): void {
    this.#record(RecordType.Remove, (w) => { w.u32(id); });
  }

  finish(): Uint8Array[] {
    this.#flush();
    const batches = this.#batches;
    this.#batches = [];
    return batches;
  }
}

function readKind(reader: ByteReader): ReplicaKind {
  const kind = reader.u8();
  if(!ReplicaKind[kind]) throw new ProtocolError(`Unknown object kind ${kind}`);
  return kind;
}

export function readWorldRecords(records: Uint8Array, handlers: WorldRecordHandlers): void {
  const reader = new ByteReader(records);
  while(reader.remaining){
    const type = reader.u8();
    const record = reader.block();
    switch(type){
      case RecordType.Update:
        handlers.update(record.u32(), readKind(record), record);
        break;
      case RecordType.Create:
        handlers.create(record.u32(), readKind(record), record.bytes());
        break;
      case RecordType.Remove:
        handlers.remove(record.u32());
        break;
      // Anything else comes from a later build and was skipped with its block.
    }
  }
}
