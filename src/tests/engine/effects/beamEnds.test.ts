/**
 * The burst at the end of a ray belongs on the target, and a beam that is over
 * before its model loads is never shown.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { EffectBeam } from '@engine/effects/EffectBeam';
import { MDLLoader } from '@engine/loaders';
import { GameModels } from '@engine/render/gpu/GameModels';
import { GpuOdysseyModel, GpuOdysseyNode } from '@engine/render/gpu/GpuOdysseyModel';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const node = (name: string, extra: object = {}) => Object.assign(new GpuOdysseyNode({ name, position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } } as any), { name }, extra);

const body = () => {
  const model = GpuOdysseyModel.empty();
  for (const name of ['handconjure', 'impact']) {
    const hook = node(name);
    model.nodes.set(name, hook);
    model.add(hook);
  }
  return model;
};

/** A ray whose far end carries one model that may move to the target and one that may not. */
const ray = () => {
  const model: any = GpuOdysseyModel.empty();
  const add = (movable: boolean) => {
    const burst = GpuOdysseyModel.empty();
    model.add(burst);
    model.attachments.push(burst);
    model.references.push(burst);
    if (movable) model.movableReferences.add(burst);
    burst.mountedOn = model;
    return burst;
  };
  return { model: model as GpuOdysseyModel, burst: add(true), fixed: add(false) };
};

const who = (model: unknown): any => ({ objectType: GameObjectType.GameObject | GameObjectType.Creature, model, position: { x: 0, y: 0, z: 0 } });

const beam = (model: GpuOdysseyModel, target = who(body())) => {
  const effect: any = new EffectBeam();
  effect.model = model;
  effect.object = target;
  effect.setObject(0, who(body()));
  effect.attachBeam();
  return { effect, target };
};

afterEach(() => jest.restoreAllMocks());

describe('the burst at the end of a ray', () => {
  it('goes to the target, and only if its model lets it move', () => {
    const { model, burst, fixed } = ray();
    const { target } = beam(model);
    expect(burst.parent).toBe(target.model.findNode('impact'));
    expect(target.model.attachments).toContain(burst);
    expect(model.attachments).toEqual([fixed]);
    expect(fixed.parent).toBe(model);
  });

  it('goes to the root of a target without the node', () => {
    const { model, burst } = ray();
    const target = who(GpuOdysseyModel.empty());
    beam(model, target);
    expect(burst.parent).toBe(target.model);
    expect(target.model.attachments).toEqual([burst]);
  });

  it('leaves with the beam', () => {
    const { model, burst } = ray();
    const { effect, target } = beam(model);
    effect.onRemove();
    expect(burst.parent).toBeNull();
    expect(target.model.attachments).toEqual([]);
  });

  it('follows the target to a new body', () => {
    const { model, burst } = ray();
    const { target } = beam(model);
    burst.unmount();
    burst.removeFromParent();
    target.model = body();
    expect(burst.userData.remount()).toBe(true);
    expect(burst.parent).toBe(target.model.findNode('impact'));
  });

  it('leaves with a beam that ends while the target changes body', () => {
    const { model, burst } = ray();
    const { effect } = beam(model);
    burst.unmount();
    burst.removeFromParent();
    effect.onRemove();
    expect(burst.userData.remount).toBeUndefined();
  });
});

describe('where lightning ends', () => {
  it('ends on the target unless its own end point is fixed to the beam', () => {
    const model: any = GpuOdysseyModel.empty();
    const ends = [1, 0].map((reattachable) => {
      const reference = node('ref');
      (reference.odysseyModelNode as any).reattachable = reattachable;
      const emitter = { mesh: { visible: true, material: { distortionMask: false } }, update: jest.fn(), dispose: jest.fn() };
      model.emitters.push({ node: node('emitter'), emitter, reference });
      return { reference, emitter };
    });
    const target = node('impact');
    target.matrixWorld.makeTranslation(1, 2, 3);
    model.emitterTarget = target;
    model.prepareFrame(1 / 60);
    expect(ends.map(({ emitter }) => (emitter.update.mock.calls[0] as unknown[])[2])).toEqual([target.matrixWorld, ends[1].reference.matrixWorld]);
  });
});

describe('a beam that loads late', () => {
  it('is dropped if it ended in the meantime', async () => {
    const model = GpuOdysseyModel.empty();
    const dispose = jest.spyOn(model, 'dispose');
    jest.spyOn(MDLLoader.loader, 'load').mockResolvedValue({} as never);
    jest.spyOn(GameModels, 'create').mockResolvedValue(model as never);
    const effect: any = new EffectBeam();
    effect.object = who(body());
    effect.setObject(0, who(body()));
    effect.modelName = 'v_lightns_dur';
    effect.applied = true;
    const loaded = effect.loadModel();
    effect.onRemove();
    await loaded;
    expect(model.parent).toBeNull();
    expect(effect.model).toBeUndefined();
    expect(dispose).toHaveBeenCalled();
  });
});
