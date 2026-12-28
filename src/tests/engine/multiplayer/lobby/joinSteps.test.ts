import { expect, it } from '@jest/globals';
import { joinSteps, JoinStep } from '@engine/multiplayer/lobby/joinSteps';
import { linkState } from '@engine/multiplayer/lobby/linkState';

const joining = { step: JoinStep.Check, hasCode: true, hostName: '', isReturning: false };

it('shows what is done, what is going on and what comes next', () => {
  expect(joinSteps(joining).lines).toEqual(['Found the game', 'Connected', 'Checking game files...', 'Ask the host']);
  expect(joinSteps({ ...joining, step: JoinStep.Ask, hostName: 'Robin' }).lines[3]).toBe('Waiting for Robin...');
});

it('leaves out what is not part of this way in', () => {
  expect(joinSteps({ ...joining, hasCode: false }).lines).toHaveLength(3);
  const back = joinSteps({ ...joining, isReturning: true });
  expect(back.lines).toEqual(['Found the game', 'Connected', 'Checking game files...']);
  expect(back.help).toContain('The connection was lost.');
});

it('tells a slow link from a silent one, and lets a player load in peace', () => {
  expect(linkState(undefined, true)).toBe('lost');
  expect(linkState({ isSilent: true, latencyMs: 0 }, true)).toBe('loading');
  expect(linkState({ isSilent: true, latencyMs: 0 }, false)).toBe('silent');
  expect(linkState({ isSilent: false, latencyMs: 400 }, false)).toBe('slow');
  expect(linkState({ isSilent: false, latencyMs: 40 }, false)).toBe('good');
});
