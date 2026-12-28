/**
 * The combat figures written into a creature's save.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { CombatInformation } from '@engine/combat/CombatInformation';
import { describeAttackEffects, describeDamageEffects } from '@engine/combat/combatInformationLists';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { GameState } from '@engine/runtime/GameState';

const effect = (type: GameEffectType, ...ints: number[]): any => ({ type, getInt: (i: number) => ints[i] ?? 0 });
const state: any = GameState;
let before: any;

beforeEach(() => { before = [state.GameKey, state.SWRuleSet]; state.SWRuleSet = { racialTypeCount: 9 }; });
afterEach(() => { [state.GameKey, state.SWRuleSet] = before; });

describe('combat figures in a save', () => {
  it('lists attack bonuses and penalties with what they are limited to', () => {
    const list = describeAttackEffects([
      effect(GameEffectType.EffectAttackIncrease, 3, 1, 9),
      effect(GameEffectType.EffectAttackDecrease, 2, 0, 5, 0, 4),
      effect(GameEffectType.EffectAttackIncrease, 1, 3, 9),
      effect(GameEffectType.EffectDamageIncrease, 4, 1, 9),
    ]);
    expect(list.map((n) => [n.modifier, n.weaponWield, n.versusRace, n.versusGoodEvil])).toEqual([[3, 1, 9, 0], [-2, 6, 5, 4]]);
  });

  it('lists damage bonuses with their damage type', () => {
    const list = describeDamageEffects([1, 2, 4, 3, 8, 256].map((flag) => effect(GameEffectType.EffectDamageIncrease, 5, flag, 9, 0, 0, 2)));
    expect(list.map((n) => n.modifierType)).toEqual([0, 1, 2, 14, 3, 8]);
    expect(list[0].weaponWield).toBe(2);
  });

  it('writes the race a bonus is against as it is', () => {
    const info = new CombatInformation();
    info.attackList = describeAttackEffects([effect(GameEffectType.EffectAttackIncrease, 1, 1, 6)]);
    const saved = info.toStruct().getFieldByLabel('AttackList').getChildStructs()[0];
    expect(saved.getFieldByLabel('VersusRace').getValue()).toBe(6);
  });

  it('gives the bare-handed die of each game, armed or not', () => {
    const die = (game: GameEngineType, sizecategory: number) => {
      state.GameKey = game;
      const host: any = { combatInformation: new CombatInformation(), equipment: {}, effects: [], getAppearance: () => ({ sizecategory }) };
      new CreatureEquipmentService(host, {} as any).syncCombatInformationForSave();
      return [host.combatInformation.unarmedDamDice, host.combatInformation.unarmedDamDie];
    };
    expect([die(GameEngineType.KOTOR, 3), die(GameEngineType.KOTOR, 2), die(GameEngineType.TSL, 3)]).toEqual([[1, 1], [1, 2], [1, 4]]);
  });
});
