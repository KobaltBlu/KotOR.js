/**
 * @jest-environment node
 *
 * The model checks read files with code of their own. These make sure that it
 * notices damage, and allows only what the games never read.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { compareBytes, readModelFile } from '../../../scripts/lib/modelFileFields';

const text = [
  'newmodel Room', 'setsupermodel Room NULL', 'beginmodelgeom Room', 'node dummy Room', '  parent NULL', 'endnode',
  'node trimesh Wall', '  parent Room', '  position 1 2 3', '  bitmap LM_Wall', '  verts 3', '    0 0 0', '    1 0 0', '    0 1 0', '  faces 1', '    0 1 2 1 0 1 2 0', 'endnode',
  'endmodelgeom Room', 'donemodel Room',
].join('\n');
const { mdl, mdx } = OdysseyModelBinaryWriter.write(parseOdysseyModelAscii(text), { preferSourceMdl: false });
const file = readModelFile(mdl, mdx);
const changed = (edit: (mdl: Uint8Array, mdx: Uint8Array) => void) => {
  const copies = [mdl.slice(), mdx.slice()] as const;
  edit(...copies);
  return compareBytes(mdl, mdx, ...copies, file);
};
const at = (word: string) => Buffer.from(mdl).indexOf(word, 200, 'latin1');

describe('the model file checks', () => {
  it('read the fields a file holds', () => {
    expect(file.fields.get('n:<wall>/position')).toBe('1 2 3');
    expect(file.fields.get('n:<wall>/parent')).toBe('<room>');
    expect(String(file.fields.get('n:<wall>/mesh.texture1'))).toBe('LM_Wall');
    expect(changed(() => {}).failures).toEqual([]);
  });

  it('notice a moved vertex, a respelled name and a missing child', () => {
    expect(changed((_, rows) => { rows[2] ^= 0x40; }).failures).not.toEqual([]);
    expect(changed((bytes) => { bytes[at('LM_Wall')] ^= 0x20; }).failures).not.toEqual([]);
    expect(changed((bytes) => { new DataView(bytes.buffer).setUint32(12 + new DataView(bytes.buffer).getUint32(12 + 40, true) + 0x30, 0, true); }).failures).not.toEqual([]);
  });

  it('allow other leftovers after the end of a name, and say so', () => {
    const { failures, harmless } = changed((bytes) => { bytes[at('LM_Wall') + 'LM_Wall'.length + 2] = 77; });
    expect(failures).toEqual([]);
    expect([...harmless]).toEqual(['leftovers']);
  });
});
