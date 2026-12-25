import { bool, bytes, i32, list, struct, text, u16, u32, u8 } from "@engine/multiplayer/wire/codec";
import type { Codec, CodecValue } from "@engine/multiplayer/wire/codec";
import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";

/** Things guests are told that are not objects in the area. Sent, so never reuse a number. */
export enum SharedEvent {
  Queue = 1,
  Gear = 2,
  Stock = 3,
  Container = 4,
  Journal = 5,
  Experience = 6,
  Dialog = 7,
  Bark = 8,
  Reputation = 9,
  /** Opens a menu, or brings the store in it up to date. */
  Screen = 10,
  /** A party member's level, skills, feats and powers. */
  Growth = 11,
}

/** `data` is empty when the guest already has this item as it is now. */
const item = struct({ id: u32, stack: u16, data: bytes });
const queueEntry = struct({ serial: u32, type: u8, target: u32, item: u32, talent: i32 });

export const SHARED_CODECS = {
  [SharedEvent.Queue]: struct({ creature: u32, fighting: bool, current: list(queueEntry, 1), entries: list(queueEntry, 16) }),
  [SharedEvent.Gear]: struct({ creature: u32, slots: list(struct({ slot: u32, item }), 32) }),
  [SharedEvent.Stock]: struct({ gold: u32, chemicals: u32, components: u32, items: list(item, 8192) }),
  [SharedEvent.Container]: struct({ object: u32, items: list(item, 1024) }),
  [SharedEvent.Journal]: struct({ entries: list(struct({ plot: text(256), state: i32, date: u32, time: u32 }), 1024) }),
  [SharedEvent.Experience]: struct({ creature: u32, experience: u32 }),
  [SharedEvent.Dialog]: struct({
    open: bool, conversation: u32, resref: text(32), owner: u32, listener: u32,
    /** The player who picks the replies. */
    chooser: u8,
    line: u32, entry: i32, waiting: bool, replies: list(u16, 256),
  }),
  [SharedEvent.Bark]: struct({ resref: text(32), entry: i32, screenX: i32, screenY: i32 }),
  [SharedEvent.Screen]: struct({
    screen: u8, open: bool, target: u32, markUp: i32, markDown: i32, noCreate: bool, noUpgrade: bool, recipes: text(32),
    stock: list(item, 1024),
  }),
  [SharedEvent.Growth]: struct({ creature: u32, data: bytes }),
  [SharedEvent.Reputation]: struct({ sides: list(struct({ id: u32, towards: list(u8, 256) }), 256) }),
} satisfies Record<SharedEvent, Codec<any>>;

export type SharedBody<K extends SharedEvent> = CodecValue<(typeof SHARED_CODECS)[K]>;
export type SharedItem = CodecValue<typeof item>;
export type SharedQueueEntry = CodecValue<typeof queueEntry>;

export function encodeShared<K extends SharedEvent>(kind: K, body: SharedBody<K>): Uint8Array {
  const writer = new ByteWriter();
  (SHARED_CODECS[kind] as Codec<SharedBody<K>>).write(writer, body);
  return writer.finish();
}

export function decodeShared<K extends SharedEvent>(kind: K, data: Uint8Array): SharedBody<K> {
  return (SHARED_CODECS[kind] as Codec<SharedBody<K>>).read(new ByteReader(data));
}
