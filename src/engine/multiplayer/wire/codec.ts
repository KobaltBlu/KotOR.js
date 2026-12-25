import type { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import type { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

/** Writes and reads one kind of value. A message's layout is a codec built from these. */
export interface Codec<T> {
  write(writer: ByteWriter, value: T): void;
  read(reader: ByteReader): T;
}

export type CodecValue<C> = C extends Codec<infer T> ? T : never;

export const u8: Codec<number> = { write: (w, v) => { w.u8(v); }, read: (r) => r.u8() };
export const u16: Codec<number> = { write: (w, v) => { w.u16(v); }, read: (r) => r.u16() };
export const u32: Codec<number> = { write: (w, v) => { w.u32(v); }, read: (r) => r.u32() };
export const i32: Codec<number> = { write: (w, v) => { w.i32(v); }, read: (r) => r.i32() };
export const f32: Codec<number> = { write: (w, v) => { w.f32(v); }, read: (r) => r.f32() };
export const bool: Codec<boolean> = { write: (w, v) => { w.bool(v); }, read: (r) => r.bool() };
export const bytes: Codec<Uint8Array> = { write: (w, v) => { w.bytes(v); }, read: (r) => r.bytes() };

export function text(maxBytes = 4096): Codec<string> {
  return { write: (w, v) => { w.string(v); }, read: (r) => r.string(maxBytes) };
}

export function list<T>(item: Codec<T>, maxItems = 1024): Codec<T[]> {
  return {
    write(w, values){
      if(values.length > maxItems) throw new ProtocolError(`List of ${values.length} is over the limit of ${maxItems}`);
      w.u16(values.length);
      for(const value of values) item.write(w, value);
    },
    read(r){
      const count = r.u16();
      if(count > maxItems) throw new ProtocolError(`List of ${count} is over the limit of ${maxItems}`);
      const values: T[] = [];
      for(let i = 0; i < count; i++) values.push(item.read(r));
      return values;
    },
  };
}

type Shape = Record<string, Codec<any>>;
type ShapeValue<S extends Shape> = { [K in keyof S]: CodecValue<S[K]> };

/**
 * Fields in the order given. The whole struct is length-prefixed, so a field
 * added at the end in a later build is skipped by an earlier one.
 */
export function struct<S extends Shape>(shape: S): Codec<ShapeValue<S>> {
  const fields = Object.entries(shape);
  return {
    write(w, value){
      w.block((body) => {
        for(const [name, codec] of fields) codec.write(body, value[name]);
      });
    },
    read(r){
      const body = r.block();
      const value: Record<string, unknown> = {};
      for(const [name, codec] of fields) value[name] = codec.read(body);
      return value as ShapeValue<S>;
    },
  };
}
