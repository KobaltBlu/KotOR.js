/**
 * How many bytes of a compiled model's .mdx are missing. The .mdl says how
 * large it should be (at byte 8); without it the meshes have no points, and
 * saving would write them out that way.
 */
export function missingMdxBytes(mdl: Uint8Array, mdx?: Uint8Array): number {
  if (mdl.length < 12) return 0;
  const expected = new DataView(mdl.buffer, mdl.byteOffset, mdl.byteLength).getUint32(8, true);
  return Math.max(0, expected - (mdx?.length ?? 0));
}
