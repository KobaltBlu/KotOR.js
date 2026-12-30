import type { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import type { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { f32, i32, text, u16, u32 } from "@engine/multiplayer/wire/codec";
import type { Codec } from "@engine/multiplayer/wire/codec";
import type { ObjectState } from "@engine/multiplayer/world/ObjectState";

type Field = Exclude<keyof ObjectState, 'kind'>;

/** One mask bit each, in this order: add new fields at the end. */
const FIELDS: { name: Field; codec: Codec<any>; tolerance?: number }[] = [
  { name: 'x', codec: f32, tolerance: 0.01 },
  { name: 'y', codec: f32, tolerance: 0.01 },
  { name: 'z', codec: f32, tolerance: 0.01 },
  { name: 'facing', codec: f32, tolerance: 0.02 },
  { name: 'hp', codec: i32 },
  { name: 'maxHp', codec: i32 },
  { name: 'fp', codec: i32 },
  { name: 'maxFp', codec: i32 },
  { name: 'flags', codec: u16 },
  { name: 'pose', codec: u16 },
  { name: 'clip', codec: text(64) },
  { name: 'clipSerial', codec: u16 },
  { name: 'clipSpeed', codec: f32, tolerance: 0.01 },
  { name: 'overlay', codec: text(64) },
  { name: 'overlaySerial', codec: u16 },
  { name: 'target', codec: u32 },
  { name: 'faction', codec: u32 },
  { name: 'appearance', codec: u16 },
];

/** Which fields differ enough to be worth sending. */
export function changedFields(from: ObjectState, to: ObjectState): number {
  let mask = 0;
  for(let i = 0; i < FIELDS.length; i++){
    const { name, tolerance } = FIELDS[i];
    const a = from[name];
    const b = to[name];
    const changed = tolerance ? Math.abs((a as number) - (b as number)) > tolerance : a !== b;
    if(changed) mask |= 1 << i;
  }
  return mask;
}

/** Copies only the sent fields, so small drifts add up until they cross the tolerance. */
export function copyFields(from: ObjectState, to: ObjectState, mask: number): void {
  for(let i = 0; i < FIELDS.length; i++){
    if(mask & (1 << i)) (to as unknown as Record<Field, unknown>)[FIELDS[i].name] = from[FIELDS[i].name];
  }
}

export function writeFields(writer: ByteWriter, state: ObjectState, mask: number): void {
  writer.u32(mask);
  for(let i = 0; i < FIELDS.length; i++){
    if(mask & (1 << i)) FIELDS[i].codec.write(writer, state[FIELDS[i].name]);
  }
}

/** Reads the sent fields into `state` and returns their mask. Fields from a later build are left unread. */
export function readFields(reader: ByteReader, state: ObjectState): number {
  const mask = reader.u32();
  for(let i = 0; i < FIELDS.length; i++){
    if(mask & (1 << i)) (state as unknown as Record<Field, unknown>)[FIELDS[i].name] = FIELDS[i].codec.read(reader);
  }
  return mask;
}

export function hasField(mask: number, name: Field): boolean {
  return !!(mask & (1 << FIELDS.findIndex((f) => f.name === name)));
}
