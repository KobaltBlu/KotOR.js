/**
 * Accepting a level-up says so when another level is already waiting.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { MenuLevelUp } from '@engine/games/kotor/menu/MenuLevelUp';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { GameState } from '@engine/runtime/GameState';

const state: any = GameState;
const before = { party: state.PartyManager, log: state.FeedbackMessageManager, menus: state.MenuManager };
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(state, { PartyManager: before.party, FeedbackMessageManager: before.log, MenuManager: before.menus });
});

const ACCEPT_STEP = 4;

function accept(another: boolean, controlled: boolean){
  const creature: any = { canLevelUp: () => another };
  const SendFeedbackMessage = jest.fn();
  state.PartyManager = { getCurrentPlayer: () => (controlled ? creature : {}) };
  state.FeedbackMessageManager = { SendFeedbackMessage };
  state.MenuManager = {};
  LevelUpManager.creature = creature;
  jest.spyOn(LevelUpManager, 'canAccept').mockReturnValue(true);
  jest.spyOn(LevelUpManager, 'commit').mockImplementation(() => { LevelUpManager.creature = undefined; return true; });
  const menu: any = Object.assign(Object.create(MenuLevelUp.prototype), { currentStep: ACCEPT_STEP, manager: {}, close: jest.fn() });
  menu.acceptLevelUp();
  return SendFeedbackMessage.mock.calls;
}

describe('accepting a level-up', () => {
  it('logs that another level is available, for the controlled character only', () => {
    expect(accept(true, true)).toEqual([[0x0b]]);
    expect(accept(false, true)).toEqual([]);
    expect(accept(true, false)).toEqual([]);
  });
});
