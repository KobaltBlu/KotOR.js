/**
 * Effects applied to a bare location.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';

jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class { setMaxDistance(){} setPriorityGroupId(){} load(){} setPosition(){} },
}));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: () => ({}) } }));

import { Vector3 } from '@math';
import { Group } from '@gpu/scene/Node';
import { GameState } from '@engine/runtime/GameState';
import { Module } from '@engine/module/Module';
import { EffectLink } from '@engine/effects/EffectLink';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';
import { EffectAreaOfEffect } from '@engine/effects/EffectAreaOfEffect';
import { EffectDamage } from '@engine/effects/EffectDamage';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

describe('Module.addEffect at a location', () => {
  const place = { position: new Vector3(3, 4, 0) } as any;
  const caster = { id: 77 } as any;
  const group = GameState.group;
  let module: Module;

  beforeEach(() => {
    module = Object.assign(Object.create(Module.prototype), { effects: [], area: { id: 5 } });
    GameState.group = { effects: { add: jest.fn() } } as any;
    for(const type of [EffectVisualEffect, EffectAreaOfEffect, EffectDamage]){
      jest.spyOn(type.prototype as any, 'loadModel').mockImplementation(() => {});
      jest.spyOn(type.prototype as any, 'onApply').mockImplementation(() => {});
    }
  });
  afterEach(() => {
    jest.restoreAllMocks();
    GameState.group = group;
  });

  it('places both halves of a link, each with the link\'s maker and duration', () => {
    const first = new EffectVisualEffect();
    const second = new EffectVisualEffect();
    const link = new EffectLink(first, second);
    link.setCreator(caster);
    link.setSpellId(42);
    link.setDurationType(GameEffectDurationType.TEMPORARY);
    link.setDuration(6);

    module.addEffect(link, place);

    expect(module.effects).toEqual([first, second]);
    for(const effect of [first, second]){
      expect(effect.getCreator()).toBe(caster);
      expect(effect.getSpellId()).toBe(42);
      expect(effect.getDurationType()).toBe(GameEffectDurationType.TEMPORARY);
      expect(effect.getDuration()).toBe(6);
    }
  });

  it('a link inside a link is split as well', () => {
    const effects = [new EffectVisualEffect(), new EffectVisualEffect(), new EffectVisualEffect()];
    module.addEffect(new EffectLink(new EffectLink(effects[0], effects[1]), effects[2]), place);
    expect(module.effects).toEqual(effects);
  });

  it('an area effect belongs to whoever made it, not to the area', () => {
    const cloud = new EffectAreaOfEffect();
    cloud.setCreator(caster);
    module.addEffect(cloud, place);
    expect(cloud.getCreator()).toBe(caster);
    expect(module.effects).toEqual([cloud]);
  });

  it('leaves nothing in the scene when the module goes', () => {
    const [effects, emitters, waypoints] = [new Group(), new Group(), new Group()];
    GameState.group = { effects, emitters, waypoints } as any;
    const party = GameState.PartyManager;
    GameState.PartyManager = {} as typeof party;
    const [visual, cloud] = [new EffectVisualEffect(), new EffectAreaOfEffect()];
    const onRemove = jest.spyOn(visual, 'onRemove');
    module.addEffect(visual, place);
    module.addEffect(cloud, place);
    expect(effects.children).toHaveLength(1);
    try{
      (module as any).area = undefined;
      module.dispose();
    }finally{
      GameState.PartyManager = party;
    }
    expect(effects.children).toHaveLength(0);
    expect(module.effects).toHaveLength(0);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('damage at a location does nothing', () => {
    const damage = new EffectDamage();
    module.addEffect(new EffectLink(damage, new EffectVisualEffect()), place);
    expect(damage.onApply).not.toHaveBeenCalled();
    expect(module.effects).toHaveLength(1);
  });
});
