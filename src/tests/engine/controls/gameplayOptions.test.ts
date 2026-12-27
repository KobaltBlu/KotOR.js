/**
 * Gameplay options: Auto Level Up NPCs, Combat Movement and Reverse Ingame YAxis.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

import {
  INI_AUTO_LEVEL_UP_NPCS,
  INI_COMBAT_MOVEMENT,
  INI_REVERSE_INGAME_YAXIS,
  ingameMouseLookY,
  isAutoLevelUpNPCs,
  isCombatMovementBlocked,
  isFadeStoppingMovement,
  isCombatMovementEnabled,
  isIngameYAxisReversed,
} from '@engine/controls/gameplayOptions';

const iniOf = (values: Record<string, unknown>) => ({ getProperty: (key: string) => values[key] }) as any;

describe('gameplayOptions', () => {
  it('reads Auto Level Up NPCs, off by default', () => {
    expect(isAutoLevelUpNPCs(iniOf({}))).toBe(false);
    expect(isAutoLevelUpNPCs(iniOf({ [INI_AUTO_LEVEL_UP_NPCS]: '1' }))).toBe(true);
  });

  it('allows combat movement by default', () => {
    expect(isCombatMovementEnabled(iniOf({}))).toBe(true);
    expect(isCombatMovementEnabled(iniOf({ [INI_COMBAT_MOVEMENT]: 0 }))).toBe(false);
  });

  it('blocks movement only in combat mode with Combat Movement off', () => {
    const off = iniOf({ [INI_COMBAT_MOVEMENT]: 0 });
    const on = iniOf({ [INI_COMBAT_MOVEMENT]: 1 });
    const fighting = { combatData: { combatState: true } };
    const exploring = { combatData: { combatState: false } };
    expect(isCombatMovementBlocked(fighting, off)).toBe(true);
    expect(isCombatMovementBlocked(exploring, off)).toBe(false);
    expect(isCombatMovementBlocked(fighting, on)).toBe(false);
    expect(isCombatMovementBlocked(undefined, off)).toBe(false);
  });

  it('stops movement under a fade in TSL only', () => {
    const { KOTOR, TSL } = GameEngineType;
    expect(isFadeStoppingMovement(TSL, { visible: true, opacity: 0.5 })).toBe(true);
    expect(isFadeStoppingMovement(TSL, { visible: true, opacity: 0.005 })).toBe(false);
    expect(isFadeStoppingMovement(TSL, { visible: false, opacity: 1 })).toBe(false);
    expect(isFadeStoppingMovement(KOTOR, { visible: true, opacity: 1 })).toBe(false);
  });

  it('flips the mouse look Y axis when Reverse Ingame YAxis is on', () => {
    const on = iniOf({ [INI_REVERSE_INGAME_YAXIS]: 1 });
    expect(isIngameYAxisReversed(iniOf({}))).toBe(false);
    expect(ingameMouseLookY(5, iniOf({}))).toBe(5);
    expect(ingameMouseLookY(5, on)).toBe(-5);
  });
});
