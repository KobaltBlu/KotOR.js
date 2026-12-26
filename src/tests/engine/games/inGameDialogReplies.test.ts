/**
 * What a conversation shows as it switches between a line and its replies.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui', () => ({ GameMenu: class {}, commitGuiTransform(){} }));

import { GameState } from '@engine/runtime/GameState';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { InGameDialog } from '@engine/games/kotor/menu/InGameDialog';

const state = GameState as any;
let subtitles = true;

function dialog(){
  const menu = Object.create(InGameDialog.prototype) as any;
  menu.LBL_MESSAGE = { setText: jest.fn(), show: jest.fn(), hide: jest.fn() };
  menu.LB_REPLIES = { show: jest.fn(), hide: jest.fn(), setItems: jest.fn(), updateList: jest.fn(), setSelectedControl: jest.fn() };
  return menu;
}

beforeEach(() => {
  subtitles = true;
  state.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => subtitles };
  state.CutsceneManager = { lastSpokenString: 'Welcome.', currentEntry: { isTextForced: () => false }, cutsceneMode: CutsceneMode.DIALOG };
});

describe('conversation screen', () => {
  it('opens the replies on the first one, silently', () => {
    const menu = dialog();
    menu.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    expect(menu.LB_REPLIES.setSelectedControl).toHaveBeenCalledWith(0, false);
  });

  it('hides a voiced line with subtitles off, and shows it above the replies', () => {
    subtitles = false;
    const menu = dialog();
    menu.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    expect(menu.LBL_MESSAGE.setText).toHaveBeenLastCalledWith('');
    menu.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    expect(menu.LBL_MESSAGE.setText).toHaveBeenLastCalledWith('Welcome.');
  });

  it('shows a line the player cannot follow by ear with subtitles off', () => {
    subtitles = false;
    state.CutsceneManager.currentEntry = { isTextForced: () => true };
    const menu = dialog();
    menu.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    expect(menu.LBL_MESSAGE.setText).toHaveBeenLastCalledWith('Welcome.');
  });

  it('slides the bars in over half a second, then shows the line', () => {
    const menu = dialog();
    Object.assign(menu, { canLetterbox: true, letterBoxed: false, barSlide: 0, layoutBars: jest.fn() });
    menu.updateLetterBox(0.25);
    expect(menu.barSlide).toBeCloseTo(0.5);
    expect(menu.LBL_MESSAGE.show).not.toHaveBeenCalled();
    menu.updateLetterBox(0.25);
    expect(menu.letterBoxed).toBe(true);
    expect(menu.LBL_MESSAGE.show).toHaveBeenCalled();
  });
});
