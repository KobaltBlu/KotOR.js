/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';

function sample(): Uint8Array {
  const gff = new GFFObject();
  gff.FileType = 'GIT ';
  const list = new GFFField(GFFDataType.LIST, 'List');
  for (let i = 0; i < 3; i++) {
    const struct = new GFFStruct(i);
    struct.addField(new GFFField(GFFDataType.BYTE, 'A', i));
    struct.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag', `tag${i}`));
    list.addChildStruct(struct);
  }
  gff.RootNode.addField(list);
  gff.RootNode.addField(new GFFField(GFFDataType.BYTE, 'B', 1));
  return gff.getExportBuffer();
}

const u32 = (buffer: Uint8Array, at: number) => new DataView(buffer.buffer, buffer.byteOffset).getUint32(at, true);
const set32 = (buffer: Uint8Array, at: number, value: number) =>
  new DataView(buffer.buffer, buffer.byteOffset).setUint32(at, value, true);

function expectDamaged(buffer: Uint8Array): void {
  const gff = new GFFObject(buffer);
  expect(gff.error).toBeInstanceOf(Error);
  expect(gff.RootNode.fields).toHaveLength(0);
}

describe('damaged GFF files', () => {
  beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => undefined); });

  it('reads a good file without an error', () => {
    const gff = new GFFObject(sample());
    expect(gff.error).toBeUndefined();
    expect(gff.RootNode.getFieldByLabel('List')?.getChildStructs()).toHaveLength(3);
    expect(new GFFObject(new Uint8Array(0)).error).toBeUndefined();
  });

  it('stops at junk instead of reading billions of entries', () => {
    expectDamaged(new Uint8Array(400).fill(65));
    expect(new GFFObject(new Uint8Array(8).fill(65)).error).toBeInstanceOf(Error);
  });

  it.each([['structs', 12], ['fields', 20], ['labels', 28]])('notices too many %s', (_what, at) => {
    const buffer = sample();
    set32(buffer, at as number, 0xFFFFFFFF);
    expectDamaged(buffer);
  });

  it('notices a list longer than the file', () => {
    const buffer = sample();
    set32(buffer, u32(buffer, 48), 0x7FFFFFFF);
    // What can be read stays readable, as in the games, but an editor is told.
    const gff = new GFFObject(buffer);
    expect(gff.error).toBeInstanceOf(Error);
    expect(gff.RootNode.getFieldByLabel('List')?.getChildStructs()).toHaveLength(3);
  });

  it('leaves out a field whose value runs past its block, and says so', () => {
    const buffer = sample();
    set32(buffer, 36, 0);
    const gff = new GFFObject(buffer);
    expect(gff.error).toBeInstanceOf(Error);
    expect(gff.RootNode.getFieldByLabel('B')?.getValue()).toBe(1);
    expect(gff.RootNode.getFieldByLabel('List')?.getChildStructs()[0].hasField('Tag')).toBe(false);
  });

  it('notices a list whose struct holds the list itself', () => {
    const buffer = sample();
    const list = u32(buffer, 48);
    for (let i = 1; i <= 3; i++) set32(buffer, list + i * 4, 0);
    expectDamaged(buffer);
  });

  it('notices a file cut short', () => {
    const buffer = sample();
    expectDamaged(buffer.slice(0, buffer.length - 8));
  });
});
