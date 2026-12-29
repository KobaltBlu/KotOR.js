/**
 * Effects a script puts at a spot rather than on somebody.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectAreaOfEffect } from '@engine/effects/EffectAreaOfEffect';
import { EffectSummonCreature } from '@engine/effects/EffectSummonCreature';
import { Module } from '@engine/module/Module';
import EngineLocation from '@engine/runtime/EngineLocation';
import { GameState } from '@engine/runtime/GameState';

describe('effects at a location', () => {
  const module = () => Object.assign(Object.create(Module.prototype), { effects: [], area: { name: 'area' } });
  const spot = new EngineLocation(4, 5, 6);

  it('a summon goes to whoever made it, to arrive there', () => {
    const creator: any = { objectType: GameObjectType.Creature, addEffect: jest.fn() };
    const summon: any = new EffectSummonCreature();
    summon.getCreator = () => creator;
    const mod = module();
    mod.addEffect(summon, spot);
    expect(creator.addEffect).toHaveBeenCalledWith(summon);
    expect([0, 1, 2].map((i) => summon.getFloat(i))).toEqual([4, 5, 6]);
    expect(summon.getObject(0)).toBe(mod.area);
  });

  it('a summon nobody made is dropped', () => {
    const summon: any = new EffectSummonCreature();
    summon.getCreator = (): any => undefined;
    summon.onApply = jest.fn();
    const mod = module();
    mod.addEffect(summon, spot);
    expect(summon.onApply).not.toHaveBeenCalled();
    expect(mod.effects).toEqual([]);
  });

  it('an area effect faces the way the location does and belongs to its creator', () => {
    let placed: any;
    class AreaEffect {
      position = new EngineLocation().position;
      rotation = { z: 0 };
      constructor(){ placed = this; }
      loadFromPersistentRow(){}
      loadScripts(){}
    }
    class Ground { static AreaEffect = AreaEffect; attachObject = jest.fn(); }
    Object.assign(GameState as any, { module: { area: new Ground() }, GameObjectManager: { RegisterObject: jest.fn() } });
    const creator: any = { id: 7, objectType: GameObjectType.Creature };
    const effect: any = new EffectAreaOfEffect();
    effect.getCreator = () => creator;
    effect.loadModel = () => {};
    const facing = new EngineLocation(4, 5, 6);
    facing.setFacing(1.25);
    module().addEffect(effect, facing);
    expect(placed.rotation.z).toBeCloseTo(1.25);
    expect(placed.creator).toBe(creator);
    expect(placed.position.toArray()).toEqual([4, 5, 6]);
  });
});
