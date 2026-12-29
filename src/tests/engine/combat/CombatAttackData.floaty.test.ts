/**
 * combat floaty eligibility helper.
 * @jest-environment node
 */
import { describe, expect, it, beforeEach, jest } from '@jest/globals';

const mockGetFeedback = jest.fn(() => true);
const mockPlayer = { id: 1 };
const mockCompanion = { id: 2 };

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: () => mockPlayer,
    },
    FeedbackMessageManager: {
      GetFeedbackTypeEnabled: (...args: unknown[]) => mockGetFeedback(...(args as Parameters<typeof mockGetFeedback>)),
    },
    DEBUG_COMBAT_FLOATY_ALL_ATTACKERS: false,
  },
}));

jest.mock('@engine/combat/CombatAttackData', () => ({
  CombatAttackData: class {},
}));

jest.mock('@engine/pathfinding/visualLos', () => ({
  hasVisualLos: () => true,
}));

jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: (): undefined => undefined,
  spawnCombatProjectile: () => {},
}));

jest.mock('@engine/combat/rangedImpactVfx', () => ({
  spawnWorldImpactVfx: () => {},
  VFX_COM_BLASTER_IMPACT_GROUND: 0,
}));

import { GameState } from '@engine/runtime/GameState';
import { showsNumbersFor } from '@engine/combat/floatingNumbers';

describe('showsNumbersFor', () => {
  beforeEach(() => {
    mockGetFeedback.mockReturnValue(true);
    GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS = false;
  });

  it('returns false when Floating Numbers is off', () => {
    mockGetFeedback.mockReturnValue(false);
    expect(showsNumbersFor(mockPlayer as any)).toBe(false);
  });

  it('returns true for player attacker (engine)', () => {
    expect(showsNumbersFor(mockPlayer as any)).toBe(true);
  });

  it('returns false for companion/NPC attacker by default', () => {
    expect(showsNumbersFor(mockCompanion as any)).toBe(false);
  });

  it('returns true for any attacker when DEBUG_COMBAT_FLOATY_ALL_ATTACKERS', () => {
    GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS = true;
    expect(showsNumbersFor(mockCompanion as any)).toBe(true);
  });

  it('returns false for undefined attacker', () => {
    expect(showsNumbersFor(undefined)).toBe(false);
  });
});
