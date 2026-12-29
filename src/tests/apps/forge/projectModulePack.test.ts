import { describe, expect, test } from '@jest/globals';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { buildProjectModuleErf, describeModulePackProblems } from '@apps/forge/helpers/exportProjectModule';

const bytes = (n = 4) => new Uint8Array(n).fill(1);

describe('project module packing', () => {
  test('a script whose compiled .ncs is packed is not reported as skipped', async () => {
    const files = ['module.ifo', 'scripts/k_cond.nss', 'ncs/scripts/k_cond.ncs', 'scripts/k_draft.nss'];
    const result = await buildProjectModuleErf({
      files,
      readFile: async () => bytes(),
      moduleTag: 'test',
    });
    expect(result.ok).toBe(true);
    expect(result.skippedNss).toEqual(['scripts/k_draft.nss']);
  });

  test('a script compiled for the build replaces an older copy elsewhere in the project', async () => {
    const result = await buildProjectModuleErf({
      files: ['module.ifo', 'forge_give.nss', 'forge_give.ncs'],
      readFile: async () => bytes(4),
      moduleTag: 'test',
      overrides: { 'ncs/forge_give.ncs': bytes(9) },
    });
    expect(result.resourceCount).toBe(2);
    expect((await result.erf!.getResourceBufferByResRef('forge_give', ResourceTypes.ncs)).length).toBe(9);
  });

  test('archives, movies and what the games read from their own folders stay out', async () => {
    const result = await buildProjectModuleErf({
      files: ['module.ifo', 'voice.wav', 'old.mod', 'dialog.tlk', 'x.rim', 'y.ERF', 'song.mp3', 'movie.bik', 'SAVEGAME.sav', 'sub/.git/x.utc', 'a/.forge/y.utc'],
      readFile: async () => bytes(),
      moduleTag: 'test',
    });
    expect(result.erf!.keyList.map((key) => key.resRef).sort()).toEqual(['module', 'voice']);
  });

  describe('files that would not go in as they are', () => {
    const pack = (contents: Record<string, Uint8Array>, overrides?: Record<string, Uint8Array>) => buildProjectModuleErf({
      files: Object.keys(contents),
      readFile: async (path) => contents[path],
      moduleTag: 'test',
      overrides,
    });

    test('two files with one name are both named, and counted once', async () => {
      const result = await pack({ 'a/door.utd': bytes(3), 'b/DOOR.utd': bytes(5) });
      expect(result.resourceCount).toBe(1);
      expect(result.erf!.resources.length).toBe(1);
      expect(result.problems).toEqual([{ kind: 'same-name', files: ['b/DOOR.utd', 'a/door.utd'], packedAs: 'door.utd' }]);
      expect((await result.erf!.getResourceBufferByResRef('door', ResourceTypes.utd)).length).toBe(5);
    });

    test('a second copy of the same file is no problem', async () => {
      expect((await pack({ 'a/door.utd': bytes(3), 'b/door.utd': bytes(3) })).problems).toEqual([]);
    });

    test('names over 16 letters, and what they then clash with', async () => {
      const result = await pack({ 'verylongname_door_01.utd': bytes(3), 'verylongname_door_02.utd': bytes(5) });
      expect(result.problems.map((problem) => problem.kind)).toEqual(['same-name', 'long-name', 'long-name']);
      expect(describeModulePackProblems(result.problems, 2)).toBe(
        '• verylongname_door_02.utd and verylongname_door_01.utd would all be verylongname_doo.utd. Only verylongname_door_02.utd is packed.\n'
        + '• verylongname_door_01.utd has more than 16 letters in its name. It is packed as verylongname_doo.utd.\n'
        + '…and 1 more.'
      );
    });

    test('what an editor holds is packed over a clashing file', async () => {
      const result = await pack({ 'verylongname_door_02.utd': bytes(5) }, { 'verylongname_door_01.utd': bytes(9) });
      expect(result.problems[0].files[0]).toBe('verylongname_door_01.utd');
      expect((await result.erf!.getResourceBufferByResRef('verylongname_doo', ResourceTypes.utd)).length).toBe(9);
    });

    test('empty files', async () => {
      const result = await pack({ 'door.utd': bytes(3), 'chest.utp': bytes(0) });
      expect(result.resourceCount).toBe(1);
      expect(result.problems).toEqual([{ kind: 'empty', files: ['chest.utp'] }]);
    });
  });
});
