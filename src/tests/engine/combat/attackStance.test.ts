/**
 * TSL turrets, companions told to hold their position, and bare-handed feats.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'TSL', PartyManager: { party: [] as any[] } },
}));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import {
  canFixedAttackerSwing,
  canUseFeatInHand,
  getAttackRangeMargin,
  holdsAttackPosition,
  isFixedAttacker,
} from '@engine/combat/attackStance';

const creature = (o: any = {}): any => ({
  getAppearance: () => ({ rundist: o.rundist ?? 5.4 }),
  getTag: () => o.tag ?? 'npc',
  getHasFeat: (id: number) => (o.feats ?? []).includes(id),
  equipment: { RIGHTHAND: o.weapon },
  aiStyle: o.aiStyle ?? 0,
});

describe('attack stance', () => {
  beforeEach(() => {
    (GameState as any).GameKey = GameEngineType.TSL;
    (GameState.PartyManager as any).party = [];
  });

  it('keeps turrets in place in TSL only', () => {
    expect(isFixedAttacker(creature({ rundist: 0 }))).toBe(true);
    expect(isFixedAttacker(creature())).toBe(false);
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(isFixedAttacker(creature({ rundist: 0 }))).toBe(false);
    expect(getAttackRangeMargin()).toBe(0);
  });

  it('lets a turret fire only in range, and the fire-suppression one never', () => {
    const turret = creature({ rundist: 0 });
    expect(canFixedAttackerSwing(turret, 20.05, 20)).toBe(true);
    expect(canFixedAttackerSwing(turret, 20.2, 20)).toBe(false);
    expect(canFixedAttackerSwing(creature({ rundist: 0, tag: 'G_TURRETBL002' }), 5, 20)).toBe(false);
  });

  it('holds ranged and stationary companions unless they lead', () => {
    const c = creature({ aiStyle: 12 });
    expect(holdsAttackPosition(c)).toBe(true);
    expect(holdsAttackPosition(creature({ aiStyle: 11 }))).toBe(true);
    expect(holdsAttackPosition(creature({ aiStyle: 9 }))).toBe(false);
    (GameState.PartyManager as any).party = [c];
    expect(holdsAttackPosition(c)).toBe(false);
  });

  it('allows feats bare-handed only as TSL lists them', () => {
    const power = CombatFeatType.POWER_ATTACK;
    expect(canUseFeatInHand(creature({ weapon: {} }), power)).toBe(true);
    expect(canUseFeatInHand(creature(), power)).toBe(false);
    expect(canUseFeatInHand(creature(), CombatFeatType.SHIELD_BREAKER)).toBe(true);
    const trained = creature({ feats: [CombatFeatType.COMPLEX_UNARMED_ANIMS] });
    expect(canUseFeatInHand(trained, power)).toBe(true);
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(canUseFeatInHand(trained, power)).toBe(false);
  });
});
