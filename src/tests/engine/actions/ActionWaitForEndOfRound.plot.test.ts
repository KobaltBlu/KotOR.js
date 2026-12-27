/**
 * Waiting for the round to end: only the dead give up, plot characters wait.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import '@engine/module';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionWaitForEndOfRound } from '@engine/actions/ActionWaitForEndOfRound';

it('is waited out by a plot character, but not by a fallen one', () => {
  const wait = (over: Record<string, unknown>) => {
    const action = new ActionWaitForEndOfRound();
    action.owner = {
      isDead: () => false, combatRound: { roundStarted: true, getSpellActionPending: () => false }, ...over,
    } as any;
    return action.update(0);
  };
  expect(wait({ plot: true })).toBe(ActionStatus.IN_PROGRESS);
  expect(wait({ getDeadTemp: () => true })).toBe(ActionStatus.FAILED);
});
