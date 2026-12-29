import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { TutorialManager } from '@engine/managers/TutorialManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { showSeenTips, TipQueue, tipsTopic } from '@engine/multiplayer/shared/TutorialTips';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
let shown: number[];
let popups: boolean;

beforeEach(() => {
  shown = [];
  popups = true;
  setMultiplayerRole('single');
  TutorialManager.reset();
  state.TutorialManager = TutorialManager;
  state.TutorialWindowTracker = [0, 0, 0, 0];
  state.Mode = EngineMode.INGAME;
  state.CutsceneManager = { active: false };
  state.VideoManager = { isMoviePlaying: () => false };
  state.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => popups };
  state.MenuManager = { activeModals: [], InGameConfirm: { ShowTutorialMessage: (id: number) => {
    shown.push(id);
    TutorialManager.markSeen(id);
    state.MenuManager.activeModals.push({});
    return true;
  } } };
});

describe('tutorial messages in multiplayer', () => {
  it('come up one at a time, once each', () => {
    const queue = new TipQueue();
    for(const id of [1, 2, 1]) queue.add(id);
    queue.update();
    queue.update();
    expect(shown).toEqual([1]);
    state.MenuManager.activeModals = [];
    queue.update();
    state.MenuManager.activeModals = [];
    queue.add(1);
    queue.update();
    expect(shown).toEqual([1, 2]);
  });

  it.each([
    ['a conversation', () => { state.CutsceneManager.active = true; }, () => { state.CutsceneManager.active = false; }],
    ['a movie', () => { state.VideoManager.isMoviePlaying = () => true; }, () => { state.VideoManager.isMoviePlaying = () => false; }],
    ['a menu', () => { state.Mode = EngineMode.GUI; }, () => { state.Mode = EngineMode.INGAME; }],
  ])('wait for the end of %s', (_name, begin, end) => {
    const queue = new TipQueue();
    queue.add(3);
    begin();
    queue.update();
    expect(shown).toEqual([]);
    end();
    queue.update();
    expect(shown).toEqual([3]);
  });

  it('stay away from a guest who turned them off', () => {
    popups = false;
    const queue = new TipQueue();
    queue.add(1);
    queue.update();
    expect(shown).toEqual([]);
  });

  it('are the guest\'s own to have seen, not the host\'s', () => {
    state.TutorialWindowTracker = [1, 1, 0, 0];
    const topic = tipsTopic(new Set([3, 0]));
    showSeenTips(decodeShared(SharedEvent.SeenTips, topic.encode(new Map(), new Set())));
    expect(state.TutorialWindowTracker).toEqual([1, 0, 0, 1]);
  });

  it('are passed on by the host even when the host has seen them', () => {
    const tip = jest.fn();
    setMultiplayerRole('host', { tip });
    TutorialManager.markSeen(2);
    expect(TutorialManager.showToEveryone(2)).toBe(false);
    expect(tip).toHaveBeenCalledWith(2);
    TutorialManager.windowsEnabled = false;
    TutorialManager.showToEveryone(3);
    expect(tip).toHaveBeenCalledTimes(1);
  });

  it('are reported by a guest, and by nobody else', () => {
    const tipSeen = jest.fn();
    setMultiplayerRole('single', { tipSeen });
    TutorialManager.markSeen(1);
    expect(tipSeen).not.toHaveBeenCalled();
    setMultiplayerRole('guest', { tipSeen });
    TutorialManager.markSeen(1);
    expect(tipSeen).toHaveBeenCalledWith(1);
  });
});
