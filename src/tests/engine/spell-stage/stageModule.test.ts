import { describe, expect, test } from '@jest/globals';
import { makeStageModule, STAGE_ENEMIES, STAGE_FRIENDS, STAGE_NAME, STAGE_TARGET } from '@engine/spell-stage/makeStageModule';
import { GFFObject } from '@core/resource/GFFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';

describe('the module of the spell stage', () => {
  test('has all a module needs, with everyone in the look asked for', async () => {
    const module = await makeStageModule({ target: 31, enemy: 32, friend: 33 });
    const { ifo, are, git, lyt, vis, mdl, wok, pth, utc } = ResourceTypes;
    expect(module.hasResource('module', ifo)).toBe(true);
    for (const type of [are, git, lyt, vis, mdl, wok, pth]) expect(module.hasResource(STAGE_NAME, type)).toBe(true);
    for (const [tags, look] of [[[STAGE_TARGET], 31], [STAGE_ENEMIES, 32], [STAGE_FRIENDS, 33]] as const) {
      for (const tag of tags) {
        const blueprint = new GFFObject(await module.getResourceBufferByResRef(tag, utc));
        const valueOf = (label: string) => blueprint.RootNode.getFieldByLabel(label)?.getValue();
        expect([valueOf('Tag'), valueOf('Appearance_Type'), valueOf('Min1HP')]).toEqual([tag, look, 1]);
      }
    }
  });
});
