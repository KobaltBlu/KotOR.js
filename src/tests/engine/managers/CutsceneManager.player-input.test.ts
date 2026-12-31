/**
 * Skipping lines and picking replies from the keyboard.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const play = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: { guiAudioEmitter: { playSoundFireAndForget: (...a: unknown[]) => play(...a) }, MenuManager: {} } }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { ConversationState } from '@core/enums/dialog/ConversationState';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameState } from '@engine/runtime/GameState';

let type: DLGConversationType;
const menu = { canLetterbox: true, letterBoxed: false };

beforeEach(() => {
  play.mockClear();
  type = DLGConversationType.CONVERSATION;
  menu.letterBoxed = false;
  (GameState as any).MenuManager = { InGameDialog: menu };
  CutsceneManager.dialog = { skippable: true, getConversationType: () => type } as any;
  CutsceneManager.replySelectLocked = false;
  CutsceneManager.paused = false;
});

describe('skipping a line', () => {
  const skips = () => {
    const entry: any = { skippable: true, checkList: { isSkipped: false }, stopVoiceOver(){}, resetLIP(){} };
    CutsceneManager.currentEntry = entry;
    try { CutsceneManager.playerSkipEntry(entry); } catch { /* what follows the skip needs a running game */ }
    return entry.checkList.isSkipped;
  };

  it('waits for the black bars', () => {
    expect(skips()).toBe(false);
    menu.letterBoxed = true;
    expect(skips()).toBe(true);
  });

  it('does not wait at a computer, which has none', () => {
    type = DLGConversationType.COMPUTER;
    expect(skips()).toBe(true);
  });
});

describe('picking a reply', () => {
  beforeEach(() => {
    jest.spyOn(CutsceneManager, 'onReplySelect').mockImplementation(() => undefined);
    CutsceneManager.currentReplies = [{}, {}] as any;
    CutsceneManager.state = ConversationState.WAITING_FOR_PC_CHOICE;
  });

  it('clicks once for a key, and leaves a mouse click to its own sound', () => {
    CutsceneManager.selectReplyAtIndex(1);
    expect(play.mock.calls).toEqual([['gui_click']]);
    CutsceneManager.selectReplyAtIndex(1, false);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('is silent for a number with no reply, or while a line is spoken', () => {
    CutsceneManager.selectReplyAtIndex(5);
    CutsceneManager.state = ConversationState.LISTENING_TO_SPEAKER;
    CutsceneManager.selectReplyAtIndex(0);
    expect(play).not.toHaveBeenCalled();
  });
});

describe('moving on to the next line', () => {
  it('lays the screen out for a spoken line, not for replies', () => {
    const updateTextPosition = jest.fn();
    (GameState as any).MenuManager = { InGameDialog: { ...menu, updateTextPosition } };
    Object.assign(CutsceneManager.dialog, { getNextEntryIndex: () => 0, getEntryByIndex: () => ({}) });
    CutsceneManager.getNextEntry([{}] as any);
    expect(updateTextPosition).toHaveBeenCalledWith(true);
  });
});
