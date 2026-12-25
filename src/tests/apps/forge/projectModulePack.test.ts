import { describe, expect, test } from '@jest/globals';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { buildProjectModuleErf } from '@apps/forge/helpers/exportProjectModule';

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
});
