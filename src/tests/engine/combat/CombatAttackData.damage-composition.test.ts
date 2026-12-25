/**
 * Damage composition: combat-mode Power Attack + Massive Criticals.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: {
      datatables: {
        get: (name: string) => {
          if(name === 'iprp_damagecost'){
            return {
              rows: {
                6: { numdice: '1', die: '6' },
              },
            };
          }
          return undefined;
        },
      },
    },
  },
}));

import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { CombatMode } from '@core/enums/combat/CombatMode';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { getDamageIncreaseBonusesByChannel } from '@engine/effects/effectBonuses';

describe('getCombatModeDamageBonus', () => {
  it('maps mode 2 → +5 and mode 3 → +10 (GetDamageBonus)', () => {
    expect(CombatAttackData.getCombatModeDamageBonus({ combatMode: CombatMode.NONE } as any)).toBe(0);
    expect(CombatAttackData.getCombatModeDamageBonus({ combatMode: CombatMode.MODE_2 } as any)).toBe(5);
    expect(CombatAttackData.getCombatModeDamageBonus({ combatMode: CombatMode.MODE_3 } as any)).toBe(10);
  });
});

describe('getMassiveCriticalBonus', () => {
  it('returns 0 when the weapon has no Massive Criticals property', () => {
    expect(CombatAttackData.getMassiveCriticalBonus(undefined)).toBe(0);
    expect(CombatAttackData.getMassiveCriticalBonus({ properties: [] } as any)).toBe(0);
  });

  it('resolves flat iprp_damagecost codes 1–5 once', () => {
    const weapon = {
      properties: [{
        isUseable: () => true,
        is: (p: number) => p === ModuleItemProperty.Massive_Criticals,
        costValue: 3,
      }],
    };
    expect(CombatAttackData.getMassiveCriticalBonus(weapon as any)).toBe(3);
  });
});

describe('damage bonuses limited to one hand', () => {
  const bonus = (amount: number, hand: number) => ({
    type: GameEffectType.EffectDamageIncrease, applied: true, getInt: (i: number) => [amount, 1, 0, 0, 0, hand][i],
  });
  const total = (weaponAttackType?: number) => getDamageIncreaseBonusesByChannel(
    { effects: [bonus(1, 0), bonus(2, 1), bonus(4, 2)] } as any, { weaponAttackType },
  ).reduce((a, b) => a + b, 0);

  it('count for that hand and its extra attacks, not for fists', () => {
    expect(total(1)).toBe(3);
    expect(total(2)).toBe(5);
    expect(total(6)).toBe(3);
    expect(total(7)).toBe(1);
  });
});
