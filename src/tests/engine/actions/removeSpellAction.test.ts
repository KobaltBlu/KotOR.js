/**
 * What a finished cast takes out of the combat round.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { animationIdMap: new Map() },
    PartyManager: { party: [] as any[] },
    GameKey: 'KOTOR',
  },
}));
jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: (): any => undefined },
}));
jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));
jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: (): any => undefined,
  spawnCombatProjectile: jest.fn(),
}));

import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { passesSpellKnownGate } from '@engine/combat/spellCastGates';

const order = (actionType: number): any => ({ actionType });

function makeRound(action?: number, queued: number[] = []): CombatRound {
  const round = new CombatRound({ effects: [], equipment: {} } as any);
  round.action = action === undefined ? undefined as any : order(action);
  round.scheduledActionList = queued.map(order);
  return round;
}

const queuedTypes = (round: CombatRound) => round.scheduledActionList.map((a) => a.actionType);

describe('removeSpellAction', () => {
  it.each([CombatActionType.CAST_SPELL, CombatActionType.ITEM_CAST_SPELL])(
    'clears the finished cast (type %i)', (type) => {
      const round = makeRound(type);
      round.setSpellCastRound();
      round.removeSpellActionFromRound();
      expect(round.action).toBeUndefined();
      expect(round.spellCastRound).toBe(false);
    });

  it('keeps the powers, items and attacks queued after it, in order', () => {
    const queued = [CombatActionType.CAST_SPELL, CombatActionType.ITEM_CAST_SPELL, CombatActionType.ATTACK];
    const round = makeRound(CombatActionType.CAST_SPELL, queued);
    round.removeSpellActionFromRound();
    expect(queuedTypes(round)).toEqual(queued);
    round.removeSpellAction();
    expect(queuedTypes(round)).toEqual(queued);
  });

  it('leaves an attack under way alone', () => {
    const round = makeRound(CombatActionType.ATTACK);
    round.removeSpellActionFromRound();
    expect(round.action?.actionType).toBe(CombatActionType.ATTACK);
  });

  it('counts a cast under way as pending, not a queued one', () => {
    const round = makeRound(undefined, [CombatActionType.CAST_SPELL]);
    expect(round.getSpellActionPending()).toBe(false);
    round.setSpellCastRound();
    expect(round.getSpellActionPending()).toBe(true);
  });
});

describe('cast orders restored from a save', () => {
  it('are not treated as script casts, so an unnamed power fails its known-power check', () => {
    const saved = new CombatRoundAction();
    saved.actionType = CombatActionType.CAST_SPELL;

    const restored = new CombatRoundAction();
    restored.fromStruct(saved.toStruct());

    expect(restored.actionType).toBe(CombatActionType.CAST_SPELL);
    expect(restored.spellClassIndex).toBe(0);
    expect(passesSpellKnownGate({ getHasSpell: () => false } as any, 0)).toBe(false);
  });
});
