/**
 * Movies played by a conversation's scripts hold the conversation, as the
 * script itself waits for them in both games.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let busy = false;
let release: () => void = () => {};
const VideoManager = {
  isBusy: () => busy,
  whenIdle: () => new Promise<void>((resolve) => { release = () => { busy = false; resolve(); }; }),
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { ConversationState } from '@core/enums/dialog/ConversationState';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameState } from '@engine/runtime/GameState';

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.restoreAllMocks();
  busy = false;
  Object.assign(GameState as any, { VideoManager, loadingModule: false });
  CutsceneManager.active = true;
  CutsceneManager.paused = false;
  CutsceneManager.dialogSendAllowed = true;
  CutsceneManager.clearPendingDialog();
});

describe('a movie played by a reply', () => {
  it('ends before the next line starts', () => {
    const begin = jest.spyOn(CutsceneManager, 'tryBeginEntryParticipants').mockReturnValue(false);
    const entry: any = {};
    CutsceneManager.currentReplies = [{}] as any;
    CutsceneManager.state = ConversationState.WAITING_FOR_PC_CHOICE;

    busy = true;
    CutsceneManager.showEntry(entry);
    expect(begin).not.toHaveBeenCalled();
    // The reply just given can't be picked again meanwhile.
    expect(CutsceneManager.state).toBe(ConversationState.LISTENING_TO_SPEAKER);
    expect(CutsceneManager.currentReplies).toEqual([]);

    CutsceneManager.flushPendingDialog();
    expect(begin).not.toHaveBeenCalled();

    busy = false;
    CutsceneManager.flushPendingDialog();
    expect(begin).toHaveBeenCalledTimes(1);
    expect(begin.mock.calls[0][0]).toBe(entry);
  });
});

describe('a movie played by the line itself', () => {
  const line = () => ({ playVoiceOver: jest.fn() }) as any;

  it('ends before the line is spoken', async () => {
    const entry = line();
    CutsceneManager.currentEntry = entry;
    busy = true;
    void CutsceneManager.playVoiceAfterMovies(entry);
    await settle();
    expect(entry.playVoiceOver).not.toHaveBeenCalled();
    release();
    await settle();
    expect(entry.playVoiceOver).toHaveBeenCalledTimes(1);
  });

  it('leaves the line unspoken when the conversation or the module is gone by then', async () => {
    for(const gone of [
      () => { CutsceneManager.active = false; },
      () => { CutsceneManager.active = true; CutsceneManager.currentEntry = line(); },
      () => { (GameState as any).loadingModule = true; },
    ]){
      const entry = line();
      CutsceneManager.currentEntry = entry;
      void CutsceneManager.playVoiceAfterMovies(entry);
      gone();
      release();
      await settle();
      expect(entry.playVoiceOver).not.toHaveBeenCalled();
    }
  });
});

describe('a held line that ends the conversation', () => {
  it('leaves nothing more to update', () => {
    const camera = jest.spyOn(CutsceneManager, 'updateCamera').mockImplementation(() => {});
    jest.spyOn(CutsceneManager, 'showEntry').mockImplementation(() => { CutsceneManager.dialog = undefined as any; });
    CutsceneManager.dialog = { stuntActors: new Map() } as any;
    CutsceneManager.pendingEntry = {} as any;
    CutsceneManager.pendingAdvance = true;
    expect(() => CutsceneManager.update(0.02)).not.toThrow();
    expect(camera).not.toHaveBeenCalled();
  });
});
