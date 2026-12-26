/**
 * When the counterspell action is offered.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import { shouldShowCounterSpellAction } from '@engine/combat/spellCastGates';

describe('shouldShowCounterSpellAction', () => {
  it('shows only while target is mid-cast', () => {
    expect(shouldShowCounterSpellAction({ hasActiveSpellCast: true })).toBe(true);
    expect(shouldShowCounterSpellAction({ spellCastRound: true })).toBe(true);
    expect(shouldShowCounterSpellAction({})).toBe(false);
    expect(shouldShowCounterSpellAction({
      hasActiveSpellCast: true,
      isSelf: true,
    })).toBe(false);
    expect(shouldShowCounterSpellAction({
      hasActiveSpellCast: true,
      restricted: true,
    })).toBe(false);
  });
});
