/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { RIMObject } from '@core/resource/RIMObject';

describe('RIMObject', () => {
  it('builds an empty RIM as a 160-byte header', () => {
    const buf = RIMObject.buildFromResourceEntries([]);
    expect(buf.length).toBe(160);
  });

  it('round-trips resource metadata from buildFromResourceEntries', async () => {
    const payload = new Uint8Array([1, 2, 3, 4]);
    const buf = RIMObject.buildFromResourceEntries([
      { resRef: 'foo', resType: ResourceTypes.nss, data: payload },
    ]);

    const rim = new RIMObject(buf);
    await rim.load();

    expect(rim.header.fileType).toBe('RIM ');
    expect(rim.header.fileVersion).toBe('V1.0');
    expect(rim.header.resourceCount).toBe(1);
    const info = rim.getResourceInfo('foo', ResourceTypes.nss);
    expect(info).toBeTruthy();
    expect(info?.size).toBe(4);
    expect(rim.hasResource('foo', ResourceTypes.nss)).toBe(true);
    expect(await rim.getResourceBufferByResRef('foo', ResourceTypes.nss)).toEqual(payload);
  });

  it('reads every byte of each resource of an archive in memory', async () => {
    const first = new Uint8Array([1, 2, 3, 4]);
    const second = new Uint8Array([5, 6, 7]);
    const rim = new RIMObject(RIMObject.buildFromResourceEntries([
      { resRef: 'foo', resType: ResourceTypes.nss, data: first },
      { resRef: 'bar', resType: ResourceTypes.nss, data: second },
    ]));
    await rim.load();

    expect(Array.from(await rim.getResourceBufferByResRef('foo', ResourceTypes.nss))).toEqual([1, 2, 3, 4]);
    expect(Array.from(await rim.getResourceBufferByResRef('bar', ResourceTypes.nss))).toEqual([5, 6, 7]);
  });

  it('writes every byte when a resource of an archive in memory is exported', async () => {
    const written = jest.spyOn(GameFileSystem, 'writeFile').mockResolvedValue(true as any);
    const rim = new RIMObject(RIMObject.buildFromResourceEntries([
      { resRef: 'foo', resType: ResourceTypes.nss, data: new Uint8Array([1, 2, 3, 4]) },
    ]));
    await rim.load();

    const out = await rim.exportRawResource('out', 'foo', ResourceTypes.nss);
    expect(Array.from(out)).toEqual([1, 2, 3, 4]);
    expect(Array.from(written.mock.calls[0][1] as Uint8Array)).toEqual([1, 2, 3, 4]);
    written.mockRestore();
  });
});
