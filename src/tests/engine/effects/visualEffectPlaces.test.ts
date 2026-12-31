/**
 * Where visual effect models sit, and the looping sounds of effects.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockEmitters: any[] = [];
jest.mock('@engine/runtime/GameState', () => ({ GameState: { TwoDAManager: { datatables: new Map() } } }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: { create: async (mdl: any) => mdl } }));
jest.mock('@engine/render/MotionBlurController', () => ({ MotionBlurController: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: () => ({}) } }));
jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class {
    isDestroyed = false;
    load = jest.fn(async () => undefined);
    setPosition = jest.fn();
    setPriorityGroupId = jest.fn();
    constructor() { mockEmitters.push(this); }
    destroy() { this.isDestroyed = true; }
  },
}));
jest.mock('@engine/odyssey', () => ({}));
const mockModel = (name: string, nodes: string[] = []): any => {
  const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
  const model = Object.assign(new GpuOdysseyModel(), {
    name: 'a tag', names: [name], dispose: jest.fn(), update: jest.fn(), mounted: [] as [string, string][],
    hasNode: (node: string) => nodes.includes(node.toLowerCase()),
    playAnimation: () => ({ length: 1 }), playAnimationOrDefault: () => ({ length: 1 }), setLightPriority: jest.fn(),
    mount(node: string, child: any, owner: any) { (owner ?? this).mounted.push([child.names[0], node]); },
  });
  return Object.defineProperty(model, 'faceModel', { get: () => model.head ?? model });
};
jest.mock('@engine/loaders', () => ({ MDLLoader: { loader: { load: async (name: string) => mockModel(name) } } }));

import { GameEffectDurationType as Duration } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectBeam } from '@engine/effects/EffectBeam';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';

const ROW = {
  type_fd: 'D', imp_impact_node: '****', imp_root_s_node: '****', imp_root_m_node: '****', imp_root_l_node: '****',
  imp_root_h_node: '****', imp_headcon_node: '****', progfx_impact: '****', progfx_duration: '****',
  soundimpact: '***', soundduration: '****', shaketype: '****', orientationoff: '****',
};
const apply = async (row: any, objectType: number, model: any, sizecategory = 3) => {
  const effect: any = new EffectVisualEffect();
  effect.visualEffect = { ...ROW, ...row };
  effect.setDurationType(Duration.PERMANENT);
  effect.object = { objectType, model, effects: [effect], position: { x: 1, y: 2, z: 3 }, getAppearance: () => ({ sizecategory }) };
  effect.onApply();
  for(let i = 0; i < 10; i++) await Promise.resolve();
  return effect;
};
const ALL = { imp_impact_node: 'v_imp', imp_root_m_node: 'v_root', imp_headcon_node: 'v_head' };

beforeEach(() => { mockEmitters.length = 0; });

describe('where the models sit', () => {
  it('a model at the feet leaves no room for a look over the body', async () => {
    const shell = async (row: any) => {
      const effect = await apply({ progfx_duration: '1420', ...row }, GameObjectType.Creature, mockModel('p_bast', ['impact']));
      return effect.object.forceShieldTexture;
    };
    expect(await shell({})).toMatch(/^fx_tex_/);
    expect(await shell({ imp_impact_node: 'v_imp' })).toMatch(/^fx_tex_/);
    expect(await shell({ imp_root_m_node: 'v_root' })).toBeUndefined();
  });

  it('a creature wears a head effect on its face', async () => {
    const body = mockModel('n_body', ['impact', 'talkdummy', 'headconjure']);
    await apply(ALL, GameObjectType.Creature, body);
    expect(body.mounted.sort()).toEqual([['v_head', 'talkdummy'], ['v_imp', 'impact'], ['v_root', '']]);
  });

  it('a creature with a head of its own wears it there, and only there', async () => {
    const body = mockModel('n_body', ['impact']);
    body.head = mockModel('n_head', ['impact', 'talkdummy']);
    await apply(ALL, GameObjectType.Creature, body);
    expect(body.mounted.sort()).toEqual([['v_imp', 'impact'], ['v_root', '']]);
    expect(body.head.mounted).toEqual([['v_head', 'talkdummy']]);

    const bare = mockModel('n_body', ['impact', 'talkdummy']);
    bare.head = mockModel('n_head');
    await apply(ALL, GameObjectType.Creature, bare);
    expect([...bare.mounted, ...bare.head.mounted].map(([name]) => name)).not.toContain('v_head');
  });

  it('a placeable uses the nodes named after its model', async () => {
    const box = mockModel('plc_box', ['box_ground', 'box_impact', 'box_head_hit']);
    await apply(ALL, GameObjectType.Placeable, box);
    expect(box.mounted.sort()).toEqual([['v_head', 'box_head_hit'], ['v_imp', 'box_impact'], ['v_root', 'box_ground']]);
  });

  it('a door uses its own shorter endings', async () => {
    const door = mockModel('dor_nar', ['nargrnd', 'narimpc', 'narhhit']);
    await apply(ALL, GameObjectType.Door, door);
    expect(door.mounted.sort()).toEqual([['v_head', 'narhhit'], ['v_imp', 'narimpc'], ['v_root', 'nargrnd']]);
  });

  it('nothing is shown on a missing node', async () => {
    const box = mockModel('plc_box');
    const effect = await apply(ALL, GameObjectType.Placeable, box);
    expect(box.mounted).toEqual([]);
    expect([effect.impact_model, effect.impact_root_model, effect.impact_head_model]).toEqual([undefined, undefined, undefined]);
  });

  it.each([[1, 'm'], [2, 'm'], [4, 'm'], [5, 'm']])('a size %i creature falls back to the medium root model', async (size) => {
    const body = mockModel('c_big');
    await apply({ imp_root_m_node: 'm' }, GameObjectType.Creature, body, size);
    expect(body.mounted).toEqual([['m', '']]);
  });

  it('a huge creature takes the large root model before the medium one', async () => {
    const body = mockModel('c_big');
    await apply({ imp_root_m_node: 'm', imp_root_l_node: 'l' }, GameObjectType.Creature, body, 5);
    expect(body.mounted).toEqual([['l', '']]);
  });

  it.each([['1700', 'medalhook', 'v_medal_dur'], ['1701', 'revmask1hook', 'v_revmask1_dur'], ['1702', 'revmask2hook', 'v_revmask2_dur'], ['1703', 'maskhook', 'v_mthmst']])(
    'visual %s hangs on %s until it is taken off', async (progfx_duration, hook, name) => {
      const body = mockModel('n_body', [hook]);
      const effect = await apply({ progfx_duration }, GameObjectType.Creature, body);
      for(let i = 0; i < 100; i++) effect.update(0.1);
      expect(body.mounted).toEqual([[name, hook]]);
      const worn = effect.progfx_model;
      expect(worn.dispose).not.toHaveBeenCalled();
      effect.onRemove();
      expect(worn.dispose).toHaveBeenCalled();
    });
});

describe('looping sounds', () => {
  it('a lasting effect hums at its target until it ends, and again after an area change', async () => {
    const effect = await apply({ soundduration: 'v_hum' }, GameObjectType.Creature, mockModel('n_body'));
    effect.update(0.1);
    expect(mockEmitters).toHaveLength(1);
    expect(mockEmitters[0]).toMatchObject({ sounds: ['v_hum'], isLooping: true });
    effect.object.position.x = 9;
    effect.update(0.1);
    expect(mockEmitters[0].setPosition).toHaveBeenLastCalledWith(9, 2, 3);
    mockEmitters[0].destroy();
    effect.update(0.1);
    expect(mockEmitters).toHaveLength(2);
    effect.onRemove();
    expect(mockEmitters[1].isDestroyed).toBe(true);
  });

  it('a beam plays its impact once and its loop until it ends', () => {
    const beam: any = new EffectBeam();
    beam.visualEffect = { ...ROW, soundimpact: 'v_hit', soundduration: 'v_ray' };
    beam.setDurationType(Duration.PERMANENT);
    const playSoundFireAndForget = jest.fn();
    beam.object = { position: { x: 0, y: 0, z: 0 }, audioEmitter: { playSoundFireAndForget } };
    beam.onApply();
    beam.update(0.1);
    expect(playSoundFireAndForget).toHaveBeenCalledWith('v_hit');
    expect(mockEmitters[0].sounds).toEqual(['v_ray']);
    beam.onRemove();
    expect(mockEmitters[0].isDestroyed).toBe(true);
  });
});
