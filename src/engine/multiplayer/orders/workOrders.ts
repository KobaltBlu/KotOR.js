import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { i32, list, struct, u32, u8 } from "@engine/multiplayer/wire/codec";
import type { Codec, CodecValue } from "@engine/multiplayer/wire/codec";

/** The longer orders, carried in Order.data. */

const ids = list(u32, 64);

/** The choices made for one new level; the host works out everything that follows from them. */
export const LEVEL_CHOICES = struct({ ability: i32, skills: list(u8, 32), feats: ids, powers: ids });
export type LevelChoices = CodecValue<typeof LEVEL_CHOICES>;

/** What each changed upgrade slot should hold: an upgrade table row, or -1 for nothing. */
export const UPGRADE_CHOICES = list(struct({ slot: u8, row: i32 }), 8);
export type UpgradeChoices = CodecValue<typeof UPGRADE_CHOICES>;

export function packWork<T>(codec: Codec<T>, value: T): Uint8Array {
  const writer = new ByteWriter();
  codec.write(writer, value);
  return writer.finish();
}

export function unpackWork<T>(codec: Codec<T>, data: Uint8Array): T {
  return codec.read(new ByteReader(data));
}
