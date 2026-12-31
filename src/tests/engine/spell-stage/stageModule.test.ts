import { describe, expect, test } from '@jest/globals';
import { makeStageModule, STAGE_ENEMIES, STAGE_FRIENDS, STAGE_NAME, STAGE_TARGET } from '@engine/spell-stage/makeStageModule';
import { OdysseyModelEngine } from '@core/enums/odyssey/OdysseyModelEngine';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { GFFObject } from '@core/resource/GFFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';

describe('the module of the spell stage', () => {
  test('has all a module needs, with everyone in the look asked for', async () => {
    const module = await makeStageModule({ target: 31, enemy: 32, friend: 33 }, OdysseyModelEngine.K1);
    const { ifo, are, git, lyt, vis, mdl, mdx, wok, pth, utc } = ResourceTypes;
    expect(module.hasResource('module', ifo)).toBe(true);
    for (const type of [are, git, lyt, vis, mdl, mdx, wok, pth]) expect(module.hasResource(STAGE_NAME, type)).toBe(true);
    for (const [tags, look] of [[[STAGE_TARGET], 31], [STAGE_ENEMIES, 32], [STAGE_FRIENDS, 33]] as const) {
      for (const tag of tags) {
        const blueprint = new GFFObject(await module.getResourceBufferByResRef(tag, utc));
        const valueOf = (label: string) => blueprint.RootNode.getFieldByLabel(label)?.getValue();
        expect([valueOf('Tag'), valueOf('Appearance_Type'), valueOf('Min1HP')]).toEqual([tag, look, 1]);
      }
    }
  });

  test('has a floor made for the game it is played in, not a text one', async () => {
    for (const game of [OdysseyModelEngine.K1, OdysseyModelEngine.K2]) {
      const module = await makeStageModule({ target: 31, enemy: 32, friend: 33 }, game);
      const read = (type: number) => module.getResourceBufferByResRef(STAGE_NAME, type);
      const mdl = await read(ResourceTypes.mdl);
      expect(new DataView(mdl.buffer, mdl.byteOffset).getUint32(0, true)).toBe(0);
      const floor = OdysseyModel.FromBuffers(mdl, await read(ResourceTypes.mdx));
      expect(floor.engine).toBe(game);
      expect(floor.nodes.has('floor')).toBe(true);
    }
  });

  test('has something to draw below 0 0 0, where the camera of the original games starts, looking down', async () => {
    const module = await makeStageModule({ target: 31, enemy: 32, friend: 33 }, OdysseyModelEngine.K1);
    const read = (type: number) => module.getResourceBufferByResRef(STAGE_NAME, type);
    const model = OdysseyModel.FromBuffers(await read(ResourceTypes.mdl), await read(ResourceTypes.mdx));
    const plate = model.nodes.get('underfloor') as OdysseyModelNodeMesh;
    expect(plate.flagRender).toBeTruthy();
    const heights = Array.from(plate.vertices).filter((_, i) => i % 3 === 2);
    expect(heights).toEqual([-1, -1, -1, -1]);
  });
});
