/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { archiveFiles, archiveNameFor, buildArchive, editArchive } from '@apps/forge/helpers/archiveEdit';
import { openArchive } from '@apps/forge/helpers/browsableArchive';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { RIMObject } from '@core/resource/RIMObject';

const bytes = (...n: number[]) => new Uint8Array(n);
const nss = ResourceTypes.nss;
const mod = (files: Record<string, Uint8Array>, type = nss) => {
  const erf = new ERFObject();
  erf.header.fileType = 'MOD ';
  Object.entries(files).forEach(([name, data]) => erf.addResource(name, type, data));
  return erf.getExportBuffer();
};

describe('archiveNameFor', () => {
  test('takes names the game can read', () => {
    expect(archiveNameFor('K_Script.NSS')).toEqual({ resRef: 'k_script', resType: nss });
    for (const bad of ['readme', 'a.docx', 'seventeen_letters.nss', 'a b.nss', '.nss', 'x.getKeyByValue']) {
      expect(archiveNameFor(bad)).toHaveProperty('problem');
    }
  });
});

describe('editArchive', () => {
  test('changes one file of a MOD and leaves the others and the header alone', async () => {
    const source = mod({ a: bytes(1), b: bytes(2, 2), empty: bytes() });
    new DataView(source.buffer, source.byteOffset).setUint32(40, 4242, true);
    const archive = await openArchive(source);
    const next = await openArchive(await editArchive([{ archive }], (files) => files
      .filter((file) => file.resRef !== 'a')
      .concat({ resRef: 'new', resType: nss, data: bytes(9) })));
    expect(await archiveFiles(next)).toEqual([
      { resRef: 'b', resType: nss, data: bytes(2, 2) },
      { resRef: 'empty', resType: nss, data: bytes() },
      { resRef: 'new', resType: nss, data: bytes(9) },
    ]);
    expect(next.header.fileType).toBe('MOD ');
    expect((next as ERFObject).header.DescriptionStrRef).toBe(4242);
  });

  test('keeps a RIM a RIM', async () => {
    const archive = await openArchive(RIMObject.buildFromResourceEntries([{ resRef: 'a', resType: nss, data: bytes(1) }]));
    const next = await openArchive(await editArchive([{ archive }], (files) => files.map((file) => ({ ...file, resRef: 'z' }))));
    expect(next).toBeInstanceOf(RIMObject);
    expect(await archiveFiles(next)).toEqual([{ resRef: 'z', resType: nss, data: bytes(1) }]);
  });

  test('stores an archive inside another again after a change in it', async () => {
    const outer = await openArchive(mod({ room: mod({ a: bytes(1) }), hall: mod({ b: bytes(2) }) }, ResourceTypes.sav));
    const inner = await openArchive(await outer.getResourceBufferByResRef('room', ResourceTypes.sav));
    const next = await openArchive(await editArchive(
      [{ archive: outer }, { archive: inner, entry: { resRef: 'room', resType: ResourceTypes.sav } }],
      (files) => files.map((file) => ({ ...file, data: bytes(7) })),
    ));
    const read = async (name: string) => archiveFiles(await openArchive(await next.getResourceBufferByResRef(name, ResourceTypes.sav)));
    expect(await read('room')).toEqual([{ resRef: 'a', resType: nss, data: bytes(7) }]);
    expect(await read('hall')).toEqual([{ resRef: 'b', resType: nss, data: bytes(2) }]);
  });

  test('an archive built from its own files holds the same files', async () => {
    const archive = await openArchive(mod({ a: bytes(1), b: bytes(2) }));
    const files = await archiveFiles(archive);
    expect(await archiveFiles(await openArchive(buildArchive(archive, files)))).toEqual(files);
  });
});
