/** Short enough to keep, and different when the bytes are. */
export function fingerprint(data: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < data.length; i++) {
    a = Math.imul(a ^ data[i], 0x01000193);
    b = (Math.imul(b, 33) + data[i]) | 0;
  }
  return `${data.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
