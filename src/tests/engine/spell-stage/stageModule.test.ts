import { describe, expect, test } from '@jest/globals';
import { makeStageModule, STAGE_NAME, STAGE_TARGET } from '@engine/spell-stage/makeStageModule';
import { GFFObject } from '@core/resource/GFFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';

describe('the module of the spell stage', () => {
  test('has all a module needs, with the target in the look asked for', async () => {
    const module = await makeStageModule(31);
    const { ifo, are, git, lyt, vis, mdl, wok, pth, utc } = ResourceTypes;
    expect(module.hasResource('module', ifo)).toBe(true);
    for (const type of [are, git, lyt, vis, mdl, wok, pth]) expect(module.hasResource(STAGE_NAME, type)).toBe(true);
    const blueprint = new GFFObject(await module.getResourceBufferByResRef(STAGE_TARGET, utc));
    expect(blueprint.RootNode.getFieldByLabel('Appearance_Type')?.getValue()).toBe(31);
    expect(blueprint.RootNode.getFieldByLabel('Min1HP')?.getValue()).toBe(1);
  });
});
