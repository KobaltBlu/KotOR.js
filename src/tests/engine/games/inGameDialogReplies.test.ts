/**
 * What a conversation shows as it switches between a line and its replies.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui', () => ({ GameMenu: class { open(){} }, commitGuiTransform(){} }));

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

  it('opens with nothing left over from the last conversation', () => {
    const menu = dialog();
    menu.resetLetterBox = jest.fn();
    menu.open();
    expect(menu.LBL_MESSAGE.setText).toHaveBeenLastCalledWith('');
    expect(menu.LB_REPLIES.setItems).toHaveBeenLastCalledWith([]);
    expect(menu.LB_REPLIES.hide).toHaveBeenCalled();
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

  /** A screen with real bars, partly slid in on a 1920x1080 window. */
  function slidingBars(slide: number){
    const view = { width: 1920, height: 1080 };
    state.ResolutionManager = { getViewportWidth: () => view.width, getViewportHeight: () => view.height };
    const bar = () => ({ visible: false, position: { y: 0 }, scale: { x: 0, y: 0, set(x: number, y: number){ this.x = x; this.y = y; } } });
    const control = () => ({ extent: {}, resizeControl(){}, calculatePosition(){} });
    const menu = dialog();
    Object.defineProperty(menu, 'viewWidth', { get: () => view.width });
    Object.defineProperty(menu, 'viewHeight', { get: () => view.height });
    Object.assign(menu.LBL_MESSAGE, control(), {
      textSize: { y: 16 }, getText: () => 'Welcome.', setTextAlignment(){}, updateTextGeometry(){}, placeText(){},
    });
    Object.assign(menu.LB_REPLIES, control(), { padding: 0, getViewportWidth: () => 0, calculateBox(){} });
    Object.assign(menu, {
      scale: 1, replyListHeight: 98, canLetterbox: true, letterBoxed: slide === 1, barSlide: slide,
      topBar: bar(), bottomBar: bar(), applyViewportScale: () => false,
    });
    return { menu, view };
  }

  it('moves half-slid bars to the same point of the slide when the window resizes', () => {
    const { menu, view } = slidingBars(0.5);
    Object.assign(view, { width: 1024, height: 768 });
    menu.resize();
    expect(menu.barSlide).toBe(0.5);
    // Full height is 165 at this size.
    expect([menu.topBar.scale.x, menu.topBar.scale.y, menu.topBar.position.y]).toEqual([1024, 82, 343]);
    expect([menu.bottomBar.scale.x, menu.bottomBar.scale.y, menu.bottomBar.position.y]).toEqual([1024, 82, -343]);
    menu.updateLetterBox(0.25);
    expect(menu.letterBoxed).toBe(true);
    expect(menu.topBar.scale.y).toBe(165);
  });

  it('keeps bars that are in, in, when the window resizes', () => {
    const { menu, view } = slidingBars(1);
    Object.assign(view, { width: 1024, height: 768 });
    menu.resize();
    expect(menu.letterBoxed).toBe(true);
    expect(menu.topBar.scale.y).toBe(165);
    expect(menu.bottomBar.scale.y).toBe(165);
  });
});
