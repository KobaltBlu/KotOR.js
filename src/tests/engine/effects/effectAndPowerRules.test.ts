/**
 * Small rules of effects and powers: what is refused, what shows, and where beams hang.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/combat/combatLog', () => ({
  ...(jest.requireActual('@engine/combat/combatLog') as object),
  sendFeedbackToBoth: jest.fn(), logForceResisted: jest.fn(), logDamage: jest.fn(),
}));

import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectSubType } from '@core/enums/effects/GameEffectSubType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureAnimState as Anim } from '@core/enums/module/ModuleCreatureAnimState';
import { DamageType } from '@core/enums/combat/DamageType';
import { sendFeedbackToBoth } from '@engine/combat/combatLog';
import { EffectAssuredDeflection } from '@engine/effects/EffectAssuredDeflection';
import { EffectAssuredHit } from '@engine/effects/EffectAssuredHit';
import { EffectBeam } from '@engine/effects/EffectBeam';
import { EffectDamage } from '@engine/effects/EffectDamage';
import { EffectDeath } from '@engine/effects/EffectDeath';
import { EffectForceFizzle } from '@engine/effects/EffectForceFizzle';
import { EffectForceResisted } from '@engine/effects/EffectForceResisted';
import { EffectHitPointChangeWhenDying } from '@engine/effects/EffectHitPointChangeWhenDying';
import { EffectTimeStop } from '@engine/effects/EffectTimeStop';
import { GameEffect } from '@engine/effects/GameEffect';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const CREATURE = GameObjectType.GameObject | GameObjectType.Creature;

class Visual extends GameEffect {}

function creature(extra: Record<string, unknown> = {}): any {
  let hp = 50;
  return {
    objectType: CREATURE, id: 5, effects: [] as GameEffect[], combatData: { lastDamageAmounts: [] },
    animationState: { index: Anim.PAUSE }, immune: false,
    isDead: () => hp < 1, isDebilitated: () => false,
    getHP: () => hp, setHP: (value: number) => { hp = value; }, subtractHP: (value: number) => { hp -= value; },
    addEffect: jest.fn(), clearAllActions: jest.fn(), onDeath: jest.fn(), onDamaged: jest.fn(), assignHostileActor: jest.fn(),
    playOverlayAnimation: jest.fn(), setAnimationState: jest.fn(),
    combatRound: {
      roundPaused: false, pauseRound: jest.fn(), decrementRoundLength: jest.fn(),
      hasEffectImmunity(who: any){ return who.immune; },
    },
    ...extra,
  };
}

function put<T extends GameEffect>(effect: T, target: any): T {
  effect.setAttachedObject(target);
  effect.onApply();
  if(effect.applied && !effect.refused) target.effects?.push(effect);
  return effect;
}

beforeEach(() => {
  jest.clearAllMocks();
  state.GameEffectFactory = { EffectVisualEffect: Visual };
  state.module = {
    notifyPlayerDying: jest.fn(),
    timeManager: { getFutureTimeFromSeconds: (seconds: number) => ({ pauseDay: 3, pauseTime: seconds * 1000 }) },
  };
});

describe('effects that are refused', () => {
  it.each([EffectAssuredHit, EffectAssuredDeflection])('a second %p does nothing', (Type) => {
    const who = creature();
    expect(put(new Type(), who).refused).toBe(false);
    expect(put(new Type(), who).refused).toBe(true);
    expect(put(new Type(), { objectType: GameObjectType.Placeable }).refused).toBe(true);
  });

  it('losing health at once while dying does nothing, gaining it lasts', () => {
    const apply = (rate: number) => {
      const effect = new EffectHitPointChangeWhenDying();
      effect.setFloat(0, rate);
      return put(effect, creature({ isPC: 1 }));
    };
    expect(apply(-1).applied).toBeFalsy();
    const gain = apply(2);
    expect([gain.applied, gain.getDurationType(), gain.duration]).toEqual([true, GameEffectDurationType.TEMPORARY, 3]);
  });

  it('a Time Stop during another starts the old one\'s length over', () => {
    state.timeStopActive = true;
    try{
      const who = creature();
      const make = (seconds: number) => { const effect = new EffectTimeStop(); effect.setDuration(seconds); return effect; };
      const first = put(make(4), who);
      expect(first.applied).toBe(true);
      const second = put(make(9), who);
      expect([second.refused, first.duration, first.expireDay, first.expireTime]).toEqual([true, 9, 3, 9000]);
    }finally{
      state.timeStopActive = false;
    }
  });

  it('immunity to death stops a killing power, but not other deaths', () => {
    const kill = (subType: number, spell: number, immune = true) => {
      const who = creature({ immune });
      const effect = new EffectDeath();
      effect.setSubType(subType);
      effect.setSpellId(spell);
      put(effect, who);
      return who.getHP();
    };
    expect(kill(GameEffectSubType.MAGICAL, 10)).toBe(50);
    expect(sendFeedbackToBoth).toHaveBeenCalledTimes(1);
    expect(kill(GameEffectSubType.MAGICAL, 10, false)).toBe(-11);
    expect(kill(GameEffectSubType.MAGICAL, -1)).toBe(-11);
    expect(kill(GameEffectSubType.EXTRAORDINARY, 10)).toBe(-11);
  });
});

describe('how a creature shows damage from a script', () => {
  const hurt = (who: any, type: number, packaged = false) => {
    const effect = new EffectDamage();
    effect.setInt(type, 5);
    effect.setInt(14, 5);
    effect.setInt(16, 1000);
    effect.setInt(17, 1 << type);
    effect.setInt(19, packaged ? 1 : 0);
    put(effect, who);
    return who;
  };
  beforeEach(() => {
    state.GameEffectFactory = { EffectVisualEffect: Visual };
  });

  it('flinches from fire', () => {
    const who = hurt(creature(), DamageType.FIRE);
    expect(who.playOverlayAnimation).toHaveBeenCalledWith(Anim.DAMAGED);
    expect(who.setAnimationState).not.toHaveBeenCalled();
  });

  it('convulses from electricity when standing, which holds up its round', () => {
    const who = hurt(creature(), DamageType.ELECTRICAL);
    expect(who.setAnimationState).toHaveBeenCalledWith(Anim.SPASM);
    expect(who.combatRound.pauseRound).toHaveBeenCalledWith(undefined, 1000);
    expect(who.playOverlayAnimation).not.toHaveBeenCalled();
    const busy = hurt(creature({ animationState: { index: Anim.WALKING } }), DamageType.DARK_SIDE);
    expect(busy.setAnimationState).not.toHaveBeenCalled();
  });

  it('shows nothing when helpless, killed, or hit by a weapon', () => {
    const helpless = hurt(creature({ isDebilitated: () => true }), DamageType.FIRE);
    const killed = creature();
    killed.setHP(3);
    hurt(killed, DamageType.FIRE);
    const struck = hurt(creature(), DamageType.FIRE, true);
    for(const who of [helpless, killed, struck]) expect(who.playOverlayAnimation).not.toHaveBeenCalled();
  });
});

describe('powers that come to nothing', () => {
  it('a fizzled power sputters in the hand and is gone', () => {
    const who = creature();
    const effect = put(new EffectForceFizzle(), who);
    const [vfx] = who.addEffect.mock.calls[0];
    expect([vfx.getInt(0), vfx.getCreator(), effect.discardAfterApply]).toEqual([4036, who, true]);
  });

  it('a resisted power flashes toward its source, and even the helpless block it', () => {
    const who = creature({ isDebilitated: () => true });
    const caster = creature({ id: 6 });
    const effect = new EffectForceResisted();
    effect.setObject(0, caster);
    put(effect, who);
    const [vfx] = who.addEffect.mock.calls[0];
    expect([vfx.getInt(0), vfx.getCreator(), vfx.getObject(0)]).toEqual([4037, who, caster]);
    expect(who.setAnimationState).toHaveBeenCalledWith(Anim.FBLOCK);
  });
});

describe('where a beam hangs', () => {
  const node = (type: number, name: string, part: number) =>
    (new EffectBeam() as any).bodyNode({ objectType: GameObjectType.GameObject | type, model: { names: [name] } }, part);

  it('uses the nodes of creatures, placeables and doors', () => {
    const all = (type: number, name: string) => [0, 1, 2, 3, 4, 5].map((part) => node(type, name, part));
    expect(all(GameObjectType.Creature, 'n_body')).toEqual(['handconjure', 'impact', 'headconjure', 'lhand', 'rhand', '']);
    expect(all(GameObjectType.Placeable, 'plc_box')).toEqual(['box_hand', 'box_impact', 'box_head', 'box_ground', 'box_ground', 'box_ground']);
    expect(all(GameObjectType.Door, 'dor_gate')).toEqual(['gateimpc', 'gateimpc', 'gateimpc', 'gategrnd', 'gategrnd', 'gategrnd']);
  });

  it('hangs on the root without the node, and plays its casting animation over and over', () => {
    const model = (extra: any = {}) => Object.assign(Object.create(GpuOdysseyModel.prototype), {
      names: ['n_body'], attachments: [], add: jest.fn(), playAnimation: jest.fn(), findNode: (): undefined => undefined,
      attachToHook: () => false, updateWorldMatrix: jest.fn(), ...extra,
    });
    const effect: any = new EffectBeam();
    const caster = creature({ model: model() });
    const target = creature({ model: model() });
    Object.defineProperty(effect, 'takeAim', { value: () => false });
    effect.model = model({ parent: null });
    effect.setObject(0, caster);
    put(effect, target);
    expect(caster.model.add).toHaveBeenCalledWith(effect.model);
    expect(effect.model.emitterTarget).toBe(target.model);
    expect(effect.model.playAnimation).toHaveBeenCalledWith('cast01', true);
  });

  it('draws nothing when it misses', () => {
    const effect: any = new EffectBeam();
    effect.setInt(2, 1);
    effect.attachBeam = jest.fn();
    put(effect, creature());
    expect(effect.attachBeam).not.toHaveBeenCalled();
    expect(effect.discardAfterApply).toBe(true);
  });
});
