/**
 * Stacked speed effects, linked effects, bodies that stay, what a body keeps
 * wearing, and how visual effects end.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/module/creature/deathExperience', () => ({ applyDeathExperience: jest.fn() }));

import { GameEffectDurationType as Duration } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectSubType } from '@core/enums/effects/GameEffectSubType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { TwoDAManager } from '@core/managers/TwoDAManager';
import { EffectBeam } from '@engine/effects/EffectBeam';
import { EffectDeath } from '@engine/effects/EffectDeath';
import { EffectDisguise } from '@engine/effects/EffectDisguise';
import { EffectLink } from '@engine/effects/EffectLink';
import { EffectMovementSpeedDecrease } from '@engine/effects/EffectMovementSpeedDecrease';
import { EffectMovementSpeedIncrease } from '@engine/effects/EffectMovementSpeedIncrease';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';
import { EndingVisual } from '@engine/effects/EndingVisual';
import { GameEffect } from '@engine/effects/GameEffect';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';
import { applyDeathExperience } from '@engine/module/creature/deathExperience';
import { CreatureModelService } from '@engine/module/creature/CreatureModelService';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { MotionBlurController } from '@engine/render/MotionBlurController';
import { ViewWidening } from '@engine/render/ViewWidening';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const CREATURE = GameObjectType.GameObject | GameObjectType.Creature;
const party = state.PartyManager;
afterEach(() => { state.PartyManager = party; });

describe('stacked speed effects', () => {
  const runner = (): any => {
    const who: any = Object.create(Creature.prototype);
    Object.assign(who, { objectType: CREATURE, effects: [], movementRate: 1, getHasFeat: () => false, plot: false });
    who.combatRound = { hasEffectImmunity: () => false };
    return who;
  };
  let nextId = 1;
  const add = (who: any, Type: new () => GameEffect, percent: number, id = nextId++) => {
    const effect = new Type();
    effect.setInt(0, percent);
    effect.setId(id);
    effect.setAttachedObject(who);
    effect.onApply();
    if(effect.applied && !effect.refused) who.effects.push(effect);
    return effect;
  };
  const end = (who: any, effect: GameEffect) => {
    who.effects.splice(who.effects.indexOf(effect), 1);
    effect.onRemove();
  };

  it('multiply each other, between an eighth and one and a half', () => {
    const who = runner();
    add(who, EffectMovementSpeedDecrease, 50);
    add(who, EffectMovementSpeedDecrease, 50);
    expect(who.movementSpeed).toBeCloseTo(0.25);
    add(who, EffectMovementSpeedIncrease, 50);
    expect(who.movementSpeed).toBeCloseTo(0.375);
    add(who, EffectMovementSpeedDecrease, 90);
    expect(who.movementSpeed).toBe(0.125);
    add(who, EffectMovementSpeedIncrease, 2000);
    expect(who.movementSpeed).toBe(1.5);
  });

  it('are added up again when one ends, without those linked to it', () => {
    const who = runner();
    add(who, EffectMovementSpeedDecrease, 20);
    add(who, EffectMovementSpeedIncrease, 150);
    const slow = add(who, EffectMovementSpeedDecrease, 40, 99);
    add(who, EffectMovementSpeedDecrease, 30, 99);
    end(who, slow);
    expect(who.movementSpeed).toBeCloseTo(1.3);
  });

  it('a negative slow speeds up, and a full one is refused', () => {
    const who = runner();
    add(who, EffectMovementSpeedDecrease, -25);
    expect(who.movementSpeed).toBeCloseTo(1.25);
    add(who, EffectMovementSpeedDecrease, 100);
    expect(who.effects).toHaveLength(1);
  });

  it('count the TSL Mobility feat from the moment it is learned, and never store it', () => {
    const key = state.GameKey;
    const who = runner();
    state.GameKey = GameEngineType.TSL;
    expect(who.movementSpeed).toBe(1);
    who.getHasFeat = (id: number) => id === 195;
    expect(who.movementSpeed).toBeCloseTo(1.1);
    add(who, EffectMovementSpeedDecrease, 50);
    expect(who.movementSpeed).toBeCloseTo(0.6);
    state.GameKey = GameEngineType.KOTOR;
    expect(who.movementSpeed).toBeCloseTo(0.5);
    state.GameKey = key;
  });
});

describe('linked effects', () => {
  it('all take the maker, power, kind and length of the outermost link', () => {
    const parts = [new GameEffect(), new GameEffect(), new GameEffect()];
    const link = new EffectLink(new EffectLink(parts[0], parts[1]), parts[2]);
    const maker: any = { id: 8 };
    link.setCreator(maker);
    link.setSpellId(38);
    link.setDurationType(Duration.TEMPORARY);
    link.setDuration(12);
    link.setSubType(GameEffectSubType.SUPERNATURAL);
    for(const part of parts){
      expect([part.getCreator(), part.getSpellId(), part.getDurationType(), part.getDuration(), part.getSubType()])
        .toEqual([maker, 38, Duration.TEMPORARY, 12, GameEffectSubType.SUPERNATURAL]);
    }
  });
});

describe('dying', () => {
  const die = (nNoFadeAway: number) => {
    let hp = 10;
    const who: any = {
      objectType: CREATURE, effects: [], combatData: {}, scripts: {}, equipment: {},
      isDead: () => hp < 1, setHP: (value: number) => { hp = value; }, clearAllActions: jest.fn(), weaponPowered: jest.fn(),
      unlinkFromEncounter: jest.fn(), clearEffectsOnDeath: jest.fn(), scheduleDestroyAsCorpse: jest.fn(),
    };
    const service = new CreatureDeathCorpseService(who, { getParty: (): unknown[] => [] } as any);
    jest.spyOn(service, 'playDeathAnimation').mockImplementation(() => {});
    who.onDeath = (bodyStays?: boolean) => service.onDeath(bodyStays);
    const effect = new EffectDeath();
    effect.setInt(2, nNoFadeAway);
    effect.setAttachedObject(who);
    effect.onApply();
    return who;
  };
  beforeEach(() => {
    state.PartyManager = { party: [] };
    jest.mocked(applyDeathExperience).mockClear();
  });

  it('earns experience and takes the body away', () => {
    expect(die(0).scheduleDestroyAsCorpse).toHaveBeenCalledTimes(1);
    expect(applyDeathExperience).toHaveBeenCalledTimes(1);
  });

  it('does neither when the body is to stay', () => {
    const who = die(1);
    expect(who.scheduleDestroyAsCorpse).not.toHaveBeenCalled();
    expect(who.clearEffectsOnDeath).toHaveBeenCalled();
    expect(applyDeathExperience).not.toHaveBeenCalled();
  });
});

describe('what a body keeps wearing', () => {
  const kept = (types: number[]) => {
    TwoDAManager.datatables.set('removefxondeath', { rows: Object.fromEntries(types.map((type, i) => [i, { effecttype: String(type) }])) } as any);
    const beamVisual: any = new EffectVisualEffect();
    beamVisual.visualEffect = { type_fd: 'B' };
    const visual: any = new EffectVisualEffect();
    visual.visualEffect = { type_fd: 'D' };
    const service = new GameObjectEffectService({} as any, {} as any);
    return [new EffectDisguise(), new EffectBeam(), beamVisual, visual].map((effect) => service.isEffectToIgnoreOnDeath(effect));
  };
  afterEach(() => { TwoDAManager.datatables.delete('removefxondeath'); });

  it('is what removefxondeath.2da lists', () => {
    expect(kept([62, 21])).toEqual([true, true, true, false]);
    expect(kept([62])).toEqual([true, false, false, false]);
    expect(kept([])).toEqual([false, false, false, false]);
  });
});

describe('a visual effect that ends', () => {
  const model = (clip?: number): any => ({
    playAnimation: jest.fn((name: string) => name === 'cessation' && clip ? { length: clip } : undefined),
    update: jest.fn(), dispose: jest.fn(),
  });

  it('plays its ending, stays three seconds more, and takes the rest along', () => {
    const [ending, plain] = [model(1), model()];
    const visual = EndingVisual.start([ending, plain])!;
    for(let i = 0; i < 7; i++) expect(visual.update(0.5)).toBe(true);
    expect(ending.dispose).not.toHaveBeenCalled();
    expect(plain.update).toHaveBeenCalledTimes(7);
    expect(visual.update(0.5)).toBe(false);
    expect(ending.dispose).toHaveBeenCalledTimes(1);
    expect(plain.dispose).toHaveBeenCalledTimes(1);
  });

  it('goes at once without an ending', () => {
    expect(EndingVisual.start([model(), model()])).toBeUndefined();
  });
});

describe('views that belong to the creature being controlled', () => {
  const row = { type_fd: 'D', imp_impact_node: '****', imp_root_m_node: '****', imp_headcon_node: '****', progfx_impact: '****', progfx_duration: '****', soundimpact: '***', soundduration: '****', shaketype: '****' };
  const person = (): any => ({
    objectType: CREATURE, effects: [], endingVisuals: [], helpless: false, isDebilitated(){ return this.helpless; },
    getAppearance: () => ({ sizecategory: 3 }), removeEffect: jest.fn(),
  });
  const put = (who: any, cells: object, duration = Duration.PERMANENT): any => {
    const effect: any = new EffectVisualEffect();
    effect.visualEffect = { ...row, ...cells };
    effect.setDurationType(duration);
    effect.object = who;
    who.effects.push(effect);
    effect.onApply();
    return effect;
  };
  let leader: any;
  beforeEach(() => {
    leader = person();
    state.PartyManager = { getCurrentPlayer: () => leader };
    MotionBlurController.resetForUnload();
    FollowerCamera.setCameraFOV(55);
  });

  it('the blur of speed follows control and lets go of the helpless', () => {
    const [first, second] = [leader, person()];
    const effect = put(first, { progfx_duration: '1601' });
    const blurred = () => { effect.update(0.01); return MotionBlurController.speedBlurEnabled; };
    expect(blurred()).toBe(true);
    leader = second;
    expect(blurred()).toBe(false);
    leader = first;
    expect(blurred()).toBe(true);
    first.helpless = true;
    expect(blurred()).toBe(false);
    first.helpless = false;
    expect(blurred()).toBe(true);
    effect.onRemove();
    expect(MotionBlurController.speedBlurEnabled).toBe(false);
  });

  it('the view opens wide, eases back and ends where it was', () => {
    const effect = put(leader, { type_fd: 'F', progfx_impact: '1500' }, Duration.INSTANT);
    effect.update(0.375);
    expect(FollowerCamera.fov).toBeCloseTo(95);
    effect.update(0.375);
    expect(FollowerCamera.fov).toBeCloseTo(135);
    effect.update(2);
    expect(FollowerCamera.fov).toBeCloseTo(95);
    effect.update(2.1);
    expect(FollowerCamera.fov).toBe(55);
    expect(leader.removeEffect).toHaveBeenCalledWith(effect);
  });

  it('the view is back at once after a pause or a change of leader, and never opens for others', () => {
    const effect = put(leader, { type_fd: 'F', progfx_impact: '1500' }, Duration.INSTANT);
    effect.update(0.5);
    ViewWidening.stop();
    expect(FollowerCamera.fov).toBe(55);
    effect.update(0.1);
    expect(FollowerCamera.fov).toBe(55);

    const again = put(leader, { type_fd: 'F', progfx_impact: '1500' }, Duration.INSTANT);
    again.update(0.5);
    const old = leader;
    leader = person();
    again.update(0.1);
    expect(FollowerCamera.fov).toBe(55);
    put(old, { type_fd: 'F', progfx_impact: '1500' }, Duration.INSTANT).update(0.5);
    expect(FollowerCamera.fov).toBe(55);
  });

  it('a placeable can be drawn as a distortion too', () => {
    const box = { ...person(), objectType: GameObjectType.GameObject | GameObjectType.Placeable };
    const effect = put(box, { progfx_duration: '1800' });
    expect(box.distortion).toBe(true);
    effect.onRemove();
    expect(box.distortion).toBe(false);
  });
});

describe('a creature that gets a new body', () => {
  it('keeps the models of its effects, but not of one that ended meanwhile', () => {
    const [oldBody, newBody] = [GpuOdysseyModel.empty(), GpuOdysseyModel.empty()];
    const host: any = { model: oldBody };
    const service = new CreatureModelService(host, {} as any) as any;
    const hang = () => {
      const effect: any = new EffectVisualEffect();
      effect.object = host;
      const model = GpuOdysseyModel.empty();
      expect(effect.mountOn(model, '')).toBe(true);
      return model;
    };
    const [kept, ended] = [hang(), hang()];
    service.takeEffectModels();
    expect(oldBody.riders).toEqual([]);
    host.model = newBody;
    ended.dispose();
    service.returnEffectModels();
    expect(newBody.riders).toEqual([kept]);
    expect(kept.parent).toBe(newBody);
  });
});
