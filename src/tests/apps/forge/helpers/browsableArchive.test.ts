/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { archiveEntries, openArchive } from '@apps/forge/helpers/browsableArchive';
import { ERFObject } from '@core/resource/ERFObject';
import { RIMObject } from '@core/resource/RIMObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';

const data = new Uint8Array([1, 2, 3, 4]);
const rim = RIMObject.buildFromResourceEntries([{ resRef: 'foo', resType: ResourceTypes.nss, data }]);

describe('openArchive', () => {
  test('opens a RIM, lists it and leaves its bytes as they were', async () => {
    const archive = await openArchive(rim);
    expect(archive).toBeInstanceOf(RIMObject);
    expect(archiveEntries(archive)).toMatchObject([{ resRef: 'foo', resType: ResourceTypes.nss }]);
    expect(await archive.getResourceBufferByResRef('foo', ResourceTypes.nss)).toEqual(data);
    expect(archive.buffer).toEqual(rim);
  });

  test('opens an ERF and lists it', async () => {
    const source = new ERFObject();
    source.addResource('foo', ResourceTypes.nss, data);
    const archive = await openArchive(source.getExportBuffer());
    expect(archive).toBeInstanceOf(ERFObject);
    expect(archiveEntries(archive)).toMatchObject([{ resRef: 'foo', resType: ResourceTypes.nss }]);
    expect(await archive.getResourceBufferByResRef('foo', ResourceTypes.nss)).toEqual(data);
  });

  test('refuses what is not an archive, or not a whole one', async () => {
    await expect(openArchive(new Uint8Array(0))).rejects.toThrow('not an archive');
    await expect(openArchive(new TextEncoder().encode('GFF V3.2 and more'))).rejects.toThrow('not an archive');
    await expect(openArchive(rim.slice(0, 170))).rejects.toThrow('runs past the end');
  });
});
