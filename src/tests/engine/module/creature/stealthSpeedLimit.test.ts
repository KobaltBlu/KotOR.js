/**
 * Stealth keeps a creature from running; TSL's Stealth Run feat lifts that.
 * Also: what Flurry costs in each game, and items a script has locked.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { canCreatureEquipItem } from '@engine/menu/actionMenuUsable';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

const G = GameState as any;
const saved = { key: G.GameKey, factory: G.GameEffectFactory };
beforeEach(() => { G.GameEffectFactory = GameEffectFactory; });
afterEach(() => { G.GameKey = saved.key; G.GameEffectFactory = saved.factory; });

function sneaker(feats: number[] = []): any {
  const host: any = {
    stealthMode: false, effects: [] as any[],
    getHasFeat: (id: number) => feats.includes(id),
    addEffect(e: any){ this.effects.push(e); },
    removeEffect(e: any){ this.effects.splice(this.effects.indexOf(e), 1); },
  };
  host.setStealthMode = (on: boolean) => new CreatureCombatService(host).setStealthMode(on);
  host.limits = () => host.effects.filter((e: any) => e.type === GameEffectType.EffectLimitMovementSpeed);
  return host;
}

describe('stealth speed limit', () => {
  it('comes on and off with stealth', () => {
    G.GameKey = GameEngineType.KOTOR;
    const host = sneaker();
    host.setStealthMode(true);
    expect(host.limits()).toHaveLength(1);
    host.setStealthMode(false);
    expect(host.limits()).toHaveLength(0);
  });

  it('is not doubled when a loaded game brings its own', () => {
    G.GameKey = GameEngineType.KOTOR;
    const host = sneaker();
    host.setStealthMode(true);
    host.stealthMode = false;
    host.setStealthMode(true);
    expect(host.limits()).toHaveLength(1);
  });

  it('goes when a game saved in stealth is loaded, back in detect mode', () => {
    G.GameKey = GameEngineType.KOTOR;
    const host = sneaker();
    host.detectMode = false;
    host.setStealthMode(true);
    host.stealthMode = false;
    new CreatureCombatService(host).setDetectMode(true);
    expect(host.limits()).toHaveLength(0);
  });

  it('Stealth Run lifts it in TSL', () => {
    G.GameKey = GameEngineType.TSL;
    const plain = sneaker();
    plain.setStealthMode(true);
    expect(plain.limits()).toHaveLength(1);
    const runner = sneaker([CombatFeatType.STEALTH_RUN]);
    runner.setStealthMode(true);
    expect(runner.limits()).toHaveLength(0);
  });
});

describe('Defense lost to attack feats', () => {
  const cost = (id: number) => { const feat: any = Object.create(TalentFeat.prototype); feat.id = id; return feat.getArmorClassPenalty(); };
  const flurry = [CombatFeatType.FLURRY, CombatFeatType.IMPROVED_FLURRY, CombatFeatType.MASTER_FLURRY];
  const rapid = [CombatFeatType.RAPID_SHOT, CombatFeatType.IMPROVED_RAPID_SHOT, CombatFeatType.MASTER_RAPID_SHOT];

  it('is 4, 2 and 1 in K1', () => {
    G.GameKey = GameEngineType.KOTOR;
    expect(flurry.map(cost)).toEqual([4, 2, 1]);
    expect(rapid.map(cost)).toEqual([4, 2, 1]);
  });

  it('is 2, 1 and 0 for Flurry in TSL, unchanged for Rapid Shot', () => {
    G.GameKey = GameEngineType.TSL;
    expect(flurry.map(cost)).toEqual([2, 1, 0]);
    expect(rapid.map(cost)).toEqual([4, 2, 1]);
  });
});

describe('an item locked by a script', () => {
  it('cannot be equipped, whoever tries', () => {
    expect(canCreatureEquipItem({ getHasFeat: () => true } as any, { nonEquippable: 1 } as any)).toBe(false);
  });
});
