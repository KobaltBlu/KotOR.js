import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { EffectAbilityIncrease } from '@engine/effects/EffectAbilityIncrease';
import { EffectHaste } from '@engine/effects/EffectHaste';
import type { GameEffect } from '@engine/effects/GameEffect';
import { getAbilityEffectBonus } from '@engine/effects/effectBonuses';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { effectsTopic, showEffects } from '@engine/multiplayer/shared/shownEffects';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

const CONSTITUTION = 2;

/** Vitality is kept as what is lost, so a higher maximum raises both, as in the game. */
const someone = () => ({
  id: 7, effects: [] as GameEffect[], lost: 0,
  getMaxHP(){ return 10 + getAbilityEffectBonus(this as any, CONSTITUTION); },
  getHP(){ return this.getMaxHP() - this.lost; },
  setHP(hp: number){ this.lost = this.getMaxHP() - hp; },
  getFP: () => 0, setFP(){},
  removeEffect(effect: GameEffect){ this.effects.splice(this.effects.indexOf(effect), 1); },
});

const boost = (id: number, amount: number, lasts = GameEffectDurationType.TEMPORARY) => {
  const effect = new EffectAbilityIncrease();
  effect.setId(id);
  effect.setIntList([CONSTITUTION, amount]);
  effect.setDurationType(lasts);
  return effect;
};

let host: any;
let guest: any;
const share = () => showEffects(guest, decodeShared(SharedEvent.Effects, effectsTopic(host).encode(new Map(), new Set())).effects);

beforeEach(() => {
  (GameState as any).GameEffectFactory = { EffectAbilityIncrease };
  host = someone();
  guest = someone();
});

describe('a boost on the host', () => {
  it('shows in the guest\'s numbers, and goes when it ends', () => {
    host.effects.push(boost(5, 4));
    host.setHP(12);
    guest.setHP(10);
    share();
    expect([guest.getMaxHP(), guest.getHP()]).toEqual([14, 10]);
    guest.setHP(12);
    const [shown] = guest.effects;
    share();
    expect(guest.effects).toEqual([shown]);
    expect(guest.getHP()).toBe(12);
    host.effects = [];
    share();
    expect([guest.effects.length, guest.getMaxHP()]).toEqual([0, 10]);
  });

  it('leaves out what worn items do and what changes more than numbers', () => {
    const haste = new EffectHaste();
    haste.setDurationType(GameEffectDurationType.TEMPORARY);
    host.effects.push(boost(5, 4, GameEffectDurationType.EQUIPPED), haste);
    const worn = boost(1, 2, GameEffectDurationType.EQUIPPED);
    guest.effects.push(worn);
    share();
    expect(guest.effects).toEqual([worn]);
  });

  it('is told of again only when something changed', () => {
    const { mark } = effectsTopic(host);
    host.effects.push(boost(5, 4));
    const boosted = effectsTopic(host).mark;
    expect(boosted).not.toBe(mark);
    expect(effectsTopic(host).mark).toBe(boosted);
  });
});
