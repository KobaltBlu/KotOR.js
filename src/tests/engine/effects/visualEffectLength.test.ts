/**
 * How long visual effect models stay, and what a camera shake does.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockShake = jest.fn();
const mockState: any = { CameraShakeManager: { shake: mockShake }, TwoDAManager: { datatables: new Map() } };
const mockClips: Record<string, Record<string, number>> = {};
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: { create: async (mdl: any) => mdl } }));
jest.mock('@engine/render/MotionBlurController', () => ({ MotionBlurController: {} }));
jest.mock('@engine/audio/AudioEmitter', () => ({ AudioEmitter: class {} }));
jest.mock('@engine/odyssey', () => ({}));
jest.mock('@engine/loaders', () => ({
  MDLLoader: {
    loader: {
      load: async (name: string) => {
        const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
        return Object.assign(new GpuOdysseyModel(), {
          name, played: [], update: jest.fn(), dispose: jest.fn(),
          playAnimation(clip: string) {
            if(!mockClips[name]?.[clip]) return undefined;
            this.played.push(clip);
            return { length: mockClips[name][clip] };
          },
          playAnimationOrDefault(clip: string) { return this.playAnimation(clip) ?? this.playAnimation('default'); },
          setLightPriority: jest.fn(),
        });
      },
    },
  },
}));

import { GameEffectDurationType as Duration } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';
import { CameraShakeManager } from '@engine/managers/CameraShakeManager';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { Quaternion, Vector3 } from '@math';

const ROW = {
  type_fd: 'F', imp_impact_node: '****', imp_root_s_node: '****', imp_root_m_node: '****', imp_headcon_node: '****',
  progfx_impact: '****', progfx_duration: '****', soundimpact: '***', shaketype: '****',
};
const settle = async () => { for(let i = 0; i < 10; i++) await Promise.resolve(); };
const start = async (row: any, duration = Duration.INSTANT, objectType = 0) => {
  const effect: any = new EffectVisualEffect();
  effect.visualEffect = { ...ROW, ...row };
  effect.setInt(0, 0);
  effect.setDurationType(duration);
  const object: any = {
    objectType, effects: [effect], model: { add: jest.fn() }, position: new Vector3(),
    getAppearance: () => ({ sizecategory: 3 }),
    removeEffect: jest.fn((e: any) => { object.effects = []; e.onRemove(); }),
  };
  effect.object = object;
  effect.onApply();
  await settle();
  return { effect, object, run: (seconds: number) => { for(let i = 0; i < seconds * 10; i++) effect.update(0.1); } };
};

beforeEach(() => {
  mockShake.mockReset();
  for(const key in mockClips) delete mockClips[key];
});

describe('visual effect models', () => {
  it('a one-shot stays for its whole animation and three seconds more', async () => {
    mockClips.v_mark = { impact: 15 };
    const { object, run } = await start({ imp_impact_node: 'v_mark' });
    run(17.5);
    expect(object.removeEffect).not.toHaveBeenCalled();
    run(1);
    expect(object.removeEffect).toHaveBeenCalled();
  });

  it('a one-shot without an impact animation lasts one second before it fades', async () => {
    const { object, run } = await start({ imp_impact_node: 'v_still' });
    run(3.8);
    expect(object.removeEffect).not.toHaveBeenCalled();
    run(0.6);
    expect(object.removeEffect).toHaveBeenCalled();
  });

  it('a lasting one with neither clip loops its default', async () => {
    mockClips.v_fieldmark = { default: 1 };
    const { effect, run } = await start({ type_fd: 'D', imp_impact_node: 'v_fieldmark' }, Duration.PERMANENT);
    run(5);
    expect(effect.impact_model.played).toEqual(['default']);
  });

  it('a lasting one plays its impact, then loops until the effect ends', async () => {
    mockClips.v_shield = { impact: 1, duration: 2 };
    const { effect, run } = await start({ type_fd: 'D', imp_impact_node: 'v_shield' }, Duration.PERMANENT);
    const model = effect.impact_model;
    run(20);
    expect(model.played).toEqual(['impact', 'duration']);
    expect(model.dispose).not.toHaveBeenCalled();
    effect.onRemove();
    expect(model.dispose).toHaveBeenCalled();
  });

  it('a resisted power shows its model for one second', async () => {
    mockClips.v_fresist_imp = { impact: 5 };
    const { effect, object, run } = await start({ progfx_impact: '1202' }, Duration.INSTANT, GameObjectType.Creature);
    expect(effect.progfx_model.name).toBe('v_fresist_imp');
    run(0.8);
    expect(object.removeEffect).not.toHaveBeenCalled();
    run(0.4);
    expect(object.removeEffect).toHaveBeenCalled();
  });

  it('a fizzle lasts as long as its animation', async () => {
    mockClips.v_fizzle_imp = { impact: 2 };
    const { object, run } = await start({ progfx_impact: '1201' }, Duration.INSTANT, GameObjectType.Creature);
    run(1.8);
    expect(object.removeEffect).not.toHaveBeenCalled();
    run(0.4);
    expect(object.removeEffect).toHaveBeenCalled();
  });

  it('asks for the shake in its row', async () => {
    await start({ shaketype: '2', shakedelay: '****', shakeduration: '1' });
    expect(mockShake).toHaveBeenCalledWith(0, 1);
  });
});

describe('two effects with the same lasting visual', () => {
  const shield = { type_fd: 'D', imp_impact_node: 'v_shield', shaketype: '2', shakedelay: '0', shakeduration: '1' };
  const addSecond = async (object: any, row: any = shield, id = 0) => {
    const second: any = new EffectVisualEffect();
    second.visualEffect = { ...ROW, ...row };
    second.setInt(0, id);
    second.setDurationType(Duration.PERMANENT);
    second.object = object;
    second.onApply();
    object.effects.push(second);
    await settle();
    return second;
  };
  beforeEach(() => { mockClips.v_shield = { impact: 1, duration: 2 }; });

  it('show it once, until the last of them ends', async () => {
    const { effect, object } = await start(shield, Duration.PERMANENT);
    const model = effect.impact_model;
    const second = await addSecond(object);
    expect(second.impact_model).toBeUndefined();
    expect(mockShake).toHaveBeenCalledTimes(1);

    object.effects = [second];
    effect.onRemove();
    expect(model.dispose).not.toHaveBeenCalled();
    for(let i = 0; i < 20; i++) second.update(0.1);
    expect(model.played).toEqual(['impact', 'duration']);
    object.effects = [];
    second.onRemove();
    expect(model.dispose).toHaveBeenCalledTimes(1);
  });

  it('lose nothing when the later one ends first', async () => {
    const { effect, object } = await start(shield, Duration.PERMANENT);
    const second = await addSecond(object);
    object.effects = [effect];
    second.onRemove();
    expect(effect.impact_model.dispose).not.toHaveBeenCalled();
    const third = await addSecond(object);
    expect(third.impact_model).toBeUndefined();
  });

  it('are drawn side by side when the visuals differ, or play only once', async () => {
    const { object } = await start(shield, Duration.PERMANENT);
    expect((await addSecond(object, shield, 7)).impact_model).toBeDefined();
    expect((await addSecond(object, { ...shield, type_fd: 'F' })).impact_model).toBeDefined();
  });
});

describe('camera shake', () => {
  const camera: any = { position: new Vector3(), quaternion: new Quaternion() };
  const angle = () => 2 * Math.acos(Math.min(1, Math.abs(camera.quaternion.w))) * 180 / Math.PI;
  beforeEach(() => {
    Object.assign(mockState, { Mode: EngineMode.INGAME, currentCamera: camera, camera_animated: {} });
    CameraShakeManager.shakeLeft = 0;
    camera.quaternion.set(0, 0, 0, 1);
  });

  it('turns the camera under a degree, puts it back each frame, and ends', () => {
    CameraShakeManager.shake(0, 1);
    let most = 0;
    for(let i = 0; i < 59; i++){
      CameraShakeManager.update(1 / 60, camera);
      most = Math.max(most, angle());
      CameraShakeManager.afterRender();
      expect(angle()).toBeCloseTo(0);
    }
    expect(most).toBeGreaterThan(0.1);
    expect(most).toBeLessThan(1);
    CameraShakeManager.update(0.1, camera);
    expect(CameraShakeManager.shakeLeft).toBe(0);
  });

  it('waits for its delay, and a shorter shake does not cut a longer one', () => {
    CameraShakeManager.shake(0.5, 2);
    CameraShakeManager.shake(0, 1);
    CameraShakeManager.update(0.4, camera);
    expect(CameraShakeManager.shakeLeft).toBe(2);
    CameraShakeManager.update(0.2, camera);
    expect(CameraShakeManager.shakeLeft).toBeCloseTo(1.9);
  });
});
