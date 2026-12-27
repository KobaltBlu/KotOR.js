/**
 * What special attacks add to or take off the attack roll.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import "@engine/module";
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { GameState } from '@engine/runtime/GameState';
import { TalentFeat } from '@engine/talents/TalentFeat';

const weaponWith = (...held: ModuleItemProperty[]) => ({ hasProperty: (p: ModuleItemProperty) => held.includes(p) }) as any;
const modifier = (feat: CombatFeatType, weapon = weaponWith()) => new TalentFeat(feat, false).getAttackModifier(weapon);

const RAPID = [CombatFeatType.RAPID_SHOT, CombatFeatType.IMPROVED_RAPID_SHOT, CombatFeatType.MASTER_RAPID_SHOT];
const SNIPER = [CombatFeatType.SNIPER_SHOT, CombatFeatType.IMPROVED_SNIPER_SHOT, CombatFeatType.MASTER_SNIPER_SHOT];
const FLURRY = [CombatFeatType.FLURRY, CombatFeatType.IMPROVED_FLURRY, CombatFeatType.MASTER_FLURRY];

describe('special attack to-hit', () => {
  const key = GameState.GameKey;
  afterEach(() => { GameState.GameKey = key; });

  for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
    describe(game === GameEngineType.TSL ? 'TSL' : 'K1', () => {
      beforeEach(() => { GameState.GameKey = game; });
      const tsl = game === GameEngineType.TSL;

      it('Force Jump gains 0, 2 and 4', () => {
        expect([CombatFeatType.FORCE_JUMP, CombatFeatType.FORCE_JUMP_ADVANCED, CombatFeatType.FORCE_JUMP_MASTERY].map((f) => modifier(f)))
          .toEqual([0, 2, 4]);
      });

      it('Flurry and Rapid Shot cost 4, 2 and 1, but TSL master Flurry is free', () => {
        expect(FLURRY.map((f) => modifier(f))).toEqual([-4, -2, tsl ? 0 : -1]);
        expect(RAPID.map((f) => modifier(f))).toEqual([-4, -2, -1]);
      });

      it('weapon bonuses for Rapid Shot and Sniper Shot count in TSL only', () => {
        expect(RAPID.map((f) => modifier(f, weaponWith(ModuleItemProperty.RapidShotBonus)))).toEqual(tsl ? [-3, -1, 0] : [-4, -2, -1]);
        expect(SNIPER.map((f) => modifier(f, weaponWith(ModuleItemProperty.SniperBonus)))).toEqual(tsl ? [4, 4, 4] : [0, 0, 0]);
        expect(SNIPER.map((f) => modifier(f, weaponWith(ModuleItemProperty.RapidShotBonus)))).toEqual([0, 0, 0]);
      });
    });
  }
});
