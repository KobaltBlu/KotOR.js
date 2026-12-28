import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import type { GFFStruct } from "@core/resource/GFFStruct";

/** Where the original game keeps the tutorial messages that were shown, one bit each. */
export const PARTY_TIPS_FIELD = 'PT_TUT_WND_SHOWN';
/** The same for one hero's player, in the multiplayer file. */
export const TIPS_FIELD = 'Tips';

export function readTips(struct: GFFStruct, label: string): Set<number> {
  const seen = new Set<number>();
  const bytes = struct.hasField(label) ? struct.getFieldByLabel(label).getVoid() : undefined;
  bytes?.forEach((byte, i) => {
    for(let bit = 0; bit < 8; bit++) if((byte >> bit) & 1) seen.add(i * 8 + bit);
  });
  return seen;
}

/** `length` is the least number of bytes to write. */
export function writeTips(struct: GFFStruct, label: string, seen: ReadonlySet<number>, length = 0): void {
  const bytes = new Uint8Array(Math.max(length, ...[...seen].map((id) => (id >> 3) + 1)));
  for(const id of seen) bytes[id >> 3] |= 1 << (id & 7);
  if(struct.hasField(label)) struct.removeFieldByLabel(label);
  struct.addField(new GFFField(GFFDataType.VOID, label)).setData(bytes);
}
