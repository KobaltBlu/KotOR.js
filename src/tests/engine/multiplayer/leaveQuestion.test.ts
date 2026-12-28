import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { asksBeforeLeaving, onLeaveMultiplayer, setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const showConfirmString = jest.fn<(message: string, onOk: () => void) => void>();
const goBack = jest.fn();
const leave = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (GameState as any).MenuManager = { InGameConfirm: { showConfirmString } };
  onLeaveMultiplayer(leave);
});
afterEach(() => {
  onLeaveMultiplayer(undefined);
  setMultiplayerRole('single');
});

it('asks nothing in a game for one', () => {
  expect(asksBeforeLeaving(goBack)).toBe(false);
  expect(showConfirmString).not.toHaveBeenCalled();
});

it('leaves only once the player agrees', () => {
  setMultiplayerRole('guest', { leaveQuestion: () => "Leave <Dace>'s game?" });
  expect(asksBeforeLeaving(goBack)).toBe(true);
  expect(showConfirmString.mock.calls[0][0]).toBe("Leave Dace's game?");
  expect(goBack).not.toHaveBeenCalled();
  expect(leave).not.toHaveBeenCalled();
  showConfirmString.mock.calls[0][1]();
  expect(goBack).toHaveBeenCalledTimes(1);
  expect(leave).toHaveBeenCalledTimes(1);
});
